import type { Storage, Target, Runtime, Headers, DocumentRef } from './types';
import { normalize } from './protocol';

export interface Entry {
  kind: 'inline' | 'web';
  storedAt: number;
  headers: Headers;
  document: DocumentRef;
  /** Exact native revision for conditional refreshes and failed-startup cleanup. */
  metadata?: string;
}

// Independent clients share the same directory. Do not let an immediately
// recreated client race a pending write or invalidation in this JS runtime.
const queues = new WeakMap<Runtime, Map<string, Promise<void>>>();

export function persistence(
  index: Storage | undefined,
  runtime: Runtime,
  maxBytes: number,
  onError: (error: unknown) => void,
) {
  const writes = queues.get(runtime) ?? new Map<string, Promise<void>>();
  queues.set(runtime, writes);
  const own = new Set<Promise<void>>();

  function enqueue<T>(key: string, task: () => Promise<T>) {
    const result = (writes.get(key) ?? Promise.resolve()).then(task).catch((error) => {
      onError(error);
      return undefined;
    });
    const write = result.then(() => {
      own.delete(write);
      if (writes.get(key) === write) writes.delete(key);
    });
    writes.set(key, write);
    own.add(write);
    return result;
  }

  function remove(key: string, expected = '') {
    return enqueue(key, async () => {
      if (await runtime.removeDocument(key, expected)) await index?.removeItem(key);
    });
  }

  function put(
    key: string,
    entry: Entry,
    previous: Entry | undefined,
    done: (saved: boolean) => void,
  ) {
    const {
      storedAt,
      headers,
      document: { id, sha256 },
    } = entry;
    // Capture the comparison before queueing. Even two identical 200 responses
    // received in the same millisecond have different native document IDs.
    const expected = previous?.metadata ?? '';
    const metadata = JSON.stringify({ key, storedAt, headers, sha256, id });
    entry.metadata = metadata;
    return enqueue(key, async () => {
      const unchanged = previous?.document === entry.document;
      const saved = unchanged
        ? await runtime.updateMetadata(key, expected, metadata)
        : await runtime.persistDocument(key, id, metadata, expected);
      if (saved && !unchanged) await index?.setItem(key, sha256);
      done(saved);
    });
  }

  // An async index read and the native file it guards must describe the same
  // revision. Never interleave another client's commit between those reads.
  async function read({ key, url }: Target): Promise<Entry | undefined> {
    const expected = index ? await index.getItem(key) : undefined;
    if (index && expected == null) return;
    const saved = await runtime.restoreDocument(key, url, maxBytes);
    if (!saved) {
      await index?.removeItem(key);
      return;
    }
    const { metadata, document } = saved;
    try {
      const value = JSON.parse(metadata);
      if (
        value?.key !== key ||
        !Number.isSafeInteger(value.storedAt) ||
        value.storedAt < 0 ||
        value.storedAt > Date.now()
      ) {
        throw new Error('Invalid cached metadata');
      }
      if (document.sha256 !== value.sha256 || (index && expected !== document.sha256)) {
        throw new Error('Cached body digest mismatch');
      }
      return {
        kind: 'inline',
        storedAt: value.storedAt,
        headers: normalize(value.headers),
        document,
        metadata,
      };
    } catch (error) {
      if (await runtime.removeDocument(key, metadata)) await index?.removeItem(key);
      throw error;
    }
  }

  return {
    get: (target: Target) => enqueue(target.key, () => read(target)),
    put,
    remove,
    flush: async () => {
      await Promise.all(own);
    },
  };
}
/** Accepts react-native-mmkv v4 (remove) or v3 (delete) without importing either. */
export function createMMKVStorage(
  mmkv: {
    getString(key: string): string | undefined;
    set(key: string, value: string): unknown;
  } & ({ remove(key: string): unknown } | { delete(key: string): unknown }),
): Storage {
  return {
    getItem: (key) => mmkv.getString(key),
    setItem: (key, value) => mmkv.set(key, value),
    removeItem: (key) => ('remove' in mmkv ? mmkv.remove(key) : mmkv.delete(key)),
  };
}

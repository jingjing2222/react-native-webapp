import type { Storage, Target, Runtime, Headers, DocumentRef } from './types';
import { normalize } from './protocol';

export interface Entry {
  kind: 'inline' | 'web';
  storedAt: number;
  headers: Headers;
  document: DocumentRef;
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

  function enqueue(key: string, task: () => Promise<void>) {
    const write = (writes.get(key) ?? Promise.resolve())
      .then(task)
      .catch(onError)
      .finally(() => {
        own.delete(write);
        if (writes.get(key) === write) writes.delete(key);
      });
    writes.set(key, write);
    own.add(write);
    return write;
  }

  function remove(key: string) {
    return enqueue(key, async () => {
      try {
        await runtime.removeDocument(key);
      } finally {
        await index?.removeItem(key);
      }
    });
  }

  function put(key: string, entry: Entry, done: () => void) {
    return enqueue(key, async () => {
      const {
        storedAt,
        headers,
        document: { id, sha256 },
      } = entry;
      const metadata = JSON.stringify({ key, storedAt, headers, sha256 });
      // Native retains the bytes by ID and atomically replaces the file off the UI thread.
      await runtime.persistDocument(key, id, metadata);
      await index?.setItem(key, sha256);
      done();
    });
  }

  async function get({ key, url }: Target): Promise<Entry | undefined> {
    const pending = writes.get(key);
    if (pending) await pending;
    const expected = index ? await index.getItem(key) : undefined;
    if (index && expected == null) return;
    const saved = await runtime.restoreDocument(key, url, maxBytes);
    if (!saved) {
      if (index) await index.removeItem(key);
      return;
    }
    const { metadata, document } = saved;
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
    };
  }

  return {
    get,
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

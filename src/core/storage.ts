import type { Storage, Target, Runtime, Headers, DocumentRef } from './types';
import { normalize } from './protocol';

export interface Entry {
  kind: 'inline' | 'web';
  storedAt: number;
  headers: Headers;
  document: DocumentRef;
}

export function persistence(
  storage: Storage | undefined,
  runtime: Runtime,
  maxBytes: number,
  onError: (error: unknown) => void,
) {
  const writes = new Map<string, Promise<void>>();

  // Order storage changes per key, including invalidation during a slow write.
  function enqueue(key: string, task: (store: Storage) => Promise<void>) {
    if (!storage) return Promise.resolve();
    const write = (writes.get(key) ?? Promise.resolve())
      .then(() => task(storage))
      .catch(onError)
      .finally(() => {
        if (writes.get(key) === write) writes.delete(key);
      });
    writes.set(key, write);
    return write;
  }

  function remove(key: string) {
    return enqueue(key, async (store) => {
      await store.removeItem(key);
    });
  }

  function put(key: string, entry: Entry, done: () => void) {
    return enqueue(key, async (store) => {
      // Let the ready document reach the view before requesting a JS copy.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const html = await runtime.readHTML(entry.document.id);
      const {
        storedAt,
        headers,
        document: { sha256 },
      } = entry;
      await store.setItem(key, JSON.stringify({ key, storedAt, headers, sha256, html }));
      done();
    });
  }

  async function get(target: Target): Promise<Entry | undefined> {
    if (!storage) return;
    const { key, url } = target;
    let raw;
    try {
      await writes.get(key);
      raw = await storage.getItem(key);
    } catch (error) {
      onError(error);
      return;
    }
    if (raw == null) return;
    if (raw.length > maxBytes * 6 + 65536)
      throw new Error('Stored document exceeds size limit');
    const value = JSON.parse(raw);
    if (
      value?.key !== key ||
      typeof value.html !== 'string' ||
      value.html.length > maxBytes ||
      !Number.isSafeInteger(value.storedAt) ||
      value.storedAt < 0 ||
      value.storedAt > Date.now()
    ) {
      throw new Error('Invalid persisted record');
    }
    const headers = normalize(value.headers);
    const document = await runtime.importHTML(url, value.html, maxBytes);
    if (document.sha256 !== value.sha256) throw new Error('Stored body digest mismatch');
    return { kind: 'inline', storedAt: value.storedAt, headers, document };
  }

  return {
    get,
    put,
    remove,
    flush: async () => {
      await Promise.all(writes.values());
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

import { configure, isHTML, lifetime, normalize, signaturePayload } from './protocol';
import { cancelled, transfer, type Transfer } from './transport';
import { persistence, type Entry } from './storage';
import type {
  Headers,
  LoaderOptions,
  PreloadResult,
  Resolved,
  Runtime,
  Target,
  URLParser,
  WebAppEvent,
} from './types';

interface Slot {
  subscribers: number;
  entry?: Entry;
  pending?: Promise<Resolved>;
  preloading?: boolean;
  transfer?: Transfer;
  cancelled?: boolean;
  preloadedId?: string;
  refresh?: Promise<Resolved>;
}

const passthrough = { kind: 'passthrough', source: 'webview' } as const;

// A transport failure can be retried by the browser. A policy rejection or an
// explicit invalidation must never be converted into a second navigation.
export class RequestError extends Error {}

export function createLoader(options: LoaderOptions, runtime: Runtime, parse: URLParser) {
  const config = configure(options, parse);
  const slots = new Map<string, Slot>();
  const emit = (event: WebAppEvent) => {
    // An observer must not make a successful load fail.
    try {
      config.onEvent?.(event);
    } catch {
      /* observer error */
    }
  };
  const cache = persistence(config.storage, runtime, config.maxBytes, (error) =>
    emit({ type: 'error', phase: 'storage', error }),
  );

  function trim() {
    for (const [key, slot] of slots) {
      if (slots.size <= config.maxEntries) break;
      if (!slot.subscribers && !slot.refresh) slots.delete(key);
    }
  }

  function active(target: Target, slot: Slot) {
    if (slot.cancelled) throw cancelled();
    if (slots.get(target.key) !== slot) throw new Error('Web app request invalidated');
  }

  async function validate(url: string, entry: Entry) {
    const {
      headers,
      document: { size, sha256 },
    } = entry;
    if (
      headers[config.responseName] !== config.responseValue ||
      !isHTML(headers) ||
      !size ||
      size > config.maxBytes ||
      !/^[0-9a-f]{64}$/.test(sha256)
    ) {
      throw new Error('Invalid inline response');
    }
    if (config.publicKey) {
      const signature = headers['webapp-signature'];
      if (
        !signature ||
        !(await runtime.verifySignature(
          config.publicKey,
          signaturePayload(url, sha256, headers),
          signature,
        ))
      ) {
        throw new Error('Invalid web app signature');
      }
    }
    if (
      config.verify &&
      !(await config.verify({ url, sha256, size, headers: Object.freeze({ ...headers }) }))
    ) {
      throw new Error('Web app verifier rejected the document');
    }
  }

  async function fetchDocument(
    target: Target,
    slot: Slot,
    previous?: Entry,
    refreshInBackground = false,
    preferPreload = false,
  ): Promise<Resolved> {
    async function download(entry?: Entry, acceptPreload = false) {
      const etag = entry?.headers.etag;
      const headers = etag ? { ...target.headers, 'if-none-match': etag } : target.headers;
      try {
        const task = transfer(
          runtime,
          config,
          target,
          headers,
          refreshInBackground || !!slot.preloading,
          acceptPreload,
        );
        slot.transfer = task;
        const response = await task.promise;
        return { ...response, headers: normalize(JSON.parse(response.headers)) };
      } catch (error) {
        active(target, slot);
        throw new RequestError(
          error instanceof Error ? error.message : 'Document request failed',
          { cause: error },
        );
      } finally {
        delete slot.transfer;
      }
    }
    let reply = await download(
      preferPreload ? undefined : previous,
      preferPreload || !previous,
    );
    active(target, slot);
    // A completed handoff spent some of its freshness budget before RN ran.
    // A mount joining a live GET is already a consumer of that response.
    if (reply.receivedAt) {
      const time = reply.receivedAt;
      const max = reply.headers[config.responseName] ? config.maxAgeMs : config.preloadTimeMs;
      const age = Date.now() - time;
      if (
        !Number.isSafeInteger(time) ||
        age < 0 ||
        age >= lifetime(reply.headers, target, max, time)
      ) {
        reply = await download();
        active(target, slot);
      }
    }
    // A native memory warning may have evicted the only copy during the GET.
    if (
      reply.status === 304 &&
      (preferPreload || !previous?.headers.etag || !runtime.contains(previous.document.id))
    ) {
      reply = await download();
      active(target, slot);
      if (reply.status === 304) throw new Error('304 without a cached response');
    }
    const { key, url } = target;
    let entry: Entry;
    if (reply.status === 304 && previous) {
      entry = {
        ...previous,
        storedAt: Date.now(),
        headers: { ...previous.headers, ...reply.headers },
      };
    } else {
      const { status, headers, document } = reply;
      if (previous && (status === 429 || (status >= 500 && status <= 599))) {
        // A transient failure is not a change of representation. Keep the
        // validator, but never extend the old document's lifetime.
        throw new RequestError(`Web app refresh failed with HTTP ${status}`);
      }
      const marker = headers[config.responseName];
      if (status === 200 && marker !== undefined && marker !== config.responseValue) {
        throw new Error('Unsupported web app response format');
      }
      if (
        status !== 200 ||
        !isHTML(headers) ||
        !document ||
        headers['set-cookie'] !== undefined ||
        headers['set-cookie2'] !== undefined
      ) {
        if (config.requireInline || (status === 200 && marker !== undefined)) {
          throw new Error('Expected a public inline HTML response');
        }
        // A redirect or other browser-only response supersedes the old route.
        // Leave an already rendered page alone but retire both reusable copies.
        if (previous) {
          delete slot.entry;
          void cache.remove(key, previous.metadata);
        }
        return passthrough;
      }
      if (!marker && config.requireInline) throw new Error('Expected an inline response');
      entry = {
        kind: marker ? 'inline' : 'web',
        document,
        headers,
        storedAt: reply.receivedAt || Date.now(),
      };
    }

    if (entry.kind === 'inline') await validate(url, entry);
    active(target, slot);
    const max = entry.kind === 'inline' ? config.maxAgeMs : config.preloadTimeMs;
    const reusable = lifetime(entry.headers, target, max, entry.storedAt) > 0;
    if (reusable) slot.entry = entry;
    else delete slot.entry;
    if (entry.kind === 'inline' && reusable) {
      void cache.put(key, entry, previous, (saved) => {
        if (saved) emit({ type: 'stored', url });
        else if (slot.entry === entry) delete slot.entry;
      });
    } else if (previous) {
      void cache.remove(key, previous.metadata);
    }
    return {
      ...entry,
      source: reply.status === 304 ? 'revalidated' : 'network',
      nativePreload: !!reply.preloaded,
    };
  }

  function refresh(
    target: Target,
    slot: Slot,
    previous: Entry,
    background = false,
    preferPreload = false,
  ) {
    if (!slot.refresh) {
      slot.refresh = fetchDocument(target, slot, previous, background, preferPreload).finally(
        () => {
          delete slot.refresh;
          trim();
        },
      );
    }
    return slot.refresh;
  }

  async function resolve(target: Target, slot: Slot): Promise<Resolved> {
    let entry = slot.entry;
    let source = 'memory' as 'memory' | 'storage';
    if (entry && !runtime.contains(entry.document.id)) {
      delete slot.entry;
      entry = undefined;
    }
    if (!entry) {
      try {
        entry = await cache.get(target);
        if (entry) {
          await validate(target.url, entry);
          if (!lifetime(entry.headers, target, config.maxAgeMs, entry.storedAt))
            throw new Error('Uncacheable record');
          source = 'storage';
          slot.entry = entry;
        }
      } catch (error) {
        active(target, slot);
        if (entry) void cache.remove(target.key, entry.metadata);
        entry = undefined;
        emit({ type: 'error', phase: 'storage', error });
      }
      active(target, slot);
    }
    if (!entry) return slot.refresh ?? fetchDocument(target, slot);
    const age = Date.now() - entry.storedAt;
    const max = entry.kind === 'web' ? config.preloadTimeMs : config.maxAgeMs;
    const life = lifetime(entry.headers, target, max, entry.storedAt);
    const expired = age < 0 || age >= life;
    // Publish a fresh JS preload restored from disk by handle. Conversely, an
    // explicit preload must join a newer native request even on a cache hit.
    let shared = 0;
    if (!slot.refresh && !config.request && runtime.reconcilePreload) {
      const offer =
        slot.preloading && entry.kind === 'inline' && !expired && age < config.staleTimeMs;
      shared = runtime.reconcilePreload(
        target.url,
        JSON.stringify(target.headers),
        config.namespace,
        entry.storedAt,
        offer ? entry.document.id : '',
        offer ? JSON.stringify(entry.headers) : '',
        entry.storedAt + Math.min(life, config.staleTimeMs),
      );
    }
    if (shared && (slot.preloading || shared === 2 || expired || entry.kind === 'web')) {
      return refresh(target, slot, entry, false, true);
    }
    if (expired) {
      if (entry.kind === 'inline') return refresh(target, slot, entry);
      delete slot.entry;
      return fetchDocument(target, slot);
    }
    if (entry.kind === 'inline' && (shared || age >= config.staleTimeMs) && !slot.refresh) {
      void refresh(target, slot, entry, true, !!shared).catch((error: unknown) =>
        emit({ type: 'error', phase: 'refresh', error }),
      );
    }
    return { ...entry, source };
  }

  async function acquire(target: Target, mode: 'preload' | 'mount') {
    const { key, url } = target;
    const slot: Slot = slots.get(key) ?? { subscribers: 0 };
    slots.delete(key);
    slots.set(key, slot);
    // A shared promise settles before its last awaiting consumer resumes.
    slot.subscribers++;
    const started = !slot.pending;
    if (!slot.pending) {
      slot.preloading = mode === 'preload';
      slot.pending = resolve(target, slot).finally(() => {
        delete slot.pending;
      });
    }
    const joined = !started && slot.preloading === true;
    if (mode === 'mount' && joined) {
      slot.preloading = false;
      slot.transfer?.promote();
    }
    try {
      const result = await slot.pending;
      active(target, slot);
      const preloaded =
        mode === 'mount' &&
        result.kind !== 'passthrough' &&
        (joined ||
          result.nativePreload === true ||
          (result.source === 'memory' && slot.preloadedId === result.document.id));
      if (mode === 'mount') delete slot.preloadedId;
      else if (started && result.kind !== 'passthrough')
        slot.preloadedId = result.document.id;
      // An ordinary response can be handed off once. Concurrent subscribers
      // already waiting on this same transaction receive its result together.
      if (
        mode === 'mount' &&
        result.kind === 'web' &&
        slot.entry?.document.id === result.document.id
      ) {
        delete slot.entry;
      }
      emit({ type: 'resolved', url, result: { kind: result.kind, source: result.source } });
      return { ...result, preloaded };
    } catch (error) {
      if (!slot.cancelled) emit({ type: 'error', phase: 'load', error });
      throw error;
    } finally {
      slot.subscribers--;
      trim();
    }
  }

  async function preload(url: string, headers?: Headers): Promise<PreloadResult> {
    const target = config.target(url, headers);
    if (!target) return passthrough;
    const { kind, source } = await acquire(target, 'preload');
    return { kind, source };
  }

  function discardNative(target: Target) {
    if (config.request || !runtime.discardPreload) return false;
    return runtime.discardPreload(
      target.url,
      JSON.stringify(target.headers),
      config.namespace,
    );
  }

  async function cancelPreload(url: string, headers?: Headers) {
    const target = config.target(url, headers);
    if (!target) return false;
    const slot = slots.get(target.key);
    if (!slot?.pending || !slot.preloading) return false;
    slot.cancelled = true;
    slots.delete(target.key);
    if (slot.entry) slots.set(target.key, { subscribers: 0, entry: slot.entry });
    slot.transfer?.cancel();
    return true;
  }

  async function discard(target: Target, id?: string) {
    // Do not delete a newer release that completed a refresh during startup.
    const entry = slots.get(target.key)?.entry;
    if (id !== undefined && entry?.document.id !== id) return;
    slots.delete(target.key);
    await Promise.all([
      cache.remove(target.key, id === undefined ? '' : entry?.metadata),
      discardNative(target),
    ]);
    emit({ type: 'invalidated', url: target.url });
  }

  async function invalidate(url: string, headers?: Headers) {
    const target = config.target(url, headers);
    if (target) await discard(target);
  }

  return {
    target: config.target,
    acquire,
    preload,
    cancelPreload,
    invalidate,
    discard,
    flush: cache.flush,
    emit,
  };
}

export type Loader = ReturnType<typeof createLoader>;

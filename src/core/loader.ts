import { configure, isHTML, lifetime, normalize, signaturePayload } from './protocol';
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

  async function request(target: Target, previous?: Entry) {
    const { url } = target;
    const { timeoutMs, maxBytes } = config;
    const etag = previous?.headers.etag;
    const headers = etag ? { ...target.headers, 'if-none-match': etag } : target.headers;
    if (config.request) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Document request timed out'));
          controller.abort();
        }, timeoutMs);
      });
      const response = await Promise.race([
        Promise.resolve().then(() =>
          config.request!({ url, headers, signal: controller.signal, timeoutMs, maxBytes }),
        ),
        timeout,
      ]).finally(() => clearTimeout(timer));
      const fields = normalize(response.headers);
      const document =
        response.status === 200 && response.html && isHTML(fields)
          ? await runtime.importHTML(url, response.html, maxBytes)
          : null;
      return { status: response.status, headers: fields, document };
    }
    const response = await runtime.download(
      url,
      JSON.stringify(headers),
      timeoutMs,
      maxBytes,
    );
    return { ...response, headers: normalize(JSON.parse(response.headers)) };
  }

  async function fetchDocument(
    target: Target,
    slot: Slot,
    previous?: Entry,
  ): Promise<Resolved> {
    async function download(entry?: Entry) {
      try {
        return await request(target, entry);
      } catch (error) {
        active(target, slot);
        throw new RequestError(
          error instanceof Error ? error.message : 'Document request failed',
          { cause: error },
        );
      }
    }
    let reply = await download(previous);
    active(target, slot);
    // A native memory warning may have evicted the only copy during the GET.
    if (
      reply.status === 304 &&
      (!previous?.headers.etag || !runtime.contains(previous.document.id))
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
      entry = { kind: marker ? 'inline' : 'web', document, headers, storedAt: Date.now() };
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
    return { ...entry, source: reply.status === 304 ? 'revalidated' : 'network' };
  }

  function refresh(target: Target, slot: Slot, previous: Entry) {
    if (!slot.refresh) {
      slot.refresh = fetchDocument(target, slot, previous).finally(() => {
        delete slot.refresh;
        trim();
      });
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
    if (age < 0 || age >= lifetime(entry.headers, target, max, entry.storedAt)) {
      if (entry.kind === 'inline') return refresh(target, slot, entry);
      delete slot.entry;
      return fetchDocument(target, slot);
    }
    if (entry.kind === 'inline' && age >= config.staleTimeMs && !slot.refresh) {
      void refresh(target, slot, entry).catch((error: unknown) =>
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
    try {
      const result = await slot.pending;
      active(target, slot);
      const preloaded =
        mode === 'mount' &&
        result.kind !== 'passthrough' &&
        (joined || (result.source === 'memory' && slot.preloadedId === result.document.id));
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
      emit({ type: 'error', phase: 'load', error });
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

  async function discard(target: Target, id?: string) {
    // Do not delete a newer release that completed a refresh during startup.
    const entry = slots.get(target.key)?.entry;
    if (id !== undefined && entry?.document.id !== id) return;
    slots.delete(target.key);
    await cache.remove(target.key, id === undefined ? '' : entry?.metadata);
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
    invalidate,
    discard,
    flush: cache.flush,
    emit,
  };
}

export type Loader = ReturnType<typeof createLoader>;

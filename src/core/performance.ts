import type { PreloadResult, Runtime } from './types';

/** One sample per completed SDK-managed navigation, including a possible retry. */
export interface WebAppPerformance extends PreloadResult {
  readonly url: string;
  readonly preloaded: boolean;
  readonly fallback: boolean;
  readonly outcome: 'loaded' | 'error';
  /** Mount to resolution of the initial document. */
  readonly resolveMs: number;
  /** Resolution to the final WebView finish or error event, including recovery. */
  readonly navigationMs: number;
  /** WebView navigation start to first contentful paint, if supported. */
  readonly fcpMs: number | null;
}

export function measureLoad(
  url: string,
  runtime: Runtime,
  observe: (sample: WebAppPerformance) => void,
) {
  const start = performance.now();
  let resolvedAt: number | undefined;
  let result: PreloadResult = { kind: 'passthrough', source: 'webview' };
  let preloaded = false;
  let fallback = false;
  let finished = false;
  let cancelled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    cancelled = true;
    clearTimeout(timeout);
    clearTimeout(retry);
  }

  function complete(
    outcome: WebAppPerformance['outcome'],
    tag: number | null,
    address: string,
    end = performance.now(),
  ) {
    if (finished || cancelled) return;
    finished = true;
    const resolved = resolvedAt ?? end;
    function send(fcpMs: number | null) {
      if (cancelled) return;
      cancel();
      const sample = {
        ...result,
        url,
        preloaded,
        fallback,
        outcome,
        fcpMs,
        resolveMs: resolved - start,
        navigationMs: end - resolved,
      };
      try {
        Promise.resolve(observe(sample)).catch(() => {});
      } catch {
        // Observers must never influence navigation.
      }
    }
    if (outcome === 'error' || tag == null) return send(null);
    // The browser may publish paint entries one frame after load. Never
    // block onLoad, wait on an unresponsive renderer or poll indefinitely.
    timeout = setTimeout(() => send(null), 750);
    async function read(attempt: number) {
      if (cancelled || tag == null) return;
      try {
        const value = await runtime.readFCP(tag, address);
        if (cancelled) return;
        if (value === -1 && attempt === 0) {
          retry = setTimeout(() => void read(1), 120);
        } else send(Number.isFinite(value) && value >= 0 ? value : null);
      } catch {
        send(null);
      }
    }
    void read(0);
  }

  return {
    resolved(value: PreloadResult & { preloaded: boolean }) {
      resolvedAt = performance.now();
      // Never retain headers or native document handles in the sample.
      result = { kind: value.kind, source: value.source };
      preloaded = value.preloaded;
    },
    retry() {
      resolvedAt ??= performance.now();
      fallback = true;
    },
    navigationStarted(matches: boolean) {
      if (!matches || finished) cancel();
    },
    complete,
    cancel,
  };
}

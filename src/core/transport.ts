import { isHTML, normalize, type Config } from './protocol';
import type { Headers, NativeReply, Runtime, Target, WebAppResponse } from './types';

export interface Transfer {
  promote(): void;
  cancel(): void;
}

export function cancelled() {
  return Object.assign(new Error('Web app preload cancelled'), { name: 'AbortError' });
}

// Native hosts schedule all of their own requests together, even before RN
// starts. Custom JS transports and older modules share this per-runtime queue.
interface Queue {
  running: number;
  waiting: Set<() => void>;
}
const queues = new WeakMap<Runtime, Queue>();
let sequence = 0;

function schedule<T>(
  runtime: Runtime,
  background: boolean,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const queue = queues.get(runtime) ?? { running: 0, waiting: new Set<() => void>() };
  queues.set(runtime, queue);
  const controller = new AbortController();
  let started = false;
  let reject: (error: Error) => void;
  let resolve: (value: T) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  function release() {
    if (!background) return;
    background = false;
    if (started) queue.running--;
    else queue.waiting.delete(start);
    if (queue.running < 2) queue.waiting.values().next().value?.();
  }
  function start() {
    queue.waiting.delete(start);
    started = true;
    if (background) queue.running++;
    run(controller.signal).then(resolve, reject).finally(release);
  }
  if (background && queue.running >= 2) queue.waiting.add(start);
  else start();
  return {
    promise,
    promote() {
      if (!background) return;
      release();
      if (!started) start();
    },
    cancel() {
      controller.abort();
      reject(cancelled());
      release();
    },
  };
}

export function transfer(
  runtime: Runtime,
  config: Config,
  target: Target,
  headers: Headers,
  background: boolean,
  acceptPreload: boolean,
) {
  const { url } = target;
  const { timeoutMs, maxBytes, request, namespace } = config;
  const raw = JSON.stringify(headers);
  if (!request && runtime.startDownload) {
    const token = String(++sequence);
    return {
      promise: runtime.startDownload(
        url,
        raw,
        timeoutMs,
        maxBytes,
        namespace,
        token,
        background,
        acceptPreload,
      ),
      promote: () => runtime.promoteDownload?.(token),
      cancel: () => runtime.cancelDownload?.(token),
    };
  }

  return schedule<NativeReply>(runtime, background, async (signal) => {
    if (!request) return runtime.download(url, raw, timeoutMs, maxBytes);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          reject(cancelled());
          controller.abort();
        },
        { once: true },
      );
      timer = setTimeout(() => {
        reject(new Error('Document request timed out'));
        controller.abort();
      }, timeoutMs);
    });
    const response: WebAppResponse = await Promise.race([
      Promise.resolve().then(() => {
        if (signal.aborted) throw cancelled();
        return request({ url, headers, signal: controller.signal, timeoutMs, maxBytes });
      }),
      timeout,
    ]).finally(() => clearTimeout(timer));
    const fields = normalize(response.headers);
    const document =
      response.status === 200 && response.html && isHTML(fields)
        ? await runtime.importHTML(url, response.html, maxBytes)
        : null;
    return { status: response.status, headers: JSON.stringify(fields), document };
  });
}

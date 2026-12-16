export type MaybePromise<T> = T | PromiseLike<T>;

/** Optional digest index. Methods are always invoked on their original receiver. */
export interface Storage {
  getItem(key: string): MaybePromise<string | null | undefined>;
  setItem(key: string, value: string): MaybePromise<unknown>;
  removeItem(key: string): MaybePromise<unknown>;
}

export type Headers = Readonly<Record<string, string>>;
export type Header = Readonly<{ name: string; value: string }>;

export interface WebAppRequest {
  /** Canonical HTTPS URL without a fragment. */
  readonly url: string;
  readonly headers: Headers;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly maxBytes: number;
}

export interface WebAppResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly html?: string;
}

export interface InlineDocument {
  readonly url: string;
  readonly headers: Headers;
  readonly sha256: string;
  readonly size: number;
}

export interface PreloadResult {
  readonly kind: 'inline' | 'web' | 'passthrough';
  readonly source: 'memory' | 'storage' | 'network' | 'revalidated' | 'webview';
}

export type WebAppEvent =
  | { type: 'resolved'; url: string; result: PreloadResult }
  | { type: 'stored' | 'invalidated'; url: string }
  | { type: 'error'; phase: 'storage' | 'refresh' | 'load' | 'display'; error: unknown };

export interface LoaderOptions {
  /** Exact HTTPS origins owned by the app. No wildcards or paths. */
  origins: readonly string[];
  /** Optional app-owned index of 64-character digests. The native file cache always owns HTML. */
  storage?: Storage;
  /** Change to isolate accounts, environments or incompatible runtimes. */
  namespace?: string;
  /** Additional public representation headers. Never put credentials here. */
  headers?: Headers;
  requestHeader?: Header;
  responseHeader?: Header;
  /** Return false to hand a URL directly to the original WebView. */
  shouldHandle?: (url: string) => boolean;
  /** Optional transport for hosts with their own HTTP stack. Disable redirects. */
  request?: (request: WebAppRequest) => MaybePromise<WebAppResponse>;
  /** Base64 of the uncompressed 65-byte P-256 public point. */
  publicKey?: string;
  /** Additional check for both network responses and persisted documents. */
  verify?: (document: InlineDocument) => MaybePromise<boolean>;
  /** Reject ordinary responses on opted-in URLs instead of allowing web fallback. */
  requireInline?: boolean;
  /** Start a background update after this many ms. */
  staleTimeMs?: number;
  /** Maximum lifetime, clipped by the server's cache policy. */
  maxAgeMs?: number;
  /** Maximum one-shot handoff window for preloaded ordinary HTML. */
  preloadTimeMs?: number;
  maxEntries?: number;
  maxBytes?: number;
  timeoutMs?: number;
  onEvent?: (event: WebAppEvent) => void;
}

export interface DocumentRef {
  readonly id: string;
  readonly sha256: string;
  readonly size: number;
}

export interface NativeReply {
  status: number;
  headers: string;
  document: DocumentRef | null;
  /** Wall time of a completed native handoff, or zero for a live request. */
  receivedAt?: number;
  preloaded?: boolean;
}

export interface Runtime {
  readonly onWarmupChanged?: (listener: (slot: string) => void) => { remove(): void };
  prewarmView?(slot: string): boolean;
  cancelViewWarmup?(slot: string): boolean;
  claimViewWarmup?(slot: string, token: string): boolean;
  releaseViewWarmup?(token: string): boolean;
  startDownload?(
    url: string,
    headers: string,
    timeoutMs: number,
    maxBytes: number,
    namespace: string,
    token: string,
    background: boolean,
    acceptPreload: boolean,
  ): Promise<NativeReply>;
  promoteDownload?(token: string): void;
  cancelDownload?(token: string): void;
  /** 0 = no newer preload, 1 = queued or running, 2 = newer response ready. */
  reconcilePreload?(
    url: string,
    headers: string,
    namespace: string,
    storedAt: number,
    documentId: string,
    responseHeaders: string,
    expiresAt: number,
  ): number;
  discardPreload?(url: string, headers: string, namespace: string): Promise<boolean>;
  download(
    url: string,
    headers: string,
    timeoutMs: number,
    maxBytes: number,
  ): Promise<NativeReply>;
  importHTML(url: string, html: string, maxBytes: number): Promise<DocumentRef>;
  restoreDocument(
    key: string,
    url: string,
    maxBytes: number,
  ): Promise<{ metadata: string; document: DocumentRef } | null>;
  persistDocument(
    key: string,
    id: string,
    metadata: string,
    expected: string,
  ): Promise<boolean>;
  updateMetadata(key: string, expected: string, metadata: string): Promise<boolean>;
  removeDocument(key: string, expected: string): Promise<boolean>;
  contains(id: string): boolean;
  verifySignature(key: string, payload: string, signature: string): Promise<boolean>;
  display(tag: number, id: string, url: string, headers: string): Promise<void>;
  startupFailed(tag: number, url: string): Promise<boolean>;
  readFCP(tag: number, url: string): Promise<number>;
}

export interface Target {
  url: string;
  displayURL: string;
  key: string;
  headers: Headers;
}

export type Resolved =
  | { kind: 'passthrough'; source: 'webview' }
  | {
      kind: 'web' | 'inline';
      source: PreloadResult['source'];
      document: DocumentRef;
      headers: Headers;
      nativePreload?: boolean;
    };

export type URLParser = new (url: string) => {
  href: string;
  origin: string;
  protocol: string;
  hostname: string;
  username: string;
  password: string;
};

# API reference

[Guides](./README.md) · [Web build](./build.md) · [Loading and recovery](./loading.md) · [한국어](./ko.md)

| Import                | Runtime              | Exports                                                |
| --------------------- | -------------------- | ------------------------------------------------------ |
| `react-native-webapp` | React Native         | `createWebApp`, `createMMKVStorage` and client types   |
| `@rn-webapp/unplugin` | Build, ESM           | `webApp` (also default), `inlineHTML`, `InlineOptions` |
| `@rn-webapp/server`   | Node with Fetch APIs | `createWebAppRoute`, `RouteOptions`                    |

Keep the Node and build imports out of Metro. The standalone web packages include their runtime dependencies and have no React Native peers. The original `react-native-webapp/server` and `react-native-webapp/unplugin` exports still work. For the latter, install `unplugin` and `parse5` in the build project, plus `acorn@^8.15.0` for lazy splitting. Rebuild the mobile app with the matching native module whenever you upgrade this preview.

## createWebApp(options)

```ts
import { createWebApp, type WebAppOptions } from 'react-native-webapp';

const options: WebAppOptions = {
  origins: ['https://shop.example'],
  shouldHandle: (url) => url === 'https://shop.example/orders',
};
const app = createWebApp(options);
```

Creates a `WebApp`. Reuse one instance across preloads and screen renders. Throws for an invalid configuration, an unlinked native module or an Android device below API 26.

### WebAppOptions

Only `origins` is required. Durations are nonnegative safe integers in milliseconds unless a narrower range is given. Request and response header names are case-insensitive.

| Field                        | Default                    | Meaning                                                                                                                            |
| ---------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `origins: readonly string[]` | Required                   | Nonempty list of exact HTTPS origins. Include any nondefault port. Paths, queries and wildcards are excluded.                      |
| `shouldHandle(url)`          | Accept eligible URLs       | Return `false` to use ordinary navigation. Receives the normalized URL including the query and excluding the fragment.             |
| `namespace: string`          | `'default'`                | Nonempty cache scope. Change it to separate channels or incompatible builds.                                                       |
| `headers: Headers`           | Empty                      | Public request headers. Per-source or per-preload headers take precedence. The format header is applied last.                      |
| `requestHeader: Header`      | `WebApp-Format: inline-v1` | Header added to native document requests.                                                                                          |
| `responseHeader: Header`     | `WebApp-Format: inline-v1` | Matching response header marks an inline representation.                                                                           |
| `request(request)`           | Native transport           | Optional replacement for document requests. Return a `WebAppResponse` or promise. See [transport](#custom-transport).              |
| `publicKey: string`          | Unset                      | Base64 of an uncompressed P-256 public point (65 bytes). Checks `WebApp-Signature` on marked network and restored documents.       |
| `verify(document)`           | Unset                      | Additional synchronous or asynchronous check. Return `true` to accept the `InlineDocument`.                                        |
| `requireInline: boolean`     | `false`                    | For eligible requests, reject unmarked responses and disable direct browser recovery. Pair with `publicKey` to require signatures. |
| `storage: Storage`           | Unset                      | Optional app-owned digest index. Native files hold the HTML with or without this option.                                           |
| `staleTimeMs: number`        | `60_000`                   | A lookup of a still-valid inline entry at this age starts a background refresh. Zero refreshes on every reuse.                     |
| `maxAgeMs: number`           | `86_400_000`               | Hard reuse limit for inline HTML. An earlier HTTP expiry wins. Zero disables reuse.                                                |
| `preloadTimeMs: number`      | `15_000`                   | Maximum retention of ordinary HTML for one handoff.                                                                                |
| `maxEntries: number`         | `8`                        | Settled JS lookup slots per client, 1–256. Shared native byte and file limits apply independently.                                 |
| `maxBytes: number`           | `4_194_304`                | Decoded document limit in bytes, 1–16,777,216. Match it to your build.                                                             |
| `timeoutMs: number`          | `10_000`                   | Request deadline, 1–120,000. Also limits a custom transport.                                                                       |
| `nativeConfig: NativeConfig` | WebView host               | Existing component, native props and view manager to compose. A custom component must forward its ref to the actual WebView host.  |
| `onPerformance(sample)`      | Unset                      | Observe [mount timing and paint](#performance) for a managed screen.                                                               |
| `onEvent(event)`             | Unset                      | Observe [load and cache events](#events). Throwing in the observer does not change the result.                                     |

### app.nativeConfig

Pass the object to [WebView](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md#nativeconfig) with `source={{ uri }}`. No separate HTML, file path or `baseUrl` is necessary. The adapter forwards the WebView ref and native props. Keep `source`, `newSource` and `ref` out of overrides. [URL handling](./loading.md#which-requests-are-eligible) explains bypass cases.

### app.slot(name, active)

Returns a `NativeConfig` for `<WebView source={{ uri }} nativeConfig={app.slot('orders', open)} />`. Keep the wrapper mounted at the same position and control the parent container's visibility, touches and accessibility. The adapter reserves the `rnwaSlot` native prop. It composes the client's custom host, view manager and remaining props.

When `active` is `false`, an eligible slot creates an empty native view only on request. It withholds the URL, scripts, callbacks and ref. When `true`, it runs the usual loader and recovery path, using the blank host when available. Closing drops that host. Ineligible sources wait until activation and then use regular WebView navigation. Keep the client, source and creation-time settings stable. [Complete example](./webview-warmup.md#react-native)

### app.prewarm(name) and app.cancelPrewarm(name)

`prewarm(name: string): boolean` requests one blank view. `true` confirms acceptance. The view may still be waiting for the matching inactive slot to mount. `cancelPrewarm(name: string): boolean` reports whether the matching pending reservation was cancelled. Neither method fetches a URL or changes an open page. A slot opens on demand if no warmup is available.

Use 1–128 ASCII letters, digits, underscores, dots or hyphens. JS rejects invalid names and non-boolean activation flags. A name is shared process-wide across clients and the [Android and iOS APIs](./webview-warmup.md#native-entry-points). One pending name can be reserved at a time. A repeated hint refreshes its 15-second lifetime. A different name replaces it.

### app.preload(url, headers?)

```ts
const result = await app.preload('https://shop.example/orders', { 'X-Locale': 'ko' });
```

Returns `Promise<PreloadResult>`. Provide the same source headers on the eventual WebView. The fragment can differ. Concurrent loads for one key share a request. A preload does not create a view, execute the page or fetch secondary assets. A failed preload rejects. Only a mounted WebView can retry a URL directly.

| `kind`        | `source`                                        | Meaning                                                                                                                        |
| ------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `inline`      | `network`, `memory`, `storage` or `revalidated` | Accepted inline document. `storage` means a native file. `revalidated` means the server returned 304 for an existing document. |
| `web`         | `network` or `memory`                           | Ordinary HTML. If cacheable, available for a short, one-time handoff.                                                          |
| `passthrough` | `webview`                                       | No prepared document. Leave navigation to the host.                                                                            |

A result describes this lookup. A background refresh or OS eviction can change what the next lookup finds.

### Native preload

Call `WebAppPreloader.preload(url)` on Android or `RNWAPreloader.preload(url)` on iOS before starting React Native. Both return a Boolean immediately. The overloads with `namespace` and `headers` select a specific public variant. Use `cancel` with the same arguments to release the native request. A matching `app.preload` or WebView can share a queued, running or recently completed GET. See [Kotlin, Java, Swift and Objective-C setup](./native-preload.md).

### app.cancelPreload(url, headers?)

Returns `Promise<boolean>`. A `true` result means this client's pending speculative lookup was cancelled. Its `preload` promises reject with an error named `AbortError`. A missing, completed or promoted request returns `false`. Another client or the native host can still use the transfer. With a custom `request` callback, observe its `AbortSignal` to stop the underlying operation.

```ts
const pending = app.preload(uri).catch((error) => {
  if (error.name !== 'AbortError') throw error;
});
// If the user abandons the destination before mounting it
await app.cancelPreload(uri);
await pending;
```

### app.invalidate(url, headers?)

Returns `Promise<void>`. Use the same headers that selected the document. Drops this client's matching document and the shared native handoff, prevents late results from repopulating the entry and queues removal of the file and optional index. An ineligible URL is a no-op. Other clients can finish their own work. WebView reservations, the active page, other clients' memory handles, cookies and browser cache remain intact.

### app.flush()

Returns `Promise<void>` for this client's already queued writes and removals. Call it after `await app.preload(uri)` when a test needs a durable write attempt. It does not wait for pending downloads. Storage failures are reported via `onEvent` and do not block display.

### app.extend(overrides)

Accepts `Partial<WebAppOptions>` and returns a new `WebApp`. Headers and `nativeConfig.props` merge by key. Other fields are replaced, including callbacks and arrays. The new client owns its validation policy and memory slots. Matching clients share native transfers and can reuse files when their full cache keys agree.

```ts
const preview = app.extend({
  namespace: 'preview',
  headers: { 'X-Channel': 'preview' },
  nativeConfig: { props: { javaScriptEnabled: true } },
});
```

### Events

`WebAppEvent` is a discriminated union. URLs in these events omit fragments and may include queries. Avoid logging sensitive values.

| `type`        | Other fields                   | When                                                                                                               |
| ------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `resolved`    | `url`, `result: PreloadResult` | A managed preload or mount resolves. This precedes actual display.                                                 |
| `stored`      | `url`                          | A native write and any digest update completed.                                                                    |
| `invalidated` | `url`                          | Removal finished or was attempted.                                                                                 |
| `error`       | `phase`, `error: unknown`      | `storage`, `refresh`, `load` or `display`. A recoverable error can be followed by a successful browser navigation. |

Use WebView's `onLoad` and `onError` for navigation. A successfully recovered initial failure is observable through `onEvent`. See [failure handling](./loading.md#startup-recovery).

### Performance

Pass `onPerformance(sample: WebAppPerformance)` to `createWebApp` or `extend`. The SDK observes the initial managed mount. For slots, measurement begins at activation and excludes the standby interval. It emits at most one sample, including any retry. It skips plain WebViews outside the configured policy and preload-only work. The SDK drops pending samples when the view unmounts or moves to another page. Your observer runs independently of `onLoad`.

```ts
const app = createWebApp({
  origins: ['https://shop.example'],
  onPerformance({ source, preloaded, resolveMs, navigationMs, fcpMs, fallback }) {
    console.log({ source, preloaded, resolveMs, navigationMs, fcpMs, fallback });
  },
});
```

| Field               | Meaning                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `url`               | Canonical request URL without the fragment. Redact queries before sending telemetry.                                                       |
| `kind` and `source` | Initial [resolution](#apppreloadurl-headers), even after recovery. If resolution fails, the defaults are `passthrough` and `webview`.      |
| `preloaded`         | This mount joined or consumed a native or JS preload. Later ordinary memory hits are separate. A native handoff keeps `source: 'network'`. |
| `fallback`          | The SDK retried after a transport, display or startup failure. A normal browser handoff has `fallback: false`.                             |
| `outcome`           | `loaded` or `error` for the final attempt.                                                                                                 |
| `resolveMs`         | React Native monotonic time from the layout effect to the initial document decision. A completed preload happened before this interval.    |
| `navigationMs`      | Time from resolution to the final native finish or error event. Includes an unsuccessful initial navigation when recovery occurs.          |
| `fcpMs`             | The final document's WebView paint entry in milliseconds from its own navigation start, or `null` when unavailable.                        |

Keep the clocks separate. `resolveMs + navigationMs` measures mount to the final load event. FCP can occur before or after that event. Adding `fcpMs` to the sum double-counts part of the navigation. Only an opted-in observer triggers the fixed native paint query. A missing entry gets one retry after 120 ms and the read times out after 750 ms. Measurement errors do not trigger navigation.

### Custom transport

```ts
type MaybePromise<T> = T | PromiseLike<T>;
type Header = Readonly<{ name: string; value: string }>;
type Headers = Readonly<Record<string, string>>;

interface WebAppRequest {
  readonly url: string;
  readonly headers: Headers;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly maxBytes: number;
}

interface WebAppResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly html?: string;
}

interface InlineDocument {
  readonly url: string;
  readonly headers: Headers;
  readonly sha256: string;
  readonly size: number;
}
```

A `request` override receives `WebAppRequest` and returns `MaybePromise<WebAppResponse>`. Return the original response with redirects disabled. Respect the abort signal, return a UTF-8 string for a 200 HTML response, and omit `html` on a 304. This opt-in path moves document text through JS once. It leaves `window.fetch` inside the page unchanged.

### Storage and createMMKVStorage

```ts
interface Storage {
  getItem(key: string): MaybePromise<string | null | undefined>;
  setItem(key: string, value: string): MaybePromise<unknown>;
  removeItem(key: string): MaybePromise<unknown>;
}
```

Pass an existing string store directly, for example `storage: AsyncStorage`. The value is a 64-character SHA-256 hex digest. A missing digest prevents a new client from using the file. Native cache files and JS index keys have independent lifetimes.

```ts
import { createMMKVStorage } from 'react-native-webapp';

const indexed = app.extend({ storage: createMMKVStorage(mmkv) });
```

`createMMKVStorage(mmkv): Storage` adapts `getString`, `set` and either `remove` or `delete`. MMKV is optional.

## Build plugin

Import `webApp` from `@rn-webapp/unplugin`. Use `webApp.vite(options?)`, `webApp.rollup(options?)` or `webApp.rolldown(options?)`. The bundler must emit an HTML asset. By default each entry chunk must be self-contained. [Build examples and troubleshooting](./build.md)

### InlineOptions

| Field                         | Default               | Meaning                                                                                                                                          |
| ----------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entry`                       | `'index.html'`        | HTML path in the output bundle.                                                                                                                  |
| `fileName`                    | `'index.inline.html'` | Additional output path. Existing output names are rejected.                                                                                      |
| `base`                        | Vite base or `'/'`    | Public base for asset resolution. End the path with `/`.                                                                                         |
| `inline.entry`                | `true`                | Embed emitted JS. Set false to keep the entry script at its public URL.                                                                          |
| `inline.css`                  | `true`                | Embed linked styles. Set false to keep emitted CSS at its public URL.                                                                            |
| `inline.dynamicImports`       | `true`                | Require dynamic dependencies to be bundled into the entry. Set false to allow [deferred chunks](./build.md#defer-features).                      |
| `budget.raw`, `budget.brotli` | See below             | Decoded and Brotli byte limits. Each value overrides the matching legacy limit.                                                                  |
| `report`                      | `false`               | Emit `webapp-report.json` in the bundler output.                                                                                                 |
| `onReport(report)`            | Unset                 | Receive a `BuildReport` in memory. Includes `html` sizes and `files` with delivery mode, sizes and module contributions.                         |
| `maxBytes`                    | `4_194_304`           | Hard limit on the decoded HTML's UTF-8 byte count.                                                                                               |
| `maxBrotliBytes`              | Unset                 | Fail the build if the compressed document exceeds this budget.                                                                                   |
| `brotliQuality`               | `11`                  | Integer from 0 to 11 for size reporting and the budget. Match the deployed encoder.                                                              |
| `detectStartupErrors`         | `true`                | Insert one error listener script before the first script. Include it when generating CSP hashes. Disable for exact reproduction of older assets. |
| `onSize(size)`                | Unset                 | Receive `rawBytes`, `gzipBytes` and `brotliBytes` after the decoded size check.                                                                  |
| `allowRemoteAsset(url, type)` | Unset                 | Return `true` for selected root-relative or HTTPS URLs of type `image`, `media` or `css-url`. Font preload links use `css-url`.                  |

`inlineHTML(bundle, options?): string` applies the same transformation to an in-memory output map and returns HTML. Keys are emitted file names. Assets supply `{ type: 'asset', source: string | Uint8Array }` and JS chunks supply `{ type: 'chunk', code, imports, dynamicImports }`. This function never reads paths from disk. The plugin handles output naming and emission.

## createWebAppRoute(options)

Import from `@rn-webapp/server`. Returns `(request: Request) => Response`. Create one handler per canonical public URL at startup.

| `RouteOptions` field              | Default                    | Meaning                                                                                     |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------- |
| `url`                             | Required                   | Absolute HTTPS URL, including any query, without credentials or a fragment.                 |
| `html`                            | Required                   | Nonempty ordinary web document.                                                             |
| `inlineHtml`                      | Required                   | Nonempty inline document from the same build.                                               |
| `requestHeader`, `responseHeader` | `WebApp-Format: inline-v1` | `Header` objects matching the client configuration.                                         |
| `privateKey`                      | Unset                      | P-256 private key as PEM text or a Node private `KeyObject`. Keep it outside public assets. |
| `maxAgeSeconds`                   | `3600`                     | Nonnegative integer. Controls the HTTP cache lifetime in seconds for both variants.         |
| `contentSecurityPolicy`           | Unset                      | CSP string for both responses. Authorize the final inline scripts and styles.               |

The handler supports GET and HEAD, distinct weak ETags, conditional 304 replies and `Vary`. A different URL returns 404. An unsupported method returns 405. It serves only the document. Your HTTP server handles compression, static assets and APIs.

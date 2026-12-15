# How a URL reaches the WebView

```text
WebApp.preload(url) ─┐
                     ├─ resolve(url, headers) ─┬─ native document handle
WebView mount ───────┘                         ├─ native file + optional digest index
                                               └─ native GET
                                                    ├─ plain HTML → one handoff
                                                    ├─ marked HTML → verify → display + persist
                                                    ├─ 304 → reuse validated bytes
                                                    └─ redirect or stateful response → WebView navigation
```

## Ownership

- The RN host decides when to preload or mount. [The adapter](../src/adapter.tsx) decorates the [WebView nativeConfig](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md#nativeconfig). It receives both source shapes, preserves the configured view manager and forwards the ref to the existing host. The SDK registers no replacement WebView and modifies no global prototypes.
- [The loader](../src/core/loader.ts) chooses representations, shares in-flight work, validates metadata, schedules persistence and applies freshness rules. React props never contain the downloaded HTML.
- [Android](../android/src/main/java/com/reactnativewebapp/RNWebAppModule.java) uses a credential-free OkHttp client. [iOS](../ios/RNWADownload.m) uses an ephemeral URLSession. Neither follows redirects. Both bound decoded bytes, compute SHA-256 and keep native handles in a bounded cache. The host can replace the transport with a JS request callback.
- The web page owns routing, rendering and API requests. Use same-origin endpoints or configure CORS for the web origin. Fetch, cookies and XHR retain browser semantics inside the page. Preload does not execute the app or make its API requests.

## Options

Options apply to `createWebApp(options)` and `app.extend(overrides)`. Keep client instances stable. Only `origins` is required.

| Option                            | Default                                    | Purpose                                                                                                                      |
| --------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `origins`                         | required                                   | Exact HTTPS origins, including ports. Supply ASCII or punycode hostnames.                                                    |
| `shouldHandle(url)`               | accept in-scope URLs                       | Select public routes. Return false to preserve the original WebView navigation.                                              |
| `storage`                         | none                                       | Optional string KV index of digests. Native files always own the bytes.                                                      |
| `namespace`                       | `default`                                  | Separate channels, storage schema versions and account scopes.                                                               |
| `headers`                         | none                                       | Public representation headers. Per-source headers override these.                                                            |
| `requestHeader`, `responseHeader` | `{name:'WebApp-Format',value:'inline-v1'}` | Change either side of content negotiation independently.                                                                     |
| `request`                         | native GET                                 | Supply a custom transport with URL, headers, abort signal, timeout and size limit. Return status, headers and optional HTML. |
| `publicKey`                       | none                                       | Verify marked HTML against a pinned P-256 key, including on restore.                                                         |
| `verify(document)`                | none                                       | Additional sync or async validation over URL, headers, digest and byte length.                                               |
| `requireInline`                   | false                                      | Reject unmarked or unsupported responses on eligible requests. Excluded sources still use WebView directly.                  |
| `staleTimeMs`                     | 60,000                                     | Start a conditional background update on a later lookup.                                                                     |
| `maxAgeMs`                        | 86,400,000                                 | Hard limit on reuse. An earlier HTTP expiry wins.                                                                            |
| `preloadTimeMs`                   | 15,000                                     | Maximum one-shot handoff time for ordinary HTML.                                                                             |
| `maxEntries`                      | 8                                          | Number of settled memory entries per client. Native bytes also have a shared 32 MiB budget, subject to eviction.             |
| `maxBytes`                        | 4 MiB                                      | Decoded UTF-8 limit per document, up to 16 MiB.                                                                              |
| `timeoutMs`                       | 10,000                                     | Native request deadline and custom transport abort deadline.                                                                 |
| `nativeConfig`                    | original host                              | Compose existing component, props and view manager. Keep source and ref under WebView control.                               |
| `onEvent`                         | none                                       | Observe `resolved`, `stored`, `invalidated` and `error`. Avoid logging sensitive URLs.                                       |

### Request and cache identity

Only the top-level source GET is eligible. Static HTML, POST bodies, incognito, explicit credentials, unsupported headers and out-of-scope URLs bypass the loader. WebView session cookies are not part of the initial native request. Exclude cookie-dependent endpoints with `shouldHandle`.

The key contains a schema version, namespace, canonical HTTPS URL, sorted normalized request headers, expected format, verification key and whether an app index is in use. Both origin and path are significant. Query strings stay in the key. Fragments are restored when displaying and never sent over HTTP. Keys contain those public fields in cleartext. Keep secrets out of URLs and header variants.

For a matching preload, pass the same extra headers as the source to `app.preload(url, headers)` or set them on the client. Concurrent callers share one promise per key. A warm document can display while a refresh runs. A later open sees the updated entry. Changing the top-level URL starts a new document and remounts the inner host to isolate stale callbacks.

### Storage and refresh

The default lookup order is a native memory handle, a native file, then the server. A file hit avoids downloading the document after an app relaunch. A memory hit also avoids opening the file. Android uses a size-bounded LRU. The [iOS document store](../ios/RNWADocumentStore.m) evicts the least recently used handles before publishing a new one. Both have a 32 MiB byte budget. iOS additionally bounds the number of handles at 128. A handle can disappear while other documents load. The next lookup checks the file when the memory entry is gone. Native code computes the body digest and verifies a pinned signature before WebView delivery. The JS loader receives metadata and a handle. There is no native method to export document text to JS. Custom JS transports can still supply HTML in the opposite direction.

- [Android](../android/src/main/java/com/reactnativewebapp/DocumentFiles.java) uses the internal [cache directory](https://developer.android.com/training/data-storage/app-specific#internal-remove-cache). [Apple platforms](../ios/RNWADocumentFiles.m) use [Library/Caches](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/FileSystemOverview/FileSystemOverview.html). Both use the relative path `react-native-webapp/v2/<sha256-of-key>.rnwa`. The SDK never opens a page-provided path or navigates to a file URL.
- The versioned file contains four magic bytes (`RNW2`), a big-endian 32-bit metadata length, a UTF-8 JSON manifest of at most 64 KiB, and raw HTML bytes. The manifest binds the cache key, timestamp, response headers and body digest. Both platforms validate lengths before accepting a record. The loader rechecks the key, digest, age, marker, and configured signature or verifier before showing a restored page.
- A serial native queue writes a complete replacement and commits it atomically. [The JS coordinator](../src/core/storage.ts) orders writes and removals by key across clients in the same runtime. A failed disk write emits an error while the live page remains usable. A corrupt or reclaimed file triggers a fresh request. Pruning after writes keeps at most 128 documents or 64 MiB, favoring recently read files. The OS can reclaim cache space independently.
- The optional `storage` adapter indexes keys by SHA-256 digest. It receives no document text. An index miss skips the file. A mismatch triggers a fresh request. The index has a distinct cache namespace from the unindexed default. A KV reset does not delete native files or evict an existing memory handle. File pruning can leave an obsolete pointer until the next lookup.
- Invalidate through the owning client to drop its memory entry, cancel reuse of a late response, and remove the disk record and any index entry. Independent clients can still have active handles. Switch namespaces when changing accounts or trust boundaries. Keep secrets and personalized HTML out of every cache.
- Only verified, cacheable inline responses are persisted. `private`, `no-store`, `no-cache`, zero lifetime, cookies and unkeyed Vary fields prevent reuse. A response already being delivered to callers can finish. A prepared ordinary response is consumed once.
- The first reuse after `staleTimeMs` can display the old document and start an update. Expired entries wait for a response. The loader uses the representation's ETag, rechecks a 304 and retries without a validator if the native bytes were evicted.
- A valid ordinary response during refresh replaces the cached inline entry. An invalid marked response never falls back to executing that body. A failed background update preserves the last accepted entry until expiry.
- A custom request must return the original response without following redirects. The JS transport receives text and incurs JS copies. The native client is preferable for large documents.
- This preview implements conditional delivery and replacement. It does not implement release sequencing, crash rollback, bundle deltas, a service worker cache or an offline guarantee after hard expiry.

## Build and delivery

The [unplugin](../src/build/unplugin.mts) reads emitted assets using parse5. Set `entry`, `fileName` and `base` if your app uses custom paths. Keep the initial JS self-contained. Configure a build that produces one JS entry without static or dynamic chunk edges. Inlining CSS changes relative URL resolution, so use data URLs for critical small assets and allow explicit root-relative or HTTPS paths for selected media and CSS URLs. An allowlisted `<link rel="preload" as="image">` or `as="font"` with a single URL survives inlining. Font links use the `css-url` callback type. Set the same URL and CORS mode as the eventual consumer to avoid downloading it twice. Other preload links and prefetch links are removed. The plugin does not inspect runtime fetches or rewrite dynamic JS strings. Audit the resulting network waterfall.

`maxBytes` limits decoded HTML. `maxBrotliBytes` gates transfer size. Use `brotliQuality` from 0 to 11 to match the production encoder. The default is 11. The optional `onSize` callback receives raw, gzip and Brotli byte counts. Computed compression is a build estimate. Verify content encoding on the deployed route.

A [route](../src/build/server.ts) binds an exact URL to two immutable bodies. Both use distinct weak ETags, `Vary: WebApp-Format, Accept-Encoding` and `Cache-Control: public, max-age=3600, no-transform` by default. Handle each query variant explicitly. Proxies must key both variants separately or bypass shared document caching. [Cloudflare automatically changes Accept-Encoding](https://developers.cloudflare.com/fundamentals/reference/http-headers/#accept-encoding) and [its analytics injection can change HTML](https://developers.cloudflare.com/web-analytics/get-started/). Keep transformations off on signed routes. The demo bypasses the CDN HTML cache and keeps the device cache active. The demo server serves only its built pages, hashed assets, health and size metadata.

### Signing

The optional `WebApp-Signature` is base64 DER ECDSA over SHA-256 with a P-256 key. [The canonical payload](../src/core/protocol.ts) joins the protocol version, canonical URL without a fragment, lowercase hex SHA-256 of decoded HTML and a JSON string of the selected replay headers with newlines. Changing the payload, URL or signed response policy invalidates the signature. This proves publisher integrity for those fields. It provides no protection against replay of an older valid release. A hash alone detects accidental corruption.

Use a separate key per trust boundary. [The release builder](../demo/release.mjs) demonstrates offline signing and extracts a base64 uncompressed public point, including its 0x04 prefix. Pin that public value via your native app release. The demo's metrics endpoint is informational. Never obtain the trust anchor from the document response itself. Store the secret outside the repository and image.

## Platform limits

- iOS 15.1+ passes bytes to [WKWebView.loadSimulatedRequest](https://developer.apple.com/documentation/webkit/wkwebview/loadsimulatedrequest%28_%3Aresponse%3Aresponsedata%3A%29). Android 8+ temporarily installs a [main-document interceptor](../android/src/main/java/com/reactnativewebapp/DocumentClient.java) and restores the host's client. Both use the original HTTPS URL and selected response headers. The platform must receive and verify the full body first.
- Redirection cannot be represented by Android [WebResourceResponse](https://developer.android.com/reference/android/webkit/WebResourceResponse). Redirects, cookies and unsupported response types can require another navigation through WebView. Session-dependent pages should opt out up front. A regular page can still receive host-provided WebView callbacks. Validate bridge messages and navigation in the host.
- Preload prepares bytes. The existing WebView is created on mount. Browser reload, back/forward, internal links, subresources, service workers and browser caches remain outside the loader. Path-level KV separation does not partition web cookies or localStorage.
- The adapter depends on WebView's internal source host module and its ref resolving to a native view containing WKWebView or android.webkit.WebView. React Native's iOS registry lookup uses `viewRegistry_DEPRECATED`. Re-run the [device checks](../test/device/README.md) when upgrading either peer.

# react-native-webapp

Preload a URL, then open it in your existing [React Native WebView](https://github.com/react-native-webview/react-native-webview). A compatible server can return a single HTML document with its JavaScript and CSS inline. The next visit can use native memory or a verified file in the app cache. HTML stays native from the network or disk to the WebView.

[Live calculator](https://webapp.jingjing2222.com/) · [Architecture](./docs/architecture.md) · [What to inline](./docs/budget.md) · [Device measurements](./test/field/README.md) · [한국어](./docs/ko.md) · [MIT](./LICENSE)

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({ origins: ['https://shop.example'] });

export const prepareOrders = () => app.preload(uri);

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

Create the client outside render. Call `prepareOrders()` when navigation is likely. The screen works without this call and can mount before it finishes. Preloading downloads or restores a document without running its scripts. The WebView retains its normal ref, event handlers, injected JavaScript and navigation controls.

## Try the preview

This branch contains a source preview. There is no npm release yet. With Node 24, run these commands in a checkout of the implementation branch.

```sh
npm ci
npm run check
npm pack
```

Install the resulting tarball and `react-native-webview` in your app, install iOS pods and rebuild the native app. See the [typed example](./example/App.tsx) for a working URL and pinned demo key. On WebView releases whose TypeScript definitions default the props generic to `undefined`, use `<WebView<object> ... />` in strict mode.

The target is React Native's New Architecture on iOS 15.1+ and Android 8+ (API 26). The peer range starts at RN 0.81 and react-native-webview 13.16. The device tests used RN 0.89.0 and WebView 14.0.1. A native rebuild is required.

## Native file cache

The example above already persists eligible documents. Keep the same client for a memory hit. A new client or process can restore a document from the app cache directory. The OS can remove these files under storage pressure. An absent, invalid or expired entry requires a server round trip.

Native code owns the bytes, SHA-256 digest, signature verification and WebView delivery. The SDK sends handles, request information and response metadata across the React Native boundary. If you explicitly supply a JavaScript `request` override, its response text passes through JS once.

The file cache holds up to 64 MiB or 128 documents, with a separate 32 MiB memory budget. Only public, cacheable, marked HTML is eligible. See the [cache format and lifetime rules](./docs/architecture.md#storage-and-refresh).

Call `await app.flush()` to wait for the client's outstanding file writes. Rendering can proceed while a write is in flight. Use `await app.invalidate(uri)` to remove the current client's entry and the corresponding file. Browser caching for secondary assets follows normal WebView rules.

### Optional app index

Omit `storage` for the shortest path. If an existing KV store controls your application's cache lifecycle, pass it as an optional index. Each key holds a 64-character digest. The HTML and metadata stay in a single native file. A missing index entry prevents reuse of that file by a new client. Use `invalidate` to delete the file as well. Both sync and async stores work.

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createWebApp } from 'react-native-webapp';

const app = createWebApp({
  origins: ['https://shop.example'],
  namespace: 'shop-production-v1',
  storage: AsyncStorage,
  shouldHandle: (url) => url === 'https://shop.example/orders',
});
```

```ts
interface Storage {
  getItem(key: string): string | null | undefined | PromiseLike<string | null | undefined>;
  setItem(key: string, value: string): unknown;
  removeItem(key: string): unknown;
}
```

For MMKV, pass `storage: createMMKVStorage(mmkv)`. The adapter accepts both `remove` and `delete`. Storage reads and writes are method calls, so a store that uses `this` also works.

## Extend a client

```ts
const orders = app.extend({
  headers: { 'X-Channel': 'beta' },
  namespace: 'shop-beta',
  staleTimeMs: 30_000,
  maxAgeMs: 3_600_000,
  nativeConfig: {
    props: { javaScriptEnabled: true },
  },
  onEvent(event) {
    if (event.type === 'error') console.warn(event.phase, event.error);
  },
});
```

Use the same instance for `orders.preload(uri)` and `orders.nativeConfig`. Each extension has its own active requests and memory cache. It inherits options, merges headers and native props, and can replace callbacks, transport, storage or the host component. Supply an existing `nativeConfig` when creating or extending the client. A custom component must forward its ref to the native WebView host. [Options and lifecycle](./docs/architecture.md#options)

## Serve one URL

A regular GET returns your web page. The SDK sends `WebApp-Format: inline-v1`. A matching **response** header opts the document into validation and caching. Ordinary public HTML is displayed once. Only validated inline responses are eligible for persistent storage.

```sh
npm install -D unplugin parse5
```

```js
// vite.config.mjs, Vite 8
import webApp from 'react-native-webapp/unplugin';

export default {
  plugins: [
    webApp.vite({
      maxBrotliBytes: 100_000,
      brotliQuality: 6, // Match the server encoder.
      allowRemoteAsset: (url, kind) => kind === 'image' && url.startsWith('/media/'),
    }),
  ],
  build: { rolldownOptions: { output: { codeSplitting: false } } },
};
```

The plugin leaves `index.html` and its assets intact and emits `index.inline.html`. It also accepts Rollup and Rolldown bundles that already contain an HTML asset. Allowlisted image and font preloads can start early. The plugin rejects unresolved script dependencies. Keep features that need their own chunk on a separate screen or supply a separate entry build. [Build and delivery](./docs/architecture.md#build-and-delivery)

```ts
// Node, using the Fetch API. Construct the handler once for each canonical URL.
import { readFileSync } from 'node:fs';
import { createWebAppRoute } from 'react-native-webapp/server';

export const serveOrders = createWebAppRoute({
  url: 'https://shop.example/orders',
  html: readFileSync('dist/index.html', 'utf8'),
  inlineHtml: readFileSync('dist/index.inline.html', 'utf8'),
  privateKey: readFileSync(process.env.SIGNING_KEY_FILE!, 'utf8'),
});
// const response = serveOrders(request);
```

**Use public, credential-free GET routes that you control.** Pin a P-256 public key in the app for signed deployments and set `requireInline: true` if a missing marker must fail. With no key, HTTPS and the app sandbox are the trust boundary. Keep tokens, personalized data and login pages out of the document cache. The host remains responsible for authorization of its own bridge callbacks.

[Run the demo and tests](./CONTRIBUTING.md) · [Platform limits](./docs/architecture.md#platform-limits)

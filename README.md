# react-native-webapp

Build a React screen into one HTML file, preload its URL, and open it in [React Native WebView](https://github.com/react-native-webview/react-native-webview). The browser and the app share one HTTPS URL. Your page keeps its origin, so relative links and `fetch('/api/orders')` work the same way in both.

[Documentation](./docs/README.md) · [API reference](./docs/api.md) · [Build guide](./docs/build.md) · [한국어](./docs/ko.md) · [Live demo](https://webapp.jingjing2222.com/) · [MIT](./LICENSE)

## Open a screen

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({
  origins: ['https://shop.example'],
  shouldHandle: (url) => url === uri,
});

export function prepareOrders() {
  return app.preload(uri);
}

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

Keep the client outside render. Call `prepareOrders()` when the user is likely to open the screen. Navigation can start immediately. A mount shares any pending preload. Without a preload, the screen resolves the same URL on demand.

You can also start the GET before React Native launches. Call `WebAppPreloader.preload(uri)` on Android or `RNWAPreloader.preload(uri)` on iOS. The WebView above can take the result directly. There is no need for a second call in JS. [Native setup, priorities and cancellation](./docs/native-preload.md)

- **First visit.** The native client requests the URL with `WebApp-Format: inline-v1`. A matching response header selects the inline build. Ordinary public HTML is displayed once.
- **Next visit.** The client checks native memory and the app's cache directory before the network. HTML stays native through download, verification, storage and display. No JS storage library is required.
- **Startup failure.** By default the SDK retries the original URL once through the regular WebView, without the format header. The build plugin can also detect uncaught startup exceptions. [Recovery rules and exceptions](./docs/loading.md#startup-recovery)

## Install the preview

This is a source preview. The package has not been released on npm. Use Node 24 to build the three tarballs from the [source repository](https://github.com/jingjing2222/react-native-webapp).

```sh
git clone https://github.com/jingjing2222/react-native-webapp.git
cd react-native-webapp
npm ci
npm pack
npm pack --workspaces
```

| Project                  | Package               | Install from the checkout                          |
| ------------------------ | --------------------- | -------------------------------------------------- |
| React Native             | `react-native-webapp` | `react-native-webapp-0.1.0.tgz`                    |
| Vite, Rollup or Rolldown | `@rn-webapp/unplugin` | `rn-webapp-unplugin-0.1.0.tgz` as a dev dependency |
| Node server              | `@rn-webapp/server`   | `rn-webapp-server-0.1.0.tgz`                       |

The two web packages have no React Native dependency. Existing projects can keep the `react-native-webapp/unplugin` and `react-native-webapp/server` imports. See the [compatibility notes](./docs/api.md).

In your React Native app, install the native tarball and WebView, run your usual iOS pod install and rebuild the app.

```sh
npm install /path/to/react-native-webapp-0.1.0.tgz react-native-webview
cd ios && pod install
```

Targets the New Architecture on Android 8+ and iOS 15.1+. Tested with React Native 0.89.0 and react-native-webview 14.0.1. See the [working example](./example/App.tsx) for a signed demo and forwarded ref.

## Build the web app

Install the `@rn-webapp/unplugin` tarball in the web project. Use a dedicated entry for the initial route. This Vite 8 configuration produces an ordinary web build and `dist/index.inline.html`.

```js
// vite.config.mjs
import webApp from '@rn-webapp/unplugin';

export default {
  plugins: [webApp.vite({ budget: { brotli: 100_000 }, brotliQuality: 6, report: true })],
  build: {
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
};
```

Include the runtime, first route and critical CSS. Keep personal data behind an API. Start with a compressed budget that fits your screen and test it on your network. [Build recipes](./docs/build.md) · [Measurements](./docs/budget.md)

For deferred features, keep code splitting enabled and set `inline: { dynamicImports: false }`. The [lazy-loading guide](./docs/build.md#defer-features) covers shared React modules, CSP, and how long to keep old chunks. Use [`onPerformance`](./docs/api.md#performance) to check which source supplied the first page, whether it reused a preload, and when the WebView painted.

## Serve both builds at one URL

```ts
import { readFileSync } from 'node:fs';
import { createWebAppRoute } from '@rn-webapp/server';

export const serveOrders = createWebAppRoute({
  url: 'https://shop.example/orders',
  html: readFileSync('dist/index.html', 'utf8'),
  inlineHtml: readFileSync('dist/index.inline.html', 'utf8'),
});
// In your GET handler, return serveOrders(request).
```

Serve the ordinary build's JS and CSS at their emitted paths. The helper selects the response, sets `Vary` and handles conditional GETs. Use public, credential-free documents. For signed deployments, configure `privateKey` on the server and pin `publicKey` in the app. Use `requireInline: true` when the app must reject unsigned web fallback.

## Customize the loader

```ts
const beta = app.extend({
  namespace: 'shop-beta',
  headers: { 'X-Channel': 'beta' },
  staleTimeMs: 30_000,
  onEvent(event) {
    if (event.type === 'error') console.warn(event.phase, event.error);
  },
});
```

Use the same client for `preload` and `nativeConfig`. The adapter preserves refs, navigation handlers, injected scripts and custom native props. File storage is automatic. The OS can reclaim these files. [Storage and refresh](./docs/architecture.md#storage-and-refresh) covers eviction and the optional digest index.

[API reference](./docs/api.md) · [How loading works](./docs/loading.md) · [Host preparation experiment](./docs/premount.md) · [Contributing](./CONTRIBUTING.md)

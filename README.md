# react-native-webapp

Build a React screen into one HTML file, preload its URL, and open it in [React Native WebView](https://github.com/react-native-webview/react-native-webview). The browser and the app share one HTTPS URL. Your page keeps its origin, so relative links and `fetch('/api/orders')` work the same way in both.

[Documentation](./docs/README.md) · [API reference](./docs/api.md) · [Build guide](./docs/build.md) · [Benchmarks](#benchmarks) · [한국어](./docs/ko.md) · [Live demo](https://webapp.jingjing2222.com/) · [MIT](./LICENSE)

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

## Warm an empty WebView

If the next screen can stay mounted, call `app.prewarm('orders')` before it opens. Keep this WebView in the same React position inside a container that hides it and disables touches while closed.

```tsx
<WebView source={{ uri }} nativeConfig={app.slot('orders', open)} />
```

The adapter creates one blank host on demand. Setting `open` to `true` loads the URL in that host. Closing releases the used view. A hint lasts 15 seconds and `app.cancelPrewarm('orders')` cancels it. Use `app.preload(uri)` separately to prepare the document.

Kotlin and Swift can request the same slot before RN starts. Android can also start its WebView engine at that point. Both platforms create the actual view when React Native WebView mounts the matching host. [Full example and native APIs](./docs/webview-warmup.md)

## Benchmarks

With an 80 ms delay per response at 10 Mbps, a first visit in `react-native-webview` took **1.73× as long on Android** and **1.90× as long on iOS** as opening the same React screen from the native file cache.

We measured from the request to mount a new WebView to first contentful paint (FCP). The regular WebView fetched HTML, JS and CSS with an empty cache. The inline build bundled them into one signed document (65.6 KB with Brotli). A file hit restored that document without a network request.

| Network        | Platform                                       | WebView first visit | Inline first visit | Native file hit | Saved vs WebView first visit |
| -------------- | ---------------------------------------------- | ------------------: | -----------------: | --------------: | ---------------------------: |
| 10 Mbps, 80 ms | [Android](./docs/measurements/paced-tables.md) |            292.5 ms |           282.7 ms |        169.1 ms |         **123.4 ms (42.2%)** |
| 10 Mbps, 80 ms | [iOS](./docs/measurements/ios-paced-tables.md) |            476.0 ms |           249.5 ms |        250.0 ms |         **226.0 ms (47.5%)** |
| Public HTTPS   | [Android](./docs/measurements/field-tables.md) |          1,331.4 ms |           286.5 ms |        157.3 ms |       **1,174.1 ms (88.2%)** |
| Public HTTPS   | [iOS](./docs/measurements/ios-field-tables.md) |            933.0 ms |           264.5 ms |        234.0 ms |         **699.0 ms (74.9%)** |

Each time is the median of 12 runs on an Android 14 emulator or an iPhone 16 simulator running iOS 26.5. The release app was already running. The file hit excludes the earlier download and write.

Timings varied more over public HTTPS. Browser caching can also close the gap. At 10 Mbps, the regular Android WebView took 169.1 ms when it reused JS and CSS, matching the native file hit.

Run `npm run check:field` to verify the [recorded samples and summaries](./test/field/README.md). See also [native preload and app startup](./docs/preload-results.md) and [한국어 측정 결과](./docs/results.ko.md).

### Preparing the view as well

In a separate test, both paths used the same 65.6 KB compressed page already in native memory. We gave the slot about 500 ms to create an empty WebView. The times below start at screen activation and end at FCP, excluding preparation.

| Platform            | Create on open | Warm slot | Warm faster |
| ------------------- | -------------: | --------: | ----------: |
| Android 14 emulator |       187.3 ms |  168.4 ms | 17/20 pairs |
| iOS 26.5 simulator  |       290.5 ms |   57.5 ms | 20/20 pairs |

These medians measure a running app. A hidden view costs memory and can go unused. Run `npm run check:slots` to reproduce the [medians, p90s and paired results](./docs/webview-warmup.md#measurements).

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

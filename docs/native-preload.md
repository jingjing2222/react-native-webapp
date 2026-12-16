# Start a document request before React Native

Use this when native code already knows which public page the user is about to open. The host can start the GET during app startup or in a native navigation handler. The SDK creates no WebView and executes no page code during preload.

To prepare the empty host as well, request a [WebView slot](./webview-warmup.md#native-entry-points) from Kotlin or Swift.

## Android

Call the static API from Kotlin or Java. It needs no Activity, React context or JS runtime.

```kotlin
import com.reactnativewebapp.WebAppPreloader

// In MainApplication
override fun onCreate() {
    super.onCreate()
    WebAppPreloader.preload("https://shop.example/orders")
    loadReactNative(this)
}
```

Keep your existing React Native initialization. The Java call is `WebAppPreloader.preload(url);`. Call `WebAppPreloader.cancel(url)` if the native destination is abandoned.

## iOS

With the standard CocoaPods setup, add this import to the app's Objective-C bridging header. If your target has no bridging header yet, create one and set **Objective-C Bridging Header** in the app target's build settings to its path.

```objc
#import <RNWebApp/RNWAPreloader.h>
```

Call the preloader in `application(_:didFinishLaunchingWithOptions:)` before starting the React Native factory. Keep the rest of your launch method intact.

```swift
let url = "https://shop.example/orders"
_ = RNWAPreloader.preload(url)
```

Use `RNWAPreloader.cancel(url)` to release the native request. Objective-C callers can use `[RNWAPreloader preloadURL:url]` and `[RNWAPreloader cancelURL:url]`.

## Open the screen

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({
  origins: ['https://shop.example'],
  shouldHandle: (url) => url === uri,
});

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

There is no need to call `app.preload(uri)` in JS as well. If a JS navigation handler does call it, both callers use the same native transfer. A mount promotes a queued or active preload. Check `onPerformance` for `preloaded: true`. A native response taken directly from the transport has `source: 'network'` even if the GET finished before the mount.

## Select the same representation

The default namespace is `default`. The native API adds `WebApp-Format: inline-v1`. Pass the same namespace and public header values on both sides when the response varies.

```kotlin
val fields = mapOf("X-Locale" to "ko")
WebAppPreloader.preload(url, "shop", fields)
// Later, if abandoned
WebAppPreloader.cancel(url, "shop", fields)
```

```swift
let fields = ["X-Locale": "ko"]
_ = RNWAPreloader.preload(url, namespace: "shop", headers: fields)
// Later, if abandoned
_ = RNWAPreloader.cancel(url, namespace: "shop", headers: fields)
```

```ts
const shop = createWebApp({
  origins: ['https://shop.example'],
  namespace: 'shop',
  headers: { 'X-Locale': 'ko' },
});
```

- Use a canonical, percent-encoded HTTPS URL. The origin, path, query including its order, namespace and normalized request headers identify the GET. A fragment such as `#today` selects the display URL only. Header names are case-insensitive.
- Supply a different `WebApp-Format` value explicitly if needed. If you rename the negotiation header, start that variant from JS. A custom JS `request` callback owns a separate transport.
- Choose app-owned, public routes in native code. The initial GET happens before JS can evaluate `origins` or `shouldHandle`. Map external input to a known route. Never pass an arbitrary deep link, credentials, account data or a private API endpoint. The native client follows no redirects and sends no session cookies.

## Sharing and cancellation

Each app process has one registry for the built-in HTTP transport. Native callers, RN clients and clients created with `extend` can join the same queued or running GET in either order. They share response bytes. Each client still applies its own allowlist, format, size, signature and `verify` checks. Conditional requests use their own validator. The file cache keeps its [full policy key](./architecture.md#request-and-cache-identity).

| Call                               | Result                                                                                                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native `preload`                   | Returns immediately. `true` means admitted or already available. `false` means invalid input or a full native queue. It gives no guarantee of success.                 |
| Native `cancel`                    | Releases the native interest in that variant. Repeated native starts are idempotent. A subscribed RN client can still finish.                                          |
| `app.cancelPreload(url, headers?)` | Cancels that client's outstanding speculation. Pending JS preload promises for the same key reject with `AbortError`. A mount that took over the request is protected. |
| `app.invalidate(url, headers?)`    | Retires the shared handoff and this client's cached document, including the native file and optional index. Other clients keep their own live handles.                 |

A transfer stops when the last interested party leaves. New background requests run two at a time. The scheduler reserves a third transfer slot for foreground work and starts visible screens first. Promoting a request reuses its connection and bytes. Android signature verification runs on a separate worker. A custom JS transport has its own two-request background queue and receives an `AbortSignal`.

## Lifetime and storage

- A native start uses a 10-second transport timeout and a 4 MiB decoded body limit. The initiating request sets the transfer limits. Later clients still enforce their own byte limit and can time out sooner. Queue time precedes the network timeout.
- Up to eight native hints can be admitted at once. The process keeps up to two completed bodies of at most 4 MiB each for up to 15 seconds. Memory eviction, expiry or process exit can require another GET. The server's cache rules and the client's lifetime still apply. The original receipt time travels with the handoff.
- Ordinary public HTML gets one handoff. A completed, reusable inline response can serve several consumers. An unclaimed native response stays in memory. The loader persists only accepted, cacheable inline HTML after a client validates it. A cancelled preload never erases a previously stored file.
- An explicit JS preload that finds a fresh verified file can share its native handle with a later native caller. A newer native response takes precedence over an older file. While a preload is still running, a screen with a usable inline document can display it immediately and join the update in the background. An explicit preload waits for the shared result.
- Calling the native API on every launch can spend bandwidth on a screen that already has a usable file. Prefer a known destination. Use [the measurements](./preload-results.md) and your own traffic to decide when to start.

# Warm one WebView before opening a screen

[API reference](./api.md) · [Document preload](./native-preload.md) · [Device checks](../test/device/README.md) · [한국어](./ko.md#빈-webview-미리-만들기)

Use a slot when the next route is predictable and its container can stay attached. A bottom sheet, an overlay or a tab that stays mounted can keep the same WebView from preparation through first paint. If your navigator creates the screen only on entry, start with document preload.

| Operation               | Work that can start early                                                 | When the page runs |
| ----------------------- | ------------------------------------------------------------------------- | ------------------ |
| `app.preload(uri)`      | Resolve a document in native memory, on disk or over HTTPS                | On display         |
| `app.prewarm('orders')` | Reserve a slot and mount a blank WebView if the matching slot is attached | On activation      |
| Both                    | Prepare the document and the empty view independently                     | On activation      |

## React Native

Keep the client and WebView identity stable. The parent owns layout, touch handling and accessibility, including any outer loading UI provided by React Native WebView.

```tsx
import { StyleSheet, View } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({ origins: ['https://shop.example'] });

export function prepareOrders() {
  app.prewarm('orders');
  return app.preload(uri);
}

export function OrdersLayer({ open }: { open: boolean }) {
  return (
    <View
      style={[StyleSheet.absoluteFill, !open && { opacity: 0 }]}
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
    >
      <WebView source={{ uri }} nativeConfig={app.slot('orders', open)} />
    </View>
  );
}
```

Render `<OrdersLayer open={open} />` once alongside the current screen. Call `prepareOrders()` when that screen becomes likely and handle a rejected preload in the caller. Set `open` immediately on tap. A slot with no ready host opens on demand. If the user changes plans, call `app.cancelPrewarm('orders')`. Use `app.cancelPreload(uri)` separately to give up the document request.

- Keep the same parent, key, client, URL including its fragment, headers and WebView settings. Conditional rendering, a detached native screen, view clipping or `display: 'none'` can prevent early creation. Use an attached container with nonzero layout.
- Reserve a distinct name per destination. A name is a process-wide hint shared by JS and native callers. It carries no URL or cache policy. The WebView's `source` selects the page. Only [eligible requests](./loading.md#which-requests-are-eligible) participate. Other sources stay unmounted until opened and use the ordinary WebView path.
- The inactive adapter withholds the source, user scripts, callbacks and forwarded native ref. It preserves the configured message bridge for the first navigation. Wait until the active screen loads to send commands. A custom host must forward its ref and handle an absent source without initiating its own navigation.
- `open={false}` after use drops the loaded host. A later reservation gets a new blank host. The SDK never moves a WebView between React parents or transfers history from an opened screen. Browser cookies and data still follow WebView settings.

## Native entry points

The native calls work before the JS runtime starts and while it is running. A successful return means the hint was accepted. React Native WebView creates the actual instance when the matching inactive slot is mounted. Unmodified `react-native-webview` owns its native configuration, lifecycle and event handlers.

### Android

```kt
import com.reactnativewebapp.WebAppPrewarmer

// In Application.onCreate, after super.onCreate()
WebAppPrewarmer.prewarm(this, "orders")

// If the destination changes
WebAppPrewarmer.cancel("orders")
```

Android also starts the process-wide WebView engine through AndroidX WebKit 1.16.0. Call after configuring any WebView data directory for the process. Use the UI process. The SDK retains the application context for startup and never pools an Activity. Cancelling the reservation allows engine initialization to finish.

### iOS

Import the header in your Objective-C file or Swift bridging header.

```objc
#import <RNWebApp/RNWAWebViewPrewarmer.h>
```

```swift
// In application(_:didFinishLaunchingWithOptions:) or a navigation handler
_ = RNWAWebViewPrewarmer.prewarm("orders")

// If the destination changes
_ = RNWAWebViewPrewarmer.cancel("orders")
```

Objective-C callers can use `[RNWAWebViewPrewarmer prewarmSlot:@"orders"]` and `[RNWAWebViewPrewarmer cancelSlot:@"orders"]`. At launch iOS records a reservation. The actual `WKWebView` needs the React host attached to a window. There is no spare `WKWebView` in the app delegate.

## Lifetime and cost

A process holds one pending reservation for 15 seconds. Repeating the name refreshes that interval. Another name replaces it. If several slots match, only one claims the reservation. A cancellation, expiry, memory warning or lost standby renderer releases the blank host when React processes the change. Opening consumes the reservation. Cancellation and expiry leave an open screen alone.

A hidden view can use memory, CPU and a browser process even when the user never opens it. Warm only a likely destination. Measure on target devices, including work displaced onto the previous screen. Use `app.nativeConfig` for the default mount-on-demand behavior.

## Measurements

This run used the public slot API and a signed React page already in native memory (65,635 bytes on the wire with Brotli). Each pair alternated the order of fresh and warmed views. Both cases rendered the same inactive wrapper, waited about 500 ms, then opened the screen. Only the warm case requested a blank native view during the wait.

| Platform                                                | Median lead | Fresh median | Warm median | Fresh p90 | Warm p90 | Median saved per pair | Warm faster |
| ------------------------------------------------------- | ----------: | -----------: | ----------: | --------: | -------: | --------------------: | ----------: |
| [Android 14 emulator](./measurements/slots-android.csv) |    518.5 ms |     187.3 ms |    168.4 ms |  219.9 ms | 186.2 ms |               23.3 ms |       17/20 |
| [iOS 26.5 simulator](./measurements/slots-ios.csv)      |      516 ms |     290.5 ms |     57.5 ms |  548.1 ms |  66.0 ms |              232.5 ms |       20/20 |

The timer starts when RN requests activation and ends at the page's first contentful paint. `tapFcp` is the page's time origin plus its FCP entry minus the activation timestamp. `paint` is the FCP entry alone. `lead` includes scheduling before activation. The paired savings use each round's fresh time minus its warmed time. The median of these differences can differ from subtracting the column medians.

The release builds used React Native 0.89.0, React Native WebView 14.0.1, an arm64 API 34 emulator with System WebView 113.0.5672.136 and an iPhone 16 simulator. Three initial checks per platform were excluded, one reservation from native code and one warm-up pair. All 20 measured pairs are included. Each launch fetched the document once. The fixture checked the same native tag before and after activation, the original URL, one history entry, script injection, a ref command, no subresource requests and no browser fallback.

These are small virtual-device samples from running apps. They exclude the earlier download, engine startup and the preparation interval. They do not establish physical-device speed, memory cost or a cold-launch gain. The [earlier experiment](./premount.md) used a different test-only host and moved the document lookup earlier too.

Run `npm run check:slots` to recompute both rows from the recordings. See the [device procedure](../test/device/README.md#webview-slots) to collect a fresh run.

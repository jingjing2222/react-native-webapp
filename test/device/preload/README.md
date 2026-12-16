# Native preload device checks

Use the disposable HelloWorld release build and temporary localhost CA from the [device checks](../README.md). Use a separate simulator or emulator. The launch fixture needs one additional Android mapping, `adb -s "$SERIAL" reverse tcp:34696 tcp:34696`. Remove it after the experiment.

1. Build the packages and demo with `npm run build:demo`. From the library checkout run `node test/device/preload/server.mjs /path/to/HelloWorld /path/to/tls`. The loopback server writes its ephemeral public key to `preloadConfig.json` in the app. Keep it running across trials.
2. Copy [index.js](./index.js) to the app root and add the native launch code below. Rebundle after starting a new server. For Swift add `#import <RNWebApp/RNWAPreloader.h>` to the app bridging header.
3. Set a unique trial string such as `native-mobile-1` on each process launch. The query string selects a new document and the server signs that exact URL. Use only lowercase letters, digits and hyphens.
4. Start a fresh app process for each trial. Wait for the server's JSON line with the same trial ID and `ok: true` before terminating it. The fixture checks the original URL including the fragment, signed bytes, GET count, telemetry, a native file restore in another client and cancellation where applicable.

## Android launch hook

Use `import com.reactnativewebapp.WebAppPreloader`. Add `trial` and `started` as companion properties of `MainApplication`. Run the hook inside `onCreate()` after `super.onCreate()` and before `loadReactNative(this)`. The test reads a trial ID from an isolated emulator setting so the same APK can run all cases.

```kotlin
companion object {
    var trial = ""
    var started = 0.0
}

// In onCreate()
trial = android.provider.Settings.Global.getString(contentResolver, "rnwa_launch")
    ?: "demand-mobile-default"
started = System.currentTimeMillis().toDouble()
if (trial.substringBefore("-") in listOf("native", "shared", "ready")) {
    val url = "https://localhost:34696/start?run=$trial"
    check(WebAppPreloader.preload(url + "#first"))
    check(WebAppPreloader.preload(url))
    check(!WebAppPreloader.preload("http://localhost/forbidden"))
    check(!WebAppPreloader.preload(url, "default", mapOf("Cookie" to "blocked")))
    check(!WebAppPreloader.cancel(url, "other", emptyMap()))
}
```

In `MainActivity` pass these values to the app through its delegate.

```kotlin
override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName) {
        override fun getLaunchOptions() = android.os.Bundle().apply {
            putString("trial", MainApplication.trial)
            putDouble("started", MainApplication.started)
        }
    }
```

Set the trial with `adb -s "$SERIAL" shell settings put global rnwa_launch native-mobile-1` on the disposable emulator. Start the activity with `am start -W -S`. Delete the setting with `adb -s "$SERIAL" shell settings delete global rnwa_launch` before disposing of the emulator.

## iOS launch hook

Add static properties to `AppDelegate`, then run the hook at the beginning of `application(_:didFinishLaunchingWithOptions:)`.

```swift
static let trial = ProcessInfo.processInfo.environment["RNWA_LAUNCH"] ?? "demand-mobile-default"
static var started = 0.0

// In didFinishLaunchingWithOptions
let trial = Self.trial
Self.started = Date().timeIntervalSince1970 * 1000
if ["native", "shared", "ready"].contains(String(trial.split(separator: "-")[0])) {
    let url = "https://localhost:34696/start?run=" + trial
    let admitted = RNWAPreloader.preload(url + "#first")
    let duplicate = RNWAPreloader.preload(url)
    let invalid = RNWAPreloader.preload("http://localhost/forbidden")
    let cookies = RNWAPreloader.preload(url, namespace: "default", headers: ["Cookie": "blocked"])
    let other = RNWAPreloader.cancel(url, namespace: "other", headers: [:])
    precondition(admitted && duplicate && !invalid && !cookies && !other)
}
```

In the template's `SceneDelegate` pass `initialProperties: ["trial": AppDelegate.trial, "started": AppDelegate.started]` before `connectionOptions:` in the factory call. Launch using `SIMCTL_CHILD_RNWA_LAUNCH=native-mobile-1 xcrun simctl launch --terminate-running-process "$UDID" "$BUNDLE_ID"`.

## Cases

Use `<mode>-<network>-<unique suffix>`. The mobile profile adds 80 ms and paces the compressed response at 10 Mbps. The slow profile adds 150 ms and paces it at 1.6 Mbps. The fixture uses the first three modes for timing. Shuffle all six combinations in each round.

| Mode       | Expected behavior                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `demand`   | Mount without a prior request.                                                                                                                                               |
| `js`       | Call `app.preload` at the start of the JS effect, then mount immediately.                                                                                                    |
| `native`   | Start in native code before React Native. Mount without a JS preload.                                                                                                        |
| `shared`   | Delay the response for 1.4 s. Two native hints and three RN clients share one request. One RN client cancels. The other two and a later disk restore verify the same digest. |
| `ready`    | Finish the response before mount. Check the server has already sent it.                                                                                                      |
| `promote`  | Start two blocked preloads, enqueue the destination and a fourth URL, cancel the fourth, then mount the destination. It must start before the two blockers complete.         |
| `priority` | With the same blockers and cancelled job, open a new destination without a preload.                                                                                          |

For the last two modes the server must observe the two active connections closing on cancellation and no request for the cancelled queue entry. Each trial must have exactly one marked GET for the screen. Use the device's own timestamps to compute elapsed times. The server's wall clock can differ from the emulator's.

[Measurements and limitations](../../../docs/preload-results.md)

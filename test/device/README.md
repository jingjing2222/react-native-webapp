# Device checks

The test host is a disposable React Native community template named HelloWorld. The published sample app uses the normal [WebView API](../../example/App.tsx). These device fixtures exercise HTTPS negotiation in a controlled environment.

See [native startup and priority checks](./preload/README.md) for the separate Kotlin and Swift launch hooks, shared GET, promotion and cancellation scenarios.

1. Run `npm ci`, `npm run build:demo` and `npm pack` in the library. Create the separate app with `npx @react-native-community/cli@21.1.2 init HelloWorld --version 0.89.0`. Install the tarball and `react-native-webview@14.0.1` in that app. Install pods on iOS.
2. Use a temporary test CA and a server certificate with a localhost SAN. The [helper](./make-test-cert.sh) creates both in a new directory. Keep keys out of the project. Only trust this CA in an isolated test environment.
3. Copy [index.js](./index.js) into the app as its entry point. Start the fixture from the library checkout using `node test/device/server.mjs /path/to/HelloWorld /path/to/tls`. It listens on loopback, writes a new public verification key to the app's `testConfig.json` and prints test events. Bundle the app **after** starting the server. Rebundle after each server restart.
4. Build and launch the app. Use release mode on Android. On iOS use a bundled JS entry or Metro. On a clean run, check the six steps below. The app checks the URL and a ref command on each screen, with origin and fetch assertions on the first five. Look for the `passed` event and no `failure` event. Reports are separate HTTP requests and may arrive out of order.

For an iOS simulator created for this test, use `xcrun simctl keychain "$UDID" add-root-cert /path/to/tls/ca.crt`. Delete that test simulator when finished.

For an Android emulator, forward both loopback ports to the host.

```sh
adb -s "$SERIAL" reverse tcp:34687 tcp:34687
adb -s "$SERIAL" reverse tcp:34689 tcp:34689
```

In the disposable app, put `ca.crt` at `android/app/src/main/res/raw/rnwatest.crt`, set the application attribute `android:networkSecurityConfig="@xml/rnwa_network"`, and create `res/xml/rnwa_network.xml` with this content.

```xml
<network-security-config>
  <domain-config>
    <domain includeSubdomains="false">localhost</domain>
    <trust-anchors><certificates src="@raw/rnwatest" /></trust-anchors>
  </domain-config>
</network-security-config>
```

Remove both reverse mappings and dispose of the test app, trust material and emulator after the run. Never ship this test network configuration.

## Expected behavior

The initial preload of `/legacy` returns `passthrough` without creating a cached document. Its ISO-8859-1 payload contains a byte sequence that would fail UTF-8 validation if imported.

1. A preload requests `/orders?item=42` with the negotiation header. The first screen opens the inline page at `#first` from native memory.
2. A client with a 1 ms maximum age sends a conditional GET for the same screen. The server returns 304. The optional digest index should still have exactly one write. A new client restores the document from native files at `#restored`.
3. The unmarked response for `/web` opens once and leaves the index unchanged.
4. The signed inline entry at `/broken?item=42#retry` throws. A new WebView opens the same URL, including the fragment, without the format header.
5. A preload writes a signed entry at `/rejected`. A separate client restores it from a file. The entry rejects a promise and the ordinary page opens once. Each failed entry reports a display error and leaves no failed digest behind.

6. The last screen uses the [Vite React.lazy fixture](./split/main.js) at `/shop/details/nested`. After the initial performance sample, the host opens the feature. Expect one request each for the lazy JS and CSS, no request for the entry JS, a single entry execution and a blue details heading.

All six managed screens emit a performance sample. Only the two failed entries have `fallback: true`. Paint can be unavailable on a particular WebView. The test accepts `null` for that field and checks resolve and navigation durations separately.

On a clean browser cache, expect one marked and one ordinary GET per failing route. Later launches may satisfy an ordinary navigation from the browser cache. The URL fragment never appears in the HTTP request.

The first five pages use the original page's `fetch`. The relative request to `./api/probe` must reach port 34687 without the format header. Port 34689 serves two cross-origin responses. JavaScript can read `/allow` and must reject `/deny`. The server can receive both GETs. The SDK installs no fetch bridge.

To rerun all six cases with warmed hosts, start `server.mjs` with `--slots`, rebundle and relaunch. Each destination requests a blank WebView and activates it after 500 ms. Expect the same six samples and two recoveries.

## WebView slots

See the [API and results](../../docs/webview-warmup.md). Use the release host and temporary trust setup above. Stop `server.mjs` and follow the [loopback replay setup](../field/README.md#replay-with-a-response-delay-and-rate-limit). Set `APP` and `TLS` to the host and certificate directories.

1. In the disposable Android app, import `com.reactnativewebapp.WebAppPrewarmer`. Call `check(WebAppPrewarmer.prewarm(this, "boot"))` twice in `MainApplication.onCreate` before starting RN. In the iOS app, import `<RNWebApp/RNWAWebViewPrewarmer.h>` in the Swift bridging header. Call `precondition(RNWAWebViewPrewarmer.prewarm("boot"))` twice inside the app delegate's launch method before starting React. Leave the rest of app startup intact.
2. Build the field fixtures with `npm run build:demo` and `npm run release:field`. Copy [slot.js](./slot.js) to `$APP/index.js`. Start `node test/field/replay.mjs "$TLS" "$APP" > replay.log`. In another terminal run `node test/field/control.mjs "$TLS" test/field/plan.json > host.log`. On Android forward ports 34687 and 34688. Rebundle after replay writes `testConfig.json`.
3. Use a new controller log for each platform. Expect one GET of `/field/v1/shell/0/inline` per launch, 43 `slot-paint` reports, one `slot-idle` and one `slot-passed` after expiry. The first three screens verify the native reservation and warm up each measurement path. The fixture checks the actual host tag at every commit, scripts, messages, history and the activated ref. It also tests cancellation, replacement, expiration and release on close.
4. Run `node test/device/slot-results.mjs android host.log` or substitute `ios`. This validates the complete log before replacing the platform's CSV. `original` is the tag before activation, with zero for no host. `actual` is the tag after opening. Run `npm run check:slots` to recompute both rows from the committed CSVs.

Stop the two servers and remove test credentials, reverse mappings and disposable devices. The [earlier mount experiment](../../docs/premount.md) uses a different test-only wrapper.

## Historical payload experiment

The published Map timings used [this earlier revision](https://github.com/jingjing2222/react-native-webapp/tree/cb7b115). The current package sends only a small digest to the optional JS index. For current device measurements use the [file cache experiment](../field/README.md).

Use [benchmark.js](./benchmark.js) as the app entry instead and append `--benchmark` to the server command. Keep the server running between trials. The fixture generates four signed pages from the demo build. To include a public preflight, set `TEST_PUBLIC_ORIGIN` and `TEST_PUBLIC_KEY` to a trusted origin and its pinned public point before starting the server.

Each launch prints 108 samples. Run the release app twice. Save server output to a file and run `node scripts/extract-samples.mjs path/to/log` to replace the local CSV with two complete runs. Run `npm run analyze` for the medians and the transfer model. The checked-in run used a local TLS server, a JS Map and Android API 34. [Results and limits](../../docs/budget.md)

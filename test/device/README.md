# Device checks

The test host is a disposable React Native community template named HelloWorld. The published sample app uses the normal [WebView API](../../example/App.tsx). These device fixtures exercise HTTPS negotiation in a controlled environment.

1. Run `npm ci`, `npm run build:demo` and `npm pack` in the library. Create the separate app with `npx @react-native-community/cli@21.1.2 init HelloWorld --version 0.89.0`. Install the tarball and `react-native-webview@14.0.1` in that app. Install pods on iOS.
2. Use a temporary test CA and a server certificate with a localhost SAN. The [helper](./make-test-cert.sh) creates both in a new directory. Keep keys out of the project. Only trust this CA in an isolated test environment.
3. Copy [index.js](./index.js) into the app as its entry point. Start the fixture from the library checkout using `node test/device/server.mjs /path/to/HelloWorld /path/to/tls`. It listens on loopback, writes a new public verification key to the app's `testConfig.json` and prints test events. Bundle the app **after** starting the server. Rebundle after each server restart.
4. Build and launch the app. Use release mode on Android. On iOS use a bundled JS entry or Metro. On a clean run, check the five steps below. The app checks the URL, base URI, origin and a ref command at each step. Look for the `passed` event and no `failure` event. Reports are separate HTTP requests and may arrive out of order.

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
2. Another client restores the same document at `#restored` from a native file. The two screens share one GET. The optional JS index holds just a digest.
3. The unmarked response for `/web` opens once and leaves the index unchanged.
4. The signed inline entry at `/broken?item=42#retry` throws. A new WebView opens the same URL, including the fragment, without the format header.
5. A preload writes a signed entry at `/rejected`. A separate client restores it from a file. The entry rejects a promise and the ordinary page opens once. Each failed entry reports a display error and leaves no failed digest behind.

On a clean browser cache, expect one marked and one ordinary GET per failing route. Later launches may satisfy an ordinary navigation from the browser cache. The URL fragment never appears in the HTTP request.

All five pages use the original page's `fetch`. The relative request to `./api/probe` must reach port 34687 without the format header. Port 34689 serves two cross-origin responses. JavaScript can read `/allow` and must reject `/deny`. The server can receive both GETs. The SDK installs no fetch bridge.

For the separate WebView lifecycle test, see the [early mount procedure and measurements](../../docs/premount.md).

## Historical payload experiment

The published Map timings used [this earlier revision](https://github.com/jingjing2222/react-native-webapp/tree/cb7b115). The current package sends only a small digest to the optional JS index. For current device measurements use the [file cache experiment](../field/README.md).

Use [benchmark.js](./benchmark.js) as the app entry instead and append `--benchmark` to the server command. Keep the server running between trials. The fixture generates four signed pages from the demo build. To include a public preflight, set `TEST_PUBLIC_ORIGIN` and `TEST_PUBLIC_KEY` to a trusted origin and its pinned public point before starting the server.

Each launch prints 108 samples. Run the release app twice. Save server output to a file and run `node scripts/extract-samples.mjs path/to/log` to replace the local CSV with two complete runs. Run `npm run analyze` for the medians and the transfer model. The checked-in run used a local TLS server, a JS Map and Android API 34. [Results and limits](../../docs/budget.md)

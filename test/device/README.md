# Device checks

The test host is a disposable React Native community template named HelloWorld. The published sample app uses the normal [WebView API](../../example/App.tsx). These device fixtures exercise HTTPS negotiation in a controlled environment.

1. Run `npm ci`, `npm run build:demo` and `npm pack` in the library. Create the separate app with `npx @react-native-community/cli@21.1.2 init HelloWorld --version 0.89.0`. Install the tarball and `react-native-webview@14.0.1` in that app. Install pods on iOS.
2. Use a temporary test CA and a server certificate with a localhost SAN. The [helper](./make-test-cert.sh) creates both in a new directory. Keep keys out of the project. Only trust this CA in an isolated test environment.
3. Copy [index.js](./index.js) into the app as its entry point. Start the fixture from the library checkout using `node test/device/server.mjs /path/to/HelloWorld /path/to/tls`. It listens on loopback, writes a new public verification key to the app's `testConfig.json` and prints test events. Bundle the app **after** starting the server. Rebundle after each server restart.
4. Build and launch the app. Use release mode on Android. On iOS use a bundled JS entry or Metro. Expect a signed inline GET for `/orders?item=42` and a single ordinary response for `/web`. The messages should report the first and restored fragments, correct base URIs, a working ref command for each step, and a final `passed` event. Both inline visits share one GET.

For an iOS simulator created for this test, use `xcrun simctl keychain "$UDID" add-root-cert /path/to/tls/ca.crt`. Delete that test simulator when finished.

For an Android emulator, run `adb -s "$SERIAL" reverse tcp:34687 tcp:34687`. In the disposable app, put `ca.crt` at `android/app/src/main/res/raw/rnwatest.crt`, set the application attribute `android:networkSecurityConfig="@xml/rnwa_network"`, and create `res/xml/rnwa_network.xml` with this content.

```xml
<network-security-config>
  <domain-config>
    <domain includeSubdomains="false">localhost</domain>
    <trust-anchors><certificates src="@raw/rnwatest" /></trust-anchors>
  </domain-config>
</network-security-config>
```

Remove the reverse mapping and dispose of the test app, trust material and emulator after the run. Never ship this test network configuration.

## Historical payload experiment

The published Map timings used [this earlier revision](https://github.com/jingjing2222/react-native-webapp/tree/cb7b115). The current package sends only a small digest to the optional JS index. For current device measurements use the [file cache experiment](../field/README.md).

Use [benchmark.js](./benchmark.js) as the app entry instead and append `--benchmark` to the server command. Keep the server running between trials. The fixture generates four signed pages from the demo build. To include a public preflight, set `TEST_PUBLIC_ORIGIN` and `TEST_PUBLIC_KEY` to a trusted origin and its pinned public point before starting the server.

Each launch prints 108 samples. Run the release app twice. Save server output to a file and run `node scripts/extract-samples.mjs path/to/log` to replace the local CSV with two complete runs. Run `npm run analyze` for the medians and the transfer model. The checked-in run used a local TLS server, a JS Map and Android API 34. [Results and limits](../../docs/budget.md)

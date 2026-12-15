# Measuring the inline boundary

This experiment changes where a resource is delivered while keeping the screen, client, origin and workload size fixed within each pair. The [public manifest](https://webapp.jingjing2222.com/field/sizes.json) contains the byte counts. Both platforms use the same web build. Each row below is a separate measurement environment.

| Device                       | Public deployment                                     | Controlled replay                                    |
| ---------------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| Android 14 arm64 emulator    | [Public](../../docs/measurements/field-tables.md)     | [Paced](../../docs/measurements/paced-tables.md)     |
| iOS 26.5 iPhone 16 simulator | [Public](../../docs/measurements/ios-field-tables.md) | [Paced](../../docs/measurements/ios-paced-tables.md) |

The [host mounting experiment](../../docs/premount.md) fixes document delivery and changes when the view mounts. Run `npm run check:premount` to verify those samples separately.

## Workloads

| Case   | Inline version                                       | Separate version                                                         |
| ------ | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Shell  | React, the entry and critical CSS inside HTML        | The same JS and CSS loaded from two versioned URLs                       |
| Script | A required JS catalog literal before React starts    | A script requested immediately and awaited before React renders          |
| Image  | A 768 × 384 PNG in a data URL                        | The same PNG requested with high priority before React renders the image |
| Later  | An unused JSON catalog embedded until a button click | The same JSON fetched only after the click                               |

The [screen](./page.jsx) and [timing code](./boot.mjs) implement these comparisons. The script screen renders the same first five catalog rows. The generated PNG varies its texture and keeps its decoded dimensions fixed. The later screen triggers a synthetic click after the first paint and measures the time until it displays the count. This measures the price of the optional action separately. No customer data, third-party images or user analytics are involved.

Each case has an explicit testing path, for example [embedded picture](https://webapp.jingjing2222.com/field/v1/image/32/inline) and [separate picture](https://webapp.jingjing2222.com/field/v1/image/32/split). The suffix selects the resource layout. The request header still selects the signed response used by the SDK. An ordinary browser can view the same experiment without the marker. The [main demo](https://webapp.jingjing2222.com/) uses one URL to negotiate between the full web build and a single document.

### What the numbers mean

A trial starts just before the React state update that mounts a new WebView. The app process stays warm. The screen reports its navigation time origin and first-contentful-paint time. Both use the same device clock as the RN mount timestamp. The estimated tap-to-FCP interval is `performance.timeOrigin + paint.startTime - mountWallTime`. The CSV also records the independent monotonic interval to message receipt and the web-only FCP. The controller rejects impossible intervals. A launch includes the time spent resolving a document, native view initialization, signature checks and browser work. There is no physical touch or OS app startup in this interval.

For the image, screen completion is the later of FCP and two animation frames after `img.decode()`. This is a proxy for a completed frame. The raw `lcp` is the latest LCP entry observed before the message and may be incomplete. The optional action measures click through data readiness and two animation frames. A double animation frame can introduce frame scheduling noise.

| Mode     | Document                                               | Separate resources                  |
| -------- | ------------------------------------------------------ | ----------------------------------- |
| First    | Fresh namespace, storage miss and native HTTPS request | Cache miss                          |
| Preload  | Native memory hit after awaiting `preload` and `flush` | Cache miss                          |
| Return   | New client, native cache file and digest check         | Browser cache primed by first visit |
| Update   | New namespace forcing another native HTTPS response    | Same resource URLs as first visit   |
| Web      | Stock WebView, no SDK                                  | Cache miss                          |
| Web warm | Stock WebView, HTML fetched again                      | Browser cache primed by web visit   |

Update is a forced document replacement with stable secondary files. It models a changed release without altering the screenshot. Conditional 304 responses and signed rollback are outside this comparison. Preload time measures the call to `preload` separately and excludes the subsequent storage flush. Data transfer and CPU spent before the tap still count toward device costs.

The URL fragment supplies a fresh asset query token without changing the signed URL. Warm cases reuse an earlier token. All HTML requests bypass the shared CDN cache. Secondary resource URLs are content-addressed and cacheable in the WebView. We use same-origin Resource Timing to check request count, decoded representation's wire size and cache use. `wire` is the sum of encoded body sizes of secondary resources. For a browser cache hit it can remain nonzero while `transfer` is zero. The latter includes browser-reported header overhead on a network transfer. Main document byte counts come from the build manifest. The controlled server logs actual body sizes and response pacing.

The CSV keeps `cached` as the count of raw zero-transfer entries. In our WKWebView runs, some repeated loads showed zero `encodedBodySize` and 300 bytes of `transferSize` per file even when the loopback server received no request. The [checker](./data.mjs) handles that combination separately for iOS. For this workload every external file has a nonempty body. We also compare aggregate network requests against the loopback logs. We cannot observe server-side requests on the public path using this method. The heuristic is specific to these fixtures.

On public HTTPS, WKWebView sometimes reports a slightly different encoded size from the file in the build manifest. We count these differences independently of unexpected cache states. The manifest contains exact payload sizes for the verified release. Browser counters remain available in the raw observations. The script keeps all timings, including any unexpected reuse or byte counts. The loopback logs can be checked against the actual response lengths and the local build.

The [plan](./plan.json) covers 20 case and size combinations, two variants, four modes and two stock WebView references per round. Twelve rounds produce 1,944 measured screens per profile. A separate pair of warm-up screens is excluded at process startup. Case order is shuffled with a fixed seed. The variant that goes first alternates by round. The first visit precedes return for cache priming. Each variant's modes run together. HTTP connections, the cache and device scheduling can influence the results. A fresh asset URL does not guarantee a fresh DNS lookup or TLS session. Browser and native transports have different connection pools.

Pair by round before computing the median difference. Positive deltas favor inline. We report the number of wins, the median, the interquartile range of paired differences and per-variant p90. All measured samples, including slow network responses, are retained. Do not infer population-level percentiles from twelve trials on one emulator.

## Reproduce the data

Use Node 24, an isolated Android emulator, a disposable app based on the [device test instructions](../device/README.md) and the localhost test CA. Install the library tarball and `react-native-webview@14.0.1` in the disposable app. It runs without any JS storage dependency. Copy [index.js](./index.js) over its JS entry. Build the release variant. This app writes only its own temporary test namespace. Keep the TLS files and controller logs outside version control.

### Build and deploy the public fixtures

Run `npm ci` and `npm run build:demo`. For a new origin, [prepare a dedicated P-256 key](../../CONTRIBUTING.md) and build the fixture manifest alongside the signed demo.

```sh
WEBAPP_ORIGIN=https://webapp.example.com SIGNING_KEY_FILE=/private/signing.pem npm run release:field
docker build --network=none -t webapp-demo:field demo
```

The [fixture builder](./build.mjs) uses Brotli quality 6, precomputes the gzip, Brotli and identity bodies and emits the allowlisted routes. PNGs use their original encoding. Run `npm run verify:field` after deployment. This checks the actual response encoding, byte counts, decoded digests and signatures on every published fixture. Provide the trusted origin and public key for a custom deployment. Keep CDN HTML transformations off. For local build checks `npm run release:field` without environment variables creates an unsigned localhost artifact. Public runs require signing.

### Run against the public deployment

Set `APP`, `TLS` and `SERIAL` to the test app root, certificate directory and isolated emulator serial. The configuration command defaults to the public example and its pinned key. For another origin, set `WEBAPP_ORIGIN` and `WEBAPP_PUBLIC_KEY` from a trusted source. Copy the fixture entry and generate the test configuration **before** bundling and installing the release app.

```sh
cp test/field/index.js "$APP/index.js"
npx tsx test/field/configure.ts "$APP"
adb -s "$SERIAL" reverse tcp:34687 tcp:34687
node test/field/control.mjs "$TLS" test/field/plan.json > public.log
```

Leave the controller running and launch the test app. It obtains a run plan and sends observations to loopback. The pages and assets come from the public deployment. Check progress with `node test/field/extract.mjs public.log --progress`. On a completed run the controller prints a `passed` event. Stop the controller before switching profiles. The complete commands below replace the checked-in measurements in a local checkout.

```sh
node test/field/extract.mjs public.log
npm run analyze:field -- --write
```

### Replay with a response delay and rate limit

Keep the same built files. [replay.mjs](./replay.mjs) listens on loopback, checks the stored digests, signs the local URLs with an ephemeral key and writes a fresh test configuration in the disposable app. It holds response headers for 80 ms and schedules each body's bytes at 10 Mbps. This is a per-response budget. Parallel requests may use independent capacity. It does not emulate radio wake-up, loss, real TLS distance or a shared last-mile link. The WebView still performs real requests, decodes images, runs scripts and paints the screen.

```sh
adb -s "$SERIAL" reverse tcp:34687 tcp:34687
adb -s "$SERIAL" reverse tcp:34688 tcp:34688
node test/field/replay.mjs "$TLS" "$APP" > pacing.log
```

Keep this process running and rebuild the release app with the new configuration. In a second terminal run the following from the library checkout. Then launch the rebuilt app.

```sh
node -e "const p=require('./test/field/plan.json'); console.log(JSON.stringify({...p,name:'paced'}))" > paced.json
node test/field/control.mjs "$TLS" paced.json > paced.log
```

After `passed`, stop both processes and remove the test reverse mappings and temporary CA as described in the [device guide](../device/README.md).

```sh
node test/field/extract.mjs paced.log --paced
npm run analyze:field -- --paced --write
node test/field/pacing.mjs pacing.log --write
npm run check:field
```

Use a dedicated log for this run, with no health probes or unrelated requests. The [pacing check](./pacing.mjs) verifies all sent body sizes against the local build. It compares the number of document and asset requests to the plans and the browser observations, including the two warm-up screens. The server clock describes the final write to the response. Network delivery and WebView processing can finish later.

### Running the same measurements on iOS

Use the release configuration of the same app with a bundled JS entry and an isolated simulator. Install the test CA on that simulator with `xcrun simctl keychain "$UDID" add-root-cert "$TLS/ca.crt"`. No reverse mapping is needed. Run the controller and replay on the host. Repeat each profile, fully terminating the app between runs. The simulator must expose `first-contentful-paint` entries in WKWebView. A missing paint or an invalid clock interval fails the trial.

Save these logs separately from Android and pass `--ios` when importing or regenerating a report. The reference size file must already exist, and the imported sizes must match it.

```sh
node test/field/extract.mjs ios-public.log --ios
npm run analyze:field -- --ios --write
node test/field/extract.mjs ios-paced.log --ios --paced
npm run analyze:field -- --ios --paced --write
node test/field/pacing.mjs ios-pacing.log --ios --write
```

## Process restart check

The controller also accepts a short plan such as `{"name":"cache","probe":"seed"}`. With replay running, launch the test app to write a signed inline page into the app's cache. After the `passed` event, fully stop the app, change the probe to `restore` in the same JSON file, and temporarily remove **only** the 34688 reverse mapping. The controller still runs on port 34687. Relaunch the app and verify that a `storage` event and paint message arrive with no document server. The test page needs no subresources. Restore the reverse mapping and test with `missing` after removing the disposable app's cache. It must fetch a fresh file. The app reads the plan on every process launch.

### Using the same probe on the iOS simulator

Bundle the test entry with the same loopback configuration and install the app and test CA only on the disposable simulator. The simulator can reach localhost directly. Use the seed plan once, terminate the test process and locate its app data with `xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data`. The expected file is under `Library/Caches/react-native-webapp/v2/`. Keep the signing key stable across launches. Pause just the replay process for the restore check and leave the controller running. Resume replay after the test.

For a recovery test, terminate the disposable app before editing its cache. Use the `missing` plan for the next launch. Removing the saved file should cause a new network sample. Truncating a record or changing a byte of the signed HTML should additionally produce a storage error. Inspect the `recovered` and `sample` events and verify the newly written document. Dispose of the simulator and test certificate after the checks.

## Scope of the checked-in runs

An intermediate iOS build failed after 134 measured screens when a newly created handle was unavailable for display. The implementation changed to evict older handles before publishing the new document. We repeated the entire profile from the beginning and retained only the completed runs of the updated implementation. Test-only capability reporting in the simulator's process restart probe did not change the timed page code.

## Recomputing results

The two analyzers can be run against the committed CSVs without starting an emulator. Use `npm run analyze:field` for the public data and `npm run analyze:field -- --paced` for the paced data. Add `--json` after the separator to consume the summary programmatically.

### Interpreting the estimates

The estimates CSVs combine measured **mean** times in milliseconds. Positive benefits favor inline. Both assume a fresh HTML download. A completed preload and a native file hit have their own rows in the timing tables and are outside this model.

- For `assetHitRate`, let `h` be the fraction of downloads with a reusable secondary resource. The expected benefit is `(1 − h) × first + h × update`. Each term is the average time for a separate file minus the average time for an embedded file. For the shell, JS and CSS either both hit or both miss. For images, read the FCP and complete-screen rows separately.
- For `clickRate`, let `p` be the probability of using the optional feature once on a cold first visit. The expected reduction in total waiting is `first FCP benefit + p × action benefit`. This weights a millisecond of initial wait and a millisecond after clicking equally. A service that prioritizes FCP alone should read the 0% column.
- The 0%, 25%, 50%, 75% and 100% columns are hypothetical mixes. The crossover column is the percentage where the line reaches zero. A blank cell means there is no unique crossover in this range. Read the signs at both ends to see which layout wins. The two adjacent columns show the minimum and maximum 50% predictions when dropping one paired round at a time. They help identify dependence on a single slow sample. They are not confidence intervals.

These calculations assume unchanged device and network conditions. Check your own hit rate and screen usage before applying them. See [the model](./model.mjs) and [its tests](./data.test.mjs).

### JS storage reference

[The reference implementation](https://github.com/jingjing2222/react-native-webapp/tree/19e6b20) used `@react-native-async-storage/async-storage@2.2.0`. The old loader serialized the entire document and headers through JS. To repeat that run, use its library and test app entry with the public plan, then feed the resulting log to the current `node test/field/extract.mjs legacy.log --legacy`. Keep the same fixture build. The [reference observations](../../docs/measurements/legacy-android.csv) are archived separately.

Run `node test/field/restore.mjs --write` to regenerate [the comparison](../../docs/measurements/restore.csv) and [size groups](../../docs/measurements/restore-tables.md). The script selects self-contained inline pages and checks that no secondary requests occurred. Each cell gives a median over twelve samples from the same screen and payload size. `offset` is the time from RN mount request to the page's time origin. It includes view setup, policy checks and native I/O. Only `legacyKVReadMs` times the old getItem call in isolation. The app variants ran successively on the same emulator. The observed difference can include variation between runs. The process restart probe tests behavior independently.

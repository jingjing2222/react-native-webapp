# Measuring the inline boundary

This experiment changes where a resource is delivered while keeping the screen, client, origin and workload size fixed within each pair. The [public manifest](https://webapp.jingjing2222.com/field/sizes.json) contains the byte counts. The [public data](../../docs/measurements/field-tables.md) and [controlled results](../../docs/measurements/paced-tables.md) use the same build.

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
| Return   | New client, actual AsyncStorage read and native import | Browser cache primed by first visit |
| Update   | New namespace forcing another native HTTPS response    | Same resource URLs as first visit   |
| Web      | Stock WebView, no SDK                                  | Cache miss                          |
| Web warm | Stock WebView, HTML fetched again                      | Browser cache primed by web visit   |

Update is a forced document replacement with stable secondary files. It models a changed release without altering the screenshot. Conditional 304 responses and signed rollback are outside this comparison. Preload time measures the call to `preload` separately and excludes the subsequent storage flush. Data transfer and CPU spent before the tap still count toward device costs.

The URL fragment supplies a fresh asset query token without changing the signed URL. Warm cases reuse an earlier token. All HTML requests bypass the shared CDN cache. Secondary resource URLs are content-addressed and cacheable in the WebView. We use same-origin Resource Timing to check request count, decoded representation's wire size and cache use. `wire` is the sum of encoded body sizes of secondary resources. For a browser cache hit it can remain nonzero while `transfer` is zero. The latter includes browser-reported header overhead on a network transfer. Main document byte counts come from the build manifest. The controlled server logs actual body sizes and response pacing.

The [plan](./plan.json) covers 20 case and size combinations, two variants, four modes and two stock WebView references per round. Twelve rounds produce 1,944 measured screens per profile. A separate pair of warm-up screens is excluded at process startup. Case order is shuffled with a fixed seed. The variant that goes first alternates by round. The first visit precedes return for cache priming. Each variant's modes run together. HTTP connections, the cache and device scheduling can influence the results. A fresh asset URL does not guarantee a fresh DNS lookup or TLS session. Browser and native transports have different connection pools.

Pair by round before computing the median difference. Positive deltas favor inline. We report the number of wins, the median, the interquartile range of paired differences and per-variant p90. All measured samples, including slow network responses, are retained. Do not infer population-level percentiles from twelve trials on one emulator.

## Reproduce the data

Use Node 24, an isolated Android emulator, a disposable app based on the [device test instructions](../device/README.md) and the localhost test CA. Install the library tarball, `react-native-webview@14.0.1` and `@react-native-async-storage/async-storage@2.2.0` in the disposable app. Copy [index.js](./index.js) over its JS entry. Build the release variant. This app writes only its own temporary test namespace. Keep the TLS files and controller logs outside version control.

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
npm run check:field
```

The two analyzers can be run against the committed CSVs without starting an emulator. Use `npm run analyze:field` for the public data and `npm run analyze:field -- --paced` for the paced data. Add `--json` after the separator to consume the summary programmatically.

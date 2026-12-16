# Experiment — mounting the WebView before navigation

[Docs](./README.md) · [Document preload](./loading.md) · [Android CSV](./measurements/premount-android.csv) · [iOS CSV](./measurements/premount-ios.csv) · [Test code](../test/field/premount.js)

**Earlier experiment.** This disposable RN app held the display command in a test wrapper. The current [WebView slot API and measurements](./webview-warmup.md) use React Native WebView directly and defer document lookup until activation. `preload(url)` still prepares only the document.

## Results

Both paths used the same signed inline page already in native memory. Each observation measures the interval from a simulated screen-open request to the page's first contentful paint (FCP). Each row contains 20 paired rounds. All durations are in milliseconds and lower is faster.

| Platform and compressed document | Mount on open, median | Mount early, median | Mount on open, p90 | Mount early, p90 | Median saved per pair | Early faster |
| -------------------------------- | --------------------: | ------------------: | -----------------: | ---------------: | --------------------: | -----------: |
| Android · 65.6 KB                |                 191.5 |               168.7 |              222.2 |            185.6 |                  30.4 |        19/20 |
| Android · 585.2 KB               |                 193.4 |               170.2 |              240.1 |            200.9 |                  29.8 |        17/20 |
| iOS · 65.6 KB                    |                 265.5 |                50.0 |              502.2 |             66.0 |                 218.5 |        20/20 |
| iOS · 585.2 KB                   |                 268.0 |                57.5 |              515.8 |             66.1 |                 217.0 |        20/20 |

The largest difference came before the page's navigation time origin. On iOS with the smaller screen, this interval fell from a median 247.0 ms to 18.0 ms. On Android it fell from 25.3 ms to 1.5 ms. Android still spent a median 166.9 ms from navigation start to FCP in the early-mount condition. This helps explain why an empty view made more difference on the simulator than on the emulator.

The paired reduction is the median of `fresh − premounted` within each round. Subtracting the two column medians can yield a different number. The p90 values summarize this small sample. They cannot predict a production service percentile.

## What changed

1. The release test app preloaded two signed React screens, one 65,635 bytes and one 585,232 bytes after Brotli compression. It waited for the writes to finish. Only these two document requests reached the local replay server on each platform.
2. In each round, the app waited about 500 ms before simulating a tap in both conditions. The fresh case mounted a new WebView at that point. The early case mounted a new empty WebView at the start of the wait and let the SDK resolve its native memory handle.
3. A test-only wrapper held the native `display` call until the simulated tap. Page scripts, rendering and messaging started after that signal. The test checked the URL, memory source, absence of secondary requests and dispatch timing on every trial. It created a fresh view for every observation and discarded it afterwards.
4. The order of the two cases and the two workloads alternated. Four warm-up screens per platform were omitted, leaving 80 observations per platform. No measured round was discarded.

The 500 ms lead is time paid in advance. The early case also moves the in-memory lookup and RN mount work ahead of the tap. A fresh case dispatched the display command about 1–1.4 ms after the tap. The test does not isolate native allocation alone. It does not measure battery use, idle memory cost or the cost of preparing a screen that never opens. The precreated view was attached with no document. Background suspension and offscreen throttling may behave differently.

The app process was already running. The Android 14 API 34 arm64 emulator used System WebView 113.0.5672.136. The iPhone 16 simulator used iOS 26.5. Both used React Native 0.89.0 and react-native-webview 14.0.1 in release builds. These results are specific to virtual devices and this run. Compare conditions within a row. The [earlier document benchmarks](./results.ko.md) used different scheduling and a different run.

## Reproduce

Run `npm run check:premount` in the checkout to recompute the results from the committed CSVs. The source fixture and raw recordings are excluded from the package.

For a new run, follow the [device setup](../test/device/README.md) and [local replay procedure](../test/field/README.md#replay-with-a-response-delay-and-rate-limit). Use an isolated simulator or emulator. Set `APP` to the disposable HelloWorld project and `TLS` to its temporary certificate directory. Build the field assets first.

```sh
npm run build:demo
npm run release:field
cp test/field/premount.js "$APP/index.js"
node test/field/replay.mjs "$TLS" "$APP" > replay.log
```

In another terminal start the report listener. The test only needs the controller's `/report` endpoint. Keep both processes running. Use a separate output file for each run.

```sh
node test/field/control.mjs "$TLS" test/field/plan.json > host.log
```

Bundle **after** replay has written the configuration. On Android forward ports 34687 and 34688 with `adb reverse`. Launch once, wait for the `passed` event and verify that the replay log only contains the two initial screen requests. Stop the servers and remove test trust material and port mappings. To import a completed log into the checkout, run `node test/field/premount.mjs android host.log` or substitute `ios`. Importing replaces that platform's CSV.

`lead` is the actual lead time including timer scheduling. `wait` is the tap timestamp minus the time the display wrapper received the command. A negative value means the command arrived after the tap. `dispatch` measures when it was forwarded to native. `offset` is the page's time origin minus the simulated tap timestamp. `fcp` is the web paint entry's start time. The reported `tapFcp` is `offset + fcp`. `elapsed` ends when RN receives the result message and includes the fixture's reporting delay.

## 한국어 요약

문서를 미리 받은 상태에서 WebView만 약 0.5초 일찍 만들어 봤습니다. 두 조건 모두 화면을 열기 전까지 페이지 코드는 실행하지 않았습니다. Android 에뮬레이터에서는 화면을 열고 첫 콘텐츠가 보이기까지 약 30ms, iOS 시뮬레이터에서는 약 217~219ms 줄었습니다. 같은 회차의 차이를 구한 뒤 중앙값을 낸 결과입니다.

사전 생성 시간과 메모리 비용은 별도로 듭니다. 실제 기기의 성능과 사용하지 않은 화면을 미리 준비하는 비용은 측정하지 않았습니다. 이 실험에는 테스트용 래퍼를 썼습니다. 현재 제공하는 [사전 생성 API](./ko.md#빈-webview-미리-만들기)는 별도로 측정했습니다. `preload(url)`은 문서까지만 준비합니다.

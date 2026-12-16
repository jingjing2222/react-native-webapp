# Native preload measurements

We measured two different waits. A process launch includes React Native startup and a new WebView. A screen opened inside a running app can already have a signed file on disk. The scheduler had its largest effect in the second case when other downloads occupied the old Android worker pool.

## Starting the app

These are medians in milliseconds over 12 process launches per cell. Each launch used a unique signed URL. A lower number means the first content appeared sooner. The native host starts its GET before starting React Native. The JS preload runs at the start of the first React effect, immediately before requesting the screen. On demand starts the GET as the screen mounts.

### Native startup hook to first contentful paint

| Platform | Profile  | On demand | JS preload | Native preload |
| -------- | -------- | --------: | ---------: | -------------: |
| Android  | 10 Mbps  |     792.3 |      753.0 |          761.8 |
| Android  | 1.6 Mbps |     794.7 |      767.5 |          760.9 |
| iOS      | 10 Mbps  |     596.4 |      601.8 |          598.9 |
| iOS      | 1.6 Mbps |     626.3 |      626.7 |          601.5 |

### Document resolution during mount

| Platform | Profile  | On demand | JS preload | Native preload |
| -------- | -------- | --------: | ---------: | -------------: |
| Android  | 10 Mbps  |     226.2 |      246.4 |          113.8 |
| Android  | 1.6 Mbps |     504.7 |      495.6 |          414.9 |
| iOS      | 10 Mbps  |     167.5 |      165.0 |           54.3 |
| iOS      | 1.6 Mbps |     496.5 |      495.7 |          372.3 |

The native GET consumed less of the mount interval in both profiles. Some of this work overlaps WebView startup, so the reduction in document wait does not translate directly into the same reduction in first paint. Results on fast links were close. A JS preload triggered by an earlier user action can have a longer head start than the JS call in this test.

### Uncertainty in the first paint comparison

The table shows the change in launch-to-paint time for native preload compared with JS preload. Negative values mean the native start was faster. We resampled whole rounds with replacement 10,000 times and took the 2.5th and 97.5th percentiles of the difference in medians. Three intervals include zero. Only the iOS slow profile showed a consistent improvement in this sample.

| Platform | Profile  | Change (ms) | Bootstrap 95% interval (ms) |
| -------- | -------- | ----------: | --------------------------: |
| Android  | 10 Mbps  |         8.8 |                   -58 to 77 |
| Android  | 1.6 Mbps |        -6.6 |                  -68 to 111 |
| iOS      | 10 Mbps  |        -2.9 |                    -13 to 7 |
| iOS      | 1.6 Mbps |       -25.2 |                  -35 to -17 |

All 144 launches requested the target document once, kept the original URL and fragment, verified its signature, painted the inline screen without recovery and restored the persisted document from a second client. The 60,092-byte Brotli response decoded to 223,791 bytes. The local HTTPS server added 80 ms at 10 Mbps or 150 ms at 1.6 Mbps and paced writes in 4 KiB chunks. This models a document transfer on an otherwise idle connection.

The launch interval starts in Android `Application.onCreate` or iOS `application(_:didFinishLaunchingWithOptions:)` just before the preload decision. The app records a separate mount timestamp and the page reports `performance.timeOrigin + firstContentfulPaint.startTime`. Both clocks run on the device. The end point is browser paint, independent of when the host receives the message. Process creation before the launch hook is outside the measurement. `onPerformance.resolveMs` begins at the adapter layout effect. Each interval is summarized separately.

## Opening a cached screen under Android load

We seeded a signed 60,913-byte Brotli page, flushed its file and opened it through a new client. The server delayed other document GETs by 450 ms each. The test waited until the server observed the expected overlap before requesting the screen. Each cell contains 16 measured opens, split between two launches. We reversed build order on the second pass and discarded one warmup round per launch. The server confirmed every target GET was the seed and all 128 measured screens resolved from storage.

| Background work                       | Previous first paint | New first paint | Previous resolve | New resolve |
| ------------------------------------- | -------------------: | --------------: | ---------------: | ----------: |
| No other GET                          |                155.1 |           170.8 |              1.4 |         1.5 |
| Two preloads                          |                169.4 |           170.3 |              1.3 |         1.5 |
| Three preloads submitted at once      |                604.0 |           162.8 |            449.4 |         1.4 |
| Three preloads, caller limited to two |                154.8 |           169.6 |              1.2 |         1.4 |

All times are median milliseconds. First paint here starts at the request to mount the screen. The previous build was [bd0a75c](https://github.com/jingjing2222/react-native-webapp/commit/bd0a75c92dc35b0726cf055566c71ab274da263e). The new build combines the separate verification worker and two-request background limit. This comparison measures their combined effect.

With three simultaneous submissions, first paint went from 604.0 to 162.8 ms. The time until all three speculative requests completed went from 462.9 to 917.3 ms because the third ran in a second wave. The 450 ms delay is a stress case. Avoid assuming a similar saving without contention.

## Checks and limits

The [launch fixture](../test/device/preload/README.md) also ran four behavioral cases three times per platform. Across those 24 launches the server saw 24 target GETs. All 24 running background requests cancelled by the fixture closed their connections. No queued cancellation reached the server. In the shared case two native calls and three RN clients used one transfer, one RN client withdrew and the remaining clients verified the same digest.

Both hosts used React Native 0.89.0, React 19.3.1 and react-native-webview 14.0.1 in release mode. The devices were an Android 14 API 34 arm64 emulator with System WebView 113.0.5672.136 and an iPhone 16 simulator on iOS 26.5. Each round shuffled the six launch conditions. These are local virtual devices with warm OS caches. They do not estimate population percentiles, battery impact, cellular connection setup or the cost of incorrectly predicting a destination.

See the [launch samples](../test/device/preload/launch.csv), [queue samples](../test/device/preload/queue.csv) and [analysis](../test/device/preload/analyze.mjs). Run `node test/device/preload/analyze.mjs` from the checkout to validate the counts and recompute the tables. The JS preload, on-demand and native cases use the same application binary on each platform.

[Native API](./native-preload.md) · [Performance callback](./api.md#performance) · [WebView mounting experiment](./premount.md)

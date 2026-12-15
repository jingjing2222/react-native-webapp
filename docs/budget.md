# Choosing the inline boundary

For a React screen like the [live calculator](https://webapp.jingjing2222.com/), start with a **100,000-byte Brotli budget for the entire document**. Our measurement screen starts at 65.6 KB. That leaves room for about 33 KB of additional first-render code. Reconsider the boundary when the document approaches 130 KB or the rate of reuse changes. The SDK's decoded limit of 4 MiB is a safety cap.

[Android public](./measurements/field-tables.md) · [Android replay](./measurements/paced-tables.md) · [iOS public](./measurements/ios-field-tables.md) · [iOS replay](./measurements/ios-paced-tables.md) · [Restore results](./measurements/restore-tables.md) · [한국어 실측 보고서](./results.ko.md)

| Ship inline                                             | Request from the server                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| Boot code, initial route, UI runtime, critical CSS      | Other screens, editors, charts and large SDKs that can wait for user intent |
| Small SVGs, layout placeholders and a system font stack | Photos, video, full font families and optional locales                      |
| Public static labels and version-compatible constants   | Balances, orders, permissions, account data and tokens                      |
| A first-screen skeleton when live data is required      | Same-origin API calls started as soon as the route knows what it needs      |

For a large hero image that determines LCP, start its separate request early and reserve its dimensions. Delaying every image until user input can hurt the visible result. Use the plugin's `allowRemoteAsset` to keep intentional media, CSS URLs and matching image or font preloads. Set `brotliQuality` to match the delivery server. Split separate features into independent document builds if the initial route would otherwise pull in all of their code. The default plugin checks script chunk dependencies.

The [separate host timing experiment](./premount.md) holds the document in memory and varies when the host mounts the WebView.

## Measuring the decision

In the Android [controlled replay](./measurements/paced-tables.md) we delayed each response by 80 ms and scheduled its bytes at 10 Mbps. The 65.6 KB React screen painted in 283 ms on a first request, 147 ms after preload and 169 ms from a native file. A stock WebView navigating to the separate build took 293 ms with cold assets and 169 ms with warm assets. Preloading the inline document took 137 ms before the mount. These are medians over 12 fresh WebView mounts in a running Android app.

We tested three different kinds of extra content. Each pair used the same screen and resource, with the delivery method changed. The advantage of one less request depends on when the screen needs those bytes.

| Content                              | Observation on the controlled connection                                                                                                                                        | Decision                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| JS required before React renders     | With no cached resources, inline won in every round for the seven sizes from 4.2 KB to 532.4 KB. Replacing just the HTML with warm assets reversed the result for larger sizes. | Start with the first route. Reuse large, stable files across releases when possible.                                 |
| A 66.5 KB PNG                        | On first visit, a separate high-priority request brought FCP from 329 to 279 ms, but moved the complete image frame from 344 to 416 ms.                                         | Choose which visual milestone matters. Reserve space and separate larger photos for text-first screens.              |
| A 65.8 KB JSON table behind a button | Fetching on click brought first FCP from 334 to 279 ms. It increased the time after clicking from 12 to 161 ms.                                                                 | In the [mean wait model](./measurements/paced-estimates.csv), the crossover is about 40% of visits using the button. |

### Android public deployment and native restoration

The same screen on the [public server](https://webapp.jingjing2222.com/field/v1/shell/0/inline) had a 287 ms median for the first inline request, 167 ms after a completed preload, and 157 ms after restoring a native file. An inline preload took 318 ms before mounting. Sessions paid that cost even if the screen was never opened. For the same loader with separate JS and CSS, the cold median was 975 ms. On HTML replacement the cached JS and CSS brought the separate layout down to 219 ms versus 370 ms for inline.

Public response times were highly variable. With an additional 32.8 KB of required JS, first-visit medians were 307 ms inline and 755 ms separate. Their p90 values were 526 and 1,430 ms. We kept all observations. The public run showed a strong advantage for removing a cold request. Its size curve was too irregular to locate a single cutoff.

To compare persistence, we selected only self-contained documents with no subresource requests. The [previous AsyncStorage body store](./measurements/legacy-android.csv) and [native cache files](./measurements/restore-tables.md) gave overall FCP medians of 169.1 and 166.9 ms respectively across 240 mounts each. For transfers of 500 KB or more the medians were 185.8 and 168.9 ms across 36 mounts each. The two builds ran sequentially. This difference includes scheduling and rendering. The new path also avoids serializing potentially large documents in JS.

### What if the browser already has the file on Android?

Suppose the app needs a new HTML download. At a **50% chance of reusing the external JS**, the mean model favors inline by 22 ms for an extra 32.8 KB (99 KB total). It favors separate delivery by 5 ms for 65.8 KB extra (133 KB total) and 33 ms for 131.9 KB extra (198 KB total). A 5 ms difference is small relative to the scheduling noise. At a 25% hit rate the change in direction falls between 132 KB and 265 KB of extra JS. At a 75% hit rate it falls between 16 KB and 33 KB. The assumed hit rates are scenarios. They were not collected from production users.

The [experiment procedure](../test/field/README.md) describes the UI work, the cache states, the public deployment, and how the [expected time model](../test/field/model.mjs) combines means. Every measured screen stays in the CSVs. The measurements above use a running release app on one Android 14 arm64 emulator with React Native 0.89.0 and react-native-webview 14.0.1. Each screen creates a new WebView. We measured time from the React mount request through browser FCP. The image proxy additionally waits for decode and two animation frames. This proxy can differ from LCP.

### iOS and the time before navigation

We repeated the same experiment on an iPhone 16 simulator running iOS 26.5. In the [controlled replay](./measurements/ios-paced-tables.md), the 65.6 KB inline page took 250 ms for a first load, 250 ms from disk and 254 ms after preload. The respective medians from the mount request to the page's navigation start were 231, 229 and 240 ms. That interval includes view setup as well as document resolution. They can overlap, which limits the benefit of completing a small download before mounting.

On the [public iOS run](./measurements/ios-field-tables.md), the same page took 265 ms at first load, 234 ms from disk and 263 ms after preload. A stock WebView first load took 933 ms. The 492 samples with cold external requests had slightly larger Resource Timing byte counts than the verified files, with a median difference of 0.18%. We retained all browser observations and used the verified file sizes for the tables.

Preloading mattered more for a larger document on the controlled connection. The 585 KB inline script screen went from 632 to 263 ms. For a new document download with a hypothetical 50% external cache hit rate, the [iOS model](./measurements/ios-paced-estimates.csv) favored inline through 265 KB of additional required JS and separate delivery at 532 KB. The shared starting budget follows the smaller Android range. Profile both platforms on representative hardware before changing the budget.

## Actual build

The Vite 8 demo includes React, React DOM, the calculator and the styling. The calculator is interactive before the size API returns.

| Representation  | Raw bytes | Brotli bytes |
| --------------- | --------: | -----------: |
| Web HTML        |       467 |          188 |
| Initial JS      |   221,651 |       59,385 |
| CSS             |     1,771 |          696 |
| Web total       |   223,889 |       60,269 |
| Single document |   223,791 |       60,092 |

The single document saves 177 compressed bytes in this build. The significant potential win is skipping discovery of the JS and CSS and moving the initial GET before the tap. The two web assets can download in parallel. A browser with an existing immutable asset cache may transfer less than a replaced inline document. Measure both paths.

## Deferred catalog

Run `npm run analyze:split` from a clean checkout after `npm ci`. The script builds a temporary copy of the demo with the default startup check and Vite module preloads disabled. It adds 2,731 synthetic records from `catalog(64)` behind a dynamic import and compares two outputs. The signed demo stays untouched. The test fixes the entry filename because Vite includes the temporary directory in its hash. The deferred file keeps its content hash.

| Build                            | Decoded HTML | Brotli HTML | On-demand JS, Brotli |
| -------------------------------- | -----------: | ----------: | -------------------: |
| Entry without the catalog        |    224,086 B |    60,193 B |                  0 B |
| Catalog bundled into the entry   |    341,156 B |   121,401 B |                  0 B |
| Catalog behind a deferred import |    226,196 B |    60,913 B |             59,957 B |

The split version met the 100,000-byte initial budget. It saved 60,488 compressed bytes on the first request. A user opening the catalog still pays for the second request unless a cache satisfies it. This measurement uses Brotli quality 11 and the locked dependencies. It measures build output only. Use [device measurements](./api.md#performance) to check first paint on your target screens.

## Transfer model

Extra transfer time in milliseconds is `8 × extra compressed bytes / (1,000 × Mbps)`. For one avoided serial round trip, the break-even extra payload in decimal KB is `Mbps × RTT in ms / 8`. At 1.6 Mbps and 150 ms the break-even point is 30 KB. At 10 Mbps and 80 ms it is 100 KB. At 50 Mbps and 30 ms it is 187.5 KB. If the resource is unused before first paint, adding it saves zero critical round trips.

The rows below use compressed sizes from the [payload generator](../test/device/payloads.mjs). The first column is the original binary size before base64 embedding. The last three are **estimated marginal download times**, excluding connection setup, latency, parsing and execution.

| Extra binary | Total Brotli | 1.6 Mbps | 10 Mbps | 50 Mbps |
| ------------ | -----------: | -------: | ------: | ------: |
| None         |     60,092 B |     0 ms |    0 ms |    0 ms |
| 64 KiB       |    125,834 B |   329 ms |   53 ms |   11 ms |
| 256 KiB      |    322,470 B | 1,312 ms |  210 ms |   42 ms |
| 1 MiB        |  1,109,533 B | 5,247 ms |  840 ms |  168 ms |

A separate stable file can survive many app releases in the browser cache. Every changed inline document resends its embedded bytes. For a non-critical resource, compare how often users need it and how often it changes with the cost of downloading it on every release. Never use the transfer budget to justify bundling private or time-sensitive data.

## Historical Android size experiment

This earlier control used a JS string adapter from [the initial preview](https://github.com/jingjing2222/react-native-webapp/tree/cb7b115). The current loader persists native files.

A release-mode React Native 0.89.0 app with react-native-webview 14.0.1 ran on an Android 14 (API 34) arm64 emulator. Each trial mounted a fresh WebView in a warm app process. The app measured time from requesting the React mount until it received the page's first paint message. That interval includes scheduling, mount, document loading, web FCP and bridge delivery. The final column shows the browser's own FCP measured relative to navigation for the memory path.

| Extra binary | Local HTTPS GET | Native memory | JS string store | Web FCP from memory |
| ------------ | --------------: | ------------: | --------------: | ------------------: |
| None         |        181.5 ms |      173.1 ms |        180.5 ms |            134.2 ms |
| 64 KiB       |        176.8 ms |      173.3 ms |        171.8 ms |            130.0 ms |
| 256 KiB      |        183.1 ms |      173.2 ms |        183.8 ms |            129.1 ms |
| 1 MiB        |        202.3 ms |      192.1 ms |        193.6 ms |            145.6 ms |

Two runs each contained nine rotating rounds of four sizes and three modes. We excluded round zero of each run and kept 192 of 216 measurements, 16 per cell. Values are medians. The local HTTPS route used ADB reverse forwarding and signed bodies. The memory path preloaded the document. The storage path restored a serialized record from a JS Map using a new client. The preload and prior save occurred before the timer started.

These are emulator observations. The Map omits database I/O. The extra payload is deterministic, poorly compressible binary data in an inert script element. It does not include image decoding, font shaping or extra JS execution. Small differences inside the first three rows should be treated as noise. Network estimates above are separate from this loopback measurement. This historical experiment only checked the iOS app for functional behavior. The newer paired experiment above timed both platforms.

Run `npm run analyze` to recompute the table. [Raw measurements](./measurements/android-api34.csv) · [Compressed sizes](./measurements/payloads.json) · [Device procedure](../test/device/README.md)

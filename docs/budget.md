# Choosing the inline boundary

Start with the code needed for the first useful screen. For a small CSR page like the [live calculator](https://webapp.jingjing2222.com/), try a **100,000-byte Brotli budget** for the initial document. Keep 20,000 bytes or less for discretionary assets on slow connections. These are engineering targets for this example. The SDK's decoded limit of 4 MiB is a safety cap.

| Ship inline                                             | Request from the server                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| Boot code, initial route, UI runtime, critical CSS      | Other screens, editors, charts and large SDKs that can wait for user intent |
| Small SVGs, layout placeholders and a system font stack | Photos, video, full font families and optional locales                      |
| Public static labels and version-compatible constants   | Balances, orders, permissions, account data and tokens                      |
| A first-screen skeleton when live data is required      | Same-origin API calls started as soon as the route knows what it needs      |

For a large hero image that determines LCP, start its separate request early and reserve its dimensions. Delaying every image until user input can hurt the visible result. Use the plugin's `allowRemoteAsset` for intentional media and CSS URL exceptions. Split separate features into independent document builds if the initial route would otherwise pull in all of their code. The default plugin checks script chunk dependencies.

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

## Android device experiment

A release-mode React Native 0.89.0 app with react-native-webview 14.0.1 ran on an Android 14 (API 34) arm64 emulator. Each trial mounted a fresh WebView in a warm app process. The app measured time from requesting the React mount until it received the page's first paint message. That interval includes scheduling, mount, document loading, web FCP and bridge delivery. The final column shows the browser's own FCP measured relative to navigation for the memory path.

| Extra binary | Local HTTPS GET | Native memory | JS string store | Web FCP from memory |
| ------------ | --------------: | ------------: | --------------: | ------------------: |
| None         |        181.5 ms |      173.1 ms |        180.5 ms |            134.2 ms |
| 64 KiB       |        176.8 ms |      173.3 ms |        171.8 ms |            130.0 ms |
| 256 KiB      |        183.1 ms |      173.2 ms |        183.8 ms |            129.1 ms |
| 1 MiB        |        202.3 ms |      192.1 ms |        193.6 ms |            145.6 ms |

Two runs each contained nine rotating rounds of four sizes and three modes. We excluded round zero of each run and kept 192 of 216 measurements, 16 per cell. Values are medians. The local HTTPS route used ADB reverse forwarding and signed bodies. The memory path preloaded the document. The storage path restored a serialized record from a JS Map using a new client. The preload and prior save occurred before the timer started.

These are emulator observations. The Map omits database I/O. The extra payload is deterministic, poorly compressible binary data in an inert script element. It does not include image decoding, font shaping or extra JS execution. Small differences inside the first three rows should be treated as noise. Network estimates above are separate from this loopback measurement. The iOS app was checked for functional behavior only.

Run `npm run analyze` to recompute the table. [Raw measurements](./measurements/android-api34.csv) · [Compressed sizes](./measurements/payloads.json) · [Device procedure](../test/device/README.md)

# Loading self-contained HTML after a prior save

These are separate runs on the same Android emulator. Each cell reports **mount to navigation start / mount to FCP** in milliseconds, both medians. The two intervals start together. Do not add them. The first includes the cost of creating a view, retrieving and checking the document, and starting navigation. The WebView can continue working in parallel with retrieval.

The two restore cases create a new client in a running app. The memory case uses a completed preload. All pages are self-contained and make no secondary requests. The 240 mounts per method cover 20 workload and size combinations, each repeated 12 times. Click actions occur after FCP. The process restart test checks functionality separately.

| Inline transfer size | Mounts per method | Prior JS body store | Native file | Native memory |
| --- | ---: | ---: | ---: | ---: |
| All sizes | 240 | 24.5 / 169.1 | 23.2 / 166.9 | 13.6 / 164.7 |
| Below 100 KB | 108 | 23.4 / 168.1 | 22.9 / 163 | 13.4 / 158.3 |
| 100 to under 200 KB | 72 | 24.5 / 168.6 | 23.4 / 157.9 | 14.4 / 164.4 |
| 200 to under 500 KB | 24 | 25.6 / 184.4 | 22.9 / 168.6 | 14.3 / 171.3 |
| 500 KB and above | 36 | 29.5 / 185.8 | 23.6 / 168.9 | 11.4 / 170.6 |

The JS reference stored the complete record with AsyncStorage 2.2.0. The native version restores from the app cache directory. Run order, scheduling, the workload mix and WebView rendering all affect the difference. These intervals cannot isolate a bridge-only cost.

[Per-workload medians and uncompressed bytes](./restore.csv) · [Current raw data](./field-android.csv) · [Earlier raw data](./legacy-android.csv) · [Device procedure](../../test/field/README.md)

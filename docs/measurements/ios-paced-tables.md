# iOS · Loopback HTTPS replay at 10 Mbps with 80 ms of response delay

Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.

There are 12 trials per cell and 1,944 observations in total, excluding warm-up. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores a native file with a warm browser cache. An update downloads the document again with the previous resource cache available.

We found 0 unexpected cache states and 0 differences between Resource Timing byte counts and built asset sizes. The tables use the verified build sizes.

[Raw observations](./paced-ios.csv) · [Medians, p90 and paired ranges](./ios-paced-summary.csv) · [Model estimates](./ios-paced-estimates.csv) · [Exact byte counts](./field-sizes.json)

## React runtime, entry and stylesheet · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 64.3 | 65.6 | 250 / 383 · +135 (12) | 254 / 388 · +122 (10) | 250 / 251 · +2 (6) | 258 / 259 · +2 (7) |

## Required JavaScript table · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.2 | 70.2 | 265 / 332 · +67 (12) | 266 / 335 · +69 (10) | 249 / 265 · +18 (11) | 252 / 259 · +2 (8) |
| 16.4 | 82.7 | 252 / 334 · +82 (11) | 259 / 352 · +93 (11) | 266 / 250 · -8 (4) | 250 / 260 · +18 (9) |
| 32.8 | 99.0 | 252 / 350 · +100 (11) | 281 / 369 · +95 (11) | 265 / 250 · -15 (4) | 252 / 261 · +12 (7) |
| 65.8 | 132.6 | 258 / 382 · +132 (12) | 266 / 396 · +125 (12) | 258 / 266 · +17 (7) | 251 / 266 · +14 (6) |
| 131.9 | 198.4 | 282 / 444 · +156 (10) | 262 / 455 · +191 (10) | 258 / 267 · +16 (8) | 282 / 282 · 0 (4) |
| 264.7 | 331.4 | 407 / 559 · +153 (12) | 267 / 566 · +302 (12) | 250 / 277 · +26 (9) | 399 / 266 · -147 (1) |
| 532.4 | 585.2 | 632 / 766 · +150 (12) | 263 / 772 · +509 (12) | 282 / 267 · -14 (3) | 624 / 283 · -333 (0) |

## First-screen PNG · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 250 / 251 · +2 (7) | 265 / 270 · +6 (7) | 258 / 249 · 0 (6) | 251 / 258 · +2 (7) |
| 9.2 | 73.8 | 251 / 250 · -1 (5) | 261 / 261 · +10 (7) | 250 / 251 · 0 (5) | 250 / 265 · +9 (9) |
| 17.4 | 82.1 | 249 / 263 · +1 (6) | 271 / 253 · -9 (1) | 265 / 250 · -7 (3) | 251 / 266 · +16 (8) |
| 33.7 | 98.7 | 257 / 257 · 0 (4) | 274 / 254 · -21 (2) | 266 / 251 · -1 (5) | 250 / 259 · +1 (7) |
| 66.5 | 131.9 | 250 / 250 · +1 (6) | 266 / 258 · -11 (5) | 266 / 260 · +1 (7) | 266 / 259 · 0 (5) |
| 131.9 | 197.9 | 282 / 250 · -33 (2) | 272 / 268 · -6 (5) | 250 / 266 · +15 (9) | 282 / 267 · -16 (0) |
| 262.8 | 329.3 | 399 / 250 · -157 (1) | 286 / 268 · -18 (3) | 259 / 267 · +9 (7) | 407 / 266 · -148 (0) |
| 524.5 | 592.6 | 631 / 266 · -365 (0) | 275 / 254 · -21 (2) | 265 / 277 · +14 (8) | 633 / 266 · -368 (0) |

## First-screen PNG · Tap to the first complete screen

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 282 / 349 · +68 (12) | 298 / 368 · +70 (12) | 283 / 298 · +16 (8) | 283 / 298 · 0 (5) |
| 9.2 | 73.8 | 282 / 352 · +68 (12) | 295 / 369 · +82 (11) | 283 / 283 · 0 (5) | 282 / 283 · +1 (6) |
| 17.4 | 82.1 | 282 / 365 · +83 (12) | 290 / 369 · +80 (10) | 283 / 283 · 0 (5) | 282 / 299 · +17 (9) |
| 33.7 | 98.7 | 283 / 366 · +83 (10) | 308 / 385 · +79 (11) | 282 / 291 · +16 (8) | 283 / 298 · +8 (6) |
| 66.5 | 131.9 | 282 / 399 · +117 (12) | 313 / 414 · +104 (10) | 283 / 299 · +16 (9) | 283 / 291 · +15 (8) |
| 131.9 | 197.9 | 299 / 466 · +150 (9) | 310 / 477 · +165 (9) | 282 / 299 · +18 (10) | 299 / 298 · -1 (4) |
| 262.8 | 329.3 | 424 / 582 · +158 (12) | 305 / 586 · +281 (12) | 299 / 299 · +8 (6) | 431 / 299 · -133 (0) |
| 524.5 | 592.6 | 664 / 798 · +135 (12) | 293 / 803 · +510 (12) | 299 / 315 · +8 (6) | 665 / 314 · -351 (0) |

## On-demand JSON · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 251 / 250 · -4 (6) | 258 / 271 · +7 (7) | 236 / 282 · +40 (11) | 250 / 258 · +1 (8) |
| 65.8 | 132.6 | 265 / 265 · +1 (7) | 267 / 257 · -12 (3) | 249 / 266 · +16 (9) | 251 / 266 · +15 (9) |
| 131.9 | 198.4 | 282 / 250 · -33 (0) | 262 / 257 · -3 (5) | 266 / 266 · +9 (7) | 282 / 257 · -24 (1) |
| 532.4 | 585.4 | 616 / 258 · -351 (0) | 264 / 257 · -6 (5) | 266 / 266 · 0 (5) | 632 / 282 · -340 (0) |

## On-demand JSON · Optional action until the next painted frames

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 11 / 127 · +116 (12) | 11 / 127 · +116 (12) | 10 / 10 · 0 (4) | 10 / 10 · +1 (6) |
| 65.8 | 132.6 | 10 / 160 · +150 (12) | 10 / 160 · +148 (12) | 10 / 10 · 0 (5) | 10 / 10 · 0 (4) |
| 131.9 | 198.4 | 10 / 204 · +193 (12) | 10 / 195 · +185 (12) | 10 / 10 · 0 (3) | 10 / 10 · 0 (3) |
| 532.4 | 585.4 | 11 / 528 · +517 (12) | 11 / 528 · +518 (12) | 10 / 10 · 0 (5) | 10 / 10 · 0 (2) |

## Timing inside the inline React screen

These columns are medians of three intervals measured on the same mounts. A column median need not equal the sum or difference of two other medians. The first interval includes mount, document resolution and any time waiting for the view. It is not an isolated file read.

| Mode | Mount to navigation start | Navigation to FCP | Mount to FCP |
| --- | ---: | ---: | ---: |
| first | 230.5 ms | 16 ms | 249.5 ms |
| preload | 240 ms | 20.5 ms | 254 ms |
| return | 229 ms | 20 ms | 250 ms |
| update | 228.5 ms | 27 ms | 257.5 ms |

## Browser baseline

This control uses the same shell fixture on a regular WebView without the SDK. The HTML bypasses browser caching. The CSS and JS can be reused on the second navigation.

| Resource cache | Tap to FCP median | Tap to FCP p90 |
| --- | ---: | ---: |
| Empty | 476 ms | 499.1 ms |
| Warm | 350 ms | 366.9 ms |

Preload time is outside the tap measurements. See the `preparation` entries in the summary CSV for the cost paid before the tap. A cold resource cache for preload is intentional. A WebView first created at mount has not fetched secondary assets.

# iOS · Public HTTPS experiment

Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.

There are 12 trials per cell and 1,944 observations in total, excluding warm-up. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores a native file with a warm browser cache. An update downloads the document again with the previous resource cache available.

We found 0 unexpected cache states and 492 differences between Resource Timing byte counts and built asset sizes. For the 492 differing nonempty transfers, the median relative difference was 0.18%. Raw browser counters remain in the CSV. The tables use the verified build sizes.

[Raw observations](./field-ios.csv) · [Medians, p90 and paired ranges](./ios-field-summary.csv) · [Model estimates](./ios-field-estimates.csv) · [Exact byte counts](./field-sizes.json)

## React runtime, entry and stylesheet · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 64.3 | 65.6 | 265 / 1215 · +947 (11) | 263 / 905 · +632 (11) | 234 / 276 · +33 (10) | 266 / 791 · +92 (7) |

## Required JavaScript table · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.2 | 70.2 | 333 / 1024 · +569 (12) | 273 / 1268 · +955 (12) | 250 / 267 · +16 (7) | 266 / 274 · +33 (8) |
| 16.4 | 82.7 | 432 / 910 · +361 (9) | 259 / 799 · +533 (11) | 250 / 268 · +24 (9) | 299 / 508 · +84 (7) |
| 32.8 | 99.0 | 282 / 796 · +514 (12) | 261 / 610 · +354 (12) | 234 / 282 · +41 (11) | 398 / 282 · -40 (3) |
| 65.8 | 132.6 | 358 / 824 · +394 (10) | 262 / 667 · +406 (11) | 242 / 259 · +17 (8) | 367 / 282 · -40 (4) |
| 131.9 | 198.4 | 324 / 638 · +329 (10) | 261 / 912 · +627 (12) | 251 / 253 · +15 (9) | 325 / 274 · -76 (3) |
| 264.7 | 331.4 | 692 / 941 · +342 (9) | 265 / 713 · +446 (11) | 250 / 282 · +17 (10) | 933 / 507 · -525 (1) |
| 532.4 | 585.2 | 898 / 886 · -46 (5) | 267 / 756 · +494 (12) | 251 / 275 · +17 (8) | 741 / 407 · -192 (3) |

## First-screen PNG · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 290 / 274 · -33 (2) | 266 / 261 · 0 (6) | 249 / 268 · +9 (8) | 274 / 266 · 0 (5) |
| 9.2 | 73.8 | 507 / 266 · +1 (7) | 262 / 258 · -8 (5) | 251 / 266 · +15 (8) | 557 / 268 · -217 (4) |
| 17.4 | 82.1 | 507 / 273 · -209 (3) | 268 / 266 · -7 (5) | 249 / 275 · +25 (10) | 299 / 340 · +64 (7) |
| 33.7 | 98.7 | 299 / 266 · -25 (3) | 262 / 265 · -2 (5) | 249 / 266 · +18 (10) | 349 / 287 · +15 (7) |
| 66.5 | 131.9 | 300 / 291 · -9 (4) | 261 / 279 · +12 (9) | 250 / 269 · +18 (9) | 348 / 281 · -82 (4) |
| 131.9 | 197.9 | 407 / 250 · -74 (2) | 267 / 266 · -2 (5) | 249 / 282 · +32 (9) | 541 / 332 · -58 (4) |
| 262.8 | 329.3 | 583 / 282 · -183 (3) | 261 / 268 · +4 (6) | 251 / 277 · +11 (7) | 616 / 481 · -41 (5) |
| 524.5 | 592.6 | 599 / 281 · -258 (1) | 277 / 271 · -6 (5) | 266 / 267 · +2 (7) | 748 / 307 · -425 (1) |

## First-screen PNG · Tap to the first complete screen

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 307 / 1207 · +675 (12) | 298 / 1155 · +862 (12) | 282 / 316 · +25 (9) | 299 / 315 · 0 (5) |
| 9.2 | 73.8 | 524 / 1149 · +575 (11) | 295 / 1080 · +783 (11) | 283 / 300 · +16 (8) | 574 / 315 · -215 (3) |
| 17.4 | 82.1 | 523 / 890 · +526 (9) | 306 / 1031 · +676 (12) | 274 / 299 · +17 (11) | 323 / 365 · +75 (7) |
| 33.7 | 98.7 | 333 / 923 · +385 (12) | 295 / 757 · +462 (11) | 283 / 299 · +16 (8) | 366 / 304 · +8 (6) |
| 66.5 | 131.9 | 332 / 965 · +524 (12) | 294 / 768 · +471 (11) | 283 / 299 · +9 (8) | 365 / 299 · -65 (3) |
| 131.9 | 197.9 | 423 / 681 · +275 (11) | 303 / 941 · +636 (12) | 283 / 299 · +16 (8) | 558 / 357 · -58 (4) |
| 262.8 | 329.3 | 608 / 1032 · +450 (9) | 304 / 1037 · +736 (12) | 283 / 307 · +25 (7) | 632 / 498 · -25 (6) |
| 524.5 | 592.6 | 624 / 949 · +291 (10) | 300 / 1191 · +906 (12) | 283 / 299 · +16 (7) | 790 / 324 · -441 (0) |

## On-demand JSON · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 458 / 266 · -92 (2) | 270 / 260 · -9 (5) | 249 / 260 · +17 (8) | 458 / 415 · -84 (4) |
| 65.8 | 132.6 | 299 / 507 · +192 (9) | 260 / 262 · -2 (5) | 235 / 250 · +17 (10) | 366 / 267 · -72 (3) |
| 131.9 | 198.4 | 340 / 265 · -58 (5) | 261 / 265 · +8 (7) | 242 / 251 · +16 (9) | 308 / 348 · +57 (6) |
| 532.4 | 585.4 | 675 / 265 · -392 (4) | 263 / 262 · -9 (5) | 265 / 249 · -7 (4) | 732 / 424 · -259 (0) |

## On-demand JSON · Optional action until the next painted frames

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 11 / 555 · +544 (12) | 10 / 695 · +685 (12) | 10 / 11 · 0 (3) | 10 / 10 · 0 (5) |
| 65.8 | 132.6 | 11 / 552 · +541 (12) | 11 / 278 · +267 (12) | 10 / 10 · +1 (6) | 10 / 10 · 0 (3) |
| 131.9 | 198.4 | 10 / 120 · +109 (12) | 10 / 461 · +451 (12) | 11 / 10 · 0 (3) | 10 / 11 · +1 (8) |
| 532.4 | 585.4 | 10 / 427 · +409 (12) | 10 / 454 · +436 (12) | 11 / 10 · 0 (2) | 10 / 11 · +1 (6) |

## Timing inside the inline React screen

These columns are medians of three intervals measured on the same mounts. A column median need not equal the sum or difference of two other medians. The first interval includes mount, document resolution and any time waiting for the view. It is not an isolated file read.

| Mode | Mount to navigation start | Navigation to FCP | Mount to FCP |
| --- | ---: | ---: | ---: |
| first | 229 ms | 26.5 ms | 264.5 ms |
| preload | 238.5 ms | 20.5 ms | 263 ms |
| return | 222 ms | 14 ms | 234 ms |
| update | 238.5 ms | 30.5 ms | 266 ms |

## Browser baseline

This control uses the same shell fixture on a regular WebView without the SDK. The HTML bypasses browser caching. The CSS and JS can be reused on the second navigation.

| Resource cache | Tap to FCP median | Tap to FCP p90 |
| --- | ---: | ---: |
| Empty | 933 ms | 1187 ms |
| Warm | 441 ms | 583 ms |

Preload time is outside the tap measurements. See the `preparation` entries in the summary CSV for the cost paid before the tap. A cold resource cache for preload is intentional. A WebView first created at mount has not fetched secondary assets.

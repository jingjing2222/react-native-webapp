# Android · Loopback HTTPS replay at 10 Mbps with 80 ms of response delay

Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.

There are 12 trials per cell and 1,944 observations in total, excluding warm-up. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores a native file with a warm browser cache. An update downloads the document again with the previous resource cache available.

We found 0 unexpected cache states and 0 differences between Resource Timing byte counts and built asset sizes. The tables use the verified build sizes.

[Raw observations](./paced-android.csv) · [Medians, p90 and paired ranges](./paced-summary.csv) · [Model estimates](./paced-estimates.csv) · [Exact byte counts](./field-sizes.json)

## React runtime, entry and stylesheet · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 64.3 | 65.6 | 283 / 349 · +69 (12) | 147 / 283 · +134 (12) | 169 / 152 · -14 (4) | 272 / 203 · -68 (0) |

## Required JavaScript table · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.2 | 70.2 | 277 / 347 · +70 (12) | 158 / 231 · +70 (12) | 153 / 169 · +12 (7) | 271 / 287 · +6 (9) |
| 16.4 | 82.7 | 296 / 364 · +65 (12) | 168 / 231 · +78 (12) | 157 / 168 · +3 (7) | 287 / 285 · -2 (2) |
| 32.8 | 99.0 | 298 / 371 · +72 (12) | 167 / 247 · +85 (12) | 168 / 169 · -1 (5) | 303 / 277 · -24 (1) |
| 65.8 | 132.6 | 342 / 397 · +64 (12) | 156 / 282 · +131 (12) | 169 / 168 · -3 (5) | 337 / 271 · -68 (0) |
| 131.9 | 198.4 | 405 / 454 · +51 (12) | 169 / 331 · +162 (12) | 169 / 167 · -2 (3) | 404 / 283 · -119 (0) |
| 264.7 | 331.4 | 537 / 602 · +69 (12) | 172 / 483 · +312 (12) | 169 / 169 · +2 (7) | 535 / 285 · -259 (0) |
| 532.4 | 585.2 | 753 / 814 · +64 (12) | 175 / 683 · +504 (12) | 177 / 186 · +2 (9) | 753 / 276 · -476 (0) |

## First-screen PNG · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 279 / 280 · -2 (5) | 158 / 153 · -5 (5) | 153 / 153 · -1 (4) | 286 / 271 · -8 (2) |
| 9.2 | 73.8 | 288 / 284 · -10 (4) | 160 / 160 · -4 (4) | 169 / 162 · -9 (4) | 287 / 270 · -8 (5) |
| 17.4 | 82.1 | 296 / 273 · -21 (2) | 173 / 164 · -9 (4) | 169 / 153 · -7 (6) | 301 / 270 · -32 (3) |
| 33.7 | 98.7 | 303 / 280 · -29 (0) | 168 / 170 · -2 (5) | 168 / 169 · +1 (6) | 304 / 284 · -33 (1) |
| 66.5 | 131.9 | 329 / 279 · -51 (0) | 157 / 159 · -2 (6) | 169 / 153 · -15 (2) | 338 / 277 · -67 (0) |
| 131.9 | 197.9 | 396 / 280 · -115 (0) | 175 / 164 · -6 (5) | 153 / 168 · +12 (8) | 403 / 284 · -116 (0) |
| 262.8 | 329.3 | 544 / 296 · -249 (0) | 176 / 159 · -13 (3) | 170 / 169 · 0 (6) | 546 / 286 · -266 (0) |
| 524.5 | 592.6 | 745 / 281 · -469 (0) | 173 / 163 · -5 (3) | 185 / 168 · -10 (3) | 770 / 284 · -485 (0) |

## First-screen PNG · Tap to the first complete screen

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 296 / 349 · +50 (12) | 174 / 240 · +61 (12) | 171 / 173 · -4 (5) | 299 / 287 · -9 (4) |
| 9.2 | 73.8 | 302 / 351 · +49 (12) | 176 / 244 · +61 (12) | 184 / 176 · -8 (5) | 305 / 289 · -12 (1) |
| 17.4 | 82.1 | 317 / 363 · +42 (12) | 189 / 258 · +67 (11) | 184 / 172 · -5 (4) | 316 / 291 · -27 (2) |
| 33.7 | 98.7 | 317 / 366 · +46 (11) | 183 / 276 · +91 (12) | 184 / 184 · +9 (7) | 326 / 298 · -35 (1) |
| 66.5 | 131.9 | 344 / 416 · +65 (12) | 175 / 275 · +96 (12) | 186 / 168 · -18 (2) | 351 / 290 · -68 (0) |
| 131.9 | 197.9 | 410 / 463 · +50 (12) | 190 / 345 · +162 (12) | 169 / 184 · +10 (9) | 417 / 300 · -117 (0) |
| 262.8 | 329.3 | 563 / 614 · +62 (12) | 191 / 488 · +291 (12) | 185 / 184 · +2 (6) | 559 / 299 · -262 (0) |
| 524.5 | 592.6 | 763 / 809 · +36 (11) | 188 / 677 · +496 (12) | 200 / 183 · -10 (3) | 783 / 298 · -485 (0) |

## On-demand JSON · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 286 / 279 · -11 (3) | 159 / 148 · -5 (5) | 169 / 163 · -1 (4) | 287 / 280 · -6 (2) |
| 65.8 | 132.6 | 334 / 279 · -58 (0) | 166 / 150 · -19 (2) | 174 / 168 · -17 (5) | 337 / 276 · -60 (0) |
| 131.9 | 198.4 | 399 / 283 · -127 (0) | 159 / 149 · -6 (4) | 158 / 171 · +9 (7) | 395 / 280 · -108 (0) |
| 532.4 | 585.4 | 742 / 287 · -451 (0) | 176 / 155 · -17 (2) | 169 / 168 · 0 (5) | 748 / 276 · -469 (0) |

## On-demand JSON · Optional action until the next painted frames

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 12 / 160 · +140 (12) | 27 / 160 · +134 (12) | 28 / 27 · 0 (5) | 12 / 12 · +1 (6) |
| 65.8 | 132.6 | 12 / 161 · +148 (12) | 27 / 161 · +135 (12) | 28 / 28 · -1 (5) | 11 / 11 · 0 (8) |
| 131.9 | 198.4 | 11 / 219 · +208 (12) | 27 / 227 · +199 (12) | 27 / 27 · 0 (6) | 12 / 12 · 0 (6) |
| 532.4 | 585.4 | 16 / 571 · +554 (12) | 27 / 564 · +536 (12) | 27 / 45 · +19 (12) | 16 / 44 · +30 (12) |

## Timing inside the inline React screen

These columns are medians of three intervals measured on the same mounts. A column median need not equal the sum or difference of two other medians. The first interval includes mount, document resolution and any time waiting for the view. It is not an isolated file read.

| Mode | Mount to navigation start | Navigation to FCP | Mount to FCP |
| --- | ---: | ---: | ---: |
| first | 140.2 ms | 141.3 ms | 282.6 ms |
| preload | 12.6 ms | 133.4 ms | 146.5 ms |
| return | 23.7 ms | 144.3 ms | 169.1 ms |
| update | 140.1 ms | 131.7 ms | 271.7 ms |

## Browser baseline

This control uses the same shell fixture on a regular WebView without the SDK. The HTML bypasses browser caching. The CSS and JS can be reused on the second navigation.

| Resource cache | Tap to FCP median | Tap to FCP p90 |
| --- | ---: | ---: |
| Empty | 292.5 ms | 302.5 ms |
| Warm | 169.1 ms | 184.9 ms |

Preload time is outside the tap measurements. See the `preparation` entries in the summary CSV for the cost paid before the tap. A cold resource cache for preload is intentional. A WebView first created at mount has not fetched secondary assets.

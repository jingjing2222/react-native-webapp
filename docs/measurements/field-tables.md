# Android · Public HTTPS experiment

Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.

There are 12 trials per cell and 1,944 observations in total, excluding warm-up. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores a native file with a warm browser cache. An update downloads the document again with the previous resource cache available.

We found 0 unexpected cache states and 0 differences between Resource Timing byte counts and built asset sizes. The tables use the verified build sizes.

[Raw observations](./field-android.csv) · [Medians, p90 and paired ranges](./field-summary.csv) · [Model estimates](./field-estimates.csv) · [Exact byte counts](./field-sizes.json)

## React runtime, entry and stylesheet · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 64.3 | 65.6 | 286 / 975 · +515 (12) | 167 / 1128 · +992 (12) | 157 / 153 · -2 (4) | 370 / 219 · -159 (1) |

## Required JavaScript table · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.2 | 70.2 | 295 / 1360 · +940 (11) | 159 / 1063 · +907 (12) | 159 / 153 · -2 (5) | 311 / 490 · +42 (7) |
| 16.4 | 82.7 | 373 / 894 · +418 (11) | 155 / 860 · +705 (12) | 164 / 168 · +8 (8) | 303 / 287 · -14 (5) |
| 32.8 | 99.0 | 307 / 755 · +358 (12) | 155 / 401 · +231 (12) | 162 / 169 · +3 (7) | 312 / 294 · -18 (3) |
| 65.8 | 132.6 | 330 / 812 · +334 (11) | 159 / 502 · +328 (12) | 157 / 181 · +10 (9) | 385 / 323 · -51 (3) |
| 131.9 | 198.4 | 397 / 1054 · +523 (10) | 164 / 766 · +606 (12) | 168 / 161 · -1 (5) | 395 / 262 · -117 (0) |
| 264.7 | 331.4 | 430 / 1019 · +611 (10) | 171 / 840 · +668 (12) | 169 / 169 · +1 (8) | 388 / 277 · -127 (2) |
| 532.4 | 585.2 | 465 / 879 · +378 (11) | 172 / 629 · +442 (12) | 168 / 169 · +8 (7) | 538 / 266 · -277 (2) |

## First-screen PNG · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 326 / 391 · 0 (6) | 167 / 163 · -9 (3) | 160 / 152 · -7 (6) | 470 / 328 · -1 (6) |
| 9.2 | 73.8 | 351 / 311 · -6 (6) | 161 / 155 · -3 (4) | 153 / 169 · +15 (7) | 369 / 291 · -16 (4) |
| 17.4 | 82.1 | 369 / 304 · -27 (4) | 153 / 151 · +4 (6) | 169 / 168 · -2 (4) | 344 / 303 · -21 (3) |
| 33.7 | 98.7 | 311 / 276 · -22 (3) | 156 / 170 · +4 (9) | 153 / 168 · +13 (7) | 312 / 282 · -22 (4) |
| 66.5 | 131.9 | 575 / 527 · -88 (4) | 169 / 162 · -2 (6) | 169 / 168 · 0 (5) | 504 / 571 · +16 (7) |
| 131.9 | 197.9 | 347 / 306 · -73 (3) | 165 / 154 · -17 (4) | 153 / 168 · 0 (5) | 343 / 279 · -62 (2) |
| 262.8 | 329.3 | 489 / 317 · -190 (3) | 171 / 156 · -12 (3) | 169 / 152 · -16 (4) | 445 / 320 · -124 (2) |
| 524.5 | 592.6 | 622 / 251 · -378 (0) | 175 / 164 · -21 (3) | 169 / 168 · -2 (4) | 487 / 264 · -177 (3) |

## First-screen PNG · Tap to the first complete screen

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 69.5 | 340 / 2223 · +1498 (12) | 182 / 1582 · +1413 (12) | 178 / 167 · -8 (5) | 483 / 347 · -4 (6) |
| 9.2 | 73.8 | 371 / 1791 · +1498 (12) | 175 / 1551 · +1374 (12) | 170 / 183 · +14 (7) | 382 / 307 · -16 (5) |
| 17.4 | 82.1 | 382 / 1554 · +1132 (11) | 167 / 1395 · +1240 (12) | 187 / 182 · +1 (7) | 362 / 319 · -19 (3) |
| 33.7 | 98.7 | 332 / 1337 · +947 (12) | 176 / 925 · +750 (12) | 168 / 183 · +13 (7) | 330 / 298 · -22 (4) |
| 66.5 | 131.9 | 587 / 1585 · +780 (12) | 188 / 1290 · +1089 (12) | 184 / 183 · 0 (6) | 520 / 583 · +15 (7) |
| 131.9 | 197.9 | 360 / 1255 · +918 (12) | 180 / 1399 · +1222 (12) | 169 / 183 · -1 (5) | 360 / 303 · -69 (2) |
| 262.8 | 329.3 | 502 / 2019 · +1282 (12) | 188 / 1505 · +1293 (12) | 183 / 168 · -14 (4) | 465 / 338 · -122 (2) |
| 524.5 | 592.6 | 640 / 1183 · +452 (10) | 189 / 1426 · +1253 (12) | 184 / 183 · -3 (5) | 501 / 278 · -177 (3) |

## On-demand JSON · Tap to first contentful paint

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 321 / 258 · -26 (3) | 154 / 168 · +11 (8) | 167 / 168 · +1 (7) | 306 / 274 · -3 (6) |
| 65.8 | 132.6 | 377 / 327 · -41 (4) | 168 / 171 · +6 (7) | 153 / 166 · +13 (8) | 405 / 320 · -80 (2) |
| 131.9 | 198.4 | 431 / 262 · -43 (5) | 161 / 158 · +2 (9) | 168 / 167 · -2 (4) | 311 / 261 · -33 (2) |
| 532.4 | 585.4 | 527 / 270 · -117 (4) | 168 / 154 · -12 (5) | 167 / 153 · -16 (2) | 546 / 271 · -240 (1) |

## On-demand JSON · Optional action until the next painted frames

| File KB | Inline HTML KB | First | Preloaded | Return | Update |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16.3 | 82.8 | 10 / 1159 · +1149 (12) | 27 / 1230 · +1203 (12) | 27 / 27 · 0 (5) | 11 / 12 · 0 (7) |
| 65.8 | 132.6 | 10 / 852 · +841 (12) | 27 / 877 · +848 (12) | 27 / 27 · -1 (4) | 12 / 11 · -1 (5) |
| 131.9 | 198.4 | 12 / 895 · +876 (12) | 27 / 954 · +927 (12) | 27 / 27 · 0 (6) | 12 / 11 · -1 (4) |
| 532.4 | 585.4 | 11 / 1054 · +1038 (12) | 27 / 875 · +849 (12) | 27 / 45 · +18 (12) | 11 / 44 · +33 (12) |

## Timing inside the inline React screen

These columns are medians of three intervals measured on the same mounts. A column median need not equal the sum or difference of two other medians. The first interval includes mount, document resolution and any time waiting for the view. It is not an isolated file read.

| Mode | Mount to navigation start | Navigation to FCP | Mount to FCP |
| --- | ---: | ---: | ---: |
| first | 153.3 ms | 140.2 ms | 286.5 ms |
| preload | 13.8 ms | 148.7 ms | 166.7 ms |
| return | 22 ms | 137.4 ms | 157.3 ms |
| update | 228.1 ms | 145.6 ms | 370.1 ms |

## Browser baseline

This control uses the same shell fixture on a regular WebView without the SDK. The HTML bypasses browser caching. The CSS and JS can be reused on the second navigation.

| Resource cache | Tap to FCP median | Tap to FCP p90 |
| --- | ---: | ---: |
| Empty | 1331.3 ms | 1919.3 ms |
| Warm | 861.3 ms | 1157.5 ms |

Preload time is outside the tap measurements. See the `preparation` entries in the summary CSV for the cost paid before the tap. A cold resource cache for preload is intentional. A WebView first created at mount has not fetched secondary assets.

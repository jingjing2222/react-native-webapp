# Mutation tests

Use these checks to see whether the test suite catches a plausible regression. Run them locally after changing the build, response negotiation, adapter or cache. They are optional and excluded from the npm package and the normal push workflow.

```sh
npm ci
npm run test:mutation
```

Use Node 24 and a JDK. With Xcode on macOS the command also compiles and runs the Apple tests. Other platforms report the Apple cases separately as skipped.

## Method

An LLM proposed the [source edits](./cases.mjs) from the library's contract and failure paths. The [runner](./run.mjs) replays the fixed edits offline. It needs no model credentials, network service or device. The model proposes faults. The existing test assertions decide which faults are detected.

1. Copy the library and tests into a fresh temporary directory under `.sandbox`. Run the unmodified JS and native suites first.
2. Apply one edit at a time to a production file in that copy. Require a single matching location. Never edit a test during a run.
3. For JS changes, type-check the library and run the loader, adapter, server and build tests. For Java or Objective-C changes, compile and run the [native tests](../files/run.sh).
4. Report the failing test or native assertion for a detected fault (`KILLED`). Passing tests indicate a missed fault (`SURVIVED`). A stale edit, compiler error or timeout stops the run without credit. Restore the file between cases and remove the temporary directory on exit.

## Results from December 15, 2026

We tested the first 41 edits against the implementation with startup recovery, before and after strengthening the tests. Both runs used the same edits. The initial suite had 47 JS tests including the measurement tests. The mutation command only selects the tests that exercise package code.

| Area                     | Detected before | Detected after | Example of a gap closed                                                                            |
| ------------------------ | --------------: | -------------: | -------------------------------------------------------------------------------------------------- |
| Build plugin             |            6/10 |          10/10 | A production Vite build omits the startup detector or counts UTF-16 units toward the UTF-8 budget. |
| HTTP server              |             2/6 |            6/6 | A browser GET reuses an inline validator or a wrong header value negotiates inline HTML.           |
| WebView adapter          |             3/9 |            9/9 | A retry retains a mixed-case format header or a probe runs before the next frame.                  |
| Loader and cache policy  |            8/11 |          11/11 | A failed old document removes its refreshed replacement.                                           |
| Android and Apple stores |             3/5 |            5/5 | A file with the wrong version and otherwise valid bytes is accepted.                               |
| Total                    |           22/41 |          41/41 | All 19 previously missed faults now fail a test.                                                   |

Five further cases exercise shared request eviction, stale files after redirects and unsupported character sets in the JS, Android and Apple paths. The expanded macOS run detected all **46 of 46** faults with no platform skips. The five additions are excluded from the before/after comparison.

The next 20 cases cover cache races, status handling, metadata-only revalidation, split module delivery, build budgets and performance observations. On macOS that suite detected **66 of 66** faults.

## Native preload

The native preload change adds 15 faults. One exposed a missing assertion. A newer native response could be written to disk while the first mount still received the old document. The regression now inspects the actual handle selected for display. The complete macOS run detected **81 of 81** faults, with zero surviving and zero platform skips. The runner first checked the unmodified sources. A failing compile does not count as detection.

## WebView slots

Nine additional edits cover hidden requests and scripts, early native reservations, host identity, activation, changes to JavaScript permissions, delayed renderer exits and duplicate owners on Android and iOS. The macOS run detected **90 of 90** faults with no skips. The runner requires a named failing test for JS changes. A worker process exiting on its own earns no credit.

A passing run covers the listed edits only. Native tests run on the build host. Use the [device tests](../device/README.md) for WebView events, origin handling, browser recovery and native downloads. The [slot measurements](../../docs/webview-warmup.md#measurements) cover performance.

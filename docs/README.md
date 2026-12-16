# react-native-webapp documentation

[Install the preview](../README.md#install-the-preview) · [API reference](./api.md) · [한국어 가이드](./ko.md)

## Start with one route

1. [Build the first screen](./build.md) and keep the ordinary HTML and hashed assets.
2. [Serve both representations](./build.md#serve-the-two-representations) at one HTTPS URL. Verify the headers before testing on a device.
3. [Connect the app](./loading.md) with `source={{ uri }}`, `nativeConfig` and an optional preload.
4. [Test the failure path](./loading.md#startup-recovery) with a broken inline entry and a working ordinary build.

## Look up a topic

| Task                                                         | Guide                                                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Configure a client or replace a native host                  | [Client options and methods](./api.md#createwebappoptions)                                                                           |
| Start a GET before React Native boots, share it or cancel it | [Native preload](./native-preload.md)                                                                                                |
| Warm one blank WebView from JS, Kotlin or Swift              | [Slots, lifetime and measurements](./webview-warmup.md)                                                                              |
| Compare app startup and cached screens under load            | [Preload measurements](./preload-results.md)                                                                                         |
| Defer a React feature                                        | [Split builds and deployment](./build.md#defer-features)                                                                             |
| Record first paint, file hits and recovery                   | [Performance callback](./api.md#performance)                                                                                         |
| Choose how much to inline                                    | [Byte budget and timing data](./budget.md)                                                                                           |
| Check URL, origin, cookies and CORS                          | [Page requests](./loading.md#page-requests)                                                                                          |
| Set up a custom request or KV store                          | [Transport and storage](./api.md#custom-transport)                                                                                   |
| Sign the response or diagnose a cached file                  | [Architecture](./architecture.md)                                                                                                    |
| Compare document preload with an empty WebView mounted early | [Separate host experiment](./premount.md)                                                                                            |
| Verify the tests against realistic faults                    | [Mutation tests](../test/mutation/README.md)                                                                                         |
| Reproduce the mobile runs                                    | [Device checks](../test/device/README.md) · [Measurement procedure](../test/field/README.md) · [한국어 실측 보고서](./results.ko.md) |

## Examples

- [React Native screen](../example/App.tsx) opens the [deployed demo](https://webapp.jingjing2222.com/).
- [Vite configuration](../demo/vite.config.mjs) emits both HTML files.
- [Release script](../demo/release.mjs) prepares CSP hashes and signed responses. [HTTP server](../demo/server.mjs) serves the prepared files.

Source examples and raw timing data live in the [repository](https://github.com/jingjing2222/react-native-webapp). The npm tarball includes the guides and API reference.

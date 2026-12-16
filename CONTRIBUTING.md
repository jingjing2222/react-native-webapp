# Developing react-native-webapp

Use Node 24, npm and a JDK. Check a normal change with these commands.

```sh
npm ci
npm run check
npm run test:files
npm run build:demo
npm run check:pack
```

The checks cover formatting, TypeScript, package behavior, signing, a Vite production build and tarball contents. The native tests exercise cache files and accepted HTML encodings. With Xcode on macOS they also check compatibility between Android and Apple records.

## Focused checks

- Run `npm run test:mutation` to [replay the LLM-generated faults](./test/mutation/README.md) against the test suite. This runs on demand.
- Use the [device checks](./test/device/README.md) for the compiled modules and WebView callbacks.
- Use the [native launch fixture](./test/device/preload/README.md) to exercise early Kotlin and Swift requests, coalescing, promotion and cancellation. Run `node test/device/preload/analyze.mjs` to verify and summarize the recorded measurements.
- To reproduce the [delivery experiments](./test/field/README.md), run `npm run release:field` after building the demo. Use `npm run check:field` to validate the recorded data and `npm run check:premount` for the separate [WebView mounting experiment](./docs/premount.md).

## Demo deployment

The demo is an interactive first-screen byte budget calculator. Its browser build and inline build share the same page URL. External access needs an HTTPS reverse proxy. The example Compose file expects a pre-existing network and exposes no host ports.

```sh
npm run build:demo
WEBAPP_ORIGIN=https://webapp.example.com SIGNING_KEY_FILE=/absolute/private/signing.pem node demo/release.mjs
docker build --network=none -t webapp-demo:local demo
WEBAPP_IMAGE=webapp-demo:local WEBAPP_NETWORK=my-edge docker compose -f ops/compose.yaml config
```

Supply an EC P-256 signing key from your private deployment environment. For local testing, you can generate a new one outside the checkout with `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out signing.pem` in a private directory with a restrictive umask. The release script prints the public point for the client. Keep the private key out of the image and repository.

The release script emits a public descriptor under the ignored demo build directory. It includes the signed headers and compressed sizes. Build a new immutable image after every update. Deploy the Compose service through your orchestrator and route the selected hostname to `rnwebapp-server:8080` on the edge network. Health is available at `/healthz`. The root HTML responses bypass shared CDN caches. The deployment should preserve Vary, ETag, CSP and the format and signature headers.

After rebuilding the same revision, run `npm run verify:demo` to check the deployed bytes, pinned signature and conditional requests against the public example. To test your deployment, supply `WEBAPP_ORIGIN` and `WEBAPP_PUBLIC_KEY` from a trusted source.

Check the web and inline representations in both orders. Request a compressed body with `Accept-Encoding: br, gzip` and compare its decoded digest to the build. A request with the inline ETag should receive 304. A web ETag must never satisfy a conditional inline request.

## Submitting changes

Keep platform handling in the native code, shared request policy in the loader and build tooling in the server or unplugin subpath. Add a regression test for changes to caching, validation, navigation or persistence. Report the platform and peer versions for any device runs. Keep private keys, device IDs, local paths and user data out of patches.

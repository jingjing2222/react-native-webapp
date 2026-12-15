# Developing react-native-webapp

Use Node 24 and npm. Run `npm ci`, `npm run check`, `npm run build:demo`, `npm run check:pack` and `npm run analyze`. The check command covers formatting, strict TypeScript, JS behavior, the React adapter, signing and a Vite production build. Run `npm run test:files` with JDK 17. On macOS with the Apple toolchain installed the same command also tests the Apple implementation and checks cross-platform file compatibility. See [the comparison procedure](./test/field/README.md) to reproduce the deployed experiment. The [device checks](./test/device/README.md) exercise the compiled iOS and Android modules.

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

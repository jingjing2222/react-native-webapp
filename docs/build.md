# Build one screen and keep the ordinary website

[Docs](./README.md) · [Plugin options](./api.md#inlineoptions) · [Client setup](./loading.md)

Choose a route that renders a useful first screen with public HTML. The web app can fetch personal data after it opens. The same URL must work as a normal web page when a user opens it in a browser or an inline startup fails.

## Vite 8

Build the [preview tarballs](../README.md#install-the-preview). Install the plugin in the web project and the optional route helper in the Node server.

```sh
npm install -D /path/to/rn-webapp-unplugin-0.1.0.tgz
npm install /path/to/rn-webapp-server-0.1.0.tgz
```

```js
// vite.config.mjs
import { defineConfig } from 'vite';
import webApp from '@rn-webapp/unplugin';

export default defineConfig({
  plugins: [
    webApp.vite({
      maxBrotliBytes: 100_000,
      brotliQuality: 6,
      allowRemoteAsset(url, kind) {
        return kind === 'image' && url.startsWith('/media/');
      },
      onSize({ rawBytes, gzipBytes, brotliBytes }) {
        console.log({ rawBytes, gzipBytes, brotliBytes });
      },
    }),
  ],
  build: {
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
```

Run `npx vite build`. The plugin runs after the HTML and chunks have been emitted. It looks up references in the output bundle and adds a second document. It does not fetch remote URLs during the build.

```text
dist/
  index.html          ordinary page with external JS and CSS
  assets/             hashed assets for that page
  index.inline.html   inline entry JS, CSS and startup error detector
```

Publish both HTML files and the ordinary assets together. The plugin leaves the ordinary output intact. Disabling code splitting applies to the entire bundler invocation. If the website needs independent chunks, run the single-entry build separately and pair its inline document with your existing website's HTML for the same route.

## Defer features

When users open a feature after the first screen, keep its `import()` in a separate chunk. Here the default Vite code splitting stays enabled. Remove any `codeSplitting: false` or `inlineDynamicImports: true` setting first.

```js
import webApp from '@rn-webapp/unplugin';

export default {
  base: '/shop/',
  plugins: [
    webApp.vite({
      inline: { entry: true, css: true, dynamicImports: false },
      budget: { brotli: 100_000 },
      report: true,
    }),
  ],
  build: { modulePreload: false },
};
```

The entry and its CSS go in `index.inline.html`. A component loaded with `React.lazy(() => import('./Details'))` and its extracted CSS keep their emitted URLs. Vite can still preload associated assets when the import executes. Calling `import()` on startup starts the download immediately. Delay the call until the feature is needed.

- Use one module entry without external static imports. Keep Vite's content-hashed names. The plugin checks the emitted dependency graph and literal import specifiers. Unresolved JS, computed imports in the entry, an existing import map and relative or cross-origin bases are rejected in this mode.
- A module moved into HTML would normally resolve paths against the page URL. The plugin rewrites its literal dynamic imports, `import.meta.url` and the URL resolution used by Vite's CSS helper against the original entry path. A Vite base of `/shop/` therefore works at `/shop/details/nested`.
- If a lazy module imports the entry back, the plugin gives both references the same module identity with an import map and a data URL. This keeps live exports and prevents duplicate React startup. This case needs WebView import-map support and a CSP compatible with the final import map, module and data URL. A browser that ignores the map can request the ordinary entry. With a restrictive script policy, keep the self-contained build or make the lazy module independent. Test on your oldest supported WebView.
- A document signature covers the HTML. Remote JS and CSS depend on the asset host. Keep a self-contained build when all executed code must be covered by the document signature.
- Upload hashed chunks before serving the matching HTML. Retain each release's assets for the longest document lifetime plus any active sessions. Handle later import failures with an error boundary and a retry or reload. The initial startup check ends after load.

`webapp-report.json` lists the final HTML's UTF-8, gzip and Brotli sizes under `html`. The `files` array identifies inline, deferred and explicitly external entry assets. Each file is compressed independently. Inspect `modules` for large contributors by bundler-reported `renderedLength`. These figures help choose candidates for splitting. Adding compressed file sizes cannot predict the compressed HTML size. Keep the report in build artifacts if module names are private.

The [device fixture](../test/device/split/main.js) uses a shared React entry and a lazy stylesheet. Run `npm run analyze:split` to reproduce the [catalog example](./budget.md#deferred-catalog).

### Choose an entry

Keep the first route's JS, critical CSS and tiny icons in the document. Move large photos and fonts to versioned URLs. Call same-origin APIs for data that changes per person or request. Code needed only on another screen can live in that screen's entry. A single chunk containing every feature can defeat the purpose of a small initial document.

For the sample screen, a 100,000-byte Brotli budget is a useful starting point. The plugin only enforces a compressed budget when `budget.brotli` or `maxBrotliBytes` is set. Match the encoder quality to your server. The decoded size limit and the transfer budget are separate. [Measurements across sizes and cache states](./budget.md)

### Nested paths and external resources

If the build emits `orders/index.html` and the public site is mounted at `/shop/`, set the Vite base and plugin base consistently. The HTML file paths below are output bundle keys.

```js
webApp.vite({
  entry: 'orders/index.html',
  fileName: 'orders/index.inline.html',
  base: '/shop/',
  allowRemoteAsset(url, kind) {
    if (kind === 'image') return url.startsWith('/shop/images/');
    return kind === 'css-url' && url === '/shop/fonts/ui.woff2';
  },
});
```

- Use root-relative or absolute HTTPS URLs for permitted remote assets. CSS relative URLs change meaning when CSS moves into HTML.
- A matching image or font preload can survive inlining. Use the same URL and credentials mode as its consumer.
- Remote scripts, unresolved static or dynamic chunk imports, CSS `@import`, `<base>` and `srcset` require changes to the input. An allowlist never opts external JavaScript into the document.
- Inspect the final page's network requests too. The plugin cannot discover every URL assembled at runtime, including requests from React components.

### Rollup and Rolldown

Use `webApp.rollup(options)` or `webApp.rolldown(options)` in a build that already emits an HTML asset and self-contained entry chunks. Run the HTML producer first. Inspect `imports` and `dynamicImports` if a chunk fails validation. A plain JavaScript bundle without an HTML asset cannot be transformed. The Vite example above is covered by a production build test.

## Serve the two representations

Create the route once at startup. Pass the Web Fetch API `Request` for the configured public URL. The exported function returns a `Response`.

```ts
import { readFileSync } from 'node:fs';
import { createWebAppRoute } from '@rn-webapp/server';

const orders = createWebAppRoute({
  url: 'https://shop.example/orders',
  html: readFileSync('dist/index.html', 'utf8'),
  inlineHtml: readFileSync('dist/index.inline.html', 'utf8'),
  maxAgeSeconds: 3600,
});

export function GET(request: Request) {
  return orders(request);
}
```

A plain GET receives the web page. A GET with `WebApp-Format: inline-v1` receives the inline document and matching response marker. The identity includes the query string. Configure each variant you actually support. A fragment stays on the device.

When using a different server, preserve the same contract.

| Response        | Ordinary GET                     | Inline GET                                 |
| --------------- | -------------------------------- | ------------------------------------------ |
| Body            | Ordinary HTML                    | Inline HTML                                |
| `Content-Type`  | `text/html; charset=utf-8`       | `text/html; charset=utf-8`                 |
| `WebApp-Format` | Omit                             | `inline-v1`                                |
| `Vary`          | `WebApp-Format, Accept-Encoding` | `WebApp-Format, Accept-Encoding`           |
| `ETag`          | Validator for the web variant    | Different validator for the inline variant |

Use an explicit public cache lifetime for reusable screens. Keep `Set-Cookie` and personalized responses away from the inline route. Preserve both variants in the CDN key or bypass shared HTML caching. Check that a plain browser request can still load its JS and CSS after the CDN sees an inline request.

### Check the deployed bytes

```sh
url=https://webapp.jingjing2222.com/
curl --compressed -fsS -D web.headers -o web.html "$url"
curl --compressed -fsS -H 'WebApp-Format: inline-v1' -D inline.headers -o inline.html "$url"
wc -c web.html inline.html
```

`--compressed` decodes the files before saving them. These sizes correspond to decoded bytes. Check the network's encoded byte counts separately. The repository's `npm run verify:demo` compares both public responses against the local demo build, verifies its pinned signature and checks both conditional GETs. Run `npm run build:demo` first.

The [public demo configuration](../demo/vite.config.mjs) sets `detectStartupErrors: false` to reproduce the signed files used in the measurements. New builds enable the detector by default. The [device fixture](../test/device/README.md) exercises it with failing inline entries.

### Signing and CSP

Signing is optional. For a signed deployment, set `privateKey` to the server's P-256 private key and pin its base64 public point as `publicKey` in the app. The [release script](../demo/release.mjs) demonstrates signing at build time so the server can serve immutable files without access to the key. Never put the signing key in the web bundle, React Native app or public directory.

A hash-based CSP must cover each script and style in the **final emitted HTML**, including the startup detector. Recompute hashes after inlining. Keep CDN body rewriting disabled. The [signature format](./architecture.md#signing) covers the decoded document and selected response policy headers.

## Verify recovery

In a test deployment, replace just the inline entry with a script that throws during startup. Rebuild any CSP hashes and signatures. Keep the regular page healthy. The mounted SDK should issue one ordinary navigation to the original URL and keep the query and fragment. The [device fixture](../test/device/server.mjs) demonstrates this with an actual failing module. [Recovery boundaries](./loading.md#startup-recovery)

## Common build errors

| Symptom                                | What to check                                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Missing bundled asset                  | Align `entry` and `base` with emitted paths. Check that the HTML exists before the plugin runs.                      |
| Entry must be self-contained           | Disable chunk splitting for that entry and remove unresolved dynamic imports.                                        |
| Unexpected external asset              | Inline it as data or allowlist its root-relative or HTTPS URL and resource type.                                     |
| Brotli budget exceeded                 | Compare the actual encoder quality, remove optional data, and split screens before raising the budget.               |
| Browser works but inline page is blank | Check CSP hashes, injected analytics scripts and errors in the initial entry. Verify the browser variant separately. |

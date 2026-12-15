import { createHash, createPrivateKey } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'vite';
import { createWebAppRoute } from '../../dist/build/server.js';
import { boot } from './boot.mjs';
import { picture, catalog } from './assets.mjs';

const origin = new URL(process.env.WEBAPP_ORIGIN ?? 'https://localhost:8443').origin;
const privateKey = process.env.SIGNING_KEY_FILE
  ? createPrivateKey(readFileSync(process.env.SIGNING_KEY_FILE))
  : undefined;
const dir = new URL('../../demo/dist/field/', import.meta.url);
mkdirSync(dir, { recursive: true });
const digest = (input, enc = 'hex') => createHash('sha256').update(input).digest(enc);
const brotli = (body) =>
  brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
const routes = {};
const sizes = [];
function save(path, source, headers, compress = true) {
  const body = Buffer.from(source);
  const file = digest(body);
  const br = compress ? brotli(body) : body;
  writeFileSync(new URL(file, dir), body);
  if (compress) {
    writeFileSync(new URL(file + '.br', dir), br);
    writeFileSync(new URL(file + '.gzip', dir), gzipSync(body));
  }
  routes[path] = { file, headers, compress, raw: body.length, bytes: br.length };
  return path;
}
function asset(body, ext, type) {
  const path = '/field/assets/' + digest(body).slice(0, 18) + '.' + ext;
  return save(
    path,
    body,
    {
      'content-type': type,
      'cache-control': 'public, max-age=604800, immutable, no-transform',
      vary: 'Accept-Encoding',
    },
    ext !== 'png',
  );
}

const result = await build({
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    lib: { entry: 'test/field/page.jsx', formats: ['iife'], name: 'FieldPage' },
    write: false,
    minify: true,
    reportCompressedSize: false,
  },
});
const runtime = result[0].output
  .find((f) => f.type === 'chunk')
  .code.replace(/<\/script/gi, '<\\/script');
const style = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
const js = asset(runtime, 'js', 'text/javascript; charset=utf-8');
const css = asset(style, 'css', 'text/css; charset=utf-8');

function pair(kind, size, input) {
  let resource;
  if (kind === 'script') resource = asset(input, 'js', 'text/javascript; charset=utf-8');
  if (kind === 'later') resource = asset(input, 'json', 'application/json');
  if (kind === 'image') resource = asset(input, 'png', 'image/png');
  for (const variant of ['inline', 'split']) {
    const inline = variant === 'inline';
    const loadShell = kind !== 'shell' || inline;
    const init =
      '(' +
      boot.toString() +
      ')(' +
      JSON.stringify({ kind, size, inline, resource, css, js }) +
      ');';
    const embedded =
      inline && kind === 'image'
        ? 'data:image/png;base64,' + input.toString('base64')
        : input;
    const data =
      inline && kind !== 'shell' && kind !== 'script'
        ? '<script id="data" type="application/json">' + embedded + '</script>'
        : '';
    const scripts = [
      ...(kind === 'script' && inline ? [input] : []),
      init,
      ...(loadShell ? [runtime] : []),
    ];
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Field test</title>' +
      (loadShell ? '<style>' + style + '</style>' : '') +
      '</head><body><div id="root"></div>' +
      data +
      scripts.map((source) => '<script>' + source + '</script>').join('') +
      '</body></html>';
    const hashes = scripts
      .map((source) => "'sha256-" + digest(source, 'base64') + "'")
      .join(' ');
    const contentSecurityPolicy =
      "default-src 'none'; script-src 'self' " +
      hashes +
      "; style-src 'self' 'sha256-" +
      digest(style, 'base64') +
      "'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'";
    const path = '/field/v1/' + kind + '/' + size + '/' + variant;
    const url = origin + path;
    const serve = createWebAppRoute({
      url,
      html,
      inlineHtml: html,
      privateKey,
      contentSecurityPolicy,
    });
    const app = serve(new Request(url, { headers: { 'WebApp-Format': 'inline-v1' } }));
    save(path, html, Object.fromEntries(app.headers));
    const web = serve(new Request(url));
    routes[path].web = {
      ...Object.fromEntries(web.headers),
      'cache-control': 'no-store, no-transform',
    };
    const assetBytes = inline
      ? 0
      : kind === 'shell'
        ? routes[js].bytes + routes[css].bytes
        : routes[resource].bytes;
    sizes.push({
      kind,
      size,
      variant,
      raw: routes[path].raw,
      body: routes[path].bytes,
      asset: assetBytes,
    });
  }
}
pair('shell', 0, '');
for (const size of [4, 8, 16, 32, 64, 128, 256, 512]) {
  const json = catalog(size);
  pair('script', size, 'window.inventory=' + json + ';');
  pair('image', size, picture(size));
  pair('later', size, json);
}
save('/field/sizes.json', JSON.stringify(sizes), {
  'content-type': 'application/json',
  'cache-control': 'no-store, no-transform',
  vary: 'Accept-Encoding',
});
writeFileSync(new URL('routes.json', dir), JSON.stringify(routes));
writeFileSync(new URL('sizes.json', dir), JSON.stringify(sizes, null, 2) + '\n');
console.log('Built', sizes.length, 'comparison pages for', origin);
console.table(sizes.filter((r) => [0, 32, 512].includes(r.size)));

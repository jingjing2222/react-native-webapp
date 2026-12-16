import { createServer } from 'node:https';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWebAppRoute } from '../../dist/build/server.js';
import { inlineHTML, webApp } from '../../dist/build/unplugin.mjs';

const [app, tls] = process.argv.slice(2);
const benchmark = process.argv.includes('--benchmark');
const live = process.env.TEST_PUBLIC_ORIGIN
  ? { origin: process.env.TEST_PUBLIC_ORIGIN, publicKey: process.env.TEST_PUBLIC_KEY }
  : undefined;
const origin = 'https://localhost:34687';
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const point = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65);
writeFileSync(
  join(app, 'testConfig.json'),
  JSON.stringify({
    origin,
    live,
    publicKey: point.toString('base64'),
    slots: process.argv.includes('--slots'),
  }),
);
const html = (name) => `<!doctype html><meta charset="UTF-8"><title>${name}</title>
<p>${name} 주문 화면</p><script>
  async function send() {
    if (!window.ReactNativeWebView) return setTimeout(send, 15);
    const report = data => window.ReactNativeWebView.postMessage(JSON.stringify(data));
    try {
      const api = await (await fetch('./api/probe')).json();
      const cross = 'https://localhost:34689/';
      const allowed = await (await fetch(cross + 'allow')).text();
      const blocked = await fetch(cross + 'deny').then(() => false, () => true);
      report({name:document.title, url:location.href, base:document.baseURI,
        origin:location.origin, api, allowed, blocked});
    } catch (error) { report({error:String(error)}) }
  }
  send()
</script>`;
const url = origin + '/orders?item=42';
const route = createWebAppRoute({
  url,
  html: html('unexpected web variant'),
  inlineHtml: inlineHTML({ 'index.html': { type: 'asset', source: html('inline') } }),
  privateKey,
});
function brokenRoute(path, code) {
  return createWebAppRoute({
    url: origin + path,
    html: html('recovered'),
    inlineHtml: inlineHTML({
      'index.html': {
        type: 'asset',
        source: '<!doctype html><script type="module" src="/app.js"></script>',
      },
      'app.js': { type: 'chunk', code, imports: [], dynamicImports: [] },
    }),
    privateKey,
  });
}
const broken = brokenRoute('/broken?item=42', 'throw new Error("Intentional startup error")');
const rejected = brokenRoute(
  '/rejected',
  'Promise.reject(new Error("Intentional rejection"))',
);
const assets = new Map();
let split;
if (!benchmark) {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(new URL('./split/', import.meta.url)),
    base: '/shop/',
    configFile: false,
    logLevel: 'error',
    build: { write: false, modulePreload: false },
    plugins: [
      webApp.vite({ inline: { dynamicImports: false }, budget: { brotli: 100_000 } }),
    ],
  });
  for (const file of result.output) {
    assets.set('/shop/' + file.fileName, file.type === 'chunk' ? file.code : file.source);
  }
  split = createWebAppRoute({
    url: origin + '/shop/details/nested',
    html: assets.get('/shop/index.html'),
    inlineHtml: assets.get('/shop/index.inline.html'),
    privateKey,
  });
}
const payloads = benchmark
  ? (await import('./payloads.mjs')).makePayloads(origin, privateKey)
  : new Map();
const credentials = {
  cert: readFileSync(join(tls, 'server.crt')),
  key: readFileSync(join(tls, 'server.key')),
};
if (!benchmark) {
  // The same host with a different port is a different origin. Only /allow opts in.
  createServer(credentials, (req, res) => {
    if (req.url !== '/allow' && req.url !== '/deny') return res.writeHead(404).end();
    if (req.url === '/allow') res.setHeader('Access-Control-Allow-Origin', origin);
    console.log('cross-origin', req.url, req.headers.origin);
    res.writeHead(200, { 'Cache-Control': 'no-store' }).end('cross');
  }).listen(34689, '127.0.0.1');
}
const server = createServer(credentials, async (req, res) => {
  const marker = req.headers['webapp-format'];
  if (req.url === '/report') {
    let report = '';
    for await (const chunk of req) report += chunk;
    console.log(report);
    res.writeHead(204).end();
    return;
  }
  if (req.url === '/api/metrics') {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    return;
  }
  if (payloads.has(req.url)) {
    const item = payloads.get(req.url);
    const encoding = req.headers['accept-encoding']?.includes('br') ? 'br' : 'gzip';
    if (marker !== 'inline-v1') return res.writeHead(400).end();
    res.writeHead(200, { ...item.headers, 'Content-Encoding': encoding });
    res.end(item[encoding]);
    return;
  }
  if (req.url === '/favicon.ico') return res.writeHead(204).end();
  console.log(req.method, req.url, marker ?? '(ordinary navigation)');
  if (assets.has(req.url)) {
    res.writeHead(200, {
      'Content-Type': req.url.endsWith('.js') ? 'text/javascript' : 'text/css',
      'Cache-Control': 'no-store',
    });
    res.end(assets.get(req.url));
    return;
  }
  if (req.url === '/api/probe') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ path: req.url, marker: marker ?? null }));
    return;
  }
  if (req.url === '/web') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html('web'));
    return;
  }
  if (req.url === '/legacy') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset="iso-8859-1"' });
    res.end(Buffer.from('<p>café</p>', 'latin1'));
    return;
  }
  const serve =
    req.url === '/broken?item=42'
      ? broken
      : req.url === '/rejected'
        ? rejected
        : req.url === '/shop/details/nested'
          ? split
          : route;
  const reply = serve(new Request(origin + req.url, { headers: req.headers }));
  if (reply.status === 304) console.log('revalidated', req.url);
  res.writeHead(reply.status, Object.fromEntries(reply.headers));
  res.end(await reply.text());
});
server.listen(34687, '127.0.0.1', () => console.log('Ready on loopback'));

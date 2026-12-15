import { createServer } from 'node:https';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createWebAppRoute } from '../../dist/build/server.js';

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
  JSON.stringify({ origin, live, publicKey: point.toString('base64') }),
);
const html = (name) => `<!doctype html><meta charset="UTF-8"><title>${name}</title>
<p>${name} 주문 화면</p><script>
  function send() {
    if (!window.ReactNativeWebView) return setTimeout(send, 15);
    window.ReactNativeWebView.postMessage(JSON.stringify({name:document.title, url:location.href, base:document.baseURI}));
  }
  send()
</script>`;
const url = origin + '/orders?item=42';
const route = createWebAppRoute({
  url,
  html: html('unexpected web variant'),
  inlineHtml: html('inline'),
  privateKey,
});
const payloads = benchmark
  ? (await import('./payloads.mjs')).makePayloads(origin, privateKey)
  : new Map();
const server = createServer(
  { cert: readFileSync(join(tls, 'server.crt')), key: readFileSync(join(tls, 'server.key')) },
  async (req, res) => {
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
    if (req.url === '/web') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html('web'));
      return;
    }
    const reply = route(new Request(origin + req.url, { headers: req.headers }));
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(await reply.text());
  },
);
server.listen(34687, '127.0.0.1', () => console.log('Ready on loopback'));

import { createServer } from 'node:https';
import { generateKeyPairSync } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createWebAppRoute } from '../../../dist/build/server.js';

const [app, tls] = process.argv.slice(2);
const origin = 'https://localhost:34696';
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const point = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65);
writeFileSync(
  join(app, 'preloadConfig.json'),
  JSON.stringify({ origin, publicKey: point.toString('base64') }),
);
const html = readFileSync(
  new URL('../../../demo/dist/index.inline.html', import.meta.url),
  'utf8',
);
const body = brotliCompressSync(html);
const requests = new Map();
const server = createServer(
  {
    cert: readFileSync(join(tls, 'server.crt')),
    key: readFileSync(join(tls, 'server.key')),
  },
  async (req, res) => {
    const url = new URL(req.url, origin);
    const { pathname } = url;
    const run = url.searchParams.get('run');
    const json = (value) =>
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(value));
    if (pathname === '/api/metrics') return json({});
    if (!run || !/^[a-z0-9-]+$/.test(run)) return res.writeHead(404).end();
    const log = requests.get(run) ?? [];
    requests.set(run, log);
    if (pathname === '/status') return json(log);
    if (pathname === '/result' && req.method === 'POST') {
      let text = '';
      for await (const part of req) text += part;
      console.log(JSON.stringify({ run, ...JSON.parse(text), requests: log }));
      return json({});
    }
    if (!['/start', '/a', '/b', '/cancelled'].includes(pathname))
      return res.writeHead(404).end();
    const [mode, network] = run.split('-');
    const marked = req.headers['webapp-format'] === 'inline-v1';
    const event = { pathname, marked, start: Date.now(), end: null, aborted: false };
    log.push(event);
    res.on('close', () => {
      if (!res.writableFinished) event.aborted = true;
    });
    if (!marked || !req.headers['accept-encoding']?.includes('br'))
      return res.writeHead(400).end();
    const route = createWebAppRoute({ url: url.href, html, inlineHtml: html, privateKey });
    const { headers } = route(
      new Request(url, { headers: { 'webapp-format': 'inline-v1' } }),
    );
    const delay =
      pathname !== '/start'
        ? 3000
        : mode === 'shared'
          ? 1400
          : mode === 'ready'
            ? 0
            : network === 'slow'
              ? 150
              : 80;
    const bps = network === 'slow' ? 1_600_000 : 10_000_000;
    const duration = mode === 'ready' ? 0 : (body.length * 8000) / bps;
    await wait(delay);
    if (res.destroyed) return;
    res.writeHead(200, {
      ...Object.fromEntries(headers),
      'content-encoding': 'br',
      'content-length': body.length,
    });
    const start = performance.now();
    for (let i = 0; i < body.length; i += 4096) {
      if (res.destroyed) return;
      const end = Math.min(body.length, i + 4096);
      const left = start + (duration * end) / body.length - performance.now();
      if (left > 0) await wait(left);
      res.write(body.subarray(i, end));
    }
    event.end = Date.now();
    res.end();
  },
);
server.listen(34696, '127.0.0.1', () =>
  console.log(
    JSON.stringify({ event: 'ready', bytes: body.length, raw: Buffer.byteLength(html) }),
  ),
);

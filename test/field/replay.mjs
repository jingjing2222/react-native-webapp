// Controlled comparison for the public experiment. Serve the exact same output
// over loopback TLS and schedule bytes at a fixed rate per response.
import { createServer } from 'node:https';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { signaturePayload } from '../../dist/core/protocol.js';

const [tls, app] = process.argv.slice(2);
const latency = 80;
const mbps = 10;
const bytesPerMs = (mbps * 1000) / 8;
const origin = 'https://localhost:34688';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const point = publicKey
  .export({ type: 'spki', format: 'der' })
  .subarray(-65)
  .toString('base64');
const read = (path) =>
  readFileSync(new URL('../../demo/dist/field/' + path, import.meta.url));
const routes = new Map(Object.entries(JSON.parse(read('routes.json'))));
for (const [path, item] of routes) {
  const digest = createHash('sha256').update(read(item.file)).digest('hex');
  if (digest !== item.file) throw Error('Fixture digest mismatch');
  if (!item.web) continue;
  // Change the URL and test signature only. No production key is needed here.
  const payload = signaturePayload(origin + path, digest, item.headers);
  item.headers['webapp-signature'] = sign(
    'sha256',
    Buffer.from(payload),
    privateKey,
  ).toString('base64');
}
const server = createServer(
  {
    cert: readFileSync(join(tls, 'server.crt')),
    key: readFileSync(join(tls, 'server.key')),
  },
  async (req, res) => {
    const start = performance.now();
    const path = req.url.replace(/\?v=[a-z0-9]{1,48}$/, '');
    const item = routes.get(path);
    if (!item || req.method !== 'GET') return res.writeHead(404).end();
    const headers =
      item.web && req.headers['webapp-format'] !== 'inline-v1' ? item.web : item.headers;
    const accept = req.headers['accept-encoding']?.split(',').map((s) => s.trim()) ?? [];
    const coding =
      item.compress && accept.includes('br')
        ? 'br'
        : item.compress && accept.includes('gzip')
          ? 'gzip'
          : '';
    const body = read(item.file + (coding ? '.' + coding : ''));
    const until = async (target) => {
      const ms = start + target - performance.now();
      if (ms > 0) await delay(Math.ceil(ms));
    };
    await until(latency);
    if (res.destroyed) return;
    res.writeHead(200, {
      ...headers,
      'content-length': body.length,
      ...(coding && { 'content-encoding': coding }),
    });
    res.flushHeaders();
    const step = 12500;
    for (let sent = 0; sent < body.length; sent += step) {
      const next = Math.min(sent + step, body.length);
      await until(latency + next / bytesPerMs);
      if (res.destroyed) return;
      res.write(body.subarray(sent, next));
    }
    res.end();
    console.log(
      JSON.stringify({
        path,
        bytes: body.length,
        ms: performance.now() - start,
        scheduled: latency + body.length / bytesPerMs,
      }),
    );
  },
);
server.listen(34688, '127.0.0.1', () => {
  const path = join(app, 'testConfig.json');
  const live = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).live : undefined;
  const replay = { origin, publicKey: point };
  writeFileSync(
    path,
    JSON.stringify({ origin: 'https://localhost:34687', live: live ?? replay, replay }),
  );
  console.log('Ready', latency, 'ms', mbps, 'Mbps per response');
});

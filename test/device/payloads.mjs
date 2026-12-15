import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { createWebAppRoute } from '../../dist/build/server.js';

const original = readFileSync(
  new URL('../../demo/dist/index.inline.html', import.meta.url),
  'utf8',
);
// Deterministic, poorly compressible bytes stand in for already-compressed
// media. No image decoder, font shaping or extra app JavaScript runs.
const bytes = Buffer.concat(
  Array.from({ length: 32768 }, (_, i) => createHash('sha256').update(String(i)).digest()),
);
export function makePayloads(origin, privateKey) {
  const payloads = new Map();
  for (const size of [0, 64, 256, 1024]) {
    const url = origin + '/bench/' + size;
    const data = bytes.subarray(0, size * 1024).toString('base64');
    const html = size
      ? original.replace(
          '</body>',
          `<script type="application/json">"${data}"</script></body>`,
        )
      : original;
    const route = createWebAppRoute({ url, html, inlineHtml: html, privateKey });
    const response = route(new Request(url, { headers: { 'WebApp-Format': 'inline-v1' } }));
    const headers = Object.fromEntries(response.headers);
    const br = brotliCompressSync(html);
    const gzip = gzipSync(html);
    console.log(
      JSON.stringify({
        event: 'payload',
        data: { size, raw: Buffer.byteLength(html), br: br.length, gzip: gzip.length },
      }),
    );
    payloads.set('/bench/' + size, { headers, br, gzip });
  }
  return payloads;
}

// Run after the Vite build. The signing key never enters the web root or image.
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { createWebAppRoute } from '../dist/build/server.js';

const url = new URL(process.env.WEBAPP_ORIGIN ?? 'https://localhost:8443').origin + '/';
const dir = new URL('./dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dir), 'utf8');
const inlineHtml = readFileSync(new URL('index.inline.html', dir), 'utf8');
const privateKey = process.env.SIGNING_KEY_FILE
  ? createPrivateKey(readFileSync(process.env.SIGNING_KEY_FILE))
  : undefined;
const cspHashes = (element) => {
  const values = [
    ...inlineHtml.matchAll(new RegExp(`<${element}\\b[^>]*>([\\s\\S]*?)</${element}>`, 'gi')),
  ];
  return values
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
    .join(' ');
};
const contentSecurityPolicy = [
  "default-src 'none'",
  `script-src 'self' ${cspHashes('script')}`,
  `style-src 'self' ${cspHashes('style')}`,
  "connect-src 'self'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');
const route = createWebAppRoute({ url, html, inlineHtml, privateKey, contentSecurityPolicy });
const inline = route(new Request(url, { headers: { 'WebApp-Format': 'inline-v1' } }));
const web = route(new Request(url));
const metrics = {
  rawBytes: Buffer.byteLength(inlineHtml),
  gzipBytes: gzipSync(inlineHtml).length,
  brotliBytes: brotliCompressSync(inlineHtml).length,
};
const publicKey = privateKey
  ? createPublicKey(privateKey)
      .export({ type: 'spki', format: 'der' })
      .subarray(-65)
      .toString('base64')
  : null;
writeFileSync(
  new URL('release.json', dir),
  JSON.stringify({
    url,
    publicKey,
    metrics,
    inline: Object.fromEntries(inline.headers),
    web: Object.fromEntries(web.headers),
  }),
);
console.log({ url, publicKey, metrics });

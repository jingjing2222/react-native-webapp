import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { get } from 'node:https';
import { brotliDecompressSync } from 'node:zlib';
import { origin, publicKey } from '../../example/deployment';
import { normalize, signaturePayload } from '../../src/core/protocol';

const base = new URL(process.env.WEBAPP_ORIGIN ?? origin);
assert.equal(base.protocol, 'https:');
assert.equal(base.href, base.origin + '/');
const pub = Buffer.from(process.env.WEBAPP_PUBLIC_KEY ?? publicKey, 'base64');
assert.equal(pub.length, 65);
assert.equal(pub[0], 4);
const key = createPublicKey({
  format: 'jwk',
  key: {
    kty: 'EC',
    crv: 'P-256',
    x: pub.subarray(1, 33).toString('base64url'),
    y: pub.subarray(33).toString('base64url'),
  },
});
interface FileInfo {
  file: string;
  compress: boolean;
  bytes: number;
  web?: object;
}
const routes: Record<string, FileInfo> = JSON.parse(
  readFileSync('demo/dist/field/routes.json', 'utf8'),
);

async function check(path: string, item: FileInfo) {
  const url = new URL(path, base);
  if (path.startsWith('/field/assets/')) url.searchParams.set('v', 'check');
  const response = await new Promise<import('node:http').IncomingMessage>(
    (resolve, reject) => {
      get(
        url.href,
        {
          headers: {
            'Accept-Encoding': 'br, gzip',
            ...(item.web && { 'WebApp-Format': 'inline-v1' }),
          },
          signal: AbortSignal.timeout(20000),
        },
        resolve,
      ).on('error', reject);
    },
  );
  assert.equal(response.statusCode, 200, path);
  const headers = normalize(response.headers);
  assert.equal(headers['content-encoding'], item.compress ? 'br' : undefined, path);
  const parts: Buffer[] = [];
  let n = 0;
  for await (const chunk of response) {
    parts.push(chunk);
    n += chunk.length;
    assert(n <= item.bytes, path + ' exceeded budget');
  }
  const raw = Buffer.concat(parts);
  assert.equal(raw.length, item.bytes, path);
  const bytes = item.compress ? brotliDecompressSync(raw) : raw;
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest, item.file, path);
  if (item.web) {
    assert.equal(headers['webapp-format'], 'inline-v1');
    const signature = headers['webapp-signature'];
    assert(signature, path);
    const payload = signaturePayload(url.href, digest, headers);
    assert(
      verify('sha256', Buffer.from(payload), key, Buffer.from(signature, 'base64')),
      path,
    );
  }
}

async function main() {
  let signed = 0;
  for (const [path, item] of Object.entries(routes)) {
    await check(path, item);
    if (item.web) signed++;
  }
  console.log(
    'Verified',
    signed,
    'signed pages and',
    Object.keys(routes).length - signed,
    'additional files on',
    base.origin,
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

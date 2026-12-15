import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { signaturePayload } from '../../dist/core/protocol.js';

const read = (path) => readFileSync(new URL('../../demo/dist/' + path, import.meta.url));
const { url, publicKey } = JSON.parse(read('release.json'));
const routes = JSON.parse(read('field/routes.json'));
const sizes = JSON.parse(read('field/sizes.json'));
const point = publicKey ? Buffer.from(publicKey, 'base64') : null;
const key = point
  ? createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    })
  : null;
assert.equal(sizes.length, 50);
for (const [path, item] of Object.entries(routes)) {
  const file = 'field/' + item.file;
  const body = read(file);
  assert.equal(body.length, item.raw);
  assert.equal(createHash('sha256').update(body).digest('hex'), item.file);
  if (item.compress) {
    assert.equal(read(file + '.br').length, item.bytes);
    assert(body.equals(brotliDecompressSync(read(file + '.br'))));
    assert(body.equals(gunzipSync(read(file + '.gzip'))));
  }
  if (!item.web) continue;
  assert.equal(item.web['webapp-format'], undefined);
  assert.equal(item.headers['webapp-format'], 'inline-v1');
  if (key) {
    const payload = signaturePayload(new URL(path, url).href, item.file, item.headers);
    assert(
      verify(
        'sha256',
        Buffer.from(payload),
        key,
        Buffer.from(item.headers['webapp-signature'], 'base64'),
      ),
      path,
    );
  }
  const csp = item.headers['content-security-policy'];
  for (const [, source] of body.toString().matchAll(/<script>([\s\S]+?)<\/script>/g)) {
    assert(csp.includes(createHash('sha256').update(source).digest('base64')), path);
  }
}
console.log(
  'Checked',
  Object.keys(routes).length,
  'field files and headers. Signed:',
  !!point,
);

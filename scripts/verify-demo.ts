import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { origin, publicKey } from '../example/deployment';
import { FORMAT, normalize, signaturePayload } from '../src/core/protocol';

const url = new URL(process.env.WEBAPP_ORIGIN ?? origin);
assert.equal(url.protocol, 'https:');
assert.equal(url.href, url.origin + '/');
const bytes = Buffer.from(process.env.WEBAPP_PUBLIC_KEY ?? publicKey, 'base64');
assert.equal(bytes.length, 65);
assert.equal(bytes[0], 4);
const key = createPublicKey({
  format: 'jwk',
  key: {
    kty: 'EC',
    crv: 'P-256',
    x: bytes.subarray(1, 33).toString('base64url'),
    y: bytes.subarray(33).toString('base64url'),
  },
});

async function check(inline: boolean, status: 200 | 304, etag?: string) {
  const response = await fetch(url, {
    headers: {
      'Accept-Encoding': 'br, gzip',
      ...(inline && { [FORMAT.name]: FORMAT.value }),
      ...(etag && { 'If-None-Match': etag }),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, status);
  const headers = normalize(Object.fromEntries(response.headers));
  assert.equal(headers[FORMAT.name.toLowerCase()], inline ? FORMAT.value : undefined);
  assert.match(headers.vary ?? '', /\bWebApp-Format\b/i);
  assert(headers.etag);
  if (status === 304) {
    assert.equal(headers.etag, etag);
    assert.equal(response.body, null);
    return headers.etag;
  }
  const body = Buffer.from(await response.arrayBuffer());
  const built = readFileSync(inline ? 'demo/dist/index.inline.html' : 'demo/dist/index.html');
  assert(body.equals(built), 'Deployed bytes differ from the local build');
  if (inline) {
    const digest = createHash('sha256').update(body).digest('hex');
    const payload = signaturePayload(url.href, digest, headers);
    const signature = headers['webapp-signature'];
    assert(signature);
    assert(
      verify('sha256', Buffer.from(payload), key, Buffer.from(signature, 'base64')),
      'Invalid signature',
    );
  } else {
    assert.equal(headers['webapp-signature'], undefined);
  }
  console.log(
    inline ? 'inline' : 'web',
    body.length,
    'decoded bytes',
    headers['content-encoding'] ?? 'identity',
  );
  return headers.etag;
}

async function main() {
  const web = await check(false, 200);
  const inline = await check(true, 200, web);
  assert.notEqual(web, inline);
  await check(true, 304, inline);
  await check(false, 200, inline);
  await check(false, 304, web);
  console.log(
    'Verified both representations, pinned signature and conditional GETs for',
    url.origin,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

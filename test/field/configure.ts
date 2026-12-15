import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { origin, publicKey } from '../../example/deployment';

const directory = process.argv[2];
assert(directory, 'Pass the root of a disposable test app');
const remote = new URL(process.env.WEBAPP_ORIGIN ?? origin);
assert.equal(remote.protocol, 'https:');
assert.equal(remote.href, remote.origin + '/');
const live = {
  origin: remote.origin,
  publicKey: process.env.WEBAPP_PUBLIC_KEY ?? publicKey,
};
assert.equal(Buffer.from(live.publicKey, 'base64').length, 65);
writeFileSync(
  resolve(directory, 'testConfig.json'),
  JSON.stringify({ origin: 'https://localhost:34687', live }),
);

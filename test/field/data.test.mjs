import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateSync } from 'node:zlib';
import { catalog, picture } from './assets.mjs';
import { check, fromCSV, pairs, quantile, toCSV } from './data.mjs';

test('image fixtures use valid checksums and hold decoded dimensions constant', () => {
  let last = 0;
  for (const size of [4, 16, 64, 512]) {
    const png = picture(size);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert(png.length > last);
    last = png.length;
    assert.equal(png.readUInt32BE(16), 768);
    assert.equal(png.readUInt32BE(20), 384);
    for (let pos = 8; pos < png.length;) {
      const length = png.readUInt32BE(pos);
      const dataEnd = pos + 8 + length;
      assert.equal(crc32(png.subarray(pos + 4, dataEnd)), png.readUInt32BE(dataEnd));
      if (png.toString('ascii', pos + 4, pos + 8) === 'IDAT') {
        assert.equal(inflateSync(png.subarray(pos + 8, dataEnd)).length, 384 * (1 + 768 * 3));
      }
      pos = dataEnd + 4;
    }
  }
  assert.deepEqual(JSON.parse(catalog(4)).slice(0, 5), JSON.parse(catalog(64)).slice(0, 5));
});

test('paired analysis handles reordered trials and takes the median after pairing', () => {
  const sample = (variant, round, value) => ({
    kind: 'script',
    size: 16,
    mode: 'first',
    variant,
    round,
    tapFcp: value,
  });
  const rows = [
    sample('inline', 0, 10),
    sample('inline', 1, 60),
    sample('inline', 2, 90),
    sample('split', 2, 91),
    sample('split', 0, 110),
    sample('split', 1, 70),
  ];
  const result = pairs(rows, 'script', 16, 'first', 'tapFcp');
  assert.equal(result.delta.median, 10);
  assert.equal(result.split.median - result.inline.median, 31);
  assert.equal(result.wins, 3);
  assert.equal(quantile([9, 5, 1, 3]), 4);
});

test('trial checks retain cache misses, reject duplicates and detect incorrect timing', () => {
  const row = {
    round: 0,
    kind: 'script',
    size: 16,
    variant: 'split',
    mode: 'return',
    source: 'storage',
    tapFcp: 150,
    tapReady: 160,
    offset: 20,
    fcp: 130,
    ready: 140,
    lcp: 145,
    action: 0,
    elapsed: 200,
    preparation: 0,
    storageMs: 2,
    recordChars: 212000,
    requests: 1,
    cached: 1,
    wire: 16000,
    transfer: 0,
    assetMs: 2,
    lastByte: 103,
  };
  const sizes = [{ kind: 'script', size: 16, variant: 'split', asset: 16000 }];
  const checkRows = (rows) => check(rows, sizes, { complete: false });
  assert.deepEqual(fromCSV(toCSV([row])), [row]);
  assert.deepEqual(checkRows([row]).warnings, []);
  assert.equal(checkRows([{ ...row, cached: 0, transfer: 16300 }]).warnings.length, 1);
  assert.throws(() => checkRows([row, row]), /duplicate/);
  assert.throws(() => checkRows([{ ...row, tapFcp: 98 }]));
  assert.throws(() => check([row], sizes), /Missing/);
});

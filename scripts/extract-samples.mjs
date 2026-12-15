import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const lines = readFileSync(process.argv[2], 'utf8').split('\n');
const events = lines
  .filter((line) => line.startsWith('{"event":'))
  .map((line) => JSON.parse(line));
const sizes = events.filter((e) => e.event === 'payload').map((e) => e.data);
const samples = events.filter((e) => e.event === 'sample').map((e) => e.data);
assert.equal(sizes.length, 4, 'Run one test server for both launches');
assert.equal(samples.length, 216, 'Expected two launches with 108 samples each');
assert.equal(events.filter((e) => e.event === 'passed').length, 2);
const rows = ['run,round,extraKiB,mode,mountToMessageMs,webFcpMs'];
for (const [i, s] of samples.entries()) {
  assert(
    ['memory', 'storage', 'network'].includes(s.mode) && [0, 64, 256, 1024].includes(s.size),
  );
  assert([s.round, s.elapsed, s.fcp].every(Number.isFinite));
  rows.push(
    [
      1 + Math.floor(i / 108),
      s.round,
      s.size,
      s.mode,
      +s.elapsed.toFixed(3),
      +s.fcp.toFixed(3),
    ].join(','),
  );
}
const folder = new URL('../docs/measurements/', import.meta.url);
writeFileSync(new URL('android-api34.csv', folder), rows.join('\n') + '\n');
writeFileSync(new URL('payloads.json', folder), JSON.stringify(sizes, null, 2) + '\n');

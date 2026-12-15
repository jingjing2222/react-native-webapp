import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const folder = new URL('../docs/measurements/', import.meta.url);
const payloads = JSON.parse(readFileSync(new URL('payloads.json', folder)));
const rows = readFileSync(new URL('android-api34.csv', folder), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => {
    const [run, round, size, mode, elapsed, fcp] = line.split(',');
    return { run: +run, round: +round, size: +size, mode, elapsed: +elapsed, fcp: +fcp };
  });
assert.equal(rows.length, 216);
assert.equal(
  new Set(rows.map((r) => [r.run, r.round, r.size, r.mode].join(':'))).size,
  rows.length,
);
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length / 2;
  return +((sorted[Math.floor(mid)] + sorted[Math.ceil(mid) - 1]) / 2).toFixed(1);
};
const modes = ['network', 'memory', 'storage'];
const result = payloads.map(({ size, raw, br }) => {
  const row = { extraKiB: size, raw, br };
  for (const mode of modes) {
    const samples = rows.filter((s) => s.round > 0 && s.size === size && s.mode === mode);
    assert.equal(samples.length, 16);
    row[mode + 'Ms'] = median(samples.map((s) => s.elapsed));
    row[mode + 'FcpMs'] = median(samples.map((s) => s.fcp));
  }
  for (const mbps of [1.6, 10, 50]) {
    row[mbps + 'MbpsExtraMs'] = Math.round(((br - payloads[0].br) * 8) / (mbps * 1000));
  }
  return row;
});
console.table(result);

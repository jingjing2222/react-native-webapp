// Check one complete loopback profile, including the two untimed warm-up mounts.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, load, quantile, cachedResources } from './data.mjs';

const ios = process.argv.includes('--ios');
const platform = ios ? 'ios' : 'android';
const file = new URL(ios ? 'ios-paced-responses.csv' : 'paced-responses.csv', docs);
const output = process.argv.includes('--write');
const header = 'path,bytes,elapsedMs';
let csv;
if (output) {
  const routes = JSON.parse(
    readFileSync(new URL('../../demo/dist/field/routes.json', import.meta.url)),
  );
  // A dedicated replay log should contain just this run. Strip any setup probes first.
  const log = readFileSync(process.argv[2], 'utf8')
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  csv =
    [
      header,
      ...log.map(({ path, bytes, ms, scheduled }) => {
        assert.equal(bytes, routes[path].bytes, path);
        assert.equal(scheduled, 80 + bytes / 1250);
        return [path, bytes, ms.toFixed(3)].join(',');
      }),
    ].join('\n') + '\n';
} else {
  csv = readFileSync(file, 'utf8');
}
const [columns, ...lines] = csv.trim().split('\n');
assert.equal(columns, header);
const { rows, sizes } = load('paced', platform);
const expected = new Map();
function add(kind, size, variant) {
  const path = '/field/v1/' + kind + '/' + size + '/' + variant;
  expected.set(path, (expected.get(path) ?? 0) + 1);
}
add('shell', 0, 'split');
let assetCount = 2;
for (const row of rows) {
  if (row.mode !== 'return')
    add(row.kind, row.size, row.variant === 'browser' ? 'split' : row.variant);
  assetCount += row.requests - cachedResources(row, platform);
}
const lag = lines.map((line) => {
  const [path, bytes, ms] = line.split(',');
  assert(Number.isFinite(+ms) && +ms > 0 && Number.isInteger(+bytes) && +bytes > 0);
  if (path.startsWith('/field/assets/')) {
    assetCount--;
  } else {
    assert(expected.get(path) > 0, path);
    expected.set(path, expected.get(path) - 1);
    const [, , , kind, size, variant] = path.split('/');
    const item = sizes.find(
      (s) => s.kind === kind && s.size === +size && s.variant === variant,
    );
    assert.equal(+bytes, item.body);
  }
  return +ms - (80 + +bytes / 1250);
});
assert.equal(assetCount, 0);
assert([...expected.values()].every((n) => n === 0));
if (output) writeFileSync(file, csv);
console.log(lines.length, 'responses, server finish minus planned ms', {
  p50: quantile(lag).toFixed(2),
  p95: quantile(lag, 0.95).toFixed(2),
  max: Math.max(...lag).toFixed(2),
});

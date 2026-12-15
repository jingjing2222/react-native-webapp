import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, quantile, readLog } from './data.mjs';

const columns = [
  'round',
  'path',
  'mode',
  'lead',
  'wait',
  'dispatch',
  'offset',
  'fcp',
  'tapFcp',
  'elapsed',
];
const paths = ['/field/v1/shell/0/inline', '/field/v1/script/512/inline'];
const modes = ['fresh', 'premounted'];
const [platform, log] = process.argv.slice(2);
assert(
  ['ios', 'android'].includes(platform),
  'Specify ios or android, then an optional controller log to import',
);
const location = new URL('premount-' + platform + '.csv', docs);

function readCSV() {
  const [header, ...lines] = readFileSync(location, 'utf8').trim().split('\n');
  assert.equal(header, columns.join(','));
  return lines.map((line) =>
    Object.fromEntries(
      line.split(',').map((v, i) => [columns[i], i === 1 || i === 2 ? v : Number(v)]),
    ),
  );
}

function importLog() {
  const { rows, events } = readLog(log);
  assert.deepEqual(events.at(-1), { event: 'passed', data: 'premount' });
  assert.equal(events.filter((e) => e.event === 'start').length, 1);
  assert.equal(events.filter((e) => e.event === 'failure').length, 0);
  assert.equal(rows.filter((r) => r.round === -1).length, 4);
  // Keep the analysis identical when recomputing it from the saved CSV.
  return rows
    .filter((r) => r.round >= 0)
    .map((row) =>
      Object.fromEntries(
        columns.map((name) => [
          name,
          typeof row[name] === 'number' ? +row[name].toFixed(3) : row[name],
        ]),
      ),
    );
}

const rows = log ? importLog() : readCSV();
assert.equal(rows.length, 80);
for (const row of rows) {
  assert(columns.slice(3).every((k) => Number.isFinite(row[k])));
  assert(
    row.tapFcp > 0 && row.fcp > 0 && row.dispatch >= 0 && row.tapFcp <= row.elapsed + 35,
  );
  assert(Math.abs(row.tapFcp - row.offset - row.fcp) < 0.003);
  assert(
    row.mode === 'premounted'
      ? row.lead > 0 && row.wait > 0
      : row.lead === 0 && row.wait <= 0,
  );
}
for (const path of paths) {
  const values = modes.map((mode) => {
    const selected = rows
      .filter((row) => row.mode === mode && row.path === path)
      .sort((a, b) => a.round - b.round);
    assert.deepEqual(
      selected.map((r) => r.round),
      Array.from({ length: 20 }, (_, i) => i),
    );
    const stats = Object.fromEntries(
      columns.slice(3).map((k) => [k, +quantile(selected.map((r) => r[k])).toFixed(1)]),
    );
    const times = selected.map((r) => r.tapFcp);
    console.log(platform, path, mode, stats, 'p90', quantile(times, 0.9).toFixed(1));
    return times;
  });
  const differences = values[0].map((value, i) => value - values[1][i]);
  console.log(
    'Paired ms saved [p25, median, p75]',
    [0.25, 0.5, 0.75].map((q) => +quantile(differences, q).toFixed(1)),
    'wins',
    differences.filter((t) => t > 0).length,
  );
}
if (log) {
  const csv = rows.map((row) => columns.map((name) => row[name]).join(','));
  writeFileSync(location, [columns.join(','), ...csv, ''].join('\n'));
}

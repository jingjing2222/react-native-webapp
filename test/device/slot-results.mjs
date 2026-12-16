import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, quantile, readLog } from '../field/data.mjs';

const [platform, log] = process.argv.slice(2);
assert(['android', 'ios'].includes(platform), 'Specify android or ios and an optional log');
const path = new URL('slots-' + platform + '.csv', docs);
const columns = ['round', 'mode', 'lead', 'original', 'actual', 'tapFcp', 'paint'];
const header = columns.join(',');
const rounds = 20;

function importLog() {
  const { events } = readLog(log);
  assert(events.every((e) => e.platform === platform));
  assert.deepEqual(events.at(-1), {
    event: 'slot-passed',
    platform,
    screens: 2 * rounds + 3,
  });
  assert.equal(events.at(-2)?.event, 'slot-idle');
  const samples = events.slice(0, -2);
  assert(samples.every((e) => e.event === 'slot-paint'));
  const warmups = samples.splice(0, 3);
  assert.deepEqual(
    warmups.map((r) => r.mode),
    ['native', 'js', 'fresh'],
  );
  assert(warmups.every((r) => r.round === -1));
  assert(warmups[0].original > 0 && warmups[0].original === warmups[0].actual);
  return (
    [
      header,
      ...samples.map((row) =>
        columns
          .map((k) => {
            const value = k === 'original' && row[k] === null ? 0 : row[k];
            return k === 'mode' ? value : +value.toFixed(3);
          })
          .join(','),
      ),
    ].join('\n') + '\n'
  );
}

const csv = log ? importLog() : readFileSync(path, 'utf8');
const [first, ...lines] = csv.trim().split('\n');
assert.equal(first, header);
assert.equal(lines.length, 2 * rounds);
const rows = lines.map((line, i) => {
  const fields = line.split(',');
  assert.equal(fields.length, columns.length);
  const row = Object.fromEntries(
    columns.map((key, j) => [key, key === 'mode' ? fields[j] : Number(fields[j])]),
  );
  assert.equal(row.round, Math.floor(i / 2));
  assert.equal(row.mode, i % 2 === row.round % 2 ? 'fresh' : 'js');
  assert(Number.isInteger(row.actual) && row.actual > 0);
  assert.equal(row.original, row.mode === 'fresh' ? 0 : row.actual);
  for (const value of [row.lead, row.tapFcp, row.paint])
    assert(Number.isFinite(value) && value > 0);
  return row;
});
assert.equal(new Set(rows.map((r) => r.actual)).size, rows.length);
const fresh = rows.filter((r) => r.mode === 'fresh').map((r) => r.tapFcp);
const warm = rows.filter((r) => r.mode === 'js').map((r) => r.tapFcp);
const saved = fresh.map((time, i) => time - warm[i]);
const stat = (values, q) => quantile(values, q).toFixed(1);
console.table({
  platform,
  medianLead: stat(rows.map((r) => r.lead)),
  medianFresh: stat(fresh),
  medianWarm: stat(warm),
  p90Fresh: stat(fresh, 0.9),
  p90Warm: stat(warm, 0.9),
  medianSavedPerPair: stat(saved),
  faster: saved.filter((value) => value > 0).length,
});
if (log) writeFileSync(path, csv);

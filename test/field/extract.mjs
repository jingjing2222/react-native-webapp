import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { check, docs, fromCSV, plan, readLog, toCSV } from './data.mjs';

const paced = process.argv.includes('--paced');
const prefix = paced ? 'paced' : 'field';
const raw = readLog(process.argv[2]);
const sizes = JSON.parse(
  readFileSync(new URL('../../demo/dist/field/sizes.json', import.meta.url)),
);
const rows = raw.rows.filter((r) => r.round >= 0);
const csv = toCSV(rows);
const verify = check(fromCSV(csv), sizes, { complete: !process.argv.includes('--progress') });
const progress = raw.events.filter((e) => e.event !== 'sample');
console.log({
  count: rows.length,
  warmup: raw.rows.length - rows.length,
  missing: verify.missing,
  cacheExceptions: verify.warnings.length,
  runs: progress.slice(-4),
});
if (verify.warnings.length) console.log(verify.warnings.slice(0, 4));
if (!process.argv.includes('--progress')) {
  assert.equal(progress.at(-1).event, 'passed');
  assert.equal(progress.at(-1).data, paced ? 'paced' : plan.name);
  if (paced)
    assert.deepEqual(sizes, JSON.parse(readFileSync(new URL('field-sizes.json', docs))));
  writeFileSync(new URL(prefix + '-android.csv', docs), csv);
  if (!paced)
    writeFileSync(new URL('field-sizes.json', docs), JSON.stringify(sizes, null, 2) + '\n');
}

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { check, docs, fromCSV, plan, readLog, toCSV } from './data.mjs';

const paced = process.argv.includes('--paced');
const platform = process.argv.includes('--ios') ? 'ios' : 'android';
const legacy = process.argv.includes('--legacy');
assert(!legacy || platform === 'android');
const prefix = legacy ? 'legacy' : paced ? 'paced' : 'field';
const raw = readLog(process.argv[2]);
const sizes = JSON.parse(
  readFileSync(new URL('../../demo/dist/field/sizes.json', import.meta.url)),
);
const rows = raw.rows.filter((r) => r.round >= 0);
const csv = toCSV(rows);
const verify = check(fromCSV(csv), sizes, {
  platform,
  complete: !process.argv.includes('--progress'),
});
const progress = raw.events.filter((e) => e.event !== 'sample');
console.log({
  count: rows.length,
  warmup: raw.rows.length - rows.length,
  missing: verify.missing,
  cacheExceptions: verify.cacheExceptions,
  byteDifferences: verify.byteDifferences,
  runs: progress.slice(-4),
});
if (verify.warnings.length) console.log(verify.warnings.slice(0, 4));
if (!process.argv.includes('--progress')) {
  assert.equal(
    rows[0].recordChars != null,
    legacy,
    'Use --legacy only for the JS storage baseline',
  );
  assert.equal(progress.at(-1).event, 'passed');
  assert.equal(progress.at(-1).data, paced ? 'paced' : plan.name);
  if (paced || platform === 'ios')
    assert.deepEqual(sizes, JSON.parse(readFileSync(new URL('field-sizes.json', docs))));
  writeFileSync(new URL(prefix + '-' + platform + '.csv', docs), csv);
  if (!paced && platform === 'android')
    writeFileSync(new URL('field-sizes.json', docs), JSON.stringify(sizes, null, 2) + '\n');
}

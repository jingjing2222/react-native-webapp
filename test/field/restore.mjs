import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, load, plan, quantile } from './data.mjs';

const native = load();
const legacy = load('legacy');
assert.equal(native.rows.length, legacy.rows.length);
const lines = [
  'kind,targetKiB,htmlBytes,brotliBytes,legacyStoredChars,legacyKVReadMs,legacyOffsetMs,fileOffsetMs,memoryOffsetMs,legacyTapFcpMs,fileTapFcpMs,memoryTapFcpMs',
];
const median = (rows, metric) => +quantile(rows.map((row) => row[metric])).toFixed(1);

for (const [kind, targets] of Object.entries(plan.layout)) {
  for (const size of targets) {
    const sample = (input, mode = 'return') => {
      const rows = input.filter(
        (r) =>
          r.variant === 'inline' && r.mode === mode && r.kind === kind && r.size === size,
      );
      assert.equal(rows.length, plan.rounds);
      // Include only self-contained documents in the restore comparison.
      assert(rows.every((r) => r.transfer === 0 && r.requests === 0));
      return rows;
    };
    const old = sample(legacy.rows),
      file = sample(native.rows),
      memory = sample(native.rows, 'preload');
    const info = native.sizes.find(
      (s) => s.kind === kind && s.size === size && s.variant === 'inline',
    );
    lines.push(
      [
        kind,
        size,
        info.raw,
        info.body,
        median(old, 'recordChars'),
        median(old, 'storageMs'),
        ...[old, file, memory].map((s) => median(s, 'offset')),
        ...[old, file, memory].map((s) => median(s, 'tapFcp')),
      ].join(','),
    );
  }
}
const csv = lines.join('\n') + '\n';
const output = new URL('restore.csv', docs);
if (process.argv.includes('--write')) writeFileSync(output, csv);
if (process.argv.includes('--check')) assert.equal(csv, readFileSync(output, 'utf8'));
else console.log(csv);

// Each case and payload size contributes the same number of mounts in both builds.
// Group by actual transfer size, regardless of the calibrator's nominal target.
const tables = [
  '# Loading self-contained HTML after a prior save',
  '',
  'These are separate runs on the same Android emulator. Each cell reports **mount to navigation start / mount to FCP** in milliseconds, both medians. The two intervals start together. Do not add them. The first includes the cost of creating a view, retrieving and checking the document, and starting navigation. The WebView can continue working in parallel with retrieval.',
  '',
  'The two restore cases create a new client in a running app. The memory case uses a completed preload. All pages are self-contained and make no secondary requests. The 240 mounts per method cover 20 workload and size combinations, each repeated 12 times. Click actions occur after FCP. The process restart test checks functionality separately.',
  '',
  '| Inline transfer size | Mounts per method | Prior JS body store | Native file | Native memory |',
  '| --- | ---: | ---: | ---: | ---: |',
];
const bySize = new Map(
  native.sizes.filter((s) => s.variant === 'inline').map((s) => [s.kind + s.size, s.body]),
);
for (const [label, low, high] of [
  ['All sizes', 0, Infinity],
  ['Below 100 KB', 0, 100000],
  ['100 to under 200 KB', 100000, 200000],
  ['200 to under 500 KB', 200000, 500000],
  ['500 KB and above', 500000, Infinity],
]) {
  const select = (run, mode) =>
    run.rows.filter((r) => {
      const size = bySize.get(r.kind + r.size);
      return r.mode === mode && r.variant === 'inline' && size >= low && size < high;
    });
  const samples = [
    select(legacy, 'return'),
    select(native, 'return'),
    select(native, 'preload'),
  ];
  assert(samples.every((s) => s.length === samples[0].length && s.length));
  const cells = samples.map((s) => median(s, 'offset') + ' / ' + median(s, 'tapFcp'));
  tables.push('| ' + [label, samples[0].length, ...cells].join(' | ') + ' |');
}
tables.push(
  '',
  'The JS reference stored the complete record with AsyncStorage 2.2.0. The native version restores from the app cache directory. Run order, scheduling, the workload mix and WebView rendering all affect the difference. These intervals cannot isolate a bridge-only cost.',
  '',
  '[Per-workload medians and uncompressed bytes](./restore.csv) · [Current raw data](./field-android.csv) · [Earlier raw data](./legacy-android.csv) · [Device procedure](../../test/field/README.md)',
  '',
);
const tableURL = new URL('restore-tables.md', docs);
const table = tables.join('\n');
if (process.argv.includes('--write')) writeFileSync(tableURL, table);
if (process.argv.includes('--check')) assert.equal(table, readFileSync(tableURL, 'utf8'));
else console.log(table);

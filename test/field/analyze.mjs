import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, load, pairs, plan, quantile } from './data.mjs';

const paced = process.argv.includes('--paced');
const prefix = paced ? 'paced' : 'field';
const { rows, sizes, warnings } = load(prefix);
const metrics = {
  tapFcp: 'Tap to first contentful paint',
  tapReady: 'Tap to the first complete screen',
  action: 'Optional action until the next painted frames',
  preparation: 'Preload until the document is available',
};
const detail = [
  'kind,targetKiB,metric,mode,inlineHtmlBytes,splitHtmlBytes,splitAssetBytes,n,inlineP50,splitP50,inlineP90,splitP90,pairedDeltaP25,pairedDeltaP50,pairedDeltaP75,inlineWins',
];
const summaries = [];
const readout = [];
const dec = (n) => Number(n.toFixed(1));
const delta = (n) => (Math.round(n) > 0 ? '+' : '') + Math.round(n);
const cell = (p) =>
  [Math.round(p.inline.median), Math.round(p.split.median)].join(' / ') +
  ' · ' +
  delta(p.delta.median) +
  ' (' +
  p.wins +
  ')';
const titles = {
  shell: 'React runtime, entry and stylesheet',
  script: 'Required JavaScript table',
  image: 'First-screen PNG',
  later: 'On-demand JSON',
};
const modes = ['first', 'preload', 'return', 'update'];

const lines = [
  paced
    ? '# Loopback HTTPS replay at 10 Mbps with 80 ms of response delay'
    : '# Public HTTPS experiment',
  '',
  'Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.',
  '',
  'There are ' +
    plan.rounds +
    ' trials per cell and ' +
    rows.length.toLocaleString('en-US') +
    ' observations in total, excluding warm-up. The number of resource timing exceptions is ' +
    warnings.length +
    '. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores AsyncStorage with a warm browser cache. An update downloads the document again with the previous resource cache available.',
  '',
  '[Raw observations](./' +
    prefix +
    '-android.csv) · [Medians, p90 and paired ranges](./' +
    prefix +
    '-summary.csv) · [Exact byte counts](./field-sizes.json)',
  '',
];

for (const [kind, targets] of Object.entries(plan.layout)) {
  for (const metric of Object.keys(metrics)) {
    if (metric === 'tapReady' && kind !== 'image') continue;
    if (metric === 'action' && kind !== 'later') continue;
    const preparation = metric === 'preparation';
    const include = preparation ? ['preload'] : modes;
    const heading = titles[kind] + ' · ' + metrics[metric];
    readout.push(heading);
    if (!preparation)
      lines.push(
        '## ' + heading,
        '',
        '| File KB | Inline HTML KB | First | Preloaded | Return | Update |',
        '| ---: | ---: | ---: | ---: | ---: | ---: |',
      );
    for (const size of targets) {
      const get = (v) =>
        sizes.find((s) => s.kind === kind && s.size === size && s.variant === v);
      const a = get('inline'),
        b = get('split');
      const record = {
        kind,
        size,
        metric,
        inlineBytes: a.body,
        splitBytes: b.body,
        assetBytes: b.asset,
      };
      const columns = [];
      for (const mode of include) {
        const p = pairs(rows, kind, size, mode, metric);
        assert.equal(p.n, plan.rounds);
        record[mode] = p;
        const timing = [
          p.inline.median,
          p.split.median,
          p.inline.p90,
          p.split.p90,
          p.delta.p25,
          p.delta.median,
          p.delta.p75,
        ];
        detail.push(
          [
            kind,
            size,
            metric,
            mode,
            a.body,
            b.body,
            b.asset,
            p.n,
            ...timing.map(dec),
            p.wins,
          ].join(','),
        );
        columns.push(cell(p));
      }
      summaries.push(record);
      const line = [(b.asset / 1000).toFixed(1), (a.body / 1000).toFixed(1), ...columns].join(
        ' | ',
      );
      if (!preparation) lines.push('| ' + line + ' |');
      readout.push(line);
    }
    if (!preparation) lines.push('');
  }
}

lines.push(
  '## Browser baseline',
  '',
  'This control uses the same shell fixture on a regular WebView without the SDK. The HTML bypasses browser caching. The CSS and JS can be reused on the second navigation.',
  '',
  '| Resource cache | Tap to FCP median | Tap to FCP p90 |',
  '| --- | ---: | ---: |',
);
for (const mode of ['web', 'webWarm']) {
  const times = rows.filter((r) => r.mode === mode).map((r) => r.tapFcp);
  assert.equal(times.length, plan.rounds);
  lines.push(
    '| ' +
      (mode === 'web' ? 'Empty' : 'Warm') +
      ' | ' +
      dec(quantile(times)) +
      ' ms | ' +
      dec(quantile(times, 0.9)) +
      ' ms |',
  );
}
lines.push(
  '',
  'Preload time is outside the tap measurements. See the `preparation` entries in the summary CSV for the cost paid before the tap. A cold resource cache for preload is intentional. A WebView first created at mount has not fetched secondary assets.',
  '',
);

const files = [
  [prefix + '-summary.csv', detail.join('\n') + '\n'],
  [prefix + '-tables.md', lines.join('\n')],
];
if (process.argv.includes('--write'))
  for (const [name, text] of files) writeFileSync(new URL(name, docs), text);
if (process.argv.includes('--check'))
  for (const [name, text] of files)
    assert.equal(readFileSync(new URL(name, docs), 'utf8'), text, name);
if (process.argv.includes('--json')) console.log(JSON.stringify(summaries));
else {
  console.log(rows.length, 'samples,', warnings.length, 'cache or size exceptions');
  if (warnings.length) console.log(warnings.slice(0, 6));
  if (!process.argv.includes('--check')) {
    console.log('Separate asset KB | inline body KB | first | preload | return | update');
    console.log('Cell format in ms: inline / split · median paired benefit (wins)');
    console.log(readout.join('\n'));
  }
}

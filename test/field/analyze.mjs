import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { docs, load, pairs, plan, quantile } from './data.mjs';
import { estimate } from './model.mjs';

const paced = process.argv.includes('--paced');
const profile = paced ? 'paced' : 'field';
const ios = process.argv.includes('--ios');
const platform = ios ? 'ios' : 'android';
const prefix = ios ? 'ios-' + profile : profile;
const { rows, sizes, warnings, cacheExceptions, byteDifferences } = load(profile, platform);
const metrics = {
  tapFcp: 'Tap to first contentful paint',
  tapReady: 'Tap to the first complete screen',
  action: 'Optional action until the next painted frames',
  preparation: 'Preload until the document is available',
};
const detail = [
  'kind,targetKiB,metric,mode,inlineHtmlBytes,splitHtmlBytes,splitAssetBytes,n,inlineP50,splitP50,inlineP90,splitP90,pairedDeltaP25,pairedDeltaP50,pairedDeltaP75,inlineWins',
];
const estimates = [
  'kind,targetKiB,metric,axis,assetBytes,inlineHtmlBytes,meanBenefit0,meanBenefit25,meanBenefit50,meanBenefit75,meanBenefit100,minOmitOne50,maxOmitOne50,crossoverPercent',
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

const byteDeltas = warnings
  .filter((w) => w.byteMismatch && w.asset > 0 && w.wire > 0)
  .map((w) => (w.wire / w.asset - 1) * 100);
const byteNote = byteDeltas.length
  ? 'For the ' +
    byteDeltas.length +
    ' differing nonempty transfers, the median relative difference was ' +
    quantile(byteDeltas).toFixed(2) +
    '%. Raw browser counters remain in the CSV. '
  : '';
const lines = [
  '# ' +
    (ios ? 'iOS' : 'Android') +
    ' · ' +
    (paced
      ? 'Loopback HTTPS replay at 10 Mbps with 80 ms of response delay'
      : 'Public HTTPS experiment'),
  '',
  'Each cell lists **inline median / separate median · paired difference (inline wins)** in milliseconds. We pair by round and subtract the inline time from the separate time before taking the median. Positive differences favor inline. The median difference can differ from subtracting the two displayed medians.',
  '',
  'There are ' +
    plan.rounds +
    ' trials per cell and ' +
    rows.length.toLocaleString('en-US') +
    ' observations in total, excluding warm-up. All observations are included. The [device procedure](../../test/field/README.md) describes the four cache states. Transfer sizes are decimal KB. Each first visit uses a new document and resource cache key. A return restores a native file with a warm browser cache. An update downloads the document again with the previous resource cache available.',
  '',
  'We found ' +
    cacheExceptions +
    ' unexpected cache states and ' +
    byteDifferences +
    ' differences between Resource Timing byte counts and built asset sizes. ' +
    byteNote +
    'The tables use the verified build sizes.',
  '',
  '[Raw observations](./' +
    profile +
    '-' +
    platform +
    '.csv) · [Medians, p90 and paired ranges](./' +
    prefix +
    '-summary.csv) · [Model estimates](./' +
    prefix +
    '-estimates.csv) · [Exact byte counts](./field-sizes.json)',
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
      if (metric === 'tapFcp' || metric === 'tapReady') {
        const axis = kind === 'later' ? 'clickRate' : 'assetHitRate';
        const { benefits, range, crossover } = estimate(rows, kind, size, metric, axis);
        estimates.push(
          [
            kind,
            size,
            metric,
            axis,
            b.asset,
            a.body,
            ...benefits.map(dec),
            ...range.map(dec),
            crossover === null ? '' : dec(100 * crossover),
          ].join(','),
        );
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
  '## Timing inside the inline React screen',
  '',
  'These columns are medians of three intervals measured on the same mounts. A column median need not equal the sum or difference of two other medians. The first interval includes mount, document resolution and any time waiting for the view. It is not an isolated file read.',
  '',
  '| Mode | Mount to navigation start | Navigation to FCP | Mount to FCP |',
  '| --- | ---: | ---: | ---: |',
);
for (const mode of modes) {
  const subset = rows.filter(
    (r) => r.kind === 'shell' && r.variant === 'inline' && r.mode === mode,
  );
  assert.equal(subset.length, plan.rounds);
  const values = ['offset', 'fcp', 'tapFcp'].map(
    (metric) => dec(quantile(subset.map((r) => r[metric]))) + ' ms',
  );
  lines.push('| ' + [mode, ...values].join(' | ') + ' |');
}
lines.push(
  '',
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
  [prefix + '-estimates.csv', estimates.join('\n') + '\n'],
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
  console.log(
    rows.length,
    'samples,',
    cacheExceptions,
    'unexpected cache states,',
    byteDifferences,
    'asset byte differences',
  );
  if (warnings.length && !process.argv.includes('--check')) console.log(warnings.slice(0, 4));
  if (!process.argv.includes('--check')) {
    console.log('Separate asset KB | inline body KB | first | preload | return | update');
    console.log('Cell format in ms: inline / split · median paired benefit (wins)');
    console.log(readout.join('\n'));
  }
}

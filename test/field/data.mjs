import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const plan = JSON.parse(readFileSync(new URL('./plan.json', import.meta.url)));
export const docs = new URL('../../docs/measurements/', import.meta.url);
const legacyFields =
  'round,kind,size,variant,mode,source,tapFcp,tapReady,offset,fcp,ready,lcp,action,elapsed,preparation,storageMs,recordChars,requests,cached,wire,transfer,assetMs,lastByte'.split(
    ',',
  );
const fields = legacyFields.filter((f) => f !== 'recordChars' && f !== 'storageMs');
const strings = new Set(['kind', 'variant', 'mode', 'source']);
const key = (...parts) => parts.join('/');
export const toCSV = (rows, columns = rows[0]?.recordChars != null ? legacyFields : fields) =>
  [
    columns.join(','),
    ...rows.map((row) =>
      columns
        .map((name) => (strings.has(name) ? row[name] : +row[name].toFixed(3)))
        .join(','),
    ),
  ].join('\n') + '\n';
export function fromCSV(text) {
  const [header, ...lines] = text.trim().split('\n');
  const columns = header === legacyFields.join(',') ? legacyFields : fields;
  assert.equal(header, columns.join(','));
  return lines.map((line) => {
    const values = line.split(',');
    assert.equal(values.length, columns.length);
    return Object.fromEntries(
      columns.map((name, i) => [name, strings.has(name) ? values[i] : +values[i]]),
    );
  });
}
export function readLog(path) {
  const events = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{"event":'))
    .map((line) => JSON.parse(line));
  return { events, rows: events.filter((e) => e.event === 'sample').map((e) => e.data) };
}
// The simulator sometimes reports 300 bytes of header overhead for a cache hit
// with no encoded body. Retain both raw counters and verify against replay logs.
export function cachedResources(row, platform) {
  const { requests, cached, wire, transfer } = row;
  if (
    platform === 'ios' &&
    requests > 0 &&
    wire === 0 &&
    cached >= 0 &&
    cached <= requests &&
    transfer === (requests - cached) * 300
  ) {
    return requests;
  }
  return cached;
}
export function check(rows, sizes, { complete = true, platform = 'android' } = {}) {
  const expected = new Set();
  const assets = new Map(sizes.map((s) => [key(s.kind, s.size, s.variant), s.asset]));
  for (let round = 0; round < plan.rounds; round++) {
    for (const [kind, targets] of Object.entries(plan.layout)) {
      for (const size of targets) {
        for (const variant of ['inline', 'split']) {
          for (const mode of plan.modes) expected.add(key(round, kind, size, variant, mode));
        }
      }
    }
    for (const mode of ['web', 'webWarm'])
      expected.add(key(round, 'shell', 0, 'browser', mode));
  }
  const warnings = [];
  for (const row of rows) {
    const { round, kind, size, variant, mode, source, requests, cached, wire, transfer } =
      row;
    const id = key(round, kind, size, variant, mode);
    assert(expected.delete(id), 'Unexpected or duplicate ' + id);
    for (const field of fields)
      if (!strings.has(field)) assert(Number.isFinite(row[field]), id + ' ' + field);
    assert(
      row.tapFcp > 0 && row.tapReady >= row.tapFcp && row.tapReady < row.elapsed + 35,
      id,
    );
    assert(Math.abs(row.tapFcp - row.offset - row.fcp) < 0.01, id);
    assert(Math.abs(row.tapReady - Math.max(row.tapFcp, row.offset + row.ready)) < 0.01, id);
    assert.equal(
      source,
      variant === 'browser'
        ? 'browser'
        : mode === 'return'
          ? 'storage'
          : mode === 'preload'
            ? 'memory'
            : 'network',
      id,
    );
    if (row.recordChars != null) assert.equal(row.recordChars > 0, variant !== 'browser', id);
    assert.equal(row.preparation > 0, mode === 'preload', id);
    assert.equal(row.action > 0, kind === 'later', id);
    const warm = ['return', 'update', 'webWarm'].includes(mode);
    const count = variant === 'inline' ? 0 : kind === 'shell' ? 2 : 1;
    const hits = cachedResources(row, platform);
    const webKitHit =
      platform === 'ios' &&
      warm &&
      hits === count &&
      wire === 0 &&
      transfer === (count - cached) * 300;
    const asset = assets.get(key(kind, size, variant === 'browser' ? 'split' : variant));
    const cacheMismatch =
      requests !== count ||
      hits !== (warm ? count : 0) ||
      (!webKitHit && transfer > 0 !== (count > 0 && !warm));
    const byteMismatch = !webKitHit && wire !== asset;
    if (cacheMismatch || byteMismatch) {
      warnings.push({
        id,
        requests,
        cached,
        wire,
        transfer,
        asset,
        cacheMismatch,
        byteMismatch,
      });
    }
  }
  if (complete)
    assert.equal(
      expected.size,
      0,
      'Missing samples, starting at ' + expected.values().next().value,
    );
  return {
    warnings,
    missing: expected.size,
    cacheExceptions: warnings.filter((w) => w.cacheMismatch).length,
    byteDifferences: warnings.filter((w) => w.byteMismatch).length,
  };
}

export function quantile(values, q = 0.5) {
  const sorted = [...values].sort((a, b) => a - b);
  assert(sorted.length > 0);
  const pos = (sorted.length - 1) * q;
  const i = Math.floor(pos);
  return sorted[i] + (sorted[Math.ceil(pos)] - sorted[i]) * (pos - i);
}

export function pairs(rows, kind, size, mode, metric) {
  const get = (variant) =>
    new Map(
      rows
        .filter(
          (r) =>
            r.kind === kind && r.size === size && r.mode === mode && r.variant === variant,
        )
        .map((r) => [r.round, typeof metric === 'function' ? metric(r) : r[metric]]),
    );
  const a = get('inline'),
    b = get('split');
  const rounds = [...a.keys()].filter((round) => b.has(round));
  if (!rounds.length) return null;
  const inline = rounds.map((r) => a.get(r)),
    split = rounds.map((r) => b.get(r));
  const deltas = rounds.map((r) => b.get(r) - a.get(r));
  const stats = (arr) => ({
    median: quantile(arr),
    p25: quantile(arr, 0.25),
    p75: quantile(arr, 0.75),
    p90: quantile(arr, 0.9),
  });
  return {
    n: rounds.length,
    inline: stats(inline),
    split: stats(split),
    delta: stats(deltas),
    wins: deltas.filter((d) => d > 0).length,
    losses: deltas.filter((d) => d < 0).length,
  };
}
export function load(prefix = 'field', platform = 'android') {
  const rows = fromCSV(readFileSync(new URL(prefix + '-' + platform + '.csv', docs), 'utf8'));
  const sizes = JSON.parse(readFileSync(new URL('field-sizes.json', docs)));
  return { rows, sizes, ...check(rows, sizes, { platform }) };
}

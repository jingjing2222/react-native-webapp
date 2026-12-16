import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(name) {
  const [header, ...rows] = readFileSync(new URL(name + '.csv', import.meta.url), 'utf8')
    .trim()
    .split('\n');
  const names = header.split(',');
  return rows.map((line) => {
    const cells = line.split(',');
    assert.equal(names.length, cells.length);
    return Object.fromEntries(names.map((key, i) => [key, cells[i]]));
  });
}

function summarize(rows, field) {
  const ns = rows.map((row) => Number(row[field])).sort((a, b) => a - b);
  assert(ns.every((n) => Number.isFinite(n) && n >= 0));
  const mid = ns.length / 2;
  const median = (ns[Math.floor(mid)] + ns[Math.ceil(mid) - 1]) / 2;
  return Number(median.toFixed(1));
}

const startup = read('launch');
const queue = read('queue');
assert.equal(startup.length, 144);
assert.equal(queue.length, 128);
const cold = [];
for (const platform of ['android', 'ios']) {
  for (const profile of ['mobile', 'slow']) {
    for (const trigger of ['demand', 'js', 'native']) {
      const trials = startup.filter(
        (t) => t.platform === platform && t.profile === profile && t.trigger === trigger,
      );
      assert.equal(trials.length, 12);
      assert.equal(new Set(trials.map((t) => t.round)).size, 12);
      for (const trial of trials) {
        assert.equal(trial.targetGets, '1');
        assert(Number(trial.launchMs) >= Number(trial.mountMs));
        assert(Number(trial.mountMs) >= Number(trial.paintMs));
      }
      cold.push({
        platform,
        profile,
        trigger,
        n: trials.length,
        launchMs: summarize(trials, 'launchMs'),
        mountMs: summarize(trials, 'mountMs'),
        resolveMs: summarize(trials, 'resolveMs'),
        paintMs: summarize(trials, 'paintMs'),
      });
    }
  }
}
const pressure = [];
for (const scenario of ['idle', 'two', 'burst', 'cap']) {
  for (const build of ['baseline', 'candidate']) {
    const trials = queue.filter((t) => t.build === build && t.scenario === scenario);
    assert.equal(trials.length, 16);
    assert.equal(new Set(trials.map((t) => t.run + t.round)).size, 16);
    const expected =
      scenario === 'idle' ? 0 : scenario === 'burst' && build === 'baseline' ? 3 : 2;
    for (const trial of trials) {
      assert.equal(trial.targetGets, '1');
      assert.equal(Number(trial.peakInFlight), expected);
    }
    pressure.push({
      scenario,
      build,
      n: trials.length,
      peak: expected,
      resolveMs: summarize(trials, 'resolveMs'),
      mountMs: summarize(trials, 'mountMs'),
      allPreloadsMs: summarize(trials, 'allPreloadsMs'),
    });
  }
}
console.table(cold);
console.table(pressure);

export { cold, pressure };

// Resample entire rounds to keep the three launch conditions paired.
// This quantifies local run-to-run variation, not device-population uncertainty.
let seed = 12085;
function range(rows, metric, baseline) {
  const rounds = Array.from({ length: 12 }, (_, r) => rows.filter((t) => +t.round === r + 1));
  const changes = [];
  const median = (ns) => {
    ns.sort((a, b) => a - b);
    return (ns[5] + ns[6]) / 2;
  };
  for (let pass = 0; pass < 10000; pass++) {
    const first = [],
      second = [];
    for (let i = 0; i < 12; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const group = rounds[Math.floor((seed / 4294967296) * 12)];
      first.push(+group.find((t) => t.trigger === baseline)[metric]);
      second.push(+group.find((t) => t.trigger === 'native')[metric]);
    }
    changes.push(median(second) - median(first));
  }
  changes.sort((a, b) => a - b);
  return [changes[249], changes[9749]].map((n) => Math.round(n));
}
const intervals = [];
for (const platform of ['android', 'ios']) {
  for (const profile of ['mobile', 'slow']) {
    const rows = startup.filter((t) => t.platform === platform && t.profile === profile);
    for (const baseline of ['demand', 'js']) {
      intervals.push({
        platform,
        profile,
        baseline,
        launchMs: range(rows, 'launchMs', baseline),
        resolveMs: range(rows, 'resolveMs', baseline),
      });
    }
  }
}
console.table(intervals);
export { intervals };

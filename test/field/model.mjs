import assert from 'node:assert/strict';

const mean = (values) => values.reduce((sum, x) => sum + x, 0) / values.length;

// Each point has a benefit for inline at 0% and 100%. Interpolate expected
// time, preserving the pairing within a round. Medians do not combine this way.
export function mix(points) {
  assert(points.length >= 2, 'A sensitivity range needs two or more rounds');
  assert(points.every(([a, b]) => Number.isFinite(a) && Number.isFinite(b)));
  const zero = mean(points.map(([a]) => a));
  const full = mean(points.map(([, b]) => b));
  const at = (rate) => zero * (1 - rate) + full * rate;
  const omitOne = points.map(
    ([a, b]) => (at(0.5) * points.length - (a + b) / 2) / (points.length - 1),
  );
  const fraction = zero === full ? NaN : zero / (zero - full);
  return {
    benefits: [zero, at(0.25), at(0.5), at(0.75), full],
    range: [Math.min(...omitOne), Math.max(...omitOne)],
    crossover: fraction >= 0 && fraction <= 1 ? fraction : null,
  };
}

export function estimate(rows, kind, size, metric, axis) {
  const groups = new Map();
  for (const row of rows) {
    if (row.variant === 'browser' || row.kind !== kind || row.size !== size) continue;
    const block = groups.get(row.round) ?? {};
    block[row.variant + row.mode] = row;
    groups.set(row.round, block);
  }
  return mix(
    [...groups.values()].map((block) => {
      const delta = (mode, field) =>
        block['split' + mode][field] - block['inline' + mode][field];
      const first = delta('first', metric);
      // On a cold first visit, only people who click pay the optional wait.
      if (axis === 'clickRate') return [first, first + delta('first', 'action')];
      return [first, delta('update', metric)];
    }),
  );
}

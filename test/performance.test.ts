import assert from 'node:assert/strict';
import test from 'node:test';
import { measureLoad, type WebAppPerformance } from '../src/core/performance';
import { deferred, fakeRuntime, url } from './runtime';

test('the WebView paint clock stays separate from the initial resolve and retry timings', async (t) => {
  const { runtime } = fakeRuntime();
  const samples: WebAppPerformance[] = [];
  let now = 8;
  t.mock.method(performance, 'now', () => now);
  const timer = measureLoad(url, runtime, (s) => samples.push(s));
  now = 13;
  timer.resolved({ kind: 'inline', source: 'storage', preloaded: false });
  now = 20;
  timer.retry();
  now = 87;
  timer.complete('loaded', 42, url, 71);
  await Promise.resolve();
  assert.deepEqual(samples, [
    {
      url,
      kind: 'inline',
      source: 'storage',
      preloaded: false,
      fallback: true,
      outcome: 'loaded',
      resolveMs: 5,
      navigationMs: 58,
      fcpMs: 42,
    },
  ]);
});

test('paint reads retry once when pending, bound a stalled renderer and ignore late results', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const scenario of ['late', 'empty', 'stalled', 'nonfinite', 'navigation', 'unmount']) {
    const { runtime } = fakeRuntime();
    const samples: WebAppPerformance[] = [];
    const gate = deferred<number>();
    let reads = 0;
    runtime.readFCP = async (tag, uri) => {
      assert.equal(tag, 42);
      assert.equal(uri, url);
      reads++;
      if (scenario === 'stalled') return gate.promise;
      if (scenario === 'nonfinite') return NaN;
      return scenario === 'late' && reads === 2 ? 33.25 : -1;
    };
    const timer = measureLoad(url, runtime, (s) => samples.push(s));
    timer.resolved({ kind: 'web', source: 'memory', preloaded: true });
    timer.complete('loaded', 42, url);
    await Promise.resolve();
    if (scenario === 'unmount') timer.cancel();
    if (scenario === 'navigation') timer.navigationStarted(true);
    t.mock.timers.tick(120);
    await Promise.resolve();
    t.mock.timers.tick(750);
    gate.resolve(77);
    await Promise.resolve();
    await Promise.resolve();
    const cancelled = ['unmount', 'navigation'].includes(scenario);
    assert.equal(reads, ['late', 'empty'].includes(scenario) ? 2 : 1, scenario);
    assert.equal(samples.length, cancelled ? 0 : 1, scenario);
    if (!cancelled)
      assert.equal(samples[0]?.fcpMs, scenario === 'late' ? 33.25 : null, scenario);
  }
});

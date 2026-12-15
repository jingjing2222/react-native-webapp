import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { createLoader, RequestError, type Loader } from '../src/core/loader';
import type { WebAppEvent, WebAppResponse } from '../src/core/types';
import { defaults, deferred, fakeRuntime, html, Store, url } from './runtime';

const mount = (app: Loader) => app.acquire(app.target(url)!, 'mount');
const first = () => html('first', { etag: '"v1"', 'cache-control': 'max-age=60' });
const second = () => html('second', { etag: '"v2"' });

test('429 and 5xx keep a usable release, never reset its age, and retry the validator', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  for (const status of [429, 500, 503, 599]) {
    const events: WebAppEvent[] = [];
    const storage = new Store();
    const { runtime, requests, files } = fakeRuntime((_url, h) =>
      h['if-none-match'] ? { status, headers: {} } : first(),
    );
    const options = {
      ...defaults,
      storage,
      staleTimeMs: 100,
      onEvent: (event: WebAppEvent) => events.push(event),
    };
    const app = createLoader(options, runtime, URL);
    await app.preload(url);
    await app.flush();
    const saved = [...files.values()][0]!.metadata;
    t.mock.timers.tick(100);
    assert.equal((await mount(app)).source, 'memory');
    await settle();
    await app.flush();
    assert(
      events.some(
        (e) => e.type === 'error' && e.phase === 'refresh' && e.error instanceof RequestError,
      ),
    );
    assert.equal([...files.values()][0]!.metadata, saved);
    assert.equal(storage.data.size, 1);
    assert.equal(
      (await mount(createLoader({ ...defaults, storage }, runtime, URL))).source,
      'storage',
    );
    t.mock.timers.tick(59_900);
    await assert.rejects(mount(app), RequestError);
    assert.equal(requests.length, 3);
    assert.equal(requests[2]?.headers['if-none-match'], '"v1"');
    assert.equal([...files.values()][0]!.metadata, saved);
  }
});

test('304 validates changed headers and persists only metadata across a cold launch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const storage = new Store();
  const { runtime, requests, files, documents } = fakeRuntime((_url, h) =>
    h['if-none-match']
      ? {
          status: 304,
          headers: { etag: '"still-v1"', 'cache-control': 'max-age=20', age: '5' },
        }
      : first(),
  );
  let verifies = 0;
  const options = {
    ...defaults,
    storage,
    verify: () => {
      verifies++;
      return true;
    },
  };
  const app = createLoader(options, runtime, URL);
  const original = await mount(app);
  assert(original.kind === 'inline');
  await app.flush();
  const originalFile = [...files.values()][0]!;
  const write = t.mock.method(runtime, 'persistDocument');
  const update = t.mock.method(runtime, 'updateMetadata');
  t.mock.timers.tick(60_000);
  const result = await mount(app);
  assert(result.kind === 'inline');
  assert.equal(result.source, 'revalidated');
  assert.equal(result.document.id, original.document.id);
  assert.equal(verifies, 2);
  await app.flush();
  assert.equal(write.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(storage.writes, 1);
  assert.equal([...files.values()][0], originalFile);
  documents.clear();
  const fresh = createLoader(options, runtime, URL);
  t.mock.timers.tick(14_999);
  const restored = await mount(fresh);
  assert(restored.kind === 'inline');
  assert.equal(restored.source, 'storage');
  assert.equal(restored.headers.etag, '"still-v1"');
  assert.equal(documents.get(restored.document.id), 'first');
  t.mock.timers.tick(1);
  assert.equal((await mount(fresh)).source, 'revalidated');
  assert.equal(requests[2]?.headers['if-none-match'], '"still-v1"');
  await fresh.flush();
  assert.equal(update.mock.callCount(), 2);
});

test('304 cannot bypass verification or retain a non-reusable policy', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  for (const reject of [false, true]) {
    const { runtime, files } = fakeRuntime((_url, h) =>
      h['if-none-match']
        ? { status: 304, headers: { 'cache-control': 'no-store' } }
        : first(),
    );
    const app = createLoader(
      {
        ...defaults,
        verify: ({ headers }) => !reject || headers['cache-control'] !== 'no-store',
      },
      runtime,
      URL,
    );
    await app.preload(url);
    await app.flush();
    const before = [...files.values()][0]!.metadata;
    t.mock.timers.tick(60_000);
    if (reject) await assert.rejects(mount(app), /verifier/);
    else assert.equal((await mount(app)).source, 'revalidated');
    await app.flush();
    if (reject) assert.equal([...files.values()][0]!.metadata, before);
    else assert.equal(files.size, 0);
  }
});

test('late failure in an independent client cannot delete a queued replacement or its digest', async () => {
  const storage = new Store();
  const { runtime, files } = fakeRuntime((_url, h) =>
    h['if-none-match'] ? second() : first(),
  );
  const options = { ...defaults, storage };
  const a = createLoader(options, runtime, URL);
  const b = createLoader({ ...options, staleTimeMs: 0 }, runtime, URL);
  const original = await mount(a);
  assert(original.kind === 'inline');
  await a.flush();
  const blocked = deferred<void>();
  const writing = deferred<void>();
  const persist = runtime.persistDocument;
  runtime.persistDocument = async (...args) => {
    writing.resolve();
    await blocked.promise;
    return persist(...args);
  };
  await mount(b);
  await writing.promise;
  const discard = a.discard(a.target(url)!, original.document.id);
  blocked.resolve();
  await Promise.all([discard, b.flush()]);
  assert.equal([...files.values()][0]?.body, 'second');
  assert.equal(storage.data.size, 1);
  assert.equal((await mount(createLoader(options, runtime, URL))).source, 'storage');
  await a.invalidate(url);
  assert.equal(files.size, 0);
  assert.equal(storage.data.size, 0);
});

test('a late 304, 200 or redirect cannot replace a newer revision from another client', async () => {
  for (const late of [{ status: 304, headers: {} }, first(), { status: 302, headers: {} }]) {
    const storage = new Store();
    const gate = deferred<WebAppResponse>();
    let refreshes = 0;
    const { runtime, files, documents } = fakeRuntime((_url, h) =>
      !h['if-none-match'] ? first() : ++refreshes === 1 ? gate.promise : second(),
    );
    const events: WebAppEvent[] = [];
    const options = { ...defaults, storage, staleTimeMs: 0 };
    const a = createLoader({ ...options, onEvent: (e) => events.push(e) }, runtime, URL);
    const b = createLoader(options, runtime, URL);
    await mount(a);
    await a.flush();
    await mount(a);
    await mount(b);
    await settle();
    await b.flush();
    assert.equal([...files.values()][0]?.body, 'second');
    gate.resolve(late);
    await settle();
    await a.flush();
    assert.equal(events.filter((e) => e.type === 'stored').length, 1);
    const restored = await mount(createLoader({ ...defaults, storage }, runtime, URL));
    assert(restored.kind === 'inline');
    assert.equal(restored.source, 'storage');
    assert.equal(documents.get(restored.document.id), 'second');
    assert.equal(restored.headers.etag, '"v2"');
  }
});

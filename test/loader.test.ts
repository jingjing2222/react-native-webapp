import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoader, type Loader } from '../src/core/loader';
import { createMMKVStorage } from '../src/core/storage';
import type { Storage, WebAppResponse, WebAppEvent } from '../src/core/types';
import { defaults, deferred, fakeRuntime, html, origin, plain, Store, url } from './runtime';

const mount = (loader: Loader, raw = url) => loader.acquire(loader.target(raw)!, 'mount');

test('preload and a concurrent mount share the only request, including across fragments', async () => {
  const reply = deferred<WebAppResponse>();
  const { runtime, requests } = fakeRuntime(() => reply.promise);
  const app = createLoader(defaults, runtime, URL);
  const preload = app.preload(url + '#before');
  const screen = mount(app, url + '#after');
  reply.resolve(html());
  assert.equal((await screen).kind, 'inline');
  assert.deepEqual(await preload, { kind: 'inline', source: 'network' });
  assert.deepEqual(requests, [{ url, headers: { 'webapp-format': 'inline-v1' } }]);
  assert.equal((await mount(app)).source, 'memory');
  assert.equal(app.target(url + '#after')!.displayURL, url + '#after');
  assert.equal(requests.length, 1);
});

test('a warm mount can run while the storage write is blocked', async () => {
  const pending = deferred<void>();
  const started = deferred<void>();
  const storage: Storage = {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {
      started.resolve();
      return pending.promise;
    },
  };
  const { runtime, requests } = fakeRuntime();
  const app = createLoader({ ...defaults, storage }, runtime, URL);
  assert.equal((await mount(app)).source, 'network');
  await started.promise;
  assert.equal((await mount(app)).source, 'memory');
  pending.resolve();
  await app.flush();
  assert.equal(requests.length, 1);
});

test('ordinary HTML gets one handoff and never enters persistent storage', async () => {
  const storage = new Store();
  const { runtime, requests } = fakeRuntime(() => plain());
  const app = createLoader({ ...defaults, storage }, runtime, URL);
  assert.deepEqual(await app.preload(url), { kind: 'web', source: 'network' });
  assert.equal((await mount(app)).source, 'memory');
  assert.equal((await mount(app)).source, 'network');
  await app.flush();
  assert.equal(requests.length, 2);
  assert.equal(storage.writes, 0);
});

test('ordinary cache-control and unkeyed Vary prohibit preload reuse', async () => {
  for (const response of [
    plain({ 'Cache-Control': 'private' }),
    html('x', { 'Cache-Control': 'public, NO-store' }),
    html('x', { Vary: 'Cookie' }),
    plain({ Vary: '*' }),
    html('x', { 'Cache-Control': 'no-cache' }),
    html('x', { 'cache-control': 'max-age=1', age: '2' }),
  ]) {
    const { runtime, requests } = fakeRuntime(() => response);
    const storage = new Store();
    const app = createLoader({ ...defaults, storage }, runtime, URL);
    await app.preload(url);
    await mount(app);
    await app.flush();
    assert.equal(requests.length, 2);
    assert.equal(storage.writes, 0);
  }
});

test('isolates origins, namespaces, paths, queries and public request variants', async () => {
  const { runtime, requests } = fakeRuntime();
  const storage = new Store();
  const opts = { origins: [origin, 'https://shop.example:8080'], storage };
  const app = createLoader(opts, runtime, URL);
  for (const raw of [
    url,
    origin + ':8080/orders?tab=open',
    origin + '/orders',
    origin + '/orders?tab=closed',
    origin + '/cart',
  ]) {
    await app.preload(raw);
  }
  await app.preload(url, { 'Accept-Language': 'ko' });
  assert.equal((await app.preload(url, { 'accept-language': 'ko' })).source, 'memory');
  await app.flush();
  const next = createLoader({ ...opts, namespace: 'beta' }, runtime, URL);
  await next.preload(url);
  await next.flush();
  assert.equal(storage.data.size, 7);
  assert.equal(requests.length, 7);
});

test('bypasses unsupported URLs and credentials before touching the network or the store', async () => {
  const { runtime, requests } = fakeRuntime();
  const storage = new Store();
  const app = createLoader(
    { ...defaults, storage, shouldHandle: (raw) => !raw.includes('/login') },
    runtime,
    URL,
  );
  for (const raw of [
    'https://shop.example.evil/',
    'http://shop.example/',
    'https://user@shop.example/',
    'file:///page',
    'data:text/html,no',
    origin + '/login',
    'bad',
  ]) {
    assert.equal((await app.preload(raw)).kind, 'passthrough');
  }
  for (const name of [
    'cookie',
    'Authorization',
    'proxy-authorization',
    'HOST',
    'Content-Length',
    'if-none-match',
  ]) {
    assert.equal(app.target(url, { [name]: 'unsafe' }), null);
  }
  assert.equal(storage.reads, 0);
  assert.equal(requests.length, 0);
  assert.throws(() => createLoader({ origins: [origin + '/bad'] }, runtime, URL), /origin/);
  assert.throws(() => createLoader({ ...defaults, maxBytes: -1 }, runtime, URL), /maxBytes/);
});

test('sync and async storage restore identical bytes after loss of native memory', async () => {
  const { runtime, documents, requests } = fakeRuntime(() => html('<p>✓</p>'));
  for (const asyncStore of [false, true]) {
    const inner = new Store();
    const storage: Storage = asyncStore
      ? {
          getItem: async (k) => inner.getItem(k),
          setItem: async (k, v) => inner.setItem(k, v),
          removeItem: async (k) => inner.removeItem(k),
        }
      : inner;
    const app = createLoader({ ...defaults, storage }, runtime, URL);
    await app.preload(url);
    await app.flush();
    assert.equal(inner.data.size, 1);
    documents.clear();
    const result = await mount(app);
    assert.equal(result.source, 'storage');
    assert(result.kind === 'inline');
    assert.equal(await runtime.readHTML(result.document.id), '<p>✓</p>');
    await app.invalidate(url);
    assert.equal(inner.data.size, 0);
  }
  assert.equal(requests.length, 2);
});

test('write and read errors are observable without blocking display', async () => {
  const events: WebAppEvent[] = [];
  const storage = {
    getItem() {
      throw new Error('read');
    },
    setItem() {
      throw new Error('write');
    },
    removeItem() {},
  };
  const { runtime } = fakeRuntime();
  const app = createLoader(
    {
      ...defaults,
      storage,
      onEvent(e) {
        events.push(e);
        throw new Error('observer');
      },
    },
    runtime,
    URL,
  );
  assert.equal((await mount(app)).kind, 'inline');
  await app.flush();
  assert.equal(events.filter((e) => e.type === 'error').length, 2);
});

test('corrupt records are discarded and refetched', async () => {
  const storage = new Store();
  const { runtime, requests } = fakeRuntime();
  const fresh = () => createLoader({ ...defaults, storage }, runtime, URL);
  const initial = fresh();
  await initial.preload(url);
  await initial.flush();
  const [key, raw] = [...storage.data][0]!;
  for (const broken of [
    'bad json',
    JSON.stringify({ ...JSON.parse(raw), html: 'changed' }),
    JSON.stringify({ ...JSON.parse(raw), key: 'different' }),
  ]) {
    storage.setItem(key, broken);
    const app = fresh();
    assert.equal((await mount(app)).source, 'network');
    await app.flush();
    assert.equal(
      storage.getItem(key),
      raw.replace(
        /"storedAt":\d+/,
        '"storedAt":' + JSON.parse(storage.getItem(key)!).storedAt,
      ),
    );
  }
  assert.equal(requests.length, 4);
});

test('only the agreed response marker opts into persistence', async () => {
  const { runtime, requests } = fakeRuntime(() => ({
    status: 200,
    headers: { 'Content-Type': 'text/html', 'X-Result': 'inline' },
    html: 'hi',
  }));
  const app = createLoader(
    {
      ...defaults,
      requestHeader: { name: 'X-Prefer', value: 'app' },
      responseHeader: { name: 'X-Result', value: 'inline' },
    },
    runtime,
    URL,
  );
  assert.equal((await mount(app)).kind, 'inline');
  assert.equal(requests[0]?.headers['x-prefer'], 'app');
  const reject = createLoader({ ...defaults, requireInline: true }, runtime, URL);
  await assert.rejects(reject.preload(url), /inline/);
});

test('invalid markers, failed verification, and invalid MIME fail closed', async () => {
  const storage = new Store();
  for (const reply of [
    html('x', { 'webapp-format': 'inline-v2' }),
    html(),
    html('x', { 'content-type': 'text/plain' }),
  ]) {
    const { runtime } = fakeRuntime(() => reply);
    const app = createLoader({ ...defaults, storage, verify: () => false }, runtime, URL);
    await assert.rejects(mount(app));
    await app.flush();
  }
  assert.equal(storage.writes, 0);
});

test('redirects, login cookies and non-HTML responses go to the stock WebView', async () => {
  for (const response of [
    { status: 302, headers: { location: origin + '/login' } },
    plain({ 'Set-Cookie': 'x' }),
    plain({ 'Content-Type': 'application/pdf' }),
  ]) {
    const { runtime } = fakeRuntime(() => response);
    assert.equal((await mount(createLoader(defaults, runtime, URL))).kind, 'passthrough');
  }
});

test('invalidate during download suppresses an obsolete response and orders later writes', async () => {
  const delayed = deferred<WebAppResponse>();
  let first = true;
  const started = deferred<void>();
  const { runtime } = fakeRuntime(() => {
    if (first) {
      first = false;
      started.resolve();
      return delayed.promise;
    }
    return html('later');
  });
  const storage = new Store();
  const app = createLoader({ ...defaults, storage }, runtime, URL);
  const old = app.preload(url);
  await started.promise;
  await app.invalidate(url);
  await mount(app);
  delayed.resolve(html('old'));
  await assert.rejects(old, /invalidated/);
  await app.flush();
  assert.equal(JSON.parse([...storage.data.values()][0]!).html, 'later');
});

test('fresh memory wins during background revalidation and the next launch gets the update', async () => {
  const second = deferred<WebAppResponse>();
  const saved = deferred<void>();
  const { runtime, requests } = fakeRuntime((_url, headers) =>
    headers['if-none-match'] ? second.promise : html('r1', { etag: '"v1"' }),
  );
  const storage = new Store();
  const app = createLoader(
    {
      ...defaults,
      storage,
      staleTimeMs: 0,
      onEvent(e) {
        if (e.type === 'stored' && storage.writes === 2) saved.resolve();
      },
    },
    runtime,
    URL,
  );
  const one = await mount(app);
  assert(one.kind === 'inline');
  const warm = await mount(app);
  assert(warm.kind === 'inline');
  assert.equal(one.document.id, warm.document.id);
  assert.equal(requests[1]?.headers['if-none-match'], '"v1"');
  second.resolve(html('r2', { etag: '"v2"' }));
  await saved.promise;
  const next = await mount(createLoader({ ...defaults, storage }, runtime, URL));
  assert(next.kind === 'inline');
  assert.equal(await runtime.readHTML(next.document.id), 'r2');
});

test('expired cached ETag supports blocking 304 and native eviction retry', async () => {
  for (const evict of [false, true]) {
    const { runtime, documents, requests } = fakeRuntime((_u, h) => {
      if (h['if-none-match']) {
        if (evict) documents.clear();
        return { status: 304, headers: {} };
      }
      return html('x', { etag: 'v1' });
    });
    const app = createLoader({ ...defaults, maxAgeMs: 1 }, runtime, URL);
    await app.preload(url);
    await new Promise((r) => setTimeout(r, 4));
    const result = await mount(app);
    assert.equal(result.source, evict ? 'network' : 'revalidated');
    assert.equal(requests.length, evict ? 3 : 2);
  }
});

test('custom transport, MMKV adapters and LRU eviction use the same protocol', async () => {
  for (const method of ['delete', 'remove'] as const) {
    const map = new Map<string, string>();
    const remove = (k: string) => map.delete(k);
    const storage = createMMKVStorage({
      getString: (k) => map.get(k),
      set: (k, v) => map.set(k, v),
      ...(method === 'delete' ? { delete: remove } : { remove }),
    });
    const { runtime, requests } = fakeRuntime();
    const app = createLoader(
      {
        ...defaults,
        storage,
        maxEntries: 1,
        request: async ({ headers }) => {
          assert.equal(headers['webapp-format'], 'inline-v1');
          return html();
        },
      },
      runtime,
      URL,
    );
    await app.preload(url);
    await app.preload(origin + '/next');
    await app.flush();
    assert.equal((await mount(app)).source, 'storage');
    await app.invalidate(url);
    assert.equal(map.size, 1);
    assert.equal(requests.length, 0);
  }
});

test('a custom transport is aborted on timeout and a later mount can retry', async () => {
  const { runtime } = fakeRuntime();
  let attempts = 0;
  let aborted = false;
  const app = createLoader(
    {
      ...defaults,
      timeoutMs: 5,
      request({ signal }) {
        if (attempts++) return html();
        signal.addEventListener('abort', () => {
          aborted = true;
        });
        return new Promise<WebAppResponse>(() => {});
      },
    },
    runtime,
    URL,
  );
  await assert.rejects(app.preload(url), /timed out/);
  assert.equal(aborted, true);
  assert.equal((await mount(app)).kind, 'inline');
});

test('invalidate is ordered after any pending storage write for the same URL', async () => {
  const storage = new Store();
  const started = deferred<void>();
  const unblock = deferred<void>();
  const { runtime } = fakeRuntime();
  const app = createLoader(
    {
      ...defaults,
      storage: {
        getItem: (k) => storage.getItem(k),
        async setItem(k, v) {
          started.resolve();
          await unblock.promise;
          storage.setItem(k, v);
        },
        removeItem: (k) => storage.removeItem(k),
      },
    },
    runtime,
    URL,
  );
  await app.preload(url);
  await started.promise;
  const removal = app.invalidate(url);
  unblock.resolve();
  await removal;
  assert.equal(storage.data.size, 0);
});

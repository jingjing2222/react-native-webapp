import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createLoader, RequestError, type Loader } from '../src/core/loader';
import type { NativeReply, WebAppResponse } from '../src/core/types';
import { defaults, deferred, fakeRuntime, html, origin, plain, url } from './runtime';

const mount = (app: Loader, uri = url) => app.acquire(app.target(uri)!, 'mount');

test('foreground work and a promoted preload skip a full custom transport queue', async () => {
  const { runtime } = fakeRuntime();
  const started: string[] = [];
  const gate = deferred<WebAppResponse>();
  const app = createLoader(
    {
      ...defaults,
      request({ url }) {
        started.push(url);
        return gate.promise;
      },
    },
    runtime,
    URL,
  );
  const other = createLoader(
    {
      ...defaults,
      request({ url }) {
        started.push(url);
        return html();
      },
    },
    runtime,
    URL,
  );
  const urls = ['a', 'b', 'c', 'd'].map((name) => origin + '/' + name);
  const waiting = urls.map((uri) => app.preload(uri));
  await tick();
  assert.deepEqual(started, urls.slice(0, 2));
  await mount(other);
  assert.deepEqual(started, [...urls.slice(0, 2), url]);
  const joined = mount(app, urls[3]! + '#mount');
  await tick();
  assert.deepEqual(started, [...urls.slice(0, 2), url, urls[3]]);
  assert.equal(await app.cancelPreload(urls[3]!), false);
  gate.resolve(html());
  assert.equal((await joined).preloaded, true);
  await Promise.all(waiting);
  assert.deepEqual(started, [...urls.slice(0, 2), url, urls[3], urls[2]]);
});

test('promoting a live preload frees a background slot without starting its GET again', async () => {
  const { runtime } = fakeRuntime();
  const gate = deferred<WebAppResponse>();
  const seen: string[] = [];
  const app = createLoader(
    {
      ...defaults,
      request(request) {
        seen.push(request.url);
        return gate.promise;
      },
    },
    runtime,
    URL,
  );
  const pending = [url, origin + '/a', origin + '/b'].map((uri) => app.preload(uri));
  await tick();
  assert.equal(seen.length, 2);
  const view = mount(app);
  await tick();
  assert.deepEqual(seen, [url, origin + '/a', origin + '/b']);
  gate.resolve(html());
  await Promise.all([...pending, view]);
});

test('cancel handles queued, active, repeated and too-late requests without deleting files', async () => {
  const { runtime, files } = fakeRuntime();
  const gate = deferred<WebAppResponse>();
  const signals = new Map<string, AbortSignal>();
  const app = createLoader(
    {
      ...defaults,
      request({ url, signal }) {
        signals.set(url, signal);
        return gate.promise;
      },
    },
    runtime,
    URL,
  );
  const urls = [url, origin + '/running', origin + '/queued'];
  const pending = urls.map((uri) => app.preload(uri));
  const active = assert.rejects(pending[0]!, { name: 'AbortError' });
  const queued = assert.rejects(pending[2]!, { name: 'AbortError' });
  await tick();
  assert.equal(await app.cancelPreload(urls[2]!), true);
  assert.equal(await app.cancelPreload(url + '#other'), true);
  assert.equal(await app.cancelPreload(url), false);
  await Promise.all([active, queued]);
  assert.equal(signals.get(url)?.aborted, true);
  assert.equal(signals.get(urls[1]!)?.aborted, false);
  assert.equal(signals.size, 2);
  gate.resolve(html());
  await pending[1];
  await app.flush();
  assert.equal(await app.cancelPreload(urls[1]!), false);
  assert.equal(files.size, 1);
  assert.equal((await mount(app, urls[1])).source, 'memory');
});

test('preload cancelled during disk lookup never starts transport and can be requested again', async () => {
  const { runtime, requests } = fakeRuntime();
  const app = createLoader(defaults, runtime, URL);
  const pending = assert.rejects(app.preload(url), { name: 'AbortError' });
  assert.equal(await app.cancelPreload(url), true);
  await pending;
  assert.equal(requests.length, 0);
  assert.equal((await mount(app)).source, 'network');
});

test('native adoption receives the exact public variant and cancellation and promotion use the right token', async () => {
  const { runtime, files } = fakeRuntime();
  const calls: Parameters<NonNullable<typeof runtime.startDownload>>[] = [];
  const promoted: string[] = [],
    cancelled: string[] = [],
    discarded: unknown[] = [];
  const gate = deferred<NativeReply>();
  const wait = deferred<NativeReply>();
  runtime.startDownload = (...args) => {
    calls.push(args);
    return calls.length === 1 ? gate.promise : wait.promise;
  };
  runtime.promoteDownload = (id) => promoted.push(id);
  runtime.cancelDownload = (id) => cancelled.push(id);
  runtime.discardPreload = async (uri, headers, namespace) => {
    discarded.push([uri, JSON.parse(headers), namespace]);
    return false;
  };
  const app = createLoader(
    { ...defaults, namespace: 'shop', headers: { 'X-Flavor': 'v2' } },
    runtime,
    URL,
  );
  const p = app.preload(url + '#tap');
  await tick();
  const joined = mount(app);
  assert.equal(await app.cancelPreload(url), false);
  assert.deepEqual(promoted, [calls[0]![5]]);
  assert.equal(calls[0]![0], url);
  const fields = { 'x-flavor': 'v2', 'webapp-format': 'inline-v1' };
  assert.deepEqual(JSON.parse(calls[0]![1]), fields);
  assert.equal(calls[0]![4], 'shop');
  assert.deepEqual(calls[0]!.slice(6), [true, true]);
  const document = await runtime.importHTML(url, 'one', 10);
  gate.resolve({ status: 200, headers: JSON.stringify(html().headers), document });
  await p;
  assert.equal((await joined).preloaded, true);
  await app.flush();
  const next = origin + '/second';
  const pending = assert.rejects(app.preload(next), { name: 'AbortError' });
  await tick();
  assert.equal(await app.cancelPreload(next), true);
  assert.deepEqual(cancelled, [calls[1]![5]]);
  assert.notEqual(calls[1]![5], calls[0]![5]);
  wait.resolve({ status: 200, headers: JSON.stringify(html().headers), document });
  await pending;
  assert.equal(files.size, 1);
  await app.invalidate(url);
  assert.deepEqual(discarded, [[url, fields, 'shop']]);
  assert.equal(files.size, 0);
});

test('native ready and in-flight hits are verified and consumed once, preserving the response time', async () => {
  for (const receivedAt of [0, Date.now() - 5000]) {
    const { runtime, files } = fakeRuntime();
    const calls: boolean[] = [];
    runtime.startDownload = async (
      uri,
      _headers,
      _timeout,
      limit,
      _name,
      _token,
      background,
      accept,
    ) => {
      calls.push(accept);
      assert.equal(background, false);
      return {
        status: 200,
        headers: JSON.stringify(html().headers),
        receivedAt,
        preloaded: true,
        document: await runtime.importHTML(uri, 'hello', limit),
      };
    };
    let checks = 0;
    const options = {
      ...defaults,
      verify() {
        checks++;
        return true;
      },
    };
    const app = createLoader(options, runtime, URL);
    const hit = await mount(app);
    assert.equal(hit.preloaded, true);
    assert.equal(hit.source, 'network');
    assert.equal((await mount(app)).preloaded, false);
    await app.flush();
    if (receivedAt)
      assert.equal(JSON.parse([...files.values()][0]!.metadata).storedAt, receivedAt);
    assert.equal((await mount(createLoader(options, runtime, URL))).source, 'storage');
    assert.equal(checks, 2);
    assert.deepEqual(calls, [true]);
  }
});

test('completed native responses must still be reusable and never reset HTTP age', async () => {
  for (const response of [
    plain(),
    html('body', { 'cache-control': 'private' }),
    html('body', { vary: 'Cookie' }),
    html('body', { 'Cache-Control': 'max-age=10', age: '8' }),
    html('body', { Expires: 'invalid' }),
  ]) {
    const { runtime, documents } = fakeRuntime();
    const accept: boolean[] = [];
    runtime.startDownload = async (uri, _, _time, limit, _name, _token, _bg, claim) => {
      accept.push(claim);
      return {
        status: 200,
        headers: JSON.stringify(claim ? response.headers : html().headers),
        receivedAt: claim ? Date.now() - 3000 : 0,
        preloaded: claim,
        document: await runtime.importHTML(uri, claim ? 'old' : 'new', limit),
      };
    };
    const app = createLoader({ ...defaults, preloadTimeMs: 1000 }, runtime, URL);
    const result = await mount(app);
    assert.equal(result.kind, 'inline');
    assert.equal(result.preloaded, false);
    assert.equal(documents.get(result.document.id), 'new');
    assert.deepEqual(accept, [true, false]);
  }
});

test('a native handoff cannot bypass verification, strict mode or conditional refresh', async () => {
  for (const options of [
    { verify: () => false },
    { publicKey: 'A'.repeat(87) + '=' },
    { requireInline: true },
  ]) {
    const { runtime, files } = fakeRuntime();
    let calls = 0;
    runtime.startDownload = async (uri, raw, timeout, limit) => {
      calls++;
      const reply = await runtime.download(uri, raw, timeout, limit);
      if ('requireInline' in options) reply.headers = JSON.stringify(plain().headers);
      return { ...reply, receivedAt: Date.now(), preloaded: true };
    };
    const app = createLoader({ ...defaults, ...options }, runtime, URL);
    await assert.rejects(
      mount(app),
      (error) => error instanceof Error && !(error instanceof RequestError),
    );
    assert.equal(calls, 1);
    assert.equal(files.size, 0);
  }
  const { runtime } = fakeRuntime(() => html('hi', { etag: '"one"' }));
  const accepted: boolean[] = [];
  runtime.startDownload = async (uri, raw, timeout, limit, _name, _token, _bg, claim) => {
    accepted.push(claim);
    return runtime.download(uri, raw, timeout, limit);
  };
  const client = createLoader({ ...defaults, staleTimeMs: 0 }, runtime, URL);
  await client.preload(url);
  await mount(client);
  await tick();
  assert.deepEqual(accepted, [true, false]);
});

test('out-of-scope URLs and custom transports never consult the native preloader', async () => {
  const { runtime } = fakeRuntime();
  runtime.startDownload = async () => assert.fail('unexpected download');
  runtime.discardPreload = async () => assert.fail('unexpected discard');
  const app = createLoader({ ...defaults, request: () => plain() }, runtime, URL);
  await app.preload(url);
  await app.invalidate(url);
  assert.equal(await app.cancelPreload('https://another.example'), false);
  assert.equal((await app.preload('https://another.example')).kind, 'passthrough');
});

test('a verified file preload offers its native handle without exporting HTML or renewing age', async () => {
  const { runtime, requests, files, documents } = fakeRuntime(() =>
    html('shared body', { 'cache-control': 'max-age=5' }),
  );
  const app = createLoader(defaults, runtime, URL);
  await app.preload(url);
  await app.flush();
  const { storedAt } = JSON.parse([...files.values()][0]!.metadata);
  let offered = false;
  runtime.reconcilePreload = (address, headers, namespace, time, id, fields, until) => {
    assert.equal(address, url);
    assert.deepEqual(JSON.parse(headers), { 'webapp-format': 'inline-v1' });
    assert.equal(namespace, 'default');
    assert.equal(time, storedAt);
    assert.equal(until, storedAt + 5000);
    assert.equal(documents.get(id), 'shared body');
    assert.equal(JSON.parse(fields)['webapp-format'], 'inline-v1');
    assert(!fields.includes('shared body'));
    offered = true;
    return 0;
  };
  const next = createLoader(defaults, runtime, URL);
  assert.equal((await next.preload(url)).source, 'storage');
  assert(offered);
  assert.equal(requests.length, 1);
});

test('a newer native preload supersedes an older verified entry without sending its validator', async () => {
  for (const phase of [1, 2]) {
    const { runtime, files, requests, documents } = fakeRuntime(() =>
      html('old', { etag: '"old"' }),
    );
    const app = createLoader(defaults, runtime, URL);
    await app.preload(url);
    await app.flush();
    runtime.reconcilePreload = () => phase;
    let claims = 0;
    runtime.startDownload = async (uri, raw, _, limit, _ns, _token, _background, accept) => {
      assert.equal(JSON.parse(raw)['if-none-match'], undefined);
      assert(accept);
      claims++;
      return {
        status: 200,
        headers: JSON.stringify(html().headers),
        document: await runtime.importHTML(uri, 'new', limit),
        preloaded: true,
        receivedAt: phase === 1 ? 0 : Date.now(),
      };
    };
    if (phase === 1) await app.preload(url);
    else {
      const displayed = await mount(app);
      assert.equal(displayed.kind, 'inline');
      assert.equal(displayed.preloaded, true);
      assert.equal(documents.get(displayed.document.id), 'new');
    }
    await app.flush();
    assert.equal([...files.values()][0]!.body, 'new');
    assert.equal(claims, 1);
    assert.equal(requests.length, 1);
  }
});

test('an active preload refreshes a fresh mounted file without delaying its first display', async () => {
  const { runtime, files } = fakeRuntime(() => html('current'));
  const seed = createLoader(defaults, runtime, URL);
  await seed.preload(url);
  await seed.flush();
  const done = deferred<NativeReply>();
  const stored = deferred<void>();
  runtime.reconcilePreload = () => 1;
  runtime.startDownload = (_url, _raw, _timeout, _limit, _ns, _token, bg, accept) => {
    assert(bg && accept);
    return done.promise;
  };
  const app = createLoader(
    {
      ...defaults,
      onEvent(e) {
        if (e.type === 'stored') stored.resolve();
      },
    },
    runtime,
    URL,
  );
  assert.equal((await mount(app)).source, 'storage');
  done.resolve({
    status: 200,
    headers: JSON.stringify(html().headers),
    preloaded: true,
    document: await runtime.importHTML(url, 'updated', 100),
  });
  await stored.promise;
  assert.equal([...files.values()][0]!.body, 'updated');
});

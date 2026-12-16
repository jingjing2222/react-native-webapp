import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, {
  createElement as h,
  createRef,
  forwardRef,
  type ComponentType,
  type Ref,
} from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  bindWebApp,
  type NativeConfig,
  type WebApp,
  type WebAppOptions,
} from '../src/adapter';
import { defaults, deferred, fakeRuntime, html, plain, url } from './runtime';
import type { WebAppResponse } from '../src/core/types';
import type { WebAppPerformance } from '../src/core/performance';

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (fn: FrameRequestCallback) => queueMicrotask(() => fn(0)),
});

function setup(opts: Partial<WebAppOptions> = {}, runtime = fakeRuntime()) {
  type Props = Record<string, unknown>;
  const host = forwardRef<unknown, Props>((props, ref) => h('RNCWebView', { ...props, ref }));
  const client = bindWebApp(
    { ...defaults, ...opts },
    {
      runtime: runtime.runtime,
      parse: URL,
      host,
      tag: (node) => (node ? 17 : null),
    },
  );
  const ref = createRef<unknown>();
  function element(props: Props = {}, webapp: WebApp = client) {
    const Component = webapp.nativeConfig.component as unknown as ComponentType<Props>;
    return h(Component, {
      ref,
      newSource: { uri: url },
      source: { uri: url },
      ...props,
      ...webapp.nativeConfig.props,
    });
  }
  let tree: ReactTestRenderer;
  return {
    ...runtime,
    ref,
    client,
    async mount(props: Props = {}, webapp: WebApp = client) {
      await act(async () => {
        tree = create(element(props, webapp), { createNodeMock: () => ({ tag: 17 }) });
      });
    },
    async change(props: Props) {
      await act(async () => tree.update(element(props)));
    },
    async close() {
      await act(async () => tree.unmount());
    },
    props() {
      return tree.root.findByType('RNCWebView' as React.ElementType).props;
    },
  };
}

test('nativeConfig forwards refs, custom props and callbacks without putting HTML in React props', async () => {
  const base = setup({ nativeConfig: { props: { custom: 'yes' } } });
  let count = 0;
  const onMessage = () => count++;
  await base.client.preload(url);
  await base.mount({ onMessage });
  assert.equal(base.requests.length, 1);
  assert.deepEqual(base.ref.current, { tag: 17 });
  assert.equal(base.displays[0]?.url, url);
  assert.equal(base.displays[0]?.tag, 17);
  assert.equal(base.props().custom, 'yes');
  assert.equal(base.props().source, undefined);
  assert.equal(base.props().newSource, undefined);
  base.props().onMessage();
  assert.equal(count, 1);
  await base.change({ onMessage, cacheEnabled: false });
  assert.equal(base.displays.length, 1);
  await base.close();
  assert.equal(base.ref.current, null);
});

test('an extended client composes an existing host, view manager, headers and native props', async () => {
  const viewManager = { shouldStartLoadWithLockIdentifier() {} };
  const Host = forwardRef((props: Record<string, unknown>, ref: Ref<unknown>) =>
    h('RNCWebView', { ...props, ref, customHost: true }),
  );
  const setupHost = setup({
    headers: { 'x-base': 'one' },
    nativeConfig: {
      component: Host as unknown as NonNullable<NativeConfig['component']>,
      props: { one: 1, two: 0 },
      viewManager,
    },
  });
  const child = setupHost.client.extend({
    headers: { 'x-new': 'two' },
    nativeConfig: { props: { two: 2 } },
  });
  assert.equal(child.nativeConfig.viewManager, viewManager);
  await setupHost.mount(
    { newSource: { uri: url, headers: [{ name: 'X-Base', value: 'source' }] } },
    child,
  );
  assert.equal(setupHost.props().one, 1);
  assert.equal(setupHost.props().two, 2);
  assert.equal(setupHost.props().customHost, true);
  assert.equal(setupHost.requests[0]?.headers['x-base'], 'source');
  assert.equal(setupHost.requests[0]?.headers['x-new'], 'two');
  await setupHost.close();
});

test('POST, static HTML, incognito and credentialed sources remain ordinary WebViews', async () => {
  for (const passthrough of [
    { newSource: { uri: url, method: 'POST', body: 'value' } },
    { newSource: { html: '<p>original</p>' } },
    { incognito: true },
    { basicAuthCredential: { username: 'demo', password: 'demo' } },
    { newSource: { uri: url, headers: [{ name: 'Authorization', value: 'token' }] } },
    { newSource: { uri: 'https://elsewhere.example' } },
  ]) {
    const base = setup();
    await base.mount(passthrough);
    assert.equal(base.requests.length, 0);
    assert.equal(base.displays.length, 0);
    assert.deepEqual(base.props().newSource, passthrough.newSource ?? { uri: url });
    await base.close();
  }
});

test('a delayed response cannot navigate the new or unmounted view', async () => {
  const delayed = deferred<WebAppResponse>();
  const base = setup(
    {},
    fakeRuntime((path) => (path === url ? delayed.promise : plain())),
  );
  await base.mount();
  await base.change({ newSource: { uri: url + '&next=1' } });
  delayed.resolve(html());
  await act(async () => {
    await base.client.preload(url);
  });
  assert.deepEqual(
    base.displays.map((d) => d.url),
    [url + '&next=1'],
  );
  await base.close();
});

test('redirects restore both source formats and failures trigger a WebView error', async () => {
  const base = setup(
    {},
    fakeRuntime(() => ({ status: 302, headers: {} })),
  );
  await base.mount();
  assert.deepEqual(base.props().source, { uri: url });
  assert.deepEqual(base.props().newSource, { uri: url });
  assert.equal(base.displays.length, 0);
  await base.close();

  let error:
    | {
        nativeEvent: { url: string };
        persist(): void;
        preventDefault(): void;
        isDefaultPrevented(): boolean;
      }
    | undefined;
  const bad = setup({ verify: () => false });
  await bad.mount({
    onLoadingError: (event: typeof error) => {
      error = event;
    },
  });
  assert(error);
  assert.equal(error.nativeEvent.url, url);
  error.persist();
  error.preventDefault();
  assert.equal(error.isDefaultPrevented(), true);
  assert.equal(bad.displays.length, 0);
  await bad.close();
});

test('a late internal blank event does not leak to the host', async () => {
  const base = setup();
  const urls: string[] = [];
  await base.mount({
    onLoadingFinish: (e: { nativeEvent: { url: string } }) => urls.push(e.nativeEvent.url),
  });
  await act(async () => {
    for (const address of ['about:blank', url, 'about:blank']) {
      base.props().onLoadingFinish({ nativeEvent: { url: address } });
    }
  });
  assert.deepEqual(urls, [url]);
  await base.close();
});

test('a transport error falls back once on mount, never on preload or in strict mode', async () => {
  for (const requireInline of [false, true]) {
    const base = setup({
      requireInline,
      request() {
        throw new Error('offline');
      },
    });
    const errors: unknown[] = [];
    await assert.rejects(base.client.preload(url), /offline/);
    await base.mount({ onLoadingError: (event: unknown) => errors.push(event) });
    if (requireInline) {
      assert.equal(errors.length, 1);
      assert.equal(base.props().source, undefined);
    } else {
      assert.deepEqual(base.props().source, { uri: url });
      assert.equal(errors.length, 0);
      const error = { nativeEvent: { url } };
      base.props().onLoadingError(error);
      assert.deepEqual(errors, [error]);
    }
    await base.close();
  }
});

test('display failure remounts a browser host with both original sources minus the marker', async () => {
  const base = setup({ requestHeader: { name: 'X-Variant', value: 'inline' } });
  base.runtime.display = async () => {
    throw Error('display failed');
  };
  const uri = url + '#saved';
  const headers = { 'X-Channel': 'blue', 'X-VaRIant': 'inline' };
  await base.mount({
    source: { uri, headers },
    newSource: {
      uri,
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
    },
  });
  assert.equal(base.requests.length, 1);
  assert.deepEqual(base.props().source, { uri, headers: { 'X-Channel': 'blue' } });
  assert.deepEqual(base.props().newSource, {
    uri,
    headers: [{ name: 'X-Channel', value: 'blue' }],
  });
  await base.close();
});

test('one failed startup removes the failed document and reopens the original URL', async () => {
  for (const callback of [
    'onLoadingFinish',
    'onLoadingError',
    'onRenderProcessGone',
    'onContentProcessDidTerminate',
  ]) {
    const base = setup();
    base.runtime.startupFailed = async () => true;
    const uri = url + '#section';
    const source = { uri };
    const props = { newSource: source, source };
    await base.mount(props);
    const host = base.ref.current;
    const retire = base.props()[callback];
    await act(async () => retire({ nativeEvent: { url: uri } }));
    await base.client.flush();
    assert.notEqual(base.ref.current, host);
    assert.equal(base.files.size, 0);
    assert.deepEqual(base.props().newSource, source);
    const browser = base.ref.current;
    await act(async () => retire({ nativeEvent: { url: uri } }));
    await base.change(props);
    assert.equal(base.ref.current, browser);
    assert.equal(base.requests.length, 1);
    await base.close();
  }
});

test('strict startup failure reports the error without opening an unsigned page', async () => {
  const base = setup({ requireInline: true });
  base.runtime.startupFailed = async () => true;
  const errors: unknown[] = [];
  await base.mount({ onLoadingError: (event: unknown) => errors.push(event) });
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  assert.equal(errors.length, 1);
  assert.equal(base.props().source, undefined);
  await base.close();
});

test('an old probe cannot navigate a new source, later navigations pass through', async () => {
  const late = deferred<boolean>();
  const base = setup();
  let probes = 0;
  base.runtime.startupFailed = () => {
    probes++;
    return late.promise;
  };
  const errors: unknown[] = [];
  const onLoadingError = (e: unknown) => errors.push(e);
  await base.mount({ onLoadingError });
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  assert.equal(probes, 1);
  const next = url + '&page=2';
  await base.change({ newSource: { uri: next }, onLoadingError });
  await act(async () => late.resolve(true));
  assert.equal(base.props().newSource, undefined);
  assert.deepEqual(
    base.displays.map((d) => d.url),
    [url, next],
  );
  const nav = { nativeEvent: { url: next + '&page=3' } };
  base.props().onLoadingStart(nav);
  base.props().onLoadingError(nav);
  assert.deepEqual(errors, [nav]);
  await base.close();
});

test('an inline page keeps its fragment and gets one delayed startup check', async () => {
  const base = setup();
  const uri = url + '#details';
  const probes: Array<[number, string]> = [];
  base.runtime.startupFailed = async (tag, display) => {
    probes.push([tag, display]);
    return false;
  };
  const loaded: unknown[] = [];
  await base.mount({
    newSource: { uri },
    onLoadingFinish: (event: unknown) => loaded.push(event),
  });
  assert.equal(base.requests[0]?.url, url);
  assert.equal(base.displays[0]?.url, uri);
  const event = { nativeEvent: { url: uri } };
  await act(async () => {
    base.props().onLoadingFinish(event);
    base.props().onLoadingFinish(event);
    assert.deepEqual(probes, []);
    assert.deepEqual(loaded, []);
  });
  assert.deepEqual(probes, [[17, uri]]);
  assert.deepEqual(loaded, [event]);
  await base.close();
});

test('an unavailable probe leaves a successfully loaded screen alone', async () => {
  const base = setup();
  base.runtime.startupFailed = async () => {
    throw new Error('cannot read the flag');
  };
  let finishes = 0;
  await base.mount({ onLoadingFinish: () => finishes++ });
  const host = base.ref.current;
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  assert.equal(finishes, 1);
  assert.equal(base.ref.current, host);
  assert.equal(base.props().source, undefined);
  await base.close();
});

test('startup failure keeps a newer release written by background refresh', async () => {
  const base = setup(
    { staleTimeMs: 0 },
    fakeRuntime((_url, headers) =>
      headers['if-none-match'] ? html('updated') : html('broken', { etag: '"first"' }),
    ),
  );
  base.runtime.startupFailed = async () => true;
  await base.client.preload(url);
  await base.mount();
  await base.client.flush();
  const displayed = base.displays[0]!;
  assert.equal(base.documents.get(displayed.id), 'broken');
  assert.equal([...base.files.values()][0]?.body, 'updated');
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  await base.client.flush();
  assert.deepEqual(base.props().source, { uri: url });
  assert.equal([...base.files.values()][0]?.body, 'updated');
  await base.close();
});

test('an invalidated download cannot trigger a second request if transport fails later', async () => {
  const pending = deferred<void>();
  const base = setup(
    {},
    fakeRuntime(async () => {
      await pending.promise;
      throw new Error('network went away');
    }),
  );
  const errors: unknown[] = [];
  await base.mount({ onLoadingError: (error: unknown) => errors.push(error) });
  assert.equal(base.requests.length, 1);
  await base.client.invalidate(url);
  await act(async () => pending.resolve());
  assert.equal(errors.length, 1);
  assert.equal(base.props().source, undefined);
  assert.equal(base.displays.length, 0);
  await base.close();
});

test('the host receives policy headers and no wire encoding for decoded HTML', async () => {
  const base = setup(
    {},
    fakeRuntime(() =>
      html('page', {
        'Content-Encoding': 'br',
        'Content-Length': '12',
        'Content-Security-Policy': "default-src 'self'",
        'Referrer-Policy': 'origin',
      }),
    ),
  );
  await base.mount();
  assert.deepEqual(base.displays[0]?.headers, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'self'",
    'referrer-policy': 'origin',
  });
  await base.close();
});

test('paint observation is opt-in and never delays onLoad or discloses document data', async (t) => {
  const idle = setup();
  const disabled = t.mock.method(idle.runtime, 'readFCP');
  const finish = { nativeEvent: { url } };
  await idle.mount();
  await act(async () => idle.props().onLoadingFinish(finish));
  await idle.close();
  assert.equal(disabled.mock.callCount(), 0);

  const samples: WebAppPerformance[] = [];
  const base = setup({
    onPerformance(sample) {
      samples.push(sample);
      throw new Error('observer');
    },
  });
  const pending = deferred<number>();
  const reads = t.mock.method(base.runtime, 'readFCP', () => pending.promise);
  let loads = 0;
  await base.client.preload(url);
  await base.mount({ onLoadingFinish: () => loads++ });
  await act(async () => base.props().onLoadingFinish(finish));
  assert.equal(loads, 1);
  assert.equal(samples.length, 0);
  await act(async () => base.props().onLoadingFinish(finish));
  pending.resolve(18.5);
  await act(async () => {});
  assert.equal(reads.mock.callCount(), 1);
  assert.equal(samples.length, 1);
  const { resolveMs, navigationMs, ...fields } = samples[0]!;
  assert(resolveMs >= 0 && navigationMs >= 0);
  assert.deepEqual(fields, {
    url,
    preloaded: true,
    fallback: false,
    source: 'memory',
    kind: 'inline',
    outcome: 'loaded',
    fcpMs: 18.5,
  });
  await base.close();
});

test('in-flight preload counts once, later ordinary hits do not, and stale probes cannot report', async () => {
  const samples: WebAppPerformance[] = [];
  const gate = deferred<WebAppResponse>();
  const base = setup(
    { onPerformance: (s) => samples.push(s) },
    fakeRuntime(() => gate.promise),
  );
  const preload = base.client.preload(url);
  await base.mount();
  gate.resolve(html());
  await act(async () => {
    await preload;
  });
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  assert.equal(samples[0]?.preloaded, true);
  assert.equal(samples[0]?.source, 'network');
  await base.close();
  await base.mount();
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  assert.equal(samples[1]?.preloaded, false);
  assert.equal(samples[1]?.source, 'memory');
  await base.close();

  const delayed = deferred<number>();
  base.runtime.readFCP = () => delayed.promise;
  await base.mount();
  await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
  await base.change({ newSource: { uri: url + '&new=1' } });
  delayed.resolve(400);
  await act(async () => {});
  assert.equal(samples.length, 2);
  await base.close();
});

test('a startup retry emits one final browser measurement and keeps ordinary events intact', async () => {
  const samples: WebAppPerformance[] = [];
  const base = setup({ onPerformance: (s) => samples.push(s) });
  base.runtime.startupFailed = async () => true;
  base.runtime.readFCP = async () => {
    throw new Error('unavailable');
  };
  const loads: unknown[] = [];
  await base.mount({ onLoadingFinish: (event: unknown) => loads.push(event) });
  const event = { nativeEvent: { url } };
  await act(async () => base.props().onLoadingFinish(event));
  assert.equal(samples.length, 0);
  assert.deepEqual(loads, []);
  assert.equal(base.props().newSource.uri, url);
  await act(async () => base.props().onLoadingFinish(event));
  assert.deepEqual(loads, [event]);
  assert.equal(samples.length, 1);
  assert.equal(samples[0]?.source, 'network');
  assert.equal(samples[0]?.fallback, true);
  assert.equal(samples[0]?.fcpMs, null);
  assert.equal(samples[0]?.outcome, 'loaded');
  await base.close();
});

test('hard-expired 503 uses the browser or reports a strict error without redisplaying expired HTML', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  for (const requireInline of [true, false]) {
    const samples: WebAppPerformance[] = [];
    let fail = false;
    const base = setup(
      { requireInline, maxAgeMs: 20, onPerformance: (s) => samples.push(s) },
      fakeRuntime(() => (fail ? { status: 503, headers: {} } : html())),
    );
    await base.client.preload(url);
    await base.client.flush();
    fail = true;
    t.mock.timers.tick(20);
    let errors = 0;
    await base.mount({ onLoadingError: () => errors++ });
    assert.equal(base.displays.length, 0);
    assert.equal(base.files.size, 1);
    if (requireInline) {
      assert.equal(errors, 1);
      assert.equal(base.props().newSource, undefined);
      assert.equal(samples[0]?.outcome, 'error');
    } else {
      assert.equal(base.props().newSource.uri, url);
      await act(async () => base.props().onLoadingFinish({ nativeEvent: { url } }));
      assert.equal(samples[0]?.outcome, 'loaded');
    }
    assert.equal(samples.length, 1);
    assert.equal(samples[0]?.fallback, !requireInline);
    assert.equal(samples[0]?.preloaded, false);
    await base.close();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createElement as h,
  createRef,
  forwardRef,
  useLayoutEffect,
  type ComponentType,
} from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { bindWebApp } from '../src/adapter';
import type { Runtime, WebAppResponse } from '../src/core/types';
import { defaults, deferred, fakeRuntime, html, url } from './runtime';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Simulate the process-wide reservation independently of the React tree. The
// native suites exercise locking, expiry, engine readiness and owner identity.
function reservations() {
  const listeners = new Set<(value: string) => void>();
  const notify = (value: string) => listeners.forEach((listener) => listener(value));
  let pending = '';
  let owner = '';
  const methods = {
    prewarmView(name: string) {
      if (name !== pending) owner = '';
      pending = name;
      notify(name);
      return true;
    },
    cancelViewWarmup(name: string) {
      if (name !== pending) return false;
      pending = owner = '';
      notify('');
      return true;
    },
    claimViewWarmup(name: string, token: string) {
      if (pending !== name || (owner && token !== owner)) return false;
      owner = token;
      return true;
    },
    releaseViewWarmup(token: string) {
      if (token !== owner) return false;
      owner = '';
      notify(pending);
      return true;
    },
    onWarmupChanged(listener: (value: string) => void) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  } satisfies Partial<Runtime>;
  return { methods, listeners, notify };
}

type Props = Record<string, unknown>;

function setup(name = 'orders', native: Partial<Runtime> = {}, fake = fakeRuntime()) {
  const lifetime = { mounts: 0, drops: 0 };
  const Host = forwardRef<unknown, Props>((props, ref) => {
    useLayoutEffect(() => {
      lifetime.mounts++;
      return () => {
        lifetime.drops++;
      };
    }, []);
    return h('RNCWebView', { ...props, ref });
  });
  const app = bindWebApp(
    { ...defaults, nativeConfig: { props: { extra: 42 } } },
    {
      runtime: Object.assign(fake.runtime, native),
      host: Host,
      parse: URL,
      tag: (node) => (node ? 12 : null),
    },
  );
  const ref = createRef<unknown>();
  let tree: ReactTestRenderer;
  async function render(active: boolean, overrides: Props = {}) {
    const config = app.slot(name, active);
    const Component = config.component as unknown as ComponentType<Props>;
    const element = h(Component, {
      source: { uri: url },
      newSource: { uri: url },
      ref,
      ...config.props,
      ...overrides,
    });
    await act(async () => {
      if (tree) tree.update(element);
      else tree = create(element, { createNodeMock: () => ({ tag: 12 }) });
    });
  }
  return {
    ...fake,
    app,
    ref,
    render,
    lifetime,
    host: () => tree.root.findAllByType(Host)[0],
    close: () => act(async () => tree.unmount()),
  };
}

test('native and JS warm the same blank host and only activation displays the document', async () => {
  const native = reservations();
  const s = setup('orders', native.methods);
  native.methods.prewarmView('orders');
  let starts = 0;
  const props = {
    messagingEnabled: true,
    injectedJavaScript: 'run()',
    injectedJavaScriptBeforeContentLoaded: 'init()',
    injectedJavaScriptObject: '{"value":42}',
    onMessage() {},
    onLoadingStart() {
      starts++;
    },
    onShouldStartLoadWithRequest() {},
  };
  await s.render(false, props);
  const blank = s.host()!;
  assert.equal(blank.props.extra, 42);
  assert.equal(blank.props.rnwaSlot, undefined);
  assert.equal(blank.props.pointerEvents, 'none');
  assert.equal(blank.props.accessibilityElementsHidden, true);
  assert.equal(blank.props.importantForAccessibility, 'no-hide-descendants');
  assert.equal(blank.props.messagingEnabled, true);
  for (const key of [
    'newSource',
    'source',
    ...Object.keys(props).filter((k) => k !== 'messagingEnabled'),
  ])
    assert.equal(blank.props[key], undefined, key);
  assert.equal(s.ref.current, null);
  await act(async () => {
    assert.equal(s.app.prewarm('orders'), true);
  });
  assert.ok(s.host() === blank, 'The warm host was replaced');
  assert.equal(s.requests.length, 0);
  assert.equal(s.displays.length, 0);
  await s.app.preload(url);
  assert.equal(s.displays.length, 0);
  const gone = blank.props.onRenderProcessGone;
  await s.render(true, props);
  assert.ok(s.host() === blank, 'The warm host was replaced');
  assert.deepEqual(s.ref.current, { tag: 12 });
  for (const [key, value] of Object.entries(props)) {
    if (key !== 'onLoadingStart') assert.equal(s.host()?.props[key], value);
  }
  s.host()?.props.onLoadingStart({ nativeEvent: { url: 'about:blank' } });
  s.host()?.props.onLoadingStart({ nativeEvent: { url } });
  assert.equal(starts, 1);
  assert.equal(s.app.cancelPrewarm('orders'), false);
  assert.equal(native.listeners.size, 0);
  await s.render(true, props);
  assert.equal(s.requests.length, 1);
  assert.equal(s.displays.length, 1);
  assert.deepEqual(s.lifetime, { mounts: 1, drops: 0 });
  await s.render(false, props);
  assert.ok(!s.host());
  assert.equal(s.ref.current, null);
  await act(async () => {
    s.app.prewarm('orders');
    gone();
  });
  assert.ok(s.host());
  assert.deepEqual(s.lifetime, { mounts: 2, drops: 1 });
  await s.close();
  assert.equal(native.listeners.size, 0);
});

test('a late signal cannot revive a cancelled or replaced slot, including across clients', async () => {
  const native = reservations();
  const a = setup('orders', native.methods);
  const b = setup('orders', native.methods);
  const c = setup('cart', native.methods);
  for (const s of [a, b, c]) await s.render(false);
  assert.ok(!a.host());
  await act(async () => {
    b.app.prewarm('orders');
  });
  assert.ok(a.host());
  assert.ok(!b.host());
  await a.close();
  assert.ok(b.host());
  await act(async () => {
    native.methods.prewarmView('cart');
    assert.equal(b.app.cancelPrewarm('orders'), false);
    native.notify('orders');
  });
  assert.ok(!b.host());
  assert.ok(c.host());
  await act(async () => {
    assert.equal(a.app.cancelPrewarm('cart'), true);
    native.notify('cart');
  });
  assert.ok(!c.host());
  await b.close();
  await c.close();
  assert.equal(native.listeners.size, 0);
});

test('losing a blank renderer releases it and opening creates a fresh view', async () => {
  for (const event of ['onRenderProcessGone', 'onContentProcessDidTerminate']) {
    const s = setup('orders', reservations().methods);
    s.app.prewarm('orders');
    await s.render(false, { [event]: () => assert.fail('blank renderer escaped') });
    await act(async () => {
      s.host()!.props[event]();
    });
    assert.ok(!s.host());
    assert.equal(s.requests.length, 0);
    await s.render(true);
    assert.deepEqual(s.lifetime, { mounts: 2, drops: 1 });
    assert.equal(s.displays.length, 1);
    await s.close();
  }
});

test('a changed destination or creation-time permission cannot inherit a standby view', async () => {
  for (const changed of [
    { newSource: { uri: url + '#changed' } },
    { limitsNavigationsToAppBoundDomains: true },
    { allowUniversalAccessFromFileURLs: false },
    { javaScriptEnabled: false },
    { sharedCookiesEnabled: true },
    { messagingEnabled: true },
  ]) {
    const s = setup('orders', reservations().methods);
    s.app.prewarm('orders');
    await s.render(false);
    await s.render(true, changed);
    assert.deepEqual(s.lifetime, { mounts: 2, drops: 1 });
    assert.equal(s.displays.length, 1);
    await s.close();
  }
});

test('a stale renderer exit cannot discard a new reservation at the same position', async () => {
  const s = setup('orders', reservations().methods);
  s.app.prewarm('orders');
  await s.render(false);
  const late = s.host()!.props.onRenderProcessGone;
  await act(async () => {
    s.app.cancelPrewarm('orders');
  });
  await act(async () => {
    s.app.prewarm('orders');
  });
  await act(async () => {
    late();
  });
  assert.ok(s.host());
  await s.render(true);
  assert.deepEqual(s.lifetime, { mounts: 2, drops: 1 });
  await s.close();
});

test('excluded sources stay unmounted until opened, then use ordinary navigation', async () => {
  for (const props of [
    { incognito: true },
    { newSource: { uri: url, method: 'POST', body: 'secret' } },
    { newSource: { uri: url, headers: { authorization: 'secret' } } },
    { newSource: { uri: 'https://elsewhere.example' } },
    { newSource: { html: 'manual' } },
  ]) {
    const s = setup('orders', reservations().methods);
    s.app.prewarm('orders');
    await s.render(false, props);
    assert.ok(!s.host());
    await s.render(true, props);
    assert.equal(s.requests.length, 0);
    assert.deepEqual(s.host()?.props.newSource, props.newSource ?? { uri: url });
    assert.equal(s.host()?.props.rnwaSlot, undefined);
    await s.close();
  }
});

test('closing during activation never displays a late result on the next blank view', async () => {
  const reply = deferred<WebAppResponse>();
  const s = setup(
    'orders',
    reservations().methods,
    fakeRuntime(() => reply.promise),
  );
  s.app.prewarm('orders');
  await s.render(false);
  await s.render(true);
  assert.equal(s.requests.length, 1);
  await s.render(false);
  await act(async () => {
    s.app.prewarm('orders');
    reply.resolve(html());
  });
  assert.ok(s.host());
  assert.equal(s.displays.length, 0);
  await s.render(true);
  assert.equal(s.displays.length, 1);
  await s.close();
});

test('missing warmup bindings leave cold navigation available and validate arguments', async () => {
  const s = setup();
  for (const name of ['', 'a/b', 'x'.repeat(129), 'orders\n']) {
    assert.throws(() => s.app.prewarm(name), /slot/);
    assert.throws(() => s.app.cancelPrewarm(name), /slot/);
    assert.throws(() => s.app.slot(name, false), /slot/);
  }
  assert.throws(() => s.app.slot('orders', undefined as never), /active/);
  assert.equal(s.app.prewarm('orders'), false);
  assert.equal(s.app.cancelPrewarm('orders'), false);
  await s.render(false);
  assert.ok(!s.host());
  await s.render(true);
  assert.equal(s.displays.length, 1);
  await s.close();
});

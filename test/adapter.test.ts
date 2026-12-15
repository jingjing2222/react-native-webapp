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

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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
  for (const address of ['about:blank', url, 'about:blank']) {
    base.props().onLoadingFinish({ nativeEvent: { url: address } });
  }
  assert.deepEqual(urls, [url]);
  await base.close();
});

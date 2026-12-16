// Copy into the disposable HelloWorld host, with the native "boot" reservation.
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { AppRegistry, findNodeHandle, Platform, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, replay } from './testConfig.json';

const NativeView = require('react-native-webview/src/RNCWebViewNativeComponent').default;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = (event, data) =>
  fetch(origin + '/report', {
    method: 'POST',
    body: JSON.stringify({ event, platform: Platform.OS, ...data }),
  });
const check = (condition, note) => {
  if (!condition) throw Error(note);
};
async function until(condition, note) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await delay(30);
  }
  throw Error(note);
}

let currentTag = null;
const MeasuredHost = forwardRef((props, forwarded) => {
  const view = useRef(null);
  useImperativeHandle(forwarded, () => view.current);
  useLayoutEffect(() => {
    currentTag = findNodeHandle(view.current);
    return () => {
      currentTag = null;
    };
  });
  return <NativeView {...props} ref={view} />;
});

async function run(show, ref) {
  const url = replay.origin + '/field/v1/shell/0/inline';
  const events = [];
  const metrics = [];
  const app = createWebApp({
    origins: [replay.origin],
    namespace: 'slot-' + Date.now(),
    staleTimeMs: 300_000,
    publicKey: replay.publicKey,
    requireInline: true,
    nativeConfig: { component: MeasuredHost },
    onEvent: (e) => events.push(e.type),
    onPerformance: (sample) => metrics.push(sample),
  });
  const open = async (mode, round) => {
    const name = mode === 'native' ? 'boot' : 'orders';
    const uri = url + '#' + mode + round;
    const messages = [];
    const loads = [];
    const item = { app, name, uri, messages, loads, active: false };
    const before = events.length;
    const count = metrics.length;
    const prep = Date.now();
    show(item);
    if (mode === 'js') {
      check(app.prewarm(name), 'JS warmup rejected');
      check(app.prewarm(name), 'Repeated warmup rejected');
    }
    if (mode === 'native') {
      await until(() => currentTag !== null, 'No host for native reservation');
      check(app.prewarm(name), 'Could not share reservation');
    }
    await delay(500);
    const original = currentTag;
    check((original != null) === (mode !== 'fresh'), 'Wrong idle host ' + mode);
    check(
      events.length === before &&
        !messages.length &&
        !loads.length &&
        metrics.length === count,
      'Hidden host started loading',
    );
    if (mode === 'native') {
      const seed = await app.preload(uri);
      check(
        seed.kind === 'inline' && seed.source === 'network',
        'Expected a single initial GET',
      );
      await app.flush();
    }
    const start = Date.now();
    show({ ...item, active: true });
    await until(
      () => messages.length && metrics.length > count,
      'Missing page or performance event',
    );
    const page = messages[0];
    const sample = metrics[count];
    const tapFcp = page.epoch + page.fcp - start;
    check(
      page.href === uri && page.requests === 0 && page.fcp > 0 && tapFcp > 0,
      'Invalid page ' + JSON.stringify(page),
    );
    check(
      sample.source === 'memory' && !sample.fallback && sample.outcome === 'loaded',
      'Expected native memory ' + JSON.stringify(sample),
    );
    check(
      currentTag !== null && (!original || currentTag === original),
      'Replaced native host',
    );
    ref.current.injectJavaScript(
      'window.ReactNativeWebView.postMessage(JSON.stringify({probe:window.__slotProbe,href:location.href,history:history.length}));true;',
    );
    await until(() => messages.length > 1, 'Ref stopped working');
    check(
      messages[1].probe === 1 && messages[1].href === uri,
      'Wrong injection ' + JSON.stringify(messages),
    );
    check(
      loads.length === 1 && loads[0] === uri,
      'Unexpected navigation ' + JSON.stringify(loads),
    );
    check(messages[1].history === 1, 'Unexpected history ' + JSON.stringify(messages[1]));
    check(!app.cancelPrewarm(name), 'Activation did not consume the reservation');
    await report('slot-paint', {
      mode,
      round,
      original,
      actual: currentTag,
      lead: start - prep,
      tapFcp,
      paint: page.fcp,
    });
    show(item);
    await until(() => currentTag === null, 'Closed page retained its WebView');
    show(null);
    await delay(55);
  };
  await open('native', -1);
  const idle = { app, name: 'orders', uri: url, messages: [], loads: [], active: false };
  show(idle);
  check(app.prewarm('orders'), 'Cannot warm');
  await until(() => currentTag !== null, 'No idle host');
  check(app.prewarm('cart'), 'Cannot replace');
  await until(() => currentTag === null, 'Previous reservation survived replacement');
  check(!app.cancelPrewarm('orders') && app.cancelPrewarm('cart'), 'Unexpected cancellation');
  check(app.prewarm('orders'), 'Cannot rewarm');
  await until(() => currentTag !== null, 'No host after replacement');
  check(app.cancelPrewarm('orders'), 'Cannot cancel');
  await until(() => currentTag === null, 'Cancellation retained blank host');
  show(null);
  await delay(55);
  for (let round = -1; round < 20; round++) {
    for (const mode of round % 2 ? ['js', 'fresh'] : ['fresh', 'js']) await open(mode, round);
  }
  check(
    events.filter((e) => e === 'stored').length === 1 && !events.includes('error'),
    'Unexpected writes or errors',
  );
  show(idle);
  check(app.prewarm('orders'), 'Cannot test expiry');
  await until(() => currentTag !== null, 'No host to expire');
  await report('slot-idle', { tag: currentTag });
  await delay(15_100);
  await until(() => currentTag === null, 'Expired host still mounted');
  check(
    !app.cancelPrewarm('orders') && !idle.loads.length && !idle.messages.length,
    'Expiry loaded the page',
  );
  show(null);
  await report('slot-passed', { screens: metrics.length });
}

function App() {
  const [item, show] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    run(show, ref).catch((e) =>
      report('slot-failed', { message: String(e), tag: currentTag }),
    );
  }, []);
  if (!item) return <Text>Checking WebView slots</Text>;
  return (
    <View
      style={{ flex: 1, opacity: item.active ? 1 : 0 }}
      pointerEvents={item.active ? 'auto' : 'none'}
    >
      <WebView
        ref={ref}
        nativeConfig={item.app.slot(item.name, item.active)}
        source={{ uri: item.uri }}
        injectedJavaScriptBeforeContentLoaded="window.__slotProbe=(window.__slotProbe||0)+1;true;"
        onLoad={(e) => item.loads.push(e.nativeEvent.url)}
        onMessage={(e) => item.messages.push(JSON.parse(e.nativeEvent.data))}
        onError={(e) => report('slot-error', { message: e.nativeEvent.description })}
      />
    </View>
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

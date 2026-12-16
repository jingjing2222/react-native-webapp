import React, { useEffect, useRef, useState } from 'react';
import { AppRegistry, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, publicKey, slots } from './testConfig.json';

const report = (event, data) => {
  const body = JSON.stringify({ event, data });
  console.log(body);
  fetch(origin + '/report', { method: 'POST', body }).catch(console.error);
};

const kv = new Map();
let writes = 0;
let sampleIndex = 0;
const storage = {
  getItem: async (key) => kv.get(key),
  setItem: async (key, value) => {
    writes++;
    kv.set(key, value);
  },
  removeItem: async (key) => kv.delete(key),
};
const native = createWebApp({
  origins: [origin],
  publicKey,
  storage,
  onPerformance(sample) {
    report('performance', sample);
    timings[sampleIndex++]?.resolve(sample);
  },
  onEvent: (event) =>
    report(event.type, event.type === 'error' ? String(event.error) : event),
});
const restored = native.extend({});
let failures = 0;
const failing = native.extend({
  onEvent(event) {
    if (event.type === 'error' && event.phase === 'display') failures++;
    report(event.type === 'error' ? 'recovery' : event.type, event);
  },
});
const url = origin + '/orders?item=42';
const plain = origin + '/web';
const rejected = origin + '/rejected';
const steps = [
  [native, url + '#first', 'inline'],
  [restored, url + '#restored', 'inline'],
  [native, plain, 'web'],
  [failing, origin + '/broken?item=42#retry', 'recovered'],
  [failing.extend({}), rejected, 'recovered'],
  [native, origin + '/shop/details/nested', 'split'],
];
const timings = steps.map(() => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
});
const sources = ['memory', 'storage', 'memory', 'network', 'storage', 'network'];

function App() {
  const [step, next] = useState(-1);
  const [opened, open] = useState(-1);
  const ref = useRef(null);
  useEffect(() => {
    if (!slots || !steps[step]) return;
    const [client] = steps[step];
    if (!client.prewarm('smoke')) report('failure', 'WebView warmup was rejected');
    const timer = setTimeout(() => open(step), 500);
    return () => {
      clearTimeout(timer);
      client.cancelPrewarm('smoke');
    };
  }, [step]);
  useEffect(() => {
    async function start() {
      report('start', true);
      const legacy = await native.preload(origin + '/legacy');
      if (legacy.kind !== 'passthrough' || kv.size !== 0)
        throw new Error('Expected browser handling for non-UTF-8 HTML');
      const ready = await native.preload(url);
      if (ready.kind !== 'inline') throw new Error('Expected inline preload');
      await native.flush();
      if (kv.size !== 1 || !/^[0-9a-f]{64}$/.test([...kv.values()][0]))
        throw new Error('Expected only a document digest in KV');
      next(0);
    }
    start().catch((e) => report('failure', String(e)));
  }, []);
  if (!steps[step]) return <Text>{step < 0 ? 'Preloading' : 'Done'}</Text>;
  const [client, uri, name] = steps[step];
  async function message({ nativeEvent }) {
    const data = JSON.parse(nativeEvent.data);
    report('message', data);
    if (data.ref === true) {
      const sample = await timings[step].promise;
      if (
        sample.source !== sources[step] ||
        sample.preloaded !== (step === 0 || step === 2) ||
        sample.fallback !== (name === 'recovered') ||
        sample.outcome !== 'loaded' ||
        sample.resolveMs < 0 ||
        sample.navigationMs < 0 ||
        sample.url !== uri.split('#')[0] ||
        !(sample.fcpMs === null || Number.isFinite(sample.fcpMs))
      )
        throw new Error('Unexpected performance sample: ' + JSON.stringify(sample));
      if (step === 0) {
        const validator = native.extend({ maxAgeMs: 1 });
        const refreshed = await validator.preload(url);
        await validator.flush();
        if (refreshed.source !== 'revalidated' || writes !== 1)
          throw new Error('Expected a metadata-only 304');
      }
      if (step === 1) await native.preload(plain);
      if (step === 2) {
        if (kv.size !== 1) throw new Error('Ordinary HTML was stored');
      }
      if (name === 'recovered') {
        await client.flush();
        if (kv.size !== 1 || failures !== step - 2)
          throw new Error('Expected one recovery per failed entry');
        if (step === 3) {
          await failing.preload(rejected);
          await failing.flush();
        }
      }
      if (name === 'split') report('passed', true);
      next(step + 1);
    } else {
      if (data.error) throw new Error(data.error);
      if (name === 'split') {
        if (
          data.name !== name ||
          data.url !== uri ||
          data.starts !== 1 ||
          data.color !== 'rgb(0, 0, 255)' ||
          data.entries.some((path) => path.includes('/assets/index-'))
        )
          throw new Error(
            'Expected one entry and a lazy React component with its stylesheet',
          );
      } else if (
        data.name !== name ||
        data.url !== uri ||
        data.base !== uri ||
        data.origin !== origin
      )
        throw new Error('Unexpected document URL, base or title');
      if (
        name !== 'split' &&
        (data.api.path !== '/api/probe' ||
          data.api.marker !== null ||
          data.allowed !== 'cross' ||
          data.blocked !== true)
      )
        throw new Error('Unexpected fetch origin or CORS result');
      ref.current.injectJavaScript(
        'window.ReactNativeWebView.postMessage(JSON.stringify({ref: true})); true;',
      );
    }
  }
  return (
    <View style={{ flex: 1 }}>
      <WebView
        ref={ref}
        source={{ uri }}
        nativeConfig={slots ? client.slot('smoke', opened === step) : client.nativeConfig}
        onMessage={(event) => message(event).catch((e) => report('failure', String(e)))}
        onLoad={(event) => {
          report('load', event.nativeEvent.url);
          if (name === 'split')
            timings[step].promise.then(() =>
              ref.current?.injectJavaScript('window.openDetails(); true;'),
            );
        }}
        onError={(event) => report('failure', event.nativeEvent.description)}
      />
    </View>
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

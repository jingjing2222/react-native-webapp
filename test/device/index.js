import React, { useEffect, useRef, useState } from 'react';
import { AppRegistry, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, publicKey } from './testConfig.json';

const report = (event, data) => {
  const body = JSON.stringify({ event, data });
  console.log(body);
  fetch(origin + '/report', { method: 'POST', body }).catch(console.error);
};

const kv = new Map();
const storage = {
  getItem: async (key) => kv.get(key),
  setItem: async (key, value) => kv.set(key, value),
  removeItem: async (key) => kv.delete(key),
};
const native = createWebApp({
  origins: [origin],
  publicKey,
  storage,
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
];

function App() {
  const [step, next] = useState(-1);
  const ref = useRef(null);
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
      if (step === 1) await native.preload(plain);
      if (step === 2) {
        if (kv.size !== 1) throw new Error('Ordinary HTML was stored');
      }
      if (step >= 3) {
        await client.flush();
        if (kv.size !== 1 || failures !== step - 2)
          throw new Error('Expected one recovery per failed entry');
        if (step === 3) {
          await failing.preload(rejected);
          await failing.flush();
        } else report('passed', true);
      }
      next(step + 1);
    } else {
      if (data.error) throw new Error(data.error);
      if (
        data.name !== name ||
        data.url !== uri ||
        data.base !== uri ||
        data.origin !== origin
      )
        throw new Error('Unexpected document URL, base or title');
      if (
        data.api.path !== '/api/probe' ||
        data.api.marker !== null ||
        data.allowed !== 'cross' ||
        data.blocked !== true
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
        nativeConfig={client.nativeConfig}
        onMessage={(event) => message(event).catch((e) => report('failure', String(e)))}
        onLoad={(event) => report('load', event.nativeEvent.url)}
        onError={(event) => report('failure', event.nativeEvent.description)}
      />
    </View>
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

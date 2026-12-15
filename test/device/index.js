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
const url = origin + '/orders?item=42';
const plain = origin + '/web';
const steps = [
  [native, url + '#first', 'inline'],
  [restored, url + '#restored', 'inline'],
  [native, plain, 'web'],
];

function App() {
  const [step, next] = useState(-1);
  const ref = useRef(null);
  useEffect(() => {
    async function start() {
      report('start', true);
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
        report('passed', true);
      }
      next(step + 1);
    } else {
      if (data.name !== name || data.url !== uri || data.base !== uri)
        throw new Error('Unexpected document URL, base or title');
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

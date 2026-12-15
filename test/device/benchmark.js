import React, { useEffect, useState } from 'react';
import { AppRegistry, Text } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, publicKey, live } from './testConfig.json';

// Mount a fresh WebView each time. Keep prior script execution out of the preload window.
const kv = new Map();
const storage = {
  getItem: (key) => kv.get(key),
  setItem: (key, value) => kv.set(key, value),
  removeItem: (key) => kv.delete(key),
};
const report = (event, data) =>
  fetch(origin + '/report', { method: 'POST', body: JSON.stringify({ event, data }) });
const sizes = [0, 64, 256, 1024];
const modes = ['network', 'memory', 'storage'];
const jobs = [];
for (let round = 0; round <= 8; round++) {
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[(i + round) % sizes.length];
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(round + i + j) % modes.length];
      jobs.push({ size, mode, round });
    }
  }
}
let cancelled = false;
function fail(reason) {
  if (!cancelled) void report('failure', String(reason));
  cancelled = true;
}

function App() {
  const [screen, setScreen] = useState(null);
  useEffect(() => {
    async function start() {
      await report('start', jobs.length);
      if (live) {
        const client = createWebApp({
          origins: [live.origin],
          publicKey: live.publicKey,
          requireInline: true,
        });
        await client.preload(live.origin + '/');
        setScreen({
          client,
          uri: live.origin + '/',
          current: 'live',
          started: performance.now(),
        });
      } else await advance();
    }
    start().catch(fail);
  }, []);

  async function advance() {
    if (cancelled) return;
    setScreen(null);
    const current = jobs.shift();
    if (!current) {
      await report('passed', true);
      return;
    }
    const uri = origin + '/bench/' + current.size;
    const options = {
      origins: [origin],
      publicKey,
      requireInline: true,
      staleTimeMs: 3600000,
    };
    const client = createWebApp(
      current.mode === 'network' ? options : { ...options, storage },
    );
    if (current.mode !== 'network') {
      await client.preload(uri);
      await client.flush();
    }
    const chosen = current.mode === 'storage' ? client.extend({}) : client;
    requestAnimationFrame(() =>
      setScreen({ client: chosen, uri, current, started: performance.now() }),
    );
  }
  if (!screen) return <Text>Preparing</Text>;
  const { client, uri, current, started } = screen;
  let sent = false;
  async function record({ nativeEvent }) {
    const elapsed = performance.now() - started;
    const message = JSON.parse(nativeEvent.data);
    if (sent || message.type !== 'webapp:paint') return;
    sent = true;
    // Android's WebMessageListener reports the origin. WebKit can supply the full URL.
    if (
      !message.inline ||
      (nativeEvent.url !== uri && nativeEvent.url !== uri.split('/').slice(0, 3).join('/'))
    ) {
      throw new Error('Unexpected document');
    }
    await report(current === 'live' ? 'public' : 'sample', {
      ...(current === 'live' ? {} : current),
      elapsed,
      fcp: message.fcp,
    });
    await advance();
  }
  return (
    <WebView
      key={started}
      nativeConfig={client.nativeConfig}
      source={{ uri }}
      onMessage={(event) => record(event).catch(fail)}
      onError={(event) => fail(event.nativeEvent.description)}
    />
  );
}

AppRegistry.registerComponent('HelloWorld', () => App);

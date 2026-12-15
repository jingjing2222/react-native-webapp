// Copy into an isolated React Native release app. Only the local controller receives results.
import React, { useEffect, useState } from 'react';
import { AppRegistry, Text } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import config from './testConfig.json';
const { origin } = config;

const report = (event, data) =>
  fetch(origin + '/report', { method: 'POST', body: JSON.stringify({ event, data }) });
let serial = 0;
const probeScript = `
(function ready() {
  const root = document.getElementById('root');
  if (!root || !root.textContent.includes('Studio collection')) return setTimeout(ready, 20);
  window.ReactNativeWebView.postMessage(JSON.stringify({painted:true,href:location.href,base:document.baseURI}));
})();
true;`;

async function run(present) {
  const plan = await (await fetch(origin + '/plan', { cache: 'no-store' })).json();
  await report('start', { name: plan.name, blocks: plan.blocks.length });
  const isProbe = plan.name === 'cache';
  const live =
    plan.name === 'paced' || isProbe ? (config.replay ?? config.live) : config.live;
  const options = {
    origins: [live.origin],
    publicKey: live.publicKey,
    requireInline: true,
    staleTimeMs: 3600000,
    timeoutMs: 25000,
  };
  for (const block of plan.blocks) {
    const { path, token, modes, ...labels } = block;
    const url = live.origin + path;
    const namespace = 'field-' + plan.name + '-' + token;
    for (const mode of modes) {
      const isWeb = mode === 'web' || mode === 'webWarm';
      const fresh = mode === 'update' || mode === 'preload';
      // The URL fragment never reaches the HTML server. Only the asset cache key changes.
      const uri =
        url + '#' + token + (mode === 'preload' ? 'p' : mode === 'evicted' ? 'e' : 'a');
      let source,
        preparation = 0,
        stored = false,
        error;
      const client = isWeb
        ? null
        : createWebApp({
            ...options,
            namespace: namespace + (fresh ? mode : ''),
            onEvent(e) {
              if (e.type === 'stored') stored = true;
              if (e.type === 'error') {
                if (isProbe && e.phase === 'storage')
                  void report('recovered', String(e.error));
                else error = e.phase + ' ' + String(e.error);
              }
              if (e.type === 'resolved') source = e.result.source;
            },
          });
      if (plan.probe === 'seed') await client.invalidate(uri);
      if (mode === 'preload') {
        const start = performance.now();
        const result = await client.preload(uri);
        preparation = performance.now() - start;
        if (result.source !== 'network') throw Error('Expected a fresh preload');
        await client.flush();
      }
      const started = performance.now(),
        wall = Date.now();
      const data = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error('Timed out ' + uri + ' ' + mode + ' ' + error)),
          35000,
        );
        present({
          id: ++serial,
          probe: isProbe,
          uri,
          client,
          finish(message) {
            const elapsed = performance.now() - started;
            try {
              const result = JSON.parse(message);
              if (isProbe && !result.painted) return;
              clearTimeout(timer);
              if (isProbe) {
                if (result.href !== uri || result.base !== uri)
                  throw Error('URL or base mismatch');
                resolve({ painted: true, elapsed });
                return;
              }
              if (result.error || result.href !== uri)
                throw Error(result.error || 'Unexpected URL ' + result.href);
              const offset = result.epoch - wall;
              const fcp = offset + result.fcp;
              const ready = offset + result.ready;
              if (
                !Number.isFinite(fcp) ||
                fcp <= 0 ||
                !Number.isFinite(ready) ||
                ready > elapsed + 35 ||
                fcp > elapsed + 35
              ) {
                throw Error(
                  'Timing mismatch ' + JSON.stringify({ fcp, ready, elapsed, offset }),
                );
              }
              const { href, epoch, ...page } = result;
              resolve({
                ...page,
                elapsed,
                offset,
                tapFcp: fcp,
                tapReady: Math.max(fcp, ready),
              });
            } catch (e) {
              reject(e);
            }
          },
          fail(reason) {
            clearTimeout(timer);
            reject(Error(uri + ' ' + reason));
          },
        });
      });
      present(null);
      await client?.flush();
      if (error) throw Error(error);
      const expected =
        mode === 'preload'
          ? 'memory'
          : mode === 'return' || mode === 'evicted'
            ? 'storage'
            : 'network';
      if (!isWeb && (source !== expected || (source !== 'storage' && !stored)))
        throw Error('Unexpected source ' + source + ' ' + uri + ' ' + mode);
      await report('sample', {
        ...labels,
        mode,
        token,
        source: source || 'browser',
        preparation,
        ...data,
      });
      if (!isProbe && fresh) await client?.invalidate(uri);
    }
    if (!isProbe) await createWebApp({ ...options, namespace }).invalidate(url);
  }
  await report('passed', plan.name);
}

function App() {
  const [screen, show] = useState(null);
  useEffect(() => {
    run(show).catch((e) => report('failure', String(e)));
  }, []);
  if (!screen) return <Text>Measuring</Text>;
  return (
    <WebView
      key={screen.id}
      nativeConfig={screen.client?.nativeConfig}
      source={{ uri: screen.uri }}
      cacheEnabled={true}
      injectedJavaScript={screen.probe ? probeScript : undefined}
      onMessage={(e) => screen.finish(e.nativeEvent.data)}
      onError={(e) => screen.fail(e.nativeEvent.description)}
      onHttpError={(e) => screen.fail('HTTP ' + e.nativeEvent.statusCode)}
    />
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

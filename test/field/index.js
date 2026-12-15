// Copy into an isolated React Native release app. Only the local controller receives results.
import React, { useEffect, useState } from 'react';
import { AppRegistry, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, live } from './testConfig.json';

const report = (event, data) =>
  fetch(origin + '/report', { method: 'POST', body: JSON.stringify({ event, data }) });
let serial = 0;

async function run(present) {
  const plan = await (await fetch(origin + '/plan', { cache: 'no-store' })).json();
  await report('start', { name: plan.name, blocks: plan.blocks.length });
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
        storageMs = 0,
        recordChars = 0,
        preparation = 0,
        stored = false,
        error;
      const client = isWeb
        ? null
        : createWebApp({
            ...options,
            namespace: namespace + (fresh ? mode : ''),
            storage: {
              async getItem(key) {
                const start = performance.now();
                const value = await AsyncStorage.getItem(key);
                storageMs = performance.now() - start;
                if (value) recordChars = value.length;
                return value;
              },
              async setItem(key, value) {
                await AsyncStorage.setItem(key, value);
                recordChars = value.length;
                stored = true;
              },
              removeItem: (key) => AsyncStorage.removeItem(key),
            },
            onEvent(e) {
              if (e.type === 'error') error = e.phase + ' ' + String(e.error);
              if (e.type === 'resolved') source = e.result.source;
            },
          });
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
          uri,
          client,
          finish(message) {
            const elapsed = performance.now() - started;
            clearTimeout(timer);
            try {
              const result = JSON.parse(message);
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
        storageMs,
        recordChars,
        preparation,
        ...data,
      });
      if (fresh || mode === modes[modes.length - 1]) await client?.invalidate(uri);
    }
    await createWebApp({ ...options, storage: AsyncStorage, namespace }).invalidate(url);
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
      onMessage={(e) => screen.finish(e.nativeEvent.data)}
      onError={(e) => screen.fail(e.nativeEvent.description)}
      onHttpError={(e) => screen.fail('HTTP ' + e.nativeEvent.statusCode)}
    />
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

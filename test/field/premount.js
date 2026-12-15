// Copy this file to the disposable RN app as index.js. This gate exists only in
// the experiment. No page receives bytes or executes before the simulated tap.
import React, { useEffect, useState } from 'react';
import { AppRegistry, Text, findNodeHandle } from 'react-native';
import WebView from 'react-native-webview';
import { URL } from 'react-native-url-polyfill';
import { bindWebApp } from './node_modules/react-native-webapp/src/adapter';
import Native from './node_modules/react-native-webapp/src/specs/NativeWebApp';
import { origin, replay } from './testConfig.json';

const host = require('react-native-webview/src/RNCWebViewNativeComponent').default;
const report = (event, data) =>
  fetch(origin + '/report', { method: 'POST', body: JSON.stringify({ event, data }) });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const leadMs = 500;
const rounds = 20;
const screens = ['/field/v1/shell/0/inline', '/field/v1/script/512/inline'];

async function run(show) {
  let current;
  const runtime = new Proxy(
    {},
    {
      get(_, key) {
        if (key !== 'display') return Native[key];
        return async (...args) => {
          const trial = current;
          trial.waiting = performance.now();
          await trial.gate;
          trial.dispatched = performance.now();
          return Native.display(...args);
        };
      },
    },
  );
  const client = bindWebApp(
    {
      origins: [replay.origin],
      publicKey: replay.publicKey,
      requireInline: true,
      staleTimeMs: 3600000,
      namespace: 'host-test-' + Date.now(),
      onEvent(event) {
        if (event.type === 'error') throwIntoTrial(event.error);
        if (event.type === 'resolved' && current) current.source = event.result.source;
      },
    },
    { runtime, parse: URL, host, tag: findNodeHandle },
  );

  function throwIntoTrial(reason) {
    if (current) current.fail(reason);
  }
  await report('start', { rounds, leadMs, screens });
  for (const path of screens) {
    const result = await client.preload(replay.origin + path);
    if (result.kind !== 'inline') throw Error('Preload failed');
  }
  await client.flush();
  let serial = 0;
  for (let round = -1; round < rounds; round++) {
    for (const path of round % 2 ? [...screens].reverse() : screens) {
      const modes = ['fresh', 'premounted'];
      if ((round + screens.indexOf(path)) % 2) modes.reverse();
      for (const mode of modes) {
        const id = ++serial;
        const uri = replay.origin + path + '#trial' + id;
        let release;
        const gate = new Promise((resolve) => {
          release = resolve;
        });
        const data = await new Promise((resolve, reject) => {
          let start, wall, mounted;
          const timer = setTimeout(() => reject(Error('Timed out ' + uri)), 12000);
          const trial = (current = {
            id,
            uri,
            client,
            gate,
            fail(reason) {
              clearTimeout(timer);
              reject(Error(uri + ' ' + reason));
            },
            finish(message) {
              const elapsed = performance.now() - start;
              clearTimeout(timer);
              try {
                const page = JSON.parse(message);
                const offset = page.epoch - wall;
                const tapFcp = offset + page.fcp;
                const dispatch = trial.dispatched - start;
                const lead = start - mounted;
                const wait = start - trial.waiting;
                if (
                  page.error ||
                  page.href !== uri ||
                  page.requests !== 0 ||
                  trial.source !== 'memory' ||
                  !(dispatch >= 0) ||
                  !(tapFcp > 0 && tapFcp <= elapsed + 35) ||
                  (mode === 'premounted' && !(wait > 0))
                ) {
                  throw Error(
                    'Invalid trial ' +
                      JSON.stringify({
                        page,
                        mode,
                        dispatch,
                        wait,
                        tapFcp,
                        elapsed,
                        source: trial.source,
                      }),
                  );
                }
                resolve({
                  round,
                  path,
                  mode,
                  lead,
                  wait,
                  dispatch,
                  offset,
                  fcp: page.fcp,
                  tapFcp,
                  elapsed,
                });
              } catch (error) {
                reject(error);
              }
            },
          });
          if (mode === 'premounted') {
            mounted = performance.now();
            show(trial);
          }
          setTimeout(() => {
            start = performance.now();
            wall = Date.now();
            if (mode === 'fresh') {
              mounted = start;
              show(trial);
            }
            release();
          }, leadMs);
        });
        current = null;
        show(null);
        await report('sample', data);
        await delay(60);
      }
    }
  }
  for (const path of screens) await client.invalidate(replay.origin + path);
  await report('passed', 'premount');
}

function App() {
  const [screen, show] = useState(null);
  useEffect(() => {
    run(show).catch((e) => report('failure', String(e)));
  }, []);
  if (!screen) return <Text>Preparing</Text>;
  return (
    <WebView
      key={screen.id}
      source={{ uri: screen.uri }}
      nativeConfig={screen.client.nativeConfig}
      onMessage={(e) => screen.finish(e.nativeEvent.data)}
      onError={(e) => screen.fail(e.nativeEvent.description)}
      onHttpError={(e) => screen.fail('HTTP ' + e.nativeEvent.statusCode)}
    />
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

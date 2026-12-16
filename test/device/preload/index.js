import React, { useState, useEffect } from 'react';
import { AppRegistry, Platform, Text } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';
import { origin, publicKey } from './preloadConfig.json';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const probe = `
  (() => {
    let ticks=0;
    function check(){
      const paint=performance.getEntriesByName('first-contentful-paint','paint')[0];
      if(paint && document.querySelector('h1')?.textContent==='Inline budget'){
        window.ReactNativeWebView.postMessage(JSON.stringify({event:'first-paint',epoch:performance.timeOrigin,paint:paint.startTime,href:location.href}));
      } else if(++ticks<700)setTimeout(check,10);
    }
    check();
  })();true;
`;

async function run({ trial, started }, show) {
  const mode = trial.split('-')[0];
  const path = (name) => origin + '/' + name + '?run=' + trial;
  const uri = path('start');
  const status = async () => (await fetch(path('status'))).json();
  const result = async (data) =>
    fetch(path('result'), {
      method: 'POST',
      body: JSON.stringify({ os: Platform.OS, ...data }),
    });
  const check = (condition, reason) => {
    if (!condition) throw Error(reason);
  };
  const expectCancel = (promise) =>
    promise.then(
      () => {
        throw Error('cancellation missed');
      },
      (error) => check(error.name === 'AbortError', String(error)),
    );
  try {
    const entered = Date.now();
    let sample,
      arrived,
      notify = () => {};
    const failures = [];
    const verified = [];
    const app = createWebApp({
      origins: [origin],
      publicKey,
      requireInline: true,
      verify(document) {
        verified.push(document.sha256);
        return true;
      },
      onPerformance(value) {
        sample = value;
        notify();
      },
      onEvent(event) {
        if (event.type === 'error') failures.push(String(event.error));
      },
    });
    const extra = [];
    const background = [];
    if (mode === 'promote' || mode === 'priority') {
      for (const name of ['a', 'b']) background.push(expectCancel(app.preload(path(name))));
      for (let i = 0; i < 60 && (await status()).length < 2; i++) await pause(20);
      check((await status()).length === 2, 'expected two running jobs');
      if (mode === 'promote') extra.push(app.preload(uri));
      const queued = expectCancel(app.preload(path('cancelled')));
      await pause(40);
      check(await app.cancelPreload(path('cancelled')), 'queued job was not cancelled');
      await queued;
    }
    if (mode === 'js' || mode === 'shared') extra.push(app.preload(uri + '#js'));
    if (mode === 'shared') {
      const client = app.extend({});
      const cancelled = expectCancel(client.preload(uri));
      extra.push(app.extend({}).preload(uri + '#another'));
      await pause(80);
      check(await client.cancelPreload(uri), 'unable to detach subscriber');
      await cancelled;
      const active = await status();
      check(active.length === 1 && !active[0].end, 'expected one active shared GET');
    }
    if (mode === 'ready') {
      await pause(650);
      const ready = await status();
      check(ready.length === 1 && ready[0].end, 'expected one completed native GET');
    }
    const mounted = Date.now();
    const page = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('missing performance or paint')), 12000);
      let paint;
      notify = () => {
        if (!paint || !sample) return;
        clearTimeout(timer);
        resolve(paint);
      };
      show({
        app,
        uri: uri + '#screen',
        report(message) {
          const report = JSON.parse(message);
          if (report.event !== 'first-paint') return;
          arrived = Date.now();
          paint = report;
          notify();
        },
        reject,
      });
    });
    if (background.length) {
      for (const name of ['a', 'b'])
        check(await app.cancelPreload(path(name)), 'running job finished before screen');
      await Promise.all(background);
      await pause(75);
    }
    await Promise.all(extra);
    const rows = await status();
    const starts = rows.filter((r) => r.pathname === '/start');
    check(
      starts.length === 1 && starts[0].marked && starts[0].end,
      'expected exactly one completed marked GET',
    );
    check(rows.length === (background.length ? 3 : 1), 'unexpected background GET');
    if (background.length)
      check(
        rows.filter((r) => r.aborted).length === 2,
        'cancellation did not close HTTP requests',
      );
    check(page.href === uri + '#screen', 'original URL lost');
    check(
      sample.kind === 'inline' && sample.outcome === 'loaded' && !sample.fallback,
      'unexpected WebView outcome',
    );
    check(
      sample.preloaded === !['demand', 'priority'].includes(mode),
      'unexpected preload flag',
    );
    await app.flush();
    const restored = await app.extend({}).preload(uri);
    check(restored.source === 'storage', 'signed entry not persisted');
    check(
      new Set(verified).size === 1 && verified.length === (mode === 'shared' ? 3 : 2),
      'clients did not verify the same document',
    );
    await app.invalidate(uri);
    check(!failures.length, JSON.stringify(failures));
    const fcp = page.epoch + page.paint;
    check(fcp >= mounted - 1 && fcp <= arrived + 30, 'inconsistent paint timestamp');
    await result({
      ok: true,
      started,
      entered,
      mounted,
      arrived,
      launchMs: fcp - started,
      mountMs: fcp - mounted,
      paint: page.paint,
      sample,
    });
  } catch (error) {
    await result({ ok: false, error: String(error) });
  }
}

function App(props) {
  const [screen, show] = useState(null);
  useEffect(() => {
    void run(props, show);
  }, []);
  if (!screen) return <Text>Starting</Text>;
  return (
    <WebView
      source={{ uri: screen.uri }}
      nativeConfig={screen.app.nativeConfig}
      injectedJavaScript={probe}
      onMessage={(event) => screen.report(event.nativeEvent.data)}
      onError={(event) => screen.reject(Error(event.nativeEvent.description))}
    />
  );
}
AppRegistry.registerComponent('HelloWorld', () => App);

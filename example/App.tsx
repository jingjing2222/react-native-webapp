import React, { useRef } from 'react';
import { Button, SafeAreaView } from 'react-native';
import { origin, publicKey } from './deployment';
import WebView, { type WebViewProps } from 'react-native-webview';
import { createWebApp } from '../src';

const uri = origin + '/';
export const webApp = createWebApp({
  origins: [origin],
  publicKey,
  requireInline: true,
  shouldHandle: (url) => url === uri,
  onEvent: (event) => {
    if (event.type === 'error') console.warn(event.phase, event.error);
  },
});

export function prepareCalculator() {
  return webApp.preload(uri);
}

export default function App() {
  const view = useRef<WebView<WebViewProps>>(null);
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <WebView
        ref={view}
        source={{ uri }}
        nativeConfig={webApp.nativeConfig}
        onShouldStartLoadWithRequest={(request) =>
          request.url === uri || request.url === 'about:blank'
        }
        onMessage={(event) => console.log(event.nativeEvent.data)}
      />
      <Button
        title="Scroll to top"
        onPress={() => view.current?.injectJavaScript('window.scrollTo(0,0);true;')}
      />
    </SafeAreaView>
  );
}

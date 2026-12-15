import React, { useRef } from 'react';
import { Button, SafeAreaView } from 'react-native';
import WebView from 'react-native-webview';
import { createWebApp, type Storage } from '../src';

// Pass AsyncStorage directly, or adapt an MMKV instance with createMMKVStorage.
// This example intentionally keeps the store in memory.
const map = new Map<string, string>();
const storage: Storage = {
  getItem: (key) => map.get(key),
  setItem: (key, value) => map.set(key, value),
  removeItem: (key) => map.delete(key),
};

const origin = 'https://webapp.jingjing2222.com';
const uri = origin + '/';
export const webApp = createWebApp({
  origins: [origin],
  storage,
  publicKey:
    'BJq4MbIDW7pHQL6ueJnUNJdW4PIMIBnnPHi1hJglNOKyOx0GvJjoZ+3SfXXzUzAQ7x7ZuoQN1PDDOshFgQJ17yo=',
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
  const view = useRef<WebView<object>>(null);
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <WebView<object>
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

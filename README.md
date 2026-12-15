# react-native-webapp

Preload a URL for [react-native-webview](https://github.com/react-native-webview/react-native-webview) on iOS and Android. Keep your existing WebView and pass the client's `nativeConfig`. A compatible server returns a single HTML document with the initial JavaScript and CSS. Bring a synchronous or asynchronous string store to reuse it between launches.

[Live demo](https://webapp.jingjing2222.com/) · [Source preview](https://github.com/jingjing2222/react-native-webapp/tree/feat/webapp-native-config) · [Pull requests](https://github.com/jingjing2222/react-native-webapp/pulls) · [MIT](./LICENSE)

```tsx
const uri = 'https://shop.example/orders';
const app = createWebApp({ origins: ['https://shop.example'] });

export const prepareOrders = () => app.preload(uri);

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

The preview is available from source. There is no npm release yet. The [bundle measurements](https://github.com/jingjing2222/react-native-webapp/blob/feat/webapp-native-config/docs/budget.md) explain which assets to inline and which to request separately.

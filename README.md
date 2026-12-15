# react-native-webapp

Preload an HTTPS URL and keep your existing [React Native WebView](https://github.com/react-native-webview/react-native-webview). A compatible server returns the first screen as a single HTML document. iOS and Android can verify and display it from memory or the app's cache directory. The HTML stays native on the default path.

[Implementation and setup](https://github.com/jingjing2222/react-native-webapp/tree/feat/webapp-native-config) · [Pull request #1](https://github.com/jingjing2222/react-native-webapp/pull/1) · [Live demo](https://webapp.jingjing2222.com/) · [한국어](https://github.com/jingjing2222/react-native-webapp/blob/feat/webapp-native-config/docs/ko.md) · [MIT](./LICENSE)

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({ origins: ['https://shop.example'] });

export const prepareOrders = () => app.preload(uri);

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

This is a source preview in the implementation branch. There is no npm release yet. See the [architecture](https://github.com/jingjing2222/react-native-webapp/blob/feat/webapp-native-config/docs/architecture.md) for request handling, signature verification and cache lifetime. The [size guide](https://github.com/jingjing2222/react-native-webapp/blob/feat/webapp-native-config/docs/budget.md) compares first visits, completed preloads, native file restores and document updates.

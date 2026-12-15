import { findNodeHandle, Platform } from 'react-native';
import { URL } from 'react-native-url-polyfill';
import { bindWebApp, type WebApp, type WebAppOptions } from './adapter';
import NativeWebApp from './specs/NativeWebApp';

export type { NativeConfig, WebApp, WebAppOptions } from './adapter';
export type { WebAppPerformance } from './core/performance';
export type {
  Header,
  Headers,
  InlineDocument,
  MaybePromise,
  PreloadResult,
  Storage,
  WebAppEvent,
  WebAppRequest,
  WebAppResponse,
} from './core/types';
export { createMMKVStorage } from './core/storage';

export function createWebApp(options: WebAppOptions): WebApp {
  if (Platform.OS === 'android' && Number(Platform.Version) < 26) {
    throw new Error('RNWebApp requires Android 8 or later.');
  }
  if (!NativeWebApp) {
    throw new Error(
      'RNWebApp was not linked. Install the native module and rebuild the iOS or Android app.',
    );
  }
  return bindWebApp(options, {
    runtime: NativeWebApp,
    parse: URL,
    // Use the same Metro source module as the public WebView. Registering a
    // second RNCWebView host would conflict with the existing Fabric component.
    host:
      options.nativeConfig?.component ??
      require('react-native-webview/src/RNCWebViewNativeComponent').default,
    tag: (instance) =>
      findNodeHandle(instance as Parameters<typeof findNodeHandle>[0]) ?? null,
  });
}

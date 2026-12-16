# Load an HTTPS screen

[Docs](./README.md) · [API reference](./api.md) · [Server setup](./build.md)

A screen is identified by its public URL. Keep one client outside your React component. Use the same instance to request a preload and render the WebView.

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const origin = 'https://shop.example';
const url = origin + '/orders?tab=open';
const app = createWebApp({
  origins: [origin],
  shouldHandle: (candidate) => candidate === url,
  onEvent(event) {
    if (event.type === 'error') console.warn(event.phase, event.error);
  },
});

export function onOrdersPressIn() {
  void app.preload(url).catch(() => {
    // Speculation failed. Opening the screen can still make its own request.
  });
}

export function Orders() {
  return <WebView nativeConfig={app.nativeConfig} source={{ uri: url + '#today' }} />;
}
```

Preloading prepares a document. A user can open the screen while that request is still in flight. The WebView mounts at screen entry and the page runs then. The [host experiment](./premount.md) measures what happens if the owner of the WebView mounts it earlier.

When the host already knows a public destination at launch, [start the same request in Kotlin or Swift](./native-preload.md). The WebView can join it without an RN `preload` call. Use `app.cancelPreload(url)` to withdraw a speculative JS request if the user changes direction.

## Which requests are eligible?

- Register exact HTTPS origins and restrict `shouldHandle` to public document routes. The callback receives the canonical URL with the query and without the hash.
- `source={{ uri }}` is the [React Native WebView URL form](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md#source). Static `html`, requests with bodies, non-GET methods, incognito mode, basic authentication and credential headers bypass this loader.
- A native GET carries public headers and the format marker. It does not share the browser cookie jar. Use ordinary WebView navigation for login, cookie-dependent documents and redirects. Exclude sensitive routes up front.
- For eligible, ordinary public HTML the same response can be displayed directly without a second GET. Redirects, stateful responses and unsupported content can require a browser request. The native client checks the declared charset before reading a body. Ordinary HTML with a non-UTF-8 charset goes to the browser. Marked inline HTML must be UTF-8.

## Page requests

With the URL above, Android substitutes the main response during `loadUrl`. iOS supplies a simulated response to WKWebView under the same HTTPS request. The URL, query, fragment and origin survive memory and file hits. Relative references use the page's base URL. In a document without a `<base>` element, the results are as follows.

| In the page                                | Result                                               |
| ------------------------------------------ | ---------------------------------------------------- |
| `location.href` and `document.baseURI`     | `https://shop.example/orders?tab=open#today`         |
| `location.origin`                          | `https://shop.example`                               |
| `fetch('/api/orders')`                     | Same-origin GET to `https://shop.example/api/orders` |
| `fetch('./details')`                       | Resolves to `https://shop.example/details`           |
| `fetch('https://api.shop.example/orders')` | Different host. The API must permit the web origin.  |

The browser owns `fetch`, XHR, session cookies, links and subresources. The initial format header stays on the document request. A `request` override changes only the document transport. The SDK installs no fetch bridge and leaves browser request APIs intact.

A change in scheme, host or port changes the [origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy). Serve APIs on that origin or [configure CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) on the API. Page CSP can also restrict connections. A cache namespace does not isolate web cookies or localStorage.

## Startup recovery

A failed inline startup gets **one ordinary WebView navigation** to the original source URL. The adapter replaces the failed host to avoid same-URL suppression. It preserves the path, query, fragment and caller-supplied source headers except the format marker. Client-only `headers` and the custom document transport are absent. Browser cookies and normal navigation policy apply.

| Situation                                                       | Default behavior                                                                                          |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A speculative preload fails                                     | Its promise rejects. No view is created.                                                                  |
| Mounted document request throws or native display fails         | Open the original URL directly. The internal error is visible via `onEvent`.                              |
| Inline navigation fails or its web process exits during startup | Discard the matching document if still current and open the original URL directly.                        |
| The generated inline script reports an uncaught startup failure | Discard that entry and open the original URL directly. The web version should have a working entry.       |
| The ordinary navigation fails                                   | Forward normal WebView events. No SDK loop.                                                               |
| A signature, format or user verifier rejects a marked response  | Reject the load. The rejected document never runs. An invalid cached record is removed and fetched again. |
| A background refresh fails                                      | The running screen stays open. An accepted document can still be used until its hard expiry.              |

`requireInline: true` disables ordinary web recovery for eligible loads. Pin a public key too if your policy requires a signed page. Sources outside the configured scope retain standard WebView behavior. Monitor strict failures through WebView error and process callbacks.

### What counts as a startup error?

The build plugin inserts a short listener before the first script in `index.inline.html`. It marks uncaught window errors and unhandled promise rejections during startup. After the initial inline load, the adapter waits until the next RN frame before asking the native host to read one boolean. This gives WebKit time to report an unhandled rejection. The check delays the initial load callback. The page can paint independently. This does not expose a new command to page code or send the HTML through RN. Successful pages continue to use their own message handlers. Include the extra script in a hash-based CSP.

This check covers failures visible at that first probe. It cannot reliably detect a blank page, an infinite loop, a caught error, a blocked detector script or an error that arrives later. Use your application's own error UI for those cases. Handwritten HTML and builds made with `detectStartupErrors: false` lack the detector. Native request and navigation failure handling still applies.

## File cache and freshness

Native memory is checked first. After a restart the SDK tries the app's cache directory. The OS can reclaim those files. Use a network-capable ordinary page as your recovery route. A preloaded or stored public screen can then fetch current data from its API.

```ts
await app.preload(url);
await app.flush(); // Wait for pending file writes when a test needs them.
await app.invalidate(url); // Forget this document for the client and remove its file.
```

A stale but unexpired entry can render during an ETag refresh. A verified 304 updates the stored headers without rewriting the document. HTTP 429 and 5xx keep the original expiry and trigger a refresh error. Once expired, a document waits for a successful validation or replacement. A transport failure then follows the [normal recovery policy](#startup-recovery). The new document applies on a later open. The loader does not interrupt an active page or manage an archive of earlier releases. [Storage and refresh details](./architecture.md#storage-and-refresh) · [Observe source, FCP and recovery](./api.md#performance)

# @rn-webapp/server

Serve a regular web page and its inline counterpart from one HTTPS URL. This Node package has no runtime dependencies. Build the [source preview](https://github.com/jingjing2222/react-native-webapp#install-the-preview) and install the generated `rn-webapp-server-0.1.0.tgz`.

```js
import { readFileSync } from 'node:fs';
import { createWebAppRoute } from '@rn-webapp/server';

export const GET = createWebAppRoute({
  url: 'https://shop.example/orders',
  html: readFileSync('dist/index.html', 'utf8'),
  inlineHtml: readFileSync('dist/index.inline.html', 'utf8'),
});
```

Pass a Fetch API `Request` to `GET`. The helper returns a `Response` with a representation-specific ETag and Vary header. Keep cached HTML public. Serve the emitted JS, CSS and other assets separately.

[Routing and signatures](https://github.com/jingjing2222/react-native-webapp/blob/main/docs/build.md) · [MIT](./LICENSE)

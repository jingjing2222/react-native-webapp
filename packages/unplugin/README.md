# @rn-webapp/unplugin

Build a second HTML file for **react-native-webapp** without installing React Native in the web project. This package supports Vite, Rollup and Rolldown. It includes its own HTML and JS parsers.

Build the [source preview](https://github.com/jingjing2222/react-native-webapp#install-the-preview) and install the generated `rn-webapp-unplugin-0.1.0.tgz` as a development dependency.

```js
// vite.config.mjs
import webApp from '@rn-webapp/unplugin';

export default {
  plugins: [
    webApp.vite({
      inline: { entry: true, css: true, dynamicImports: false },
      budget: { brotli: 100_000 },
      report: true,
    }),
  ],
};
```

Serve `index.inline.html` for the opted-in request. Keep `index.html` for browsers. Deploy the content-hashed assets too. Keep old chunks available while cached documents may still load them. A lazy module that imports the entry back uses an import map with a data URL. Check target WebView support and your CSP before enabling this option.

For a self-contained document, omit `inline` and disable code splitting in the bundler. [Build guide](https://github.com/jingjing2222/react-native-webapp/blob/main/docs/build.md) · [MIT](./LICENSE)

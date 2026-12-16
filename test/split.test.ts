import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import type { BuildReport, InlineOptions } from '../src/build/unplugin.mjs' with {
  'resolution-mode': 'import',
};

const html = (source: string) => ({ type: 'asset', source }) as const;
const moduleChunk = (code: string, dynamicImports: string[] = [], imports: string[] = []) =>
  ({ type: 'chunk', code, dynamicImports, imports }) as const;
const entry = 'assets/main-01234567.js';
const lazy = 'assets/later-abcdefgh.js';
const options: InlineOptions = {
  base: '/shop/',
  inline: { entry: true, css: true, dynamicImports: false },
};
const graph = (code: string) => ({
  'index.html': html('<script type="module" src="/shop/' + entry + '"></script>'),
  [entry]: moduleChunk(code, [lazy]),
  [lazy]: moduleChunk("export default 'deferred feature'"),
});

test('split entries rebase literal imports and import.meta.url without rewriting strings or the web build', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const code =
    "window.example = 'import(unknown)';window.url=import.meta.url;window.load=()=>import(`./later-abcdefgh.js`);";
  const bundle = graph(code);
  const original = structuredClone(bundle);
  let report!: BuildReport;
  const result = inlineHTML(bundle, {
    ...options,
    onReport(value) {
      report = value;
    },
  });
  assert.deepEqual(bundle, original);
  assert(result.includes('import("/shop/assets/later-abcdefgh.js")'));
  assert(result.includes('globalThis.location.origin+"/shop/assets/main-01234567.js"'));
  assert(result.includes("'import(unknown)'"));
  assert.doesNotMatch(result, /importmap|deferred feature/);
  assert.equal(report.html.rawBytes, Buffer.byteLength(result));
  assert.equal(report.html.brotliBytes, brotliCompressSync(result).length);
  assert.equal(report.files.find((f) => f.fileName === lazy)?.delivery, 'deferred');
  const budget = { raw: report.html.rawBytes, brotli: report.html.brotliBytes };
  assert.equal(inlineHTML(bundle, { ...options, budget }), result);
  assert.throws(
    () => inlineHTML(bundle, { ...options, budget: { raw: budget.raw - 1 } }),
    /maxBytes/,
  );
  assert.throws(
    () => inlineHTML(bundle, { ...options, budget: { brotli: budget.brotli - 1 } }),
    /maxBrotliBytes/,
  );
  assert.throws(
    () => inlineHTML(bundle, { ...options, budget: { brotli: NaN } }),
    /byte budget/,
  );
});

test('split mode rejects unresolved, nonliteral, external and unversioned JS and static entry imports', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  for (const code of [
    'import(x)',
    'import(`./x-`+name)',
    'import("https://other.example/x.js")',
    'import("//other.example/x.js")',
    'import("../outside.js")',
    'import("./later-abcdefgh.js?x=1")',
    'import("/shop/assets/not-emitted.js")',
  ])
    assert.throws(() => inlineHTML(graph(code), options), /import/);
  const bundle = graph('import("./later-abcdefgh.js")');
  assert.throws(() => inlineHTML(bundle, { ...options, base: './' }), /base/);
  assert.throws(
    () => inlineHTML({ ...bundle, [entry]: moduleChunk('', [lazy], ['vendor.js']) }, options),
    /self-contained/,
  );
  assert.throws(
    () => inlineHTML({ ...bundle, [lazy]: moduleChunk('', [], ['external']) }, options),
    /Unresolved/,
  );
  assert.throws(
    () =>
      inlineHTML(
        {
          ...bundle,
          [entry]: moduleChunk('import("./later.js")', ['assets/later.js']),
          'assets/later.js': moduleChunk(''),
        },
        options,
      ),
    /content-hashed/,
  );
  assert.throws(
    () =>
      inlineHTML(
        {
          ...bundle,
          'index.html': html(
            '<script type="importmap">{}</script>' + bundle['index.html'].source,
          ),
        },
        options,
      ),
    /import map/,
  );
});

test('entry and stylesheet placement are independently configurable at nested paths', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const bundle = {
    'orders/index.html': html(
      '<link rel="stylesheet" media="print" href="../entry.css"><script type="module" src="../app.js"></script>',
    ),
    'entry.css': html('body{color:blue}'),
    'app.js': moduleChunk('window.started=true'),
  };
  const config = { base: '/shop/', entry: 'orders/index.html' };
  const css = inlineHTML(bundle, { ...config, inline: { css: false } });
  assert.match(css, /media="print" href="\/shop\/entry.css"/);
  assert.match(css, /window.started/);
  const js = inlineHTML(bundle, { ...config, inline: { entry: false } });
  assert.match(js, /<style media="print">body/);
  assert.match(js, /src="\/shop\/app.js"/);
  assert.doesNotMatch(js, /window.started/);
});

test('a Vite React.lazy build shares its entry once, leaves lazy CSS remote and emits a path-safe report', async () => {
  const { webApp } = await import('../src/build/unplugin.mjs');
  const { build } = await import('vite');
  let report!: BuildReport;
  const root = path.resolve('test/device/split');
  const result = await build({
    root,
    configFile: false,
    base: '/shop/',
    logLevel: 'error',
    build: { write: false, modulePreload: false },
    plugins: [
      webApp.vite({
        inline: options.inline!,
        report: true,
        budget: { brotli: 100_000 },
        brotliQuality: 4,
        onReport(value) {
          report = value;
        },
      }),
    ],
  });
  assert(!Array.isArray(result) && 'output' in result);
  const { output } = result;
  function source(fileName: string) {
    const file = output.find((item) => item.fileName === fileName);
    assert(file?.type === 'asset');
    return String(file.source);
  }
  const normal = source('index.html');
  const app = source('index.inline.html');
  assert.match(normal, /src="\/shop\/assets\/index-/);
  assert.doesNotMatch(normal, /importmap|__RNWA_BOOT_ERROR__/);
  assert.match(app, /<style>main/);
  assert.doesNotMatch(app, /Lazy details|<style>h2|src="\/shop/);
  const map = JSON.parse(app.match(/<script type="importmap">(.*?)<\/script>/s)![1]!);
  const [key, data] = Object.entries<string>(map.imports)[0]!;
  assert.match(key, /^\/shop\/assets\/index-.*\.js$/);
  assert(app.includes('import "' + key + '";'));
  const code = decodeURIComponent(data.slice(data.indexOf(',') + 1));
  assert.match(code, /globalThis\.location\.origin\+"\/shop\/assets\/later-/);
  assert.match(code, /window\.starts/);
  assert.doesNotMatch(code, /import\.meta\.(?:url|resolve)/);
  assert(code.includes('new globalThis.URL(s,'));
  assert.deepEqual(JSON.parse(source('webapp-report.json')), report);
  assert(!source('webapp-report.json').includes(root));
  assert.equal(report.html.rawBytes, Buffer.byteLength(app));
  assert.deepEqual(
    report.files
      .filter((f) => f.delivery === 'deferred')
      .map((f) => path.extname(f.fileName))
      .sort(),
    ['.css', '.js'],
  );
  assert(
    report.files.some((f) =>
      f.modules.some((m) => m.name === 'main.js' && m.renderedLength > 0),
    ),
  );
});

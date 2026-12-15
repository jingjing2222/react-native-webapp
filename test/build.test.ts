import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const entry = (source: string) => ({ type: 'asset', source }) as const;
const chunk = {
  type: 'chunk',
  code: 'document.body.dataset.ok="</SCRIPT>"',
  imports: [],
  dynamicImports: [],
} as const;

test('inlineHTML keeps the web output unchanged, preserves media and escapes raw tag endings', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const output = {
    'index.html': entry(
      `<link rel="modulepreload" href="/app/file.js"><link rel="stylesheet" media="screen" href="/app/index.css"><script type="module" src="./file.js"></script>`,
    ),
    'file.js': chunk,
    'index.css': entry('body::before{content:"</style>"}'),
  };
  const original = structuredClone(output);
  const doc = inlineHTML(output, { base: '/app/' });
  assert.match(doc, /<style media="screen">/);
  assert.match(doc, /<script type="module">/);
  assert(doc.includes('<\\/SCRIPT>') && doc.includes('<\\/style>'));
  assert(!doc.includes('modulepreload'));
  assert.deepEqual(output, original);
});

test('binary, compressed and network budgets apply independently', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const doc = {
    'index.html': entry(
      '<img loading="lazy" src="/cover.avif"><link href="/main.css" rel="stylesheet">',
    ),
    'main.css': entry("a{background-image:url('data:image/svg+xml,%3Csvg%3E')}"),
  };
  assert.throws(() => inlineHTML(doc), /external image/);
  const allowRemoteAsset = (url: string) => url === '/cover.avif';
  assert.throws(() => inlineHTML(doc, { allowRemoteAsset, maxBytes: 10 }), /maxBytes/);
  assert.throws(
    () => inlineHTML(doc, { allowRemoteAsset, maxBrotliBytes: 5 }),
    /maxBrotliBytes/,
  );
  let raw = 0;
  const html = inlineHTML(doc, {
    allowRemoteAsset,
    onSize: ({ rawBytes }) => {
      raw = rawBytes;
    },
  });
  assert.equal(raw, Buffer.byteLength(html));
  assert(html.includes('src="/cover.avif"'));
  assert.throws(
    () =>
      inlineHTML(
        { ...doc, 'main.css': entry('a{background:url(../missing.png)}') },
        { allowRemoteAsset: () => true },
      ),
    /external css-url/,
  );
});

test('the build rejects missing assets, split entry chunks and untrusted code URLs', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const source = { 'index.html': entry('<script type="module" src="./app.js"></script>') };
  assert.throws(() => inlineHTML(source), /Missing/);
  for (const dependency of [{ imports: ['vendor.js'] }, { dynamicImports: ['lazy.js'] }]) {
    assert.throws(
      () => inlineHTML({ ...source, 'app.js': { ...chunk, ...dependency } }),
      /code splitting/,
    );
  }
  for (const attr of ['async', 'defer', 'nomodule']) {
    const html = '<script ' + attr + ' src="./app.js"></script>';
    assert.throws(
      () => inlineHTML({ 'index.html': entry(html), 'app.js': chunk }),
      /synchronous/,
    );
  }
  assert.throws(
    () =>
      inlineHTML(
        { 'index.html': entry('<script src="https://example.com/tracker.js"></script>') },
        { allowRemoteAsset: () => true },
      ),
    /External asset/,
  );
});

test('the Vite adapter emits a working second asset alongside ordinary HTML and chunks', async () => {
  const { build } = await import('vite');
  const { webApp } = await import('../src/build/unplugin.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'rnwa-vite-'));
  try {
    await writeFile(
      path.join(root, 'index.html'),
      '<main>test</main><script type="module" src="/index.js"></script>',
    );
    await writeFile(
      path.join(root, 'index.js'),
      "import './style.css';document.title='ready'",
    );
    await writeFile(path.join(root, 'style.css'), 'main{color:red}');
    await build({ root, configFile: false, logLevel: 'error', plugins: [webApp.vite()] });
    const web = await readFile(path.join(root, 'dist/index.html'), 'utf8');
    const app = await readFile(path.join(root, 'dist/index.inline.html'), 'utf8');
    assert.match(web, /src="\/assets\//);
    assert.match(web, /stylesheet/);
    assert.doesNotMatch(web, /__RNWA_BOOT_ERROR__/);
    assert(!app.includes('src="/assets/') && !app.includes('stylesheet'));
    assert.match(app, /<style>main/);
    assert.match(app, /document.title/);
    assert.match(app, /__RNWA_BOOT_ERROR__[\s\S]*document\.title/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the decoded size budget counts emitted UTF-8 bytes at the exact boundary', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const source = '<main>주문 내역 🛍</main>';
  const bytes = Buffer.byteLength(source, 'utf8');
  const doc = { 'index.html': entry(source) };
  assert.equal(inlineHTML(doc, { maxBytes: bytes }), source);
  assert.throws(() => inlineHTML(doc, { maxBytes: bytes - 1 }), /maxBytes/);
});

test('explicitly allowed hero and font preloads survive without duplicate code downloads', async () => {
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const hero = '<link rel="preload" as="image" href="/media/hero.avif" fetchpriority="high">';
  const font = '<link rel="preload" as="font" href="/media/ui.woff2" crossorigin>';
  const doc = {
    'index.html': entry(
      hero +
        font +
        '<link rel="preload" as="image" href="/excluded.png">' +
        '<link rel="preload" as="image" href="/media/a.png" imagesrcset="other.png 1x">' +
        '<link rel="preload" as="script" href="/media/script.js">' +
        '<link rel="modulepreload" href="/media/app.js">' +
        '<link rel="prefetch" as="image" href="/media/later.png">',
    ),
  };
  assert.equal(inlineHTML(doc), '');
  assert.equal(
    inlineHTML(doc, { allowRemoteAsset: (url) => url.startsWith('/media/') }),
    hero + font,
  );
});

test('Brotli budget uses the configured server compression quality', async () => {
  const { brotliCompressSync, constants } = await import('node:zlib');
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const source = '<main>' + 'Screen content '.repeat(1024) + '</main>';
  const doc = { 'index.html': entry(source) };
  for (const quality of [0, 6, 11]) {
    const bytes = brotliCompressSync(source, {
      params: { [constants.BROTLI_PARAM_QUALITY]: quality },
    }).length;
    let reported = 0;
    inlineHTML(doc, {
      brotliQuality: quality,
      maxBrotliBytes: bytes,
      onSize: (s) => {
        reported = s.brotliBytes;
      },
    });
    assert.equal(reported, bytes);
    assert.throws(
      () => inlineHTML(doc, { brotliQuality: quality, maxBrotliBytes: bytes - 1 }),
      /maxBrotliBytes/,
    );
  }
  for (const quality of [-1, 0.9, 12]) {
    assert.throws(() => inlineHTML(doc, { brotliQuality: quality }), /brotliQuality/);
  }
});

test('startup detection precedes the entry, includes its bytes in budgets and then detaches', async () => {
  const { runInNewContext } = await import('node:vm');
  const { inlineHTML } = await import('../src/build/unplugin.mjs');
  const source =
    '<!doctype html><link rel="modulepreload" href="/a.js"><script src="/a.js"></script><script>next()</script>';
  const bundle = { 'index.html': entry(source), 'a.js': { ...chunk, code: 'start()' } };
  const html = inlineHTML(bundle);
  assert(html.startsWith('<!doctype html><script>'));
  assert.equal(html.match(/__RNWA_BOOT_ERROR__/g)?.length, 1);
  assert(html.indexOf('__RNWA_BOOT_ERROR__') < html.indexOf('start()'));
  const plain = inlineHTML(bundle, { detectStartupErrors: false });
  assert.equal(plain, '<!doctype html><script>start()</script><script>next()</script>');
  assert.throws(() => inlineHTML(bundle, { maxBytes: Buffer.byteLength(plain) }), /maxBytes/);
  assert.equal(bundle['index.html'].source, source);
  const guard = html.match(/<script>([\s\S]+?)<\/script>/)![1]!;
  for (const kind of ['error', 'unhandledrejection']) {
    const events = new EventTarget();
    const window: { __RNWA_BOOT_ERROR__?: boolean } = {};
    runInNewContext(guard, {
      window,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      setTimeout: (fn: () => void) => fn(),
    });
    events.dispatchEvent(new Event(kind));
    assert.equal(window.__RNWA_BOOT_ERROR__, true);
    delete window.__RNWA_BOOT_ERROR__;
    events.dispatchEvent(new Event('load'));
    events.dispatchEvent(new Event(kind));
    assert.equal(window.__RNWA_BOOT_ERROR__, undefined);
  }
});

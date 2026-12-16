import { Buffer } from 'node:buffer';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { createUnplugin } from 'unplugin';
import { splitModule, type Bundle, type Delivery } from './chunks.mjs';

export interface Size {
  rawBytes: number;
  gzipBytes: number;
  brotliBytes: number;
}

export interface BuildReport {
  html: Size;
  files: Array<
    Size & {
      fileName: string;
      delivery: Delivery;
      modules: { name: string; renderedLength: number }[];
    }
  >;
}

export interface InlineOptions {
  /** HTML asset emitted by the bundler. */
  entry?: string;
  /** A second HTML asset, leaving the web build intact. */
  fileName?: string;
  /** Optional public path such as /shop/. */
  base?: string;
  /** Default: a self-contained entry. Set dynamicImports to false for lazy chunks. */
  inline?: { entry?: boolean; css?: boolean; dynamicImports?: boolean };
  /** Limits on the final HTML, including the startup check and any import map. */
  budget?: { raw?: number; brotli?: number };
  /** Emit webapp-report.json alongside the HTML. */
  report?: boolean;
  /** Receive the report in memory, including from inlineHTML(). */
  onReport?: (report: BuildReport) => void;
  /** Limit uncompressed HTML independently of the network budget. */
  maxBytes?: number;
  /** Optional build gate in compressed bytes. */
  maxBrotliBytes?: number;
  /** Mark uncaught errors during initial execution for the native host. Default true. */
  detectStartupErrors?: boolean;
  /** Set the Brotli quality used by the byte budget and onSize to match your server (0–11). */
  brotliQuality?: number;
  onSize?: (size: Size) => void;
  /** Keep selected non-code resources on the network. Use root-relative or HTTPS URLs. */
  allowRemoteAsset?: (url: string, type: 'image' | 'media' | 'css-url') => boolean;
}

type Edit = { start: number; end: number; text: string };

// The host checks this bit once after the first navigation. The document cannot
// pick the retry URL and never needs ReactNativeWebView.postMessage.
const startupCheck = `<script>(()=>{const fail=()=>{window.__RNWA_BOOT_ERROR__=true};
addEventListener("error",fail);addEventListener("unhandledrejection",fail);
addEventListener("load",()=>setTimeout(()=>{removeEventListener("error",fail);
removeEventListener("unhandledrejection",fail)},0),{once:true})})()</script>`;

function assetText(output?: Bundle[string]) {
  if (!output || output.type !== 'asset') throw new Error('Expected a bundled text asset');
  return typeof output.source === 'string'
    ? output.source
    : Buffer.from(output.source).toString('utf8');
}

function measure(source: string, quality: number): Size {
  return {
    rawBytes: Buffer.byteLength(source),
    gzipBytes: gzipSync(source).length,
    brotliBytes: brotliCompressSync(source, {
      params: { [constants.BROTLI_PARAM_QUALITY]: quality },
    }).length,
  };
}

function reportFiles(
  bundle: Bundle,
  files: Map<string, Delivery>,
  quality: number,
): BuildReport['files'] {
  return Array.from(files, ([fileName, delivery]) => {
    const file = bundle[fileName]!;
    const text = file.type === 'chunk' ? file.code : assetText(file);
    const modules =
      file.type === 'chunk'
        ? Object.entries(file.modules ?? {})
            .map(([id, info]) => {
              const path = id.split('?', 1)[0]!.replaceAll('\\', '/').replaceAll('\0', '');
              const name = path.includes('/node_modules/')
                ? path.split('/node_modules/').pop()!
                : path.split('/').pop()!;
              return { name, renderedLength: info.renderedLength };
            })
            .sort((a, b) => b.renderedLength - a.renderedLength)
        : [];
    return { fileName, delivery, ...measure(text, quality), modules };
  }).sort((a, b) => b.brotliBytes - a.brotliBytes);
}

/** Inline emitted JS and CSS only. No filesystem reads or network requests. */
export function inlineHTML(bundle: Bundle, options: InlineOptions = {}) {
  const entry = options.entry ?? 'index.html';
  const html = assetText(bundle[entry]);
  const base = new URL(options.base ?? '/', 'https://build.invalid/');
  if (!base.pathname.endsWith('/')) throw new Error('base must end in /');
  const split = options.inline?.dynamicImports === false;
  if (split && !/^\/(?!\/)/.test(options.base ?? '/'))
    throw new Error('Split builds require a root-relative base');
  const files = new Map<string, Delivery>();
  const mark = (name: string, delivery: Delivery) => {
    if (!bundle[name]) throw new Error('Missing bundled asset: ' + name);
    if (files.get(name) !== 'inline') files.set(name, delivery);
  };
  let hasModule = false;
  let hasMap = false;
  const edits: Edit[] = [];
  let addCheck = options.detectStartupErrors ?? true;
  const resolve = (path: string) => {
    const url = new URL(path, new URL(entry, base));
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
      throw new Error(`External asset: ${path}`);
    }
    const name = decodeURIComponent(url.pathname.slice(base.pathname.length));
    const file = bundle[name];
    if (!file) throw new Error(`Missing bundled asset: ${path}`);
    return { name, file, url };
  };

  function allowed(path: string, type: 'image' | 'media' | 'css-url') {
    return /^(https:\/\/|\/(?!\/))/i.test(path) && options.allowRemoteAsset?.(path, type);
  }

  function checkResource(path: string, type: 'image' | 'media' | 'css-url') {
    if (/^(data:|#)/i.test(path) || allowed(path, type)) return;
    throw new Error(`Unexpected external ${type} asset: ${path}`);
  }

  function walk(node: DefaultTreeAdapterTypes.Node) {
    if ('tagName' in node) {
      const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value;
      const loc = node.sourceCodeLocation;
      const tag = node.tagName;
      if (tag === 'script' && loc && addCheck) {
        edits.push({ start: loc.startOffset, end: loc.startOffset, text: startupCheck });
        addCheck = false;
      }
      const src = attr('src');
      const rel = attr('rel')?.toLowerCase();
      const replace = (text: string) => {
        if (!loc) throw new Error('Missing HTML source location');
        edits.push({ start: loc.startOffset, end: loc.endOffset, text });
      };
      const external = (attrName: string, url: URL) => {
        const range = loc?.attrs?.[attrName];
        if (!range) throw new Error('Missing HTML attribute location');
        const path = (url.pathname + url.search + url.hash)
          .replaceAll('&', '&amp;')
          .replaceAll('"', '&quot;');
        edits.push({
          start: range.startOffset,
          end: range.endOffset,
          text: attrName + '="' + path + '"',
        });
      };
      if (tag === 'script' && attr('type')?.toLowerCase() === 'importmap') {
        if (split) throw new Error('Split builds cannot merge an existing import map');
      }
      if (tag === 'script' && src) {
        const { file: chunk, name, url } = resolve(src);
        if (options.inline?.entry === false && chunk.type === 'chunk') {
          mark(name, 'external');
          external('src', url);
          return;
        }
        if (
          chunk.type !== 'chunk' ||
          chunk.imports.length ||
          (!split && chunk.dynamicImports.length)
        ) {
          throw new Error(
            `${src} must be a self-contained JS chunk. Disable code splitting.`,
          );
        }
        if (attr('integrity') !== undefined)
          throw new Error('Rebuild without external script integrity attributes');
        const type = attr('type');
        if (
          attr('async') !== undefined ||
          attr('nomodule') !== undefined ||
          (type !== 'module' && attr('defer') !== undefined)
        ) {
          throw new Error('Use a module entry or a synchronous classic script');
        }
        if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) {
          throw new Error(`Unsupported script type: ${type}`);
        }
        if (split && type !== 'module')
          throw new Error('Split builds require a module entry');
        mark(name, 'inline');
        const result = split
          ? splitModule(name, chunk, bundle, base, mark)
          : { code: chunk.code, map: '' };
        if (result.map && (hasModule || hasMap))
          throw new Error('A shared lazy graph needs a single module entry');
        if (result.map) hasMap = true;
        const code = result.code.replace(/<\/script/gi, (match) => '<\\/' + match.slice(2));
        const opening = type === 'module' ? '<script type="module">' : '<script>';
        replace(`${result.map}${opening}${code}</script>`);
      } else if (tag === 'link' && rel === 'stylesheet' && attr('href')) {
        const { file, name, url } = resolve(attr('href')!);
        const css = assetText(file);
        if (options.inline?.css === false) {
          mark(name, 'external');
          external('href', url);
          return;
        }
        mark(name, 'inline');
        if (/@import\b/i.test(css))
          throw new Error('Resolve stylesheet imports before inlining');
        for (const match of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
          checkResource((match[1] ?? match[2] ?? match[3] ?? '').trim(), 'css-url');
        }
        const media = attr('media')?.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
        const style = css.replace(/<\/style/gi, (match) => '<\\/' + match.slice(2));
        replace(`<style${media ? ' media="' + media + '"' : ''}>${style}</style>`);
      } else if (
        tag === 'link' &&
        (rel === 'modulepreload' || rel === 'preload' || rel === 'prefetch')
      ) {
        // Preserve explicit hints for a separately hosted hero or font. Script
        // and stylesheet hints would refetch assets already in the document.
        const as = attr('as')?.toLowerCase();
        const href = attr('href');
        if (
          rel !== 'preload' ||
          !href ||
          attr('imagesrcset') !== undefined ||
          (as !== 'image' && as !== 'font') ||
          !allowed(href, as === 'image' ? 'image' : 'css-url')
        )
          replace('');
      } else if (tag === 'img' || tag === 'video' || tag === 'audio' || tag === 'source') {
        if (attr('srcset')) throw new Error('Resolve srcset before inlining');
        if (src) checkResource(src, tag === 'img' ? 'image' : 'media');
        if (attr('poster')) checkResource(attr('poster')!, 'image');
      } else if (tag === 'link' && rel === 'icon' && attr('href')) {
        checkResource(attr('href')!, 'image');
      } else if (src || tag === 'base' || (tag === 'object' && attr('data'))) {
        throw new Error(`Unsupported ${tag} in the inline document`);
      }
      if (tag === 'script' && attr('type') === 'module') hasModule = true;
    }
    if ('childNodes' in node) node.childNodes.forEach(walk);
  }

  walk(parse(html, { sourceCodeLocationInfo: true }));
  let result = html;
  for (const { start, end, text } of edits.reverse())
    result = result.slice(0, start) + text + result.slice(end);
  const rawBytes = Buffer.byteLength(result);
  const maxBytes = options.budget?.raw ?? options.maxBytes ?? 4 * 1024 * 1024;
  const maxBrotliBytes = options.budget?.brotli ?? options.maxBrotliBytes;
  for (const limit of [maxBytes, maxBrotliBytes]) {
    if (limit != null && (!Number.isSafeInteger(limit) || limit < 0))
      throw new Error('A byte budget must be a nonnegative integer');
  }
  if (rawBytes > maxBytes) {
    throw new Error('Inline HTML exceeds maxBytes');
  }
  const quality = options.brotliQuality ?? 11;
  if (!Number.isInteger(quality) || quality < 0 || quality > 11) {
    throw new Error('brotliQuality must be an integer between 0 and 11');
  }
  if (maxBrotliBytes != null || options.onSize || options.onReport) {
    const size = measure(result, quality);
    const { brotliBytes } = size;
    options.onSize?.({ ...size });
    options.onReport?.({ html: size, files: reportFiles(bundle, files, quality) });
    if (maxBrotliBytes != null && brotliBytes > maxBrotliBytes) {
      throw new Error(
        `Inline HTML is ${brotliBytes} Brotli bytes, over maxBrotliBytes (${maxBrotliBytes})`,
      );
    }
  }
  return result;
}

export const webApp = createUnplugin<InlineOptions | undefined>((options = {}, meta) => {
  if (!['vite', 'rollup', 'rolldown'].includes(meta.framework)) {
    throw new Error('Use webApp.vite(), webApp.rollup() or webApp.rolldown()');
  }
  let base = options.base;
  const generateBundle = {
    order: 'post' as const,
    handler(
      this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown },
      _output: unknown,
      bundle: Bundle,
    ) {
      const fileName = options.fileName ?? 'index.inline.html';
      if (bundle[fileName]) throw new Error(`Output already exists: ${fileName}`);
      const reportName = 'webapp-report.json';
      if (options.report && (bundle[reportName] || reportName === fileName))
        throw new Error('Output already exists: ' + reportName);
      let report: string | undefined;
      const source = inlineHTML(bundle, {
        ...options,
        ...(base != null && { base }),
        ...(options.report && {
          onReport(value: BuildReport) {
            report = JSON.stringify(value, null, 2) + '\n';
            options.onReport?.(value);
          },
        }),
      });
      this.emitFile({ type: 'asset', fileName, source });
      if (report) this.emitFile({ type: 'asset', fileName: reportName, source: report });
    },
  };
  return {
    name: 'react-native-webapp',
    enforce: 'post',
    vite: {
      apply: 'build',
      configResolved(config: { base: string }) {
        base = options.base ?? config.base;
      },
      generateBundle,
    },
    rollup: { generateBundle },
    rolldown: { generateBundle },
  };
});

export default webApp;

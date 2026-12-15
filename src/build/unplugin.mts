import { Buffer } from 'node:buffer';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { createUnplugin } from 'unplugin';

export interface InlineOptions {
  /** HTML asset emitted by the bundler. */
  entry?: string;
  /** A second HTML asset, leaving the web build intact. */
  fileName?: string;
  /** Optional public path such as /shop/. */
  base?: string;
  /** Limit uncompressed HTML independently of the network budget. */
  maxBytes?: number;
  /** Optional build gate in compressed bytes. */
  maxBrotliBytes?: number;
  /** Mark uncaught errors during initial execution for the native host. Default true. */
  detectStartupErrors?: boolean;
  /** Set the Brotli quality used by the byte budget and onSize to match your server (0–11). */
  brotliQuality?: number;
  onSize?: (size: { rawBytes: number; gzipBytes: number; brotliBytes: number }) => void;
  /** Keep selected non-code resources on the network. Use root-relative or HTTPS URLs. */
  allowRemoteAsset?: (url: string, type: 'image' | 'media' | 'css-url') => boolean;
}

type Output =
  | { type: 'asset'; source: string | Uint8Array }
  | {
      type: 'chunk';
      code: string;
      imports: readonly string[];
      dynamicImports: readonly string[];
    };
type Bundle = Record<string, Output>;
type Edit = { start: number; end: number; text: string };

// The host checks this bit once after the first navigation. The document cannot
// pick the retry URL and never needs ReactNativeWebView.postMessage.
const startupCheck = `<script>(()=>{const fail=()=>{window.__RNWA_BOOT_ERROR__=true};
addEventListener("error",fail);addEventListener("unhandledrejection",fail);
addEventListener("load",()=>setTimeout(()=>{removeEventListener("error",fail);
removeEventListener("unhandledrejection",fail)},0),{once:true})})()</script>`;

function assetText(output?: Output) {
  if (!output || output.type !== 'asset') throw new Error('Expected a bundled text asset');
  return typeof output.source === 'string'
    ? output.source
    : Buffer.from(output.source).toString('utf8');
}

/** Inline emitted JS and CSS only. No filesystem reads or network requests. */
export function inlineHTML(bundle: Bundle, options: InlineOptions = {}) {
  const entry = options.entry ?? 'index.html';
  const html = assetText(bundle[entry]);
  const base = new URL(options.base ?? '/', 'https://build.invalid/');
  if (!base.pathname.endsWith('/')) throw new Error('base must end in /');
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
    return file;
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
      if (tag === 'script' && src) {
        const chunk = resolve(src);
        if (chunk.type !== 'chunk' || chunk.imports.length || chunk.dynamicImports.length) {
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
        const code = chunk.code.replace(/<\/script/gi, (match) => '<\\/' + match.slice(2));
        const opening = type === 'module' ? '<script type="module">' : '<script>';
        replace(`${opening}${code}</script>`);
      } else if (tag === 'link' && rel === 'stylesheet' && attr('href')) {
        const css = assetText(resolve(attr('href')!));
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
    }
    if ('childNodes' in node) node.childNodes.forEach(walk);
  }

  walk(parse(html, { sourceCodeLocationInfo: true }));
  let result = html;
  for (const { start, end, text } of edits.reverse())
    result = result.slice(0, start) + text + result.slice(end);
  const rawBytes = Buffer.byteLength(result);
  if (rawBytes > (options.maxBytes ?? 4 * 1024 * 1024)) {
    throw new Error('Inline HTML exceeds maxBytes');
  }
  const quality = options.brotliQuality ?? 11;
  if (!Number.isInteger(quality) || quality < 0 || quality > 11) {
    throw new Error('brotliQuality must be an integer between 0 and 11');
  }
  if (options.maxBrotliBytes != null || options.onSize) {
    const brotliBytes = brotliCompressSync(result, {
      params: { [constants.BROTLI_PARAM_QUALITY]: quality },
    }).length;
    options.onSize?.({ rawBytes, brotliBytes, gzipBytes: gzipSync(result).length });
    if (options.maxBrotliBytes != null && brotliBytes > options.maxBrotliBytes) {
      throw new Error(
        `Inline HTML is ${brotliBytes} Brotli bytes, over maxBrotliBytes (${options.maxBrotliBytes})`,
      );
    }
  }
  return result;
}

export const webApp = createUnplugin<InlineOptions | undefined>((options = {}, meta) => {
  if (!['vite', 'rollup', 'rolldown'].includes(meta.framework)) {
    throw new Error('Use webApp.vite(), webApp.rollup() or webApp.rolldown()');
  }
  const generateBundle = {
    order: 'post' as const,
    handler(
      this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown },
      _output: unknown,
      bundle: Bundle,
    ) {
      const fileName = options.fileName ?? 'index.inline.html';
      if (bundle[fileName]) throw new Error(`Output already exists: ${fileName}`);
      this.emitFile({ type: 'asset', fileName, source: inlineHTML(bundle, options) });
    },
  };
  return {
    name: 'react-native-webapp',
    enforce: 'post',
    vite: { apply: 'build', generateBundle },
    rollup: { generateBundle },
    rolldown: { generateBundle },
  };
});

export default webApp;

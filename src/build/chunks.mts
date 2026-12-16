import { createRequire } from 'node:module';
import type { Node, ImportExpression, MemberExpression, TemplateLiteral } from 'acorn';

export type Chunk = {
  type: 'chunk';
  code: string;
  imports: readonly string[];
  dynamicImports: readonly string[];
  modules?: Record<string, { renderedLength: number }>;
  viteMetadata?: { importedCss: Set<string> };
};
export type Bundle = Record<string, Chunk | { type: 'asset'; source: string | Uint8Array }>;
export type Delivery = 'inline' | 'deferred' | 'external';

const require = createRequire(import.meta.url);
const buildOrigin = 'https://build.invalid';

function literal(source: ImportExpression['source']) {
  if (source.type === 'Literal' && typeof source.value === 'string') return source.value;
  if (source.type === 'TemplateLiteral' && !source.expressions.length)
    return (source as TemplateLiteral).quasis[0]?.value.cooked;
  return null;
}

function walk(node: Node, visit: (node: Node) => void) {
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) if (child?.type) walk(child, visit);
    } else if (value?.type) walk(value, visit);
  }
}

function publicURL(name: string, base: URL) {
  const url = new URL(name, base);
  if (
    url.origin !== buildOrigin ||
    !url.pathname.startsWith(base.pathname) ||
    url.search ||
    url.hash ||
    decodeURIComponent(url.pathname.slice(base.pathname.length)) !== name
  )
    throw new Error('Expected a bundled path under the public base: ' + name);
  return url.pathname;
}

// Once moved into the HTML, import() and import.meta.url would otherwise be
// relative to the document, which may be served at any depth or with a query.
export function splitModule(
  name: string,
  chunk: Chunk,
  bundle: Bundle,
  base: URL,
  mark: (file: string, delivery: Delivery) => void,
) {
  const entry = publicURL(name, base);
  const seen = new Set<string>();
  let linked = false;
  function follow(file: string) {
    if (file === name) {
      linked = true;
      return;
    }
    if (seen.has(file)) return;
    const child = bundle[file];
    if (child?.type !== 'chunk') throw new Error('Unresolved split chunk: ' + file);
    publicURL(file, base);
    if (!/[-.][\w-]{6,}\.m?js$/.test(file))
      throw new Error('Use content-hashed chunk file names for deferred imports: ' + file);
    seen.add(file);
    mark(file, 'deferred');
    for (const css of child.viteMetadata?.importedCss ?? []) mark(css, 'deferred');
    child.imports.forEach(follow);
    child.dynamicImports.forEach(follow);
  }
  chunk.dynamicImports.forEach(follow);

  // Lazy require keeps acorn optional for the original, single-file subpath.
  const { parse } = require('acorn') as typeof import('acorn');
  const ast = parse(chunk.code, { sourceType: 'module', ecmaVersion: 'latest' });
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const absolute = (path: string) =>
    '(globalThis.location.origin+' + JSON.stringify(path) + ')';
  walk(ast, (node) => {
    if (node.type === 'ImportExpression') {
      const source = (node as ImportExpression).source;
      const specifier = literal(source);
      if (!specifier || !/^(?:\.\.?\/|\/(?!\/))/.test(specifier))
        throw new Error('Expected a literal import() of an emitted chunk');
      const url = new URL(specifier, new URL(entry, base));
      const file = decodeURIComponent(url.pathname.slice(base.pathname.length));
      if (
        url.origin !== base.origin ||
        !url.pathname.startsWith(base.pathname) ||
        url.search ||
        url.hash ||
        !chunk.dynamicImports.includes(file)
      )
        throw new Error('Unresolved dynamic import: ' + specifier);
      edits.push({
        start: source.start,
        end: source.end,
        text: linked ? absolute(url.pathname) : JSON.stringify(url.pathname),
      });
    }
    if (node.type === 'MemberExpression') {
      const member = node as MemberExpression;
      if (
        member.object.type === 'MetaProperty' &&
        member.object.meta.name === 'import' &&
        !member.computed &&
        member.property.type === 'Identifier'
      ) {
        // Vite's CSS preload helper uses import.meta.resolve when available.
        // Relative URLs cannot be resolved against a data: module.
        const path = absolute(entry);
        if (member.property.name === 'url')
          edits.push({ start: node.start, end: node.end, text: path });
        if (member.property.name === 'resolve')
          edits.push({
            start: node.start,
            end: node.end,
            text: '((s)=>new globalThis.URL(s,' + path + ').href)',
          });
      }
    }
  });

  let code = chunk.code;
  for (const { start, end, text } of edits.reverse())
    code = code.slice(0, start) + text + code.slice(end);
  if (!linked) return { code, map: '' };

  // A React.lazy chunk often imports React back from the entry. Give both
  // imports the same ES module identity, preserving live exports and running
  // startup exactly once, without changing the ordinary build's chunks.
  const data =
    'data:text/javascript;charset=utf-8,' +
    code.replace(
      /[\x00-\x1f#%?<>]/g,
      (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'),
    );
  const imports = JSON.stringify({ imports: { [entry]: data } });
  return {
    map: '<script type="importmap">' + imports + '</script>',
    code: 'import ' + JSON.stringify(entry) + ';',
  };
}

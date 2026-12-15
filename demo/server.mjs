import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const dir = new URL('./dist/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir));
const { url, publicKey, metrics, web, inline } = JSON.parse(read('release.json'));
const root = new URL(url);
const encode = (body, headers) => ({
  headers,
  identity: body,
  br: brotliCompressSync(body),
  gzip: gzipSync(body),
});
const page = encode(read('index.html'), web);
const app = encode(read('index.inline.html'), inline);
const assets = new Map();
for (const name of readdirSync(new URL('./assets/', dir))) {
  if (!/^[\w.-]+\.(js|css)$/.test(name)) continue;
  assets.set(
    '/assets/' + name,
    encode(read('assets/' + name), {
      'content-type': name.endsWith('.css')
        ? 'text/css; charset=utf-8'
        : 'text/javascript; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
      vary: 'Accept-Encoding',
    }),
  );
}
assets.set(
  '/api/metrics',
  encode(Buffer.from(JSON.stringify({ ...metrics, url, publicKey })), {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    vary: 'Accept-Encoding',
  }),
);

// Optional measurement pages use a fixed build manifest. Query tokens only control
// the browser cache. File paths are always determined by the trusted manifest.
const field = existsSync(new URL('field/routes.json', dir))
  ? new Map(Object.entries(JSON.parse(read('field/routes.json'))))
  : new Map();
function fixture(path, inline) {
  const key = path.startsWith('/field/assets/')
    ? path.replace(/\?v=[a-z0-9]{1,48}$/, '')
    : path;
  const item = field.get(key);
  if (!item) return;
  return { ...item, headers: !inline && item.web ? item.web : item.headers };
}

createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return res.writeHead(405, { allow: 'GET, HEAD' }).end();
  if (req.url === '/healthz')
    return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
  const asset =
    req.url === root.pathname
      ? req.headers['webapp-format'] === 'inline-v1'
        ? app
        : page
      : (assets.get(req.url) ??
        fixture(req.url, req.headers['webapp-format'] === 'inline-v1'));
  if (!asset) return res.writeHead(404).end();
  const { headers } = asset;
  const valid =
    headers.etag &&
    req.headers['if-none-match']?.split(',').some((raw) => {
      const tag = raw.trim();
      return tag === '*' || tag.replace(/^W\//, '') === headers.etag.replace(/^W\//, '');
    });
  const cache =
    asset === app || asset === page || asset.file
      ? { 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' }
      : {};
  if (valid) return res.writeHead(304, { ...headers, ...cache }).end();
  const accept =
    req.headers['accept-encoding']?.split(',').map((value) => value.trim().toLowerCase()) ??
    [];
  const coding =
    asset.compress === false
      ? 'identity'
      : accept.includes('br')
        ? 'br'
        : accept.includes('gzip')
          ? 'gzip'
          : 'identity';
  const bytes = asset.file
    ? read('field/' + asset.file + (coding === 'identity' ? '' : '.' + coding))
    : asset[coding];
  res.writeHead(200, {
    ...headers,
    ...cache,
    'Content-Length': bytes.length,
    ...(coding === 'identity' ? {} : { 'Content-Encoding': coding }),
  });
  res.end(req.method === 'HEAD' ? null : bytes);
}).listen(Number(process.env.PORT || 8080), process.env.HOST ?? '0.0.0.0');

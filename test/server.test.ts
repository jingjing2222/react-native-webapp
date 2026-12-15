import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { createWebAppRoute } from '../src/build/server';
import { createLoader } from '../src/core/loader';
import { defaults, fakeRuntime, Store, url } from './runtime';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pinned = publicKey
  .export({ format: 'der', type: 'spki' })
  .subarray(-65)
  .toString('base64');
const opts = {
  html: '<link href="/style.css">',
  inlineHtml: '<style>body{color:red}</style>',
  url,
  privateKey,
};
const requestHeaders = { 'WebApp-Format': 'inline-v1' };
const route = createWebAppRoute(opts);

test('the same URL selects two independent representations and valid 304s', async () => {
  const web = route(new Request(url));
  const app = route(new Request(url, { headers: requestHeaders }));
  assert.equal(await web.text(), opts.html);
  assert.equal(await app.text(), opts.inlineHtml);
  assert.equal(web.headers.has('webapp-format'), false);
  assert.equal(web.headers.has('webapp-signature'), false);
  assert.equal(app.headers.get('webapp-format'), 'inline-v1');
  assert.notEqual(web.headers.get('etag'), app.headers.get('etag'));
  const same = route(
    new Request(url, {
      headers: { ...requestHeaders, 'If-None-Match': app.headers.get('etag')! },
    }),
  );
  assert.equal(same.status, 304);
  assert.equal(await same.text(), '');
  for (const reply of [web, app, same]) {
    assert.equal(reply.headers.get('vary'), 'WebApp-Format, Accept-Encoding');
    assert.match(reply.headers.get('cache-control')!, /no-transform/);
  }
  assert.equal(
    route(
      new Request(url, {
        headers: { ...requestHeaders, 'If-None-Match': web.headers.get('etag')! },
      }),
    ).status,
    200,
  );
  assert.equal(route(new Request(url, { method: 'POST' })).status, 405);
  assert.equal(route(new Request(url + '&unexpected=1')).status, 404);
});

test('conditional requests never reuse an inline validator for the browser fallback', async () => {
  const inline = route(new Request(url, { headers: requestHeaders }));
  const browser = route(
    new Request(url, { headers: { 'If-None-Match': inline.headers.get('etag')! } }),
  );
  assert.equal(browser.status, 200);
  assert.equal(await browser.text(), opts.html);
  const etag = browser.headers.get('etag')!;
  const same = route(new Request(url, { headers: { 'If-None-Match': etag } }));
  assert.equal(same.status, 304);
});

test('GET and HEAD use the negotiated variant only for an exact custom header match', async () => {
  const handle = createWebAppRoute({
    ...opts,
    requestHeader: { name: 'X-Prefer', value: 'app' },
    responseHeader: { name: 'X-Result', value: 'ready' },
  });
  for (const value of ['app', 'unknown', 'app-v2']) {
    const headers = { 'x-prefer': value };
    const get = handle(new Request(url, { headers }));
    const head = handle(new Request(url, { method: 'HEAD', headers }));
    const inline = value === 'app';
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.deepEqual([...head.headers], [...get.headers]);
    assert.equal(get.headers.get('vary'), 'X-Prefer, Accept-Encoding');
    assert.equal(get.headers.get('x-result'), inline ? 'ready' : null);
    assert.equal(get.headers.has('webapp-format'), false);
    assert.equal(get.headers.has('webapp-signature'), inline);
    assert.equal(await get.text(), inline ? opts.inlineHtml : opts.html);
  }
});

async function serverResponse() {
  const response = route(new Request(url, { headers: requestHeaders }));
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    html: await response.text(),
  };
}

test('the release key binds the origin, path, query, digest and replayed policy headers', async () => {
  const response = await serverResponse();
  const client = (request: typeof response) =>
    createLoader(
      { ...defaults, publicKey: pinned, request: () => request },
      fakeRuntime().runtime,
      URL,
    );
  assert.equal((await client(response).preload(url + '#ok')).kind, 'inline');
  await assert.rejects(client(response).preload(url + 'extra'), /signature/);
  await assert.rejects(client({ ...response, html: 'tampered' }).preload(url), /signature/);
  await assert.rejects(
    client({
      ...response,
      headers: { ...response.headers, 'content-security-policy': 'default-src *' },
    }).preload(url),
    /signature/,
  );
});

test('recomputing file and index digests cannot bypass a pinned key', async () => {
  const { runtime, requests, files } = fakeRuntime(serverResponse);
  const storage = new Store();
  const make = () => createLoader({ ...defaults, storage, publicKey: pinned }, runtime, URL);
  const first = make();
  await first.preload(url);
  await first.flush();
  const [key, old] = [...files][0]!;
  const body = 'replacement';
  const sha256 = createHash('sha256').update(body).digest('hex');
  files.set(key, { body, metadata: JSON.stringify({ ...JSON.parse(old.metadata), sha256 }) });
  storage.setItem(key, sha256);
  const second = make();
  assert.equal((await second.preload(url)).source, 'network');
  await second.flush();
  assert.equal(requests.length, 2);
  assert.equal(files.get(key)?.body, opts.inlineHtml);
});

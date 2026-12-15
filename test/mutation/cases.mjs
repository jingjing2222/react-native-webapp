// LLM-authored faults for this package's public behavior. Each edit must match
// exactly once. Keep the original and replacement code here for offline replay.
const build = 'src/build/unplugin.mts';
const server = 'src/build/server.ts';
const adapter = 'src/adapter.tsx';
const loader = 'src/core/loader.ts';
const protocol = 'src/core/protocol.ts';
const storage = 'src/core/storage.ts';
const android = 'android/src/main/java/com/reactnativewebapp/DocumentFiles.java';
const apple = 'ios/RNWADocumentFiles.m';
const memory = 'ios/RNWADocumentStore.m';

export const cases = [
  [
    build,
    'Vite drops the startup guard',
    'const source = inlineHTML(bundle, {\n        ...options,',
    'const source = inlineHTML(bundle, { ...options, detectStartupErrors: false,',
  ],
  [build, 'Accept a static chunk dependency', 'chunk.imports.length ||', ''],
  [
    build,
    'Accept a lazy chunk dependency',
    '(!split && chunk.dynamicImports.length)',
    'false',
  ],
  [
    build,
    'Run a deferred classic script early',
    "(type !== 'module' && attr('defer') !== undefined)",
    'false',
  ],
  [build, 'Drop the CSS media condition', "media ? ' media=\"' + media + '\"' : ''", "''"],
  [
    build,
    'Lose module script semantics',
    "type === 'module' ? '<script type=\"module\">' : '<script>'",
    "'<script>'",
  ],
  [
    build,
    'Charge UTF-16 units against a byte limit',
    'Buffer.byteLength(result)',
    'result.length',
  ],
  [
    build,
    'Accept a compressed document one byte over budget',
    'brotliBytes > maxBrotliBytes',
    'brotliBytes > maxBrotliBytes + 1',
  ],
  [
    build,
    'Ignore rejected entry promises',
    'addEventListener("unhandledrejection",fail)',
    'addEventListener("rejectionhandled",fail)',
  ],
  [
    build,
    'Keep the startup error listener for the entire session',
    'removeEventListener("error",fail)',
    'void 0',
  ],
  [
    server,
    'Negotiate by header presence alone',
    'request.headers.get(input.name) === input.value',
    'request.headers.has(input.name)',
  ],
  [
    server,
    'Tag the web response as inline',
    'inline && { [output.name]',
    'true && { [output.name]',
  ],
  [
    server,
    'Omit the representation from Vary',
    '`${input.name}, Accept-Encoding`',
    "'Accept-Encoding'",
  ],
  [
    server,
    'Reuse an inline validator for ordinary HTML',
    '=== headers.etag!.replace',
    '=== app.headers.etag!.replace',
  ],
  [server, 'Ignore a custom response marker', 'options.responseHeader ?? FORMAT', 'FORMAT'],
  [
    server,
    'Reject HEAD requests',
    "request.method !== 'GET' && request.method !== 'HEAD'",
    "!['GET'].includes(request.method)",
  ],
  [
    adapter,
    'Drop the fragment when displaying inline HTML',
    'target.displayURL,\n          replayHeaders',
    'target.url,\n          replayHeaders',
  ],
  [
    adapter,
    'Keep a mixed-case negotiation header on fallback',
    'key.toLowerCase() !== marker',
    'key !== marker',
  ],
  [
    adapter,
    'Retry a failed strict load as an ordinary page',
    'retry && !options.requireInline',
    'retry',
  ],
  [
    adapter,
    'Retry a verifier rejection as a network failure',
    'error instanceof RequestError',
    'error instanceof Error',
  ],
  [
    adapter,
    'Probe before the next frame',
    'requestAnimationFrame(async () => {',
    '((run: () => void) => run())(async () => {',
  ],
  [adapter, 'Probe the same navigation twice', 'if (attempt.checking) return;', ''],
  [
    adapter,
    'Treat an unavailable probe as an entry failure',
    '.catch(() => false)',
    '.catch(() => true)',
  ],
  [adapter, 'Lose the fresh host on a same-URL retry', 'key="web"', ''],
  [adapter, 'Intercept an authenticated WebView', 'props.basicAuthCredential', 'false'],
  [
    loader,
    'Discard an updated release after a stale startup error',
    'if (id !== undefined && entry?.document.id !== id) return;',
    '',
  ],
  [
    loader,
    'Persist ordinary HTML from the public site',
    "if (entry.kind === 'inline' && reusable)",
    'if (reusable)',
  ],
  [loader, 'Trust an evicted body on 304', ' || !runtime.contains(previous.document.id)', ''],
  [
    loader,
    'Ignore the verifier when restoring from disk',
    'await validate(target.url, entry);',
    '',
  ],
  [
    loader,
    'Return an obsolete request as a browser retry',
    'active(target, slot);\n        throw new RequestError',
    'throw new RequestError',
  ],
  [
    protocol,
    'Use the path without the query as the file key',
    'canonical,\n        variant,',
    "canonical.split('?')[0],\n        variant,",
  ],
  [
    protocol,
    'Drop the caller namespace from the cache key',
    'namespace,\n        canonical,',
    'canonical,',
  ],
  [protocol, 'Ignore remaining HTTP age', 'Number(headers.age ?? 0) * 1000', '0'],
  [
    protocol,
    'Replay wire encoding on a decoded body',
    "    'content-language',",
    "    'content-language', 'content-encoding',",
  ],
  [storage, 'Accept a record for the wrong key', 'value?.key !== key ||', ''],
  [
    build,
    'Ignore the new Brotli limit',
    'options.budget?.brotli ?? options.maxBrotliBytes',
    'options.maxBrotliBytes',
  ],
  [build, 'Inline CSS even when disabled', 'options.inline?.css === false', 'false'],
  [
    'src/build/chunks.mts',
    'Resolve a lazy import against the route instead of the entry',
    'new URL(specifier, new URL(entry, base))',
    'new URL(specifier, base)',
  ],
  [
    'src/build/chunks.mts',
    'Load the entry twice from a shared React.lazy chunk',
    'linked = true;',
    'linked = false;',
  ],
  [
    'src/build/chunks.mts',
    'Forget deferred CSS in the report',
    "mark(css, 'deferred');",
    'void css;',
  ],
  [
    storage,
    'Ignore a mismatched digest index',
    ' || (index && expected !== document.sha256)',
    '',
  ],
  [
    android,
    'Read the wrong Android file format',
    ' || input.readInt() != MAGIC',
    ' || input.readInt() == 0',
  ],
  [android, 'Evict one Android file too late', 'count >= maxFiles', 'count > maxFiles'],
  [
    apple,
    'Read the wrong Apple file format',
    'CFSwapInt32BigToHost(header[0]) != Magic',
    'CFSwapInt32BigToHost(header[0]) == 0',
  ],
  [apple, 'Evict one Apple file too late', 'count >= _maxFiles', 'count > _maxFiles'],
  [
    memory,
    'Evict by insertion order after a memory hit',
    'if (entry && ![_order.lastObject isEqualToString:token])',
    'if (NO)',
  ],
  [
    loader,
    'Evict a shared request as soon as the promise settles',
    '!slot.subscribers && !slot.refresh',
    '!slot.pending && !slot.refresh',
  ],
  [
    loader,
    'Keep the old file when refresh redirects to the browser',
    'delete slot.entry;\n          void cache.remove(key, previous.metadata);',
    'delete slot.entry;',
  ],
  [
    loader,
    'Import unsupported HTML before inspecting the custom response',
    ' && isHTML(fields)',
    '',
  ],
  [
    'android/src/main/java/com/reactnativewebapp/DocumentType.java',
    'Allow Latin-1 into the Android UTF-8 store',
    '!"utf-8".equalsIgnoreCase(charset)',
    '!"iso-8859-1".equalsIgnoreCase(charset) && !"utf-8".equalsIgnoreCase(charset)',
  ],
  [
    'ios/RNWADownload.m',
    'Allow Latin-1 into the Apple UTF-8 store',
    '![charset isEqualToString:@"utf-8"]',
    '![charset isEqualToString:@"iso-8859-1"] && ![charset isEqualToString:@"utf-8"]',
  ],
  [loader, 'Retire the cached page on HTTP 429', 'status === 429 || ', ''],
  [
    loader,
    'Retire the cached page on HTTP 503',
    'status >= 500 && status <= 599',
    'status === 500',
  ],
  [
    loader,
    'Let a stale client discard a newer file',
    "id === undefined ? '' : entry?.metadata",
    "''",
  ],
  [
    storage,
    'Rewrite the full body after a 304',
    'previous?.document === entry.document',
    'false',
  ],
  [
    storage,
    'Overwrite a newer revision on a late refresh',
    'id, metadata, expected)',
    "id, metadata, '')",
  ],
  [
    android,
    'Apply stale Android policy headers to a new body',
    'Arrays.equals(digest, MessageDigest.getInstance("SHA-256").digest(base))',
    'digest.length > 0',
  ],
  [
    apple,
    'Apply stale Apple policy headers to a new body',
    '!memcmp(update.bytes, Digest(base).bytes, CC_SHA256_DIGEST_LENGTH)',
    'update.length > 0',
  ],
];

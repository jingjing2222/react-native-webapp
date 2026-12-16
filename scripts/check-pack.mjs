import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
  encoding: 'utf8',
});
const [info] = JSON.parse(output);
const files = info.files.map((file) => file.path);
for (const required of [
  'RNWebApp.podspec',
  'ios/RNWebApp.mm',
  'ios/RNWAPreloader.h',
  'ios/RNWAPreloader+Internal.h',
  'ios/RNWAPreloader.m',
  'ios/RNWAWebViewPrewarmer.h',
  'ios/RNWAWebViewPrewarmer+Internal.h',
  'ios/RNWAWebViewPrewarmer.m',
  'ios/RNWADocumentFiles.m',
  'ios/RNWADocumentFiles.h',
  'ios/RNWADocumentStore.m',
  'ios/RNWADocumentStore.h',
  'android/src/main/java/com/reactnativewebapp/DocumentFiles.java',
  'android/src/main/java/com/reactnativewebapp/DocumentDownload.java',
  'android/src/main/java/com/reactnativewebapp/DownloadQueue.java',
  'android/src/main/java/com/reactnativewebapp/WebAppPreloader.java',
  'android/src/main/java/com/reactnativewebapp/WebAppPrewarmer.java',
  'android/src/main/java/com/reactnativewebapp/WarmupSlot.java',
  'android/src/main/java/com/reactnativewebapp/DocumentType.java',
  'android/src/main/java/com/reactnativewebapp/RNWebAppModule.java',
  'android/src/main/java/com/reactnativewebapp/DocumentClient.java',
  'ios/RNWADownload.m',
  'android/src/main/java/com/reactnativewebapp/RNWebAppPackage.java',
  'android/build.gradle',
  'src/specs/NativeWebApp.ts',
  'src/core/transport.ts',
  'src/slot.ts',
  'dist/slot.js',
  'dist/index.js',
  'dist/index.d.ts',
  'dist/build/server.js',
  'dist/build/chunks.mjs',
  'dist/build/chunks.d.mts',
  'dist/build/unplugin.mjs',
  'dist/build/unplugin.d.mts',
  'dist/build/server.d.ts',
  'docs/README.md',
  'docs/api.md',
  'docs/loading.md',
  'docs/native-preload.md',
  'docs/preload-results.md',
  'docs/build.md',
  'docs/premount.md',
  'docs/webview-warmup.md',
  'LICENSE',
  'README.md',
])
  assert(files.includes(required), `Missing ${required}`);
for (const file of files) {
  assert(
    !/(?:^|\/)(?:\.env|\.sandbox|node_modules|local\.properties|\.git)|\.(?:key|pem|crt|jks|keystore|tgz)$/i.test(
      file,
    ),
    file,
  );
  assert(!/^(?:demo|test|ops|example|docs\/measurements)\//.test(file), file);
}
console.log(`${info.name}@${info.version}: ${files.length} files, ${info.size} bytes packed`);

const standalone = JSON.parse(
  execFileSync('npm', ['pack', '--workspaces', '--dry-run', '--json', '--ignore-scripts'], {
    encoding: 'utf8',
  }),
);
assert.deepEqual(standalone.map((item) => item.name).sort(), [
  '@rn-webapp/server',
  '@rn-webapp/unplugin',
]);
for (const pkg of standalone) {
  const paths = pkg.files.map((file) => file.path);
  const plugin = pkg.name === '@rn-webapp/unplugin';
  const expected = plugin
    ? ['build/unplugin.mjs', 'build/unplugin.d.mts', 'build/chunks.mjs', 'build/chunks.d.mts']
    : [
        'build/server.js',
        'build/server.d.ts',
        'core/protocol.js',
        'core/protocol.d.ts',
        'core/types.js',
        'core/types.d.ts',
      ];
  assert.deepEqual(
    paths.sort(),
    [
      'LICENSE',
      'package.json',
      'README.md',
      ...expected.map((file) => 'dist/' + file),
    ].sort(),
  );
  const { default: manifest } = await import(
    '../packages/' + pkg.name.split('/')[1] + '/package.json',
    { with: { type: 'json' } }
  );
  assert.deepEqual(
    Object.keys(manifest.dependencies ?? {}).sort(),
    plugin ? ['acorn', 'parse5', 'unplugin'] : [],
  );
  assert(!manifest.peerDependencies);
  console.log(`${pkg.name}@${pkg.version}: ${paths.length} files, ${pkg.size} bytes packed`);
}

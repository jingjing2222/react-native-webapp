import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';
import { webApp } from '../dist/build/unplugin.mjs';
import { catalog } from '../test/field/assets.mjs';

// Work in a temporary copy. Never change the signed demo or its release files.
await mkdir('.sandbox', { recursive: true });
const root = await mkdtemp('.sandbox/split-');
try {
  for (const name of ['index.html', 'main.tsx', 'style.css'])
    await copyFile(join('demo', name), join(root, name));

  async function measure(split) {
    let report;
    await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [
        webApp.vite({
          inline: { dynamicImports: !split },
          budget: split ? { brotli: 100_000 } : undefined,
          onReport(value) {
            report = value;
          },
        }),
      ],
      build: {
        write: false,
        modulePreload: false,
        // Vite includes the temporary directory in the entry hash. Hold the
        // entry URL constant here so only the delivery strategy changes.
        // The deferred module keeps its real content hash.
        rolldownOptions: {
          output: { codeSplitting: split, entryFileNames: 'assets/index-fixture1.js' },
        },
      },
    });
    const deferred = report.files.filter((file) => file.delivery === 'deferred');
    return {
      raw: report.html.rawBytes,
      brotli: report.html.brotliBytes,
      deferredBrotli: deferred.reduce((sum, file) => sum + file.brotliBytes, 0),
    };
  }
  const base = await measure(false);
  const table = catalog(64);
  await writeFile(join(root, 'catalog.js'), 'export default ' + table);
  await appendFile(
    join(root, 'main.tsx'),
    "\nwindow.openCatalog = () => import('./catalog.js');\n",
  );
  const bundled = await measure(false);
  const split = await measure(true);
  console.log(
    JSON.stringify({ rows: JSON.parse(table).length, base, bundled, split }, null, 2),
  );
  assert(bundled.brotli > 100_000);
  assert(split.brotli < 100_000 && split.deferredBrotli > 0);
} finally {
  await rm(root, { recursive: true, force: true });
}

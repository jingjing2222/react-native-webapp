import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cases } from './cases.mjs';

const apple = process.platform === 'darwin';
const selected = cases.filter(([file]) => apple || !file.startsWith('ios/'));
mkdirSync('.sandbox', { recursive: true });
const cwd = mkdtempSync('.sandbox/mutation-');

function run(command, args) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 60000 });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  assert.equal(result.signal, null, output);
  return { output, status: result.status };
}

function suite(native) {
  return native
    ? run('sh', ['test/files/run.sh'])
    : run(process.execPath, [
        '--import',
        'tsx',
        '--test',
        '--test-reporter=tap',
        'test/*.test.ts',
      ]);
}

try {
  // Work only on copies. Node resolves the checkout's dependencies from the parent.
  for (const path of [
    'src',
    'test',
    'android/src',
    'ios',
    'tsconfig.json',
    'tsconfig.build.json',
  ]) {
    cpSync(path, join(cwd, path), { recursive: true });
  }
  for (const native of [false, true]) {
    const baseline = suite(native);
    assert.equal(baseline.status, 0, baseline.output);
    if (!native) assert.match(baseline.output, /^# pass [1-9]/m);
  }
  console.log('Unmodified suites passed');
  let killed = 0;
  for (const [file, name, before, after] of selected) {
    const path = join(cwd, file);
    const original = readFileSync(path, 'utf8');
    assert.equal(original.split(before).length, 2, 'Update the mutation for ' + name);
    assert.notEqual(before, after);
    writeFileSync(
      path,
      original.replace(before, () => after),
    );
    const native = !file.startsWith('src/');
    if (!native) {
      const check = run(process.execPath, [
        '../../node_modules/typescript/bin/tsc',
        '-p',
        'tsconfig.build.json',
        '--noEmit',
      ]);
      assert.equal(check.status, 0, check.output);
    }
    const { status, output } = suite(native);
    writeFileSync(path, original);
    if (!status) {
      console.log('SURVIVED', name);
      continue;
    }
    // Node also reports a failed worker as "not ok ... - test/the-file.test.ts".
    // Require a named assertion from the suite, never credit a crashed worker.
    const failure = native
      ? output.match(/^.*(?:java.lang.AssertionError|Assertion failed:).*$/m)
      : output.match(/^not ok \d+ - (?!test\/.*\.test\.ts$)(.+)$/m);
    assert(
      failure && (native || output.includes("failureType: 'testCodeFailure'")),
      name + '\n' + output,
    );
    console.log('KILLED', name, '→', failure[1] ?? failure[0]);
    killed++;
  }
  console.log(
    `${killed}/${selected.length} killed, ${selected.length - killed} survived, ${cases.length - selected.length} platform skips`,
  );
  if (killed !== selected.length) process.exitCode = 1;
} finally {
  rmSync(cwd, { recursive: true, force: true });
}

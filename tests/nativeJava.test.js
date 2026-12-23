// Compiles native/android/AgeSignalsPlugin.java with javac against API stubs
// (tests/fixtures/java-stubs). Skipped when no JDK is available (set $JAVAC or put javac on PATH).
// AGE_SIGNALS_CLASSPATH=<classes.jar of age-signals:0.0.6, play-services-tasks, play-services-basement>
// compiles against the real Google classes instead of the com.google stubs (docs/AGE-SIGNALS.md).
// The real build with Capacitor + age-signals happens in the game's Android CI (./gradlew assembleDebug).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = join(root, 'tests', 'fixtures', 'java-stubs');
const plugin = join(root, 'native', 'android', 'AgeSignalsPlugin.java');
const javac = process.env.JAVAC || 'javac';
const hasJavac = spawnSync(javac, ['-version'], { encoding: 'utf8' }).status === 0;

const realCp = process.env.AGE_SIGNALS_CLASSPATH || '';
const javaFiles = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? javaFiles(p) : (f.endsWith('.java') ? [p] : []);
});

test('AgeSignalsPlugin.java compiles against the Capacitor / age-signals API stubs', { skip: hasJavac ? false : 'javac not found (set $JAVAC); compiled for real in the game CI' }, () => {
  const out = mkdtempSync(join(tmpdir(), 'gk-javac-'));
  try {
    let sources = javaFiles(stubs);
    const args = ['-Xlint:none', '--release', '11', '-d', out];
    if (realCp) {
      sources = sources.filter((f) => !f.includes(join('com', 'google')));
      args.push('-cp', realCp);
    }
    const r = spawnSync(javac, [...args, plugin, ...sources], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

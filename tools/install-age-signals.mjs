#!/usr/bin/env node
/**
 * Installs the Play Age Signals bridge (native/android/AgeSignalsPlugin.java) into a
 * game's Capacitor Android project. Idempotent: running it again only refreshes the
 * plugin file and the age-signals version.
 *
 *   node node_modules/game-kit/tools/install-age-signals.mjs [androidDir=android]
 *
 * What it does:
 *  1. copies AgeSignalsPlugin.java to app/src/main/java/com/cuprumlabs/agesignals/
 *  2. adds `implementation 'com.google.android.play:age-signals:<ver>'` to app/build.gradle
 *  3. raises minSdkVersion to 24 in variables.gradle (required by the library)
 *  4. registers the plugin in MainActivity.java (registerPlugin before super.onCreate)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const AGE_SIGNALS_VERSION = '0.0.6';
export const AGE_SIGNALS_DEP = `implementation 'com.google.android.play:age-signals:${AGE_SIGNALS_VERSION}'`;
export const AGE_SIGNALS_MIN_SDK = 24;
const PLUGIN_CLASS = 'com.cuprumlabs.agesignals.AgeSignalsPlugin';
const PLUGIN_REL = join('app', 'src', 'main', 'java', 'com', 'cuprumlabs', 'agesignals', 'AgeSignalsPlugin.java');
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_SRC = join(HERE, '..', 'native', 'android', 'AgeSignalsPlugin.java');

/**
 * Adds the age-signals dependency to the `dependencies { }` block of app/build.gradle,
 * or updates an existing entry to AGE_SIGNALS_VERSION (after a game-kit upgrade).
 */
export function patchAppGradle(text) {
  const existing = /(com\.google\.android\.play:age-signals:)([^'"\s]+)/;
  const found = existing.exec(text);
  if (found) {
    if (found[2] === AGE_SIGNALS_VERSION) return { text, changed: false };
    return { text: text.replace(existing, `$1${AGE_SIGNALS_VERSION}`), changed: true };
  }
  const m = /^dependencies\s*\{[^\n]*\n/m.exec(text);
  if (!m) throw new Error('app/build.gradle: no top-level "dependencies {" block found');
  const at = m.index + m[0].length;
  return { text: `${text.slice(0, at)}    ${AGE_SIGNALS_DEP}\n${text.slice(at)}`, changed: true };
}

/** Raises `minSdkVersion = N` (variables.gradle) or `minSdkVersion N` / `minSdk N` (build.gradle) to 24. */
export function patchMinSdk(text) {
  let changed = false;
  const out = text.replace(/\b(minSdkVersion|minSdk)(\s*=\s*|\s+)(\d+)\b/g, (all, key, sep, n) => {
    if (Number(n) >= AGE_SIGNALS_MIN_SDK) return all;
    changed = true;
    return `${key}${sep}${AGE_SIGNALS_MIN_SDK}`;
  });
  return { text: out, changed };
}

/** Registers AgeSignalsPlugin in a Capacitor MainActivity.java. */
export function patchMainActivity(text) {
  if (/registerPlugin\(\s*AgeSignalsPlugin\.class\s*\)/.test(text)) return { text, changed: false };
  let out = text;
  if (!out.includes(`import ${PLUGIN_CLASS};`)) {
    const pkg = /^package\s+[\w.]+\s*;[^\n]*\n/m.exec(out);
    if (!pkg) throw new Error('MainActivity.java: no package declaration');
    const at = pkg.index + pkg[0].length;
    out = `${out.slice(0, at)}\nimport ${PLUGIN_CLASS};\n${out.slice(at)}`;
  }
  const superCall = /^([ \t]*)super\.onCreate\(/m.exec(out);
  if (superCall) {
    const indent = superCall[1];
    out = `${out.slice(0, superCall.index)}${indent}registerPlugin(AgeSignalsPlugin.class);\n${out.slice(superCall.index)}`;
    return { text: out, changed: true };
  }
  const cls = /(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)([ \t]*\}?)/.exec(out);
  if (!cls) throw new Error('MainActivity.java: "class MainActivity extends BridgeActivity {" not found, register the plugin by hand');
  const body = [
    '',
    '    @Override',
    '    public void onCreate(android.os.Bundle savedInstanceState) {',
    '        registerPlugin(AgeSignalsPlugin.class);',
    '        super.onCreate(savedInstanceState);',
    '    }',
    ''
  ].join('\n');
  const closesInline = cls[2].trim() === '}';
  const replacement = `${cls[1]}${body}${closesInline ? '}' : ''}`;
  out = out.slice(0, cls.index) + replacement + out.slice(cls.index + cls[0].length);
  return { text: out, changed: true };
}

function findFile(dir, name) {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      const found = findFile(p, name);
      if (found) return found;
    } else if (entry === name) return p;
  }
  return null;
}

function patchFile(path, fn, log, label) {
  const before = readFileSync(path, 'utf8');
  const { text, changed } = fn(before);
  if (changed) writeFileSync(path, text);
  log(`${changed ? '✔ updated' : '· ok     '} ${label}`);
  return changed;
}

export function installAgeSignals({ androidDir = 'android', log = console.log } = {}) {
  const root = resolve(androidDir);
  const appGradle = join(root, 'app', 'build.gradle');
  if (!existsSync(appGradle)) throw new Error(`${appGradle} not found (run "npx cap add android" first)`);

  const dest = join(root, PLUGIN_REL);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, readFileSync(PLUGIN_SRC, 'utf8'));
  log(`✔ copied   ${PLUGIN_REL}`);

  patchFile(appGradle, patchAppGradle, log, 'app/build.gradle (age-signals dependency)');

  const variables = join(root, 'variables.gradle');
  if (existsSync(variables)) patchFile(variables, patchMinSdk, log, `variables.gradle (minSdkVersion >= ${AGE_SIGNALS_MIN_SDK})`);
  patchFile(appGradle, patchMinSdk, log, `app/build.gradle (minSdkVersion >= ${AGE_SIGNALS_MIN_SDK})`);

  const main = findFile(join(root, 'app', 'src', 'main', 'java'), 'MainActivity.java');
  if (!main) throw new Error('MainActivity.java not found, register AgeSignalsPlugin by hand (docs/AGE-SIGNALS.md)');
  patchFile(main, patchMainActivity, log, 'MainActivity.java (registerPlugin)');
  return { plugin: dest, mainActivity: main };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    installAgeSignals({ androidDir: process.argv[2] || 'android' });
    console.log('Play Age Signals installed. Next: npx cap sync android, then see docs/AGE-SIGNALS.md in game-kit.');
  } catch (e) {
    console.error(`install-age-signals: ${e.message}`);
    process.exit(1);
  }
}

#!/usr/bin/env node
/**
 * Edge-to-edge for Android 15+ (targetSdk 35/36) in a game's Capacitor project. Idempotent.
 *
 *   node node_modules/game-kit/tools/install-edge-to-edge.mjs [androidDir=android] [--bg #0d0a24] [--style light|dark|auto]
 *
 * --style (default auto): bar icon style. `dark` = light icons for dark games, `light` = dark icons for
 * light games (Pixgrid, Screwtopia). `auto` picks from the background color (--bg / android.backgroundColor):
 * luma > 0.5 → light. Re-running with another style switches it in place (no duplicate calls).
 *
 * What it does (androidDir = android/, project root = its parent):
 *  1. MainActivity.java: `EdgeToEdge.enable(this, SystemBarStyle.dark|light(TRANSPARENT…), …)` right after
 *     super.onCreate (same look on Android 10–14 as on 15+), comments out single-line calls of the
 *     APIs deprecated in Android 15 (setStatusBarColor, setNavigationBarColor, setDecorFitsSystemWindows,
 *     layoutInDisplayCutoutMode, SYSTEM_UI_FLAG_*, FLAG_TRANSLUCENT_*) and warns about the rest.
 *  2. app/build.gradle: `androidx.activity:activity` on the app's compile classpath (EdgeToEdge).
 *  3. res/values/styles.xml: drops deprecated bar items (statusBarColor, navigationBarColor,
 *     windowTranslucent*, windowLayoutInDisplayCutoutMode, windowOptOutEdgeToEdgeEnforcement) and sets
 *     android:windowBackground of AppTheme.NoActionBar to the game background (what shows behind the
 *     bars while Capacitor pads the WebView on WebView < 140).
 *  4. AndroidManifest.xml: android:appCategory="game" (Android 16 keeps orientation/resize limits
 *     for games on screens >= 600 dp) and warns about android:resizeableActivity="false".
 *  5. capacitor.config.json: SystemBars.style "DARK" / "LIGHT" (matching --style) and
 *     initialViewportFitValueHint "cover"; warns if insetsHandling is "disable".
 *  6. index.html: viewport-fit=cover in the viewport meta tag (env(safe-area-inset-*) needs it).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { patchViewportMeta } from '../src/insets.js';

export const DEFAULT_BACKGROUND = '#0d0a24';
export const ACTIVITY_DEP = 'implementation "androidx.activity:activity:$androidxActivityVersion"';
export const ENABLE_CALL = 'EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));';
/** Light game background → dark icons; translucent scrim behind the 3-button navigation (like the platform default). */
export const ENABLE_CALL_LIGHT = 'EdgeToEdge.enable(this, SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.light(Color.TRANSPARENT, 0x801b1b1b));';
export const BAR_STYLES = ['light', 'dark', 'auto'];
/** Luma above which `auto` picks the light style (dark icons). */
export const LUMA_THRESHOLD = 0.5;
const BG_COLOR_NAME = 'cl_window_background';
const COLORS_REL = join('app', 'src', 'main', 'res', 'values', 'game_kit_edge_to_edge.xml');

/** Java APIs deprecated for edge-to-edge in Android 15 (API 35). */
export const DEPRECATED_JAVA = [
  'setStatusBarColor', 'setNavigationBarColor', 'setNavigationBarDividerColor', 'setDecorFitsSystemWindows',
  'layoutInDisplayCutoutMode', 'LAYOUT_IN_DISPLAY_CUTOUT_MODE', 'SYSTEM_UI_FLAG_', 'setSystemUiVisibility',
  'FLAG_TRANSLUCENT_STATUS', 'FLAG_TRANSLUCENT_NAVIGATION', 'FLAG_LAYOUT_NO_LIMITS'
];
/** Theme attributes deprecated or ignored with edge-to-edge (API 35/36). */
export const DEPRECATED_THEME_ITEMS = [
  'android:statusBarColor', 'android:navigationBarColor', 'android:navigationBarDividerColor',
  'android:windowTranslucentStatus', 'android:windowTranslucentNavigation',
  'android:windowLayoutInDisplayCutoutMode', 'android:windowOptOutEdgeToEdgeEnforcement'
];

/** Perceived brightness 0..1 of #rrggbb / #rrggbbaa (Rec. 601 luma on sRGB values; alpha ignored). */
export function colorLuma(bg) {
  if (typeof bg !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(bg)) {
    throw new Error(`background color must be #rrggbb or #rrggbbaa, got "${bg}"`);
  }
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 'light' | 'dark' from --style and the background color (`auto`: luma > LUMA_THRESHOLD → light). */
export function resolveBarStyle(style = 'auto', bg = DEFAULT_BACKGROUND) {
  if (!BAR_STYLES.includes(style)) throw new Error(`--style must be light, dark or auto, got "${style}"`);
  if (style !== 'auto') return style;
  return colorLuma(bg) > LUMA_THRESHOLD ? 'light' : 'dark';
}

export function enableCall(style = 'dark') {
  if (style === 'light') return ENABLE_CALL_LIGHT;
  if (style === 'dark') return ENABLE_CALL;
  throw new Error(`bar style must be light or dark, got "${style}"`);
}

/** A single-line EdgeToEdge.enable(this, SystemBarStyle…, SystemBarStyle…) call we may switch. */
const OWN_ENABLE_RE = /EdgeToEdge\.enable\(\s*this\s*,\s*SystemBarStyle\.(?:dark|light)\([^;\n]*\)\s*\)\s*;/g;

const IMPORTS = ['android.graphics.Color', 'androidx.activity.EdgeToEdge', 'androidx.activity.SystemBarStyle'];

function addImports(text, classes) {
  let out = text;
  const missing = classes.filter((c) => !new RegExp(`^import\\s+${c.replace(/\./g, '\\.')}\\s*;`, 'm').test(out));
  if (!missing.length) return out;
  const pkg = /^package\s+[\w.]+\s*;[^\n]*\n/m.exec(out);
  if (!pkg) throw new Error('MainActivity.java: no package declaration');
  const at = pkg.index + pkg[0].length;
  return `${out.slice(0, at)}\n${missing.map((c) => `import ${c};`).join('\n')}\n${out.slice(at)}`;
}

/**
 * MainActivity.java: enables edge-to-edge after super.onCreate and comments out single-line calls of
 * deprecated APIs. Returns `{ text, changed, warnings }`.
 */
export function patchMainActivity(text, style = 'dark') {
  const call = enableCall(style);
  const warnings = [];
  let out = text;
  let changed = false;

  const depRe = new RegExp(DEPRECATED_JAVA.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
  const lines = out.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(\/\/|\*|\/\*|import\b)/.test(line) || !depRe.test(line)) continue;
    if (/^\s*[^;{}]*\);\s*$/.test(line) && !/^\s*(if|for|while|return)\b/.test(line)) {
      lines[i] = line.replace(/^(\s*)(.*)$/, '$1// game-kit edge-to-edge: deprecated on Android 15, removed: $2');
      changed = true;
    } else {
      warnings.push(`MainActivity.java:${i + 1}: deprecated edge-to-edge API, remove by hand: ${line.trim()}`);
    }
  }
  out = lines.join('\n');

  const enables = (out.match(/EdgeToEdge\.enable\(/g) || []).length;
  if (enables > 1) {
    warnings.push(`MainActivity.java: EdgeToEdge.enable is called ${enables} times, keep one (${call})`);
  } else if (enables === 1) {
    const own = out.match(OWN_ENABLE_RE);
    if (own) {
      if (own[0] !== call) {
        out = out.replace(OWN_ENABLE_RE, call);
        out = addImports(out, IMPORTS);
        changed = true;
      }
    } else {
      warnings.push(`MainActivity.java: custom EdgeToEdge.enable call left as is; for ${style} bars use: ${call}`);
    }
  }
  if (!enables) {
    out = addImports(out, IMPORTS);
    const superCall = /^([ \t]*)super\.onCreate\([^)]*\);[^\n]*\n/m.exec(out);
    if (superCall) {
      const at = superCall.index + superCall[0].length;
      out = `${out.slice(0, at)}${superCall[1]}${call}\n${out.slice(at)}`;
    } else {
      const cls = /(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)([ \t]*\}?)/.exec(out);
      if (!cls) throw new Error('MainActivity.java: "class MainActivity extends BridgeActivity {" not found, add EdgeToEdge.enable by hand');
      const body = [
        '',
        '    @Override',
        '    public void onCreate(android.os.Bundle savedInstanceState) {',
        '        super.onCreate(savedInstanceState);',
        `        ${call}`,
        '    }',
        ''
      ].join('\n');
      const closesInline = cls[2].trim() === '}';
      out = out.slice(0, cls.index) + `${cls[1]}${body}${closesInline ? '}' : ''}` + out.slice(cls.index + cls[0].length);
    }
    changed = true;
  }
  return { text: out, changed, warnings };
}

/** app/build.gradle: androidx.activity on the compile classpath (Capacitor has it as `implementation`). */
export function patchAppGradle(text) {
  if (/androidx\.activity:activity[:'"$]/.test(text)) return { text, changed: false };
  const m = /^dependencies\s*\{[^\n]*\n/m.exec(text);
  if (!m) throw new Error('app/build.gradle: no top-level "dependencies {" block found');
  const at = m.index + m[0].length;
  return { text: `${text.slice(0, at)}    ${ACTIVITY_DEP}\n${text.slice(at)}`, changed: true };
}

/** res/values/styles.xml: removes deprecated bar items, sets windowBackground of AppTheme.NoActionBar. */
export function patchStyles(text) {
  let out = text;
  for (const name of DEPRECATED_THEME_ITEMS) {
    const re = new RegExp(`[ \\t]*<item\\s+name="${name.replace('.', '\\.')}"[^>]*>[\\s\\S]*?</item>[ \\t]*\\n?`, 'g');
    out = out.replace(re, '');
  }
  const style = /(<style\s+name="AppTheme\.NoActionBar"[^>]*>)([\s\S]*?)(\n?[ \t]*<\/style>)/.exec(out);
  if (style && !/name="android:windowBackground"/.test(style[2])) {
    const indent = /\n([ \t]+)<item/.exec(style[2])?.[1] || '        ';
    const item = `\n${indent}<item name="android:windowBackground">@color/${BG_COLOR_NAME}</item>`;
    out = out.slice(0, style.index) + style[1] + style[2] + item + style[3] + out.slice(style.index + style[0].length);
  }
  return { text: out, changed: out !== text };
}

/** Converts CSS #rrggbb / #rrggbbaa (as used by Capacitor) to Android XML #rrggbb / #aarrggbb. */
export function toAndroidXmlColor(bg) {
  if (typeof bg !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(bg)) {
    throw new Error(`background color must be #rrggbb or #rrggbbaa, got "${bg}"`);
  }
  if (bg.length === 9) return `#${bg.slice(7, 9)}${bg.slice(1, 7)}`;
  return bg;
}

export function colorsXml(bg = DEFAULT_BACKGROUND) {
  const xmlColor = toAndroidXmlColor(bg);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- game-kit install-edge-to-edge: shown behind the system bars when Capacitor pads the WebView. -->',
    '<resources>',
    `    <color name="${BG_COLOR_NAME}">${xmlColor}</color>`,
    '</resources>',
    ''
  ].join('\n');
}

/** AndroidManifest.xml: android:appCategory="game" on <application>. */
export function patchManifest(text) {
  const warnings = [];
  let out = text;
  if (/android:resizeableActivity\s*=\s*"false"/.test(out)) {
    warnings.push('AndroidManifest.xml: android:resizeableActivity="false" is ignored on Android 16 screens >= 600 dp; remove it and test the layout on a tablet / foldable.');
  }
  const app = /<application\b[^>]*>/.exec(out);
  if (!app) throw new Error('AndroidManifest.xml: no <application> tag');
  if (!/android:appCategory\s*=/.test(app[0])) {
    const tag = app[0].replace(/<application\b/, '<application\n        android:appCategory="game"');
    out = out.slice(0, app.index) + tag + out.slice(app.index + app[0].length);
  } else if (!/android:appCategory\s*=\s*"game"/.test(app[0])) {
    warnings.push('AndroidManifest.xml: android:appCategory is not "game" (games keep orientation limits on Android 16 large screens).');
  }
  return { text: out, changed: out !== text, warnings };
}

/**
 * capacitor.config.json (object): SystemBars.style + initialViewportFitValueHint cover.
 * Without `style` an existing SystemBars.style is kept (missing → DARK); with 'light' / 'dark' it is set
 * to LIGHT / DARK so a re-run with another style switches it.
 */
export function patchCapacitorConfig(config, style) {
  const warnings = [];
  const next = structuredClone(config || {});
  next.plugins ||= {};
  const bars = (next.plugins.SystemBars ||= {});
  let changed = false;
  if (style) {
    if (style !== 'light' && style !== 'dark') throw new Error(`bar style must be light or dark, got "${style}"`);
    const want = style.toUpperCase();
    if (bars.style !== want) {
      if (bars.style && !['DARK', 'LIGHT'].includes(bars.style)) {
        warnings.push(`capacitor.config.json: SystemBars.style "${bars.style}" replaced with "${want}".`);
      }
      bars.style = want;
      changed = true;
    }
  } else if (!bars.style) { bars.style = 'DARK'; changed = true; }
  if (!bars.initialViewportFitValueHint) { bars.initialViewportFitValueHint = 'cover'; changed = true; }
  if (bars.insetsHandling === 'disable') {
    warnings.push('capacitor.config.json: SystemBars.insetsHandling "disable" turns off the safe-area handling; use "css" (default) or "native".');
  }
  return { config: next, changed, warnings };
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

function patchFile(path, fn, log, label, warnings) {
  const before = readFileSync(path, 'utf8');
  const res = fn(before);
  if (res.changed) writeFileSync(path, res.text);
  for (const w of res.warnings || []) warnings.push(w);
  log(`${res.changed ? '✔ updated' : '· ok     '} ${label}`);
  return res.changed;
}

function findStylesFiles(resDir) {
  if (!existsSync(resDir)) return [];
  const dirs = readdirSync(resDir)
    .filter((d) => /^values(?:-.+)?$/.test(d) && statSync(join(resDir, d)).isDirectory())
    .sort((a, b) => (a === 'values' ? -1 : b === 'values' ? 1 : a.localeCompare(b)));
  return dirs.map((d) => ({ dir: d, path: join(resDir, d, 'styles.xml') })).filter((x) => existsSync(x.path));
}

export function installEdgeToEdge({ androidDir = 'android', background, style = 'auto', log = console.log } = {}) {
  const root = resolve(androidDir);
  const project = dirname(root);
  const warnings = [];
  const appGradle = join(root, 'app', 'build.gradle');
  if (!existsSync(appGradle)) throw new Error(`${appGradle} not found (run "npx cap add android" first)`);

  const capConfigPath = join(project, 'capacitor.config.json');
  const capConfig = existsSync(capConfigPath) ? JSON.parse(readFileSync(capConfigPath, 'utf8')) : null;
  const bg = background || capConfig?.android?.backgroundColor || capConfig?.backgroundColor || DEFAULT_BACKGROUND;
  toAndroidXmlColor(bg); // validates before anything is written
  const barStyle = resolveBarStyle(style, bg);
  log(`· style   ${barStyle} bars (${barStyle === 'light' ? 'dark' : 'light'} icons)${style === 'auto' ? `, auto from ${bg}` : ''}`);

  const main = findFile(join(root, 'app', 'src', 'main', 'java'), 'MainActivity.java');
  if (!main) throw new Error('MainActivity.java not found, add EdgeToEdge.enable by hand (README: Edge-to-edge)');
  patchFile(main, (t) => patchMainActivity(t, barStyle), log, `MainActivity.java (EdgeToEdge.enable, ${barStyle})`, warnings);
  patchFile(appGradle, patchAppGradle, log, 'app/build.gradle (androidx.activity)', warnings);

  if (capConfig) {
    const res = patchCapacitorConfig(capConfig, barStyle);
    if (res.changed) writeFileSync(capConfigPath, `${JSON.stringify(res.config, null, 2)}\n`);
    warnings.push(...res.warnings);
    log(`${res.changed ? '✔ updated' : '· ok     '} capacitor.config.json (SystemBars ${barStyle.toUpperCase()})`);
  } else {
    warnings.push(`capacitor.config.json not found: set plugins.SystemBars.style = "${barStyle.toUpperCase()}" and initialViewportFitValueHint = "cover" by hand.`);
  }

  const colorsText = colorsXml(bg);
  const colors = join(root, COLORS_REL);
  mkdirSync(dirname(colors), { recursive: true });
  const colorsChanged = !existsSync(colors) || readFileSync(colors, 'utf8') !== colorsText;
  if (colorsChanged) writeFileSync(colors, colorsText);
  log(`${colorsChanged ? '✔ updated' : '· ok     '} res/values/game_kit_edge_to_edge.xml (${toAndroidXmlColor(bg)})`);

  const resDir = join(root, 'app', 'src', 'main', 'res');
  const stylesFiles = findStylesFiles(resDir);
  if (!existsSync(join(resDir, 'values', 'styles.xml'))) {
    warnings.push('res/values/styles.xml not found: set android:windowBackground of the app theme by hand.');
  }
  for (const { dir, path } of stylesFiles) {
    patchFile(path, patchStyles, log, `res/${dir}/styles.xml (bar items, windowBackground)`, warnings);
  }

  const manifest = join(root, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (existsSync(manifest)) patchFile(manifest, patchManifest, log, 'AndroidManifest.xml (appCategory="game")', warnings);
  else warnings.push('AndroidManifest.xml not found.');

  const html = join(project, 'index.html');
  if (existsSync(html)) {
    patchFile(html, (t) => { const r = patchViewportMeta(t); return { text: r.html, changed: r.changed }; }, log, 'index.html (viewport-fit=cover)', warnings);
  } else {
    warnings.push('index.html not found next to android/: add viewport-fit=cover to the viewport meta tag by hand.');
  }

  for (const w of warnings) log(`! ${w}`);
  return { mainActivity: main, style: barStyle, background: bg, warnings };
}

export function parseArgs(argv) {
  const out = { androidDir: 'android', background: undefined, style: 'auto' };
  const style = (val, flag) => {
    if (!BAR_STYLES.includes(val)) throw new Error(`${flag} must be light, dark or auto (got "${val ?? ''}")`);
    return val;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--bg') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) throw new Error('--bg requires a color value (e.g. --bg #0d0a24)');
      out.background = val;
      i += 1;
    } else if (a.startsWith('--bg=')) {
      const val = a.slice(5);
      if (!val) throw new Error('--bg= requires a color value (e.g. --bg=#0d0a24)');
      out.background = val;
    } else if (a === '--style') {
      out.style = style(argv[i + 1], '--style');
      i += 1;
    } else if (a.startsWith('--style=')) {
      out.style = style(a.slice(8), '--style=');
    } else if (!a.startsWith('--')) {
      out.androidDir = a;
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    installEdgeToEdge(parseArgs(process.argv.slice(2)));
    console.log('Edge-to-edge installed. Next: npm run build && npx cap sync android, then check the game on API 35 (gestures + 3-button navigation, display cutout).');
  } catch (e) {
    console.error(`install-edge-to-edge: ${e.message}`);
    process.exit(1);
  }
}

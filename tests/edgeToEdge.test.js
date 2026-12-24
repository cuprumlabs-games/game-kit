import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  readSafeInsets, setSafeInsets, clearSafeInsets, hasViewportFitCover, patchViewportMeta, INSET_VARS
} from '../src/insets.js';
import * as kit from '../src/index.js';
import {
  patchMainActivity, patchAppGradle, patchStyles, patchManifest, patchCapacitorConfig,
  installEdgeToEdge, colorsXml, toAndroidXmlColor, parseArgs, ENABLE_CALL, ENABLE_CALL_LIGHT, ACTIVITY_DEP,
  colorLuma, resolveBarStyle, enableCall
} from '../tools/install-edge-to-edge.mjs';
import { PROFILES } from '../tools/screens-edge-to-edge.mjs';
import { installAgeSignals } from '../tools/install-age-signals.mjs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rule = (sel) => {
  const m = new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  assert.ok(m, `rule ${sel}`);
  return m[1];
};

// --- CSS

test('styles.css: --cl-inset-* = max(env(), Capacitor --safe-area-inset-*), old --safe-* names kept', () => {
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.match(css, new RegExp(`--cl-inset-${side}: max\\(env\\(safe-area-inset-${side}, 0px\\), var\\(--safe-area-inset-${side}, 0px\\)\\);`));
    assert.match(css, new RegExp(`--safe-${side}: var\\(--cl-inset-${side}\\);`));
  }
  // env() is read only in :root, everything else goes through the variables
  const outsideRoot = css.replace(/:root\s*\{[^}]*\}/, '');
  assert.doesNotMatch(outsideRoot, /env\(/);
});

test('styles.css: HUD, overlays (home, shop, settings, dialogs), toasts and the mock ad stay inside the safe area', () => {
  const hud = rule('.hud');
  assert.match(hud, /top: calc\(var\(--safe-top\) \+ 10px\)/);
  assert.match(hud, /var\(--safe-left\)/);
  assert.match(hud, /var\(--safe-right\)/);
  assert.match(rule('.hud-center'), /left: calc\(50% \+ \(var\(--safe-left\) - var\(--safe-right\)\) \/ 2\)/);
  assert.match(rule('.gk-coach-bubble'), /width: min\(340px, calc\(100vw - var\(--safe-left\) - var\(--safe-right\) - 24px\)\)/);
  const overlay = rule('.overlay');
  for (const side of ['top', 'right', 'bottom', 'left']) assert.match(overlay, new RegExp(`var\\(--safe-${side}\\)`), `overlay ${side}`);
  assert.match(rule('.toast'), /bottom: calc\(var\(--safe-bottom\) \+ 22px\)/);
  assert.match(rule('.toast'), /max-width: calc\(100vw - var\(--safe-left\) - var\(--safe-right\)/);
  assert.match(rule('.toast.top'), /top: calc\(var\(--safe-top\) \+ 22px\)/);
  assert.match(rule('.ad-tag'), /left: calc\(var\(--safe-left\) \+ 14px\)/);
  assert.match(rule('.ad-mock'), /padding: var\(--safe-top\) var\(--safe-right\) var\(--safe-bottom\) var\(--safe-left\)/);
  // cards scroll inside the padded overlay, so their buttons never reach the bars
  assert.match(rule('.card'), /max-height: 100%/);
});

test('example index.html uses viewport-fit=cover', () => {
  const html = readFileSync(new URL('../examples/minimal/index.html', import.meta.url), 'utf8');
  assert.equal(hasViewportFitCover(html), true);
});

// --- insets.js

test('patchViewportMeta / hasViewportFitCover', () => {
  const base = '<html><head>\n<meta name="viewport" content="width=device-width, initial-scale=1">\n</head></html>';
  assert.equal(hasViewportFitCover(base), false);
  const { html, changed } = patchViewportMeta(base);
  assert.equal(changed, true);
  assert.match(html, /content="width=device-width,initial-scale=1,viewport-fit=cover"/);
  assert.equal(hasViewportFitCover(html), true);
  assert.equal(patchViewportMeta(html).changed, false);
  const auto = patchViewportMeta("<meta name='viewport' content='width=device-width,viewport-fit=auto'>");
  assert.match(auto.html, /content='width=device-width,viewport-fit=cover'/);
  const none = patchViewportMeta('<!doctype html><html><head><title>x</title></head></html>');
  assert.match(none.html, /<head>\n<meta name="viewport" content="[^"]*viewport-fit=cover">/);
  const unquoted = '<head><meta name=viewport content="width=device-width,initial-scale=1"></head>';
  assert.equal(hasViewportFitCover(unquoted), false);
  const patchedUnquoted = patchViewportMeta(unquoted);
  assert.equal(patchedUnquoted.changed, true);
  assert.equal(hasViewportFitCover(patchedUnquoted.html), true);
  const unquotedBoth = patchViewportMeta('<head><meta name=viewport content=width=device-width,initial-scale=1></head>');
  assert.equal(hasViewportFitCover(unquotedBoth.html), true);
  assert.equal(hasViewportFitCover('<head><meta name=viewport-extra content="viewport-fit=cover"></head>'), false);
  assert.throws(() => patchViewportMeta('<p>no head</p>'), /no <head>/);
});

test('readSafeInsets: zeros without a DOM, probe values with one; setSafeInsets / clearSafeInsets', () => {
  assert.deepEqual(readSafeInsets(undefined), { top: 0, right: 0, bottom: 0, left: 0 });
  const removed = [];
  const props = new Map();
  const root = { style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } };
  let probeCss = '';
  const doc = {
    body: { appendChild: () => {} },
    documentElement: root,
    createElement: () => ({ style: { set cssText(v) { probeCss = v; } }, remove: () => removed.push(1) }),
    defaultView: { getComputedStyle: () => ({ paddingTop: '32px', paddingRight: '0px', paddingBottom: '48.5px', paddingLeft: 'auto' }) }
  };
  assert.deepEqual(readSafeInsets(doc), { top: 32, right: 0, bottom: 48.5, left: 0 });
  assert.match(probeCss, /var\(--cl-inset-top, env\(safe-area-inset-top, 0px\)\)/);
  assert.equal(removed.length, 1);

  setSafeInsets({ top: 32, bottom: '3rem', left: -5 }, root);
  assert.equal(props.get(INSET_VARS.top), '32px');
  assert.equal(props.get(INSET_VARS.bottom), '3rem');
  assert.equal(props.get(INSET_VARS.left), '0px');
  assert.equal(props.has(INSET_VARS.right), false);
  clearSafeInsets(root);
  assert.equal(props.size, 0);
  assert.equal(setSafeInsets({ top: 1 }, null), false);
  assert.equal(setSafeInsets(null, root), false);
  assert.equal(setSafeInsets({ top: Number.NaN, right: Number.POSITIVE_INFINITY }, root), true);
  assert.equal(props.has(INSET_VARS.top), false);
  assert.equal(props.has(INSET_VARS.right), false);
});

test('kit index exports the insets helpers', () => {
  assert.equal(typeof kit.readSafeInsets, 'function');
  assert.equal(typeof kit.setSafeInsets, 'function');
  assert.equal(typeof kit.patchViewportMeta, 'function');
});

// --- Android installer

const MAIN = 'package pl.cuprumlabs.demo;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n';

test('patchMainActivity: EdgeToEdge.enable after super.onCreate, imports, idempotent', () => {
  const { text, changed } = patchMainActivity(MAIN);
  assert.equal(changed, true);
  for (const c of ['android.graphics.Color', 'androidx.activity.EdgeToEdge', 'androidx.activity.SystemBarStyle']) {
    assert.match(text, new RegExp(`import ${c.replace(/\./g, '\\.')};`));
  }
  assert.match(text, /super\.onCreate\(savedInstanceState\);\n\s+EdgeToEdge\.enable\(this, SystemBarStyle\.dark\(Color\.TRANSPARENT\), SystemBarStyle\.dark\(Color\.TRANSPARENT\)\);/);
  assert.equal((text.match(/\{/g) || []).length, (text.match(/\}/g) || []).length);
  assert.equal(patchMainActivity(text).changed, false);

  const existing = [
    'package a.b;',
    'import android.os.Bundle;',
    'import com.getcapacitor.BridgeActivity;',
    'public class MainActivity extends BridgeActivity {',
    '    @Override',
    '    public void onCreate(Bundle b) {',
    '        registerPlugin(X.class);',
    '        super.onCreate(b);',
    '        getWindow().setStatusBarColor(Color.BLACK);',
    '        getWindow().setNavigationBarColor(0xff000000);',
    '        if (x) getWindow().getAttributes().layoutInDisplayCutoutMode =',
    '            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;',
    '    }',
    '}',
    ''
  ].join('\n');
  const res = patchMainActivity(existing);
  assert.match(res.text, /registerPlugin\(X\.class\);\n        super\.onCreate\(b\);\n        EdgeToEdge\.enable\(/);
  assert.match(res.text, /\/\/ game-kit edge-to-edge: deprecated on Android 15, removed: getWindow\(\)\.setStatusBarColor/);
  assert.match(res.text, /\/\/ game-kit edge-to-edge: deprecated on Android 15, removed: getWindow\(\)\.setNavigationBarColor/);
  assert.equal(res.warnings.length, 2, res.warnings.join('\n')); // the multi-line statement is reported, not edited
  assert.match(res.warnings[0], /MainActivity\.java:11/);
  assert.throws(() => patchMainActivity('package a;\nclass Foo {}\n'), /EdgeToEdge\.enable by hand/);
});

test('patchAppGradle adds androidx.activity once', () => {
  const g = "dependencies {\n    implementation 'x:y:1'\n}\n";
  const { text, changed } = patchAppGradle(g);
  assert.equal(changed, true);
  assert.match(text, /dependencies \{\n    implementation "androidx\.activity:activity:\$androidxActivityVersion"\n/);
  assert.equal(patchAppGradle(text).changed, false);
  assert.equal(patchAppGradle("dependencies {\n  implementation 'androidx.activity:activity:1.11.0'\n}\n").changed, false);
});

const CAP_STYLES = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
        <item name="android:navigationBarColor">
            #000000
        </item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
    </style>
</resources>`;

test('patchStyles: drops deprecated bar items, sets windowBackground of AppTheme.NoActionBar', () => {
  const { text, changed } = patchStyles(CAP_STYLES);
  assert.equal(changed, true);
  assert.doesNotMatch(text, /statusBarColor|navigationBarColor|windowLayoutInDisplayCutoutMode/);
  assert.match(text, /<item name="android:background">@null<\/item>\n        <item name="android:windowBackground">@color\/cl_window_background<\/item>\n    <\/style>/);
  assert.equal(text.split('windowBackground').length, 2);
  assert.match(text, /NoActionBarLaunch[\s\S]*@drawable\/splash/);
  assert.equal(patchStyles(text).changed, false);
});

test('patchManifest: appCategory="game", warns about resizeableActivity="false"', () => {
  const m = '<manifest>\n    <application\n        android:allowBackup="true"\n        android:theme="@style/AppTheme">\n        <activity android:name=".MainActivity" android:screenOrientation="portrait" android:resizeableActivity="false"/>\n    </application>\n</manifest>';
  const { text, changed, warnings } = patchManifest(m);
  assert.equal(changed, true);
  assert.match(text, /<application\n        android:appCategory="game"\n        android:allowBackup="true"/);
  assert.match(text, /android:screenOrientation="portrait"/); // still honored on phones
  assert.equal(warnings.length, 1);
  assert.equal(patchManifest(text).changed, false);
  assert.match(patchManifest('<application android:appCategory="social">').warnings[0], /not "game"/);
});

test('patchCapacitorConfig: SystemBars style DARK + viewport hint, keeps own values', () => {
  const { config, changed } = patchCapacitorConfig({ appId: 'pl.cuprumlabs.x', plugins: { SystemBars: { insetsHandling: 'native' } } });
  assert.equal(changed, true);
  assert.deepEqual(config.plugins.SystemBars, { insetsHandling: 'native', style: 'DARK', initialViewportFitValueHint: 'cover' });
  assert.equal(patchCapacitorConfig(config).changed, false);
  assert.equal(patchCapacitorConfig({ plugins: { SystemBars: { style: 'LIGHT' } } }).config.plugins.SystemBars.style, 'LIGHT');
  assert.equal(patchCapacitorConfig({ plugins: { SystemBars: { insetsHandling: 'disable' } } }).warnings.length, 1);
});

test('installEdgeToEdge patches a Capacitor project (together with install-age-signals)', () => {
  const project = mkdtempSync(join(tmpdir(), 'gk-e2e-'));
  try {
    const android = join(project, 'android');
    const javaDir = join(android, 'app', 'src', 'main', 'java', 'pl', 'cuprumlabs', 'demo');
    const resDir = join(android, 'app', 'src', 'main', 'res', 'values');
    mkdirSync(javaDir, { recursive: true });
    mkdirSync(resDir, { recursive: true });
    writeFileSync(join(javaDir, 'MainActivity.java'), MAIN);
    writeFileSync(join(android, 'app', 'build.gradle'), "dependencies {\n    implementation 'x:y:1'\n}\n");
    writeFileSync(join(resDir, 'styles.xml'), CAP_STYLES);
    writeFileSync(join(android, 'app', 'src', 'main', 'AndroidManifest.xml'), '<manifest>\n    <application android:label="x">\n    </application>\n</manifest>\n');
    writeFileSync(join(project, 'capacitor.config.json'), JSON.stringify({ appId: 'pl.cuprumlabs.demo', android: { backgroundColor: '#170f38' } }));
    writeFileSync(join(project, 'index.html'), '<head>\n<meta name="viewport" content="width=device-width,initial-scale=1">\n</head>\n');

    installAgeSignals({ androidDir: android, log: () => {} });
    const log = [];
    const res = installEdgeToEdge({ androidDir: android, log: (m) => log.push(m) });
    installEdgeToEdge({ androidDir: android, log: () => {} }); // idempotent
    assert.deepEqual(res.warnings, []);

    const act = readFileSync(join(javaDir, 'MainActivity.java'), 'utf8');
    assert.match(act, /registerPlugin\(AgeSignalsPlugin\.class\);\n\s+super\.onCreate\(savedInstanceState\);\n\s+EdgeToEdge\.enable\(/);
    assert.equal(act.split(ENABLE_CALL).length, 2);
    assert.equal(readFileSync(join(android, 'app', 'build.gradle'), 'utf8').split(ACTIVITY_DEP).length, 2);
    const colors = join(resDir, 'game_kit_edge_to_edge.xml');
    assert.ok(existsSync(colors));
    assert.match(readFileSync(colors, 'utf8'), /<color name="cl_window_background">#170f38<\/color>/);
    assert.match(readFileSync(join(resDir, 'styles.xml'), 'utf8'), /@color\/cl_window_background/);
    assert.match(readFileSync(join(android, 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8'), /android:appCategory="game"/);
    const cap = JSON.parse(readFileSync(join(project, 'capacitor.config.json'), 'utf8'));
    assert.equal(cap.plugins.SystemBars.style, 'DARK');
    assert.equal(cap.android.backgroundColor, '#170f38');
    assert.equal(hasViewportFitCover(readFileSync(join(project, 'index.html'), 'utf8')), true);
    assert.ok(log.some((l) => l.startsWith('✔ updated') && l.includes('MainActivity')));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

// --- bar style (light / dark / auto)

test('resolveBarStyle: auto from background luma (Pixgrid light, Snapblok dark), explicit styles, errors', () => {
  assert.equal(resolveBarStyle('auto', '#f6f2ea'), 'light'); // Pixgrid
  assert.equal(resolveBarStyle('auto', '#0d0a24'), 'dark'); // Snapblok
  assert.equal(resolveBarStyle(undefined, '#ffffff'), 'light');
  assert.equal(resolveBarStyle('auto', '#170f38cc'), 'dark'); // alpha ignored
  assert.equal(resolveBarStyle('auto'), 'dark'); // DEFAULT_BACKGROUND
  assert.equal(resolveBarStyle('light', '#000000'), 'light');
  assert.equal(resolveBarStyle('dark', '#ffffff'), 'dark');
  assert.ok(colorLuma('#808080') > 0.5 && colorLuma('#7f7f7f') < 0.5);
  assert.ok(Math.abs(colorLuma('#ffffff') - 1) < 1e-9 && colorLuma('#000000') === 0);
  assert.throws(() => resolveBarStyle('sepia', '#ffffff'), /light, dark or auto/);
  assert.throws(() => resolveBarStyle('auto', 'white'), /#rrggbb/);
  assert.equal(enableCall('dark'), ENABLE_CALL);
  assert.equal(ENABLE_CALL_LIGHT, 'EdgeToEdge.enable(this, SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.light(Color.TRANSPARENT, 0x801b1b1b));');
  assert.throws(() => enableCall('auto'), /light or dark/);

  assert.equal(parseArgs(['--style', 'light']).style, 'light');
  assert.equal(parseArgs(['--style=dark', 'a']).style, 'dark');
  assert.equal(parseArgs([]).style, 'auto');
  assert.throws(() => parseArgs(['--style']), /--style must be/);
  assert.throws(() => parseArgs(['--style=blue']), /--style= must be/);
});

test('patchMainActivity: light style, switching back and forth without duplicates, custom calls left alone', () => {
  const light = patchMainActivity(MAIN, 'light');
  assert.equal(light.changed, true);
  assert.equal(light.text.split(ENABLE_CALL_LIGHT).length, 2);
  assert.equal(patchMainActivity(light.text, 'light').changed, false);

  const dark = patchMainActivity(light.text, 'dark');
  assert.equal(dark.changed, true);
  assert.equal(dark.text.split(ENABLE_CALL).length, 2);
  assert.doesNotMatch(dark.text, /SystemBarStyle\.light/);
  assert.equal((dark.text.match(/EdgeToEdge\.enable\(/g) || []).length, 1);
  assert.equal(patchMainActivity(dark.text, 'light').text, light.text);

  // hand-written Pixgrid-style fix with other args is switched too (single line, our shape)
  const pixgrid = MAIN.replace('BridgeActivity {}', 'BridgeActivity {\n  public void onCreate(android.os.Bundle b) {\n    super.onCreate(b);\n    EdgeToEdge.enable(this, SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT));\n  }\n}');
  const fixed = patchMainActivity(pixgrid, 'light');
  assert.equal(fixed.changed, true);
  assert.equal(fixed.text.split(ENABLE_CALL_LIGHT).length, 2);
  assert.match(fixed.text, /import androidx\.activity\.SystemBarStyle;/);

  // custom call (other shape) and duplicate calls: warning, no edit
  const custom = MAIN.replace('BridgeActivity {}', 'BridgeActivity {\n  public void onCreate(android.os.Bundle b) {\n    super.onCreate(b);\n    EdgeToEdge.enable(this);\n  }\n}');
  const c = patchMainActivity(custom, 'light');
  assert.equal(c.changed, false);
  assert.match(c.warnings[0], /custom EdgeToEdge\.enable/);
  const twice = light.text.replace(ENABLE_CALL_LIGHT, `${ENABLE_CALL_LIGHT}\n        ${ENABLE_CALL}`);
  const t = patchMainActivity(twice, 'light');
  assert.equal(t.changed, false);
  assert.match(t.warnings[0], /called 2 times/);
});

test('patchCapacitorConfig: explicit style sets LIGHT / DARK and switches, warns when replacing DEFAULT', () => {
  const light = patchCapacitorConfig({ plugins: { SystemBars: { style: 'DARK' } } }, 'light');
  assert.equal(light.changed, true);
  assert.equal(light.config.plugins.SystemBars.style, 'LIGHT');
  assert.deepEqual(light.warnings, []);
  assert.equal(patchCapacitorConfig(light.config, 'light').changed, false);
  assert.equal(patchCapacitorConfig(light.config, 'dark').config.plugins.SystemBars.style, 'DARK');
  const def = patchCapacitorConfig({ plugins: { SystemBars: { style: 'DEFAULT' } } }, 'dark');
  assert.equal(def.config.plugins.SystemBars.style, 'DARK');
  assert.match(def.warnings[0], /"DEFAULT" replaced/);
  assert.throws(() => patchCapacitorConfig({}, 'auto'), /light or dark/);
});

function makeProject(prefix, capConfig) {
  const project = mkdtempSync(join(tmpdir(), prefix));
  const android = join(project, 'android');
  const javaDir = join(android, 'app', 'src', 'main', 'java', 'pl', 'cuprumlabs', 'demo');
  const resDir = join(android, 'app', 'src', 'main', 'res', 'values');
  mkdirSync(javaDir, { recursive: true });
  mkdirSync(resDir, { recursive: true });
  writeFileSync(join(javaDir, 'MainActivity.java'), MAIN);
  writeFileSync(join(android, 'app', 'build.gradle'), "dependencies {\n    implementation 'x:y:1'\n}\n");
  writeFileSync(join(resDir, 'styles.xml'), CAP_STYLES);
  writeFileSync(join(android, 'app', 'src', 'main', 'AndroidManifest.xml'), '<manifest>\n    <application android:label="x">\n    </application>\n</manifest>\n');
  writeFileSync(join(project, 'capacitor.config.json'), JSON.stringify(capConfig));
  writeFileSync(join(project, 'index.html'), '<head>\n<meta name="viewport" content="width=device-width,initial-scale=1">\n</head>\n');
  return { project, android, main: join(javaDir, 'MainActivity.java'), cap: join(project, 'capacitor.config.json') };
}

test('installEdgeToEdge: auto picks light for Pixgrid #f6f2ea, re-run with --style dark switches, idempotent', () => {
  const p = makeProject('gk-e2e-light-', { appId: 'pl.cuprumlabs.pixgrid', android: { backgroundColor: '#f6f2ea' } });
  try {
    const res = installEdgeToEdge({ androidDir: p.android, log: () => {} });
    assert.equal(res.style, 'light');
    assert.deepEqual(res.warnings, []);
    let act = readFileSync(p.main, 'utf8');
    assert.equal(act.split(ENABLE_CALL_LIGHT).length, 2);
    assert.equal(JSON.parse(readFileSync(p.cap, 'utf8')).plugins.SystemBars.style, 'LIGHT');

    const again = [];
    installEdgeToEdge({ androidDir: p.android, log: (m) => again.push(m) });
    assert.equal(readFileSync(p.main, 'utf8'), act);
    assert.ok(!again.some((l) => l.startsWith('✔ updated')), again.join('\n'));

    assert.equal(installEdgeToEdge({ androidDir: p.android, style: 'dark', log: () => {} }).style, 'dark');
    act = readFileSync(p.main, 'utf8');
    assert.equal(act.split(ENABLE_CALL).length, 2);
    assert.equal((act.match(/EdgeToEdge\.enable\(/g) || []).length, 1);
    assert.equal(JSON.parse(readFileSync(p.cap, 'utf8')).plugins.SystemBars.style, 'DARK');

    // --bg overrides the config color for auto; Snapblok's #0d0a24 → dark
    assert.equal(installEdgeToEdge({ androidDir: p.android, background: '#0d0a24', log: () => {} }).style, 'dark');
    assert.equal(installEdgeToEdge({ androidDir: p.android, background: '#ffffff', log: () => {} }).style, 'light');
    assert.equal(readFileSync(p.main, 'utf8').split(ENABLE_CALL_LIGHT).length, 2);
  } finally {
    rmSync(p.project, { recursive: true, force: true });
  }
});

test('installEdgeToEdge: invalid color fails before anything is written', () => {
  const p = makeProject('gk-e2e-bad-', { android: { backgroundColor: '#0d0a24' } });
  try {
    assert.throws(() => installEdgeToEdge({ androidDir: p.android, background: 'white', log: () => {} }), /#rrggbb/);
    assert.equal(readFileSync(p.main, 'utf8'), MAIN);
  } finally {
    rmSync(p.project, { recursive: true, force: true });
  }
});

test('installEdgeToEdge: missing android/ project', () => {
  assert.throws(() => installEdgeToEdge({ androidDir: join(tmpdir(), 'gk-missing-android'), log: () => {} }), /not found/);
});

test('installEdgeToEdge: 8-digit CSS alpha -> Android #aarrggbb, values-* style variants, parseArgs', () => {
  assert.equal(toAndroidXmlColor('#170f38'), '#170f38');
  assert.equal(toAndroidXmlColor('#170f38cc'), '#cc170f38');
  assert.match(colorsXml('#170f38cc'), /<color name="cl_window_background">#cc170f38<\/color>/);
  assert.throws(() => toAndroidXmlColor('red'), /#rrggbb/);

  assert.deepEqual(parseArgs(['my-android', '--bg=#112233']), { androidDir: 'my-android', background: '#112233', style: 'auto' });
  assert.deepEqual(parseArgs(['--bg', '#112233', 'my-android']), { androidDir: 'my-android', background: '#112233', style: 'auto' });
  assert.throws(() => parseArgs(['--bg']), /--bg requires/);
  assert.throws(() => parseArgs(['--bg', '--other']), /--bg requires/);
  assert.throws(() => parseArgs(['--bg=']), /--bg= requires/);

  const project = mkdtempSync(join(tmpdir(), 'gk-e2e-var-'));
  try {
    const android = join(project, 'android');
    const javaDir = join(android, 'app', 'src', 'main', 'java', 'pl', 'cuprumlabs', 'demo');
    const resDir = join(android, 'app', 'src', 'main', 'res');
    mkdirSync(javaDir, { recursive: true });
    mkdirSync(join(resDir, 'values'), { recursive: true });
    mkdirSync(join(resDir, 'values-v27'), { recursive: true });
    mkdirSync(join(resDir, 'values-night'), { recursive: true });
    writeFileSync(join(javaDir, 'MainActivity.java'), MAIN);
    writeFileSync(join(android, 'app', 'build.gradle'), "dependencies {\n    implementation 'x:y:1'\n}\n");
    writeFileSync(join(resDir, 'values', 'styles.xml'), CAP_STYLES);
    writeFileSync(join(resDir, 'values-v27', 'styles.xml'), '<resources><style name="AppTheme.NoActionBar"><item name="android:navigationBarColor">#000</item></style></resources>');
    writeFileSync(join(resDir, 'values-night', 'styles.xml'), '<resources><style name="AppTheme"><item name="android:statusBarColor">#000</item></style></resources>');
    writeFileSync(join(android, 'app', 'src', 'main', 'AndroidManifest.xml'), '<manifest><application android:label="x"/></manifest>');
    writeFileSync(join(project, 'capacitor.config.json'), JSON.stringify({ backgroundColor: '#170f38cc' }));
    writeFileSync(join(project, 'index.html'), '<head><meta name=viewport content="width=device-width"></head>');

    installEdgeToEdge({ androidDir: android, log: () => {} });
    assert.match(readFileSync(join(resDir, 'values', 'game_kit_edge_to_edge.xml'), 'utf8'), /#cc170f38/);
    const v27 = readFileSync(join(resDir, 'values-v27', 'styles.xml'), 'utf8');
    assert.doesNotMatch(v27, /navigationBarColor/);
    assert.match(v27, /windowBackground/);
    const night = readFileSync(join(resDir, 'values-night', 'styles.xml'), 'utf8');
    assert.doesNotMatch(night, /statusBarColor/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('screens-edge-to-edge exports PROFILES without requiring Playwright at import time', () => {
  assert.ok(Array.isArray(PROFILES) && PROFILES.length >= 3);
});

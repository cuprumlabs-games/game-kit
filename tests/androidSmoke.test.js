// tools/android-smoke.sh on sample logcat output, with a fake `adb` (tests/fixtures/fake-adb)
// and an instant `sleep` on PATH. No emulator needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../tools/android-smoke.sh', import.meta.url));
const FAKE = fileURLToPath(new URL('./fixtures/fake-adb/', import.meta.url));
const PKG = 'pl.cuprumlabs.demo';

// Real line shapes: Capacitor/Console (release build with loggingBehavior "production"),
// ActivityManager kill by dying GMS (Pourly run 51251738413), launcher ANR (Pourly CI).
const BOOT = [
  '12-23 10:00:01.000  1234  1250 I ActivityManager: Start proc 4321:pl.cuprumlabs.demo/u0a190 for next-top-activity {pl.cuprumlabs.demo/pl.cuprumlabs.demo.MainActivity}',
  '12-23 10:00:03.100  4321  4321 I Capacitor: Starting BridgeActivity'
].join('\n');
const consoleLine = (msg) => `12-23 10:00:05.200  4321  4321 I Capacitor/Console: File: https://localhost/ - Line 1 - Msg: ${msg}`;
const ADMOB = `${BOOT}\n${consoleLine('CL_SMOKE ads=admob')}\n`;
const LAUNCHER_ANR = [
  '12-23 10:00:20.000  1234  1260 E ActivityManager: ANR in com.google.android.apps.nexuslauncher (com.google.android.apps.nexuslauncher/.NexusLauncherActivity)',
  '12-23 10:00:20.001  1234  1260 E ActivityManager: PID: 2222',
  '12-23 10:00:20.002  1234  1260 E ActivityManager: Reason: Input dispatching timed out'
].join('\n');
const DYING_GMS = '12-23 10:00:09.000  1234  1270 I ActivityManager: Killing 4321:pl.cuprumlabs.demo/u0a190 (adj 0): depends on provider com.google.android.gms/.fonts.provider.FontsProvider in dying proc com.google.android.gms (adj 100)';
const MAIN_WINDOW = `  mCurrentFocus=Window{a1b2 u0 ${PKG}/${PKG}.MainActivity}\n  mFocusedApp=ActivityRecord{c3d4 u0 ${PKG}/.MainActivity t12}\n`;
const LAUNCHER_DIALOG_WINDOW = [
  '  mCurrentFocus=Window{e5f6 u0 Application Not Responding: com.google.android.apps.nexuslauncher}',
  `  mFocusedApp=ActivityRecord{c3d4 u0 ${PKG}/.MainActivity t12}`,
  ''
].join('\n');

/** files: { 'logcat.txt': '…', 'pid.1.txt': '', … }; config: write capacitor.config.json with appId. */
function run(files = {}, { env = {}, config = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gk-smoke-'));
  const bin = join(root, 'bin');
  const adbDir = join(root, 'adb');
  const game = join(root, 'game');
  mkdirSync(bin); mkdirSync(adbDir); mkdirSync(game);
  for (const f of ['adb', 'sleep']) { copyFileSync(join(FAKE, f), join(bin, f)); chmodSync(join(bin, f), 0o755); }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(adbDir, name), text);
  if (config) {
    const assets = join(game, 'android/app/src/main/assets');
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(assets, 'capacitor.config.json'), JSON.stringify({ appId: PKG, appName: 'Demo', webDir: 'dist' }));
  }
  const apk = join(game, 'app-release.apk');
  writeFileSync(apk, 'apk');
  const marker = join(root, 'started');
  const r = spawnSync('bash', [SCRIPT, apk], {
    cwd: game,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_ADB_DIR: adbDir,
      FAKE_PKG: PKG,
      SMOKE_STARTED_MARKER: marker,
      SMOKE_WATCH_SECONDS: '6',
      SMOKE_ADS_SECONDS: '10',
      SMOKE_GMS_WAIT_SECONDS: '20',
      SMOKE_GMS_STABLE_SECONDS: '5',
      ...env
    }
  });
  const calls = existsSync(join(adbDir, 'calls.log')) ? readFileSync(join(adbDir, 'calls.log'), 'utf8') : '';
  const state = existsSync(join(adbDir, 'state.json')) ? JSON.parse(readFileSync(join(adbDir, 'state.json'), 'utf8')) : {};
  return { code: r.status, out: r.stdout, err: r.stderr, calls, state, marker: existsSync(marker) };
}

test('success: CL_SMOKE ads=admob, app running, MainActivity focused', () => {
  const r = run({ 'logcat.txt': ADMOB });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /game-kit ads status after \d+s: admob/);
  assert.match(r.out, /SMOKE OK: pl\.cuprumlabs\.demo running \(pid 4321\), ads=admob/);
  assert.ok(r.marker, 'SMOKE_STARTED_MARKER created');
  assert.match(r.calls, /^install -r .*app-release\.apk$/m);
  assert.match(r.calls, /^shell am start -W -n pl\.cuprumlabs\.demo\/\.MainActivity$/m);
  assert.equal(r.state.launches, 1);
});

test('success: consent error keeps AdMob ("admob, consent: …")', () => {
  const r = run({ 'logcat.txt': `${BOOT}\n${consoleLine('CL_SMOKE ads=admob, consent: Error 3 publisher misconfiguration')}\n` });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /ads=admob, consent: Error 3 publisher misconfiguration/);
});

test('failure: ads=demo (the "Reklama · demo" bug)', () => {
  const r = run({ 'logcat.txt': `${BOOT}\n${consoleLine('CL_SMOKE ads=demo')}\n` });
  assert.equal(r.code, 1);
  assert.match(r.err, /SMOKE FAIL: game-kit ads do not work: ads=demo/);
  assert.match(r.err, /CL_SMOKE ads=demo/, 'dump shows the CL_SMOKE line');
});

test('failure: ads=unavailable (AdMob plugin missing on device)', () => {
  const r = run({ 'logcat.txt': `${BOOT}\n${consoleLine('CL_SMOKE ads=unavailable: no AdMob plugin')}\n` });
  assert.equal(r.code, 1);
  assert.match(r.err, /ads do not work: ads=unavailable: no AdMob plugin/);
});

test('failure: no CL_SMOKE line (game not wired or console logging off)', () => {
  const r = run({ 'logcat.txt': `${BOOT}\n` });
  assert.equal(r.code, 1);
  assert.match(r.err, /no 'CL_SMOKE ads=…' line in logcat after 10s/);
});

test('launcher ANR (another app) over MainActivity: warning, dialog closed, pass', () => {
  const r = run({ 'logcat.txt': `${ADMOB}${LAUNCHER_ANR}\n`, 'window.txt': LAUNCHER_DIALOG_WINDOW });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /::warning::Another app's system dialog covers pl\.cuprumlabs\.demo/);
  assert.equal(r.state.closedDialogs, 1);
});

test('failure: ANR of the game itself', () => {
  const anr = '12-23 10:00:20.000  1234  1260 E ActivityManager: ANR in pl.cuprumlabs.demo (pl.cuprumlabs.demo/.MainActivity)';
  const r = run({ 'logcat.txt': `${ADMOB}${anr}\n` });
  assert.equal(r.code, 1);
  assert.match(r.err, /SMOKE FAIL: ANR after 1s/);
});

test('failure: system dialog for the game (Application Error)', () => {
  const r = run({ 'logcat.txt': ADMOB, 'window.txt': `  mCurrentFocus=Window{1 u0 Application Error: ${PKG}}\n  mFocusedApp=ActivityRecord{2 u0 ${PKG}/.MainActivity t1}\n` });
  assert.equal(r.code, 1);
  assert.match(r.err, /system dialog for pl\.cuprumlabs\.demo is shown/);
});

test('failure: FATAL EXCEPTION in the crash buffer', () => {
  const crash = [
    '12-23 10:00:06.000  4321  4321 E AndroidRuntime: FATAL EXCEPTION: main',
    '12-23 10:00:06.000  4321  4321 E AndroidRuntime: Process: pl.cuprumlabs.demo, PID: 4321'
  ].join('\n');
  const r = run({ 'logcat.txt': ADMOB, 'crash.txt': crash });
  assert.equal(r.code, 1);
  assert.match(r.err, /app crashed \(FATAL EXCEPTION\)/);
});

test('dying proc com.google.android.gms: one relaunch, then pass', () => {
  const r = run({
    'logcat.1.txt': `${BOOT}\n${DYING_GMS}\n`,
    'pid.1.txt': '',
    'logcat.2.txt': ADMOB
  });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.state.launches, 2);
  assert.match(r.out, /::warning::pl\.cuprumlabs\.demo was killed by the system because Google Play Services were dying/);
  assert.match(r.out, /Google Play Services stable \(pid 1234\)/);
  assert.match(r.out, /SMOKE OK/);
});

test('dying proc com.google.android.gms twice: fail after one relaunch', () => {
  const r = run({ 'logcat.txt': `${BOOT}\n${DYING_GMS}\n`, 'pid.txt': '' });
  assert.equal(r.code, 1);
  assert.equal(r.state.launches, 2);
  assert.match(r.err, /killed again because Google Play Services were dying/);
});

test('app dies without a GMS kill: fail at once, no relaunch', () => {
  const r = run({ 'logcat.txt': ADMOB, 'pid.txt': '' });
  assert.equal(r.code, 1);
  assert.equal(r.state.launches, 1);
  assert.match(r.err, /app process died after 5s/);
});

test('package: SMOKE_PKG wins; without it and without capacitor config the script stops', () => {
  const ok = run({ 'logcat.txt': ADMOB }, { config: false, env: { SMOKE_PKG: PKG } });
  assert.equal(ok.code, 0, ok.err);
  const none = run({ 'logcat.txt': ADMOB }, { config: false });
  assert.equal(none.code, 1);
  assert.match(none.err, /package unknown/);
});

test('ads line arrives after the watch window: script waits up to SMOKE_ADS_SECONDS', () => {
  // one full dump per second; the line appears in the 8th second, after the 6 s watch window
  const r = run({ 'logcat.txt': ADMOB }, { env: { FAKE_HIDE_SMOKE_DUMPS: '7' } });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /game-kit ads status after 8s: admob/);
  assert.match(r.out, /SMOKE OK/);
});

test('ads line later than SMOKE_ADS_SECONDS: fail', () => {
  const r = run({ 'logcat.txt': ADMOB }, { env: { FAKE_HIDE_SMOKE_DUMPS: '50' } });
  assert.equal(r.code, 1);
  assert.match(r.err, /no 'CL_SMOKE ads=…' line in logcat after 10s/);
});

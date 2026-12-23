// game-kit/smoke (smokeReport), the CL_SMOKE build flag, tools/smoke-prepare.mjs and ci/release-smoke.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { smokeReport, adsSmokeVerdict, isSmokeBuild, SMOKE_TAG } from '../src/smoke.js';
import { createAds } from '../src/ads.js';
import { createSave } from '../src/save.js';
import { prepareSmoke } from '../tools/smoke-prepare.mjs';
import { parseYaml } from './helpers-yaml.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const fresh = () => createSave({ key: 't', defaults: { noAds: false, games: 0, lastInterstitial: 0 }, storage: mem() });
const CONFIG = { testing: true, android: { interstitial: 'i', rewarded: 'r' } };

async function withCapacitor(cap, fn) {
  const prev = globalThis.Capacitor;
  globalThis.Capacitor = cap;
  try { return await fn(); } finally { globalThis.Capacitor = prev; }
}
const admobPlugin = (over = {}) => ({
  async initialize() {},
  async requestConsentInfo() { return { isConsentFormAvailable: false, status: 'NOT_REQUIRED' }; },
  ...over
});

test('adsSmokeVerdict: admob and "admob, consent: …" pass; demo, unavailable, junk fail', () => {
  assert.equal(adsSmokeVerdict('admob').ok, true);
  assert.equal(adsSmokeVerdict('admob, consent: Error 3').ok, true);
  assert.equal(adsSmokeVerdict('demo').ok, false);
  assert.equal(adsSmokeVerdict('unavailable: no AdMob plugin').ok, false);
  assert.equal(adsSmokeVerdict('unavailable: starting').ok, false);
  assert.equal(adsSmokeVerdict('admobx').ok, false);
  assert.equal(adsSmokeVerdict('').ok, false);
  assert.equal(adsSmokeVerdict(undefined).ok, false);
});

test('smokeReport is a no-op outside a smoke build (tests run unbundled: no __CL_SMOKE__)', async () => {
  assert.equal(isSmokeBuild(), false);
  const lines = [];
  assert.equal(await smokeReport({ ads: { status: 'admob' }, log: (l) => lines.push(l) }), null);
  assert.deepEqual(lines, []);
});

test('smokeReport on a device with AdMob: waits for init and prints "CL_SMOKE ads=admob"', async () => {
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { AdMob: admobPlugin() } }, async () => {
    const ads = createAds({ config: CONFIG, save: fresh() });
    const lines = [];
    ads.init(); // the game starts init, smokeReport waits for the same run
    const line = await smokeReport({ ads, enabled: true, log: (l) => lines.push(l) });
    assert.equal(line, `${SMOKE_TAG} ads=admob`);
    assert.deepEqual(lines, ['CL_SMOKE ads=admob']);
  });
});

test('smokeReport starts init itself when the game has not, and reports a consent error as one line', async () => {
  const plugin = admobPlugin({ async requestConsentInfo() { throw new Error('Error 3:\n publisher misconfigured'); } });
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { AdMob: plugin } }, async () => {
    const ads = createAds({ config: CONFIG, save: fresh() });
    const prevWarn = console.warn; console.warn = () => {};
    try {
      const line = await smokeReport({ ads, enabled: true, log: () => {} });
      assert.equal(line, 'CL_SMOKE ads=admob, consent: Error 3: publisher misconfigured');
      assert.equal(adsSmokeVerdict(line.slice('CL_SMOKE ads='.length)).ok, true);
    } finally { console.warn = prevWarn; }
  });
});

test('smokeReport on a device without the AdMob plugin: "unavailable: no AdMob plugin" (fails the smoke)', async () => {
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} }, async () => {
    const ads = createAds({ config: CONFIG, save: fresh() });
    const prevWarn = console.warn; console.warn = () => {};
    try {
      assert.equal(await smokeReport({ ads, enabled: true, log: () => {} }), 'CL_SMOKE ads=unavailable: no AdMob plugin');
    } finally { console.warn = prevWarn; }
  });
});

test('smokeReport in the browser: "demo" (the mock), without calling init', async () => {
  const ads = { status: 'demo', init() { throw new Error('must not be called'); } };
  assert.equal(await smokeReport({ ads, enabled: true, log: () => {} }), 'CL_SMOKE ads=demo');
});

test('smokeReport: init hanging (consent form waiting for a tap) → reports after timeoutMs', async () => {
  const ads = { status: 'unavailable: starting', init: () => new Promise(() => {}) };
  assert.equal(await smokeReport({ ads, enabled: true, log: () => {}, timeoutMs: 20 }), 'CL_SMOKE ads=unavailable: starting');
});

test('smokeReport never throws: no ads object, throwing log', async () => {
  assert.match(await smokeReport({ enabled: true, log: () => {} }), /^CL_SMOKE ads=missing/);
  assert.equal(await smokeReport({ ads: { status: 'admob' }, enabled: true, log: () => { throw new Error('x'); } }), 'CL_SMOKE ads=admob');
});

async function bundle(define) {
  const res = await esbuild.build({
    stdin: { contents: "import { smokeReport } from './src/smoke.js'; smokeReport({ ads: { status: 'admob' } });", resolveDir: ROOT },
    bundle: true, write: false, minify: true, format: 'iife', define
  });
  return res.outputFiles[0].text;
}

test('bundle: __CL_SMOKE__ true prints the line, false prints nothing (release)', async () => {
  for (const [flag, expected] of [['true', ['CL_SMOKE ads=admob']], ['false', []]]) {
    const js = await bundle({ __CL_SMOKE__: flag });
    const lines = [];
    await new Function('console', `${js}; return new Promise((r) => setTimeout(r, 10));`)({ log: (l) => lines.push(l) });
    assert.deepEqual(lines, expected, `__CL_SMOKE__=${flag}`);
  }
});

test('tools/build.js: CL_SMOKE=1 defines __CL_SMOKE__, refuses live ads', () => {
  const src = readFileSync(join(ROOT, 'tools/build.js'), 'utf8');
  assert.match(src, /__CL_SMOKE__: smoke \? 'true' : 'false'/);
  const game = mkdtempSync(join(tmpdir(), 'gk-build-'));
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/build.js')], {
    cwd: game, encoding: 'utf8', env: { ...process.env, CL_SMOKE: '1', ADS_TESTING: 'false' }
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CL_SMOKE=1 cannot be combined with ADS_TESTING=false/);
});

test('tools/build.js on a sample game: CL_SMOKE=1 adds the cl-smoke meta and an active report, default build neither', () => {
  const game = mkdtempSync(join(tmpdir(), 'gk-build-'));
  mkdirSync(join(game, 'src'));
  writeFileSync(join(game, 'index.html'), '<!doctype html><html><head><!--STYLE--></head><body><!--SCRIPT--></body></html>');
  writeFileSync(join(game, 'src/main.js'), `import { smokeReport } from ${JSON.stringify(join(ROOT, 'src/smoke.js'))};\nsmokeReport({ ads: { status: 'admob' } });\n`);
  const build = (env) => {
    execFileSync(process.execPath, [join(ROOT, 'tools/build.js')], { cwd: game, encoding: 'utf8', env: { ...process.env, CL_SMOKE: '', ADS_TESTING: '', ...env } });
    return readFileSync(join(game, 'dist/index.html'), 'utf8');
  };
  const runHtml = async (html) => {
    const lines = [];
    const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
    await new Function('console', `${js}; return new Promise((r) => setTimeout(r, 10));`)({ log: (l) => lines.push(l) });
    return lines;
  };
  return (async () => {
    const smoke = build({ CL_SMOKE: '1' });
    assert.match(smoke, /<head>\n<meta name="cl-smoke" content="1">/);
    assert.deepEqual(await runHtml(smoke), ['CL_SMOKE ads=admob']);
    const release = build({ ADS_TESTING: 'false' });
    assert.doesNotMatch(release, /cl-smoke/);
    assert.deepEqual(await runHtml(release), []);
  })();
});

function sampleGame({ dist = '<head>\n<meta name="cl-smoke" content="1"><script>console.log("CL_SMOKE ads="+s)</script>', config = { appId: 'pl.cuprumlabs.demo', webDir: 'dist', android: { allowMixedContent: false } } } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gk-prep-'));
  mkdirSync(join(dir, 'dist'));
  mkdirSync(join(dir, 'android/app/src/main/assets'), { recursive: true });
  if (dist !== null) writeFileSync(join(dir, 'dist/index.html'), dist);
  if (config !== null) writeFileSync(join(dir, 'android/app/src/main/assets/capacitor.config.json'), JSON.stringify(config));
  return {
    dir,
    config: join(dir, 'android/app/src/main/assets/capacitor.config.json'),
    dist: join(dir, 'dist/index.html')
  };
}

test('smoke-prepare: turns on console logging in the synced config, keeps other keys', () => {
  const g = sampleGame();
  assert.deepEqual(prepareSmoke({ config: g.config, dist: g.dist }), { appId: 'pl.cuprumlabs.demo' });
  const json = JSON.parse(readFileSync(g.config, 'utf8'));
  assert.equal(json.android.loggingBehavior, 'production');
  assert.equal(json.android.allowMixedContent, false);
  assert.equal(json.webDir, 'dist');
  // CLI with default paths
  const out = execFileSync(process.execPath, [join(ROOT, 'tools/smoke-prepare.mjs')], { cwd: g.dir, encoding: 'utf8' });
  assert.match(out, /console logging on for pl\.cuprumlabs\.demo/);
});

test('smoke-prepare: clear errors for a missing sync, a missing build and a game without smokeReport', () => {
  assert.throws(() => { const g = sampleGame({ config: null }); prepareSmoke(g); }, /npx cap sync android/);
  assert.throws(() => { const g = sampleGame({ dist: null }); prepareSmoke(g); }, /CL_SMOKE=1 npm run build/);
  assert.throws(() => { const g = sampleGame({ dist: '<head><meta name="cl-smoke" content="1"><script>game()</script>' }); prepareSmoke(g); }, /call smokeReport\(\{ ads \}\)/);
  // release build (no CL_SMOKE=1): smokeReport is bundled but inactive
  assert.throws(() => { const g = sampleGame({ dist: '<head><script>var t="CL_SMOKE"</script>' }); prepareSmoke(g); }, /not a smoke build/);
  const g = sampleGame({ dist: null });
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/smoke-prepare.mjs')], { cwd: g.dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^smoke-prepare: /);
});

test('ci/release-smoke.yml: workflow_dispatch + v* tags, time limit, smoke build, shared script', () => {
  const wf = parseYaml(readFileSync(join(ROOT, 'ci/release-smoke.yml'), 'utf8'));
  assert.equal(Object.hasOwn(wf.on, 'workflow_dispatch'), true);
  assert.deepEqual(wf.on.push, { tags: ['v*'] });
  const job = wf.jobs['release-smoke'];
  assert.ok(job, 'job release-smoke');
  assert.equal(job['timeout-minutes'], 75);
  assert.equal(job.env.CL_SMOKE, '1');
  assert.equal(job.env.ADS_TESTING, 'true');
  const steps = job.steps;
  const idx = (pred) => steps.findIndex(pred);
  const build = idx((s) => s.run === 'npm run build\n' || s.run === 'npm run build');
  const sync = idx((s) => s.run === 'npx cap sync android');
  const prep = idx((s) => typeof s.run === 'string' && s.run.includes('game-kit/tools/smoke-prepare.mjs'));
  const gradle = idx((s) => typeof s.run === 'string' && s.run.includes('assembleRelease'));
  assert.ok(build >= 0 && build < sync && sync < prep && prep < gradle, 'build → cap sync → smoke-prepare → assembleRelease');
  const disk = idx((s) => s.name === 'Free disk space for emulator');
  const emu = steps.filter((s) => s.uses === 'reactivecircus/android-emulator-runner@v2');
  assert.equal(emu.length, 2, 'attempt 1 + retry after boot timeout');
  assert.ok(disk >= 0 && disk < steps.indexOf(emu[0]));
  for (const s of emu) {
    assert.equal(s.with.script.trim(), 'bash node_modules/game-kit/tools/android-smoke.sh');
    assert.equal(s.with.target, 'google_apis');
  }
  assert.match(emu[0].env.SMOKE_STARTED_MARKER, /smoke-started-1/);
  for (const s of steps.filter((x) => typeof x.run === 'string' && x.run.includes('\n'))) {
    execFileSync('bash', ['-n'], { input: s.run.replace(/\$\{\{[^}]*\}\}/g, 'x'), encoding: 'utf8' });
  }
});

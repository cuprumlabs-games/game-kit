import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AGE_STATUS, AGE_ERROR_CODE, rangeFromBounds, normalizeAgeSignal, agePolicy, toAgePolicy,
  shouldQueryAgeSignals, getAgeSignal, trackAgePolicy
} from '../src/age.js';
import { createSave } from '../src/save.js';
import { createStore } from '../src/iap.js';
import { createAds } from '../src/ads.js';
import * as kit from '../src/index.js';
import {
  patchAppGradle, patchMinSdk, patchMainActivity, installAgeSignals, AGE_SIGNALS_DEP
} from '../tools/install-age-signals.mjs';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const android = (plugins = {}) => ({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: plugins });
const nativePlugin = (result) => ({ calls: [], async check(opts) { this.calls.push(opts); return typeof result === 'function' ? result() : result; } });

// --- pure decision logic

test('rangeFromBounds maps Play bounds to the default ranges (by lower bound)', () => {
  assert.equal(rangeFromBounds(0, 12), '0-12');
  assert.equal(rangeFromBounds(13, 15), '13-15');
  assert.equal(rangeFromBounds(16, 17), '16-17');
  assert.equal(rangeFromBounds(18, null), '18+');
  assert.equal(rangeFromBounds(17, null), '16-17'); // custom "17+" is never treated as adult
  assert.equal(rangeFromBounds(null, null), null);
  assert.equal(rangeFromBounds(15, 12), null);
  assert.equal(rangeFromBounds(-1, 5), null);
  assert.equal(rangeFromBounds('13', '15'), '13-15');
  // booleans, blanks and objects are "no value", never age 0 → '0-12'
  for (const bad of [false, true, ' ', '', '  \t', [], {}, NaN, 12.5]) assert.equal(rangeFromBounds(bad), null, String(bad));
  assert.equal(rangeFromBounds(18, ' '), '18+');
  assert.equal(rangeFromBounds(18, false), '18+');
});

test('normalizeAgeSignal: boolean / blank bounds are no signal, not 0-12', () => {
  assert.equal(normalizeAgeSignal({ status: 'SHARED', ageLower: false }).range, null);
  assert.equal(normalizeAgeSignal({ status: 'SHARED', ageLower: ' ' }).range, null);
  assert.equal(normalizeAgeSignal({ status: 'SHARED', ageLower: false, ageRangeSource: true }).supervised, false);
});

test('trackAgePolicy: plain values at once, Promises as soon as they settle', async () => {
  const sync = trackAgePolicy({ range: '13-15' });
  assert.equal(sync.current.purchases, false);
  assert.equal((await sync.ready).purchases, false);
  assert.equal(trackAgePolicy(null).current.purchases, true);
  assert.equal(trackAgePolicy(agePolicy({ range: '0-12' })).current.admob.tagForChildDirectedTreatment, true);

  let resolve;
  const pending = trackAgePolicy(new Promise((r) => { resolve = r; }));
  assert.equal(pending.current.purchases, true); // neutral until the signal arrives
  resolve({ range: '16-17' });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pending.current.purchases, false); // updated without anyone awaiting

  const failed = trackAgePolicy(Promise.reject(new Error('api')));
  assert.equal((await failed.ready).purchases, true);
});

test('normalizeAgeSignal: statuses, supervision and bad input', () => {
  assert.deepEqual(normalizeAgeSignal({ status: 'SHARED', ageLower: 18 }), { status: 'shared', range: '18+', supervised: false });
  assert.deepEqual(normalizeAgeSignal({ status: 'SHARED', ageLower: 13, ageUpper: 15, ageRangeSource: 2 }), { status: 'shared', range: '13-15', supervised: true });
  assert.equal(normalizeAgeSignal({ status: 'SHARED', ageLower: 18, significantChangeStatus: 1 }).supervised, true);
  assert.equal(normalizeAgeSignal({ status: 'SHARED', ageLower: 18, significantChangeStatus: 0 }).supervised, false);
  assert.deepEqual(normalizeAgeSignal({ status: 'SHARED' }), { status: 'no_signal', range: null, supervised: false });
  assert.equal(normalizeAgeSignal({ status: 'NOT_SHARED' }).status, AGE_STATUS.NOT_SHARED);
  assert.equal(normalizeAgeSignal({ status: 'VERIFICATION_REQUIRED' }).range, null);
  assert.equal(normalizeAgeSignal({ status: 'UNSPECIFIED' }).status, AGE_STATUS.NO_SIGNAL);
  assert.deepEqual(normalizeAgeSignal({ status: 'ERROR', errorCode: -3 }), { status: 'error', range: null, supervised: false, errorCode: -3 });
  assert.equal(normalizeAgeSignal(null).status, AGE_STATUS.ERROR);
});

test('agePolicy: no signal / 18+ change nothing', () => {
  for (const s of [null, undefined, { status: 'unavailable', range: null }, { status: 'shared', range: '18+', supervised: false }]) {
    const p = agePolicy(s);
    assert.equal(p.restricted, false);
    assert.equal(p.purchases, true);
    assert.equal(p.personalizedAds, true);
    assert.equal(p.rewardedAds, true);
    assert.equal(p.admob, null);
  }
});

test('agePolicy: 13-15 / 16-17 → no purchases, non-personalized ads, under age of consent', () => {
  for (const range of ['13-15', '16-17']) {
    const p = agePolicy({ status: 'shared', range, supervised: false });
    assert.equal(p.restricted, true);
    assert.equal(p.purchases, false);
    assert.equal(p.personalizedAds, false);
    assert.equal(p.rewardedAds, true);
    assert.deepEqual(p.admob, { tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: true, maxAdContentRating: 'Teen', npa: true });
  }
});

test('agePolicy: 0-12 → child-directed treatment; supervised adult → restricted', () => {
  const child = agePolicy({ status: 'shared', range: '0-12' });
  assert.equal(child.admob.tagForChildDirectedTreatment, true);
  assert.equal(child.admob.tagForUnderAgeOfConsent, false);
  assert.equal(child.admob.maxAdContentRating, 'General');
  assert.equal(agePolicy({ status: 'shared', range: '18+', supervised: true }).purchases, false);
  assert.equal(agePolicy({ status: 'shared', range: null, supervised: true }).restricted, true);
});

test('toAgePolicy accepts signals and policies', () => {
  const p = agePolicy({ range: '13-15' });
  assert.equal(toAgePolicy(p), p);
  assert.equal(toAgePolicy({ range: '13-15' }).purchases, false);
  assert.equal(toAgePolicy(null).purchases, true);
});

test('shouldQueryAgeSignals: Android native only', () => {
  assert.equal(shouldQueryAgeSignals(undefined), false);
  assert.equal(shouldQueryAgeSignals({ getPlatform: () => 'web' }), false);
  assert.equal(shouldQueryAgeSignals({ getPlatform: () => 'ios', isNativePlatform: () => true }), false);
  assert.equal(shouldQueryAgeSignals({ getPlatform: () => 'android', isNativePlatform: () => false }), false);
  assert.equal(shouldQueryAgeSignals(android()), true);
});

// --- getAgeSignal scenarios

test('getAgeSignal: browser, iOS and missing plugin → range null (no signal)', async () => {
  assert.deepEqual(await getAgeSignal({ capacitor: undefined }), { status: 'unavailable', range: null, supervised: false });
  const ios = nativePlugin({ status: 'SHARED', ageLower: 13, ageUpper: 15 });
  assert.equal((await getAgeSignal({ capacitor: { getPlatform: () => 'ios', isNativePlatform: () => true, Plugins: { AgeSignals: ios } } })).range, null);
  assert.equal(ios.calls.length, 0);
  assert.equal((await getAgeSignal({ capacitor: android({}) })).status, 'unavailable');
});

test('getAgeSignal: 18+', async () => {
  const plugin = nativePlugin({ status: 'SHARED', ageLower: 18, ageRangeSource: 1 });
  const s = await getAgeSignal({ capacitor: android({ AgeSignals: plugin }) });
  assert.deepEqual(s, { status: 'shared', range: '18+', supervised: false });
  assert.deepEqual(plugin.calls, [{ prompt: false }]);
  assert.equal(agePolicy(s).purchases, true);
});

test('getAgeSignal: 13-15', async () => {
  const s = await getAgeSignal({ capacitor: android({ AgeSignals: nativePlugin({ status: 'SHARED', ageLower: 13, ageUpper: 15, ageRangeSource: 2 }) }) });
  assert.deepEqual(s, { status: 'shared', range: '13-15', supervised: true });
  assert.equal(agePolicy(s).purchases, false);
});

test('getAgeSignal: not shared / verification required → no change', async () => {
  for (const status of ['NOT_SHARED', 'VERIFICATION_REQUIRED']) {
    const s = await getAgeSignal({ plugin: nativePlugin({ status }) });
    assert.equal(s.range, null);
    assert.equal(agePolicy(s).restricted, false);
  }
});

test('getAgeSignal: API error (resolved, rejected, timeout) → range null, never throws', async () => {
  const resolved = await getAgeSignal({ plugin: nativePlugin({ status: 'ERROR', errorCode: AGE_ERROR_CODE.APP_NOT_OWNED }) });
  assert.deepEqual(resolved, { status: 'error', range: null, supervised: false, errorCode: -9 });

  const rejected = await getAgeSignal({ plugin: { check: async () => { throw Object.assign(new Error('boom'), { code: 'UNIMPLEMENTED' }); } } });
  assert.equal(rejected.status, 'error');
  assert.equal(rejected.range, null);
  assert.equal(rejected.errorCode, null);

  const hung = await getAgeSignal({ plugin: { check: () => new Promise(() => {}) }, timeoutMs: 10 });
  assert.equal(hung.status, 'error');
  assert.equal(agePolicy(hung).restricted, false);
});

test('kit index exports the age module', () => {
  assert.equal(typeof kit.getAgeSignal, 'function');
  assert.equal(typeof kit.agePolicy, 'function');
});

// --- store

const PRODUCTS = [{ id: 'coins_500', kind: 'consumable', coins: 500, price: '2,99 zł' }];

test('store: minors cannot buy (blocked), adults and no signal can', async () => {
  const teen = createSave({ key: 'age-teen', storage: mem() });
  const blocked = createStore({ products: PRODUCTS, save: teen, age: Promise.resolve({ status: 'shared', range: '13-15' }) });
  await blocked.init();
  assert.equal(blocked.purchasesBlocked, true);
  assert.deepEqual(await blocked.buy('coins_500'), { ok: false, blocked: true });
  assert.equal(teen.data.coins, 0);
  assert.equal((await blocked.restore()).ok, true);

  for (const makeAge of [() => null, () => ({ status: 'shared', range: '18+' }), () => Promise.reject(new Error('x'))]) {
    const s = createSave({ key: 'age-ok', storage: mem() });
    const store = createStore({ products: PRODUCTS, save: s, age: makeAge() });
    await store.init();
    assert.equal(store.purchasesBlocked, false);
    assert.equal((await store.buy('coins_500')).ok, true);
    assert.equal(s.data.coins, 500);
  }
});

test('store: plain age value blocks purchases at once, without init()', () => {
  const s = createSave({ key: 'age-sync', storage: mem() });
  const store = createStore({ products: PRODUCTS, save: s, age: { range: '13-15' } });
  assert.equal(store.purchasesBlocked, true);
  assert.equal(store.agePolicy.restricted, true);
  const adult = createStore({ products: PRODUCTS, save: s, age: { status: 'shared', range: '18+' } });
  assert.equal(adult.purchasesBlocked, false);
});

test('store: resolved age Promise updates purchasesBlocked without init() or buy()', async () => {
  const s = createSave({ key: 'age-async', storage: mem() });
  const store = createStore({ products: PRODUCTS, save: s, age: Promise.resolve({ status: 'shared', range: '0-12' }) });
  assert.equal(store.purchasesBlocked, false); // not known yet
  assert.equal((await store.ageReady).purchases, false);
  assert.equal(store.purchasesBlocked, true);
});

test('ads: age policy without init() (plain value and resolved Promise)', async () => {
  const save = createSave({ key: 'age-ads-noinit', storage: mem() });
  const config = { testing: true };
  assert.equal(createAds({ config, save, age: { range: '13-15' } }).agePolicy.personalizedAds, false);
  const ads = createAds({ config, save, age: Promise.resolve({ range: '0-12' }) });
  await ads.ageReady;
  assert.equal(ads.agePolicy.admob.tagForChildDirectedTreatment, true);
  assert.equal(createAds({ config, save }).agePolicy.personalizedAds, true);
});

test('store: buy() waits for a pending age signal even before init()', async () => {
  const s = createSave({ key: 'age-pending', storage: mem() });
  const store = createStore({ products: PRODUCTS, save: s, age: new Promise((r) => setTimeout(() => r({ range: '0-12' }), 5)) });
  assert.equal((await store.buy('coins_500')).blocked, true);
});

// --- ads

function fakeAdMob() {
  const calls = [];
  const rec = (name, ret) => async (arg) => { calls.push([name, arg]); return ret; };
  return {
    calls,
    initialize: rec('initialize'),
    requestConsentInfo: rec('requestConsentInfo', { isConsentFormAvailable: false, status: 'NOT_REQUIRED' }),
    showConsentForm: rec('showConsentForm'),
    prepareInterstitial: rec('prepareInterstitial'),
    showInterstitial: rec('showInterstitial'),
    prepareRewardVideoAd: rec('prepareRewardVideoAd'),
    showRewardVideoAd: rec('showRewardVideoAd', { type: 'coins', amount: 1 }),
    showPrivacyOptionsForm: rec('showPrivacyOptionsForm')
  };
}

async function withAdMob(age, fn) {
  const prev = globalThis.Capacitor;
  const admob = fakeAdMob();
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AdMob: admob } };
  try {
    const save = createSave({ key: 'age-ads', storage: mem() });
    const ads = createAds({ config: { testing: true, android: { interstitial: 'i', rewarded: 'r' } }, save, age });
    await ads.init();
    await fn(ads, admob.calls);
  } finally {
    globalThis.Capacitor = prev;
  }
}

test('ads: teen → tagForUnderAgeOfConsent + npa, rewarded still works', () => withAdMob(Promise.resolve({ range: '13-15' }), async (ads, calls) => {
  assert.equal(ads.isMock, false);
  const init = calls.find(([n]) => n === 'initialize')[1];
  assert.equal(init.tagForUnderAgeOfConsent, true);
  assert.equal(init.tagForChildDirectedTreatment, false);
  assert.equal(init.maxAdContentRating, 'Teen');
  assert.deepEqual(calls.find(([n]) => n === 'requestConsentInfo')[1], { tagForUnderAgeOfConsent: true });
  assert.equal(await ads.rewarded(), true);
  assert.deepEqual(calls.find(([n]) => n === 'prepareRewardVideoAd')[1], { adId: 'r', isTesting: true, npa: true });
  assert.equal(ads.agePolicy.personalizedAds, false);
}));

test('ads: child → tagForChildDirectedTreatment', () => withAdMob({ range: '0-12' }, async (ads, calls) => {
  const init = calls.find(([n]) => n === 'initialize')[1];
  assert.equal(init.tagForChildDirectedTreatment, true);
  assert.equal(init.tagForUnderAgeOfConsent, false);
  assert.equal(init.maxAdContentRating, 'General');
}));

test('ads: no signal / 18+ → requests unchanged', async () => {
  for (const age of [null, { status: 'shared', range: '18+' }]) {
    await withAdMob(age, async (ads, calls) => {
      assert.deepEqual(calls.find(([n]) => n === 'initialize')[1], { initializeForTesting: true });
      assert.equal(calls.find(([n]) => n === 'requestConsentInfo')[1], undefined);
      await ads.rewarded();
      assert.deepEqual(calls.find(([n]) => n === 'prepareRewardVideoAd')[1], { adId: 'r', isTesting: true });
    });
  }
});

// --- Android installer

const MAIN_ACTIVITY = 'package com.cuprumlabs.snapblok;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n';

test('patchMainActivity: empty Capacitor activity, existing onCreate, idempotent', () => {
  const { text } = patchMainActivity(MAIN_ACTIVITY);
  assert.match(text, /import com\.cuprumlabs\.agesignals\.AgeSignalsPlugin;/);
  assert.match(text, /registerPlugin\(AgeSignalsPlugin\.class\);\n\s+super\.onCreate\(savedInstanceState\);/);
  assert.equal((text.match(/\{/g) || []).length, (text.match(/\}/g) || []).length);
  assert.equal(patchMainActivity(text).changed, false);

  const withOnCreate = 'package a.b;\nimport com.getcapacitor.BridgeActivity;\npublic class MainActivity extends BridgeActivity {\n  @Override\n  public void onCreate(Bundle b) {\n    registerPlugin(Other.class);\n    super.onCreate(b);\n  }\n}\n';
  const out = patchMainActivity(withOnCreate).text;
  assert.match(out, /registerPlugin\(Other\.class\);\n    registerPlugin\(AgeSignalsPlugin\.class\);\n    super\.onCreate\(b\);/);
  assert.throws(() => patchMainActivity('package a;\nclass Foo {}\n'), /register the plugin by hand/);
});

test('patchAppGradle / patchMinSdk', () => {
  const gradle = "apply plugin: 'com.android.application'\nandroid {\n  defaultConfig { minSdkVersion rootProject.ext.minSdkVersion }\n}\ndependencies {\n    implementation fileTree(dir: 'libs')\n}\n";
  const { text, changed } = patchAppGradle(gradle);
  assert.equal(changed, true);
  assert.match(text, /dependencies \{\n    implementation 'com\.google\.android\.play:age-signals:0\.0\.6'\n/);
  assert.equal(patchAppGradle(text).changed, false);
  assert.throws(() => patchAppGradle('android {}\n'), /dependencies/);
  // an older version from a previous game-kit is bumped, not duplicated
  const old = patchAppGradle("dependencies {\n    implementation 'com.google.android.play:age-signals:0.0.1-beta01'\n}\n");
  assert.equal(old.changed, true);
  assert.equal(old.text, `dependencies {\n    ${AGE_SIGNALS_DEP}\n}\n`);

  assert.deepEqual(patchMinSdk('ext {\n    minSdkVersion = 23\n    compileSdkVersion = 35\n}'), { text: 'ext {\n    minSdkVersion = 24\n    compileSdkVersion = 35\n}', changed: true });
  assert.equal(patchMinSdk('minSdkVersion = 26').changed, false);
  assert.equal(patchMinSdk('minSdkVersion rootProject.ext.minSdkVersion').changed, false);
});

test('installAgeSignals patches a Capacitor android/ folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gk-age-'));
  try {
    const main = join(dir, 'app', 'src', 'main', 'java', 'com', 'cuprumlabs', 'snapblok');
    mkdirSync(main, { recursive: true });
    writeFileSync(join(main, 'MainActivity.java'), MAIN_ACTIVITY);
    writeFileSync(join(dir, 'app', 'build.gradle'), 'dependencies {\n    implementation "x:y:1"\n}\n');
    writeFileSync(join(dir, 'variables.gradle'), 'ext {\n    minSdkVersion = 23\n}\n');
    const log = [];
    installAgeSignals({ androidDir: dir, log: (m) => log.push(m) });
    installAgeSignals({ androidDir: dir, log: () => {} }); // idempotent

    const plugin = join(dir, 'app', 'src', 'main', 'java', 'com', 'cuprumlabs', 'agesignals', 'AgeSignalsPlugin.java');
    assert.ok(existsSync(plugin));
    assert.match(readFileSync(plugin, 'utf8'), /@CapacitorPlugin\(name = "AgeSignals"\)/);
    const gradle = readFileSync(join(dir, 'app', 'build.gradle'), 'utf8');
    assert.equal(gradle.split(AGE_SIGNALS_DEP).length, 2);
    assert.match(readFileSync(join(dir, 'variables.gradle'), 'utf8'), /minSdkVersion = 24/);
    const act = readFileSync(join(main, 'MainActivity.java'), 'utf8');
    assert.equal(act.split('registerPlugin(AgeSignalsPlugin.class)').length, 2);
    assert.ok(log.length >= 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('native plugin uses only the documented age-signals API and keeps data on device', () => {
  const src = readFileSync(new URL('../native/android/AgeSignalsPlugin.java', import.meta.url), 'utf8');
  assert.match(src, /^package com\.cuprumlabs\.agesignals;/);
  for (const name of ['requestAgeSignalsAccess', 'checkAgeSignals', 'AgeSignalsStatus.SHARED', 'getErrorCode', 'ageLower', 'ageUpper']) {
    assert.ok(src.includes(name), name);
  }
  assert.doesNotMatch(src, /installId\(\)|HttpURLConnection|SharedPreferences|Log\./);
});

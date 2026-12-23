import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createStore, isNativeApp } from '../src/iap.js';
import { createAds } from '../src/ads.js';
import { ageNeedsPrompt, trackAgePolicy, AGE_STATUS } from '../src/age.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const PRODUCTS = [
  { id: 'coins_500', kind: 'consumable', coins: 500, price: '4,99 zł' },
  { id: 'remove_ads', kind: 'non-consumable', entitlement: 'no_ads', price: '9,99 zł' }
];
const fresh = () => createSave({ key: 't', defaults: { coins: 0, purchases: [], themes: [], noAds: false, games: 10, lastInterstitial: 0 }, storage: mem() });

test('isNativeApp: browser vs device', () => {
  assert.equal(isNativeApp(undefined), false);
  assert.equal(isNativeApp({ isNativePlatform: () => false, getPlatform: () => 'web' }), false);
  assert.equal(isNativeApp({ isNativePlatform: () => true }), true);
  assert.equal(isNativeApp({ getPlatform: () => 'android' }), true);
});

test('store on a device without RevenueCat never grants for free', async () => {
  const s = fresh();
  const store = createStore({ products: PRODUCTS, save: s, native: true });
  await store.init(); // no Capacitor plugin / key
  assert.equal(store.unavailable, true);
  assert.equal(store.isMock, false);
  assert.deepEqual(await store.buy('coins_500'), { ok: false, unavailable: true });
  assert.deepEqual(await store.buy('remove_ads'), { ok: false, unavailable: true });
  assert.equal(s.data.coins, 0);
  assert.equal(s.data.noAds, false);
});

test('store in the browser keeps the mock (dev builds)', async () => {
  const s = fresh();
  const store = createStore({ products: PRODUCTS, save: s, native: false });
  assert.equal(store.isMock, true);
  assert.equal((await store.buy('coins_500')).ok, true);
  assert.equal(s.data.coins, 500);
});

test('ads on a device without AdMob: no demo, no reward, init retried', async () => {
  const s = fresh();
  const prev = globalThis.Capacitor;
  globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} };
  try {
    const ads = createAds({ config: { testing: true, android: { interstitial: 'i', rewarded: 'r' } }, save: s });
    await ads.init();
    assert.equal(ads.unavailable, true);
    assert.equal(ads.isMock, false);
    assert.equal(await ads.rewarded(), false);
    assert.equal(await ads.maybeInterstitial(), false);
    // the plugin appears later (e.g. bridge ready after an Activity restart): the next ad initializes it
    const calls = [];
    globalThis.Capacitor.Plugins.AdMob = {
      async initialize(o) { calls.push(['init', o]); },
      async requestConsentInfo() { return { isConsentFormAvailable: false, status: 'NOT_REQUIRED' }; },
      async prepareRewardVideoAd(o) { calls.push(['prep', o.adId]); },
      async showRewardVideoAd() { return { type: 'coins', amount: 1 }; }
    };
    assert.equal(await ads.rewarded(), true);
    assert.equal(ads.unavailable, false);
    assert.deepEqual(calls.map((c) => c[0]), ['init', 'prep']);
  } finally {
    globalThis.Capacitor = prev;
  }
});

test('ageNeedsPrompt: only a native signal that is not shared', () => {
  assert.equal(ageNeedsPrompt(null), false);
  assert.equal(ageNeedsPrompt({ restricted: false, purchases: true }), false); // a policy, not a signal
  assert.equal(ageNeedsPrompt({ status: AGE_STATUS.UNAVAILABLE, range: null }), false);
  assert.equal(ageNeedsPrompt({ status: AGE_STATUS.SHARED, range: '18+' }), false);
  for (const st of [AGE_STATUS.NOT_SHARED, AGE_STATUS.NO_SIGNAL, AGE_STATUS.VERIFICATION_REQUIRED, AGE_STATUS.ERROR]) {
    assert.equal(ageNeedsPrompt({ status: st, range: null }), true, st);
  }
});

test('trackAgePolicy.update replaces the policy with a newer signal', async () => {
  const tr = trackAgePolicy(Promise.resolve({ status: 'not_shared', range: null, supervised: false }));
  await tr.ready;
  assert.equal(tr.current.purchases, true);
  assert.equal(tr.signal.status, 'not_shared');
  const p = await tr.update(Promise.resolve({ status: 'shared', range: '13-15', supervised: false }));
  assert.equal(p.purchases, false);
  assert.equal(tr.signal.range, '13-15');
  assert.equal((await tr.update(Promise.reject(new Error('x')))).purchases, false); // failure keeps the last policy
});

test('Play prompt only right before the first purchase, once per session', async () => {
  const s = fresh();
  let asked = 0;
  const store = createStore({
    products: PRODUCTS, save: s, native: false,
    age: Promise.resolve({ status: 'not_shared', range: null, supervised: false }),
    requestAge: async () => { asked++; return { status: 'shared', range: '18+', supervised: false }; }
  });
  await store.init();
  assert.equal(asked, 0, 'no prompt at startup');
  assert.equal((await store.buy('coins_500')).ok, true);
  assert.equal(asked, 1);
  await store.buy('coins_500');
  assert.equal(asked, 1, 'not asked again in the same session');
});

test('prompt reveals a minor → purchase blocked, restore still works', async () => {
  const s = fresh();
  const store = createStore({
    products: PRODUCTS, save: s, native: false,
    age: Promise.resolve({ status: 'error', range: null, supervised: false }),
    requestAge: async () => ({ status: 'shared', range: '13-15', supervised: false })
  });
  assert.deepEqual(await store.buy('coins_500'), { ok: false, blocked: true });
  assert.equal(store.purchasesBlocked, true);
  assert.equal(s.data.coins, 0);
  assert.equal((await store.restore()).ok, true);
});

test('no prompt when the age is already shared, or without an age source', async () => {
  let asked = 0;
  const requestAge = async () => { asked++; return null; };
  const a = createStore({ products: PRODUCTS, save: fresh(), native: false, age: { status: 'shared', range: '18+', supervised: false }, requestAge });
  await a.buy('coins_500');
  const b = createStore({ products: PRODUCTS, save: fresh(), native: false, requestAge }); // game without age signals
  await b.buy('coins_500');
  assert.equal(asked, 0);
});

test('consent error does not switch AdMob off; status explains it', async () => {
  const prev = globalThis.Capacitor;
  const shown = [];
  globalThis.Capacitor = {
    getPlatform: () => 'android', isNativePlatform: () => true,
    Plugins: { AdMob: {
      async initialize() {},
      async requestConsentInfo() { throw new Error('Publisher misconfiguration: Failed to read publisher account configuration'); },
      async prepareRewardVideoAd(o) { shown.push(o.adId); },
      async showRewardVideoAd() { return { type: 'coins', amount: 1 }; }
    } }
  };
  try {
    const ads = createAds({ config: { testing: false, android: { interstitial: 'i', rewarded: 'r' } }, save: fresh() });
    await ads.init();
    assert.equal(ads.unavailable, false);
    assert.match(ads.status, /^admob, consent: Publisher misconfiguration/);
    assert.equal(await ads.rewarded(), true);
    assert.deepEqual(shown, ['r']);
  } finally { globalThis.Capacitor = prev; }
});

test('ads.status: demo in the browser, reason on a device', async () => {
  assert.equal(createAds({ config: {}, save: fresh(), native: false }).status, 'demo');
  const prev = globalThis.Capacitor;
  globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} };
  try {
    const ads = createAds({ config: { android: { interstitial: 'i', rewarded: 'r' } }, save: fresh() });
    await ads.init();
    assert.equal(ads.status, 'unavailable: no AdMob plugin');
  } finally { globalThis.Capacitor = prev; }
});

test('bug report gets the ads status even through a game wrapper', async () => {
  const ads = createAds({ config: {}, save: fresh(), native: false });
  const wrapper = { rewarded: () => ads.rewarded() }; // no status getter
  assert.equal(wrapper.status ?? globalThis.__clAds?.status, 'demo');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { grantProduct, createStore } from '../src/iap.js';
import { createAds } from '../src/ads.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('save merges defaults and persists', () => {
  const storage = mem();
  const s = createSave({ key: 'g.v1', defaults: { best: 0, theme: 'neon' }, storage });
  s.data.best = 42; s.addCoins(10); s.persist(true);
  const again = createSave({ key: 'g.v1', defaults: { best: 0, theme: 'neon', extra: 1 }, storage });
  assert.equal(again.data.best, 42);
  assert.equal(again.data.coins, 10);
  assert.equal(again.data.extra, 1);
  assert.equal(again.data.settings.sound, true);
  assert.equal(again.spendCoins(11), false);
  assert.equal(again.spendCoins(10), true);
});

test('daily gift once per day', () => {
  const s = createSave({ key: 'd', storage: mem() });
  assert.equal(s.claimDaily(60, '2026-11-29'), 60);
  assert.equal(s.claimDaily(60, '2026-11-29'), 0);
  assert.equal(s.claimDaily(60, '2026-11-30'), 60);
});

test('i18n: game keys override kit, vars, fallback', () => {
  const i = createI18n({ dicts: { pl: { 'home.play': 'Start', 'x': 'Wynik {n}' }, en: { 'x': 'Score {n}' } } });
  i.setLang('pl');
  assert.equal(i.t('home.play'), 'Start');
  assert.equal(i.t('shop.title'), 'Sklep');
  assert.equal(i.t('x', { n: 5 }), 'Wynik 5');
  i.setLang('de');
  assert.equal(i.lang, 'en');
  assert.equal(i.t('missing.key'), 'missing.key');
});

test('grantProduct: coins once for bundles, always for consumables, never on replay', () => {
  const s = createSave({ key: 'p', storage: mem() });
  const pack = { id: 'starter', kind: 'non-consumable', coins: 100, entitlement: 'no_ads', theme: 'gold' };
  grantProduct(s, pack);
  grantProduct(s, pack);
  grantProduct(s, pack, { replay: true });
  assert.equal(s.data.coins, 100);
  assert.equal(s.data.noAds, true);
  assert.deepEqual(s.data.themes, ['gold']);
  const coins = { id: 'c', kind: 'consumable', coins: 50 };
  grantProduct(s, coins); grantProduct(s, coins);
  assert.equal(s.data.coins, 200);
});

test('mock store buys and reports ownership', async () => {
  const s = createSave({ key: 'st', storage: mem() });
  const store = createStore({ products: [{ id: 'remove_ads', kind: 'non-consumable', entitlement: 'no_ads', price: '1 zł' }], save: s });
  await store.init();
  assert.equal(store.isMock, true);
  assert.equal(await store.price('remove_ads'), '1 zł');
  assert.equal((await store.buy('remove_ads')).ok, true);
  assert.equal(store.owned('remove_ads'), true);
  assert.equal(s.data.noAds, true);
});

test('interstitial pacing respects noAds, first games and cadence', async () => {
  const s = createSave({ key: 'a', storage: mem() });
  const ads = createAds({ config: { interstitialFromGame: 3, interstitialEveryGames: 2, interstitialMinGapSec: 0 }, save: s });
  globalThis.document = { createElement: () => ({ querySelector: () => ({}), remove() {} }), body: { appendChild() {} } };
  s.data.games = 1;
  assert.equal(await ads.maybeInterstitial(), false);   // too early
  s.data.games = 3;
  assert.equal(await ads.maybeInterstitial(), false);   // odd game
  s.data.noAds = true; s.data.games = 4;
  assert.equal(await ads.maybeInterstitial(), false);   // bought remove ads
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createAds } from '../src/ads.js';
import { createTelemetry } from '../src/telemetry.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const fresh = () => createSave({ key: 't', defaults: { noAds: false, games: 10, lastInterstitial: 0 }, storage: mem() });
const CONFIG = { testing: true, android: { interstitial: 'i', rewarded: 'r' } };
const spy = () => { const events = []; return { events, track(name, props) { events.push([name, props]); return true; } }; };

async function withCapacitor(cap, fn) {
  const prev = globalThis.Capacitor;
  globalThis.Capacitor = cap;
  try { return await fn(); } finally { globalThis.Capacitor = prev; }
}

const admobPlugin = () => ({
  async initialize() {},
  async requestConsentInfo() { return { isConsentFormAvailable: false, status: 'NOT_REQUIRED' }; },
  async prepareRewardVideoAd() {},
  async showRewardVideoAd() { return { type: 'coins', amount: 1 }; }
});

test('ads_state: sent after init with ads.status, no duplicates on retries', async () => {
  const cap = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} };
  await withCapacitor(cap, async () => {
    const telemetry = spy();
    const ads = createAds({ config: CONFIG, save: fresh(), telemetry });
    assert.deepEqual(telemetry.events, [], 'nothing before init()');
    await ads.init();
    assert.deepEqual(telemetry.events, [['ads_state', { status: 'unavailable: no AdMob plugin' }]]);
    // same result on every retry (init before each ad, a second init() call): no new events
    await ads.init();
    await ads.rewarded();
    await ads.maybeInterstitial();
    await Promise.all([ads.init(), ads.init()]);
    assert.equal(telemetry.events.length, 1);
    // the plugin shows up later and the retried init works: the change is reported once
    cap.Plugins.AdMob = admobPlugin();
    assert.equal(await ads.rewarded(), true);
    await ads.init();
    assert.deepEqual(telemetry.events, [
      ['ads_state', { status: 'unavailable: no AdMob plugin' }],
      ['ads_state', { status: 'admob' }]
    ]);
    assert.equal(ads.status, 'admob');
  });
});

test('ads_state: consent error and demo states are reported as status text', async () => {
  const plugin = { ...admobPlugin(), async requestConsentInfo() { throw new Error('Publisher misconfiguration'); } };
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { AdMob: plugin } }, async () => {
    const telemetry = spy();
    const ads = createAds({ config: CONFIG, save: fresh(), telemetry });
    await ads.init();
    assert.deepEqual(telemetry.events, [['ads_state', { status: 'admob, consent: Publisher misconfiguration' }]]);
  });
  await withCapacitor(undefined, async () => {
    const telemetry = spy();
    const ads = createAds({ config: CONFIG, save: fresh(), telemetry, native: false });
    await ads.init();
    await ads.init();
    assert.deepEqual(telemetry.events, [['ads_state', { status: 'demo' }]]);
  });
});

test('ads_state: a flapping init error is capped per session', async () => {
  let n = 0;
  const plugin = { ...admobPlugin(), async initialize() { throw new Error(`timeout ${++n}`); } };
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { AdMob: plugin } }, async () => {
    const telemetry = spy();
    const ads = createAds({ config: CONFIG, save: fresh(), telemetry });
    for (let i = 0; i < 10; i++) await ads.init();
    assert.equal(n, 10);
    assert.equal(telemetry.events.length, 5);
    assert.deepEqual(telemetry.events[0], ['ads_state', { status: 'unavailable: init: timeout 1' }]);
  });
});

test('ads_state: optional, broken or disabled telemetry never breaks ads', async () => {
  await withCapacitor(undefined, async () => {
    const ads = createAds({ config: CONFIG, save: fresh(), native: false });
    await ads.init();
    assert.equal(ads.status, 'demo');

    const throwing = { track() { throw new Error('boom'); } };
    const warn = console.warn;
    console.warn = () => {};
    try { await createAds({ config: CONFIG, save: fresh(), telemetry: throwing, native: false }).init(); }
    finally { console.warn = warn; }

    // disabled telemetry (TELEMETRY_APPROVED = false in games): nothing is queued or sent
    let fetches = 0;
    const off = createTelemetry({ game: 'g', version: '1.0.0', endpoint: '', fetch: async () => { fetches++; return { ok: true }; } });
    const ads2 = createAds({ config: CONFIG, save: fresh(), telemetry: off, native: false });
    await ads2.init();
    assert.equal(off.queueLength, 0);
    assert.equal(await off.flush(), false);
    assert.equal(fetches, 0);
  });
});

test('ads_state: real telemetry batch carries only the status prop', async () => {
  const sent = [];
  const telemetry = createTelemetry({
    game: 'hexpile', version: '1.2.0', endpoint: 'https://x.test/t',
    storage: mem(), fetch: async (_u, init) => { sent.push(JSON.parse(init.body)); return { ok: true }; },
    win: null, doc: null, flushIntervalMs: 0, capacitor: { getPlatform: () => 'android' }
  });
  await withCapacitor({ getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} }, async () => {
    const ads = createAds({ config: CONFIG, save: fresh(), telemetry });
    await ads.init();
    await ads.init();
  });
  assert.equal(await telemetry.flush(), true);
  telemetry.destroy();
  assert.equal(sent.length, 1);
  const events = sent[0].events.filter((e) => e.name === 'ads_state');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].props, { status: 'unavailable: no AdMob plugin' });
  assert.equal(sent[0].game, 'hexpile');
  assert.equal(sent[0].version, '1.2.0');
});

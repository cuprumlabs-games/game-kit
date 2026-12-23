import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import { createUI } from '../src/ui.js';
import { buildStoreUrls } from '../src/crosspromo.js';
import { createReview, REVIEW_DEFAULTS, DAY_MS, localDay } from '../src/review.js';
import * as kit from '../src/index.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

const START = new Date(2026, 0, 10, 12, 0, 0).getTime();

function makeClock(start = START) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  now.nextDay = (n = 1) => { t += n * DAY_MS; };
  return now;
}

function makePlugin({ fail = false } = {}) {
  const plugin = {
    calls: 0,
    async requestReview() {
      plugin.calls++;
      if (fail) throw new Error('offline');
    }
  };
  return plugin;
}

function makeSave(storage = mem()) {
  return createSave({ key: 'review.test', storage });
}

/** Reaches eligibility: 3 distinct days and 4 moments, so the 5th maybeAsk asks. */
async function warmUp(review, now) {
  await review.maybeAsk({ reason: 'win' });   // day 1 (counted on create)
  now.nextDay();
  await review.maybeAsk({ reason: 'win' });   // day 2
  now.nextDay();
  await review.maybeAsk({ reason: 'win' });   // day 3
  await review.maybeAsk({ reason: 'win' });   // moments = 4
}

test('defaults match the spec and module is exported', () => {
  assert.deepEqual({ ...REVIEW_DEFAULTS }, { minDays: 3, minMoments: 5, intervalDays: 30, maxAsks: 3 });
  assert.equal(kit.createReview, createReview);
  const review = createReview({ save: makeSave(), plugin: null });
  assert.deepEqual({ ...review.options }, { ...REVIEW_DEFAULTS });
});

test('asks only after 3 different days and 5 positive moments', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  const save = makeSave();
  const review = createReview({ save, plugin, now });

  // Five moments on a single day: not enough days.
  for (let i = 0; i < 5; i++) assert.equal(await review.maybeAsk({ reason: 'win' }), false);
  assert.equal(plugin.calls, 0);
  assert.equal(review.blocker(), 'days');

  now.nextDay();
  assert.equal(await review.maybeAsk(), false);
  assert.equal(save.data.review.days, 2);
  assert.equal(plugin.calls, 0);

  now.nextDay();
  assert.equal(await review.maybeAsk({ reason: 'record' }), true);
  assert.equal(plugin.calls, 1);
  assert.equal(save.data.review.asks, 1);
  assert.equal(save.data.review.lastAsk, now());
  assert.equal(save.data.review.lastReason, 'record');
});

test('needs 5 moments even when days are enough', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  const review = createReview({ save: makeSave(), plugin, now });
  now.nextDay(); review.markDay();
  now.nextDay(); review.markDay();
  for (let i = 0; i < 4; i++) assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'moments');
  assert.equal(plugin.calls, 0);
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 1);
});

test('same calendar day counts once; days persist across app launches', async () => {
  const now = makeClock();
  const storage = mem();
  const save1 = makeSave(storage);
  createReview({ save: save1, plugin: null, now });
  createReview({ save: save1, plugin: null, now });
  now.advance(60 * 60 * 1000);
  createReview({ save: save1, plugin: null, now });
  assert.equal(save1.data.review.days, 1);
  save1.persist(true);

  now.nextDay();
  const save2 = makeSave(storage);
  createReview({ save: save2, plugin: null, now });
  assert.equal(save2.data.review.days, 2);
  assert.equal(save2.data.review.lastDay, localDay(now()));
});

test('30-day gap between requests and at most 3 requests in total', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  const review = createReview({ save: makeSave(), plugin, now });
  await warmUp(review, now);
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 1);

  now.nextDay(29);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'interval');
  now.advance(DAY_MS - 1);
  assert.equal(await review.maybeAsk(), false);
  now.advance(1); // exactly 30 days
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 2);

  now.nextDay(30);
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 3);

  now.nextDay(400);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'limit');
  assert.equal(plugin.calls, 3);
  assert.equal(review.state.asks, 3);
});

test('thresholds are configurable', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  const review = createReview({ save: makeSave(), plugin, now, minDays: 1, minMoments: 1, intervalDays: 2, maxAsks: 1 });
  assert.equal(await review.maybeAsk(), true);
  now.nextDay(5);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'limit');
  assert.equal(plugin.calls, 1);
});

test('does not ask during gameplay or while another game-kit window is open', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  let playing = true;
  let busy = false;
  const review = createReview({ save: makeSave(), plugin, now, isPlaying: () => playing, ui: { isBusy: () => busy } });
  await warmUp(review, now);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'playing');

  playing = false;
  assert.equal(await review.maybeAsk({ playing: true }), false);
  busy = true;
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'busy');
  assert.equal(plugin.calls, 0);

  busy = false;
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 1);
});

test('a throwing isPlaying / isBusy callback does not break the game', async () => {
  const now = makeClock();
  const plugin = makePlugin();
  const review = createReview({ save: makeSave(), plugin, now, isPlaying: () => { throw new Error('x'); }, isBusy: () => { throw new Error('y'); } });
  await warmUp(review, now);
  assert.equal(await review.maybeAsk(), true);
});

test('web / no plugin / offline: silent no-op, nothing counted as a request', async () => {
  const prevCap = globalThis.Capacitor;
  try {
    // Plain web: no Capacitor global.
    delete globalThis.Capacitor;
    let now = makeClock();
    let review = createReview({ save: makeSave(), now });
    await warmUp(review, now);
    assert.equal(await review.maybeAsk(), false);
    assert.equal(review.state.asks, 0);

    // Capacitor web platform with a plugin object registered: still a no-op.
    const webPlugin = makePlugin();
    globalThis.Capacitor = { getPlatform: () => 'web', isNativePlatform: () => false, Plugins: { InAppReview: webPlugin } };
    now = makeClock();
    review = createReview({ save: makeSave(), now });
    await warmUp(review, now);
    assert.equal(await review.maybeAsk(), false);
    assert.equal(webPlugin.calls, 0);

    // Android without the plugin installed.
    globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: {} };
    now = makeClock();
    review = createReview({ save: makeSave(), now });
    await warmUp(review, now);
    assert.equal(await review.maybeAsk(), false);

    // Android with the plugin from Capacitor.Plugins.
    const nativePlugin = makePlugin();
    globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { InAppReview: nativePlugin } };
    now = makeClock();
    review = createReview({ save: makeSave(), now });
    await warmUp(review, now);
    assert.equal(await review.maybeAsk(), true);
    assert.equal(nativePlugin.calls, 1);
  } finally {
    if (prevCap === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = prevCap;
  }

  // Offline / API error: no throw, request not counted, retried on the next moment.
  const now = makeClock();
  const failing = makePlugin({ fail: true });
  const save = makeSave();
  const review = createReview({ save, plugin: failing, now });
  await warmUp(review, now);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(failing.calls, 1);
  assert.equal(save.data.review.asks, 0);
});

test('missing or corrupted save does not throw', async () => {
  const review = createReview({ save: null, plugin: makePlugin() });
  assert.equal(await review.maybeAsk(), false);
  const save = makeSave();
  save.data.review = { days: 'x', moments: -3, asks: null, lastAsk: NaN };
  const r2 = createReview({ save, plugin: null, now: makeClock() });
  assert.equal(r2.state.moments, 0);
  assert.equal(r2.state.days, 1);
});

test('strings include PL and EN keys for review.* and settings.rate', () => {
  for (const lang of ['pl', 'en']) {
    for (const k of ['settings.rate', 'review.rate']) {
      assert.ok(KIT_STRINGS[lang][k], `missing ${lang}.${k}`);
    }
  }
  assert.equal(KIT_STRINGS.pl['settings.rate'], 'Oceń grę');
});

test('buildStoreUrls returns market:// and https URLs, rejects bad ids', () => {
  assert.deepEqual(buildStoreUrls('pl.cuprumlabs.snapblok'), {
    market: 'market://details?id=pl.cuprumlabs.snapblok',
    web: 'https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok'
  });
  assert.equal(buildStoreUrls(''), null);
  assert.equal(buildStoreUrls('noDots'), null);
  assert.equal(buildStoreUrls('a.b&x=1'), null);
});

// --- UI integration: settings row and isBusy() ---------------------------------

function withDom(fn) {
  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.children = [];
      this.listeners = {};
      this.attrs = {};
      this.className = '';
      this.style = { cssText: '' };
      this.classList = {
        add: (c) => { this.className = `${this.className} ${c}`.trim(); },
        remove: (c) => { this.className = this.className.split(' ').filter((x) => x !== c).join(' '); },
        toggle: () => {}
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    append(...nodes) { for (const n of nodes) { if (n && typeof n === 'object') n.parent = this; this.children.push(n); } }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
    click() { for (const f of this.listeners.click || []) f({ currentTarget: this }); }
    get textContent() { return this.children.map((c) => c.textContent ?? '').join(''); }
  }
  const prev = { document: globalThis.document, raf: globalThis.requestAnimationFrame, st: globalThis.setTimeout, cap: globalThis.Capacitor };
  const realSetTimeout = globalThis.setTimeout;
  globalThis.document = {
    documentElement: { lang: 'pl' },
    body: new El('body'),
    createElement: (tag) => new El(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: () => []
  };
  globalThis.requestAnimationFrame = (cb) => cb();
  globalThis.setTimeout = (cb, ms) => (ms === 260 ? (cb(), 0) : realSetTimeout(cb, ms));
  const findAll = (root, pred, out = []) => {
    for (const c of root.children || []) {
      if (c && c.tagName) { if (pred(c)) out.push(c); findAll(c, pred, out); }
    }
    return out;
  };
  return Promise.resolve()
    .then(() => fn({ layer: new El('div'), findAll }))
    .finally(() => {
      globalThis.document = prev.document;
      globalThis.requestAnimationFrame = prev.raf;
      globalThis.setTimeout = prev.st;
      if (prev.cap === undefined) delete globalThis.Capacitor; else globalThis.Capacitor = prev.cap;
    });
}

function makeUI(opts = {}) {
  const save = makeSave();
  const i18n = createI18n({ dicts: { pl: { 'howto.text': 'How' }, en: { 'howto.text': 'How' } } });
  i18n.setLang('pl');
  const ui = createUI({ save, i18n, autoCheck: false, ...opts });
  return { save, ui };
}

test('settings show "Oceń grę" only with game.appId and open market:// URL', () => withDom(async ({ layer, findAll }) => {
  const opened = [];
  globalThis.Capacitor = { getPlatform: () => 'android' };
  const { ui } = makeUI({ game: { appId: 'pl.cuprumlabs.demo' }, openUrl: (u) => { opened.push(u); } });
  ui.initLayer(layer);
  ui.showSettings();
  const btn = findAll(layer, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę')[0];
  assert.ok(btn, 'rate button present');
  btn.click();
  await new Promise((r) => realTick(r));
  assert.deepEqual(opened, ['market://details?id=pl.cuprumlabs.demo']);

  const layer2 = new layer.constructor('div');
  const { ui: noId } = makeUI();
  noId.initLayer(layer2);
  noId.showSettings();
  assert.equal(findAll(layer2, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę').length, 0);

  const layer3 = new layer.constructor('div');
  const { ui: hidden } = makeUI({ game: { appId: 'pl.cuprumlabs.demo' }, rate: false });
  hidden.initLayer(layer3);
  hidden.showSettings();
  assert.equal(findAll(layer3, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę').length, 0);

  // Invalid appId (no dot / dash) → buildStoreUrls() is null → no dead button
  for (const appId of ['nodots', 'pl.cuprum-labs.demo']) {
    const layer4 = new layer.constructor('div');
    const { ui: bad } = makeUI({ game: { appId } });
    bad.initLayer(layer4);
    bad.showSettings();
    assert.equal(findAll(layer4, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę').length, 0, appId);
  }
}));

function realTick(cb) { Promise.resolve().then(() => Promise.resolve()).then(cb); }

test('openStorePage falls back to https when market:// cannot be opened', () => withDom(async () => {
  const tried = [];
  globalThis.Capacitor = {
    getPlatform: () => 'android',
    isNativePlatform: () => true,
    Plugins: { AppLauncher: { openUrl: async ({ url }) => { tried.push(url); return { completed: !url.startsWith('market:') }; } } }
  };
  const { ui } = makeUI({ game: { appId: 'pl.cuprumlabs.demo' } });
  assert.equal(await ui.openStorePage(), true);
  assert.deepEqual(tried, [
    'market://details?id=pl.cuprumlabs.demo',
    'https://play.google.com/store/apps/details?id=pl.cuprumlabs.demo'
  ]);
  assert.equal(await ui.openStorePage(''), false);
}));

test('openStorePage: native opener fails for both URLs → false, no location.href = market://', () => withDom(async () => {
  const tried = [];
  const assigned = [];
  const prevWin = globalThis.window;
  globalThis.window = { location: { set href(v) { assigned.push(v); } }, open: (u) => { assigned.push(u); return {}; } };
  globalThis.Capacitor = {
    getPlatform: () => 'android',
    isNativePlatform: () => true,
    Plugins: { AppLauncher: { openUrl: async ({ url }) => { tried.push(url); return { completed: false }; } } }
  };
  try {
    const { ui } = makeUI({ game: { appId: 'pl.cuprumlabs.demo' } });
    assert.equal(await ui.openStorePage(), false);
    assert.equal(tried.length, 2);
    assert.deepEqual(assigned, [], 'no WebView navigation after native opener failure');
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
}));

test('ui.isBusy() tracks open overlays and blocks review.maybeAsk', () => withDom(async ({ layer }) => {
  const { ui, save } = makeUI();
  ui.initLayer(layer);
  assert.equal(ui.isBusy(), false);
  const close = ui.showPause({ onResume() {}, onRestart() {}, onHome() {} });
  assert.equal(ui.isBusy(), true);

  const now = makeClock();
  const plugin = makePlugin();
  const review = createReview({ save, ui, plugin, now });
  await warmUp(review, now);
  assert.equal(await review.maybeAsk(), false);
  assert.equal(review.blocker(), 'busy');

  close();
  close(); // double close must not underflow the counter
  assert.equal(ui.isBusy(), false);
  assert.equal(await review.maybeAsk(), true);
  assert.equal(plugin.calls, 1);
}));

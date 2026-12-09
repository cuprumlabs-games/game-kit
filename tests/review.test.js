import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import { createUI, buildPlayStoreUrls } from '../src/ui.js';
import { DAY_MS, DEFAULT_REVIEW_OPTIONS, createReview } from '../src/review.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

function makeDomEnv() {
  class FakeEl {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = {};
      this.listeners = {};
      this.className = '';
      this.disabled = false;
      this.value = '';
      this._text = '';
      this.style = { cssText: '' };
      this.classList = {
        add: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.add(c);
          this.className = [...set].join(' ');
        },
        remove: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = [...set].join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          const has = set.has(c);
          const next = force ?? !has;
          if (next) set.add(c); else set.delete(c);
          this.className = [...set].join(' ');
        }
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    append(...nodes) {
      for (const n of nodes) {
        const node = typeof n === 'string' ? { nodeType: 3, textContent: n } : n;
        if (node && typeof node === 'object') node.parent = this;
        this.children.push(node);
      }
    }
    remove() {
      this.removed = true;
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    }
    click() {
      if (this.disabled) return;
      this.onclick?.({ currentTarget: this });
      for (const fn of this.listeners.click || []) fn({ currentTarget: this });
    }
    get textContent() {
      if (this._text) return this._text;
      return this.children.map((c) => c.textContent ?? '').join('');
    }
    set textContent(v) { this._text = String(v); }
  }

  const findAll = (root, pred, out = []) => {
    for (const c of root.children || []) {
      if (c && typeof c === 'object' && c.tagName) {
        if (pred(c)) out.push(c);
        findAll(c, pred, out);
      }
    }
    return out;
  };

    const doc = {
    title: 'TestGame',
    documentElement: { lang: 'pl' },
    body: new FakeEl('body'),
    hidden: false,
    visibilityState: 'visible',
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
    },
    emit(type) {
      for (const fn of [...(this.listeners[type] || [])]) fn();
    },
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: () => [],
    querySelector: () => null
  };

  return { doc, findAll, layer: new FakeEl('div') };
}

function withGlobals(fn) {
  const env = makeDomEnv();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCap = globalThis.Capacitor;
  const prevNav = globalThis.navigator;
  const prevSetTimeout = globalThis.setTimeout;

  globalThis.document = env.doc;
  globalThis.window = {
    location: { href: '' },
    open: () => null,
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
    },
    emit(type) {
      for (const fn of [...(this.listeners[type] || [])]) fn();
    }
  };
  globalThis.requestAnimationFrame = (cb) => cb();
  globalThis.setTimeout = (cb, ms) => {
    if (ms === 260) { cb(); return 0; }
    return prevSetTimeout(cb, ms);
  };

  const cleanup = () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.setTimeout = prevSetTimeout;
    if (prevCap === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = prevCap;
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
  };

  return Promise.resolve().then(() => fn(env)).finally(cleanup);
}

function makeMockPlugin(impl) {
  const calls = { requestReview: 0 };
  return {
    calls,
    async requestReview() {
      calls.requestReview++;
      if (impl) return impl();
    }
  };
}

test('strings include PL and EN keys for settings.rate and review.*', () => {
  const keys = [
    'settings.rate',
    'review.title',
    'review.openStore',
    'review.unavailable',
    'review.thanks'
  ];
  for (const lang of ['pl', 'en']) {
    for (const k of keys) {
      assert.ok(KIT_STRINGS[lang][k], `missing ${lang}.${k}`);
    }
  }
  assert.deepEqual(DEFAULT_REVIEW_OPTIONS, {
    minDays: 3,
    minMoments: 5,
    cooldownDays: 30,
    maxPrompts: 3
  });
});

test('review requires at least 3 distinct days and 5 positive moments, with no custom overlay', async () => {
  await withGlobals(async ({ layer }) => {
    const storage = mem();
    const save = createSave({ key: 'rev-thresh', storage });
    let clock = Date.UTC(2026, 0, 1, 10, 0, 0);
    const plugin = makeMockPlugin();
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: { InAppReview: plugin }
    };

    // Without explicit plugin option, review stays silent even if Capacitor.Plugins.InAppReview exists
    const reviewNoOpt = createReview({ save: createSave({ key: 'rev-noopt', storage: mem() }), now: () => clock, minDays: 1, minMoments: 1 });
    assert.equal(await reviewNoOpt.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(plugin.calls.requestReview, 0);

    const review = createReview({ save, plugin, now: () => clock });

    // Day 1: 6 positive moments -> still only 1 distinct day -> blocked
    for (let i = 0; i < 6; i++) {
      assert.equal(await review.maybeAsk({ reason: 'level_win' }), false);
    }
    assert.equal(plugin.calls.requestReview, 0);
    assert.equal(save.data.review.moments, 6);
    assert.equal(save.data.review.days.length, 1);

    // Day 2: 2nd distinct day -> blocked
    clock += DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'new_best' }), false);
    assert.equal(plugin.calls.requestReview, 0);
    assert.equal(save.data.review.days.length, 2);

    // Day 3: 3rd distinct day and >= 5 moments -> triggers native requestReview
    clock += DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), true);
    assert.equal(plugin.calls.requestReview, 1);
    assert.equal(save.data.review.asks, 1);
    assert.equal(save.data.review.lastAsk, clock);
    assert.equal(layer.children.length, 0);

    // Separate check: 3 days reached before 5 moments -> waits for 5th moment
    const save2 = createSave({ key: 'rev-moments', storage: mem() });
    let clock2 = Date.UTC(2026, 1, 1, 12, 0, 0);
    const plugin2 = makeMockPlugin();
    const review2 = createReview({ save: save2, plugin: plugin2, now: () => clock2 });
    assert.equal(await review2.maybeAsk({ reason: 'level_win' }), false); // day 1, moment 1
    clock2 += DAY_MS;
    assert.equal(await review2.maybeAsk({ reason: 'level_win' }), false); // day 2, moment 2
    clock2 += DAY_MS;
    assert.equal(await review2.maybeAsk({ reason: 'level_win' }), false); // day 3, moment 3
    assert.equal(await review2.maybeAsk({ reason: 'level_win' }), false); // day 3, moment 4
    assert.equal(plugin2.calls.requestReview, 0);
    assert.equal(await review2.maybeAsk({ reason: 'new_best' }), true);  // day 3, moment 5
    assert.equal(plugin2.calls.requestReview, 1);
  });
});

test('review enforces 30-day cooldown, max 3 prompts, and custom threshold options', async () => {
  await withGlobals(async () => {
    const save = createSave({ key: 'rev-cap', storage: mem() });
    let clock = Date.UTC(2026, 2, 1, 8, 0, 0);
    const plugin = makeMockPlugin();

    const review = createReview({ save, plugin, now: () => clock });

    // Meet initial 3 days + 5 moments
    await review.maybeAsk({ reason: 'level_win' });
    clock += DAY_MS;
    await review.maybeAsk({ reason: 'level_win' });
    clock += DAY_MS;
    await review.maybeAsk({ reason: 'level_win' });
    await review.maybeAsk({ reason: 'level_win' });
    assert.equal(await review.maybeAsk({ reason: 'new_best' }), true);
    assert.equal(plugin.calls.requestReview, 1);

    // 29 days later -> still within 30-day cooldown
    clock += 29 * DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(plugin.calls.requestReview, 1);

    // Exactly 30 days after 1st prompt -> 2nd prompt allowed
    clock += DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), true);
    assert.equal(plugin.calls.requestReview, 2);

    // 30 days later -> 3rd prompt allowed
    clock += 30 * DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), true);
    assert.equal(plugin.calls.requestReview, 3);
    assert.equal(save.data.review.asks, 3);

    // 30 days later -> 4th prompt blocked by max 3 limit
    clock += 30 * DAY_MS;
    assert.equal(await review.maybeAsk({ reason: 'new_best' }), false);
    assert.equal(plugin.calls.requestReview, 3);

    // Custom thresholds override defaults
    const saveCustom = createSave({ key: 'rev-custom', storage: mem() });
    let clockCustom = Date.UTC(2026, 3, 1, 8, 0, 0);
    const pluginCustom = makeMockPlugin();
    const reviewCustom = createReview({
      save: saveCustom,
      plugin: pluginCustom,
      now: () => clockCustom,
      minDays: 1,
      minMoments: 2,
      cooldownDays: 7,
      maxPrompts: 2
    });
    assert.equal(await reviewCustom.maybeAsk(), false);
    assert.equal(await reviewCustom.maybeAsk(), true);
    clockCustom += 7 * DAY_MS;
    assert.equal(await reviewCustom.maybeAsk(), true);
    clockCustom += 7 * DAY_MS;
    assert.equal(await reviewCustom.maybeAsk(), false);
    assert.equal(pluginCustom.calls.requestReview, 2);
  });
});

test('review blocks during active gameplay or open game-kit overlay', async () => {
  await withGlobals(async ({ layer }) => {
    const save = createSave({ key: 'rev-guards', storage: mem() });
    const i18n = createI18n({ dicts: { pl: { 'howto.text': 'Opis' }, en: { 'howto.text': 'How' } } });
    i18n.setLang('pl');
    const ui = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      autoCheck: false
    });
    ui.initLayer(layer);

    let clock = Date.UTC(2026, 4, 1, 10, 0, 0);
    let playing = true;
    const plugin = makeMockPlugin();
    const review = createReview({
      save,
      plugin,
      ui,
      isPlaying: () => playing,
      now: () => clock,
      minDays: 1,
      minMoments: 1
    });

    // Gameplay active -> blocked
    assert.equal(await review.maybeAsk({ reason: 'new_best' }), false);
    assert.equal(plugin.calls.requestReview, 0);

    // Gameplay stops, but pause overlay is open -> blocked
    playing = false;
    const closePause = ui.showPause({ onResume: () => {}, onRestart: () => {}, onHome: () => {} });
    assert.equal(ui.hasOpenOverlay(), true);
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(plugin.calls.requestReview, 0);

    // Overlay closed and not playing -> succeeds
    closePause();
    assert.equal(ui.hasOpenOverlay(), false);
    assert.equal(await review.maybeAsk({ reason: 'level_win' }), true);
    assert.equal(plugin.calls.requestReview, 1);
  });
});

test('web, missing plugin, offline, and plugin errors do nothing without throwing', async () => {
  await withGlobals(async () => {
    const save = createSave({ key: 'rev-noop', storage: mem() });
    let clock = Date.UTC(2026, 5, 1, 10, 0, 0);

    // 1. Missing plugin option
    delete globalThis.Capacitor;
    const reviewNoPlugin = createReview({ save, now: () => clock, minDays: 1, minMoments: 1 });
    assert.equal(await reviewNoPlugin.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(save.data.review.asks, 0);

    // 2. Web platform with plugin passed -> still no-op
    const webPlugin = makeMockPlugin();
    globalThis.Capacitor = {
      getPlatform: () => 'web',
      isNativePlatform: () => false
    };
    const reviewWeb = createReview({ save, plugin: webPlugin, now: () => clock, minDays: 1, minMoments: 1 });
    assert.equal(await reviewWeb.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(webPlugin.calls.requestReview, 0);
    assert.equal(save.data.review.asks, 0);

    // 3. Offline on Android -> no-op, does not consume prompt quota
    const androidPlugin = makeMockPlugin();
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true
    };
    const reviewAndroid = createReview({ save, plugin: androidPlugin, now: () => clock, minDays: 1, minMoments: 1 });
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true
    });
    assert.equal(await reviewAndroid.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(androidPlugin.calls.requestReview, 0);
    assert.equal(save.data.review.asks, 0);

    // 4. Online, plugin throws -> caught silently, does not increment asks
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true
    });
    const errPlugin = makeMockPlugin(() => { throw new Error('Play Store unavailable'); });
    const reviewErr = createReview({ save, plugin: errPlugin, now: () => clock, minDays: 1, minMoments: 1 });
    assert.equal(await reviewErr.maybeAsk({ reason: 'level_win' }), false);
    assert.equal(errPlugin.calls.requestReview, 1);
    assert.equal(save.data.review.asks, 0);
    assert.equal(save.data.review.lastAsk, 0);
  });
});

test('showSettings renders optional Rate row from game.appId and opens market:// with https:// fallback', async () => {
  await withGlobals(async ({ findAll, layer }) => {
    assert.deepEqual(buildPlayStoreUrls('pl.cuprumlabs.snapblok'), {
      market: 'market://details?id=pl.cuprumlabs.snapblok',
      https: 'https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok'
    });
    assert.equal(buildPlayStoreUrls(''), null);

    const save = createSave({ key: 'rev-ui', storage: mem() });
    const i18n = createI18n({ dicts: { pl: { 'howto.text': 'Opis' }, en: { 'howto.text': 'How' } } });
    i18n.setLang('pl');

    // Without appId -> no Rate button
    const uiNoId = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      game: { name: 'Snapblok', version: '1.3.0' },
      autoCheck: false
    });
    uiNoId.initLayer(layer);
    uiNoId.showSettings({ onClose: () => {} });
    assert.equal(findAll(layer, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę').length, 0);

    // With appId and Android AppLauncher where market:// works
    const openedUrls = [];
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      Plugins: {
        AppLauncher: {
          canOpenUrl: async () => ({ value: true }),
          openUrl: async ({ url }) => { openedUrls.push(url); return { completed: true }; }
        }
      }
    };
    const layer2 = makeDomEnv().layer;
    const uiWithId = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      game: { name: 'Snapblok', version: '1.3.0', appId: 'pl.cuprumlabs.snapblok' },
      autoCheck: false
    });
    uiWithId.initLayer(layer2);
    uiWithId.showSettings({ onClose: () => {} });
    const rateBtn = findAll(layer2, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę')[0];
    assert.ok(rateBtn, 'expected Oceń grę button when game.appId is set');
    rateBtn.click();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(openedUrls, ['market://details?id=pl.cuprumlabs.snapblok']);

    // Android AppLauncher where market:// cannot open -> falls back to https://
    const fallbackUrls = [];
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      Plugins: {
        AppLauncher: {
          canOpenUrl: async ({ url }) => ({ value: !url.startsWith('market://') }),
          openUrl: async ({ url }) => { fallbackUrls.push(url); return { completed: true }; }
        }
      }
    };
    rateBtn.click();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(fallbackUrls, ['https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok']);

    // Custom openUrl returning false on market:// -> falls back to https://
    const customCalls = [];
    const layer3 = makeDomEnv().layer;
    const uiCustom = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      game: { name: 'Snapblok', version: '1.3.0', appId: 'pl.cuprumlabs.snapblok' },
      openUrl: (url) => {
        customCalls.push(url);
        return url.startsWith('market://') ? false : true;
      },
      autoCheck: false
    });
    uiCustom.initLayer(layer3);
    uiCustom.showSettings({ onClose: () => {} });
    findAll(layer3, (el) => el.tagName === 'BUTTON' && el.textContent === 'Oceń grę')[0].click();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(customCalls, [
      'market://details?id=pl.cuprumlabs.snapblok',
      'https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok'
    ]);

    // Web platform opens https:// directly
    delete globalThis.Capacitor;
    const webOpened = [];
    globalThis.window.open = (url) => { webOpened.push(url); return {}; };
    rateBtn.click();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(webOpened, ['https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok']);

    // Android without AppLauncher/App: tries market:// and succeeds if app leaves foreground
    const doc = globalThis.document;
    globalThis.Capacitor = { getPlatform: () => 'android' };
    globalThis.window.location = { href: '' };
    globalThis.window.open = () => null;
    rateBtn.click();
    assert.equal(globalThis.window.location.href, 'market://details?id=pl.cuprumlabs.snapblok');
    doc.hidden = true;
    doc.visibilityState = 'hidden';
    doc.emit('visibilitychange');
    await new Promise((r) => setImmediate(r));
    assert.equal(globalThis.window.location.href, 'market://details?id=pl.cuprumlabs.snapblok');
    assert.equal(findAll(doc.body, (el) => el.className.includes('toast')).length, 0);

    // Android without AppLauncher/App: if market:// does not leave page, falls back to https://
    doc.hidden = false;
    doc.visibilityState = 'visible';
    globalThis.window.location = { href: '' };
    const fallbackWebOpened = [];
    globalThis.window.open = (url) => { fallbackWebOpened.push(url); return {}; };
    rateBtn.click();
    assert.equal(globalThis.window.location.href, 'market://details?id=pl.cuprumlabs.snapblok');
    await new Promise((r) => setTimeout(r, 550));
    assert.deepEqual(fallbackWebOpened, ['https://play.google.com/store/apps/details?id=pl.cuprumlabs.snapblok']);

    // Nothing could be opened -> reports failure with toast instead of false success
    delete globalThis.Capacitor;
    globalThis.window.open = () => null;
    globalThis.window.location = undefined;
    rateBtn.click();
    await new Promise((r) => setImmediate(r));
    const toasts = findAll(doc.body, (el) => el.className.includes('toast'));
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].textContent, 'Sklep Play jest teraz niedostępny');
  });
});

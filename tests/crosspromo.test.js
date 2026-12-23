import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import {
  CROSS_PROMO_DISMISS_MS,
  buildMarketUrl,
  buildPlayStoreUrl,
  buildStoreUrls,
  openStoreUrl,
  createCrossPromo
} from '../src/crosspromo.js';
import { createUI } from '../src/ui.js';
import games from '../src/games.json' with { type: 'json' };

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
      this.style = { cssText: '' };
      this.removed = false;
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
      for (const n of nodes) this.children.push(typeof n === 'string' ? { nodeType: 3, textContent: n } : n);
    }
    contains(target) {
      if (target === this) return true;
      return this.children.some((c) => c?.contains?.(target));
    }
    remove() { this.removed = true; }
    click(event = {}) {
      const ev = { currentTarget: this, target: event.target || this, stopPropagation() {}, preventDefault() {}, ...event };
      this.onclick?.(ev);
      for (const fn of this.listeners.click || []) fn(ev);
    }
    get textContent() {
      return this.children.map((c) => c.textContent ?? '').join('');
    }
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
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: () => []
  };

  return { doc, findAll, layer: new FakeEl('div') };
}

test('games.json contains all required Cuprum Labs titles, <=40 char descriptions, and Pasjans disabled', () => {
  const expectedActive = [
    ['snapblok', 'pl.cuprumlabs.snapblok'],
    ['hexpile', 'pl.cuprumlabs.hexpile'],
    ['pourly', 'pl.cuprumlabs.pourly'],
    ['tilelink', 'pl.cuprumlabs.tilelink'],
    ['arrowway', 'pl.cuprumlabs.arrowway'],
    ['plopfall', 'pl.cuprumlabs.plopfall'],
    ['wordrift', 'pl.cuprumlabs.wordrift'],
    ['pixgrid', 'pl.cuprumlabs.pixgrid'],
    ['miedziak', 'pl.cuprumlabs.miedziak'],
    ['screwtopia', 'pl.cuprumlabs.screwtopia']
  ];

  const byId = new Map(games.map((g) => [g.id, g]));
  for (const [id, appId] of expectedActive) {
    const entry = byId.get(id);
    assert.ok(entry, `missing ${id}`);
    assert.equal(entry.appId, appId);
    assert.equal(entry.enabled, true);
  }

  const pasjans = byId.get('pasjans');
  assert.ok(pasjans, 'missing pasjans');
  assert.equal(pasjans.appId, 'pl.cuprumlabs.pasjans');
  assert.equal(pasjans.enabled, false);

  assert.equal(byId.get('wordrift').name.pl, 'Słowiak');
  assert.equal(byId.get('wordrift').name.en, 'Wordrift');

  for (const g of games) {
    assert.ok(g.name.pl && g.name.en, `missing names for ${g.id}`);
    assert.ok(g.desc.pl && g.desc.pl.length <= 40, `PL desc too long for ${g.id}: ${g.desc.pl?.length}`);
    assert.ok(g.desc.en && g.desc.en.length <= 40, `EN desc too long for ${g.id}: ${g.desc.en?.length}`);
    assert.ok(g.accent && g.icon, `missing accent/icon for ${g.id}`);
  }
});

test('strings include PL and EN keys for crosspromo and settings.ourGames, and package exports ./crosspromo', () => {
  const keys = [
    'settings.ourGames',
    'crosspromo.title',
    'crosspromo.see',
    'crosspromo.dismiss',
    'crosspromo.listTitle',
    'crosspromo.empty'
  ];
  for (const lang of ['pl', 'en']) {
    for (const k of keys) {
      assert.ok(KIT_STRINGS[lang][k], `missing ${lang}.${k}`);
    }
  }

  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.exports['./crosspromo'], './src/crosspromo.js');
});

test('createCrossPromo fails closed without currentAppId, excludes current game and skips disabled games', () => {
  const save = createSave({ key: 'cp.failclosed', storage: mem() });
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  i18n.setLang('pl');

  const noCurrent = createCrossPromo({ save, i18n });
  assert.deepEqual(noCurrent.list(), []);
  assert.equal(noCurrent.pick(), null);

  const blankCurrent = createCrossPromo({ save, i18n, currentAppId: '   ' });
  assert.deepEqual(blankCurrent.list(), []);
  assert.equal(blankCurrent.pick(), null);

  const promo = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.snapblok' });
  const list = promo.list();
  assert.equal(list.length, 9);
  assert.ok(!list.some((g) => g.appId === 'pl.cuprumlabs.snapblok'));
  assert.ok(!list.some((g) => g.id === 'pasjans' || g.enabled === false));

  for (let i = 0; i < 30; i++) {
    const picked = promo.pick();
    assert.ok(picked);
    assert.notEqual(picked.appId, 'pl.cuprumlabs.snapblok');
    assert.notEqual(picked.id, 'pasjans');
    assert.notEqual(picked.enabled, false);
  }
});

test('createCrossPromo rotates without repeating twice in a row and persists lastId in save', () => {
  const storage = mem();
  const save = createSave({ key: 'cp.rotate', storage });
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  i18n.setLang('en');

  const sampleGames = [
    { id: 'cur', appId: 'pl.cuprumlabs.cur', name: { pl: 'Cur', en: 'Cur' }, desc: { pl: 'A', en: 'A' }, enabled: true },
    { id: 'one', appId: 'pl.cuprumlabs.one', name: { pl: 'Jeden', en: 'One' }, desc: { pl: 'Opis 1', en: 'Desc 1' }, enabled: true },
    { id: 'two', appId: 'pl.cuprumlabs.two', name: { pl: 'Dwa', en: 'Two' }, desc: { pl: 'Opis 2', en: 'Desc 2' }, enabled: true },
    { id: 'off', appId: 'pl.cuprumlabs.off', name: { pl: 'Wył', en: 'Off' }, desc: { pl: 'Wył', en: 'Off' }, enabled: false }
  ];

  // Deterministic rng=0 always chooses index 0 of activePool, forcing rotation between 'one' and 'two'
  const promo1 = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.cur', games: sampleGames, rng: () => 0 });
  const first = promo1.pick();
  assert.equal(first.id, 'one');
  assert.equal(first.name, 'One');
  assert.equal(first.desc, 'Desc 1');
  assert.equal(save.data.crossPromo.lastId, 'one');

  // New instance reading persisted save must not pick 'one' again
  const saveReloaded = createSave({ key: 'cp.rotate', storage });
  const promo2 = createCrossPromo({ save: saveReloaded, i18n, currentAppId: 'pl.cuprumlabs.cur', games: sampleGames, rng: () => 0 });
  const second = promo2.pick();
  assert.equal(second.id, 'two');
  assert.equal(saveReloaded.data.crossPromo.lastId, 'two');

  const third = promo2.pick();
  assert.equal(third.id, 'one');

  // Single eligible candidate still works without returning null
  const singlePromo = createCrossPromo({
    save,
    i18n,
    currentAppId: 'pl.cuprumlabs.cur',
    games: sampleGames.slice(0, 2),
    rng: () => 0
  });
  assert.equal(singlePromo.pick().id, 'one');
  assert.equal(singlePromo.pick().id, 'one');
});

test('createCrossPromo dismiss hides for 7 days and expires afterwards', () => {
  const storage = mem();
  let tNow = 1_700_000_000_000;
  const save = createSave({ key: 'cp.dismiss', storage });
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  const promo = createCrossPromo({
    save,
    i18n,
    currentAppId: 'pl.cuprumlabs.snapblok',
    now: () => tNow
  });

  assert.equal(CROSS_PROMO_DISMISS_MS, 7 * 24 * 60 * 60 * 1000);
  assert.equal(promo.isDismissed(), false);

  promo.dismiss();
  assert.equal(save.data.crossPromo.dismissedAt, tNow);
  assert.equal(promo.isDismissed(), true);

  tNow += CROSS_PROMO_DISMISS_MS - 1;
  assert.equal(promo.isDismissed(), true);

  tNow += 1;
  assert.equal(promo.isDismissed(), false);

  // Reloading from storage preserves dismissal state within 7 days
  tNow = save.data.crossPromo.dismissedAt + 1000;
  const reloadedSave = createSave({ key: 'cp.dismiss', storage });
  const reloadedPromo = createCrossPromo({
    save: reloadedSave,
    i18n,
    currentAppId: 'pl.cuprumlabs.snapblok',
    now: () => tNow
  });
  assert.equal(reloadedPromo.isDismissed(), true);
});

test('URL builders and openStoreUrl build market:// and play.google.com URLs with fallback', async () => {
  assert.equal(buildMarketUrl('pl.cuprumlabs.hexpile'), 'market://details?id=pl.cuprumlabs.hexpile');
  assert.equal(buildPlayStoreUrl('pl.cuprumlabs.hexpile'), 'https://play.google.com/store/apps/details?id=pl.cuprumlabs.hexpile');
  assert.deepEqual(buildStoreUrls('pl.cuprumlabs.hexpile'), {
    market: 'market://details?id=pl.cuprumlabs.hexpile',
    web: 'https://play.google.com/store/apps/details?id=pl.cuprumlabs.hexpile'
  });
  assert.equal(buildStoreUrls(''), null);
  assert.equal(buildStoreUrls('nodots'), null);
  assert.equal(await openStoreUrl('nodots', { openUrl: () => true }), false);
  assert.equal(buildMarketUrl(''), '');
  assert.equal(buildPlayStoreUrl(''), '');

  // Android + custom openUrl: market:// first, falls back to https:// when it throws
  const attempts = [];
  const ok = await openStoreUrl('pl.cuprumlabs.pourly', {
    android: true,
    openUrl: async (url) => {
      attempts.push(url);
      if (url.startsWith('market://')) throw new Error('no market');
      return true;
    }
  });
  assert.equal(ok, true);
  assert.deepEqual(attempts, [
    'market://details?id=pl.cuprumlabs.pourly',
    'https://play.google.com/store/apps/details?id=pl.cuprumlabs.pourly'
  ]);

  // undefined / null / { completed: false } are NOT success → web fallback is tried
  for (const marketRes of [undefined, null, false, { completed: false }, {}]) {
    const tried = [];
    const res = await openStoreUrl('pl.cuprumlabs.hexpile', {
      android: true,
      openUrl: (url) => { tried.push(url); return url.startsWith('market://') ? marketRes : { completed: true }; }
    });
    assert.equal(res, true);
    assert.equal(tried.length, 2, `market result ${JSON.stringify(marketRes)} must fall back`);
    assert.ok(tried[1].startsWith('https://play.google.com/'));
  }
  assert.equal(await openStoreUrl('pl.cuprumlabs.hexpile', { android: true, openUrl: () => undefined }), false);

  // Outside Android market:// is never tried
  const webOnly = [];
  assert.equal(await openStoreUrl('pl.cuprumlabs.pixgrid', { android: false, openUrl: (url) => { webOnly.push(url); return true; } }), true);
  assert.deepEqual(webOnly, ['https://play.google.com/store/apps/details?id=pl.cuprumlabs.pixgrid']);

  // Android location.href: market:// first, then https:// when the page is still visible
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const assigned = [];
  globalThis.window = { location: { set href(v) { assigned.push(v); } } };
  globalThis.document = { hidden: false, visibilityState: 'visible' };
  try {
    assert.equal(await openStoreUrl('pl.cuprumlabs.tilelink', { android: true, fallbackMs: 1 }), true);
    assert.deepEqual(assigned, [
      'market://details?id=pl.cuprumlabs.tilelink',
      'https://play.google.com/store/apps/details?id=pl.cuprumlabs.tilelink'
    ]);

    // Store app took over (page hidden) → no web navigation
    assigned.length = 0;
    globalThis.document = { hidden: true, visibilityState: 'hidden' };
    assert.equal(await openStoreUrl('pl.cuprumlabs.tilelink', { android: true, fallbackMs: 1 }), true);
    assert.deepEqual(assigned, ['market://details?id=pl.cuprumlabs.tilelink']);

    // market:// throws → web URL
    assigned.length = 0;
    globalThis.window = { location: { set href(v) { assigned.push(v); if (v.startsWith('market://')) throw new Error('scheme'); } } };
    assert.equal(await openStoreUrl('pl.cuprumlabs.tilelink', { android: true, fallbackMs: 1 }), true);
    assert.equal(assigned.at(-1), 'https://play.google.com/store/apps/details?id=pl.cuprumlabs.tilelink');
  } finally {
    globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('UI showHome tile and Settings "Nasze gry" respect currentAppId, session cache, dismiss and a11y', () => {
  const { doc, findAll, layer } = makeDomEnv();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (fn) => fn();

  try {
    const save = createSave({ key: 'cp.ui', storage: mem() });
    const i18n = createI18n({ dicts: { pl: { 'app.tagline': 'Tag', 'howto.text': 'Pomoc' }, en: { 'app.tagline': 'Tag', 'howto.text': 'Help' } } });
    i18n.setLang('pl');
    const ads = { isMock: true, privacy: () => {} };

    // 1. crossPromo: true WITHOUT currentAppId/game.appId must NOT self-promote
    const uiNoId = createUI({ save, i18n, ads, store: { products: [] }, autoCheck: false, crossPromo: true });
    const layerNoId = makeDomEnv().layer;
    uiNoId.initLayer(layerNoId);
    uiNoId.showHome({ title: 'Demo', colors: ['#fff'], onPlay: () => {}, onShop: () => {}, onSettings: () => {} });
    assert.equal(findAll(layerNoId, (el) => el.className.includes('cp-tile')).length, 0);
    uiNoId.showSettings({ onClose: () => {} });
    assert.equal(findAll(layerNoId, (el) => el.textContent === 'Nasze gry').length, 0);

    // 2. crossPromo: true WITH game.appId shows tile and caches pick for the session
    const opened = [];
    const ui = createUI({
      save,
      i18n,
      ads,
      store: { products: [] },
      autoCheck: false,
      game: { name: 'Snapblok', version: '1.0.0', appId: 'pl.cuprumlabs.snapblok' },
      crossPromo: { android: true, openUrl: (url) => { opened.push(url); return true; } }
    });
    ui.initLayer(layer);
    ui.showHome({ title: 'Snapblok', colors: ['#ffd23f'], best: 100, onPlay: () => {}, onShop: () => {}, onSettings: () => {} });

    const tiles = findAll(layer, (el) => el.className.includes('cp-tile'));
    assert.equal(tiles.length, 1);
    const tile = tiles[0];
    // No nested interactive button inside div[role=button]
    assert.equal(tile.attrs.role, undefined);
    assert.equal(tile.attrs.tabindex, undefined);

    const firstPickedName = findAll(tile, (el) => el.className === 'cp-name')[0].textContent;
    assert.notEqual(firstPickedName, 'Snapblok');
    assert.notEqual(firstPickedName, 'Pasjans');

    // Second showHome in the same session keeps the same picked game
    const layerAgain = makeDomEnv().layer;
    ui.initLayer(layerAgain);
    ui.showHome({ title: 'Snapblok', colors: ['#ffd23f'], best: 100, onPlay: () => {}, onShop: () => {}, onSettings: () => {} });
    const secondPickedName = findAll(layerAgain, (el) => el.className === 'cp-name')[0].textContent;
    assert.equal(secondPickedName, firstPickedName);

    // Clicking "Zobacz" opens store; clicking "×" dismisses without opening store
    const seeBtn = findAll(layerAgain, (el) => el.tagName === 'BUTTON' && el.textContent === 'Zobacz')[0];
    seeBtn.click();
    assert.equal(opened.length, 1);
    assert.ok(opened[0].startsWith('market://details?id=pl.cuprumlabs.'));

    const closeBtn = findAll(layerAgain, (el) => el.className.includes('cp-close'))[0];
    closeBtn.click();
    assert.equal(opened.length, 1);
    assert.ok(save.data.crossPromo.dismissedAt > 0);

    // After dismiss, showHome does not render tile
    const layerAfterDismiss = makeDomEnv().layer;
    ui.initLayer(layerAfterDismiss);
    ui.showHome({ title: 'Snapblok', colors: ['#ffd23f'], onPlay: () => {}, onShop: () => {}, onSettings: () => {} });
    assert.equal(findAll(layerAfterDismiss, (el) => el.className.includes('cp-tile')).length, 0);

    // Settings still shows "Nasze gry" and opens full list without Snapblok or Pasjans
    ui.showSettings({ onClose: () => {} });
    const ourGamesBtn = findAll(layerAfterDismiss, (el) => el.tagName === 'BUTTON' && el.textContent.includes('Nasze gry'))[0];
    assert.ok(ourGamesBtn, 'expected Nasze gry row in settings');
    ourGamesBtn.click();

    const gamesCard = findAll(layerAfterDismiss, (el) => el.className.includes('card games'))[0];
    assert.ok(gamesCard, 'expected games list overlay');
    const rowNames = findAll(gamesCard, (el) => el.className === 'cp-name').map((el) => el.textContent);
    assert.equal(rowNames.length, 9);
    assert.ok(!rowNames.includes('Snapblok'));
    assert.ok(!rowNames.includes('Pasjans'));
    assert.ok(rowNames.includes('Słowiak'));
  } finally {
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

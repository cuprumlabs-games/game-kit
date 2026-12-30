import { createAchievements } from '../src/achievements.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { createUI } from '../src/ui.js';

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
      this.value = '';
      this._text = '';
      this._html = '';
      this.style = { cssText: '' };
      this.disabled = false;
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
        },
        contains: (c) => this.className.split(/\s+/).filter(Boolean).includes(c)
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    append(...nodes) {
      for (const n of nodes) {
        if (n == null || n === false) continue;
        this.children.push(typeof n === 'string' ? { nodeType: 3, textContent: n } : n);
      }
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    remove() { this.removed = true; }
    click() {
      this.onclick?.({ currentTarget: this });
      for (const fn of this.listeners.click || []) fn({ currentTarget: this });
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) { this._html = String(v); }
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
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: (sel) => {
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        return findAll(doc.body, (el) => el.classList.contains(cls));
      }
      return [];
    }
  };

  return { doc, findAll, layer: new FakeEl('div') };
}

function withDom(fn) {
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const env = makeDomEnv();
  globalThis.document = env.doc;
  globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
  try {
    return fn(env);
  } finally {
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
  }
}

function makeSetup(overrides = {}) {
  const save = createSave({
    key: 'ui13.v1',
    defaults: { best: 42, theme: 'neon', themes: ['neon'], coins: 120 },
    storage: mem()
  });
  const i18n = createI18n({
    dicts: {
      pl: { 'app.tagline': 'Test', 'howto.text': 'Opis', 'theme.neon': 'Neon', 'theme.ocean': 'Ocean' },
      en: { 'app.tagline': 'Test', 'howto.text': 'Desc', 'theme.neon': 'Neon', 'theme.ocean': 'Ocean' }
    }
  });
  i18n.setLang('pl');
  return { save, i18n, ...overrides };
}

test('createUI allows ads: null and store: null without throwing in showSettings or showShop', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  const ui = createUI({
    save,
    i18n,
    ads: null,
    store: null,
    themes: [{ id: 'neon', price: 0 }, { id: 'ocean', price: 100 }],
    autoCheck: false
  });
  ui.initLayer(layer);

  ui.showSettings({ onClose: () => {} });
  const buttons = findAll(layer, (el) => el.tagName === 'BUTTON');
  assert.equal(buttons.some((b) => b.textContent.includes('Prywatność')), false);

  layer.replaceChildren();
  ui.showShop({ onClose: () => {} });
  const tabs = findAll(layer, (el) => el.classList.contains('tab'));
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].textContent, 'Motywy');
  const cards = findAll(layer, (el) => el.classList.contains('theme-card'));
  assert.equal(cards.length, 2);
}));

test('showHome supports showShop: false, playLabel, and subline (while remaining backwards compatible)', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  const ui = createUI({ save, i18n, ads: null, store: null, autoCheck: false });
  ui.initLayer(layer);

  // Backwards-compatible defaults
  ui.showHome({
    title: 'TEST',
    colors: ['#fff'],
    best: 123,
    hasSaved: false,
    onPlay: () => {},
    onShop: () => {},
    onSettings: () => {}
  });
  let btns = findAll(layer, (el) => el.tagName === 'BUTTON');
  assert.ok(btns.some((b) => b.textContent === '▶ Graj'));
  assert.ok(btns.some((b) => b.textContent.includes('Sklep')));
  assert.ok(btns.some((b) => b.textContent.includes('Ustawienia')));
  assert.ok(findAll(layer, (el) => el.classList.contains('home-best'))[0].textContent.includes('Rekord: 123'));

  // Custom options: showShop: false, playLabel, string subline
  layer.replaceChildren();
  ui.showHome({
    title: 'TEST',
    colors: ['#fff'],
    best: 123,
    hasSaved: false,
    showShop: false,
    playLabel: 'Poziom 7',
    subline: 'Wyzwanie dnia: 3/5',
    onPlay: () => {},
    onSettings: () => {}
  });
  btns = findAll(layer, (el) => el.tagName === 'BUTTON');
  assert.ok(btns.some((b) => b.textContent === 'Poziom 7'));
  assert.equal(btns.some((b) => b.textContent.includes('Sklep')), false);
  assert.ok(btns.some((b) => b.textContent.includes('Ustawienia')));
  const sub = findAll(layer, (el) => el.classList.contains('home-best'));
  assert.equal(sub.length, 1);
  assert.equal(sub[0].textContent, 'Wyzwanie dnia: 3/5');

  // Empty subline hides the Rekord line even if best is passed
  layer.replaceChildren();
  ui.showHome({
    title: 'TEST',
    colors: ['#fff'],
    best: 123,
    subline: null,
    onPlay: () => {},
    onSettings: () => {}
  });
  assert.equal(findAll(layer, (el) => el.classList.contains('home-best')).length, 0);
}));

test('showShop({ tab }) opens requested tab and shop.addTab registers custom tabs', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  const store = {
    products: [{ id: 'pack', kind: 'consumable', price: '4,99 zł' }],
    isMock: true,
    owned: () => false,
    price: async () => '4,99 zł',
    buy: async () => ({ ok: true }),
    restore: async () => ({ ok: true })
  };
  const ads = { isMock: true, rewarded: async () => true };

  const ui = createUI({
    save,
    i18n,
    ads,
    store,
    themes: [{ id: 'neon', price: 0 }],
    autoCheck: false
  });
  ui.initLayer(layer);

  ui.shop.addTab({
    id: 'screws',
    label: 'Śruby',
    render: ({ render, h }) => h('div', { class: 'screw-list' },
      h('button', {
        class: 'btn mini',
        onclick: () => { save.addCoins(10); render(); }
      }, 'Kup śrubę'))
  });

  // Open directly on 'store' tab even though themes exist
  ui.showShop({ tab: 'store', onClose: () => {} });
  let tabs = findAll(layer, (el) => el.classList.contains('tab'));
  assert.deepEqual(tabs.map((t) => t.textContent), ['Motywy', 'Monety i dodatki', 'Śruby']);
  assert.ok(tabs[1].classList.contains('on'));
  assert.equal(findAll(layer, (el) => el.classList.contains('store-list')).length, 1);

  // Open directly on custom 'screws' tab
  layer.replaceChildren();
  ui.showShop({ tab: 'screws', onClose: () => {} });
  tabs = findAll(layer, (el) => el.classList.contains('tab'));
  assert.ok(tabs[2].classList.contains('on'));
  assert.equal(findAll(layer, (el) => el.classList.contains('screw-list')).length, 1);

  // Custom tab action triggers re-render and updates coins
  const buyBtn = findAll(layer, (el) => el.classList.contains('screw-list'))[0].children[0];
  buyBtn.click();
  assert.equal(save.data.coins, 130);

  // Reserved built-in tab IDs ('themes', 'store') are rejected
  assert.throws(() => ui.shop.addTab({ id: 'themes', label: 'X', render: () => null }), /reserved/);
  assert.throws(() => ui.shop.addTab({ id: 'store', label: 'Y', render: () => null }), /reserved/);
}));

test('custom shop tab close wrapper triggers onClose and empty shop shows a readable note', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  const ui = createUI({ save, i18n, ads: null, store: null, themes: [], autoCheck: false });
  ui.initLayer(layer);

  let closed = 0;
  let customClose = null;
  ui.shop.addTab({
    id: 'screws',
    label: 'Śruby',
    render: ({ close, h }) => { customClose = close; return h('div', { class: 'screw-list' }, 'OK'); }
  });
  ui.showShop({ tab: 'screws', onClose: () => { closed++; } });
  assert.equal(typeof customClose, 'function');
  customClose();
  assert.equal(closed, 1);

  const empty = createUI({ save, i18n, ads: null, store: null, themes: [], autoCheck: false });
  layer.replaceChildren();
  empty.initLayer(layer);
  empty.showShop({ onClose: () => {} });
  assert.equal(findAll(layer, (el) => el.classList.contains('note')).length, 1);
}));

test('toast supports position option (top / bottom, defaults to bottom)', () => withDom(({ doc, layer }) => {
  const { save, i18n } = makeSetup();
  const ui = createUI({ save, i18n, ads: null, store: null, autoCheck: false });
  ui.initLayer(layer);

  ui.toast('Domyślny');
  let toasts = doc.body.children.filter((el) => !el.removed && el.classList.contains('toast'));
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].classList.contains('top'), false);

  ui.toast('Na górze', 'top');
  toasts = doc.body.children.filter((el) => !el.removed && el.classList.contains('toast'));
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].classList.contains('top'), true);

  ui.toast('Obiektem', { position: 'top' });
  toasts = doc.body.children.filter((el) => !el.removed && el.classList.contains('toast'));
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].classList.contains('top'), true);

  ui.toast('Na dole', { position: 'bottom' });
  toasts = doc.body.children.filter((el) => !el.removed && el.classList.contains('toast'));
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].classList.contains('top'), false);
}));

test('styles.css defines shop CSS variables, scrollable shop body, 48px touch targets, and top toast', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

  // Shop CSS variables with current defaults
  assert.match(css, /--card-soft:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.07\s*\)/);
  assert.match(css, /--tab-on:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.16\s*\)/);
  assert.match(css, /--tab-text:\s*#fff/);
  assert.match(css, /\.tab\.on\s*\{[^}]*background:\s*var\(--tab-on\);[^}]*color:\s*var\(--tab-text\)/);
  assert.match(css, /\.theme-card\s*\{[^}]*background:\s*var\(--card-soft\)/);
  assert.match(css, /\.product\s*\{[^}]*background:\s*var\(--card-soft\)/);

  // Scrollable shop body with Close button always visible
  assert.match(css, /\.card\.shop\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.card\.shop\s+\.shop-body\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.card\.shop\s*>\s*\.btn\.primary\s*\{[^}]*flex:\s*none/);

  // 48 px minimum buttons
  assert.match(css, /\.icon-btn\s*\{[^}]*width:\s*48px;\s*height:\s*48px/);
  assert.match(css, /\.btn\.ghost\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.btn\.mini\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.tab\s*\{[^}]*min-height:\s*48px/);

  // Top toast positioning
  assert.match(css, /\.toast\.top\s*\{[^}]*top:\s*calc\(var\(--safe-top\)\s*\+\s*22px\);\s*bottom:\s*auto/);
});

test('showShop: store.purchasesBlocked (Play Age Signals) shows "Niedostępne" instead of prices, rewarded ad stays', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  let bought = 0;
  const store = {
    products: [{ id: 'coins_500', kind: 'consumable', price: '2,99 zł' }, { id: 'remove_ads', kind: 'non-consumable', price: '9,99 zł' }],
    isMock: false,
    purchasesBlocked: true,
    owned: () => false,
    price: async () => '2,99 zł',
    buy: async () => { bought++; return { ok: true }; },
    restore: async () => ({ ok: true })
  };
  const ads = { isMock: true, rewarded: async () => true };
  const ui = createUI({ save, i18n, ads, store, themes: [], autoCheck: false });
  ui.initLayer(layer);
  ui.showShop({ tab: 'store', onClose: () => {} });

  const products = findAll(layer, (el) => el.classList.contains('product'));
  assert.equal(products.length, 3); // rewarded ad + 2 products
  const buttons = products.map((p) => findAll(p, (el) => el.tagName === 'BUTTON')[0]);
  assert.equal(buttons[0].textContent, 'Za darmo');
  for (const b of buttons.slice(1)) {
    assert.equal(b.textContent, 'Niedostępne');
    assert.equal(Object.hasOwn(b.attrs, 'disabled'), true);
    b.click();
  }
  assert.equal(bought, 0);
  const notes = findAll(layer, (el) => el.classList.contains('note')).map((n) => n.textContent);
  assert.ok(notes.includes('Zakupy w aplikacji są niedostępne na tym koncie.'));
  // restore stays available
  assert.ok(findAll(layer, (el) => el.tagName === 'BUTTON').some((b) => b.textContent === 'Przywróć zakupy'));
}));

test('showShop: without age restriction prices are shown as before', () => withDom(({ findAll, layer }) => {
  const { save, i18n } = makeSetup();
  const store = {
    products: [{ id: 'coins_500', kind: 'consumable', price: '2,99 zł' }],
    isMock: false,
    purchasesBlocked: false,
    owned: () => false,
    price: () => new Promise(() => {}),
    buy: async () => ({ ok: true }),
    restore: async () => ({ ok: true })
  };
  const ui = createUI({ save, i18n, ads: null, store, themes: [], autoCheck: false });
  ui.initLayer(layer);
  ui.showShop({ tab: 'store', onClose: () => {} });
  const product = findAll(layer, (el) => el.classList.contains('product'))[0];
  const btn = findAll(product, (el) => el.tagName === 'BUTTON')[0];
  assert.equal(btn.textContent, '2,99 zł');
  assert.equal(Object.hasOwn(btn.attrs, 'disabled'), false);
}));

test('achievements menu hides secrets, updates progress and clears badge on claim', () => withDom(({ layer, findAll, doc }) => {
  const setup = makeSetup({ autoCheck: false });
  const definitions = [
    { id: 'first', title: 'Start', description: 'Opis', stat: 'wins', goal: 2, reward: 5 },
    { id: 'secret', title: 'Sekret', description: 'Tajne', stat: 'wins', goal: 3, hidden: true }
  ];
  const achievements = createAchievements({ definitions, save: setup.save, storage: mem() });
  const ui = createUI({ ...setup, achievements });
  ui.initLayer(layer);
  ui.showHome({ title: 'Gra', colors: ['red'] });
  const button = label => findAll(layer, el => el.tagName === 'BUTTON' && el.textContent.includes(label))[0];
  button('Osiągnięcia').click();
  achievements.track('wins');
  assert.match(layer.textContent, /1 \/ 2/);
  assert.match(layer.textContent, /\?\?\?/);
  assert.doesNotMatch(layer.textContent, /Sekret|Tajne/);
  achievements.track('wins');
  assert.match(doc.body.textContent, /Start/);
  assert.match(button('Osiągnięcia').textContent, /1/);
  assert.equal(button('×2'), undefined);
  button('Odbierz').click();
  assert.equal(setup.save.data.coins, 125);
  assert.doesNotMatch(button('Osiągnięcia').textContent, /1/);
  achievements.track('wins');
  assert.match(layer.textContent, /Sekret/);
}));

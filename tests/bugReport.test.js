import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import {
  DEFAULT_SUPPORT_EMAIL,
  MAX_MAILTO_LENGTH,
  shortenUserAgent,
  buildBugReportMailto,
  createUI
} from '../src/ui.js';
import { resolveAppVersion } from '../tools/build.js';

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
      for (const n of nodes) this.children.push(typeof n === 'string' ? { nodeType: 3, textContent: n } : n);
    }
    remove() { this.removed = true; }
    click() {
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
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: () => []
  };

  return { doc, findAll, layer: new FakeEl('div') };
}

test('strings include PL and EN keys for settings.bugReport and bug.*', () => {
  const keys = [
    'settings.bugReport',
    'bug.title',
    'bug.deviceLabel',
    'bug.devicePlaceholder',
    'bug.descLabel',
    'bug.descPlaceholder',
    'bug.info',
    'bug.submit',
    'bug.back',
    'bug.mailSubject'
  ];
  for (const lang of ['pl', 'en']) {
    for (const k of keys) {
      assert.ok(KIT_STRINGS[lang][k], `missing ${lang}.${k}`);
    }
  }
});

test('shortenUserAgent keeps OS and device model only', () => {
  assert.equal(
    shortenUserAgent('Mozilla/5.0 (Linux; Android 15; SM-S918B Build/AP3A.240905.015; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.107 Mobile Safari/537.36'),
    'Android 15; SM-S918B'
  );
  assert.equal(
    shortenUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'),
    'Android 10'
  );
  assert.equal(
    shortenUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'),
    'iPhone; iOS 17.5'
  );
});

test('buildBugReportMailto builds default recipient, subject, encoding and technical metadata', () => {
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  i18n.setLang('pl');
  const url = buildBugReportMailto({
    gameName: 'Snapblok',
    version: '1.2.3',
    description: 'Błąd po kroku & znak = ? 100%',
    device: 'Samsung Galaxy, Android 15',
    lang: 'pl',
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S918B Build/AP3A; wv) AppleWebKit/537.36',
    screen: '360x640',
    context: () => 'poziom 7',
    t: i18n.t
  });

  assert.equal(DEFAULT_SUPPORT_EMAIL, 'games@cuprumlabs.pl');
  assert.ok(url.startsWith('mailto:games@cuprumlabs.pl?subject='));

  const query = url.split('?')[1];
  const params = new URLSearchParams(query);
  assert.equal(params.get('subject'), '[Snapblok 1.2.3] Zgłoszenie błędu');

  // Verify special characters in query string are percent-encoded, not raw
  assert.ok(!query.split('&body=')[1].includes('&'));
  assert.ok(!query.split('&body=')[1].includes(' '));

  const body = params.get('body');
  assert.ok(body.includes('Błąd po kroku & znak = ? 100%'));
  assert.ok(body.includes('Samsung Galaxy, Android 15'));
  assert.ok(body.includes('\n---\n'));
  assert.ok(body.includes('Gra: Snapblok'));
  assert.ok(body.includes('Wersja: 1.2.3'));
  assert.ok(body.includes('Język: pl'));
  assert.ok(body.includes('Platforma: android'));
  assert.ok(body.includes('System: Android 15; SM-S918B'));
  assert.ok(body.includes('Ekran: 360x640'));
  assert.ok(body.includes('Kontekst: poziom 7'));
  assert.ok(!body.includes('AppleWebKit'));
  assert.ok(!body.includes('Build/AP3A'));
});

test('buildBugReportMailto supports custom email and EN strings', () => {
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  i18n.setLang('en');
  const url = buildBugReportMailto({
    supportEmail: 'help@custom.example',
    gameName: 'Blocky',
    version: '2.0.0',
    description: 'Crash on start',
    lang: 'en',
    platform: 'web',
    screen: '800x600',
    t: i18n.t
  });

  assert.ok(url.startsWith('mailto:help@custom.example?'));
  const params = new URLSearchParams(url.split('?')[1]);
  assert.equal(params.get('subject'), '[Blocky 2.0.0] Bug report');
  assert.ok(params.get('body').includes('Platform: web'));
});

test('buildBugReportMailto truncates long descriptions to stay within ~1800 chars without breaking encoding', () => {
  const i18n = createI18n({ dicts: { pl: {}, en: {} } });
  i18n.setLang('pl');
  const longDesc = 'Zażółć gęślą jaźń 🚀 '.repeat(250);
  const url = buildBugReportMailto({
    gameName: 'Snapblok',
    version: '1.1.0',
    description: longDesc,
    device: 'Pixel 8',
    lang: 'pl',
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36',
    screen: '360x640',
    context: 'level=14',
    t: i18n.t
  });

  assert.ok(url.length <= MAX_MAILTO_LENGTH, `expected <= ${MAX_MAILTO_LENGTH}, got ${url.length}`);
  const encodedBody = url.split('&body=')[1];
  const decoded = decodeURIComponent(encodedBody);
  assert.ok(decoded.includes('...'));
  assert.ok(decoded.includes('Gra: Snapblok'));
  assert.ok(decoded.includes('Kontekst: level=14'));
});

test('buildBugReportMailto excludes save data, ad IDs and sensitive context keys', () => {
  const url = buildBugReportMailto({
    gameName: 'Snapblok',
    version: '1.1.0',
    description: 'Test',
    context: {
      level: 5,
      save: 'SECRET_SAVE_BLOB',
      coins: 9999,
      adId: 'ca-app-pub-123456',
      purchases: ['remove_ads'],
      email: 'player@private.com'
    }
  });
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.ok(body.includes('level=5'));
  for (const forbidden of ['SECRET_SAVE_BLOB', '9999', 'ca-app-pub', 'remove_ads', 'player@private.com']) {
    assert.ok(!body.includes(forbidden), `unexpected sensitive value leaked: ${forbidden}`);
  }
});

test('showSettings places bugReport above privacy, opens mailto without save data, and respects bugReport: false', async () => {
  const { doc, findAll, layer } = makeDomEnv();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevNav = globalThis.navigator;

  globalThis.document = doc;
  globalThis.window = { innerWidth: 360, innerHeight: 640, location: { href: '' } };
  globalThis.requestAnimationFrame = (fn) => fn();
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36' },
    configurable: true
  });

  try {
    const save = createSave({
      key: 'secret-save-key',
      defaults: { best: 7777, coins: 4321, theme: 'secret_theme', purchases: ['vip_pack'] },
      storage: mem()
    });
    const i18n = createI18n({ dicts: { pl: { 'howto.text': 'Opis' }, en: { 'howto.text': 'Help' } } });
    i18n.setLang('pl');
    const ads = { isMock: false, privacy: () => {} };

    const ui = createUI({
      save,
      i18n,
      ads,
      store: { products: [] },
      supportEmail: 'qa@cuprumlabs.pl',
      game: { name: 'Snapblok', version: '1.1.0', context: () => 'board=9x9' }
    });
    ui.initLayer(layer);
    ui.showSettings({ onClose: () => {} });

    const buttons = findAll(layer, (el) => el.tagName === 'BUTTON').map((b) => b.textContent);
    const bugIdx = buttons.indexOf('Zgłoś błąd');
    const privacyIdx = buttons.indexOf('Prywatność i reklamy');
    assert.ok(bugIdx !== -1, 'expected Zgłoś błąd button in settings');
    assert.ok(privacyIdx !== -1, 'expected Prywatność i reklamy button in settings');
    assert.ok(bugIdx < privacyIdx, 'Zgłoś błąd must appear above Prywatność i reklamy');

    const bugBtn = findAll(layer, (el) => el.tagName === 'BUTTON' && el.textContent === 'Zgłoś błąd')[0];
    bugBtn.click();

    const bugCard = findAll(layer, (el) => el.className.includes('card bug'))[0];
    assert.ok(bugCard, 'expected bug report overlay card');
    const input = findAll(bugCard, (el) => el.tagName === 'INPUT')[0];
    const textarea = findAll(bugCard, (el) => el.tagName === 'TEXTAREA')[0];
    input.value = 'Pixel 7, Android 15';
    textarea.value = 'Zniknął przycisk';

    const sendBtn = findAll(bugCard, (el) => el.tagName === 'BUTTON' && el.textContent === 'Utwórz e-mail')[0];
    sendBtn.click();

    const openedUrl = globalThis.window.location.href;
    assert.ok(openedUrl.startsWith('mailto:qa@cuprumlabs.pl?'));
    const decoded = decodeURIComponent(openedUrl);
    assert.ok(decoded.includes('[Snapblok 1.1.0] Zgłoszenie błędu'));
    assert.ok(decoded.includes('Zniknął przycisk'));
    assert.ok(decoded.includes('Pixel 7, Android 15'));
    assert.ok(decoded.includes('Kontekst: board=9x9'));
    assert.ok(!decoded.includes('7777'));
    assert.ok(!decoded.includes('4321'));
    assert.ok(!decoded.includes('secret_theme'));
    assert.ok(!decoded.includes('vip_pack'));

    // Disabled via createUI({ bugReport: false })
    const layer2 = makeDomEnv().layer;
    const uiDisabled = createUI({ save, i18n, ads, store: { products: [] }, bugReport: false });
    uiDisabled.initLayer(layer2);
    uiDisabled.showSettings({ onClose: () => {} });
    assert.equal(findAll(layer2, (el) => el.tagName === 'BUTTON' && el.textContent === 'Zgłoś błąd').length, 0);

    // Disabled via showSettings({ bugReport: false })
    const layer3 = makeDomEnv().layer;
    ui.initLayer(layer3);
    ui.showSettings({ onClose: () => {}, bugReport: false });
    assert.equal(findAll(layer3, (el) => el.tagName === 'BUTTON' && el.textContent === 'Zgłoś błąd').length, 0);

    // Direct showBugReport call invokes onClose on Back button and supports Capacitor AppLauncher fallback
    const layer4 = makeDomEnv().layer;
    let closed = false;
    let openedViaCap = '';
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      Plugins: {
        AppLauncher: {
          openUrl: async ({ url }) => { openedViaCap = url; return { completed: true }; }
        }
      }
    };
    ui.initLayer(layer4);
    ui.showBugReport({ gameName: 'DirectGame', version: '3.0.0', context: 'stage=4', onClose: () => { closed = true; } });
    const directCard = findAll(layer4, (el) => el.className.includes('card bug'))[0];
    const directSend = findAll(directCard, (el) => el.tagName === 'BUTTON' && el.textContent === 'Utwórz e-mail')[0];
    const directBack = findAll(directCard, (el) => el.tagName === 'BUTTON' && el.textContent === 'Wróć')[0];
    directSend.click();
    await Promise.resolve();
    assert.ok(openedViaCap.startsWith('mailto:qa@cuprumlabs.pl?'));
    assert.ok(decodeURIComponent(openedViaCap).includes('[DirectGame 3.0.0] Zgłoszenie błędu'));
    assert.ok(decodeURIComponent(openedViaCap).includes('Platforma: android'));
    assert.ok(decodeURIComponent(openedViaCap).includes('Kontekst: stage=4'));
    directBack.click();
    assert.equal(closed, true);
  } finally {
    delete globalThis.Capacitor;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
  }
});

test('resolveAppVersion and createUI use __APP_VERSION__ and Android App.getInfo().version', async () => {
  assert.equal(
    resolveAppVersion({ env: { VERSION_NAME: 'v1.4.2' }, readFile: () => '{"version":"0.1.0"}' }),
    'v1.4.2'
  );
  assert.equal(
    resolveAppVersion({ env: {}, readFile: () => '{"version":"0.1.0"}' }),
    '0.1.0'
  );
  assert.equal(
    resolveAppVersion({ env: {}, readFile: () => { throw new Error('ENOENT'); } }),
    ''
  );

  const { doc, findAll, layer } = makeDomEnv();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCap = globalThis.Capacitor;
  const prevAppVer = globalThis.__APP_VERSION__;

  globalThis.document = doc;
  globalThis.window = { innerWidth: 360, innerHeight: 640, location: { href: '' } };
  globalThis.requestAnimationFrame = (fn) => fn();

  try {
    const save = createSave({ key: 'ver-test', storage: mem() });
    const i18n = createI18n({ dicts: { pl: { 'howto.text': 'Opis' }, en: { 'howto.text': 'Help' } } });
    i18n.setLang('pl');

    // 1. Default version from __APP_VERSION__ when game.version is omitted
    globalThis.__APP_VERSION__ = '1.0.42';
    delete globalThis.Capacitor;
    const uiBuild = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      game: { name: 'Snapblok' },
      autoCheck: false
    });
    uiBuild.initLayer(layer);
    uiBuild.showBugReport();
    const card1 = findAll(layer, (el) => el.className.includes('card bug'))[0];
    findAll(card1, (el) => el.tagName === 'BUTTON' && el.textContent === 'Utwórz e-mail')[0].click();
    const mail1 = decodeURIComponent(globalThis.window.location.href);
    assert.ok(mail1.includes('[Snapblok 1.0.42] Zgłoszenie błędu'));
    assert.ok(mail1.includes('Wersja: 1.0.42'));

    // 2. Android @capacitor/app App.getInfo().version overrides default version
    globalThis.__APP_VERSION__ = '0.1.0';
    globalThis.Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: {
        App: {
          getInfo: async () => ({ version: '1.3.9', build: '39' })
        }
      }
    };
    const layer2 = makeDomEnv().layer;
    const uiAndroid = createUI({
      save,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      game: { name: 'Snapblok' },
      autoCheck: false
    });
    await Promise.resolve();
    uiAndroid.initLayer(layer2);
    uiAndroid.showBugReport();
    const card2 = findAll(layer2, (el) => el.className.includes('card bug'))[0];
    findAll(card2, (el) => el.tagName === 'BUTTON' && el.textContent === 'Utwórz e-mail')[0].click();
    const mail2 = decodeURIComponent(globalThis.window.location.href);
    assert.ok(mail2.includes('[Snapblok 1.3.9] Zgłoszenie błędu'));
    assert.ok(mail2.includes('Wersja: 1.3.9'));
  } finally {
    if (prevAppVer === undefined) delete globalThis.__APP_VERSION__;
    else globalThis.__APP_VERSION__ = prevAppVer;
    if (prevCap === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = prevCap;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

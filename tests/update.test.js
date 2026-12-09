import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import { createUI } from '../src/ui.js';
import {
  UPDATE_AVAILABILITY,
  INSTALL_STATUS,
  RESULT_CODE,
  UPDATE_DISMISS_MS,
  createUpdater
} from '../src/update.js';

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
      for (const n of nodes) this.children.push(typeof n === 'string' ? { nodeType: 3, textContent: n } : n);
    }
    remove() {
      this.removed = true;
      if (this.parent) {
        this.parent.children = this.parent.children.filter((c) => c !== this);
      }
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

  class TrackedEl extends FakeEl {
    append(...nodes) {
      for (const n of nodes) {
        const node = typeof n === 'string' ? { nodeType: 3, textContent: n } : n;
        if (node && typeof node === 'object') node.parent = this;
        this.children.push(node);
      }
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
    body: new TrackedEl('body'),
    createElement: (tag) => new TrackedEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    querySelectorAll: () => []
  };

  return { doc, findAll, layer: new TrackedEl('div') };
}

function withDom(fn) {
  const env = makeDomEnv();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCap = globalThis.Capacitor;
  const prevSetTimeout = globalThis.setTimeout;

  globalThis.document = env.doc;
  globalThis.requestAnimationFrame = (cb) => cb();
  globalThis.setTimeout = (cb, ms) => {
    if (ms === 260) { cb(); return 0; }
    return prevSetTimeout(cb, ms);
  };

  const cleanup = () => {
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.setTimeout = prevSetTimeout;
    if (prevCap === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = prevCap;
  };

  return Promise.resolve()
    .then(() => fn(env))
    .finally(cleanup);
}

function makeDeps(lang = 'pl', uiOpts = {}) {
  const save = createSave({ key: `upd-${Math.random()}`, storage: mem() });
  const i18n = createI18n({ dicts: { pl: { 'app.tagline': 'Tag', 'howto.text': 'How' }, en: { 'app.tagline': 'Tag', 'howto.text': 'How' } } });
  i18n.setLang(lang);
  const ui = createUI({
    save,
    i18n,
    ads: { isMock: true },
    store: { products: [] },
    ...uiOpts
  });
  return { save, i18n, ui };
}

const HOME_ARGS = {
  title: 'game',
  colors: ['#fff'],
  best: 0,
  hasSaved: false,
  onPlay: () => {},
  onContinue: () => {},
  onShop: () => {},
  onSettings: () => {}
};

function makeMockPlugin(infoResult) {
  const listeners = new Map();
  const calls = { getInfo: 0, startFlexible: 0, completeFlexible: 0, removed: 0 };
  const plugin = {
    calls,
    async getAppUpdateInfo() {
      calls.getInfo++;
      return typeof infoResult === 'function' ? infoResult() : infoResult;
    },
    async startFlexibleUpdate() {
      calls.startFlexible++;
      return { code: RESULT_CODE.OK };
    },
    async completeFlexibleUpdate() {
      calls.completeFlexible++;
    },
    async addListener(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
      return {
        remove: async () => {
          calls.removed++;
          listeners.get(event)?.delete(cb);
        }
      };
    },
    emit(event, payload) {
      for (const cb of [...(listeners.get(event) || [])]) cb(payload);
    }
  };
  return plugin;
}

test('strings include PL and EN keys for update.*', () => {
  const keys = [
    'update.title',
    'update.message',
    'update.version',
    'update.now',
    'update.later',
    'update.downloading',
    'update.downloadingProgress',
    'update.ready',
    'update.restart'
  ];
  for (const lang of ['pl', 'en']) {
    for (const k of keys) {
      assert.ok(KIT_STRINGS[lang][k], `missing ${lang}.${k}`);
    }
  }
});

test('web or missing plugin: check() does nothing and throws no errors', async () => {
  await withDom(async ({ layer }) => {
    const { save, i18n, ui } = makeDeps('pl', { autoCheck: false });
    ui.initLayer(layer);

    // No Capacitor / no plugin
    delete globalThis.Capacitor;
    const updater = createUpdater({ ui, i18n, save });
    assert.equal(await updater.check(), false);
    assert.equal(layer.children.length, 0);

    // Capacitor on web platform with plugin present -> still ignored
    const plugin = makeMockPlugin({ updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE, availableVersionCode: 10 });
    globalThis.Capacitor = { getPlatform: () => 'web', Plugins: { AppUpdate: plugin } };
    assert.equal(await updater.check(), false);
    assert.equal(plugin.calls.getInfo, 0);
    assert.equal(layer.children.length, 0);
  });
});

test('no update available or API error: no overlay shown', async () => {
  await withDom(async ({ layer }) => {
    const { save, i18n, ui } = makeDeps('pl', { autoCheck: false });
    ui.initLayer(layer);

    const noUpdatePlugin = makeMockPlugin({ updateAvailability: UPDATE_AVAILABILITY.UPDATE_NOT_AVAILABLE });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: noUpdatePlugin } };
    const updater = createUpdater({ ui, i18n, save });
    assert.equal(await updater.check(), false);
    assert.equal(noUpdatePlugin.calls.getInfo, 1);
    assert.equal(layer.children.length, 0);

    // API error / offline
    const errPlugin = makeMockPlugin(() => { throw new Error('Network error'); });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: errPlugin } };
    assert.equal(await updater.check(), false);
    assert.equal(errPlugin.calls.getInfo, 1);
    assert.equal(layer.children.length, 0);
  });
});

test('update available: shows overlay, starts flexible update, and finishes with restart', async () => {
  await withDom(async ({ layer, findAll }) => {
    const { save, i18n, ui } = makeDeps('pl', { autoCheck: false });
    ui.initLayer(layer);
    ui.showHome(HOME_ARGS);

    const plugin = makeMockPlugin({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: 25,
      availableVersionName: '1.2.0'
    });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const updater = createUpdater({ ui, i18n, save });
    assert.equal(await updater.check(), true);

    const card = findAll(layer, (el) => el.className.includes('card update'))[0];
    assert.ok(card, 'expected update overlay card');
    assert.equal(findAll(card, (el) => el.tagName === 'H2')[0].textContent, 'Dostępna nowa wersja');
    assert.ok(findAll(card, (el) => el.className.includes('update-ver'))[0].textContent.includes('1.2.0'));

    const updateBtn = findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Aktualizuj')[0];
    const laterBtn = findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Później')[0];
    assert.ok(updateBtn);
    assert.ok(laterBtn);

    updateBtn.click();
    await Promise.resolve();
    assert.equal(plugin.calls.startFlexible, 1);
    assert.equal(updateBtn.disabled, true);

    plugin.emit('onFlexibleUpdateStateChange', {
      installStatus: INSTALL_STATUS.DOWNLOADING,
      bytesDownloaded: 50,
      totalBytesToDownload: 100
    });
    const msg = findAll(card, (el) => el.className.includes('update-msg'))[0];
    assert.ok(msg.textContent.includes('50%'));

    plugin.emit('onFlexibleUpdateStateChange', { installStatus: INSTALL_STATUS.DOWNLOADED });
    await Promise.resolve();
    assert.equal(plugin.calls.removed, 1);
    assert.equal(updateBtn.disabled, false);
    assert.equal(updateBtn.textContent, 'Uruchom ponownie');

    updateBtn.click();
    await Promise.resolve();
    assert.equal(plugin.calls.completeFlexible, 1);
  });
});

test('Later button silences the same version for 24h, resets after 24h or for newer version', async () => {
  await withDom(async ({ layer, findAll }) => {
    const { save, i18n, ui } = makeDeps('en', { autoCheck: false });
    ui.initLayer(layer);
    ui.showHome(HOME_ARGS);

    let clock = 1_000_000;
    let versionCode = 12;
    const plugin = makeMockPlugin(() => ({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: versionCode
    }));
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const updater = createUpdater({ ui, i18n, save, now: () => clock });
    assert.equal(await updater.check(), true);

    const card = findAll(layer, (el) => el.className.includes('card update'))[0];
    const laterBtn = findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Later')[0];
    laterBtn.click();
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 0);
    assert.deepEqual(save.data.updateDismissed, { version: '12', at: 1_000_000 });

    // Within 24h for same version -> silenced
    clock += UPDATE_DISMISS_MS - 1000;
    assert.equal(await updater.check(), false);
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 0);

    // Newer version within 24h -> shown!
    versionCode = 13;
    assert.equal(await updater.check(), true);
    const card2 = findAll(layer, (el) => el.className.includes('card update'))[0];
    findAll(card2, (el) => el.tagName === 'BUTTON' && el.textContent === 'Later')[0].click();

    // After 24h for version 13 -> shown again!
    clock += UPDATE_DISMISS_MS + 1;
    assert.equal(await updater.check(), true);
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 1);
  });
});

test('hiding overlay during background download re-opens restart prompt when downloaded', async () => {
  await withDom(async ({ layer, findAll }) => {
    const { save, i18n, ui } = makeDeps('pl', { autoCheck: false });
    ui.initLayer(layer);
    ui.showHome(HOME_ARGS);

    const plugin = makeMockPlugin({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: 30
    });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const updater = createUpdater({ ui, i18n, save });
    assert.equal(await updater.check(), true);

    const card = findAll(layer, (el) => el.className.includes('card update'))[0];
    findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Aktualizuj')[0].click();
    await Promise.resolve();

    // Player hides card while downloading
    findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Później')[0].click();
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 0);
    assert.equal(save.data.updateDismissed, null);

    // Download completes in background -> restart overlay opens
    plugin.emit('onFlexibleUpdateStateChange', { installStatus: INSTALL_STATUS.DOWNLOADED });
    await Promise.resolve();
    const restartCard = findAll(layer, (el) => el.className.includes('card update'))[0];
    assert.ok(restartCard);
    const restartBtn = findAll(restartCard, (el) => el.tagName === 'BUTTON' && el.textContent === 'Uruchom ponownie')[0];
    assert.ok(restartBtn);
  });
});

test('autoCheck defaults to true on showHome and can be disabled via createUI or createUpdater', async () => {
  await withDom(async ({ findAll }) => {
    const homeArgs = {
      title: 'game',
      colors: ['#fff'],
      best: 0,
      hasSaved: false,
      onPlay: () => {},
      onContinue: () => {},
      onShop: () => {},
      onSettings: () => {}
    };

    // 1. Default autoCheck: true via createUI
    const plugin1 = makeMockPlugin({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: 99
    });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin1 } };
    const env1 = makeDomEnv();
    const deps1 = makeDeps('pl');
    deps1.ui.initLayer(env1.layer);
    deps1.ui.showHome(homeArgs);
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin1.calls.getInfo, 1);
    assert.equal(findAll(env1.layer, (el) => el.className.includes('card update')).length, 1);

    // 2. Disabled via createUI({ autoCheck: false })
    const plugin2 = makeMockPlugin({ updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE, availableVersionCode: 99 });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin2 } };
    const env2 = makeDomEnv();
    const deps2 = makeDeps('pl', { autoCheck: false });
    deps2.ui.initLayer(env2.layer);
    deps2.ui.showHome(homeArgs);
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin2.calls.getInfo, 0);

    // 3. Disabled via createUpdater({ autoCheck: false })
    const plugin3 = makeMockPlugin({ updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE, availableVersionCode: 99 });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin3 } };
    const env3 = makeDomEnv();
    const deps3 = makeDeps('pl');
    const updater3 = createUpdater({ ui: deps3.ui, i18n: deps3.i18n, save: deps3.save, autoCheck: false });
    deps3.ui.initLayer(env3.layer);
    deps3.ui.showHome(homeArgs);
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin3.calls.getInfo, 0);
    // Manual check still works
    assert.equal(await updater3.check(), true);
    assert.equal(plugin3.calls.getInfo, 1);

    // 4. Calling updater.check() right after showHome does not trigger duplicate check
    const plugin4 = makeMockPlugin({ updateAvailability: UPDATE_AVAILABILITY.UPDATE_NOT_AVAILABLE });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin4 } };
    const env4 = makeDomEnv();
    const deps4 = makeDeps('pl');
    const updater4 = createUpdater({ ui: deps4.ui, i18n: deps4.i18n, save: deps4.save });
    deps4.ui.initLayer(env4.layer);
    deps4.ui.showHome(homeArgs);
    await updater4.check();
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin4.calls.getInfo, 1);
  });
});

test('autoCheck does not trigger on showPause, then triggers once on showHome', async () => {
  await withDom(async ({ layer, findAll }) => {
    const plugin = makeMockPlugin({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: 77
    });
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const { ui } = makeDeps('pl');
    ui.initLayer(layer);

    ui.showPause({ onResume: () => {}, onRestart: () => {}, onHome: () => {} });
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin.calls.getInfo, 0);
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 0);

    const homeArgs = {
      title: 'game',
      colors: ['#fff'],
      best: 0,
      hasSaved: false,
      onPlay: () => {},
      onContinue: () => {},
      onShop: () => {},
      onSettings: () => {}
    };
    ui.showHome(homeArgs);
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin.calls.getInfo, 1);
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 1);

    ui.showHome(homeArgs);
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin.calls.getInfo, 1);
  });
});

test('restart persists save immediately before completeFlexibleUpdate', async () => {
  await withDom(async ({ layer, findAll }) => {
    const callOrder = [];
    const mockSave = {
      data: { updateDismissed: null },
      persist(immediate) {
        callOrder.push(['persist', immediate]);
      }
    };
    const i18n = createI18n({ dicts: { pl: {}, en: {} } });
    i18n.setLang('pl');
    const ui = createUI({
      save: mockSave,
      i18n,
      ads: { isMock: true },
      store: { products: [] },
      autoCheck: false
    });
    ui.initLayer(layer);

    const plugin = makeMockPlugin({
      installStatus: INSTALL_STATUS.DOWNLOADED,
      availableVersionCode: 88
    });
    const origComplete = plugin.completeFlexibleUpdate;
    plugin.completeFlexibleUpdate = async (...args) => {
      callOrder.push(['completeFlexibleUpdate']);
      return origComplete.apply(plugin, args);
    };
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const updater = createUpdater({ ui, i18n, save: mockSave, autoCheck: false });
    ui.showHome(HOME_ARGS);
    assert.equal(await updater.check(), true);

    const card = findAll(layer, (el) => el.className.includes('card update'))[0];
    const restartBtn = findAll(card, (el) => el.tagName === 'BUTTON' && el.textContent === 'Uruchom ponownie')[0];
    assert.ok(restartBtn);

    restartBtn.click();
    await Promise.resolve();
    assert.deepEqual(callOrder, [
      ['persist', true],
      ['completeFlexibleUpdate']
    ]);
    assert.equal(plugin.calls.completeFlexible, 1);
  });
});

test('Play response arriving after home screen closed does not show overlay until next showHome', async () => {
  await withDom(async ({ layer, findAll }) => {
    let resolveInfo;
    const plugin = makeMockPlugin(() => new Promise((resolve) => { resolveInfo = resolve; }));
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { AppUpdate: plugin } };

    const { save, i18n, ui } = makeDeps('pl');
    ui.initLayer(layer);
    const updater = createUpdater({ ui, i18n, save });

    let played = false;
    const closeHome = ui.showHome({ ...HOME_ARGS, onPlay: () => { played = true; } });
    assert.equal(ui.isHomeVisible(), true);

    // Wait for autoCheck microtask to start getAppUpdateInfo()
    await new Promise((r) => setImmediate(r));
    assert.equal(plugin.calls.getInfo, 1);

    // Player enters gameplay before Play Store responds
    closeHome();
    assert.equal(ui.isHomeVisible(), false);
    assert.equal(played, false);

    resolveInfo({
      updateAvailability: UPDATE_AVAILABILITY.UPDATE_AVAILABLE,
      flexibleUpdateAllowed: true,
      availableVersionCode: 105,
      availableVersionName: '1.3.0'
    });
    await new Promise((r) => setImmediate(r));

    // Must NOT show update overlay during gameplay
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 0);

    // Returning to home screen displays the deferred update overlay without re-querying Play
    ui.showHome(HOME_ARGS);
    assert.equal(ui.isHomeVisible(), true);
    assert.equal(findAll(layer, (el) => el.className.includes('card update')).length, 1);
    assert.equal(plugin.calls.getInfo, 1);
  });
});

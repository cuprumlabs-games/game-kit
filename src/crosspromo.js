/**
 * Offline cross-promotion between Cuprum Labs games.
 *
 *   const crossPromo = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.snapblok' });
 *   const game = crossPromo.pick(); // random other enabled game, rotating (never same twice in a row)
 */

import defaultGames from './games.json' with { type: 'json' };
import { matchLang, KIT_LANGS } from './i18n.js';

export const CROSS_PROMO_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export function buildMarketUrl(appId) {
  const id = String(appId || '').trim();
  return id ? `market://details?id=${encodeURIComponent(id)}` : '';
}

export function buildPlayStoreUrl(appId) {
  const id = String(appId || '').trim();
  return id ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}` : '';
}

const APP_ID_RE = /^[A-Za-z][\w]*(\.[A-Za-z_][\w]*)+$/;

/** True for a valid Android application id (e.g. pl.cuprumlabs.snapblok). */
export function isValidAppId(appId) {
  return APP_ID_RE.test(String(appId || '').trim());
}

/**
 * Play Store URLs for appId: { market: 'market://…', web: 'https://play.google.com/…' },
 * or null when appId is not a valid Android application id.
 */
export function buildStoreUrls(appId) {
  if (!isValidAppId(appId)) return null;
  return {
    market: buildMarketUrl(appId),
    web: buildPlayStoreUrl(appId)
  };
}

function isAndroidEnv() {
  const platform = globalThis.Capacitor?.getPlatform?.();
  if (platform) return platform === 'android';
  return /Android/i.test(String(globalThis.navigator?.userAgent || ''));
}

function resolveOpener() {
  return globalThis.Capacitor?.Plugins?.AppLauncher?.openUrl
    || globalThis.Capacitor?.Plugins?.App?.openUrl
    || null;
}

/**
 * Only an explicit confirmation counts as success: `true` or `{ completed: true }`.
 * `undefined`, `null`, `false` and `{ completed: false }` mean "not opened".
 */
export function isOpenSuccess(res) {
  return res === true || (res != null && typeof res === 'object' && res.completed === true);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pageStillVisible() {
  const doc = globalThis.document;
  if (!doc) return true;
  if (doc.hidden === true) return false;
  return doc.visibilityState !== 'hidden';
}

/**
 * Opens the Google Play page of a game.
 * Android: tries market://details?id=<appId> first and falls back to
 * https://play.google.com/store/apps/details?id=<appId>.
 * Elsewhere (web, desktop, iOS): opens the https:// URL directly.
 *
 * Options:
 *   openUrl(url, urls)  custom opener; must return true / { completed: true } on success
 *   android             override platform detection (default: Capacitor platform or user agent)
 *   fallbackMs          location.href path (only without a native opener): how long to wait for the app switch before
 *                       navigating to the web URL (default 1500)
 */
export async function openStoreUrl(appId, { openUrl, android, fallbackMs = 1500 } = {}) {
  const urls = buildStoreUrls(appId);
  if (!urls) return false;
  const onAndroid = typeof android === 'boolean' ? android : isAndroidEnv();
  const order = onAndroid ? [urls.market, urls.web] : [urls.web];

  async function tryAll(fn) {
    for (const url of order) {
      try {
        if (isOpenSuccess(await fn(url))) return true;
      } catch { /* try next URL */ }
    }
    return false;
  }

  if (typeof openUrl === 'function') {
    return tryAll((url) => openUrl(url, urls));
  }

  const capOpener = resolveOpener();
  if (capOpener) {
    // A native opener answered "not opened" for every URL (e.g. no Play Store on the device).
    // Do not fall back to location.href = market://: in a WebView that can replace the game
    // with an ERR_UNKNOWN_URL_SCHEME page.
    return tryAll((url) => capOpener({ url }));
  }

  const win = globalThis.window;
  const loc = win?.location || globalThis.location;
  if (onAndroid && loc) {
    // market:// via navigation gives no result; if the app switch did not happen
    // (page still visible after fallbackMs), navigate to the web URL instead.
    try {
      loc.href = urls.market;
      await wait(fallbackMs);
      if (!pageStillVisible()) return true;
    } catch { /* fall back to web URL */ }
    try {
      loc.href = urls.web;
      return true;
    } catch {
      return false;
    }
  }

  const openFn = win?.open || globalThis.open;
  if (typeof openFn === 'function') {
    try {
      if (openFn(urls.web, '_blank', 'noopener')) return true;
    } catch { /* fall back to location */ }
  }
  if (loc) {
    try {
      loc.href = urls.web;
      return true;
    } catch { /* ignore */ }
  }
  return false;
}

function getLang(i18n) {
  const raw = String(i18n?.lang || globalThis.document?.documentElement?.lang || 'en').toLowerCase();
  return matchLang(raw, KIT_LANGS, 'en');
}

function resolveText(value, lang) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    return value[lang] ?? value.en ?? value.pl ?? '';
  }
  return '';
}

function ensureState(save) {
  if (!save?.data) return null;
  if (!save.data.crossPromo || typeof save.data.crossPromo !== 'object') {
    save.data.crossPromo = { lastId: null, dismissedAt: 0 };
  }
  return save.data.crossPromo;
}

export function createCrossPromo({
  save,
  i18n,
  currentAppId = '',
  games = defaultGames,
  now = Date.now,
  rng = Math.random,
  openUrl,
  android,
  fallbackMs
} = {}) {
  const current = String(currentAppId || '').trim();
  const catalog = Array.isArray(games) ? games : [];
  let memoryLastId = null;
  let memoryDismissedAt = 0;

  function isEligible(game) {
    if (!current) return false;
    if (!game || game.enabled === false) return false;
    const appId = String(game.appId || '').trim();
    if (!appId) return false;
    if (appId === current) return false;
    return true;
  }

  function localize(game) {
    const lang = getLang(i18n);
    return {
      ...game,
      name: resolveText(game.name, lang),
      desc: resolveText(game.desc, lang),
      accent: game.accent || '#ffd23f',
      icon: game.icon || '🎮'
    };
  }

  function list() {
    return catalog.filter(isEligible).map(localize);
  }

  function getLastId() {
    const state = save?.data?.crossPromo;
    if (state && typeof state === 'object' && state.lastId) return state.lastId;
    return memoryLastId;
  }

  function setLastId(id) {
    memoryLastId = id;
    const state = ensureState(save);
    if (state) {
      state.lastId = id;
      save.persist?.(true);
    }
  }

  function pick() {
    const candidates = catalog.filter(isEligible);
    if (!candidates.length) return null;

    const lastId = getLastId();
    const pool = candidates.length > 1 && lastId
      ? candidates.filter((g) => g.id !== lastId && g.appId !== lastId)
      : candidates;
    const activePool = pool.length ? pool : candidates;

    const r = Number(rng());
    const clamped = Number.isFinite(r) ? Math.min(0.999999999999, Math.max(0, r)) : 0;
    const chosen = activePool[Math.floor(clamped * activePool.length)];
    setLastId(chosen.id || chosen.appId);
    return localize(chosen);
  }

  function isDismissed() {
    const state = save?.data?.crossPromo;
    const at = state && typeof state === 'object' && Number.isFinite(state.dismissedAt)
      ? state.dismissedAt
      : memoryDismissedAt;
    if (!Number.isFinite(at) || at <= 0) return false;
    return (now() - at) < CROSS_PROMO_DISMISS_MS;
  }

  function dismiss() {
    const at = now();
    memoryDismissedAt = at;
    const state = ensureState(save);
    if (state) {
      state.dismissedAt = at;
      save.persist?.(true);
    }
    return at;
  }

  function open(gameOrAppId) {
    const appId = typeof gameOrAppId === 'string' ? gameOrAppId : gameOrAppId?.appId;
    return openStoreUrl(appId, { openUrl, android, fallbackMs });
  }

  return {
    pick,
    list,
    isDismissed,
    dismiss,
    open,
    urls: (gameOrAppId) => buildStoreUrls(typeof gameOrAppId === 'string' ? gameOrAppId : gameOrAppId?.appId)
  };
}

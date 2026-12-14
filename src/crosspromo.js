/**
 * Offline cross-promotion between Cuprum Labs games.
 *
 *   const crossPromo = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.snapblok' });
 *   const game = crossPromo.pick(); // random other enabled game, rotating (never same twice in a row)
 */

import defaultGames from './games.json' with { type: 'json' };

export const CROSS_PROMO_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export function buildMarketUrl(appId) {
  const id = String(appId || '').trim();
  return id ? `market://details?id=${encodeURIComponent(id)}` : '';
}

export function buildPlayStoreUrl(appId) {
  const id = String(appId || '').trim();
  return id ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}` : '';
}

export function buildStoreUrls(appId) {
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
 * Opens Google Play store page via market://details?id=<appId>
 * and falls back to https://play.google.com/store/apps/details?id=<appId>.
 */
export async function openStoreUrl(appId, { openUrl } = {}) {
  const urls = buildStoreUrls(appId);
  if (!urls.market || !urls.web) return false;

  if (typeof openUrl === 'function') {
    try {
      const res = await openUrl(urls.market, urls);
      if (res !== false && res?.completed !== false) return true;
    } catch { /* fall back to web URL */ }
    try {
      const res = await openUrl(urls.web, urls);
      return res !== false && res?.completed !== false;
    } catch {
      return false;
    }
  }

  const capOpener = resolveOpener();
  if (capOpener) {
    try {
      const res = await capOpener({ url: urls.market });
      if (res?.completed !== false) return true;
    } catch { /* fall back to web URL */ }
    try {
      const res = await capOpener({ url: urls.web });
      if (res?.completed !== false) return true;
    } catch { /* fall back to browser navigation */ }
  }

  const win = globalThis.window;
  const openFn = win?.open || globalThis.open;
  const loc = win?.location || globalThis.location;
  if (isAndroidEnv()) {
    if (typeof openFn === 'function') {
      try {
        const w = openFn(urls.market, '_blank', 'noopener');
        if (w) return true;
      } catch { /* fall back to web URL */ }
      try {
        const w = openFn(urls.web, '_blank', 'noopener');
        if (w) return true;
      } catch { /* fall back to location */ }
    }
    if (loc) {
      try {
        loc.href = urls.market;
        return true;
      } catch { /* fall back to web URL */ }
      try {
        loc.href = urls.web;
        return true;
      } catch { /* ignore */ }
    }
    return false;
  }

  if (typeof openFn === 'function') {
    try {
      const w = openFn(urls.web, '_blank', 'noopener');
      if (w) return true;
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
  return raw.startsWith('pl') ? 'pl' : 'en';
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
  openUrl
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
    return openStoreUrl(appId, { openUrl });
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

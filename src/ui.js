/**
 * DOM overlays shared by every game: HUD, home, pause, game over, shop, settings, bug report.
 *
 *   const ui = createUI({ save, i18n, ads, store, sound, themes, renderThemePreview, game: { name, version, context } });
 *   ui.initLayer(document.getElementById('layer'));
 *   const hud = ui.createHud(document.getElementById('ui'), { onPause, onCoins });
 *
 * themes: [{ id, price, accent, ... }]  (any shape; renderThemePreview(theme) returns a DOM node)
 * Game-specific strings: 'app.tagline', 'home.*', 'howto.text', 'product.<id>', 'product.<id>.desc', 'theme.<id>'.
 */

import { createUpdater } from './update.js';

export const DEFAULT_SUPPORT_EMAIL = 'games@cuprumlabs.pl';
export const MAX_MAILTO_LENGTH = 1800;

const SENSITIVE_CONTEXT_KEY = /^(save|storage|localStorage|purchases|coins|lastDaily|lastInterstitial|noAds|themes|adId|advertisingId|gaid|idfa|token|email|phone|userId|customerInfo|password|secret)$/i;

const MAIL_LABELS = {
  pl: {
    'bug.mailSubject': 'Zgłoszenie błędu',
    'bug.mailDesc': 'Opis',
    'bug.mailDevice': 'Urządzenie',
    'bug.mailGame': 'Gra',
    'bug.mailVersion': 'Wersja',
    'bug.mailLang': 'Język',
    'bug.mailPlatform': 'Platforma',
    'bug.mailSystem': 'System',
    'bug.mailScreen': 'Ekran',
    'bug.mailContext': 'Kontekst'
  },
  en: {
    'bug.mailSubject': 'Bug report',
    'bug.mailDesc': 'Description',
    'bug.mailDevice': 'Device',
    'bug.mailGame': 'Game',
    'bug.mailVersion': 'Version',
    'bug.mailLang': 'Language',
    'bug.mailPlatform': 'Platform',
    'bug.mailSystem': 'System',
    'bug.mailScreen': 'Screen',
    'bug.mailContext': 'Context'
  }
};

/** Shortens navigator.userAgent to OS and device model without browser bloat. */
export function shortenUserAgent(ua) {
  const raw = String(ua || '').trim();
  if (!raw) return '';
  const match = raw.match(/\(([^)]+)\)/);
  if (!match) return raw.slice(0, 80);
  const inner = match[1];
  if (/Android/i.test(inner)) {
    const parts = inner.split(';')
      .map((p) => p.replace(/\s*Build\/.*$/i, '').trim())
      .filter((p) => p && !/^(Linux|U|K|wv|Mobile)$/i.test(p));
    return parts.join('; ').slice(0, 80);
  }
  if (/iPhone|iPad|iPod/i.test(inner)) {
    const device = inner.match(/iPhone|iPad|iPod/i)?.[0] || '';
    const os = inner.match(/OS\s+([\d_]+)/i)?.[1]?.replace(/_/g, '.');
    return [device, os ? `iOS ${os}` : ''].filter(Boolean).join('; ');
  }
  return inner.slice(0, 80);
}

function sanitizeContext(context) {
  let value;
  try { value = typeof context === 'function' ? context() : context; }
  catch { return ''; }
  if (value == null || value === '') return '';
  if (typeof value === 'object') {
    const pairs = [];
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_CONTEXT_KEY.test(k) || v == null || typeof v === 'object' || typeof v === 'function') continue;
      pairs.push(`${k}=${String(v).trim()}`);
    }
    return pairs.join(', ').slice(0, 200);
  }
  return String(value).trim().slice(0, 200);
}

function fitEncoded(str, maxEncodedLen, suffix = '...') {
  if (encodeURIComponent(str).length <= maxEncodedLen) return str;
  const sufEncLen = encodeURIComponent(suffix).length;
  if (maxEncodedLen <= sufEncLen) return '';
  const chars = Array.from(str);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (encodeURIComponent(chars.slice(0, mid).join('')).length + sufEncLen <= maxEncodedLen) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + suffix;
}

/** Builds a mailto: URL capped to maxUrlLength without game save or personal data. */
export function buildBugReportMailto({
  supportEmail = DEFAULT_SUPPORT_EMAIL,
  gameName = '',
  version = '',
  context,
  description = '',
  device = '',
  lang,
  platform,
  userAgent,
  screen,
  t,
  maxUrlLength = MAX_MAILTO_LENGTH
} = {}) {
  const email = String(supportEmail || DEFAULT_SUPPORT_EMAIL).trim();
  const resolvedLang = String(lang || globalThis.document?.documentElement?.lang || globalThis.navigator?.language || 'en').trim();
  const fallbackDict = resolvedLang.toLowerCase().startsWith('pl') ? MAIL_LABELS.pl : MAIL_LABELS.en;
  const tr = (key) => {
    if (t) {
      const val = t(key);
      if (val && val !== key) return val;
    }
    return fallbackDict[key] || key;
  };

  const resolvedGame = String(gameName || '').trim();
  const resolvedVersion = String(version || '').trim();
  const resolvedPlatform = String(platform || globalThis.Capacitor?.getPlatform?.() || 'web').trim();
  const resolvedUA = shortenUserAgent(userAgent ?? globalThis.navigator?.userAgent ?? '');
  const resolvedScreen = String(screen || (
    globalThis.window?.innerWidth && globalThis.window?.innerHeight
      ? `${globalThis.window.innerWidth}x${globalThis.window.innerHeight}`
      : (globalThis.screen?.width && globalThis.screen?.height ? `${globalThis.screen.width}x${globalThis.screen.height}` : '')
  )).trim();
  const resolvedContext = sanitizeContext(context);

  const tag = [resolvedGame, resolvedVersion].filter(Boolean).join(' ');
  const subject = tag ? `[${tag}] ${tr('bug.mailSubject')}` : tr('bug.mailSubject');
  const prefix = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=`;
  const budget = Math.max(0, maxUrlLength - prefix.length);

  const techLines = [
    '---',
    `${tr('bug.mailGame')}: ${resolvedGame || '-'}`,
    `${tr('bug.mailVersion')}: ${resolvedVersion || '-'}`,
    `${tr('bug.mailLang')}: ${resolvedLang}`,
    `${tr('bug.mailPlatform')}: ${resolvedPlatform}`,
    resolvedUA ? `${tr('bug.mailSystem')}: ${resolvedUA}` : null,
    resolvedScreen ? `${tr('bug.mailScreen')}: ${resolvedScreen}` : null,
    resolvedContext ? `${tr('bug.mailContext')}: ${resolvedContext}` : null
  ].filter(Boolean);

  const cleanDesc = String(description || '').trim();
  const cleanDevice = String(device || '').trim();
  const tailParts = [];
  if (cleanDevice) tailParts.push(`${tr('bug.mailDevice')}: ${cleanDevice}`);
  tailParts.push(techLines.join('\n'));
  const tail = tailParts.join('\n\n');

  let body;
  if (cleanDesc) {
    const descHeader = `${tr('bug.mailDesc')}:\n`;
    const reserved = encodeURIComponent(`${descHeader}\n\n${tail}`).length;
    const descBudget = budget - reserved;
    if (descBudget > 0) {
      const fittedDesc = fitEncoded(cleanDesc, descBudget);
      body = fittedDesc ? `${descHeader}${fittedDesc}\n\n${tail}` : tail;
    } else {
      body = fitEncoded(tail, budget);
    }
  } else {
    body = fitEncoded(tail, budget);
  }

  if (encodeURIComponent(body).length > budget) body = fitEncoded(body, budget);
  return `${prefix}${encodeURIComponent(body)}`;
}

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

/** Builds Play Store market:// and https:// fallback URLs for an Android package ID. */
export function buildPlayStoreUrls(appId) {
  const id = String(appId || '').trim();
  if (!id) return null;
  const encoded = encodeURIComponent(id);
  return {
    market: `market://details?id=${encoded}`,
    https: `https://play.google.com/store/apps/details?id=${encoded}`
  };
}

const MARKET_FALLBACK_MS = 500;

function tryLocation(url) {
  const loc = globalThis.window?.location || globalThis.location;
  if (!loc) return false;
  try {
    loc.href = url;
    return true;
  } catch {
    return false;
  }
}

function openHttpsUrl(url) {
  try {
    const opened = globalThis.window?.open?.(url, '_blank', 'noopener');
    if (opened) return true;
  } catch { /* fall back to location.href */ }
  return tryLocation(url);
}

function tryMarketWithFallback(marketUrl, httpsUrl, delayMs = MARKET_FALLBACK_MS) {
  if (!tryLocation(marketUrl)) return openHttpsUrl(httpsUrl);
  const doc = globalThis.document;
  const win = globalThis.window;
  if (doc?.hidden === true || doc?.visibilityState === 'hidden') return true;
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      win?.removeEventListener?.('pagehide', onLeave);
      win?.removeEventListener?.('blur', onLeave);
    };
    const onLeave = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(true);
    };
    const onVisibility = () => {
      if (doc?.hidden === true || doc?.visibilityState === 'hidden') onLeave();
    };
    doc?.addEventListener?.('visibilitychange', onVisibility);
    win?.addEventListener?.('pagehide', onLeave);
    win?.addEventListener?.('blur', onLeave);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(openHttpsUrl(httpsUrl));
    }, delayMs);
  });
}

export function createUI({
  save,
  i18n,
  ads,
  store,
  sound,
  themes = [],
  renderThemePreview,
  freeCoinsReward = 50,
  supportEmail = DEFAULT_SUPPORT_EMAIL,
  game = {},
  bugReport = true,
  rate = true,
  autoCheck = true,
  updater = null,
  openUrl
}) {
  const { t } = i18n;
  const fmt = (n) => i18n.fmt(n);
  const d = () => save.data;
  const buildVersion = typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__ || '').trim() : '';
  let resolvedGameVersion = String(game?.version || buildVersion).trim();
  const initCap = globalThis.Capacitor;
  if (
    initCap?.getPlatform?.() === 'android'
    && (!initCap.isNativePlatform || initCap.isNativePlatform())
    && typeof initCap?.Plugins?.App?.getInfo === 'function'
  ) {
    Promise.resolve(initCap.Plugins.App.getInfo())
      .then((info) => {
        const nativeVersion = String(info?.version || '').trim();
        if (nativeVersion) resolvedGameVersion = nativeVersion;
      })
      .catch(() => {});
  }
  let layer;
  let autoChecked = false;
  let boundUpdater = updater;
  let openOverlays = 0;
  let homeOpen = 0;

  function scheduleAutoCheck() {
    if (!autoCheck || autoChecked) return;
    autoChecked = true;
    const schedule = globalThis.queueMicrotask || ((fn) => Promise.resolve().then(fn));
    schedule(() => {
      const active = boundUpdater || createUpdater({ ui: api, i18n, save, autoCheck });
      if (active.autoCheck !== false && !active._hasChecked?.()) active.check();
    });
  }

  function overlay(content, { cls = '', dismiss = null } = {}) {
    let closed = false;
    openOverlays++;
    const card = h('div', { class: `card ${cls}` }, content);
    const el = h('div', { class: 'overlay' }, card);
    if (dismiss) el.addEventListener('pointerdown', (e) => { if (e.target === el) { close(); dismiss(); } });
    layer.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    function close() {
      if (closed) return;
      closed = true;
      openOverlays = Math.max(0, openOverlays - 1);
      el.classList.remove('in');
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }
    return close;
  }

  function toast(msg) {
    document.querySelectorAll('.toast').forEach((old) => old.remove());   // one at a time
    const el = h('div', { class: 'toast' }, msg);
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, 2200);
  }

  /** Block-letter logo; colors from the current theme. */
  function logo(word, colors) {
    return h('div', { class: 'logo' },
      ...word.toUpperCase().split('').map((ch, i) => h('span', { style: `--c:${colors[i % colors.length]};--d:${i * 70}ms` }, ch)));
  }

  function createHud(root, { onPause, onCoins, bestKey = 'best' }) {
    const scoreEl = h('div', { class: 'hud-score' }, '0');
    const bestEl = h('div', { class: 'hud-best' }, '');
    const coinsEl = h('button', { class: 'pill coins', onclick: onCoins }, '');
    const el = h('div', { class: 'hud' },
      h('button', { class: 'icon-btn', 'aria-label': 'pause', onclick: onPause }, h('span', { class: 'i-pause' })),
      h('div', { class: 'hud-center' }, bestEl, scoreEl),
      coinsEl);
    root.append(el);
    let shown = 0;
    let target = 0;
    let raf = null;
    const hud = {
      refresh() {
        bestEl.innerHTML = `<span class="crown">♛</span> ${fmt(d()[bestKey] || 0)}`;
        coinsEl.innerHTML = `<span class="coin"></span>${fmt(d().coins)}`;
      },
      setScore(score, instant = false) {
        target = score;
        if (instant) { shown = score; scoreEl.textContent = fmt(score); return; }
        if (raf) return;
        const step = () => {
          shown += Math.max(1, Math.ceil((target - shown) * 0.18));
          if (shown >= target) shown = target;
          scoreEl.textContent = fmt(shown);
          scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump');
          raf = shown < target ? requestAnimationFrame(step) : null;
        };
        raf = requestAnimationFrame(step);
      },
      show(v) { el.classList.toggle('hidden', !v); }
    };
    hud.refresh();
    return hud;
  }

  function showHome({ title, colors, best, hasSaved, onPlay, onContinue, onShop, onSettings }) {
    homeOpen++;
    let homeClosed = false;
    let close = () => {};
    const closeHome = () => {
      if (homeClosed) return;
      homeClosed = true;
      homeOpen = Math.max(0, homeOpen - 1);
      close();
    };
    close = overlay([
      logo(title, colors),
      h('p', { class: 'tagline' }, t('app.tagline')),
      best != null ? h('div', { class: 'home-best' }, h('span', { class: 'crown' }, '♛'), ` ${t('home.best')}: ${fmt(best)}`) : null,
      hasSaved
        ? h('button', { class: 'btn primary big', onclick: () => { closeHome(); onContinue(); } }, `▶ ${t('home.continue')}`)
        : h('button', { class: 'btn primary big', onclick: () => { closeHome(); onPlay(); } }, `▶ ${t('home.play')}`),
      hasSaved ? h('button', { class: 'btn ghost', onclick: () => { closeHome(); onPlay(); } }, t('home.newGame')) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn soft', onclick: () => { closeHome(); onShop(); } }, `🛍 ${t('shop.title')}`),
        h('button', { class: 'btn soft', onclick: () => { closeHome(); onSettings(); } }, `⚙ ${t('settings.title')}`))
    ], { cls: 'home' });
    scheduleAutoCheck();
    boundUpdater?._onShowHome?.();
    return closeHome;
  }

  function showPause({ onResume, onRestart, onHome }) {
    const close = overlay([
      h('h2', {}, t('pause.title')),
      h('button', { class: 'btn primary', onclick: () => { close(); onResume(); } }, t('pause.resume')),
      h('button', { class: 'btn soft', onclick: () => { close(); onRestart(); } }, t('pause.restart')),
      h('button', { class: 'btn ghost', onclick: () => { close(); onHome(); } }, t('pause.home'))
    ], { dismiss: onResume });
    return close;
  }

  /** End-of-run screen with optional rewarded continue and coin doubling. */
  function showGameOver({ score, best, newBest, coins, canContinue, onContinue, onDouble, onAgain, onHome, title }) {
    let earned = coins;
    const coinsEl = h('div', { class: 'earned' }, h('span', { class: 'coin' }), t('over.coins', { n: earned }));
    const doubleBtn = h('button', {
      class: 'btn soft', onclick: async () => {
        doubleBtn.disabled = true;
        if (await onDouble(earned)) {
          earned *= 2;
          coinsEl.lastChild.textContent = t('over.coins', { n: earned });
          coinsEl.classList.add('bump');
          doubleBtn.remove();
        } else doubleBtn.disabled = false;
      }
    }, `🎬 ${t('over.double')}`);

    const close = overlay([
      h('h2', { class: newBest ? 'gold' : '' }, newBest ? t('over.newBest') : (title || t('over.title'))),
      h('div', { class: 'final-label' }, t('over.score')),
      h('div', { class: 'final-score' }, fmt(score)),
      h('div', { class: 'final-best' }, h('span', { class: 'crown' }, '♛'), ` ${fmt(best)}`),
      coins > 0 ? coinsEl : null,
      canContinue
        ? h('button', {
            class: 'btn primary big pulse', onclick: async (e) => {
              const b = e.currentTarget; b.disabled = true;
              if (await onContinue()) close(); else b.disabled = false;
            }
          }, h('div', {}, `🎬 ${t('over.continue')}`), h('small', {}, t('over.continueSub')))
        : null,
      coins > 0 && onDouble ? doubleBtn : null,
      h('div', { class: 'row' },
        h('button', { class: canContinue ? 'btn soft' : 'btn primary', onclick: () => { close(); onAgain(); } }, `↻ ${t('over.again')}`),
        h('button', { class: 'btn ghost', onclick: () => { close(); onHome(); } }, t('over.home')))
    ], { cls: 'gameover' });
    return close;
  }

  function showShop({ onClose, onTheme, refresh = () => {} }) {
    let tab = themes.length ? 'themes' : 'store';
    const body = h('div', { class: 'shop-body' });
    const tabs = h('div', { class: 'tabs' });
    const coinsEl = h('div', { class: 'pill coins static' });

    const render = () => {
      coinsEl.innerHTML = `<span class="coin"></span>${fmt(d().coins)}`;
      tabs.replaceChildren(
        themes.length ? h('button', { class: `tab ${tab === 'themes' ? 'on' : ''}`, onclick: () => { tab = 'themes'; render(); } }, t('shop.themes')) : null,
        h('button', { class: `tab ${tab === 'store' ? 'on' : ''}`, onclick: () => { tab = 'store'; render(); } }, t('shop.store')));
      body.replaceChildren(tab === 'themes' ? themesGrid() : storeList());
      refresh();
    };

    const themesGrid = () => h('div', { class: 'theme-grid' }, themes.map((th) => {
      const owned = th.price === 0 || d().themes.includes(th.id);
      const using = d().theme === th.id;
      const action = using
        ? h('div', { class: 'tag' }, t('shop.equipped'))
        : owned
          ? h('button', { class: 'btn mini', onclick: () => { d().theme = th.id; save.persist(); onTheme?.(th); render(); } }, t('shop.equip'))
          : h('button', {
              class: 'btn mini gold', onclick: () => {
                if (!save.spendCoins(th.price)) { toast(t('shop.notEnough')); return; }
                d().themes.push(th.id); d().theme = th.id; save.persist(); onTheme?.(th); toast(t('shop.unlocked')); render();
              }
            }, h('span', { class: 'coin' }), fmt(th.price));
      return h('div', { class: `theme-card ${using ? 'using' : ''}` },
        renderThemePreview ? renderThemePreview(th) : h('div', { class: 'theme-prev' }),
        h('div', { class: 'theme-name' }, t(`theme.${th.id}`)), action);
    }));

    const storeList = () => {
      const list = h('div', { class: 'store-list' });
      list.append(h('div', { class: 'product' },
        h('div', { class: 'p-icon' }, '🎬'),
        h('div', { class: 'p-info' }, h('b', {}, t('shop.watchAd')), h('small', {}, t('shop.watchAdSub', { n: freeCoinsReward }))),
        h('button', { class: 'btn mini', onclick: async () => { if (await ads.rewarded()) { save.addCoins(freeCoinsReward); render(); } else toast(t('ads.unavailable')); } }, t('shop.free'))));
      for (const p of store.products) {
        if (p.kind === 'non-consumable' && store.owned(p.id)) continue;
        if (p.entitlement === 'no_ads' && !p.coins && d().noAds) continue;
        const btn = h('button', { class: 'btn mini gold' }, p.price);
        store.price(p.id).then((pr) => { btn.textContent = pr; });
        btn.onclick = async () => {
          btn.disabled = true;
          const res = await store.buy(p.id);
          if (res.ok) { toast(t('shop.bought')); if (p.theme) onTheme?.(themes.find((x) => x.id === d().theme)); }
          else if (!res.cancelled) toast(t('shop.failed'));
          render();
        };
        list.append(h('div', { class: `product ${p.badge ? 'featured' : ''}` },
          p.badge ? h('div', { class: 'badge' }, t(`badge.${p.badge}`)) : null,
          h('div', { class: 'p-icon' }, p.icon || '🪙'),
          h('div', { class: 'p-info' }, h('b', {}, t(`product.${p.id}`)), h('small', {}, t(`product.${p.id}.desc`))),
          btn));
      }
      list.append(h('button', { class: 'btn ghost', onclick: async () => { const r = await store.restore(); toast(r.ok ? t('shop.restored') : t('shop.failed')); render(); } }, t('shop.restore')));
      if (store.isMock) list.append(h('p', { class: 'note' }, t('shop.mock')));
      return list;
    };

    const close = overlay([
      h('div', { class: 'card-head' }, h('h2', {}, t('shop.title')), coinsEl),
      tabs, body,
      h('button', { class: 'btn primary', onclick: () => { close(); onClose(); } }, t('common.close'))
    ], { cls: 'shop', dismiss: onClose });
    render();
    return close;
  }

  async function openMailto(url) {
    if (openUrl) { openUrl(url); return; }
    const opener = globalThis.Capacitor?.Plugins?.AppLauncher?.openUrl
      || globalThis.Capacitor?.Plugins?.App?.openUrl;
    if (opener) {
      try {
        const res = await opener({ url });
        if (res?.completed !== false) return;
      } catch { /* fall back to window.location.href */ }
    }
    if (globalThis.window?.location) globalThis.window.location.href = url;
    else if (globalThis.location) globalThis.location.href = url;
  }

  /** Bug report dialog that opens a pre-filled mailto: draft in the user's email client. */
  function showBugReport({ gameName = game?.name, version, context = game?.context, onClose } = {}) {
    const deviceInput = h('input', { type: 'text', placeholder: t('bug.devicePlaceholder'), maxlength: 120, autocomplete: 'off' });
    const descInput = h('textarea', { rows: 3, placeholder: t('bug.descPlaceholder') });
    const close = overlay([
      h('h2', {}, t('bug.title')),
      h('div', { class: 'bug-body' },
        h('label', { class: 'bug-field' }, h('span', {}, t('bug.deviceLabel')), deviceInput),
        h('label', { class: 'bug-field' }, h('span', {}, t('bug.descLabel')), descInput),
        h('p', { class: 'bug-note' }, t('bug.info'))),
      h('div', { class: 'bug-actions' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          onclick: () => {
            const url = buildBugReportMailto({
              supportEmail,
              gameName: gameName || globalThis.document?.title || '',
              version: version ?? resolvedGameVersion,
              context,
              description: descInput.value,
              device: deviceInput.value,
              lang: i18n.lang,
              t
            });
            openMailto(url);
          }
        }, t('bug.submit')),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { close(); onClose?.(); } }, t('bug.back')))
    ], { cls: 'bug', dismiss: () => onClose?.() });
    return close;
  }

  async function openPlayStore(appId) {
    const urls = buildPlayStoreUrls(appId);
    if (!urls) return false;

    if (openUrl) {
      try {
        const res = await openUrl(urls.market);
        if (res !== false && res?.completed !== false) return true;
      } catch { /* fall back to https */ }
      try {
        const res = await openUrl(urls.https);
        return res !== false && res?.completed !== false;
      } catch {
        return false;
      }
    }

    const cap = globalThis.Capacitor;
    const platform = cap?.getPlatform?.();
    const appLauncher = cap?.Plugins?.AppLauncher;
    const appPlugin = cap?.Plugins?.App;
    const opener = appLauncher?.openUrl || appPlugin?.openUrl;

    if (platform === 'android' || (!platform && opener)) {
      if (opener) {
        let canOpenMarket = true;
        if (typeof appLauncher?.canOpenUrl === 'function') {
          try {
            const can = await appLauncher.canOpenUrl({ url: urls.market });
            if (can?.value === false) canOpenMarket = false;
          } catch { /* try market:// anyway */ }
        }
        if (canOpenMarket) {
          try {
            const res = await opener({ url: urls.market });
            if (res !== false && res?.completed !== false) return true;
          } catch { /* fall back to https */ }
        }
        try {
          const res = await opener({ url: urls.https });
          if (res !== false && res?.completed !== false) return true;
        } catch { /* fall back to browser location */ }
      } else {
        return tryMarketWithFallback(urls.market, urls.https);
      }
    }

    return openHttpsUrl(urls.https);
  }

  function showSettings({ onClose, extraRows = [], bugReport: showBug = bugReport, rate: showRateOpt = rate, appId = game?.appId } = {}) {
    const showRate = Boolean(showRateOpt && String(appId || '').trim());
    const row = (label, key) => {
      const btn = h('button', { class: `switch ${d().settings[key] ? 'on' : ''}`, 'aria-label': label }, h('i'));
      btn.onclick = () => {
        d().settings[key] = !d().settings[key];
        save.persist();
        btn.classList.toggle('on', d().settings[key]);
        if (key === 'sound' && sound) { sound.enabled = d().settings.sound; sound.click(); }
      };
      return h('div', { class: 'set-row' }, h('span', {}, label), btn);
    };
    const lang = h('select', {
      onchange: (e) => { d().settings.lang = e.target.value; save.persist(true); location.reload(); }
    }, i18n.langs.map((l) => h('option', { value: l.code, selected: i18n.lang === l.code }, l.label)));
    const close = overlay([
      h('h2', {}, t('settings.title')),
      row(t('settings.sound'), 'sound'),
      row(t('settings.haptics'), 'haptics'),
      h('div', { class: 'set-row' }, h('span', {}, t('settings.lang')), lang),
      ...extraRows,
      h('details', { class: 'howto' }, h('summary', {}, t('settings.howTo')), h('p', {}, t('howto.text'))),
      showRate ? h('button', { class: 'btn soft', onclick: async () => { if (!(await openPlayStore(appId))) toast(t('review.unavailable')); } }, t('settings.rate')) : null,
      showBug ? h('button', { class: 'btn soft', onclick: () => showBugReport() }, t('settings.bugReport')) : null,
      !ads.isMock ? h('button', { class: 'btn ghost', onclick: () => ads.privacy() }, t('settings.privacy')) : null,
      h('button', { class: 'btn primary', onclick: () => { close(); onClose?.(); } }, t('common.close'))
    ], { cls: 'settings', dismiss: () => onClose?.() });
    return close;
  }

  const api = {
    h, overlay, toast, logo, createHud, showHome, showPause, showGameOver, showShop, showSettings, showBugReport,
    hasOpenOverlay: () => openOverlays > 0,
    isHomeVisible: () => homeOpen > 0,
    initLayer(root) { layer = root; }
  };
  Object.defineProperty(api, Symbol.for('game-kit.updater'), {
    value: { bind(u) { boundUpdater = u; } }
  });
  return api;
}

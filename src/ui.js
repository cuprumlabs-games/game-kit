/**
 * DOM overlays shared by every game: HUD, home, pause, game over, shop, settings, bug report.
 *
 *   const ui = createUI({ save, i18n, ads, store, sound, themes, renderThemePreview, game: { name, version, context, appId } });
 *   ui.initLayer(document.getElementById('layer'));
 *   const hud = ui.createHud(document.getElementById('ui'), { onPause, onCoins });
 *
 * themes: [{ id, price, accent, ... }]  (any shape; renderThemePreview(theme) returns a DOM node)
 * Game-specific strings: 'app.tagline', 'home.*', 'howto.text', 'product.<id>', 'product.<id>.desc', 'theme.<id>'.
 */

import { createUpdater } from './update.js';
import { KIT_STRINGS } from './strings.js';
import { matchLang, KIT_LANGS } from './i18n.js';
import { createCrossPromo, openStoreUrl, buildStoreUrls } from './crosspromo.js';
import { createCoachMark, showTutorial } from './tutorial.js';

export { createCoachMark, showTutorial };

export const DEFAULT_SUPPORT_EMAIL = 'games@cuprumlabs.pl';
export const MAX_MAILTO_LENGTH = 1800;

const SENSITIVE_CONTEXT_KEY = /^(save|storage|localStorage|purchases|coins|lastDaily|lastInterstitial|noAds|themes|adId|advertisingId|gaid|idfa|token|email|phone|userId|customerInfo|password|secret)$/i;

/** Mail labels fall back to the kit dictionary of the report language (pl, en, de, es, pt). */
const MAIL_LABELS = KIT_STRINGS;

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

/** Version injected by tools/build.js (__APP_VERSION__); '' outside that build (tests, other bundlers). */
export function appVersion() {
  // eslint-disable-next-line no-undef
  return typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__) : '';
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
  adsStatus,
  t,
  maxUrlLength = MAX_MAILTO_LENGTH
} = {}) {
  const email = String(supportEmail || DEFAULT_SUPPORT_EMAIL).trim();
  const resolvedLang = String(lang || globalThis.document?.documentElement?.lang || globalThis.navigator?.language || 'en').trim();
  const fallbackDict = MAIL_LABELS[matchLang(resolvedLang, KIT_LANGS, 'en')];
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
    resolvedContext ? `${tr('bug.mailContext')}: ${resolvedContext}` : null,
    adsStatus ? `${tr('bug.mailAds')}: ${String(adsStatus).slice(0, 120)}` : null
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

export function createUI({
  save,
  i18n,
  ads = null,
  store = null,
  sound,
  achievements,
  fx,
  themes = [],
  renderThemePreview,
  freeCoinsReward = 50,
  supportEmail = DEFAULT_SUPPORT_EMAIL,
  game = {},
  bugReport = true,
  autoCheck = true,
  updater = null,
  rate = true,
  crossPromo = null,
  openUrl
}) {
  const { t } = i18n;
  const fmt = (n) => i18n.fmt(n);
  const d = () => save.data;
  let layer;
  let autoChecked = false;
  let boundUpdater = updater;
  const customTabs = [];
  let openOverlays = 0;
  const coachMarks = new Set();
  const tutorials = new Set();

  const shop = {
    addTab({ id, label, render }) {
      if (!id || typeof render !== 'function') throw new Error('shop.addTab: id and render are required');
      if (id === 'themes' || id === 'store') throw new Error(`shop.addTab: "${id}" is a reserved tab id`);
      const idx = customTabs.findIndex((x) => x.id === id);
      const entry = { id, label, render };
      if (idx >= 0) customTabs[idx] = entry;
      else customTabs.push(entry);
      return shop;
    }
  };

  function resolveCrossPromo(opt) {
    if (!opt) return null;
    if (typeof opt.pick === 'function' && typeof opt.list === 'function') return opt;
    const cfg = typeof opt === 'object' ? opt : {};
    // createUI's openUrl is fire-and-forget (mailto); cross-promo needs a confirming opener,
    // so it only takes one from its own config: crossPromo: { openUrl }.
    return createCrossPromo({
      save,
      i18n,
      ...cfg,
      currentAppId: cfg.currentAppId || game?.appId || ''
    });
  }
  const defaultCrossPromo = resolveCrossPromo(crossPromo);
  const pickedByPromo = new WeakMap();

  function getSessionPicked(promo) {
    if (!promo || promo.isDismissed?.()) return null;
    if (pickedByPromo.has(promo)) {
      const cached = pickedByPromo.get(promo);
      if (!cached) return null;
      const fresh = promo.list?.().find((g) => g.appId === cached.appId);
      return fresh || cached;
    }
    const picked = promo.pick?.() || null;
    pickedByPromo.set(promo, picked);
    return picked;
  }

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
    const card = h('div', { class: `card ${cls}` }, content);
    const el = h('div', { class: 'overlay' }, card);
    if (dismiss) el.addEventListener('pointerdown', (e) => { if (e.target === el) { close(); dismiss(); } });
    layer.append(el);
    openOverlays += 1;
    let closed = false;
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

  function toast(msg, opts) {
    const rawPos = typeof opts === 'string' ? opts : (opts?.position ?? opts?.pos);
    const pos = rawPos === 'top' ? 'top' : 'bottom';
    document.querySelectorAll('.toast').forEach((old) => old.remove());   // one at a time
    const el = h('div', { class: pos === 'top' ? 'toast top' : 'toast' }, msg);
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

  function buildCrossPromoTile(promo) {
    const picked = getSessionPicked(promo);
    if (!picked) return null;
    let tile;
    const openGame = () => promo.open?.(picked);
    const closeBtn = h('button', {
      type: 'button',
      class: 'cp-close',
      'aria-label': t('crosspromo.dismiss'),
      onclick: (e) => {
        e?.stopPropagation?.();
        promo.dismiss?.();
        pickedByPromo.delete(promo);
        tile.remove();
      }
    }, '×');
    const seeBtn = h('button', {
      type: 'button',
      class: 'btn mini cp-cta',
      'aria-label': `${t('crosspromo.see')}: ${picked.name}`,
      onclick: (e) => {
        e?.stopPropagation?.();
        openGame();
      }
    }, t('crosspromo.see'));
    tile = h('div', {
      class: 'cp-tile',
      style: `--cp:${picked.accent || '#ffd23f'}`,
      onclick: (e) => {
        if (e?.target === closeBtn || closeBtn.contains?.(e?.target)) return;
        openGame();
      }
    },
      h('div', { class: 'cp-icon', 'aria-hidden': 'true' }, picked.icon || '🎮'),
      h('div', { class: 'cp-info' },
        h('div', { class: 'cp-kicker' }, t('crosspromo.title')),
        h('div', { class: 'cp-name' }, picked.name),
        picked.desc ? h('div', { class: 'cp-desc' }, picked.desc) : null),
      seeBtn,
      closeBtn);
    return tile;
  }

  let achievementBadge;
  let refreshAchievements;
  const achievementTitle = item => [item.medal, t(item.title, { goal: item.goal })].filter(Boolean).join(' ');
  function refreshBadge() {
    if (achievementBadge) achievementBadge.textContent = achievements.pendingCount ? fmt(achievements.pendingCount) : '';
  }
  achievements?.subscribe(fresh => {
    refreshBadge();
    refreshAchievements?.();
    if (!fresh.length) return;
    toast(`🏆 ${achievementTitle(fresh[0])}${fresh.length > 1 ? ' +' + (fresh.length - 1) : ''}`, 'top');
    sound?.perfect?.();
    fx?.confetti(globalThis.innerWidth, globalThis.innerHeight, ['#ffd23f', '#ff4fa3', '#60eaff'], 36);
  });

  function showAchievements() {
    if (!achievements || refreshAchievements) return;
    const body = h('div', { class: 'shop-body store-list' });
    function row(item) {
      if (item.hidden && !item.unlocked) return h('div', { class: 'product' }, '🔒 ???');
      const { id, goal, icon = '🏆', value, reward, unlocked, pending } = item;
      const button = double => h('button', {
        class: 'btn mini' + (double ? '' : ' gold'),
        disabled: achievements.busy,
        onclick: () => achievements.claim(id, double)
      }, t(double ? 'ach.double' : 'ach.claim'));
      return h('div', { class: pending ? 'product featured' : 'product' },
        /[/.]/.test(icon) ? h('img', { class: 'p-icon', src: icon, alt: '' }) : h('span', { class: 'p-icon' }, icon),
        h('div', { class: 'p-info' },
          h('b', {}, unlocked ? '✓ ' : '', achievementTitle(item)),
          h('small', {}, t(item.description, { goal })),
          unlocked ? null : h('progress', { max: goal, value, 'aria-label': achievementTitle(item) }),
          h('small', {}, unlocked ? '' : `${fmt(value)} / ${fmt(goal)}  `,
            reward && (!unlocked || pending) ? `🪙 ${fmt(reward)}` : ''),
          pending ? h('div', { class: 'ach-actions' }, button(false), achievements.canDouble() && button(true)) : null));
    }
    refreshAchievements = () => body.replaceChildren(...achievements.list().map(row));
    refreshAchievements();
    const dismiss = () => { refreshAchievements = null; };
    const close = overlay([
      h('h2', {}, t('ach.title')), body,
      h('button', { class: 'btn primary', onclick: finish }, t('common.close'))
    ], { cls: 'shop achievements', dismiss });
    function finish() { dismiss(); close(); }
    return finish;
  }

  function showHome({ title, colors, best, hasSaved, onPlay, onContinue, onShop, onSettings, showShop: hasShop = true, playLabel, subline, crossPromo: homePromo } = {}) {
    if (achievements) {
      achievementBadge = h('span', { class: 'ach-count' });
      refreshBadge();
    }
    const primaryLabel = playLabel ?? `▶ ${hasSaved ? t('home.continue') : t('home.play')}`;
    const subEl = subline !== undefined
      ? (subline != null && subline !== false && subline !== '' ? h('div', { class: 'home-best' }, subline) : null)
      : (best != null ? h('div', { class: 'home-best' }, h('span', { class: 'crown' }, '♛'), ` ${t('home.best')}: ${fmt(best)}`) : null);
    const promo = homePromo === false ? null : (homePromo !== undefined ? resolveCrossPromo(homePromo) : defaultCrossPromo);
    const close = overlay([
      logo(title, colors),
      h('p', { class: 'tagline' }, t('app.tagline')),
      subEl,
      hasSaved
        ? h('button', { class: 'btn primary big', onclick: () => { close(); onContinue(); } }, primaryLabel)
        : h('button', { class: 'btn primary big', onclick: () => { close(); onPlay(); } }, primaryLabel),
      hasSaved ? h('button', { class: 'btn ghost', onclick: () => { close(); onPlay(); } }, t('home.newGame')) : null,
      h('div', { class: 'row' },
        hasShop ? h('button', { class: 'btn soft', onclick: () => { close(); onShop(); } }, `🛍 ${t('shop.title')}`) : null,
        h('button', { class: 'btn soft', onclick: () => { close(); onSettings(); } }, `⚙ ${t('settings.title')}`)),
      achievements ? h('button', { class: 'btn soft ach-menu', onclick: showAchievements },
        '🏆 ', t('ach.title'), achievementBadge) : null,
      buildCrossPromoTile(promo)
    ], { cls: 'home' });
    scheduleAutoCheck();
    return close;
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

  function showShop({ onClose, onTheme, refresh = () => {}, tab: initialTab } = {}) {
    const body = h('div', { class: 'shop-body' });
    const tabs = h('div', { class: 'tabs' });
    const coinsEl = h('div', { class: 'pill coins static' });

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
      if (ads) {
        list.append(h('div', { class: 'product' },
          h('div', { class: 'p-icon' }, '🎬'),
          h('div', { class: 'p-info' }, h('b', {}, t('shop.watchAd')), h('small', {}, t('shop.watchAdSub', { n: freeCoinsReward }))),
          h('button', { class: 'btn mini', onclick: async () => { if (await ads.rewarded()) { save.addCoins(freeCoinsReward); render(); } else toast(t('ads.unavailable')); } }, t('shop.free'))));
      }
      if (store) {
        // Play Age Signals: under 18 / supervised → real-money products shown as "Unavailable".
        const blocked = !!store.purchasesBlocked;
        for (const p of store.products || []) {
          if (p.kind === 'non-consumable' && store.owned(p.id)) continue;
          if (p.entitlement === 'no_ads' && !p.coins && d().noAds) continue;
          const btn = blocked
            ? h('button', { class: 'btn mini', disabled: true }, t('shop.unavailable'))
            : h('button', { class: 'btn mini gold' }, p.price);
          if (!blocked) {
            store.price(p.id).then((pr) => { btn.textContent = pr; });
            btn.onclick = async () => {
              btn.disabled = true;
              const res = await store.buy(p.id);
              if (res.ok) { toast(t('shop.bought')); if (p.theme) onTheme?.(themes.find((x) => x.id === d().theme)); }
              else if (res.blocked) toast(t('shop.purchasesUnavailable'));
              else if (!res.cancelled) toast(t('shop.failed'));
              render();
            };
          }
          list.append(h('div', { class: `product ${p.badge ? 'featured' : ''}` },
            p.badge ? h('div', { class: 'badge' }, t(`badge.${p.badge}`)) : null,
            h('div', { class: 'p-icon' }, p.icon || '🪙'),
            h('div', { class: 'p-info' }, h('b', {}, t(`product.${p.id}`)), h('small', {}, t(`product.${p.id}.desc`))),
            btn));
        }
        list.append(h('button', { class: 'btn ghost', onclick: async () => { const r = await store.restore(); toast(r.ok ? t('shop.restored') : t('shop.failed')); render(); } }, t('shop.restore')));
        if (blocked) list.append(h('p', { class: 'note' }, t('shop.purchasesUnavailable')));
        if (store.isMock) list.append(h('p', { class: 'note' }, t('shop.mock')));
      }
      return list;
    };

    const getTabs = () => {
      const list = [];
      if (themes.length) list.push({ id: 'themes', label: t('shop.themes'), render: themesGrid });
      if (store || ads) list.push({ id: 'store', label: t('shop.store'), render: storeList });
      for (const ct of customTabs) list.push(ct);
      return list;
    };

    const initialList = getTabs();
    let tab = initialList.some((tb) => tb.id === initialTab) ? initialTab : initialList[0]?.id;

    let close = () => {};
    const closeShop = () => { close(); onClose?.(); };
    const render = () => {
      coinsEl.innerHTML = `<span class="coin"></span>${fmt(d().coins)}`;
      const list = getTabs();
      if (!list.some((tb) => tb.id === tab)) tab = list[0]?.id;
      tabs.replaceChildren(...list.map((tb) => {
        const label = typeof tb.label === 'function' ? tb.label() : tb.label;
        return h('button', {
          class: `tab ${tab === tb.id ? 'on' : ''}`,
          onclick: () => { tab = tb.id; render(); }
        }, label);
      }));
      const active = list.find((tb) => tb.id === tab);
      const out = active ? active.render({ render, close: closeShop, refresh, toast, h, save, i18n }) : null;
      if (Array.isArray(out)) body.replaceChildren(...out.filter((x) => x != null && x !== false));
      else if (out != null && out !== false) body.replaceChildren(out);
      else body.replaceChildren(...(active ? [] : [h('p', { class: 'note' }, t('shop.empty'))]));
      refresh();
    };

    close = overlay([
      h('div', { class: 'card-head' }, h('h2', {}, t('shop.title')), coinsEl),
      tabs, body,
      h('button', { class: 'btn primary', onclick: closeShop }, t('common.close'))
    ], { cls: 'shop', dismiss: () => onClose?.() });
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

  /**
   * Opens the game's Play Store page via crosspromo's openStoreUrl (Android: market:// first,
   * https://play.google.com fallback). createUI's openUrl is fire-and-forget, so here only an
   * explicit false / { completed: false } counts as failure.
   */
  function openStorePage(appId = game?.appId) {
    if (!buildStoreUrls(appId)) return Promise.resolve(false);
    const opener = openUrl
      ? (url) => {
          const res = openUrl(url);
          return res === undefined ? true : res;
        }
      : undefined;
    return openStoreUrl(appId, { openUrl: opener });
  }

  /** Bug report dialog that opens a pre-filled mailto: draft in the user's email client. */
  function showBugReport({ gameName = game?.name, version = game?.version || appVersion(), context = game?.context, onClose } = {}) {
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
              version,
              context,
              description: descInput.value,
              device: deviceInput.value,
              lang: i18n.lang,
              adsStatus: ads?.status ?? globalThis.__clAds?.status,
              t
            });
            openMailto(url);
          }
        }, t('bug.submit')),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { close(); onClose?.(); } }, t('bug.back')))
    ], { cls: 'bug', dismiss: () => onClose?.() });
    return close;
  }

  function showGames({ crossPromo: gamesPromo, onClose } = {}) {
    const promo = gamesPromo !== undefined ? resolveCrossPromo(gamesPromo) : defaultCrossPromo;
    const items = promo ? promo.list() : [];
    const list = items.length
      ? h('div', { class: 'games-list' }, items.map((g) => {
          const openGame = () => promo.open?.(g);
          const seeBtn = h('button', {
            type: 'button',
            class: 'btn mini cp-cta',
            'aria-label': `${t('crosspromo.see')}: ${g.name}`,
            onclick: (e) => {
              e?.stopPropagation?.();
              openGame();
            }
          }, t('crosspromo.see'));
          return h('div', {
            class: 'game-row',
            style: `--cp:${g.accent || '#ffd23f'}`,
            onclick: openGame
          },
            h('div', { class: 'cp-icon', 'aria-hidden': 'true' }, g.icon || '🎮'),
            h('div', { class: 'cp-info' },
              h('div', { class: 'cp-name' }, g.name),
              g.desc ? h('div', { class: 'cp-desc' }, g.desc) : null),
            seeBtn);
        }))
      : h('p', { class: 'note' }, t('crosspromo.empty'));
    const close = overlay([
      h('h2', {}, t('crosspromo.listTitle')),
      list,
      h('button', { type: 'button', class: 'btn primary', onclick: () => { close(); onClose?.(); } }, t('common.close'))
    ], { cls: 'games', dismiss: () => onClose?.() });
    return close;
  }

  function showSettings({ onClose, extraRows = [], bugReport: showBug = bugReport, ourGames, rate: showRate = rate } = {}) {
    const promo = ourGames === false ? null : (ourGames ? resolveCrossPromo(ourGames) : defaultCrossPromo);
    const gamesList = promo ? promo.list() : [];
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
      promo && gamesList.length
        ? h('button', {
            type: 'button',
            class: 'set-row set-link',
            onclick: () => showGames({ crossPromo: promo })
          }, h('span', {}, t('settings.ourGames')), h('span', { class: 'set-arrow', 'aria-hidden': 'true' }, '›'))
        : null,
      h('details', { class: 'howto' }, h('summary', {}, t('settings.howTo')), h('p', {}, t('howto.text'))),
      showBug ? h('button', { class: 'btn soft', onclick: () => showBugReport() }, t('settings.bugReport')) : null,
      showRate && buildStoreUrls(game?.appId) ? h('button', { class: 'btn soft', 'aria-label': t('review.rate'), onclick: () => openStorePage() }, t('settings.rate')) : null,
      ads && !ads.isMock ? h('button', { class: 'btn ghost', onclick: () => ads.privacy() }, t('settings.privacy')) : null,
      h('button', { class: 'btn primary', onclick: () => { close(); onClose?.(); } }, t('common.close'))
    ], { cls: 'settings', dismiss: () => onClose?.() });
    return close;
  }

  const api = {
    h, overlay, toast, logo, createHud, showHome, showAchievements, showPause, showGameOver, showShop, showSettings, showBugReport, showGames, shop,
    openStorePage,
    createCoachMark(opts = {}) {
      const normalized = opts?.nodeType ? { root: opts } : (opts || {});
      const coach = createCoachMark({ root: layer || globalThis.document?.body, i18n, t, ...normalized });
      coachMarks.add(coach);
      const destroy = coach.destroy;
      if (typeof destroy === 'function') coach.destroy = (...args) => { coachMarks.delete(coach); return destroy(...args); };
      return coach;
    },
    showTutorial(steps, opts = {}) {
      const tour = showTutorial(steps, { root: layer || globalThis.document?.body, save, i18n, t, ...opts });
      if (tour) tutorials.add(tour);
      return tour;
    },
    /** True while any game-kit overlay, coach mark or tutorial is on screen. */
    isBusy() {
      if (openOverlays > 0) return true;
      for (const c of coachMarks) if (c?.el) return true;
      for (const tour of tutorials) {
        if (tour?.active) return true;
        tutorials.delete(tour);
      }
      return false;
    },
    initLayer(root) { layer = root; }
  };
  Object.defineProperty(api, Symbol.for('game-kit.updater'), {
    value: { bind(u) { boundUpdater = u; } }
  });
  return api;
}

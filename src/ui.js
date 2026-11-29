/**
 * DOM overlays shared by every game: HUD, home, pause, game over, shop, settings.
 *
 *   const ui = createUI({ save, i18n, ads, store, sound, themes, renderThemePreview });
 *   ui.initLayer(document.getElementById('layer'));
 *   const hud = ui.createHud(document.getElementById('ui'), { onPause, onCoins });
 *
 * themes: [{ id, price, accent, ... }]  (any shape; renderThemePreview(theme) returns a DOM node)
 * Game-specific strings: 'app.tagline', 'home.*', 'howto.text', 'product.<id>', 'product.<id>.desc', 'theme.<id>'.
 */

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

export function createUI({ save, i18n, ads, store, sound, themes = [], renderThemePreview, freeCoinsReward = 50 }) {
  const { t } = i18n;
  const fmt = (n) => i18n.fmt(n);
  const d = () => save.data;
  let layer;

  function overlay(content, { cls = '', dismiss = null } = {}) {
    const card = h('div', { class: `card ${cls}` }, content);
    const el = h('div', { class: 'overlay' }, card);
    if (dismiss) el.addEventListener('pointerdown', (e) => { if (e.target === el) { close(); dismiss(); } });
    layer.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    function close() {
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
    const close = overlay([
      logo(title, colors),
      h('p', { class: 'tagline' }, t('app.tagline')),
      best != null ? h('div', { class: 'home-best' }, h('span', { class: 'crown' }, '♛'), ` ${t('home.best')}: ${fmt(best)}`) : null,
      hasSaved
        ? h('button', { class: 'btn primary big', onclick: () => { close(); onContinue(); } }, `▶ ${t('home.continue')}`)
        : h('button', { class: 'btn primary big', onclick: () => { close(); onPlay(); } }, `▶ ${t('home.play')}`),
      hasSaved ? h('button', { class: 'btn ghost', onclick: () => { close(); onPlay(); } }, t('home.newGame')) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn soft', onclick: () => { close(); onShop(); } }, `🛍 ${t('shop.title')}`),
        h('button', { class: 'btn soft', onclick: () => { close(); onSettings(); } }, `⚙ ${t('settings.title')}`))
    ], { cls: 'home' });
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

  function showSettings({ onClose, extraRows = [] }) {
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
      !ads.isMock ? h('button', { class: 'btn ghost', onclick: () => ads.privacy() }, t('settings.privacy')) : null,
      h('button', { class: 'btn primary', onclick: () => { close(); onClose(); } }, t('common.close'))
    ], { cls: 'settings', dismiss: onClose });
    return close;
  }

  return {
    h, overlay, toast, logo, createHud, showHome, showPause, showGameOver, showShop, showSettings,
    initLayer(root) { layer = root; }
  };
}

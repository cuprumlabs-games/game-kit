/**
 * Persistent profile in localStorage (works inside Capacitor too).
 *
 *   const save = createSave({ key: 'mygame.v1', defaults: { best: 0, theme: 'neon' } });
 *   save.data.best = 10; save.persist();
 *
 * Kit-level fields (coins, games, purchases, noAds, themes, settings…) are
 * always present; game defaults are merged on top.
 */

const KIT_DEFAULTS = () => ({
  coins: 0,
  games: 0,
  noAds: false,
  purchases: [],
  themes: [],
  theme: null,
  lastDaily: '',
  lastInterstitial: 0,
  updateDismissed: null,
  review: { days: [], moments: 0, asks: 0, lastAsk: 0 },
  settings: { sound: true, haptics: true, lang: null }
});

export function createSave({ key, defaults = {}, storage = globalThis.localStorage } = {}) {
  if (!key) throw new Error('createSave: key is required');
  const base = () => ({ ...KIT_DEFAULTS(), ...structuredClone(defaults) });

  function load() {
    try {
      const raw = JSON.parse(storage?.getItem(key));
      if (!raw) return base();
      const d = base();
      const rawReview = raw.review && typeof raw.review === 'object' ? raw.review : {};
      return {
        ...d,
        ...raw,
        review: { ...d.review, ...rawReview, days: Array.isArray(rawReview.days) ? rawReview.days : d.review.days },
        settings: { ...d.settings, ...raw.settings }
      };
    } catch { return base(); }
  }

  const data = load();
  let timer = null;

  function persist(now = false) {
    clearTimeout(timer);
    const write = () => { try { storage?.setItem(key, JSON.stringify(data)); } catch { /* quota / private mode */ } };
    if (now) write(); else timer = setTimeout(write, 200);
  }

  return {
    data,
    persist,
    addCoins(n) { data.coins += n; persist(); },
    spendCoins(n) {
      if (data.coins < n) return false;
      data.coins -= n;
      persist();
      return true;
    },
    /** Daily gift: returns coins granted today or 0. */
    claimDaily(amount, today = new Date().toISOString().slice(0, 10)) {
      if (data.lastDaily === today) return 0;
      data.lastDaily = today;
      data.coins += amount;
      persist();
      return amount;
    },
    reset() { Object.assign(data, base()); persist(true); }
  };
}

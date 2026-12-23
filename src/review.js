/**
 * Google Play In-App Review via @capacitor-community/in-app-review.
 *
 *   const review = createReview({ save, ui, isPlaying: () => game.running });
 *   // after a positive moment (level won, new record), once the result screen is settled:
 *   review.maybeAsk({ reason: 'level_won' });
 *
 * Only the system dialog is used (no "Do you like the game?" pre-prompt: Google forbids
 * filtering reviews). There is no feedback whether the player rated; that is expected.
 * Web, missing plugin, offline or API error: silent no-op.
 */

export const REVIEW_DEFAULTS = Object.freeze({
  minDays: 3,
  minMoments: 5,
  intervalDays: 30,
  maxAsks: 3
});

export const DAY_MS = 24 * 60 * 60 * 1000;

function resolvePlugin(explicitPlugin) {
  if (explicitPlugin !== undefined) return explicitPlugin || null;
  const cap = globalThis.Capacitor;
  const platform = cap?.getPlatform?.();
  if (!cap || (platform && platform !== 'android')) return null;
  if (cap.isNativePlatform && !cap.isNativePlatform()) return null;
  return cap.Plugins?.InAppReview || null;
}

/** Local calendar day as 'YYYY-MM-DD'. */
export function localDay(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function emptyState() {
  return { days: 0, lastDay: '', moments: 0, asks: 0, lastAsk: 0 };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function createReview({
  save,
  plugin,
  ui = null,
  now = Date.now,
  isPlaying = null,
  isBusy = null,
  minDays = REVIEW_DEFAULTS.minDays,
  minMoments = REVIEW_DEFAULTS.minMoments,
  intervalDays = REVIEW_DEFAULTS.intervalDays,
  maxAsks = REVIEW_DEFAULTS.maxAsks
} = {}) {
  let asking = false;

  function state() {
    const data = save?.data;
    if (!data) return null;
    if (!data.review || typeof data.review !== 'object') data.review = emptyState();
    const st = data.review;
    st.days = num(st.days);
    st.moments = num(st.moments);
    st.asks = num(st.asks);
    st.lastAsk = num(st.lastAsk);
    if (typeof st.lastDay !== 'string') st.lastDay = '';
    return st;
  }

  function persist(immediate = false) {
    try { save?.persist?.(immediate); } catch { /* storage errors are not fatal */ }
  }

  /** Counts today as a play day (once per calendar day). Called on create and before each check. */
  function markDay() {
    const st = state();
    if (!st) return false;
    const today = localDay(now());
    if (st.lastDay === today) return false;
    st.lastDay = today;
    st.days += 1;
    persist();
    return true;
  }

  function safeCall(fn) {
    if (typeof fn !== 'function') return false;
    try { return !!fn(); } catch { return false; }
  }

  /** Why the dialog would not be shown now ('' = eligible). Does not change any counter. */
  function blocker({ playing } = {}) {
    const st = state();
    if (!st) return 'no-save';
    if (st.days < minDays) return 'days';
    if (st.moments < minMoments) return 'moments';
    if (st.asks >= maxAsks) return 'limit';
    if (st.asks > 0 && now() - st.lastAsk < intervalDays * DAY_MS) return 'interval';
    if (playing === true || safeCall(isPlaying)) return 'playing';
    if (asking || safeCall(isBusy) || safeCall(ui?.isBusy)) return 'busy';
    return '';
  }

  /**
   * Records a positive moment and, when every condition holds, requests the system review flow.
   * Resolves true when the request was handed to Google Play (it may still decide not to show it).
   */
  async function maybeAsk({ reason, playing } = {}) {
    try {
      const st = state();
      if (!st) return false;
      markDay();
      st.moments += 1;
      persist();

      if (blocker({ playing })) return false;

      const active = resolvePlugin(plugin);
      if (!active || typeof active.requestReview !== 'function') return false;

      asking = true;
      try {
        await active.requestReview();
      } catch {
        return false;
      } finally {
        asking = false;
      }
      st.asks += 1;
      st.lastAsk = now();
      if (reason != null) st.lastReason = String(reason).slice(0, 40);
      persist(true);
      return true;
    } catch {
      return false;
    }
  }

  markDay();

  return {
    maybeAsk,
    markDay,
    /** Debug / tests: reason string why maybeAsk would skip now ('' = would ask). */
    blocker,
    get state() { return state(); },
    options: Object.freeze({ minDays, minMoments, intervalDays, maxAsks })
  };
}

/**
 * Google Play In-App Review via @capacitor-community/in-app-review.
 *
 *   import { InAppReview } from '@capacitor-community/in-app-review';
 *   const review = createReview({ save, plugin: InAppReview, ui, isPlaying: () => playing });
 *   review.maybeAsk({ reason: 'level_win' });
 *
 * Never displays a custom "Do you like the game?" pre-gate (forbidden by Google Play).
 * On web, without plugin, offline, or on API error, silently does nothing.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_REVIEW_OPTIONS = {
  minDays: 3,
  minMoments: 5,
  cooldownDays: 30,
  maxPrompts: 3
};

function resolvePlugin(explicitPlugin) {
  if (!explicitPlugin || typeof explicitPlugin.requestReview !== 'function') return null;
  const cap = globalThis.Capacitor;
  const platform = cap?.getPlatform?.();
  if (platform === 'web') return null;
  if (platform && platform !== 'android' && platform !== 'ios') return null;
  if (cap?.isNativePlatform && !cap.isNativePlatform()) return null;
  return explicitPlugin;
}

function dayKey(ts) {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

function ensureState(save) {
  if (!save?.data) return null;
  const r = save.data.review;
  if (!r || typeof r !== 'object') {
    save.data.review = { days: [], moments: 0, asks: 0, lastAsk: 0 };
    return save.data.review;
  }
  if (!Array.isArray(r.days)) r.days = [];
  if (!Number.isFinite(r.moments) || r.moments < 0) r.moments = 0;
  if (!Number.isFinite(r.asks) || r.asks < 0) r.asks = 0;
  if (!Number.isFinite(r.lastAsk) || r.lastAsk < 0) r.lastAsk = 0;
  return r;
}

function evalFlag(val) {
  try { return typeof val === 'function' ? Boolean(val()) : Boolean(val); }
  catch { return false; }
}

function isOverlayOpen(ui) {
  if (ui?.hasOpenOverlay?.()) return true;
  const doc = globalThis.document;
  if (typeof doc?.querySelector === 'function') {
    try { return Boolean(doc.querySelector('.overlay:not(.out), .ad-mock')); }
    catch { return false; }
  }
  return false;
}

/** Creates an In-App Review controller with day/moment thresholds, cooldown and prompt cap. */
export function createReview({
  save,
  plugin,
  now = Date.now,
  ui = null,
  isPlaying = false,
  minDays = DEFAULT_REVIEW_OPTIONS.minDays,
  minMoments = DEFAULT_REVIEW_OPTIONS.minMoments,
  cooldownDays = DEFAULT_REVIEW_OPTIONS.cooldownDays,
  maxPrompts = DEFAULT_REVIEW_OPTIONS.maxPrompts
} = {}) {
  let asking = false;

  /** Records a distinct launch/activity day in save state. */
  function recordDay(ts = now()) {
    const state = ensureState(save);
    if (!state) return false;
    const key = dayKey(ts);
    if (state.days.includes(key)) return false;
    state.days.push(key);
    if (state.days.length > 365) state.days.shift();
    save.persist?.();
    return true;
  }

  recordDay();

  /** Records a positive moment and requests the system review sheet when all conditions hold. */
  async function maybeAsk({ reason, isPlaying: localIsPlaying } = {}) {
    void reason;
    const currentTime = now();
    recordDay(currentTime);

    const state = ensureState(save);
    if (state) {
      state.moments += 1;
      save.persist?.();
    }

    if (asking) return false;
    if (!state) return false;
    if (state.days.length < minDays) return false;
    if (state.moments < minMoments) return false;
    if (state.asks >= maxPrompts) return false;
    if (state.lastAsk > 0 && currentTime - state.lastAsk < cooldownDays * DAY_MS) return false;
    if (evalFlag(isPlaying) || evalFlag(localIsPlaying)) return false;
    if (isOverlayOpen(ui)) return false;
    if (globalThis.navigator?.onLine === false) return false;

    const activePlugin = resolvePlugin(plugin);
    if (!activePlugin || typeof activePlugin.requestReview !== 'function') return false;

    asking = true;
    try {
      await activePlugin.requestReview();
      state.asks += 1;
      state.lastAsk = currentTime;
      save.persist?.(true);
      return true;
    } catch {
      return false;
    } finally {
      asking = false;
    }
  }

  return { maybeAsk, recordDay };
}

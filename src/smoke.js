/**
 * Release smoke report: the game prints game-kit's own ads state to logcat, so the emulator test
 * (tools/android-smoke.sh, CI job `release-smoke`) checks the real ads module, not a separate
 * AdMob call.
 *
 *   import { smokeReport } from 'game-kit/smoke';
 *   ads.init();
 *   smokeReport({ ads });   // → console: "CL_SMOKE ads=admob" (logcat tag Capacitor/Console)
 *
 * Active only in a smoke build: `CL_SMOKE=1 npm run build` (game-kit tools/build.js defines
 * __CL_SMOKE__). Every other build (debug APK, release AAB, web) gets __CL_SMOKE__ = false and
 * smokeReport() is a no-op that prints nothing. tools/build.js refuses CL_SMOKE=1 together with
 * ADS_TESTING=false, so a smoke build never shows live ads.
 *
 * Verdict (same rule as the shell script): "admob" or "admob, consent: …" pass,
 * "demo" (browser mock), "unavailable: …" and anything else fail.
 */

/* global __CL_SMOKE__ */
const BUILD_FLAG = typeof __CL_SMOKE__ !== 'undefined' && __CL_SMOKE__ === true;

export const SMOKE_TAG = 'CL_SMOKE';
const STARTING = 'unavailable: starting';

/** True only in a bundle built with CL_SMOKE=1. */
export function isSmokeBuild() { return BUILD_FLAG; }

/** Same rule as tools/android-smoke.sh: { ok, reason }. */
export function adsSmokeVerdict(status) {
  const s = String(status ?? '').trim();
  if (s === 'admob' || s.startsWith('admob, consent: ')) return { ok: true, reason: s };
  if (s === 'demo') return { ok: false, reason: 'demo ads (browser mock) instead of AdMob' };
  if (s.startsWith('unavailable')) return { ok: false, reason: `AdMob not working (${s})` };
  return { ok: false, reason: `unknown ads status "${s}"` };
}

const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/**
 * Prints `CL_SMOKE ads=<ads.status>` once, after ads.init() has finished (or after timeoutMs,
 * e.g. when a consent form waits for a tap). Resolves with the printed line, or null when the
 * build is not a smoke build. Never throws.
 */
export async function smokeReport({ ads, enabled = BUILD_FLAG, log = (line) => console.log(line), timeoutMs = 45000 } = {}) {
  if (!enabled) return null;
  let status;
  try {
    if (!ads) {
      status = 'missing: smokeReport({ ads }) got no ads object';
    } else {
      if (ads.status === STARTING && typeof ads.init === 'function') {
        let timer;
        const timeout = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); });
        // init() is shared while it runs, so this waits for the game's own call (consent included)
        await Promise.race([Promise.resolve().then(() => ads.init()).catch(() => {}), timeout]);
        clearTimeout(timer);
      }
      status = ads.status;
    }
  } catch (e) {
    status = `error: ${e?.message || e}`;
  }
  const line = `${SMOKE_TAG} ads=${oneLine(status) || 'empty'}`;
  try { log(line); } catch { /* logging must not break the game */ }
  return line;
}

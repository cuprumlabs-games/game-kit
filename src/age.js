/**
 * Play Age Signals (Google Play): age range of the user, e.g. required for
 * Brazil (ECA Digital, law 15.211/2025) from January 2027. Works in every
 * country where Play returns a signal.
 *
 *   const age = getAgeSignal();                          // Promise, call once at startup
 *   const ads = createAds({ config, save, t, age });     // non-personalized ads for minors
 *   const store = createStore({ products, keys, save, age }); // purchases blocked for minors
 *
 *   await age → { status, range: '0-12' | '13-15' | '16-17' | '18+' | null, supervised }
 *
 * Browser / iOS / no native plugin / errors → range null → nothing changes.
 * The signal never leaves the device: it is not saved, logged or sent anywhere.
 *
 * Native side: native/android/AgeSignalsPlugin.java (Capacitor plugin "AgeSignals"),
 * installed into a game with `node node_modules/game-kit/tools/install-age-signals.mjs`.
 * See docs/AGE-SIGNALS.md.
 */

export const AGE_RANGES = ['0-12', '13-15', '16-17', '18+'];

/** Values of `signal.status`. */
export const AGE_STATUS = {
  SHARED: 'shared',                         // Play returned an age range
  NO_SIGNAL: 'no_signal',                   // access granted, but no range (e.g. user not in a covered group)
  NOT_SHARED: 'not_shared',                 // user/parent did not share the age range
  VERIFICATION_REQUIRED: 'verification_required', // mandatory region, user not verified yet in Play
  UNAVAILABLE: 'unavailable',               // browser, iOS, plugin not installed
  ERROR: 'error'                            // API error or timeout
};

/** com.google.android.play.agesignals.model.AgeRangeSource */
export const AGE_RANGE_SOURCE = { UNSPECIFIED: 0, TIER_A: 1, TIER_B: 2, TIER_C: 3, TIER_D: 4 };

/** com.google.android.play.agesignals.model.AgeSignalsErrorCode (age-signals 0.0.6) */
export const AGE_ERROR_CODE = {
  API_NOT_AVAILABLE: -1,
  PLAY_STORE_NOT_FOUND: -2,
  NETWORK_ERROR: -3,
  PLAY_SERVICES_NOT_FOUND: -4,
  CANNOT_BIND_TO_SERVICE: -5,
  PLAY_STORE_VERSION_OUTDATED: -6,
  PLAY_SERVICES_VERSION_OUTDATED: -7,
  CLIENT_TRANSIENT_ERROR: -8,
  APP_NOT_OWNED: -9,
  SDK_VERSION_OUTDATED: -10,
  DEVICE_NOT_SUPPORTED: -11,
  INTERNAL_ERROR: -100
};

const NATIVE_STATUS = {
  SHARED: AGE_STATUS.SHARED,
  NOT_SHARED: AGE_STATUS.NOT_SHARED,
  VERIFICATION_REQUIRED: AGE_STATUS.VERIFICATION_REQUIRED,
  ERROR: AGE_STATUS.ERROR
};

const isAge = (n) => Number.isInteger(n) && n >= 0 && n <= 150;
// Only real numbers and numeric strings count; booleans, blanks and objects are "no value"
// (Number(false) and Number(' ') would otherwise become age 0 → '0-12').
const toInt = (v) => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return null;
};

/**
 * Maps Play's age bounds to one of AGE_RANGES. Bucketed by the lower bound, so a
 * custom Play Console range (e.g. "17+") is never labelled as adult: only a lower
 * bound of 18 or more gives '18+'.
 */
export function rangeFromBounds(lower, upper = null) {
  const lo = toInt(lower);
  const up = toInt(upper);
  if (!isAge(lo)) return null;
  if (up != null && (!isAge(up) || up < lo)) return null;
  if (lo >= 18) return '18+';
  if (lo >= 16) return '16-17';
  if (lo >= 13) return '13-15';
  return '0-12';
}

/** A neutral signal (nothing changes in the game). */
export function noAgeSignal(status = AGE_STATUS.UNAVAILABLE, extra = {}) {
  return { status, range: null, supervised: false, ...extra };
}

/**
 * Pure: turns the native plugin result into `{ status, range, supervised }`.
 * raw = { status: 'SHARED' | 'NOT_SHARED' | 'VERIFICATION_REQUIRED' | 'ERROR' | ...,
 *         ageLower?, ageUpper?, ageRangeSource?, significantChangeStatus?, errorCode? }
 */
export function normalizeAgeSignal(raw) {
  if (!raw || typeof raw !== 'object') return noAgeSignal(AGE_STATUS.ERROR);
  const status = NATIVE_STATUS[String(raw.status || '').toUpperCase()];
  if (status === AGE_STATUS.ERROR) {
    const code = toInt(raw.errorCode);
    return noAgeSignal(AGE_STATUS.ERROR, { errorCode: Number.isFinite(code) ? code : null });
  }
  if (status !== AGE_STATUS.SHARED) return noAgeSignal(status || AGE_STATUS.NO_SIGNAL);

  const range = rangeFromBounds(raw.ageLower, raw.ageUpper);
  const source = toInt(raw.ageRangeSource);
  const change = toInt(raw.significantChangeStatus);
  // TIER_B = "age managed by a parent or guardian"; significantChangeStatus is only set for supervised accounts.
  const supervised = source === AGE_RANGE_SOURCE.TIER_B || (Number.isFinite(change) && change > 0);
  if (!range && !supervised) return noAgeSignal(AGE_STATUS.NO_SIGNAL);
  return { status: AGE_STATUS.SHARED, range, supervised };
}

/**
 * Pure: what the game may do for this signal.
 *   restricted       – under 18 or supervised by a parent
 *   purchases        – real-money in-app purchases allowed
 *   personalizedAds  – personalized ads allowed (false → npa + AdMob age tags)
 *   rewardedAds      – always true (the player's choice)
 *   admob            – flags for @capacitor-community/admob initialize()
 */
export function agePolicy(signal) {
  const range = signal?.range ?? null;
  const supervised = !!signal?.supervised;
  const restricted = supervised || (range !== null && range !== '18+');
  const child = range === '0-12';
  return {
    restricted,
    purchases: !restricted,
    personalizedAds: !restricted,
    rewardedAds: true,
    admob: restricted
      ? {
          // AdMob: child-directed treatment for children (COPPA, under 13),
          // "under the age of consent" for teens; never both at once.
          tagForChildDirectedTreatment: child,
          tagForUnderAgeOfConsent: !child,
          maxAdContentRating: child ? 'General' : 'Teen',
          npa: true
        }
      : null
  };
}

/** Pure: accepts a signal, a policy or nothing and returns a policy. */
export function toAgePolicy(value) {
  if (value && typeof value === 'object' && 'restricted' in value && 'purchases' in value) return value;
  return agePolicy(value);
}

/**
 * Tracks the age policy for createAds / createStore, without waiting for init():
 *   - a signal or policy object → applied at once (synchronously),
 *   - a Promise → neutral policy until it settles, then updated right away;
 *     a rejected Promise counts as "no signal".
 * Returns { get current(), ready: Promise<policy> }.
 */
export function trackAgePolicy(age = null) {
  let policy = toAgePolicy(null);
  let signal = null;
  const take = (value) => {
    signal = value && typeof value === 'object' && 'status' in value ? value : signal;
    policy = toAgePolicy(value);
    return policy;
  };
  let ready;
  if (typeof age?.then === 'function') {
    ready = Promise.resolve(age).then(take, () => take(null));
  } else {
    take(age);
    ready = Promise.resolve(policy);
  }
  return {
    get current() { return policy; },
    /** The last raw signal (null when a policy or nothing was passed). */
    get signal() { return signal; },
    ready,
    /** Replaces the policy with a newer signal (e.g. after the Play prompt). */
    async update(next) {
      try { return take(await next); } catch { return policy; }
    }
  };
}

/**
 * Pure: should the store ask Play again, this time with its prompt, before a purchase?
 * True for a native Android signal that is not SHARED. A silent check cannot tell
 * "not asked yet" from "declined", so the store asks at most once per app session.
 * False for UNAVAILABLE (browser, iOS, no plugin) and when nothing was passed.
 */
export function ageNeedsPrompt(signal) {
  if (!signal || typeof signal !== 'object' || !('status' in signal)) return false;
  return signal.status !== AGE_STATUS.SHARED && signal.status !== AGE_STATUS.UNAVAILABLE;
}

/** Pure: should native code be asked at all? Android + native only. */
export function shouldQueryAgeSignals(cap) {
  if (!cap) return false;
  if (cap.getPlatform?.() !== 'android') return false;
  if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return false;
  return true;
}

/**
 * Reads the age signal from the native "AgeSignals" Capacitor plugin.
 * Never throws; on browser/iOS/missing plugin/error/timeout the range is null.
 * options: { plugin, capacitor, timeoutMs = 8000, prompt = false }
 *   prompt – pass the Activity so Play may show its own age-sharing prompt when required.
 *            Off by default: at startup the game reads the age silently, and the store asks
 *            with the prompt only right before a purchase (createStore does that by itself).
 *            A prompt at startup also recreated the Activity and broke the AdMob bridge (1.8.0).
 */
export async function getAgeSignal({ plugin, capacitor = globalThis.Capacitor, timeoutMs = 8000, prompt = false } = {}) {
  if (!plugin && !shouldQueryAgeSignals(capacitor)) return noAgeSignal(AGE_STATUS.UNAVAILABLE);
  const p = plugin || capacitor?.Plugins?.AgeSignals;
  if (!p || typeof p.check !== 'function') return noAgeSignal(AGE_STATUS.UNAVAILABLE);
  let timer;
  try {
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ status: 'ERROR', errorCode: null, timeout: true }), timeoutMs);
    });
    const raw = await Promise.race([p.check({ prompt }), timeout]);
    return normalizeAgeSignal(raw);
  } catch (e) {
    const code = toInt(e?.data?.errorCode ?? e?.errorCode ?? e?.code);
    return noAgeSignal(AGE_STATUS.ERROR, { errorCode: Number.isFinite(code) ? code : null });
  } finally {
    clearTimeout(timer);
  }
}

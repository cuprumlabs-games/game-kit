/**
 * Anonimowa telemetria (błędy JS + zdarzenia postępu) z kolejką offline i paczkami.
 *
 *   const telemetry = createTelemetry({
 *     game: 'mojagra',
 *     version: '1.0.0',
 *     endpoint: 'https://n8n.example/webhook/cl-telemetry',
 *     enabled: true
 *   });
 *   telemetry.track('session_start');
 *   telemetry.track('level_complete', { level: 3, moves: 14, score: 420 });
 *
 * Bez danych osobowych, identyfikatora reklamowego ani identyfikatora urządzenia.
 * Jedyny identyfikator to losowy UUID sesji (`session`), trzymany tylko w pamięci
 * i nowy przy każdym uruchomieniu (wariant A, zgłoszenie #26). Kolejka zdarzeń też
 * jest tylko w pamięci: zdarzenia niewysłane do zamknięcia aplikacji przepadają.
 * W localStorage zostaje wyłącznie dzienny licznik limitu `{ day, count }`.
 * Brak endpointu lub enabled:false wyłącza jakąkolwiek wysyłkę.
 */

/** Klucz trwałego UUID instalacji ze starszych buildów (do 1.9.1): usuwany przy starcie. */
export const LEGACY_INSTALL_KEY = 'cl.telemetry.install';
const MAX_BATCH = 50;
const MAX_QUEUE = 200;
const MAX_DAILY = 500;
const FLUSH_INTERVAL_MS = 30_000;
const MAX_PROPS = 8;
const MAX_NAME_LEN = 64;
const MAX_KEY_LEN = 64;
const MAX_STR_LEN = 128;
const MAX_MSG_LEN = 500;
const MAX_SRC_LEN = 300;
const MAX_STACK_BYTES = 2048;

function safeStorage(override) {
  if (override !== undefined) return override;
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function readJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem?.(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function writeJson(storage, key, value) {
  try { storage?.setItem?.(key, JSON.stringify(value)); } catch { /* quota / private mode */ }
}

function generateUuid() {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = (Math.random() * 256) | 0;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function removeKey(storage, key) {
  try { storage?.removeItem?.(key); } catch { /* ignore */ }
}

function truncateUtf8(str, maxBytes) {
  if (!str) return '';
  const s = String(str);
  if (typeof TextEncoder === 'undefined') return s.slice(0, maxBytes);
  const enc = new TextEncoder();
  if (enc.encode(s).length <= maxBytes) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (enc.encode(s.slice(0, mid)).length <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo);
}

/**
 * Error identity for dedupe: the same bug must give one hash even when the message
 * carries runtime values ("radius provided (-1.82) is negative") or the browser prefix
 * ("Uncaught IndexSizeError: ..." from the error event vs plain message from onerror).
 */
export function normalizeErrorMsg(msg) {
  return String(msg || '')
    .replace(/^(Uncaught\s+)?(\(in promise\)\s+)?/i, '')
    .replace(/^[A-Za-z]*Error:\s*/, '')
    .replace(/0x[0-9a-f]+/gi, 'N')
    .replace(/-?\d+(\.\d+)?(e[+-]?\d+)?/gi, 'N')
    .trim();
}

function hashError(msg, src, line) {
  const input = `${normalizeErrorMsg(msg)}|${src}|${line}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function sanitizeProps(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= MAX_PROPS) break;
    const key = String(k).trim().slice(0, MAX_KEY_LEN);
    if (!key) continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      out[key] = v;
      count++;
    } else if (typeof v === 'string') {
      out[key] = v.slice(0, MAX_STR_LEN);
      count++;
    }
  }
  return out;
}

function parseStackLocation(stack) {
  if (!stack) return { src: '', line: 0 };
  const m = String(stack).match(/(?:at\s+.*?\(?|@)([^\s()@]+?):(\d+)(?::\d+)?(?:\)|$|\s)/);
  return m ? { src: m[1], line: Number(m[2]) || 0 } : { src: '', line: 0 };
}

export function createTelemetry({
  game = '',
  version = '',
  endpoint = '',
  enabled = true,
  storage: storageOverride,
  fetch: fetchOverride,
  sendBeacon: sendBeaconOverride,
  win = globalThis.window ?? globalThis,
  doc = globalThis.document,
  capacitor = globalThis.Capacitor,
  now = () => Date.now(),
  flushIntervalMs = FLUSH_INTERVAL_MS,
  maxBatch = MAX_BATCH,
  maxQueue = MAX_QUEUE,
  maxDaily = MAX_DAILY
} = {}) {
  const cleanEndpoint = typeof endpoint === 'string' ? endpoint.trim() : '';
  const active = Boolean(enabled && cleanEndpoint);
  const storage = safeStorage(storageOverride);
  const gameName = String(game || '').slice(0, MAX_NAME_LEN);
  const prefix = `cl.telemetry.${gameName || 'default'}`;

  // Sprzątanie po starszych buildach (także przy wyłączonej telemetrii): trwały UUID
  // instalacji i kolejka offline. Zdarzenia z poprzedniej sesji są odrzucane,
  // a nie wysyłane z nowym `session`.
  removeKey(storage, LEGACY_INSTALL_KEY);
  removeKey(storage, `${prefix}.queue`);

  if (!active) {
    return {
      enabled: false,
      session: null,
      get queueLength() { return 0; },
      track() { return false; },
      async flush() { return false; },
      destroy() {}
    };
  }

  const fetchFn = fetchOverride !== undefined ? fetchOverride : globalThis.fetch?.bind(globalThis);
  const beaconFn = sendBeaconOverride !== undefined
    ? sendBeaconOverride
    : globalThis.navigator?.sendBeacon?.bind(globalThis.navigator);

  const gameVersion = String(version || '').slice(0, 32);
  // Nowy identyfikator przy każdej instancji, nigdy nie trafia do storage.
  const session = generateUuid();
  const platform = (() => {
    const p = capacitor?.getPlatform?.();
    return typeof p === 'string' && p ? p : 'web';
  })();

  const dailyKey = `${prefix}.daily`;

  const queue = [];

  let dailyState = readJson(storage, dailyKey, { day: '', count: 0 });
  if (!dailyState || typeof dailyState.day !== 'string' || typeof dailyState.count !== 'number') {
    dailyState = { day: '', count: 0 };
  }

  const seenErrors = new Set();
  let inFlight = null;
  let destroyed = false;

  function todayIso() {
    return new Date(now()).toISOString().slice(0, 10);
  }

  function getDailyState() {
    const today = todayIso();
    if (dailyState.day !== today) {
      dailyState = { day: today, count: 0 };
    }
    return dailyState;
  }

  function enqueue(name, props) {
    if (destroyed) return false;
    const daily = getDailyState();
    if (daily.count >= maxDaily) return false;
    daily.count += 1;
    writeJson(storage, dailyKey, daily);

    queue.push({ t: now(), name, props });
    while (queue.length > maxQueue) queue.shift();
    return true;
  }

  function track(name, props = {}) {
    if (typeof name !== 'string') return false;
    const cleanName = name.trim().slice(0, MAX_NAME_LEN);
    if (!cleanName) return false;
    return enqueue(cleanName, sanitizeProps(props));
  }

  function recordError({ msg, stack, src, line }) {
    const cleanMsg = String(msg || 'Unknown error').slice(0, MAX_MSG_LEN);
    const cleanSrc = String(src || '').slice(0, MAX_SRC_LEN);
    const numLine = Number(line);
    const cleanLine = Number.isFinite(numLine) && numLine >= 0 ? Math.trunc(numLine) : 0;
    const cleanStack = truncateUtf8(stack || '', MAX_STACK_BYTES);
    const hash = hashError(cleanMsg, cleanSrc, cleanLine);

    if (seenErrors.has(hash)) return false;
    seenErrors.add(hash);
    return enqueue('error', {
      type: 'error',
      msg: cleanMsg,
      stack: cleanStack,
      src: cleanSrc,
      line: cleanLine,
      hash
    });
  }

  async function flush({ beacon = false } = {}) {
    if (destroyed || !queue.length) return false;
    if (inFlight) return beacon ? false : inFlight;

    const batch = queue.slice(0, maxBatch);
    const payload = JSON.stringify({
      game: gameName,
      version: gameVersion,
      session,
      platform,
      events: batch
    });

    if (beacon && typeof beaconFn === 'function') {
      let sent = false;
      try {
        const body = typeof Blob !== 'undefined'
          ? new Blob([payload], { type: 'application/json' })
          : payload;
        sent = Boolean(beaconFn(cleanEndpoint, body));
      } catch {
        sent = false;
      }
      if (sent) {
        queue.splice(0, batch.length);
        return true;
      }
    }

    if (typeof fetchFn !== 'function') return false;

    const task = (async () => {
      try {
        const res = await fetchFn(cleanEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        });
        if (!res || !res.ok) return false;
        queue.splice(0, batch.length);
        return true;
      } catch {
        return false;
      } finally {
        inFlight = null;
      }
    })();

    inFlight = task;
    return task;
  }

  const onErrorEvent = (ev) => {
    recordError({
      msg: ev?.error?.message || ev?.message,
      stack: ev?.error?.stack || '',
      src: ev?.filename || '',
      line: ev?.lineno || 0
    });
  };

  const onRejectionEvent = (ev) => {
    const r = ev?.reason;
    const isErrObj = r instanceof Error || (r && typeof r === 'object' && ('message' in r || 'stack' in r));
    const msg = isErrObj ? (r.message || String(r)) : String(r ?? 'Unhandled rejection');
    const stack = isErrObj ? (r.stack || '') : '';
    const loc = parseStackLocation(stack);
    recordError({ msg, stack, src: loc.src, line: loc.line });
  };

  const onVisibilityChange = () => {
    if (doc?.visibilityState === 'hidden') void flush({ beacon: true });
  };

  let prevOnError = null;
  let wrappedOnError = null;
  let prevOnRejection = null;
  let wrappedOnRejection = null;

  if (win) {
    if (typeof win.addEventListener === 'function') {
      win.addEventListener('error', onErrorEvent);
      win.addEventListener('unhandledrejection', onRejectionEvent);
    }
    // onerror only as a fallback: with addEventListener the same error would be
    // reported twice (event.message has the "Uncaught X:" prefix, err.message not).
    if (typeof win.addEventListener !== 'function') {
      prevOnError = win.onerror;
      wrappedOnError = (msg, src, line, col, err) => {
        recordError({ msg: err?.message || msg, stack: err?.stack || '', src, line });
        return typeof prevOnError === 'function'
          ? prevOnError.call(win, msg, src, line, col, err)
          : false;
      };
      try { win.onerror = wrappedOnError; } catch { wrappedOnError = null; }
    }
    if (typeof win.addEventListener !== 'function') {
      prevOnRejection = win.onunhandledrejection;
      wrappedOnRejection = (ev) => {
        onRejectionEvent(ev);
        if (typeof prevOnRejection === 'function') prevOnRejection.call(win, ev);
      };
      try { win.onunhandledrejection = wrappedOnRejection; } catch { wrappedOnRejection = null; }
    }
  }

  doc?.addEventListener?.('visibilitychange', onVisibilityChange);

  const timer = flushIntervalMs > 0
    ? setInterval(() => { void flush(); }, flushIntervalMs)
    : null;
  timer?.unref?.();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (timer) clearInterval(timer);
    if (win) {
      if (typeof win.removeEventListener === 'function') {
        win.removeEventListener('error', onErrorEvent);
        win.removeEventListener('unhandledrejection', onRejectionEvent);
      }
      if (wrappedOnError && win.onerror === wrappedOnError) {
        try { win.onerror = prevOnError; } catch { /* ignore */ }
      }
      if (wrappedOnRejection && win.onunhandledrejection === wrappedOnRejection) {
        try { win.onunhandledrejection = prevOnRejection; } catch { /* ignore */ }
      }
    }
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
  }

  return {
    enabled: true,
    session,
    get queueLength() { return queue.length; },
    track,
    flush,
    destroy
  };
}

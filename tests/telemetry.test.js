import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTelemetry, LEGACY_INSTALL_KEY } from '../src/telemetry.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  const writes = [];
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { writes.push([k, String(v)]); m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m.entries()),
    writes
  };
}

function makeTarget() {
  const listeners = new Map();
  return {
    onerror: null,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, ev) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    }
  };
}

test('disabled or empty endpoint sends nothing and leaves storage untouched', async () => {
  const storage = makeStorage();
  let calls = 0;
  const fetch = async () => { calls++; return { ok: true }; };
  const sendBeacon = () => { calls++; return true; };

  for (const opts of [
    { game: 'g', version: '1.0.0', endpoint: '', storage, fetch, sendBeacon },
    { game: 'g', version: '1.0.0', endpoint: '   ', storage, fetch, sendBeacon },
    { game: 'g', version: '1.0.0', endpoint: 'https://x.test/t', enabled: false, storage, fetch, sendBeacon }
  ]) {
    const win = makeTarget();
    const doc = makeTarget();
    const tel = createTelemetry({ ...opts, win, doc, flushIntervalMs: 0 });
    assert.equal(tel.enabled, false);
    assert.equal(tel.track('session_start'), false);
    win.onerror?.('Boom', 'a.js', 1);
    assert.equal(await tel.flush(), false);
    assert.equal(tel.queueLength, 0);
    tel.destroy();
  }
  assert.equal(calls, 0);
  assert.deepEqual(storage.dump(), {});
});

test('sends an in-memory session UUID, new for every instance, never written to storage', async () => {
  const storage = makeStorage();
  const sent = [];
  const fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return { ok: true }; };
  const win = makeTarget();
  const doc = makeTarget();

  const t1 = createTelemetry({
    game: 'snapblok', version: '1.2.3', endpoint: 'https://x.test/t',
    storage, fetch, win, doc, flushIntervalMs: 0,
    capacitor: { getPlatform: () => 'android' }
  });
  t1.track('session_start');
  t1.track('level_start', { level: 1 });
  assert.equal(await t1.flush(), true);
  t1.destroy();

  const t2 = createTelemetry({
    game: 'snapblok', version: '1.2.3', endpoint: 'https://x.test/t',
    storage, fetch, win, doc, flushIntervalMs: 0
  });
  t2.track('level_start', { level: 1 });
  assert.equal(await t2.flush(), true);
  t2.destroy();

  assert.match(t1.session, UUID_RE);
  assert.match(t2.session, UUID_RE);
  assert.notEqual(t1.session, t2.session);
  assert.equal(sent[0].session, t1.session);
  assert.equal(sent[1].session, t2.session);

  // Only game, version, session, platform and events — no install id, device data or PII
  assert.deepEqual(Object.keys(sent[0]).sort(), ['events', 'game', 'platform', 'session', 'version']);
  assert.deepEqual(Object.keys(sent[0].events[0]).sort(), ['name', 'props', 't']);
  assert.equal(sent[0].game, 'snapblok');
  assert.equal(sent[0].version, '1.2.3');
  assert.equal(sent[0].platform, 'android');
  assert.equal(sent[1].platform, 'web');
  assert.equal(sent[0].events[0].name, 'session_start');
  assert.equal(typeof sent[0].events[0].t, 'number');

  // Nothing in storage holds a session id; only the daily counter is written
  const raw = JSON.stringify(storage.dump()) + JSON.stringify(storage.writes);
  assert.equal(raw.includes(t1.session), false);
  assert.equal(raw.includes(t2.session), false);
  assert.deepEqual([...new Set(storage.writes.map(([k]) => k))], ['cl.telemetry.snapblok.daily']);
  assert.deepEqual(Object.keys(JSON.parse(storage.dump()['cl.telemetry.snapblok.daily'])).sort(), ['count', 'day']);
});

test('removes legacy install id and offline queue left by older builds (also when disabled)', async () => {
  const legacyQueue = JSON.stringify([{ t: 1, name: 'level_start', props: { level: 9 } }]);
  for (const enabled of [true, false]) {
    const storage = makeStorage({
      [LEGACY_INSTALL_KEY]: '11111111-1111-4111-8111-111111111111',
      'cl.telemetry.g.queue': legacyQueue,
      'cl.telemetry.other.queue': legacyQueue,
      'unrelated.key': 'keep'
    });
    const sent = [];
    const tel = createTelemetry({
      game: 'g', version: '1', endpoint: 'https://x.test/t', enabled,
      storage,
      fetch: async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; },
      win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
    });
    const dump = storage.dump();
    assert.equal(LEGACY_INSTALL_KEY in dump, false);
    assert.equal('cl.telemetry.g.queue' in dump, false);
    assert.equal(dump['unrelated.key'], 'keep');
    assert.equal(dump['cl.telemetry.other.queue'], legacyQueue); // other game's key, cleaned by that game
    // Events from the previous run are dropped, not re-sent with the new session id
    assert.equal(tel.queueLength, 0);
    assert.equal(await tel.flush(), false);
    assert.equal(sent.length, 0);
    tel.destroy();
  }
});

test('storage errors (private mode, missing removeItem) do not break telemetry', async () => {
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); }
  };
  for (const storage of [throwing, null, { getItem: () => null, setItem() {} }]) {
    const sent = [];
    const tel = createTelemetry({
      game: 'g', version: '1', endpoint: 'https://x.test/t', storage,
      fetch: async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; },
      win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
    });
    assert.equal(tel.track('session_start'), true);
    assert.equal(await tel.flush(), true);
    assert.match(sent[0].session, UUID_RE);
    tel.destroy();
  }
});

test('sanitizes props: max 8 fields, only finite numbers and short strings', async () => {
  const sent = [];
  const tel = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage: makeStorage(),
    fetch: async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; },
    win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
  });

  const longStr = 'a'.repeat(300);
  tel.track('level_complete', {
    level: 5,
    moves: 18,
    score: 1200,
    badNan: Number.NaN,
    badInf: Infinity,
    badObj: { nested: 1 },
    badArr: [1, 2],
    badBool: true,
    s1: longStr,
    k4: 4, k5: 5, k6: 6, k7: 7, k8: 8, k9: 9, k10: 10
  });
  await tel.flush();
  tel.destroy();

  const props = sent[0].events[0].props;
  assert.equal(Object.keys(props).length, 8);
  assert.equal(props.level, 5);
  assert.equal(props.s1.length, 128);
  assert.equal('badNan' in props, false);
  assert.equal('badObj' in props, false);
  assert.equal('badBool' in props, false);
  assert.equal('k10' in props, false);
});

test('captures window.onerror and unhandledrejection, caps stack to 2 KB, deduplicates per session', async () => {
  const storage = makeStorage();
  const sent = [];
  const fetch = async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; };

  const win1 = makeTarget();
  const t1 = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: win1, doc: makeTarget(), flushIntervalMs: 0
  });

  const bigStack = 'Error: boom\n' + 'ą'.repeat(3000);
  const err = new Error('Boom');
  err.stack = bigStack;

  // Same error fired twice (with and without the "Uncaught" prefix) -> sent once
  win1.emit('error', { message: 'Uncaught Error: Boom', filename: 'main.js', lineno: 42, error: err });
  win1.emit('error', { message: 'Boom', filename: 'main.js', lineno: 42, error: err });
  // addEventListener is available, so window.onerror is left alone (no double capture)
  assert.ok(!win1.onerror);

  // Different line -> sent
  win1.emit('error', { message: 'Boom', filename: 'main.js', lineno: 43, error: err });

  // Unhandled rejection -> captured and deduplicated
  const rejErr = new Error('Async fail');
  rejErr.stack = 'Error: Async fail\n    at foo (app.js:99:5)';
  win1.emit('unhandledrejection', { reason: rejErr });
  win1.emit('unhandledrejection', { reason: rejErr });

  await t1.flush();
  t1.destroy();

  assert.equal(sent[0].events.length, 3);
  const [e1, e2, e3] = sent[0].events;
  assert.equal(e1.name, 'error');
  assert.equal(e1.props.type, 'error');
  assert.equal(e1.props.msg, 'Boom');
  assert.equal(e1.props.src, 'main.js');
  assert.equal(e1.props.line, 42);
  assert.ok(Buffer.byteLength(e1.props.stack, 'utf8') <= 2048);
  assert.notEqual(e1.props.hash, e2.props.hash);
  assert.equal(e3.props.msg, 'Async fail');
  assert.equal(e3.props.src, 'app.js');
  assert.equal(e3.props.line, 99);

  // New session can report the same error again
  const win2 = makeTarget();
  const t2 = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: win2, doc: makeTarget(), flushIntervalMs: 0
  });
  win2.emit('error', { message: 'Boom', filename: 'main.js', lineno: 42, error: err });
  await t2.flush();
  t2.destroy();
  assert.equal(sent[1].events.length, 1);
});

test('keeps the queue in memory while offline, caps it at 200 and never persists it', async () => {
  const storage = makeStorage();
  let online = false;
  const sent = [];
  const fetch = async (_u, i) => {
    if (!online) throw new Error('offline');
    sent.push(JSON.parse(i.body));
    return { ok: true };
  };

  const tel = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
  });
  for (let i = 0; i < 230; i++) tel.track('level_start', { level: i });
  assert.equal(tel.queueLength, 200);
  assert.equal(await tel.flush(), false);
  assert.equal(tel.queueLength, 200);
  assert.equal('cl.telemetry.g.queue' in storage.dump(), false);

  // Back online in the same session: flush in batches of 50, all with this session id
  online = true;
  assert.equal(await tel.flush(), true);
  assert.equal(sent[0].events.length, 50);
  assert.equal(sent[0].events[0].props.level, 30); // oldest 30 dropped when queue exceeded 200
  assert.equal(tel.queueLength, 150);

  while (tel.queueLength > 0) await tel.flush();
  assert.equal(sent.reduce((n, b) => n + b.events.length, 0), 200);
  assert.ok(sent.every((b) => b.session === tel.session));
  tel.destroy();

  // A new run starts with an empty queue
  const next = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
  });
  assert.equal(next.queueLength, 0);
  next.destroy();
});

test('enforces daily cap of 500 events per device and resets next day', async () => {
  const storage = makeStorage();
  let currentMs = Date.UTC(2026, 11, 7, 10, 0, 0);
  const sent = [];
  const fetch = async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; };

  const tel = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: makeTarget(), doc: makeTarget(),
    now: () => currentMs, flushIntervalMs: 0
  });

  let accepted = 0;
  for (let i = 0; i < 550; i++) {
    if (tel.track('rewarded_watch', { n: i })) accepted++;
    if (tel.queueLength >= 50) await tel.flush();
  }
  await tel.flush();

  assert.equal(accepted, 500);
  assert.equal(sent.reduce((n, b) => n + b.events.length, 0), 500);
  assert.equal(tel.track('rewarded_watch', { n: 999 }), false);

  // Advance by 24h -> counter resets
  currentMs += 24 * 60 * 60 * 1000;
  assert.equal(tel.track('session_start'), true);
  assert.equal(await tel.flush(), true);
  assert.equal(sent.at(-1).events[0].name, 'session_start');
  tel.destroy();
});

test('flushes on visibilitychange=hidden via sendBeacon with fetch keepalive fallback', async () => {
  const storage = makeStorage();
  const doc = makeTarget();
  doc.visibilityState = 'visible';

  const beacons = [];
  const fetches = [];
  let beaconOk = true;

  const tel = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage,
    sendBeacon: (url, body) => { beacons.push({ url, body }); return beaconOk; },
    fetch: async (url, init) => { fetches.push({ url, init }); return { ok: true }; },
    win: makeTarget(), doc, flushIntervalMs: 0
  });

  tel.track('level_fail', { level: 4 });
  doc.visibilityState = 'hidden';
  doc.emit('visibilitychange');
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(beacons.length, 1);
  assert.equal(fetches.length, 0);
  assert.equal(tel.queueLength, 0);
  const beaconBody = JSON.parse(await beacons[0].body.text());
  assert.equal(beaconBody.events[0].name, 'level_fail');

  // When sendBeacon returns false, fallback to fetch with keepalive: true
  beaconOk = false;
  tel.track('purchase', { product: 'remove_ads' });
  doc.emit('visibilitychange');
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].init.keepalive, true);
  assert.equal(tel.queueLength, 0);
  tel.destroy();
});

test('periodic timer flushes automatically and destroy cleans up listeners', async () => {
  const sent = [];
  const win = makeTarget();
  const doc = makeTarget();
  const tel = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage: makeStorage(),
    fetch: async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; },
    win, doc, flushIntervalMs: 25
  });

  tel.track('session_start');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(sent.length, 1);
  assert.equal(tel.queueLength, 0);

  tel.destroy();
  assert.equal(win.listenerCount('error'), 0);
  assert.equal(win.listenerCount('unhandledrejection'), 0);
  assert.equal(doc.listenerCount('visibilitychange'), 0);
});

test('one bug with changing numbers in the message gives one hash', async () => {
  const { normalizeErrorMsg } = await import('../src/telemetry.js');
  const a = "Uncaught IndexSizeError: Failed to execute 'arc' on 'CanvasRenderingContext2D': The radius provided (-1.82115) is negative.";
  const b = "Failed to execute 'arc' on 'CanvasRenderingContext2D': The radius provided (-6.21789) is negative.";
  assert.equal(normalizeErrorMsg(a), normalizeErrorMsg(b));
  assert.notEqual(normalizeErrorMsg('x is undefined'), normalizeErrorMsg('y is undefined'));

  const sent = [];
  const win = makeTarget();
  const t = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t', storage: makeStorage(),
    fetch: async (_u, i) => { sent.push(JSON.parse(i.body)); return { ok: true }; },
    win, doc: makeTarget(), flushIntervalMs: 0
  });
  win.emit('error', { message: a, filename: 'https://localhost/', lineno: 24 });
  win.emit('error', { message: b, filename: 'https://localhost/', lineno: 24 });
  await t.flush();
  t.destroy();
  assert.equal(sent[0].events.length, 1);
});

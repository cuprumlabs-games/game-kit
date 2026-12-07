import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTelemetry } from '../src/telemetry.js';

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    dump: () => Object.fromEntries(m.entries())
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

test('generates and reuses UUID install id without PII', async () => {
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
  assert.equal(await t1.flush(), true);
  t1.destroy();

  const t2 = createTelemetry({
    game: 'snapblok', version: '1.2.3', endpoint: 'https://x.test/t',
    storage, fetch, win, doc, flushIntervalMs: 0
  });
  t2.track('level_start', { level: 1 });
  assert.equal(await t2.flush(), true);
  t2.destroy();

  assert.match(t1.install, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(t1.install, t2.install);
  assert.equal(sent[0].game, 'snapblok');
  assert.equal(sent[0].version, '1.2.3');
  assert.equal(sent[0].platform, 'android');
  assert.equal(sent[1].platform, 'web');
  assert.equal(sent[0].events[0].name, 'session_start');
  assert.equal(typeof sent[0].events[0].t, 'number');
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

  // Same error fired via onerror twice and via ErrorEvent -> sent once
  win1.onerror('Boom', 'main.js', 42, 7, err);
  win1.onerror('Boom', 'main.js', 42, 7, err);
  win1.emit('error', { message: 'Boom', filename: 'main.js', lineno: 42, error: err });

  // Different line -> sent
  win1.onerror('Boom', 'main.js', 43, 7, err);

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
  win2.onerror('Boom', 'main.js', 42, 7, err);
  await t2.flush();
  t2.destroy();
  assert.equal(sent[1].events.length, 1);
});

test('retains queue in localStorage when offline and caps queue at 200', async () => {
  const storage = makeStorage();
  let online = false;
  const sent = [];
  const fetch = async (_u, i) => {
    if (!online) throw new Error('offline');
    sent.push(JSON.parse(i.body));
    return { ok: true };
  };

  const t1 = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
  });
  for (let i = 0; i < 230; i++) t1.track('level_start', { level: i });
  assert.equal(t1.queueLength, 200);
  assert.equal(await t1.flush(), false);
  assert.equal(t1.queueLength, 200);
  t1.destroy();

  // Reload from localStorage in a new instance, go online, flush in batches of 50
  online = true;
  const t2 = createTelemetry({
    game: 'g', version: '1', endpoint: 'https://x.test/t',
    storage, fetch, win: makeTarget(), doc: makeTarget(), flushIntervalMs: 0
  });
  assert.equal(t2.queueLength, 200);
  assert.equal(await t2.flush(), true);
  assert.equal(sent[0].events.length, 50);
  assert.equal(sent[0].events[0].props.level, 30); // oldest 30 dropped when queue exceeded 200
  assert.equal(t2.queueLength, 150);

  while (t2.queueLength > 0) await t2.flush();
  t2.destroy();
  assert.equal(sent.reduce((n, b) => n + b.events.length, 0), 200);
});

test('enforces daily cap of 500 events per installation and resets next day', async () => {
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

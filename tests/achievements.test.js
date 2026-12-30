import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAchievements, evaluateAchievements } from 'game-kit/achievements';
import { createSave } from 'game-kit/save';

const base = { id: 'win', stat: 'wins', goal: 1, reward: 10 };
const definitions = [{ ...base, tiers: [{ id: 'silver', goal: 5 }, { id: 'gold', goal: 10, reward: 50 }] }];
const ids = items => items.map(item => item.id);

test('pure evaluation handles a jump through all tiers and never re-unlocks after reset', () => {
  const input = { stats: { wins: 0 } };
  const result = evaluateAchievements(definitions, input, { stat: 'wins', delta: 12 });
  assert.deepEqual(input, { stats: { wins: 0 } });
  assert.deepEqual(ids(result.fresh), ['win', 'silver', 'gold']);
  assert.deepEqual(result.items.map(x => x.reward), [10, 10, 50]);
  const reset = evaluateAchievements(definitions, result.state, { stat: 'wins', value: 0 });
  assert.deepEqual(evaluateAchievements(definitions, reset.state, { stat: 'wins', value: 10 }).fresh, []);
  assert.throws(() => evaluateAchievements([base, base]));
});

function setup(options = {}) {
  const db = new Map();
  const storage = { getItem: key => db.get(key), setItem: (key, value) => db.set(key, value) };
  const save = createSave({ storage, key: 'puzzle', defaults: { best: 42 } });
  const start = (defs = definitions) => createAchievements({ storage, save, definitions: defs, ...options });
  return { db, save, start };
}

test('migration reconciles new targets, retains retired claims and leaves game profile intact', async () => {
  const events = [];
  const { start, db, save } = setup({ telemetry: { enabled: true, track: (...args) => events.push(args) } });
  const a = start();
  assert.equal(await a.claim('win'), 0);
  a.track('wins');
  a.set('wins', 6);
  assert.equal(db.has('puzzle'), false);
  assert.equal(a.pendingCount, 2);
  assert.equal(await a.claim('win'), 10);
  const b = start([{ ...base, id: 'new', goal: 6 }]);
  assert.equal(b.pendingCount, 1);
  const c = start([{ ...base, goal: 20 }, { ...base, id: 'silver', goal: 30 }]);
  assert.equal(c.pendingCount, 1);
  assert.equal(await c.claim('win'), 0);
  assert.equal(await c.claim('silver'), 10);
  assert.deepEqual(events, ['win', 'silver', 'new'].map(id => ['achievement_unlock', { id }]));
  assert.equal(JSON.parse(db.get('puzzle')).best, 42);
  assert.equal(save.data.coins, 20);
  assert.ok(db.has('achievements.v1'));
});

test('rewarded claim locks competing taps, pays twice the base once, persists', async () => {
  const { start, save } = setup({ ads: { rewarded: async () => true } });
  const a = start();
  a.track('wins');
  assert.deepEqual(await Promise.all([a.claim('win', true), a.claim('win')]), [20, 0]);
  assert.equal(save.data.coins, 20);
  assert.equal(start().pendingCount, 0);
});

test('missing ads, no fill and rejected ads pay only the base amount', async () => {
  for (const ads of [null, { rewarded: async () => false }, { rewarded: async () => { throw Error(); } }]) {
    const { start, save } = setup({ ads });
    const a = start();
    a.track('wins');
    assert.equal(await a.claim('win', true), 10);
    assert.equal(save.data.coins, 10);
    assert.equal(a.pendingCount, 0);
  }
});

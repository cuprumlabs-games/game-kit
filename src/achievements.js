import { createSave } from './save.js';

// Each additional tier has a permanent id, independent of order and target.
function expand(definitions) {
  const ids = new Set();
  return definitions.flatMap(({ tiers = [], ...base }) => {
    let previous = 0;
    return [base, ...tiers].map((tier, index) => {
      const { id, goal, reward = base.reward ?? 0 } = tier;
      if (typeof id !== 'string' || !id || ids.has(id) || !base.stat ||
          !Number.isFinite(goal) || goal <= previous || !Number.isSafeInteger(reward) || reward < 0) {
        throw new Error(`Invalid achievement: ${id}`);
      }
      ids.add(id);
      previous = goal;
      return { ...base, ...tier, stat: base.stat, reward, medal: tiers.length ? ['🥉', '🥈', '🥇'][index] : '' };
    });
  });
}

/** Pure transition. Omit change to reconcile a saved profile with current definitions. */
export function evaluateAchievements(definitions, state = {}, change) {
  const stats = Object.assign(Object.create(null), state.stats);
  const unlocked = new Set(Array.isArray(state.unlocked) ? state.unlocked : []);
  const claimed = new Set(Array.isArray(state.claimed) ? state.claimed : []);
  const read = stat => Number.isFinite(stats[stat]) ? stats[stat] : 0;
  if (change) {
    const { stat, delta, value = read(stat) + delta } = change;
    if (!stat || !Number.isFinite(value)) throw new Error('Invalid achievement counter');
    stats[stat] = Math.max(0, value);
  }
  const fresh = [];
  const items = expand(definitions).map(def => {
    const { id, stat, goal, reward } = def;
    const value = read(stat);
    if (!unlocked.has(id) && value >= goal) {
      unlocked.add(id);
      fresh.push(def);
    }
    return { ...def, value, unlocked: unlocked.has(id), pending: unlocked.has(id) && reward > 0 && !claimed.has(id) };
  });
  // Retain retired IDs so reintroducing a definition cannot pay twice.
  return { state: { stats: { ...stats }, unlocked: [...unlocked], claimed: [...claimed] }, items, fresh };
}

export function createAchievements({ definitions, save, ads, telemetry, storage }) {
  const profile = createSave({ key: 'achievements.v1', storage });
  const listeners = new Set();
  let items;
  let busy = false;

  function notify(fresh = []) {
    for (const listener of listeners) listener(fresh);
  }

  function update(change) {
    const result = evaluateAchievements(definitions, profile.data, change);
    items = result.items;
    Object.assign(profile.data, result.state);
    profile.persist(true);
    for (const { id } of result.fresh) {
      if (telemetry?.enabled) telemetry.track('achievement_unlock', { id });
    }
    notify(result.fresh);
    return result.fresh;
  }
  update();

  function canDouble() {
    return !!ads?.rewarded && !ads.unavailable && globalThis.navigator?.onLine !== false;
  }

  async function claim(id, double = false) {
    const item = items.find(row => row.id === id);
    if (busy || !item?.pending) return 0;
    busy = true;
    try {
      let amount = item.reward;
      if (double && canDouble()) {
        notify();
        try {
          if (await ads.rewarded() === true) amount *= 2;
        } catch { /* No fill or unavailable SDK: grant the base amount. */ }
      }
      save.addCoins(amount);
      save.persist(true);
      profile.data.claimed.push(id);
      profile.persist(true);
      items.find(row => row.id === id).pending = false;
      return amount;
    } finally {
      busy = false;
      notify();
    }
  }

  return {
    track: (stat, delta = 1) => update({ stat, delta }),
    set: (stat, value) => update({ stat, value }),
    list: () => items.map(item => ({ ...item })),
    get pendingCount() { return items.filter(item => item.pending).length; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get busy() { return busy; },
    canDouble,
    claim
  };
}

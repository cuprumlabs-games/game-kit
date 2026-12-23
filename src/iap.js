/**
 * In-app purchases via RevenueCat (Google Play + App Store, receipts validated
 * by RevenueCat, no own backend). Mock store in the browser.
 *
 *   const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save, onGrant });
 *   await store.init();
 *   const { ok } = await store.buy('coins_1500');
 *
 * Minors (Play Age Signals, see game-kit/age): pass `age` (signal, policy or a
 * Promise of either). Under 18 / supervised → buy() returns { ok: false, blocked: true }
 * and `store.purchasesBlocked` is true (ui.showShop shows "Unavailable"). A plain
 * signal/policy applies at once, a Promise as soon as it settles (no init() needed);
 * `store.ageReady` resolves with the final policy.
 * Restoring earlier purchases still works.
 *
 * product = {
 *   id, kind: 'consumable' | 'non-consumable', price: '4,99 zł' (fallback label),
 *   coins?: number, entitlement?: 'no_ads', theme?: 'sunset', ...anything for onGrant
 * }
 * Consumables are granted right after purchase. Non-consumables are re-applied
 * from RevenueCat on every start (restore). Bundled coins are granted once.
 */

import { trackAgePolicy } from './age.js';

export function grantProduct(save, product, { replay = false, onGrant } = {}) {
  const data = save.data;
  if (product.entitlement === 'no_ads') data.noAds = true;
  if (product.theme && !data.themes.includes(product.theme)) data.themes.push(product.theme);
  const first = !data.purchases.includes(product.id);
  if (product.kind === 'non-consumable' && first) data.purchases.push(product.id);
  if (product.coins && !replay && (product.kind === 'consumable' || first)) data.coins += product.coins;
  onGrant?.(product, { replay, first });
  save.persist(true);
}

export function createStore({ products, keys = {}, save, onGrant, age = null }) {
  const ageTrack = trackAgePolicy(age); // applied at once / as soon as the Promise settles, init() not needed
  const grant = (p, opts = {}) => grantProduct(save, p, { ...opts, onGrant });

  const Mock = {
    async price() { return null; },
    async buy(p) { await new Promise((r) => setTimeout(r, 400)); grant(p); return { ok: true }; },
    async restore() { return { ok: true }; }
  };

  const RC = {
    p: null,
    map: new Map(),
    async init(plugin, apiKey) {
      this.p = plugin;
      await plugin.configure({ apiKey });
      const { products: list } = await plugin.getProducts({ productIdentifiers: products.map((x) => x.id), type: 'NON_SUBSCRIPTION' });
      for (const pr of list || []) this.map.set(pr.identifier, pr);
      const { customerInfo } = await plugin.getCustomerInfo();
      this.apply(customerInfo);
    },
    apply(info) {
      const owned = new Set(info?.nonSubscriptionTransactions?.map((x) => x.productIdentifier) || []);
      for (const p of products) if (p.kind === 'non-consumable' && owned.has(p.id)) grant(p, { replay: true });
      if (info?.entitlements?.active?.no_ads) { save.data.noAds = true; save.persist(); }
    },
    async price(id) { return this.map.get(id)?.priceString || null; },
    async buy(p) {
      const sp = this.map.get(p.id);
      if (!sp) return { ok: false };
      try { await this.p.purchaseStoreProduct({ product: sp }); grant(p); return { ok: true }; }
      catch (e) { return { ok: false, cancelled: !!e?.userCancelled }; }
    },
    async restore() {
      try { const { customerInfo } = await this.p.restorePurchases(); this.apply(customerInfo); return { ok: true }; }
      catch { return { ok: false }; }
    }
  };

  let impl = Mock;
  const find = (id) => products.find((p) => p.id === id);

  return {
    products,
    async init() {
      await ageTrack.ready;
      const cap = globalThis.Capacitor;
      const plugin = cap?.Plugins?.Purchases;
      const key = keys[cap?.getPlatform?.()];
      if (!plugin || !key) return;
      try { await RC.init(plugin, key); impl = RC; } catch (e) { console.warn('RevenueCat init failed', e); }
    },
    owned: (id) => save.data.purchases.includes(id),
    async price(id) { return (await impl.price(id)) || find(id)?.price || ''; },
    async buy(id) {
      if (!(await ageTrack.ready).purchases) return { ok: false, blocked: true };
      return impl.buy(find(id));
    },
    restore() { return impl.restore(); },
    get isMock() { return impl === Mock; },
    /** True when the age signal says under 18 / supervised (see game-kit/age). */
    get purchasesBlocked() { return !ageTrack.current.purchases; },
    get agePolicy() { return ageTrack.current; },
    /** Resolves with the final age policy (e.g. to re-render an open shop). */
    ageReady: ageTrack.ready
  };
}

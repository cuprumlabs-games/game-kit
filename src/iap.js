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
 * The startup check is silent. Right before the first purchase of a session, when the
 * age is still unknown, the store asks Play once more with its own prompt (`requestAge`,
 * default getAgeSignal({ prompt: true })), so the Play dialog never blocks the game start.
 *
 * On a device the mock store is never used: without RevenueCat (no key, plugin missing,
 * init failed) buy() returns { ok: false, unavailable: true } instead of granting for free.
 *
 * product = {
 *   id, kind: 'consumable' | 'non-consumable', price: '4,99 zł' (fallback label),
 *   coins?: number, entitlement?: 'no_ads', theme?: 'sunset', ...anything for onGrant
 * }
 * Consumables are granted right after purchase. Non-consumables are re-applied
 * from RevenueCat on every start (restore). Bundled coins are granted once.
 */

import { trackAgePolicy, ageNeedsPrompt, getAgeSignal } from './age.js';

/** Pure: is this a real device build (Android/iOS app), not the browser? */
export function isNativeApp(cap = globalThis.Capacitor) {
  if (!cap) return false;
  if (typeof cap.isNativePlatform === 'function') return !!cap.isNativePlatform();
  const p = cap.getPlatform?.();
  return p === 'android' || p === 'ios';
}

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

export function createStore({ products, keys = {}, save, onGrant, age = null, requestAge = () => getAgeSignal({ prompt: true }), native = isNativeApp }) {
  const ageTrack = trackAgePolicy(age); // applied at once / as soon as the Promise settles, init() not needed
  let agePrompted = false;
  const onDevice = () => (typeof native === 'function' ? native() : !!native);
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

  // On a device the browser mock would hand out coins and "no ads" for free.
  const Unavailable = {
    async price() { return null; },
    async buy() { return { ok: false, unavailable: true }; },
    async restore() { return { ok: false, unavailable: true }; }
  };

  let impl = onDevice() ? Unavailable : Mock;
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
      let policy = await ageTrack.ready;
      if (policy.purchases && !agePrompted && age != null && ageNeedsPrompt(ageTrack.signal)) {
        agePrompted = true; // once per session: a declined prompt is a decision, not an error to retry
        policy = await ageTrack.update(requestAge());
      }
      if (!policy.purchases) return { ok: false, blocked: true };
      return impl.buy(find(id));
    },
    restore() { return impl.restore(); },
    get isMock() { return impl === Mock; },
    /** True on a device when RevenueCat is not working (the shop shows "Unavailable"). */
    get unavailable() { return impl === Unavailable; },
    /** True when the age signal says under 18 / supervised (see game-kit/age). */
    get purchasesBlocked() { return !ageTrack.current.purchases; },
    get agePolicy() { return ageTrack.current; },
    /** Resolves with the final age policy (e.g. to re-render an open shop). */
    ageReady: ageTrack.ready
  };
}

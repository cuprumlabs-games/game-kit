/**
 * Ads: AdMob on device (@capacitor-community/admob + Google UMP consent),
 * a styled mock in the browser.
 *
 *   const ads = createAds({ config: ADS, save, t });
 *   await ads.init();
 *   await ads.maybeInterstitial();     // at a natural break (game over, level end)
 *   if (await ads.rewarded()) { ... }  // player chose to watch
 *
 *   // minors (Play Age Signals, see game-kit/age): pass the signal, a policy or a Promise of either
 *   const ads = createAds({ config: ADS, save, t, age: getAgeSignal() });
 *   → under 18 / supervised: non-personalized ads (npa), AdMob tagForChildDirectedTreatment (0-12)
 *     or tagForUnderAgeOfConsent (13-17), maxAdContentRating; rewarded ads stay available.
 *
 * On a device the browser mock is never used: without AdMob (plugin missing, init failed)
 * interstitials are skipped and rewarded() resolves false, so no reward is given for an ad
 * that was not shown. init() is retried on the next ad request.
 *
 * config = {
 *   android: { interstitial, rewarded }, ios?: {...},
 *   testing: boolean,                 // Google test ads (build with ADS_TESTING=false for release)
 *   interstitialFromGame: 3, interstitialEveryGames: 2, interstitialMinGapSec: 150
 * }
 */

import { trackAgePolicy } from './age.js';
import { isNativeApp } from './iap.js';

export function createAds({ config, save, t = (k) => k, age = null, native = isNativeApp }) {
  const onDevice = () => (typeof native === 'function' ? native() : !!native);
  const ageTrack = trackAgePolicy(age); // applied at once / as soon as the Promise settles, init() not needed
  const adOptions = (adId) => ({ adId, isTesting: config.testing, ...(ageTrack.current.admob?.npa ? { npa: true } : {}) });

  const Mock = {
    interstitial: () => overlay(false),
    rewarded: () => overlay(true),
    async privacy() {}
  };

  function overlay(reward) {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'ad-mock';
      let left = reward ? 4 : 2;
      el.innerHTML = `<div class="ad-tag">${t('ads.label')} · demo</div><div class="ad-art">📺</div><button disabled></button>`;
      const btn = el.querySelector('button');
      const label = () => {
        btn.textContent = left > 0
          ? (reward ? t('ads.reward', { s: left }) : `${t('ads.close')} (${left})`)
          : (reward ? t('ads.claim') : t('ads.close'));
      };
      label();
      const iv = setInterval(() => { left--; label(); if (left <= 0) { clearInterval(iv); btn.disabled = false; } }, 1000);
      btn.onclick = () => { el.remove(); resolve(reward); };
      document.body.appendChild(el);
    });
  }

  const AdMob = {
    plugin: null,
    ids: null,
    async init(plugin, platform) {
      this.plugin = plugin;
      this.ids = config[platform];
      const policy = ageTrack.current;
      const tags = policy.admob
        ? {
            tagForChildDirectedTreatment: policy.admob.tagForChildDirectedTreatment,
            tagForUnderAgeOfConsent: policy.admob.tagForUnderAgeOfConsent,
            maxAdContentRating: policy.admob.maxAdContentRating
          }
        : {};
      await plugin.initialize({ initializeForTesting: config.testing, ...tags });
      const info = await plugin.requestConsentInfo(policy.admob ? { tagForUnderAgeOfConsent: true } : undefined);
      if (info.isConsentFormAvailable && info.status === 'REQUIRED') await plugin.showConsentForm();
    },
    async interstitial() {
      await this.plugin.prepareInterstitial(adOptions(this.ids.interstitial));
      await this.plugin.showInterstitial();
      return false;
    },
    async rewarded() {
      await this.plugin.prepareRewardVideoAd(adOptions(this.ids.rewarded));
      return !!(await this.plugin.showRewardVideoAd());
    },
    privacy() { return this.plugin.showPrivacyOptionsForm(); }
  };

  const NoAds = {
    async interstitial() { return false; },
    async rewarded() { return false; },
    async privacy() {}
  };

  let impl = onDevice() ? NoAds : Mock;
  let initRun = null;
  const d = () => save.data;

  async function doInit() {
    await ageTrack.ready; // AdMob tags are set once in initialize(), so wait for the (silent) signal here
    const cap = globalThis.Capacitor;
    const plugin = cap?.Plugins?.AdMob;
    const platform = cap?.getPlatform?.();
    if (!plugin || !config[platform]) { if (onDevice()) console.warn('AdMob unavailable on device', { plugin: !!plugin, platform }); return; }
    try { await AdMob.init(plugin, platform); impl = AdMob; } catch (e) { console.warn('AdMob init failed', e); }
  }
  // One init at a time; on a device a failed init is retried before the next ad
  // instead of falling back to the mock.
  const init = () => (initRun = initRun || doInit().finally(() => { initRun = null; }));
  const ensure = async () => { if (impl === NoAds) await init(); };

  return {
    init,
    /** Paced so ads never feel spammy; skipped after "remove ads". */
    async maybeInterstitial() {
      if (d().noAds) return false;
      if (d().games < (config.interstitialFromGame ?? 3)) return false;
      if (d().games % (config.interstitialEveryGames ?? 2) !== 0) return false;
      if (Date.now() - d().lastInterstitial < (config.interstitialMinGapSec ?? 150) * 1000) return false;
      await ensure();
      if (impl === NoAds) return false;
      try {
        await impl.interstitial();
        d().lastInterstitial = Date.now();
        save.persist();
        return true;
      } catch (e) { console.warn('interstitial failed', e); return false; }
    },
    /** Rewarded ads stay available after "remove ads": they're the player's choice. */
    async rewarded() { await ensure(); try { return await impl.rewarded(); } catch { return false; } },
    privacy() { return impl.privacy(); },
    get isMock() { return impl === Mock; },
    /** True on a device while AdMob is not working (rewarded() resolves false). */
    get unavailable() { return impl === NoAds; },
    /** Current age policy (see game-kit/age): set at once for a plain value, after the Promise settles otherwise. */
    get agePolicy() { return ageTrack.current; },
    /** Resolves with the final age policy. */
    ageReady: ageTrack.ready
  };
}

/**
 * Tiny i18n. Kit strings (shop, settings, ads, common) live in ./strings.js;
 * a game passes its own dictionaries, which override kit keys.
 *
 *   const i18n = createI18n({ dicts: { pl, en }, fallback: 'en' });
 *   i18n.setLang(save.data.settings.lang || i18n.detect());
 *   i18n.t('home.play')
 */

import { KIT_STRINGS } from './strings.js';

export const LANG_LABELS = { pl: 'Polski', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português', tr: 'Türkçe' };

export function createI18n({ dicts, fallback = 'en' }) {
  const merged = {};
  for (const [lang, d] of Object.entries(dicts)) merged[lang] = { ...(KIT_STRINGS[lang] || {}), ...d };
  let current = merged[fallback];
  let code = fallback;

  const langs = Object.keys(merged).map((c) => ({ code: c, label: LANG_LABELS[c] || c }));

  return {
    langs,
    get lang() { return code; },
    setLang(c) {
      code = merged[c] ? c : fallback;
      current = merged[code];
      if (globalThis.document) document.documentElement.lang = code;
    },
    detect() {
      const n = (globalThis.navigator?.language || fallback).toLowerCase();
      return langs.find((l) => n.startsWith(l.code))?.code || fallback;
    },
    t(key, vars = {}) {
      const s = current[key] ?? merged[fallback][key] ?? key;
      return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    },
    /** Locale-aware number formatting (1 234 / 1,234). */
    fmt(n) { return Number(n).toLocaleString(code === 'pl' ? 'pl-PL' : code); }
  };
}

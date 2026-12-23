/**
 * Tiny i18n. Kit strings (shop, settings, ads, common) live in ./strings.js;
 * a game passes its own dictionaries, which override kit keys.
 *
 *   const i18n = createI18n({ dicts: { pl, en }, fallback: 'en' });
 *   i18n.setLang(save.data.settings.lang || i18n.detect());
 *   i18n.t('home.play')
 */

import { KIT_STRINGS } from './strings.js';

export const LANG_LABELS = { pl: 'Polski', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português (Brasil)', tr: 'Türkçe' };

/** Kit languages with full KIT_STRINGS. `pt` is Brazilian Portuguese. */
export const KIT_LANGS = Object.keys(KIT_STRINGS);

const NUMBER_LOCALES = { pl: 'pl-PL', pt: 'pt-BR' };

/**
 * Maps a BCP 47 tag (or a list, e.g. navigator.languages) to one of `codes` by its
 * primary subtag: 'pt-BR' and 'pt-PT' → 'pt', 'es-MX' / 'es-419' → 'es', 'de_AT' → 'de'.
 * The first tag that matches wins; otherwise `fallback`.
 */
export function matchLang(tags, codes, fallback) {
  for (const tag of [].concat(tags ?? [])) {
    const primary = String(tag || '').trim().toLowerCase().split(/[-_]/)[0];
    if (primary && codes.includes(primary)) return primary;
  }
  return fallback;
}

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
      const nav = globalThis.navigator;
      const tags = nav?.languages?.length ? nav.languages : [nav?.language];
      return matchLang(tags, langs.map((l) => l.code), fallback);
    },
    t(key, vars = {}) {
      const s = current[key] ?? merged[fallback][key] ?? key;
      return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    },
    /** Locale-aware number formatting (1 234 / 1,234). */
    fmt(n) { return Number(n).toLocaleString(NUMBER_LOCALES[code] || code); }
  };
}

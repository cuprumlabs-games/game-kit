import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createI18n, matchLang, LANG_LABELS, KIT_LANGS } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import { buildBugReportMailto } from '../src/ui.js';
import { createSave } from '../src/save.js';
import { createCrossPromo } from '../src/crosspromo.js';

const NEW_LANGS = ['de', 'es', 'pt'];
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function withNavigator(nav, fn) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  try { return fn(); } finally {
    if (prev) Object.defineProperty(globalThis, 'navigator', prev);
    else delete globalThis.navigator;
  }
}

test('KIT_STRINGS: every en key has a non-empty de/es/pt value with the same placeholders', () => {
  const en = KIT_STRINGS.en;
  for (const lang of ['pl', ...NEW_LANGS]) {
    const d = KIT_STRINGS[lang];
    assert.ok(d, `missing dictionary ${lang}`);
    for (const [k, v] of Object.entries(en)) {
      assert.equal(typeof d[k], 'string', `missing ${lang}.${k}`);
      assert.ok(d[k].trim(), `empty ${lang}.${k}`);
      assert.deepEqual(placeholders(d[k]), placeholders(v), `placeholders differ in ${lang}.${k}`);
    }
    assert.deepEqual(Object.keys(d).filter((k) => !(k in en)), [], `extra keys in ${lang}`);
  }
  assert.deepEqual(KIT_LANGS, ['pl', 'en', 'de', 'es', 'pt']);
});

test('KIT_STRINGS: button labels stay short enough for their buttons', () => {
  // Labels on half-width buttons (home row, game over row), mini buttons and short labels.
  // Full-width buttons (e.g. home.newGame, shop.restore) are not limited here.
  const tight = [
    'home.play', 'home.continue', 'over.again', 'over.home', 'over.continue',
    'pause.resume', 'pause.restart', 'pause.home', 'shop.title', 'settings.title',
    'shop.equip', 'shop.equipped', 'shop.free', 'shop.owned', 'shop.unavailable',
    'crosspromo.see', 'common.on', 'common.off',
    'badge.best', 'badge.deal', 'shop.themes', 'bug.back', 'bug.submit', 'common.close'
  ];
  for (const lang of NEW_LANGS) {
    for (const k of tight) {
      const en = KIT_STRINGS.en[k].length;
      const limit = Math.max(Math.ceil(en * 1.3), 9);
      assert.ok(KIT_STRINGS[lang][k].length <= limit, `${lang}.${k} "${KIT_STRINGS[lang][k]}" longer than ${limit}`);
    }
  }
});

test('LANG_LABELS for the language switcher', () => {
  assert.equal(LANG_LABELS.de, 'Deutsch');
  assert.equal(LANG_LABELS.es, 'Español');
  assert.equal(LANG_LABELS.pt, 'Português (Brasil)');
  const i18n = createI18n({ dicts: { pl: {}, en: {}, de: {}, es: {}, pt: {} } });
  assert.deepEqual(i18n.langs.map((l) => l.label), ['Polski', 'English', 'Deutsch', 'Español', 'Português (Brasil)']);
});

test('matchLang maps regional tags to the primary language', () => {
  const codes = ['pl', 'en', 'de', 'es', 'pt'];
  assert.equal(matchLang('pt-BR', codes, 'en'), 'pt');
  assert.equal(matchLang('pt-PT', codes, 'en'), 'pt');
  assert.equal(matchLang('es-419', codes, 'en'), 'es');
  assert.equal(matchLang('es_MX', codes, 'en'), 'es');
  assert.equal(matchLang('de-AT', codes, 'en'), 'de');
  assert.equal(matchLang('fr-FR', codes, 'en'), 'en');
  assert.equal(matchLang(['fr-FR', 'es-ES'], codes, 'en'), 'es');
  assert.equal(matchLang(undefined, codes, 'pl'), 'pl');
  // a prefix is not a language: 'ptx' or 'esperanto' must not match
  assert.equal(matchLang('ptx', codes, 'en'), 'en');
});

test('detect(): pt-BR, pt-PT, es-*, de-* and fallback', () => {
  const i18n = createI18n({ dicts: { pl: {}, en: {}, de: {}, es: {}, pt: {} }, fallback: 'en' });
  const cases = [
    ['pt-BR', 'pt'], ['pt-PT', 'pt'], ['pt', 'pt'], ['es-ES', 'es'], ['es-MX', 'es'], ['es-419', 'es'],
    ['de-DE', 'de'], ['de-CH', 'de'], ['pl-PL', 'pl'], ['en-GB', 'en'], ['fr-FR', 'en'], ['ja', 'en']
  ];
  for (const [tag, want] of cases) {
    assert.equal(withNavigator({ language: tag }, () => i18n.detect()), want, tag);
  }
  assert.equal(withNavigator({ language: 'fr-FR', languages: ['fr-FR', 'pt-BR'] }, () => i18n.detect()), 'pt');
  assert.equal(withNavigator(undefined, () => i18n.detect()), 'en');
  // a game without Spanish falls back
  const plEn = createI18n({ dicts: { pl: {}, en: {} }, fallback: 'en' });
  assert.equal(withNavigator({ language: 'es-ES' }, () => plEn.detect()), 'en');
});

test('kit strings merge for new languages and games override them', () => {
  const i18n = createI18n({ dicts: { en: {}, de: { 'shop.title': 'Laden' }, pt: {} } });
  i18n.setLang('de');
  assert.equal(i18n.t('shop.title'), 'Laden');
  assert.equal(i18n.t('settings.title'), KIT_STRINGS.de['settings.title']);
  i18n.setLang('pt');
  assert.equal(i18n.t('over.coins', { n: 5 }), '+5 moedas');
  assert.equal(i18n.fmt(1234), (1234).toLocaleString('pt-BR'));
});

test('bug report mail labels follow de/es/pt without a t() function', () => {
  const url = decodeURIComponent(buildBugReportMailto({ lang: 'de-DE', gameName: 'X', platform: 'web', userAgent: '' }));
  assert.match(url, /subject=\[X\] Fehlerbericht/);
  assert.match(url, /Spiel: X/);
  const es = decodeURIComponent(buildBugReportMailto({ lang: 'es-MX', gameName: 'X', platform: 'web', userAgent: '' }));
  assert.match(es, /Juego: X/);
  const pt = decodeURIComponent(buildBugReportMailto({ lang: 'pt-BR', gameName: 'X', platform: 'web', userAgent: '' }));
  assert.match(pt, /Jogo: X/);
});

test('games.json: every game has short de/es/pt descriptions', () => {
  const games = JSON.parse(readFileSync(new URL('../src/games.json', import.meta.url), 'utf8'));
  for (const g of games) {
    for (const lang of NEW_LANGS) {
      const d = g.desc[lang];
      assert.ok(typeof d === 'string' && d.trim(), `missing ${g.id}.desc.${lang}`);
      assert.ok(d.length <= 40, `${g.id}.desc.${lang} too long (${d.length}): ${d}`);
    }
  }
});

test('crosspromo shows game descriptions in de/es/pt', () => {
  const m = new Map();
  const save = createSave({ key: 'i18n.cp', storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } });
  for (const [lang, want] of [['de', 'Solitär'], ['es', 'Solitario'], ['pt', 'Paciência']]) {
    const i18n = createI18n({ dicts: { en: {}, [lang]: {} } });
    i18n.setLang(lang);
    const promo = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.snapblok', games: [
      { id: 'pasjans', appId: 'pl.cuprumlabs.pasjans', name: { en: 'Solitaire', [lang]: want }, desc: { en: 'Classic', [lang]: `d-${lang}` }, enabled: true }
    ] });
    const [g] = promo.list();
    assert.equal(g.name, want);
    assert.equal(g.desc, `d-${lang}`);
  }
  // Wordrift keeps its English name outside Polish
  const i18n = createI18n({ dicts: { en: {}, es: {} } });
  i18n.setLang('es');
  const w = createCrossPromo({ save, i18n, currentAppId: 'pl.cuprumlabs.snapblok' }).list().find((x) => x.id === 'wordrift');
  assert.equal(w.name, 'Wordrift');
  assert.equal(w.desc, 'Forma palabras con letras del tablero');
});

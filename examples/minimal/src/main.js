/**
 * Minimal game on game-kit: tap the glowing block before it moves.
 * Reference for AI tools: shows how a game wires save, i18n, ads, store, UI, fx and sprites.
 */
import '../../../src/styles.css';
import { createSave } from '../../../src/save.js';
import { createI18n } from '../../../src/i18n.js';
import { createAds } from '../../../src/ads.js';
import { createStore } from '../../../src/iap.js';
import { getAgeSignal } from '../../../src/age.js';
import { createUI, h } from '../../../src/ui.js';
import { createUpdater } from '../../../src/update.js';
import { createReview } from '../../../src/review.js';
import { smokeReport } from '../../../src/smoke.js';
import { Sound, makeHaptics } from '../../../src/audio.js';
import { FX } from '../../../src/fx.js';
import { makeBlockSprite } from '../../../src/gfx.js';

const THEMES = [
  { id: 'neon', price: 0, color: '#ffd23f', bg: '#1b1140' },
  { id: 'ocean', price: 300, color: '#1fd1ff', bg: '#03244a' }
];
const PRODUCTS = [
  { id: 'remove_ads', kind: 'non-consumable', price: '9,99 zł', icon: '🚫', entitlement: 'no_ads' },
  { id: 'coins_500', kind: 'consumable', price: '2,99 zł', icon: '🪙', coins: 500 }
];
const dicts = {
  pl: { 'app.tagline': 'Łap świecący klocek.', 'howto.text': 'Dotykaj klocka.', 'theme.neon': 'Neon', 'theme.ocean': 'Ocean',
    'product.remove_ads': 'Usuń reklamy', 'product.remove_ads.desc': 'Bez przerw.', 'product.coins_500': '500 monet', 'product.coins_500.desc': 'Na motywy.' },
  en: { 'app.tagline': 'Catch the glowing block.', 'howto.text': 'Tap the block.', 'theme.neon': 'Neon', 'theme.ocean': 'Ocean',
    'product.remove_ads': 'Remove ads', 'product.remove_ads.desc': 'No breaks.', 'product.coins_500': '500 coins', 'product.coins_500.desc': 'For themes.' }
};

const save = createSave({ key: 'gk-demo.v1', defaults: { best: 0, theme: 'neon', themes: ['neon'] } });
const i18n = createI18n({ dicts });
i18n.setLang(save.data.settings.lang || i18n.detect());
const sound = new Sound();
const haptic = makeHaptics(() => save.data.settings.haptics);
addEventListener('pointerdown', () => sound.unlock(), { capture: true });
const age = getAgeSignal(); // Play Age Signals (Android only; null range in the browser → nothing changes)
const ads = createAds({ config: { testing: true }, save, t: i18n.t, age });
const store = createStore({ products: PRODUCTS, save, age });
const theme = () => THEMES.find((x) => x.id === save.data.theme) || THEMES[0];
const ui = createUI({
  save, i18n, ads, store, sound, themes: THEMES,
  game: { name: 'Demo', version: '1.1.0', appId: 'pl.cuprumlabs.demo', context: () => `score=${score}` },
  crossPromo: true, // kafelek „Inne gry Cuprum Labs” na ekranie startowym + „Nasze gry” w Ustawieniach
  renderThemePreview: (th) => h('div', { class: 'theme-prev', style: `background:${th.bg}` }, h('div', { style: `width:40px;height:40px;border-radius:10px;background:${th.color}` }))
});
ui.initLayer(document.getElementById('layer'));
const updater = createUpdater({ ui, i18n, save });
let playing = false;
// Review: never ask mid-round; isPlaying + ui.isBusy() guard it. On web it is a no-op.
const review = createReview({ save, ui, isPlaying: () => playing });
// End of round (pause button here) = positive moment if it is a new best.
function endRound() {
  playing = false;
  if (score > save.data.best) {
    save.data.best = score; save.persist(true);
    review.maybeAsk({ reason: 'new_best' });
  }
}
const hud = ui.createHud(document.getElementById('ui'), { onPause: endRound, onCoins: () => ui.showShop({ onClose: () => {}, refresh: () => hud.refresh() }) });

// --- tiny game
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const fx = new FX();
let score = 0, x = 100, y = 300, size = 80, sprite = null, last = performance.now();
function resize() { const dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); sprite = makeBlockSprite(theme().color, size, dpr); }
addEventListener('resize', resize); resize();
const move = () => { x = 20 + Math.random() * (innerWidth - size - 40); y = 160 + Math.random() * (innerHeight - size - 260); };
cv.addEventListener('pointerdown', (e) => {
  if (e.clientX > x && e.clientX < x + size && e.clientY > y && e.clientY < y + size) {
    score += 10; playing = true; hud.setScore(score); sound.clear(1, 1); haptic('medium');
    fx.burst(x + size / 2, y + size / 2, theme().color, size); fx.text('+10', x + size / 2, y, 'score', theme().color); move();
  }
});
(function frame(now) {
  fx.update(Math.min(48, now - last)); last = now;
  ctx.fillStyle = theme().bg; ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.drawImage(sprite, x, y, size, size); fx.drawParticles(ctx); fx.drawTexts(ctx, size);
  requestAnimationFrame(frame);
})(last);
document.getElementById('splash')?.remove();
ui.showHome({ title: 'demo', colors: ['#ff4f6d', '#ffd23f', '#22c7ee', '#3ddc84'], best: save.data.best, hasSaved: false,
  onPlay: () => {}, onContinue: () => {}, onShop: () => ui.showShop({ onClose: () => {}, onTheme: () => resize(), refresh: () => hud.refresh() }),
  onSettings: () => ui.showSettings({ onClose: () => {} }) });
ads.init();   // AdMob + age flags (waits for the age signal)
smokeReport({ ads }); // release-smoke build only (CL_SMOKE=1): logcat "CL_SMOKE ads=admob"
store.init(); // RevenueCat on device, mock in the browser
updater.check();
if (location.search.includes('debug')) window.__kit = { save, ui, hud, updater, review };

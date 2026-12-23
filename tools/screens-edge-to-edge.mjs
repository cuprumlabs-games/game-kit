#!/usr/bin/env node
/**
 * Safe-area check + screenshots of the game-kit UI with simulated Android system bars
 * (status bar with a display cutout, gesture or 3-button navigation, landscape cutout).
 * Not an emulator: insets are fed through --cl-inset-* (the same variables the CSS uses), and the
 * bars are drawn on top. Fails (exit 1) when anything clickable overlaps a bar.
 *
 *   node tools/screens-edge-to-edge.mjs [--out docs/screens] [--playwright /path/to/node_modules/playwright]
 *
 * Needs Playwright with Chromium (e.g. from a game repo: --playwright ../hexpile/node_modules/playwright).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const require = createRequire(import.meta.url);

/** CSS px, like a Pixel-class phone at 2.625 dpr. */
export const PROFILES = [
  { id: 'gestures-cutout', label: 'Gesty + wcięcie (punch-hole)', w: 412, h: 915, insets: { top: 52, right: 0, bottom: 24, left: 0 }, nav: 'gesture', cutout: 'top' },
  { id: '3button-notch', label: '3 przyciski + notch', w: 412, h: 915, insets: { top: 48, right: 0, bottom: 48, left: 0 }, nav: 'buttons', cutout: 'notch' },
  { id: 'landscape-3button', label: 'Poziomo: wcięcie z lewej, 3 przyciski z prawej', w: 915, h: 412, insets: { top: 24, right: 48, bottom: 0, left: 52 }, nav: 'buttons-right', cutout: 'left' }
];

const SCENES = ['home', 'shop', 'settings', 'hud'];

function drawBars(p) {
  const { w, h, insets: i, nav, cutout } = p;
  return `(() => {
    const root = document.documentElement;
    const s = ${JSON.stringify(i)};
    for (const k of Object.keys(s)) root.style.setProperty('--cl-inset-' + k, s[k] + 'px');
    const bar = document.createElement('div');
    bar.id = 'sim-bars';
    bar.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font:600 13px system-ui;color:#fff';
    const box = (css, html = '') => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;' + css; d.innerHTML = html; bar.append(d); return d; };
    const tint = 'background:repeating-linear-gradient(45deg,rgba(255,64,96,.28) 0 6px,rgba(255,64,96,.12) 6px 12px);outline:1px dashed rgba(255,90,120,.9)';
    if (s.top) box('left:0;right:0;top:0;height:' + s.top + 'px;' + tint + ';display:flex;align-items:center;justify-content:space-between;padding:0 18px 0 ' + (s.left + 18) + 'px', '<span>12:30</span><span>▾ ◢ ▮</span>');
    if ('${cutout}' === 'top') box('left:calc(50% - 13px);top:' + (s.top / 2 - 13) + 'px;width:26px;height:26px;border-radius:50%;background:#000');
    if ('${cutout}' === 'notch') box('left:calc(50% - 80px);top:0;width:160px;height:' + (s.top - 6) + 'px;border-radius:0 0 22px 22px;background:#000');
    if ('${cutout}' === 'left') box('left:0;top:calc(50% - 13px);width:' + (s.left - 14) + 'px;height:26px;border-radius:0 13px 13px 0;background:#000');
    if (s.left) box('left:0;top:0;bottom:0;width:' + s.left + 'px;' + tint);
    if (s.right) box('right:0;top:0;bottom:0;width:' + s.right + 'px;' + tint + ';display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;font-size:18px', '<span>◁</span><span>○</span><span>▢</span>');
    if (s.bottom && '${nav}' === 'gesture') box('left:0;right:0;bottom:0;height:' + s.bottom + 'px;' + tint + ';display:grid;place-items:center', '<i style="display:block;width:108px;height:4px;border-radius:2px;background:#fff"></i>');
    if (s.bottom && '${nav}' === 'buttons') box('left:0;right:0;bottom:0;height:' + s.bottom + 'px;' + tint + ';display:flex;align-items:center;justify-content:space-evenly;font-size:18px', '<span>◁</span><span>○</span><span>▢</span>');
    document.body.append(bar);
  })()`;
}

/** Returns clickable elements whose rect overlaps an inset zone. */
function findViolations(p) {
  return `(() => {
    const s = ${JSON.stringify(p.insets)}; const W = innerWidth, H = innerHeight;
    const zones = [
      s.top && { name: 'top', x: 0, y: 0, w: W, h: s.top },
      s.bottom && { name: 'bottom', x: 0, y: H - s.bottom, w: W, h: s.bottom },
      s.left && { name: 'left', x: 0, y: 0, w: s.left, h: H },
      s.right && { name: 'right', x: W - s.right, y: 0, w: s.right, h: H }
    ].filter(Boolean);
    const out = [];
    for (const el of document.querySelectorAll('button, a, select, input, textarea, summary, [role=button], .switch, .pill')) {
      if (el.closest('#sim-bars')) continue;
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
      // inside a scroll container only the visible part counts
      let top = r.top, bottom = r.bottom;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowY;
        if (o === 'auto' || o === 'scroll' || o === 'hidden') { const pr = p.getBoundingClientRect(); top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
      }
      if (bottom <= top) continue;
      for (const z of zones) {
        if (r.left < z.x + z.w - 0.5 && r.right > z.x + 0.5 && top < z.y + z.h - 0.5 && bottom > z.y + 0.5) {
          out.push(z.name + ': ' + (el.className || el.tagName) + ' "' + (el.textContent || '').trim().slice(0, 24) + '"');
        }
      }
    }
    return out;
  })()`;
}

async function scene(page, name) {
  await page.evaluate(() => document.querySelectorAll('.overlay').forEach((o) => o.remove()));
  const { ui, hud } = await page.evaluate(() => ({ ui: !!window.__kit?.ui, hud: !!window.__kit?.hud }));
  if (!ui || !hud) throw new Error('example did not expose window.__kit (open with ?debug)');
  if (name === 'home') {
    await page.reload();
    await page.waitForSelector('.card.home');
  } else if (name === 'shop') {
    await page.evaluate(() => window.__kit.ui.showShop({ onClose: () => {} }));
    await page.waitForSelector('.card.shop');
  } else if (name === 'settings') {
    await page.evaluate(() => window.__kit.ui.showSettings({ onClose: () => {} }));
    await page.waitForSelector('.set-row');
  } else if (name === 'hud') {
    await page.evaluate(() => { window.__kit.hud.setScore(120); window.__kit.ui.toast('Odblokowano motyw!'); });
    await page.evaluate(() => { const t = document.createElement('div'); t.className = 'toast top in'; t.textContent = 'Nowy rekord!'; document.body.append(t); });
  }
  await page.waitForTimeout(450);
}

export async function run(argv = process.argv.slice(2)) {
  const arg = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
  const outDir = resolve(arg('--out', join(ROOT, 'docs', 'screens')));
  const pwPath = arg('--playwright', process.env.PLAYWRIGHT_PATH || 'playwright');
  const { chromium } = require(pwPath.startsWith('.') || pwPath.startsWith('/') ? resolve(pwPath) : pwPath);

  const example = join(ROOT, 'examples', 'minimal');
  execFileSync(process.execPath, [join(ROOT, 'tools', 'build.js')], { cwd: example, stdio: 'inherit' });
  // http, not file:// (localStorage is blocked on file:// in Chromium)
  const server = createServer((req, res) => {
    const file = join(example, 'dist', 'index.html');
    if (!existsSync(file) || !req.url.startsWith('/index.html')) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/index.html?debug`;
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const problems = [];
  try {
    for (const p of PROFILES) {
      const ctx = await browser.newContext({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, locale: 'pl-PL' });
      await ctx.addInitScript(() => { localStorage.setItem('gk-demo.v1', JSON.stringify({ coins: 420, settings: { lang: 'pl' } })); });
      const page = await ctx.newPage();
      await page.goto(url);
      await page.waitForSelector('.card.home');
      for (const s of SCENES) {
        await scene(page, s);
        await page.evaluate(drawBars(p));
        const bad = await page.evaluate(findViolations(p));
        for (const b of bad) problems.push(`${p.id}/${s}: ${b}`);
        const file = join(outDir, `${p.id}-${s}.png`);
        await page.screenshot({ path: file });
        await page.evaluate(() => document.getElementById('sim-bars')?.remove());
        console.log(`${bad.length ? '✖' : '✔'} ${p.id}/${s} → ${file}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (problems.length) {
    console.error(`\nClickable elements under system bars:\n${problems.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('\nNo clickable element overlaps a system bar.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().catch((e) => { console.error(e); process.exit(1); });
}

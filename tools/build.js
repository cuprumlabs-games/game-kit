/**
 * Builds dist/index.html — one self-contained file (JS, CSS and fonts
 * inlined). Capacitor ships dist/ as the app; the same file works as a
 * web preview.  node tools/build.js [--watch]
 */
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { hasViewportFitCover } from '../src/insets.js';

const watch = process.argv.includes('--watch');
// App version: VERSION_NAME from CI (1.0.<run> / tag), else the game's package.json.
const pkgVersion = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')).version : '';
const appVersion = process.env.VERSION_NAME || pkgVersion || '0.0.0';
// CL_SMOKE=1: release-smoke build for the emulator test (game-kit/smoke prints the ads state to
// logcat). Never combined with live ads; release builds leave it unset, so smokeReport() is a no-op.
const smoke = process.env.CL_SMOKE === '1' || process.env.CL_SMOKE === 'true';
if (smoke && process.env.ADS_TESTING === 'false') {
  console.error('CL_SMOKE=1 cannot be combined with ADS_TESTING=false (smoke builds use Google test ads only)');
  process.exit(1);
}
if (smoke) console.log('smoke build: game-kit/smoke reports CL_SMOKE lines');
mkdirSync('dist', { recursive: true });

let warnedViewport = false;
const inline = {
  name: 'inline-html',
  setup(build) {
    build.onEnd((res) => {
      if (res.errors.length) return;
      const js = res.outputFiles.find((f) => f.path.endsWith('.js')).text;
      const css = res.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '';
      const html = readFileSync('index.html', 'utf8')
        .replace('<!--STYLE-->', () => `<style>${css}</style>`)
        .replace('<!--SCRIPT-->', () => `<script>${js.replace(/<\/script/g, '<\\/script')}</script>`);
      if (!warnedViewport && !hasViewportFitCover(html)) {
        warnedViewport = true;
        console.warn('! index.html: viewport meta tag without viewport-fit=cover, safe-area insets (edge-to-edge) will be 0. Run game-kit/tools/install-edge-to-edge.mjs');
      }
      // marker for tools/smoke-prepare.mjs: this dist/ comes from a CL_SMOKE=1 build
      const out = smoke ? html.replace(/<head>/i, '<head>\n<meta name="cl-smoke" content="1">') : html;
      writeFileSync('dist/index.html', out);
      console.log(`dist/index.html  ${(out.length / 1024).toFixed(0)} KB`);
    });
  }
};

const ctx = await esbuild.context({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: !watch,
  format: 'iife',
  target: ['chrome90', 'safari15'],
  outdir: 'dist/.tmp',
  write: false,
  loader: { '.woff2': 'dataurl' },
  // ADS_TESTING=false only for release builds (see .github/workflows/android.yml)
  define: {
    __ADS_TESTING__: process.env.ADS_TESTING === 'false' ? 'false' : 'true',
    __APP_VERSION__: JSON.stringify(appVersion),
    __CL_SMOKE__: smoke ? 'true' : 'false'
  },
  plugins: [inline]
});
if (watch) { await ctx.watch(); console.log('watching…'); } else { await ctx.rebuild(); await ctx.dispose(); }

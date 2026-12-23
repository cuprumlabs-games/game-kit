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
      writeFileSync('dist/index.html', html);
      console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB`);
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
    __APP_VERSION__: JSON.stringify(appVersion)
  },
  plugins: [inline]
});
if (watch) { await ctx.watch(); console.log('watching…'); } else { await ctx.rebuild(); await ctx.dispose(); }

/**
 * Builds dist/index.html — one self-contained file (JS, CSS and fonts
 * inlined). Capacitor ships dist/ as the app; the same file works as a
 * web preview.  node tools/build.js [--watch]
 */
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Resolves the app version from VERSION_NAME env var or package.json. */
export function resolveAppVersion({ env = process.env, readFile = readFileSync, pkgPath = 'package.json' } = {}) {
  const fromEnv = String(env?.VERSION_NAME || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const pkg = JSON.parse(readFile(pkgPath, 'utf8'));
    return String(pkg?.version || '').trim();
  } catch {
    return '';
  }
}

export async function runBuild({ watch = process.argv.includes('--watch') } = {}) {
  const esbuild = await import('esbuild');
  mkdirSync('dist', { recursive: true });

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
      __APP_VERSION__: JSON.stringify(resolveAppVersion())
    },
    plugins: [inline]
  });
  if (watch) { await ctx.watch(); console.log('watching…'); } else { await ctx.rebuild(); await ctx.dispose(); }
}

let isMain = false;
try {
  isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
} catch {
  isMain = false;
}
if (isMain) await runBuild();

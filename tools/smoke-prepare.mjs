#!/usr/bin/env node
/**
 * Prepares the Android project for the release-smoke emulator test (CI job `release-smoke` only,
 * run after `CL_SMOKE=1 npm run build` and `npx cap sync android`, before `assembleRelease`).
 *
 *   node node_modules/game-kit/tools/smoke-prepare.mjs [--config <capacitor.config.json>] [--dist <index.html>]
 *
 * - Capacitor hides WebView console.log in release builds (loggingBehavior "debug" = debuggable
 *   builds only), so `CL_SMOKE ads=…` would never reach logcat. This sets
 *   android.loggingBehavior = "production" in the COPY under android/app/src/main/assets that
 *   `cap sync` wrote. The game's capacitor.config and the release AAB stay untouched.
 * - Checks that dist/index.html is a CL_SMOKE=1 build (meta cl-smoke from tools/build.js) and contains
 *   the CL_SMOKE report (smokeReport from game-kit/smoke wired in the game).
 * Prints the appId (the package the smoke script launches).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_CONFIG = 'android/app/src/main/assets/capacitor.config.json';
export const DEFAULT_DIST = 'dist/index.html';
/** Written into <head> by tools/build.js for CL_SMOKE=1 builds. */
export const SMOKE_META = '<meta name="cl-smoke" content="1">';

export function prepareSmoke({ config = DEFAULT_CONFIG, dist = DEFAULT_DIST } = {}) {
  if (!existsSync(config)) throw new Error(`${config} not found: run "npx cap sync android" first`);
  if (!existsSync(dist)) throw new Error(`${dist} not found: run "CL_SMOKE=1 npm run build" first`);
  const html = readFileSync(dist, 'utf8');
  if (!html.includes(SMOKE_META)) {
    throw new Error(`${dist} is not a smoke build: build with CL_SMOKE=1 and game-kit tools/build.js (>= 1.10.0)`);
  }
  if (!html.replace(SMOKE_META, '').includes('CL_SMOKE')) {
    throw new Error(`${dist} has no CL_SMOKE report: call smokeReport({ ads }) from game-kit/smoke`);
  }
  const json = JSON.parse(readFileSync(config, 'utf8'));
  if (!json.appId) throw new Error(`${config} has no appId`);
  json.android = { ...(json.android || {}), loggingBehavior: 'production' };
  writeFileSync(config, `${JSON.stringify(json, null, 2)}\n`);
  return { appId: json.appId };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const { appId } = prepareSmoke({ config: arg('--config', DEFAULT_CONFIG), dist: arg('--dist', DEFAULT_DIST) });
    console.log(`smoke-prepare: console logging on for ${appId}`);
  } catch (e) {
    console.error(`smoke-prepare: ${e.message}`);
    process.exit(1);
  }
}

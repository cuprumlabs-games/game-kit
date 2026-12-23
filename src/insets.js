/**
 * Safe-area insets (edge-to-edge, Android 15+ / notch / gesture or 3-button navigation).
 *
 * The CSS in `game-kit/styles.css` defines `--cl-inset-top/right/bottom/left` as the larger of
 * `env(safe-area-inset-*)` and the `--safe-area-inset-*` values that Capacitor 8 (SystemBars,
 * built from WindowInsetsCompat) injects for WebView < 140. This module reads those values in JS
 * (canvas layout, tutorial bubble) and lets a game or a test override them.
 */

export const INSET_SIDES = Object.freeze(['top', 'right', 'bottom', 'left']);
export const INSET_VARS = Object.freeze({
  top: '--cl-inset-top',
  right: '--cl-inset-right',
  bottom: '--cl-inset-bottom',
  left: '--cl-inset-left'
});

const ZERO = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

function px(value) {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Current insets in CSS px: `{ top, right, bottom, left }`. Uses a hidden probe whose padding is
 * `var(--cl-inset-*)`, so it sees exactly what the CSS sees. Without a DOM (node tests) → zeros.
 * Falls back to plain `env()` when the page does not load game-kit/styles.css.
 */
export function readSafeInsets(doc = globalThis.document) {
  const win = doc?.defaultView || globalThis.window;
  if (!doc?.createElement || !doc.body || typeof win?.getComputedStyle !== 'function') return { ...ZERO };
  const probe = doc.createElement('div');
  const side = (s) => `var(${INSET_VARS[s]}, env(safe-area-inset-${s}, 0px))`;
  probe.style.cssText = [
    'position:fixed', 'left:0', 'top:0', 'width:0', 'height:0', 'visibility:hidden', 'pointer-events:none',
    `padding:${side('top')} ${side('right')} ${side('bottom')} ${side('left')}`
  ].join(';');
  doc.body.appendChild(probe);
  try {
    const cs = win.getComputedStyle(probe);
    return {
      top: px(cs.paddingTop),
      right: px(cs.paddingRight),
      bottom: px(cs.paddingBottom),
      left: px(cs.paddingLeft)
    };
  } catch {
    return { ...ZERO };
  } finally {
    probe.remove?.();
  }
}

/**
 * Overrides `--cl-inset-*` on `<html>` (numbers are px). Use it for screenshots/tests, or to feed
 * insets from a custom native bridge. Sides that are missing are left as they are; `null` removes
 * the override for that side (back to env() / Capacitor values).
 */
export function setSafeInsets(insets = {}, root = globalThis.document?.documentElement) {
  if (!root?.style || !insets || typeof insets !== 'object') return false;
  for (const s of INSET_SIDES) {
    if (!(s in insets)) continue;
    const v = insets[s];
    if (v == null) root.style.removeProperty?.(INSET_VARS[s]);
    else if (typeof v === 'number') {
      if (Number.isFinite(v)) root.style.setProperty(INSET_VARS[s], `${Math.max(0, v)}px`);
    } else {
      root.style.setProperty(INSET_VARS[s], String(v));
    }
  }
  return true;
}

/** Removes every `--cl-inset-*` override. */
export function clearSafeInsets(root = globalThis.document?.documentElement) {
  return setSafeInsets({ top: null, right: null, bottom: null, left: null }, root);
}

const VIEWPORT_META_RE = /<meta\b[^>]*\bname\s*=\s*(?:["']viewport["']|viewport(?=[\s/>]))[^>]*>/gi;

/** True when the viewport meta tag of `doc` (or an HTML string) has `viewport-fit=cover`. */
export function hasViewportFitCover(docOrHtml = globalThis.document) {
  if (typeof docOrHtml === 'string') {
    const tags = docOrHtml.match(VIEWPORT_META_RE) || [];
    return /viewport-fit\s*=\s*cover/i.test(tags[tags.length - 1] || '');
  }
  const metas = docOrHtml?.querySelectorAll?.('meta[name=viewport]');
  if (!metas?.length) return false;
  return /viewport-fit\s*=\s*cover/i.test(metas[metas.length - 1].content || '');
}

export const DEFAULT_VIEWPORT = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';

/**
 * Adds `viewport-fit=cover` to the viewport meta tag in an HTML string (or inserts the whole tag
 * after <head>). Returns `{ html, changed }`. Used by tools/install-edge-to-edge.mjs.
 */
export function patchViewportMeta(html) {
  const tags = html.match(VIEWPORT_META_RE);
  if (!tags) {
    const head = /<head\b[^>]*>/i.exec(html);
    if (!head) throw new Error('index.html: no <head> and no viewport meta tag');
    const at = head.index + head[0].length;
    return { html: `${html.slice(0, at)}\n<meta name="viewport" content="${DEFAULT_VIEWPORT}">${html.slice(at)}`, changed: true };
  }
  const last = tags[tags.length - 1];
  if (/viewport-fit\s*=\s*cover/i.test(last)) return { html, changed: false };
  const fixed = last.replace(/\bcontent\s*=\s*(?:(["'])(.*?)\1|([^\s"'>]+))/i, (all, q, quoted, unquoted) => {
    const quote = q || '"';
    const content = quoted ?? unquoted ?? '';
    const parts = content.split(',').map((p) => p.trim()).filter((p) => p && !/^viewport-fit\s*=/i.test(p));
    parts.push('viewport-fit=cover');
    return `content=${quote}${parts.join(',')}${quote}`;
  });
  if (fixed === last) throw new Error('index.html: viewport meta tag has no content attribute');
  const idx = html.lastIndexOf(last);
  return { html: html.slice(0, idx) + fixed + html.slice(idx + last.length), changed: true };
}

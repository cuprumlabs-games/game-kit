/**
 * Interactive spotlight / coach-mark overlay and multi-step tutorial runner.
 *
 *   const coach = createCoachMark({ root: layer });
 *   coach.show({ rect: { x: 20, y: 120, w: 120, h: 60 }, text: 'Tap here!', step: 1, total: 3 });
 *   coach.updateRect(newRect); // e.g. on scroll
 *
 *   const tour = showTutorial(steps, { root: layer, save, i18n });
 *   tour.next(); // or resolve step.waitFor()
 */

import { KIT_STRINGS } from './strings.js';
import { matchLang, KIT_LANGS } from './i18n.js';
import { readSafeInsets } from './insets.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function resolveDefaultSkipLabel(i18n, t) {
  if (typeof t === 'function') {
    const val = t('tutorial.skip');
    if (val && val !== 'tutorial.skip') return val;
  }
  if (typeof i18n?.t === 'function') {
    const val = i18n.t('tutorial.skip');
    if (val && val !== 'tutorial.skip') return val;
  }
  const lang = String(
    i18n?.lang ||
    globalThis.document?.documentElement?.lang ||
    globalThis.navigator?.language ||
    'pl'
  ).toLowerCase();
  return KIT_STRINGS[matchLang(lang, KIT_LANGS, 'pl')]['tutorial.skip'];
}

function prefersReducedMotion() {
  try {
    return Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function viewportSize() {
  return {
    vw: globalThis.window?.innerWidth || globalThis.innerWidth || 360,
    vh: globalThis.window?.innerHeight || globalThis.innerHeight || 640
  };
}

function createNode(doc, tag, attrs = {}, ...kids) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c != null && c !== false) el.append(c.nodeType ? c : doc.createTextNode(c));
  }
  return el;
}

function makeHandSvg(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag));
  const svg = mk('svg');
  svg.setAttribute('viewBox', '0 0 48 56');
  svg.setAttribute('width', '40');
  svg.setAttribute('height', '46');
  svg.setAttribute('aria-hidden', 'true');

  const body = mk('path');
  body.setAttribute(
    'd',
    'M16 4c-2.5 0-4.5 2-4.5 4.5V25l-3.4-2.8c-1.9-1.5-4.7-1.1-6 .9-1.2 1.8-.8 4.2.9 5.6l10.6 9.6c2.5 2.2 5.7 3.5 9.1 3.5h5.8c6.6 0 12-5.4 12-12V22c0-2.2-1.8-4-4-4-1 0-1.9.4-2.6 1-.5-1.7-2.1-3-4-3-1.1 0-2.1.4-2.8 1.1-.6-1.8-2.3-3.1-4.3-3.1-.9 0-1.8.3-2.5.8V8.5C20.5 6 18.5 4 16 4z'
  );
  body.setAttribute('fill', '#ffffff');
  body.setAttribute('stroke', '#1d1640');
  body.setAttribute('stroke-width', '3');
  body.setAttribute('stroke-linejoin', 'round');

  const cuff = mk('rect');
  cuff.setAttribute('x', '16');
  cuff.setAttribute('y', '42');
  cuff.setAttribute('width', '20');
  cuff.setAttribute('height', '9');
  cuff.setAttribute('rx', '4');
  cuff.setAttribute('fill', '#ffd23f');
  cuff.setAttribute('stroke', '#1d1640');
  cuff.setAttribute('stroke-width', '2.8');

  svg.append(body, cuff);
  return svg;
}

function setCssVar(node, name, value) {
  if (typeof node.style.setProperty === 'function') node.style.setProperty(name, value);
  else node.style[name] = value;
}

function applyBox(node, r) {
  node.style.left = `${Math.round(r.x)}px`;
  node.style.top = `${Math.round(r.y)}px`;
  node.style.width = `${Math.round(Math.max(0, r.w))}px`;
  node.style.height = `${Math.round(Math.max(0, r.h))}px`;
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

/**
 * Compute speech-bubble coordinates `{ x, y, placement }` in the roomiest free area
 * around `hole` without overlapping `hole` or `avoidRects`.
 */
export function computeBubblePosition({
  hole,
  viewportWidth = 360,
  viewportHeight = 640,
  bubbleWidth = 320,
  bubbleHeight = 110,
  edge = 12,
  gap = 14,
  safeTop = 12,
  safeBottom = 12,
  safeLeft = 0,
  safeRight = 0,
  avoidRects = []
} = {}) {
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);
  const sl = Math.max(0, safeLeft);
  const sr = Math.max(0, safeRight);
  const bw = Math.min(bubbleWidth, Math.max(120, vw - edge * 2 - sl - sr));
  const bh = Math.min(bubbleHeight, Math.max(60, vh - safeTop - safeBottom));
  const minY = Math.max(edge, safeTop);
  const maxY = Math.max(minY, vh - Math.max(edge, safeBottom) - bh);
  const minX = edge + sl;
  const maxX = Math.max(minX, vw - edge - sr - bw);

  const h0 = normalizeRect(hole);
  if (!h0 || h0.w <= 0 || h0.h <= 0) {
    return {
      x: Math.round(clamp((vw - bw) / 2, minX, maxX)),
      y: Math.round(clamp((vh - bh) / 2, minY, maxY)),
      placement: 'center'
    };
  }

  const hx = clamp(h0.x, 0, vw);
  const hy = clamp(h0.y, 0, vh);
  const hr = clamp(h0.x + Math.max(0, h0.w), 0, vw);
  const hb = clamp(h0.y + Math.max(0, h0.h), 0, vh);
  const cx = (hx + hr) / 2;
  const cy = (hy + hb) / 2;

  const rawCandidates = [
    { placement: 'below', x: clamp(cx - bw / 2, minX, maxX), y: hb + gap, fits: hb + gap <= maxY },
    { placement: 'above', x: clamp(cx - bw / 2, minX, maxX), y: hy - gap - bh, fits: hy - gap - bh >= minY },
    { placement: 'right', x: hr + gap, y: clamp(cy - bh / 2, minY, maxY), fits: hr + gap <= maxX },
    { placement: 'left', x: hx - gap - bw, y: clamp(cy - bh / 2, minY, maxY), fits: hx - gap - bw >= minX }
  ];

  const obstacles = [
    { x: hx, y: hy, w: hr - hx, h: hb - hy },
    ...avoidRects.map(normalizeRect).filter(Boolean)
  ];
  const scored = rawCandidates.map((cand) => {
    const x = clamp(cand.x, minX, maxX);
    const y = clamp(cand.y, minY, maxY);
    const box = { x, y, w: bw, h: bh };
    const overlap = obstacles.reduce((sum, obs) => sum + overlapArea(box, obs), 0);
    return { ...cand, x, y, overlap };
  });

  const clean = scored.find((c) => c.fits && c.overlap === 0);
  if (clean) return { x: Math.round(clean.x), y: Math.round(clean.y), placement: clean.placement };

  const zeroOverlap = scored.find((c) => c.overlap === 0);
  if (zeroOverlap) return { x: Math.round(zeroOverlap.x), y: Math.round(zeroOverlap.y), placement: zeroOverlap.placement };

  scored.sort((a, b) => a.overlap - b.overlap || Number(b.fits) - Number(a.fits));
  const best = scored[0];
  return { x: Math.round(best.x), y: Math.round(best.y), placement: best.placement };
}

function normalizeRect(r) {
  if (!r) return null;
  const w = Number(r.w ?? r.width ?? 0);
  const h = Number(r.h ?? r.height ?? 0);
  if (!(w > 0 && h > 0)) return null;
  return {
    x: Number(r.x ?? r.left ?? 0),
    y: Number(r.y ?? r.top ?? 0),
    w,
    h,
    radius: r.radius
  };
}

let coachTextIdCounter = 0;

function evalMaybe(fnOrVal, ctx) {
  return typeof fnOrVal === 'function' ? fnOrVal(ctx) : fnOrVal;
}

function safeCall(fn, ...args) {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch { /* ignore user callback errors so the tutorial never hangs */ }
}

/**
 * Create a reusable spotlight coach-mark overlay inside `root` (defaults to `document.body`).
 * Accepts either `createCoachMark({ root, i18n, t, skipLabel, ... })` or `createCoachMark(rootElement)`.
 */
export function createCoachMark(options = {}) {
  const opts = options?.nodeType ? { root: options } : (options || {});
  const defaultSkip = opts.skipLabel || resolveDefaultSkipLabel(opts.i18n, opts.t);
  const defaultEdge = opts.edge ?? 12;
  const defaultGap = opts.gap ?? 14;
  // Without explicit safeTop/safeBottom the bubble keeps 12 px clear of the system bars
  // (edge-to-edge: status bar / cutout on top, gesture or 3-button navigation at the bottom).
  const readInsets = typeof opts.readInsets === 'function' ? opts.readInsets : readSafeInsets;

  let rootEl = null;
  let backdropEl = null;
  let masks = null;
  let ringEl = null;
  let targetEl = null;
  let handEl = null;
  let bubbleEl = null;
  let headEl = null;
  let stepEl = null;
  let skipBtn = null;
  let textEl = null;

  let currentSpec = null;
  let rectOverride = null;
  let specOverride = null;
  let onSkipCb = null;
  let onOutsideTapCb = null;
  let nudgeTimer = null;
  let hideTimer = null;
  let hidingNode = null;
  let lastLayoutKey = '';
  let listening = false;

  function resolveRoot() {
    return opts.root || globalThis.document?.body || null;
  }

  function nudge() {
    if (!rootEl) return;
    clearTimeout(nudgeTimer);
    rootEl.classList.remove('nudge');
    void rootEl.offsetWidth;
    rootEl.classList.add('nudge');
    if (!prefersReducedMotion()) {
      nudgeTimer = setTimeout(() => rootEl?.classList.remove('nudge'), 450);
      nudgeTimer?.unref?.();
    }
  }

  function onMaskPointerDown(e) {
    e.stopPropagation?.();
    e.preventDefault?.();
    nudge();
    onOutsideTapCb?.();
  }

  function onWindowReflow() {
    if (rootEl && currentSpec) layout();
  }

  function attachListeners() {
    if (listening) return;
    listening = true;
    globalThis.window?.addEventListener?.('resize', onWindowReflow, { passive: true });
    globalThis.window?.addEventListener?.('scroll', onWindowReflow, { passive: true });
  }

  function detachListeners() {
    if (!listening) return;
    listening = false;
    globalThis.window?.removeEventListener?.('resize', onWindowReflow);
    globalThis.window?.removeEventListener?.('scroll', onWindowReflow);
  }

  function ensureMounted() {
    clearTimeout(hideTimer);
    hideTimer = null;
    if (hidingNode) {
      hidingNode.remove();
      hidingNode = null;
    }
    if (rootEl) {
      rootEl.classList.remove('out', 'hidden');
      rootEl.classList.toggle('reduced-motion', prefersReducedMotion());
      return true;
    }

    const doc = globalThis.document;
    const host = resolveRoot();
    if (!doc || !host) return false;

    const mkMask = (side) => createNode(doc, 'div', {
      class: `gk-coach-mask gk-coach-mask-${side}`,
      onpointerdown: onMaskPointerDown,
      onclick: (e) => { e.stopPropagation?.(); }
    });

    backdropEl = createNode(doc, 'div', { class: 'gk-coach-backdrop hidden' });
    masks = {
      top: mkMask('top'),
      bottom: mkMask('bottom'),
      left: mkMask('left'),
      right: mkMask('right')
    };
    ringEl = createNode(doc, 'div', { class: 'gk-coach-ring' });
    targetEl = createNode(doc, 'div', { class: 'gk-coach-target hidden' });
    handEl = createNode(
      doc,
      'div',
      { class: 'gk-coach-hand hidden', 'aria-hidden': 'true' },
      createNode(doc, 'span', { class: 'gk-coach-ripple' }),
      makeHandSvg(doc)
    );

    stepEl = createNode(doc, 'span', { class: 'gk-coach-step hidden' });
    skipBtn = createNode(doc, 'button', {
      class: 'gk-coach-skip',
      type: 'button',
      onclick: (e) => {
        e?.stopPropagation?.();
        const shownSpec = currentSpec;
        const cb = onSkipCb || opts.onSkip;
        cb?.();
        // Standalone coach mark (or a callback that does not hide): close itself so
        // the overlay never stays stuck on screen.
        if (rootEl && currentSpec === shownSpec) hide();
      }
    });
    headEl = createNode(doc, 'div', { class: 'gk-coach-head' }, stepEl, skipBtn);
    coachTextIdCounter += 1;
    const textId = `gk-coach-text-${coachTextIdCounter}`;
    textEl = createNode(doc, 'p', { class: 'gk-coach-text', id: textId });
    bubbleEl = createNode(
      doc,
      'div',
      {
        class: 'gk-coach-bubble',
        role: 'dialog',
        'aria-live': 'polite',
        'aria-describedby': textId
      },
      headEl,
      textEl
    );

    rootEl = createNode(
      doc,
      'div',
      { class: `gk-coach${prefersReducedMotion() ? ' reduced-motion' : ''}` },
      backdropEl,
      masks.top,
      masks.bottom,
      masks.left,
      masks.right,
      ringEl,
      targetEl,
      handEl,
      bubbleEl
    );

    host.append(rootEl);
    const raf = globalThis.requestAnimationFrame || ((fn) => fn());
    raf(() => rootEl?.classList.add('in'));
    return true;
  }

  function resolveLayoutSpec() {
    if (!currentSpec) return null;
    if (specOverride) return specOverride;
    const rawLayout = evalMaybe(currentSpec.getLayout);
    const rawHole = rectOverride ?? rawLayout?.hole ?? rawLayout?.rect ?? evalMaybe(currentSpec.rect ?? currentSpec.hole);
    const rawTarget = rawLayout?.target ?? evalMaybe(currentSpec.target);
    const rawHand = rawLayout?.hand !== undefined ? rawLayout.hand : evalMaybe(currentSpec.hand);
    return {
      hole: normalizeRect(rawHole),
      target: normalizeRect(rawTarget),
      hand: rawHand
    };
  }

  function layoutHand(spec, hole, target, vw, vh) {
    const handSpec = spec.hand;
    if (handSpec === false || handSpec === null) {
      handEl.classList.add('hidden');
      handEl.classList.remove('tap', 'drag');
      return;
    }

    const anchorRect = target || hole;
    let mode = null;
    let fromX;
    let fromY;
    let toX;
    let toY;

    if (handSpec && typeof handSpec === 'object' && (handSpec.mode === 'drag' || (handSpec.from && handSpec.to))) {
      mode = 'drag';
      fromX = Number(handSpec.from?.x ?? 0);
      fromY = Number(handSpec.from?.y ?? 0);
      toX = Number(handSpec.to?.x ?? fromX);
      toY = Number(handSpec.to?.y ?? fromY);
    } else if (handSpec && typeof handSpec === 'object' && handSpec.x != null && handSpec.y != null) {
      mode = 'tap';
      fromX = Number(handSpec.x);
      fromY = Number(handSpec.y);
    } else if ((handSpec === undefined || handSpec === true || handSpec === 'tap' || handSpec?.mode === 'tap') && anchorRect) {
      mode = 'tap';
      fromX = anchorRect.x + anchorRect.w / 2;
      fromY = anchorRect.y + anchorRect.h / 2;
    }

    if (!mode) {
      handEl.classList.add('hidden');
      handEl.classList.remove('tap', 'drag');
      return;
    }

    handEl.classList.remove('hidden', 'tap', 'drag');
    if (mode === 'drag') {
      const dx = toX - fromX;
      const dy = toY - fromY;
      handEl.style.left = `${Math.round(fromX - 13)}px`;
      handEl.style.top = `${Math.round(fromY - 3)}px`;
      setCssVar(handEl, '--dx', `${Math.round(dx)}px`);
      setCssVar(handEl, '--dy', `${Math.round(dy)}px`);
      handEl.classList.add('drag');
    } else {
      const px = clamp(fromX, 16, Math.max(16, vw - 28));
      const py = clamp(fromY, 8, Math.max(8, vh - 44));
      handEl.style.left = `${Math.round(px - 13)}px`;
      handEl.style.top = `${Math.round(py - 3)}px`;
      handEl.classList.add('tap');
    }
  }

  function layout() {
    if (!rootEl || !currentSpec) return;
    const spec = resolveLayoutSpec();
    if (!spec) return;

    const { vw, vh } = viewportSize();
    const hole = spec.hole ? {
      x: clamp(spec.hole.x, 0, vw),
      y: clamp(spec.hole.y, 0, vh),
      w: Math.max(0, spec.hole.w),
      h: Math.max(0, spec.hole.h),
      radius: spec.hole.radius ?? 16
    } : null;

    const target = spec.target;
    const rawAvoid = evalMaybe(currentSpec.avoidRects);
    const avoid = (Array.isArray(rawAvoid) ? rawAvoid : []).map(normalizeRect).filter(Boolean);
    const key = JSON.stringify([hole, target, spec.hand, avoid, vw, vh]);
    if (key === lastLayoutKey) return;
    lastLayoutKey = key;

    if (hole && hole.w > 0 && hole.h > 0) {
      const right = clamp(hole.x + hole.w, 0, vw);
      const bottom = clamp(hole.y + hole.h, 0, vh);
      backdropEl.classList.add('hidden');
      ringEl.classList.remove('hidden');
      applyBox(ringEl, { x: hole.x, y: hole.y, w: right - hole.x, h: bottom - hole.y });
      ringEl.style.borderRadius = `${hole.radius}px`;

      applyBox(masks.top, { x: 0, y: 0, w: vw, h: hole.y });
      applyBox(masks.bottom, { x: 0, y: bottom, w: vw, h: vh - bottom });
      applyBox(masks.left, { x: 0, y: hole.y, w: hole.x, h: bottom - hole.y });
      applyBox(masks.right, { x: right, y: hole.y, w: vw - right, h: bottom - hole.y });
    } else {
      backdropEl.classList.remove('hidden');
      ringEl.classList.add('hidden');
      applyBox(masks.top, { x: 0, y: 0, w: vw, h: vh });
      applyBox(masks.bottom, { x: 0, y: 0, w: 0, h: 0 });
      applyBox(masks.left, { x: 0, y: 0, w: 0, h: 0 });
      applyBox(masks.right, { x: 0, y: 0, w: 0, h: 0 });
    }

    if (target) {
      targetEl.classList.remove('hidden');
      applyBox(targetEl, target);
      if (target.radius != null) targetEl.style.borderRadius = `${target.radius}px`;
      else targetEl.style.borderRadius = '';
    } else {
      targetEl.classList.add('hidden');
    }

    layoutHand(spec, hole, target, vw, vh);

    const bw = bubbleEl.offsetWidth || Math.min(340, Math.max(180, vw - defaultEdge * 2));
    const bh = bubbleEl.offsetHeight || 110;
    let insets = { top: 0, right: 0, bottom: 0, left: 0 };
    try { insets = { ...insets, ...(readInsets() || {}) }; } catch { /* no DOM: zeros */ }
    const pos = computeBubblePosition({
      hole,
      viewportWidth: vw,
      viewportHeight: vh,
      bubbleWidth: bw,
      bubbleHeight: bh,
      edge: currentSpec.edge ?? defaultEdge,
      gap: currentSpec.gap ?? defaultGap,
      safeTop: currentSpec.safeTop ?? opts.safeTop ?? 12 + insets.top,
      safeBottom: currentSpec.safeBottom ?? opts.safeBottom ?? 12 + insets.bottom,
      safeLeft: insets.left,
      safeRight: insets.right,
      avoidRects: Array.isArray(avoid) ? avoid : []
    });
    bubbleEl.style.left = `${pos.x}px`;
    bubbleEl.style.top = `${pos.y}px`;
  }

  function show(stepSpec = {}) {
    const firstMount = !rootEl;
    if (!ensureMounted()) return;

    currentSpec = stepSpec;
    rectOverride = null;
    specOverride = null;
    lastLayoutKey = '';
    onSkipCb = stepSpec.onSkip || null;
    onOutsideTapCb = stepSpec.onOutsideTap || null;

    const label = stepSpec.stepLabel ?? (
      stepSpec.step != null && stepSpec.total != null ? `${stepSpec.step} / ${stepSpec.total}` : ''
    );
    const showCounter = stepSpec.showCounter !== false && Boolean(label);
    stepEl.textContent = label;
    stepEl.classList.toggle('hidden', !showCounter);

    const showSkip = stepSpec.showSkip !== false;
    skipBtn.textContent = stepSpec.skipLabel || defaultSkip;
    skipBtn.classList.toggle('hidden', !showSkip);
    headEl.classList.toggle('hidden', !showCounter && !showSkip);

    textEl.textContent = String(evalMaybe(stepSpec.text) ?? '');

    bubbleEl.classList.remove('pop');
    if (firstMount) {
      rootEl.classList.add('no-anim');
      layout();
      void rootEl.offsetWidth;
      rootEl.classList.remove('no-anim');
    } else {
      layout();
    }
    if (!prefersReducedMotion()) {
      void bubbleEl.offsetWidth;
      bubbleEl.classList.add('pop');
    }
    attachListeners();
  }

  function updateRect(next) {
    if (!rootEl || !currentSpec) return;
    if (next && typeof next === 'object') {
      if ('hole' in next || 'rect' in next || 'target' in next || 'hand' in next) {
        specOverride = {
          hole: normalizeRect(next.hole ?? next.rect),
          target: normalizeRect(next.target),
          hand: next.hand !== undefined ? next.hand : evalMaybe(currentSpec.hand)
        };
      } else {
        rectOverride = next;
        specOverride = null;
      }
    } else if (next === null) {
      rectOverride = null;
      specOverride = { hole: null, target: null, hand: evalMaybe(currentSpec.hand) };
    } else {
      rectOverride = null;
      specOverride = null;
    }
    lastLayoutKey = '';
    layout();
  }

  function destroy() {
    clearTimeout(nudgeTimer);
    clearTimeout(hideTimer);
    nudgeTimer = null;
    hideTimer = null;
    if (hidingNode) {
      hidingNode.remove();
      hidingNode = null;
    }
    detachListeners();
    currentSpec = null;
    rectOverride = null;
    specOverride = null;
    onSkipCb = null;
    onOutsideTapCb = null;
    lastLayoutKey = '';
    if (rootEl) {
      rootEl.remove();
      rootEl = null;
    }
  }

  function hide({ immediate = false } = {}) {
    if (!rootEl) return;
    clearTimeout(nudgeTimer);
    clearTimeout(hideTimer);
    detachListeners();
    currentSpec = null;
    rectOverride = null;
    specOverride = null;
    onSkipCb = null;
    onOutsideTapCb = null;
    lastLayoutKey = '';

    if (immediate || prefersReducedMotion()) {
      rootEl.remove();
      rootEl = null;
      return;
    }
    const node = rootEl;
    rootEl = null;
    hidingNode = node;
    node.classList.remove('in');
    node.classList.add('out');
    hideTimer = setTimeout(() => {
      node.remove();
      if (hidingNode === node) hidingNode = null;
      hideTimer = null;
    }, 200);
    hideTimer?.unref?.();
  }

  return {
    get el() { return rootEl; },
    show,
    updateRect,
    relayout: () => updateRect(),
    nudge,
    hide,
    destroy
  };
}

function markSaveDone(save) {
  if (!save) return;
  if (save.data && typeof save.data === 'object') {
    save.data.tutorialDone = true;
    save.persist?.();
  } else if (typeof save === 'object') {
    save.tutorialDone = true;
  }
}

/**
 * Run a sequence of interactive tutorial steps with coach-mark overlays.
 * Each step can advance via `waitFor: ({ next, skip, updateRect, signal }) => Promise`
 * or by calling `tutorial.next()` from the game.
 */
export function showTutorial(steps = [], options = {}) {
  const stepList = Array.isArray(steps) ? steps : [];
  const {
    root,
    save,
    i18n,
    t,
    coachMark: providedCoach,
    markDone = true,
    showCounter,
    skipLabel,
    showSkip = true,
    safeTop,
    safeBottom,
    edge,
    gap,
    onStep,
    onComplete,
    onSkip
  } = options;

  let resolveFinished;
  const finished = new Promise((resolve) => {
    resolveFinished = resolve;
  });

  if (stepList.length === 0) {
    if (markDone) markSaveDone(save);
    safeCall(onComplete);
    resolveFinished({ completed: true, skipped: false });
    return {
      get active() { return false; },
      get stepIndex() { return -1; },
      get totalSteps() { return 0; },
      get step() { return null; },
      get currentStep() { return null; },
      finished,
      next: () => false,
      skip: () => false,
      stop: () => false,
      hide: () => false,
      updateRect: () => {},
      nudge: () => {}
    };
  }

  const ownsCoach = !providedCoach;
  const coach = providedCoach || createCoachMark({
    root,
    i18n,
    t,
    skipLabel,
    safeTop,
    safeBottom,
    edge,
    gap
  });

  let index = 0;
  let active = true;
  let runToken = 0;
  let stepAbort = null;
  let entered = false;

  function cleanupStep() {
    if (!entered) return;
    entered = false;
    const prev = stepList[index];
    if (stepAbort) {
      stepAbort.abort();
      stepAbort = null;
    }
    try {
      prev?.onExit?.({ step: prev, index });
    } catch { /* ignore user cleanup errors */ }
  }

  function finish({ completed, skipped }) {
    if (!active) return false;
    active = false;
    runToken += 1;
    cleanupStep();
    index = -1;
    coach.hide();
    if (markDone && (completed || skipped)) markSaveDone(save);
    safeCall(skipped ? onSkip : completed ? onComplete : null);
    resolveFinished({ completed, skipped });
    return true;
  }

  function enterStep(idx) {
    if (!active) return;
    if (idx >= stepList.length) {
      finish({ completed: true, skipped: false });
      return;
    }

    index = idx;
    runToken += 1;
    const myToken = runToken;
    const step = stepList[index];
    stepAbort = typeof AbortController !== 'undefined' ? new AbortController() : { signal: undefined, abort() {} };

    const shouldCount = step.showCounter ?? (
      showCounter !== undefined ? showCounter : stepList.length > 1
    );

    const ctx = {
      step,
      index,
      total: stepList.length,
      signal: stepAbort.signal,
      next: () => next(),
      skip: () => skip(),
      updateRect: (r) => coach.updateRect(r),
      coach
    };

    coach.show({
      ...step,
      step: index + 1,
      total: stepList.length,
      showCounter: shouldCount,
      showSkip: step.showSkip ?? showSkip,
      skipLabel: step.skipLabel ?? skipLabel,
      onSkip: () => skip()
    });

    entered = true;
    safeCall(onStep, step, index);
    safeCall(step.onEnter, ctx);

    if (active && runToken === myToken && step.waitFor) {
      let pending;
      try {
        pending = typeof step.waitFor === 'function' ? step.waitFor(ctx) : step.waitFor;
      } catch {
        pending = null;
      }
      if (pending && typeof pending.then === 'function') {
        pending.then(
          () => {
            if (active && runToken === myToken) next();
          },
          () => {
            // Rejected waitFor (e.g. aborted on skip or canceled externally): ignore safely.
          }
        );
      }
    }
  }

  function next() {
    if (!active) return false;
    cleanupStep();
    enterStep(index + 1);
    return true;
  }

  function skip() {
    return finish({ completed: false, skipped: true });
  }

  function stop() {
    return finish({ completed: false, skipped: false });
  }

  enterStep(0);

  return {
    get active() { return active; },
    get stepIndex() { return index; },
    get totalSteps() { return stepList.length; },
    get step() { return active && index >= 0 ? stepList[index] : null; },
    get currentStep() { return active && index >= 0 ? stepList[index] : null; },
    finished,
    next,
    skip,
    stop,
    hide: stop,
    updateRect: (r) => { if (active) coach.updateRect(r); },
    nudge: () => { if (active) coach.nudge(); }
  };
}

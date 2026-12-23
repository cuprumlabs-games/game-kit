import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSave } from '../src/save.js';
import { createI18n } from '../src/i18n.js';
import { KIT_STRINGS } from '../src/strings.js';
import { createUI, createCoachMark, showTutorial } from '../src/ui.js';
import { computeBubblePosition } from '../src/tutorial.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

function makeDomEnv({ width = 360, height = 640, reducedMotion = false, lang = 'pl' } = {}) {
  class FakeClassList {
    constructor(el) {
      this.el = el;
    }
    _set() {
      return new Set(this.el.className.split(/\s+/).filter(Boolean));
    }
    _save(set) {
      this.el.className = [...set].join(' ');
    }
    add(...cls) {
      const s = this._set();
      for (const c of cls) s.add(c);
      this._save(s);
    }
    remove(...cls) {
      const s = this._set();
      for (const c of cls) s.delete(c);
      this._save(s);
    }
    toggle(c, force) {
      const s = this._set();
      const next = force ?? !s.has(c);
      if (next) s.add(c);
      else s.delete(c);
      this._save(s);
      return next;
    }
    contains(c) {
      return this._set().has(c);
    }
  }

  class FakeEl {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = {};
      this.listeners = {};
      this.className = '';
      this.classList = new FakeClassList(this);
      this._text = '';
      this.offsetWidth = 0;
      this.offsetHeight = 0;
      const vars = {};
      this.style = {
        cssText: '',
        setProperty: (k, v) => { vars[k] = String(v); },
        getPropertyValue: (k) => vars[k] || ''
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    append(...nodes) {
      for (const n of nodes) {
        const node = typeof n === 'string' ? { nodeType: 3, textContent: n } : n;
        if (node && typeof node === 'object') node.parent = this;
        this.children.push(node);
      }
    }
    remove() {
      this.removed = true;
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    }
    dispatch(type, event = {}) {
      const ev = { currentTarget: this, stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...event };
      if (type === 'click') this.onclick?.(ev);
      for (const fn of this.listeners[type] || []) fn(ev);
      return ev;
    }
    click() {
      return this.dispatch('click');
    }
    get textContent() {
      if (this._text) return this._text;
      return this.children.map((c) => c.textContent ?? '').join('');
    }
    set textContent(v) { this._text = String(v); }
  }

  const findAll = (root, pred, out = []) => {
    for (const c of root.children || []) {
      if (c && typeof c === 'object' && c.tagName) {
        if (pred(c)) out.push(c);
        findAll(c, pred, out);
      }
    }
    return out;
  };

  const doc = {
    documentElement: { lang },
    body: new FakeEl('body'),
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) })
  };

  const winListeners = new Map();
  const win = {
    innerWidth: width,
    innerHeight: height,
    matchMedia: (q) => ({ matches: reducedMotion && q.includes('prefers-reduced-motion') }),
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => {
      winListeners.get(ev)?.delete(fn);
    },
    emit: (ev) => {
      for (const fn of [...(winListeners.get(ev) || [])]) fn();
    },
    listenerCount: (ev) => winListeners.get(ev)?.size || 0
  };

  return { doc, win, findAll, layer: new FakeEl('div') };
}

async function withDom(opts, fn) {
  if (typeof opts === 'function') {
    fn = opts;
    opts = {};
  }
  const env = makeDomEnv(opts);
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;

  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.requestAnimationFrame = (cb) => cb();

  try {
    return await fn(env);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
  }
}

test('KIT_DEFAULTS includes tutorialDone: false and preserves legacy saves', () => {
  const storage = mem();
  const fresh = createSave({ key: 'tut.v1', storage });
  assert.equal(fresh.data.tutorialDone, false);

  storage.setItem('legacy.v1', JSON.stringify({ coins: 150, best: 90, settings: { sound: false } }));
  const legacy = createSave({ key: 'legacy.v1', storage });
  assert.equal(legacy.data.tutorialDone, false);
  assert.equal(legacy.data.coins, 150);
  assert.equal(legacy.data.settings.sound, false);

  legacy.data.tutorialDone = true;
  legacy.persist(true);
  const reloaded = createSave({ key: 'legacy.v1', storage });
  assert.equal(reloaded.data.tutorialDone, true);
});

test('KIT_STRINGS includes PL and EN tutorial.skip keys', () => {
  assert.equal(KIT_STRINGS.pl['tutorial.skip'], 'Pomiń');
  assert.equal(KIT_STRINGS.en['tutorial.skip'], 'Skip');
});

test('computeBubblePosition places bubble in free space without overlapping hole or avoidRects', () => {
  // Top hole -> bubble goes below
  const below = computeBubblePosition({
    hole: { x: 40, y: 60, w: 280, h: 80 },
    viewportWidth: 360,
    viewportHeight: 640
  });
  assert.equal(below.placement, 'below');
  assert.ok(below.y >= 140 + 14);

  // Bottom hole -> bubble goes above
  const above = computeBubblePosition({
    hole: { x: 40, y: 490, w: 280, h: 90 },
    viewportWidth: 360,
    viewportHeight: 640
  });
  assert.equal(above.placement, 'above');
  assert.ok(above.y + 110 <= 490 - 14);

  // Tall left hole in landscape -> bubble goes right
  const right = computeBubblePosition({
    hole: { x: 30, y: 50, w: 260, h: 260 },
    viewportWidth: 800,
    viewportHeight: 360
  });
  assert.equal(right.placement, 'right');
  assert.ok(right.x >= 290 + 14);

  // Avoids HUD rect at top
  const avoidsHud = computeBubblePosition({
    hole: { x: 40, y: 150, w: 280, h: 360 },
    viewportWidth: 360,
    viewportHeight: 640,
    avoidRects: [{ x: 0, y: 0, w: 360, h: 120 }]
  });
  assert.ok(avoidsHud.y >= 120 || avoidsHud.placement !== 'above');

  // No hole -> centered
  const centered = computeBubblePosition({ hole: null, viewportWidth: 360, viewportHeight: 640 });
  assert.equal(centered.placement, 'center');
});

test('createCoachMark renders rounded cutout, blocks outside taps, supports tap/drag SVG hand and updateRect', async () => {
  await withDom({ width: 360, height: 640 }, async ({ doc, win, findAll, layer }) => {
    let outsideTaps = 0;
    let scrollY = 0;
    const coach = createCoachMark({ root: layer });
    coach.show({
      rect: () => ({ x: 40, y: 200 - scrollY, w: 120, h: 60, radius: 18 }),
      target: { x: 60, y: 210, w: 40, h: 40, radius: 10 },
      hand: { mode: 'drag', from: { x: 60, y: 230 }, to: { x: 140, y: 230 } },
      text: 'Przeciągnij palcem po wierszu.',
      step: 1,
      total: 3,
      onOutsideTap: () => { outsideTaps += 1; }
    });

    const root = coach.el;
    assert.ok(root, 'coach element mounted');
    assert.ok(root.classList.contains('in'));

    const ring = findAll(root, (el) => el.classList.contains('gk-coach-ring'))[0];
    assert.equal(ring.style.left, '40px');
    assert.equal(ring.style.top, '200px');
    assert.equal(ring.style.width, '120px');
    assert.equal(ring.style.height, '60px');
    assert.equal(ring.style.borderRadius, '18px');

    const target = findAll(root, (el) => el.classList.contains('gk-coach-target'))[0];
    assert.equal(target.classList.contains('hidden'), false);
    assert.equal(target.style.left, '60px');

    const hand = findAll(root, (el) => el.classList.contains('gk-coach-hand'))[0];
    assert.equal(hand.classList.contains('drag'), true);
    assert.equal(hand.getAttribute('aria-hidden'), 'true');
    assert.equal(hand.style.getPropertyValue('--dx'), '80px');
    assert.equal(hand.style.getPropertyValue('--dy'), '0px');
    assert.ok(findAll(hand, (el) => el.tagName === 'SVG').length === 1);

    const bubble = findAll(root, (el) => el.classList.contains('gk-coach-bubble'))[0];
    assert.equal(bubble.getAttribute('role'), 'dialog');
    assert.equal(bubble.getAttribute('aria-live'), 'polite');
    const stepPill = findAll(bubble, (el) => el.classList.contains('gk-coach-step'))[0];
    assert.equal(stepPill.textContent, '1 / 3');
    assert.equal(stepPill.classList.contains('hidden'), false);

    // Mask strips surround hole and intercept outside taps while pulsing spotlight
    const topMask = findAll(root, (el) => el.classList.contains('gk-coach-mask-top'))[0];
    assert.equal(topMask.style.height, '200px');
    const ev = topMask.dispatch('pointerdown');
    assert.equal(ev.stopped, true);
    assert.equal(ev.prevented, true);
    assert.equal(outsideTaps, 1);
    assert.equal(root.classList.contains('nudge'), true);

    // Scroll updates rect via updateRect() callback and via explicit rect object
    scrollY = 50;
    coach.updateRect();
    assert.equal(ring.style.top, '150px');
    assert.equal(topMask.style.height, '150px');

    coach.updateRect({ x: 80, y: 120, w: 100, h: 50, radius: 12 });
    assert.equal(ring.style.left, '80px');
    assert.equal(ring.style.top, '120px');
    assert.equal(ring.style.borderRadius, '12px');

    // Window scroll triggers relayout listener
    win.emit('scroll');
    assert.equal(win.listenerCount('scroll'), 1);

    // Tap hand mode + hidden step counter + default document.body mount
    const bare = createCoachMark();
    bare.show({
      rect: { x: 20, y: 100, w: 80, h: 80 },
      hand: 'tap',
      showCounter: false,
      text: 'Dotknij tutaj.'
    });
    const bareHand = findAll(bare.el, (el) => el.classList.contains('gk-coach-hand'))[0];
    const bareStep = findAll(bare.el, (el) => el.classList.contains('gk-coach-step'))[0];
    assert.equal(bareHand.classList.contains('tap'), true);
    assert.equal(bareStep.classList.contains('hidden'), true);
    assert.equal(doc.body.children.length, 1);

    // Hiding hand explicitly
    bare.show({ rect: { x: 20, y: 100, w: 80, h: 80 }, hand: false, text: 'Bez dłoni.' });
    assert.equal(findAll(bare.el, (el) => el.classList.contains('gk-coach-hand'))[0].classList.contains('hidden'), true);

    coach.hide({ immediate: true });
    bare.hide({ immediate: true });
    assert.equal(layer.children.length, 0);
    assert.equal(doc.body.children.length, 0);
    assert.equal(win.listenerCount('scroll'), 0);
  });
});

test('createCoachMark respects prefers-reduced-motion', async () => {
  await withDom({ reducedMotion: true }, async ({ layer }) => {
    const coach = createCoachMark(layer);
    coach.show({ rect: { x: 20, y: 100, w: 80, h: 80 }, text: 'Statyczne.' });
    assert.equal(coach.el.classList.contains('reduced-motion'), true);

    // Hide removes immediately when reduced motion is enabled
    coach.hide();
    assert.equal(coach.el, null);
    assert.equal(layer.children.length, 0);
  });
});

test('showTutorial advances via waitFor Promise and next(), ignores stale resolves, and marks tutorialDone', async () => {
  await withDom({ reducedMotion: true }, async ({ findAll, layer }) => {
    const storage = mem();
    const save = createSave({ key: 'game.v1', storage });
    const i18n = createI18n({ dicts: { pl: {}, en: {} } });
    i18n.setLang('pl');
    const ui = createUI({ save, i18n, ads: { isMock: true }, store: { products: [] }, autoCheck: false });
    ui.initLayer(layer);

    let resolveStep1;
    let step1Signal;
    let resolveStep2Stale;
    const seen = [];

    const tour = ui.showTutorial([
      {
        rect: { x: 20, y: 100, w: 100, h: 50 },
        text: 'Krok 1',
        waitFor: ({ signal }) => {
          step1Signal = signal;
          return new Promise((r) => { resolveStep1 = r; });
        }
      },
      {
        rect: { x: 40, y: 250, w: 100, h: 50 },
        text: 'Krok 2',
        waitFor: () => new Promise((r) => { resolveStep2Stale = r; })
      },
      {
        rect: { x: 60, y: 400, w: 100, h: 50 },
        text: 'Krok 3'
      }
    ], {
      onStep: (s, idx) => seen.push([idx, s.text])
    });

    assert.equal(tour.active, true);
    assert.equal(tour.stepIndex, 0);
    assert.equal(tour.totalSteps, 3);
    assert.equal(findAll(layer, (el) => el.classList.contains('gk-coach-text'))[0].textContent, 'Krok 1');

    // Step 1 resolves via waitFor
    resolveStep1();
    await Promise.resolve();
    assert.equal(step1Signal.aborted, true);
    assert.equal(tour.stepIndex, 1);
    assert.equal(findAll(layer, (el) => el.classList.contains('gk-coach-text'))[0].textContent, 'Krok 2');

    // Game advances step 2 manually via next()
    assert.equal(tour.next(), true);
    assert.equal(tour.stepIndex, 2);
    assert.equal(findAll(layer, (el) => el.classList.contains('gk-coach-text'))[0].textContent, 'Krok 3');

    // Late resolution of step 2's waitFor must NOT advance step 3!
    resolveStep2Stale();
    await Promise.resolve();
    assert.equal(tour.active, true);
    assert.equal(tour.stepIndex, 2);

    // Complete step 3 via next()
    assert.equal(tour.next(), true);
    const result = await tour.finished;
    assert.deepEqual(result, { completed: true, skipped: false });
    assert.equal(tour.active, false);
    assert.equal(tour.next(), false);
    assert.equal(save.data.tutorialDone, true);
    assert.equal(layer.children.length, 0);
    assert.deepEqual(seen, [[0, 'Krok 1'], [1, 'Krok 2'], [2, 'Krok 3']]);
  });
});

test('showTutorial Skip button sets tutorialDone and aborts active step', async () => {
  await withDom({ reducedMotion: true, lang: 'en' }, async ({ findAll, layer }) => {
    const save = createSave({ key: 'skip.v1', storage: mem() });
    let aborted = false;
    let skippedCb = false;

    const tour = showTutorial([
      {
        rect: { x: 10, y: 80, w: 90, h: 40 },
        text: 'Step one',
        waitFor: ({ signal }) => new Promise(() => {
          signal.addEventListener('abort', () => { aborted = true; });
        })
      },
      {
        rect: { x: 10, y: 180, w: 90, h: 40 },
        text: 'Step two'
      }
    ], {
      root: layer,
      save,
      showCounter: false,
      onSkip: () => { skippedCb = true; }
    });

    const stepEl = findAll(layer, (el) => el.classList.contains('gk-coach-step'))[0];
    assert.equal(stepEl.classList.contains('hidden'), true);

    const skipBtn = findAll(layer, (el) => el.classList.contains('gk-coach-skip'))[0];
    assert.equal(skipBtn.textContent, 'Skip');
    skipBtn.click();

    const result = await tour.finished;
    assert.deepEqual(result, { completed: false, skipped: true });
    assert.equal(aborted, true);
    assert.equal(skippedCb, true);
    assert.equal(tour.active, false);
    assert.equal(save.data.tutorialDone, true);
    assert.equal(layer.children.length, 0);
  });
});

test('computeBubblePosition accepts DOMRect-like objects (width/height) in hole and avoidRects', () => {
  const hole = { x: 40, y: 180, width: 120, height: 60 };
  const plain = computeBubblePosition({
    hole,
    viewportWidth: 360,
    viewportHeight: 640,
    avoidRects: [{ x: 0, y: 250, w: 360, h: 130 }]
  });
  const domRect = computeBubblePosition({
    hole,
    viewportWidth: 360,
    viewportHeight: 640,
    avoidRects: [{ left: 0, top: 250, width: 360, height: 130 }]
  });
  assert.equal(plain.placement, 'above');
  assert.deepEqual(domRect, plain);
});

test('standalone createCoachMark Skip button hides the overlay even without onSkip', async () => {
  await withDom({ reducedMotion: true, lang: 'pl' }, async ({ findAll, layer }) => {
    const coach = createCoachMark({ root: layer });
    coach.show({ rect: { x: 10, y: 80, w: 90, h: 40 }, text: 'Dotknij tutaj.' });
    const skipBtn = findAll(layer, (el) => el.classList.contains('gk-coach-skip'))[0];
    assert.equal(skipBtn.textContent, 'Pomiń');
    skipBtn.click();
    assert.equal(coach.el, null);
    assert.equal(layer.children.length, 0);

    // Callback that does not hide the overlay: overlay still closes itself.
    let called = 0;
    coach.show({
      rect: { x: 10, y: 80, w: 90, h: 40 },
      text: 'Jeszcze raz.',
      onSkip: () => { called += 1; }
    });
    const skipBtn2 = findAll(layer, (el) => el.classList.contains('gk-coach-skip'))[0];
    skipBtn2.click();
    assert.equal(called, 1);
    assert.equal(coach.el, null);
    assert.equal(layer.children.length, 0);
  });
});

test('two concurrent coach marks use distinct text ids for aria-describedby', async () => {
  await withDom({ reducedMotion: true }, async ({ findAll, layer }) => {
    const body = globalThis.document.body;
    const a = createCoachMark({ root: layer });
    const b = createCoachMark({ root: body });
    a.show({ rect: { x: 10, y: 10, w: 50, h: 50 }, text: 'A' });
    b.show({ rect: { x: 10, y: 10, w: 50, h: 50 }, text: 'B' });
    const idOf = (root) => {
      const text = findAll(root, (el) => el.classList.contains('gk-coach-text'))[0];
      const bubble = findAll(root, (el) => el.classList.contains('gk-coach-bubble'))[0];
      return [text.getAttribute('id'), bubble.getAttribute('aria-describedby')];
    };
    const [idA, descA] = idOf(a.el);
    const [idB, descB] = idOf(b.el);
    assert.ok(idA && idB);
    assert.notEqual(idA, idB);
    assert.equal(descA, idA);
    assert.equal(descB, idB);
    a.hide({ immediate: true });
    b.hide({ immediate: true });
  });
});

test('showTutorial calls each step onExit exactly once, including the last step', async () => {
  await withDom({ reducedMotion: true }, async ({ layer }) => {
    // Complete last step via next()
    const exitsNext = [];
    const tourNext = showTutorial([
      { rect: { x: 0, y: 0, w: 50, h: 50 }, text: '1', onExit: () => exitsNext.push(0) },
      { rect: { x: 0, y: 80, w: 50, h: 50 }, text: '2', onExit: () => exitsNext.push(1) }
    ], { root: layer });
    tourNext.next();
    tourNext.next();
    await tourNext.finished;
    assert.deepEqual(exitsNext, [0, 1]);

    // Complete last step via resolved waitFor
    const exitsWait = [];
    let resolveLast;
    const tourWait = showTutorial([
      { rect: { x: 0, y: 0, w: 50, h: 50 }, text: 'A', onExit: () => exitsWait.push(0) },
      {
        rect: { x: 0, y: 80, w: 50, h: 50 },
        text: 'B',
        onExit: () => exitsWait.push(1),
        waitFor: () => new Promise((r) => { resolveLast = r; })
      }
    ], { root: layer });
    tourWait.next();
    resolveLast();
    await tourWait.finished;
    assert.deepEqual(exitsWait, [0, 1]);

    // Skip also exits the active step once
    const exitsSkip = [];
    const tourSkip = showTutorial([
      { rect: { x: 0, y: 0, w: 50, h: 50 }, text: 'S', onExit: () => exitsSkip.push(0) }
    ], { root: layer });
    tourSkip.skip();
    await tourSkip.finished;
    assert.deepEqual(exitsSkip, [0]);
  });
});

test('showTutorial respects markDone: false and handles empty steps', async () => {
  await withDom({ reducedMotion: true }, async ({ layer }) => {
    const save = createSave({ key: 'replay.v1', storage: mem() });
    const replay = showTutorial([{ rect: { x: 0, y: 0, w: 50, h: 50 }, text: 'Replay' }], {
      root: layer,
      save,
      markDone: false
    });
    replay.next();
    await replay.finished;
    assert.equal(save.data.tutorialDone, false);

    const empty = showTutorial([], { root: layer, save, markDone: false });
    assert.equal(empty.active, false);
    assert.equal(empty.totalSteps, 0);
    assert.deepEqual(await empty.finished, { completed: true, skipped: false });
    assert.equal(layer.children.length, 0);
  });
});

test('showTutorial resolves finished and calls all hooks when user callbacks throw', async () => {
  await withDom({ reducedMotion: true }, async ({ layer }) => {
    let entered = 0;
    const tour = showTutorial([
      {
        rect: { x: 0, y: 0, w: 50, h: 50 },
        text: '1',
        onEnter: () => { entered += 1; throw new Error('enter boom'); },
        onExit: () => { throw new Error('exit boom'); }
      }
    ], {
      root: layer,
      onStep: () => { throw new Error('step boom'); },
      onComplete: () => { throw new Error('complete boom'); }
    });
    assert.equal(entered, 1);
    tour.next();
    assert.deepEqual(await tour.finished, { completed: true, skipped: false });
    assert.equal(tour.active, false);
    assert.equal(layer.children.length, 0);

    const skipTour = showTutorial([
      { rect: { x: 0, y: 0, w: 50, h: 50 }, text: 'S' }
    ], {
      root: layer,
      onSkip: () => { throw new Error('skip boom'); }
    });
    skipTour.skip();
    assert.deepEqual(await skipTour.finished, { completed: false, skipped: true });
  });
});

test('fade-out overlay does not intercept taps and Skip button meets touch target size', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.gk-coach\.out\s+\.gk-coach-mask[^{]*\{[^}]*pointer-events:\s*none/);

  await withDom({ reducedMotion: false }, async ({ layer }) => {
    const coach = createCoachMark({ root: layer });
    coach.show({ rect: { x: 10, y: 80, w: 90, h: 40 }, text: 'Dotknij.' });
    const root = coach.el;
    coach.hide();
    assert.equal(root.classList.contains('out'), true);
    assert.equal(root.classList.contains('in'), false);
    assert.ok(root.parent === layer, 'node stays mounted during fade-out');
    coach.destroy();
    assert.equal(layer.children.length, 0);
  });
});

test('ui.isBusy() is true while ui.createCoachMark() / ui.showTutorial() are on screen', async () => {
  await withDom({ reducedMotion: true }, async ({ layer }) => {
    const save = createSave({ key: 'busy.v1', storage: mem() });
    const i18n = createI18n({ dicts: { pl: {}, en: {} } });
    i18n.setLang('pl');
    const ui = createUI({ save, i18n, ads: { isMock: true }, store: { products: [] }, autoCheck: false });
    ui.initLayer(layer);
    assert.equal(ui.isBusy(), false);

    const coach = ui.createCoachMark();
    assert.equal(ui.isBusy(), false, 'created but not shown');
    coach.show({ rect: { x: 20, y: 100, w: 100, h: 50 }, text: 'Tap' });
    assert.equal(ui.isBusy(), true);
    coach.hide({ immediate: true });
    assert.equal(ui.isBusy(), false);
    coach.destroy();

    const tour = ui.showTutorial([{ rect: { x: 20, y: 100, w: 100, h: 50 }, text: 'Krok 1' }]);
    assert.equal(ui.isBusy(), true);
    tour.skip();
    assert.equal(ui.isBusy(), false);
  });
});

test('computeBubblePosition keeps the bubble clear of left/right insets (cutout in landscape)', () => {
  const pos = computeBubblePosition({ hole: { x: 0, y: 100, w: 60, h: 40 }, viewportWidth: 800, viewportHeight: 360, bubbleWidth: 320, safeLeft: 48, safeRight: 24 });
  assert.ok(pos.x >= 12 + 48, `x ${pos.x}`);
  assert.ok(pos.x + 320 <= 800 - 12 - 24);
  const narrow = computeBubblePosition({ hole: null, viewportWidth: 360, viewportHeight: 640, bubbleWidth: 340, safeLeft: 30, safeRight: 30 });
  assert.ok(narrow.x >= 42);
});

test('createCoachMark keeps the bubble below the status bar / cutout (safe-area insets)', async () => {
  const run = async (insets, opts = {}) => withDom({ width: 360, height: 640, reducedMotion: true }, async ({ findAll, layer }) => {
    const coach = createCoachMark({ root: layer, readInsets: () => insets, ...opts });
    coach.show({ rect: { x: 40, y: 0, w: 120, h: 20 }, text: 'Tu', step: 1, total: 1 });
    const bubble = findAll(coach.el, (el) => el.classList.contains('gk-coach-bubble'))[0];
    const top = parseInt(bubble.style.top, 10);
    coach.hide();
    return top;
  });
  assert.equal(await run({ top: 0, bottom: 0, left: 0, right: 0 }), 34);
  assert.equal(await run({ top: 48, bottom: 24, left: 0, right: 0 }), 60);
  // an explicit safeTop wins over the insets
  assert.equal(await run({ top: 48, bottom: 0, left: 0, right: 0 }, { safeTop: 40 }), 40);
});

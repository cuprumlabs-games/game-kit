import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FX } from '../src/fx.js';

function makeCanvasCtx({ withGradient = true } = {}) {
  const ops = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    beginPath() { ops.push(['beginPath']); },
    roundRect(x, y, w, h, r) { ops.push(['roundRect', x, y, w, h, r]); },
    arc(x, y, r, start, end) { ops.push(['arc', x, y, r, start, end]); },
    fill() { ops.push(['fill', this.fillStyle, this.globalCompositeOperation, this.globalAlpha]); },
    stroke() { ops.push(['stroke']); }
  };
  if (withGradient) {
    ctx.createRadialGradient = (x0, y0, r0, x1, y1, r1) => {
      const stops = [];
      const g = { addColorStop: (off, col) => stops.push([off, col]), stops };
      ops.push(['createRadialGradient', x0, y0, r0, x1, y1, r1, stops]);
      return g;
    };
  }
  return { ctx, ops };
}

test('fx.flash defaults to roundRect and preserves numeric delay signature', () => {
  const fx = new FX();
  fx.flash(100, 200, 40, '#ffd23f');
  fx.flash(10, 20, 40, '#fff', 50);
  const { ctx, ops } = makeCanvasCtx();
  fx.drawFlashes(ctx);

  const rects = ops.filter((o) => o[0] === 'roundRect');
  const arcs = ops.filter((o) => o[0] === 'arc');
  assert.equal(rects.length, 1);
  assert.equal(arcs.length, 0);
  assert.deepEqual(rects[0], ['roundRect', 80, 180, 40, 40, 8]);

  fx.update(60);
  const { ctx: ctx2, ops: ops2 } = makeCanvasCtx();
  fx.drawFlashes(ctx2);
  assert.equal(ops2.filter((o) => o[0] === 'roundRect').length, 2);
});

test('fx.flash supports { shape: "circle" } with soft radial glow and arc fallback', () => {
  const fx = new FX();
  fx.flash(150, 250, 60, '#ff4f6d', { shape: 'circle' });
  fx.flash(10, 20, 40, '#00ffaa', { shape: 'circle', delay: 100 });

  const { ctx, ops } = makeCanvasCtx({ withGradient: true });
  fx.drawFlashes(ctx);
  assert.equal(ops.filter((o) => o[0] === 'roundRect').length, 0);
  const grads = ops.filter((o) => o[0] === 'createRadialGradient');
  const arcs = ops.filter((o) => o[0] === 'arc');
  assert.equal(grads.length, 1);
  assert.deepEqual(grads[0].slice(1, 7), [150, 250, 0, 150, 250, 30]);
  assert.deepEqual(grads[0][7], [[0, '#ff4f6d'], [1, 'rgba(0,0,0,0)']]);
  assert.equal(arcs.length, 1);
  assert.deepEqual(arcs[0], ['arc', 150, 250, 30, 0, Math.PI * 2]);

  // Minimal ctx without createRadialGradient still draws circular arc cleanly
  const { ctx: basicCtx, ops: basicOps } = makeCanvasCtx({ withGradient: false });
  fx.drawFlashes(basicCtx);
  assert.equal(basicOps.filter((o) => o[0] === 'arc').length, 1);
  assert.equal(basicOps.find((o) => o[0] === 'fill')[1], '#ff4f6d');
});

test('fx.burst caps shard size by default and respects custom maxSize', () => {
  const fx = new FX();
  fx.burst(0, 0, '#fff', 240, { count: 40 });
  assert.equal(fx.particles.length, 40);
  for (const p of fx.particles) {
    assert.ok(p.s > 0 && p.s <= 16, `expected capped shard <= 16, got ${p.s}`);
  }

  const fxSmall = new FX();
  fxSmall.burst(0, 0, '#fff', 30, { count: 20 });
  for (const p of fxSmall.particles) {
    assert.ok(p.s >= 30 * 0.12 - 1e-9 && p.s <= 30 * 0.32 + 1e-9);
  }

  const fxCustom = new FX();
  fxCustom.burst(0, 0, '#fff', 240, { count: 20, maxSize: 8 });
  for (const p of fxCustom.particles) {
    assert.ok(p.s <= 8);
  }
});

test('fx.update ignores a negative dt, so rings never draw with a negative radius', () => {
  const fx = new FX();
  fx.ring(10, 10, 40, '#fff');
  fx.flash(10, 10, 30, '#fff', { shape: 'circle' });
  fx.update(-12);
  fx.update(Number.NaN);
  assert.equal(fx.rings[0].t, 0);
  const { ctx, ops } = makeCanvasCtx();
  fx.drawFlashes(ctx);
  for (const op of ops.filter((o) => o[0] === 'arc')) assert.ok(op[3] >= 0, `radius ${op[3]}`);
});

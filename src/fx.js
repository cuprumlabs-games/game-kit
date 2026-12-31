/** Lightweight effects: particles, floating texts, cell flashes, screen shake. */

export const ease = {
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  outBack: (t) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  outElastic: (t) => t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2
};

export class FX {
  constructor() {
    this.particles = [];
    this.texts = [];
    this.flashes = [];   // { x, y, size, color, t, delay, shape }
    this.rings = [];     // shockwaves
    this.shakeAmp = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  get busy() {
    return this.particles.length || this.texts.length || this.flashes.length || this.rings.length || this.shakeAmp > 0.2;
  }

  shake(amount) { this.shakeAmp = Math.max(this.shakeAmp, amount); }

  burst(x, y, color, size, { count = 7, delay = 0, power = 1, maxSize = 16 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.12 + Math.random() * 0.32) * size * power;
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - size * 0.18 * power,
        s: Math.min(maxSize, size * (0.12 + Math.random() * 0.2)), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        color, life: 0, max: 38 + Math.random() * 26, delay, kind: Math.random() < 0.3 ? 'spark' : 'chip'
      });
    }
  }

  confetti(w, h, colors, n = 120) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: Math.random() * w, y: -20 - Math.random() * h * 0.3,
        vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3,
        s: 6 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
        color: colors[i % colors.length], life: 0, max: 160 + Math.random() * 60, delay: Math.random() * 30,
        kind: 'confetti'
      });
    }
  }

  flash(x, y, size, color, opts = 0) {
    const { delay = 0, shape = 'rect' } = typeof opts === 'number' ? { delay: opts } : (opts || {});
    this.flashes.push({ x, y, size, color, t: 0, delay, shape });
  }

  ring(x, y, radius, color) {
    this.rings.push({ x, y, radius, color, t: 0 });
  }

  /** Floating text; style: 'score' | 'praise' | 'combo' | 'perfect' */
  text(str, x, y, style = 'score', color = '#fff', delay = 0) {
    this.texts.push({ str, x, y, style, color, t: 0, delay });
  }

  update(dt) {
    // rAF timestamps can be earlier than the performance.now() a game stored before
    // requesting the frame: a negative dt would rewind ring/flash timers (negative arc radius).
    if (!(dt > 0)) return;
    const k = dt / 16.67;
    for (const p of this.particles) {
      if (p.delay > 0) { p.delay -= k; continue; }
      p.life += k;
      p.x += p.vx * k;
      p.y += p.vy * k;
      p.vy += (p.kind === 'confetti' ? 0.04 : 0.55) * k;
      p.vx *= p.kind === 'confetti' ? 0.995 : 0.985;
      p.rot += p.vr * k;
      if (p.kind === 'confetti') p.vx += Math.sin(p.life * 0.08 + p.rot) * 0.05;
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    for (const f of this.flashes) { if (f.delay > 0) f.delay -= dt; else f.t += dt; }
    this.flashes = this.flashes.filter((f) => f.t < 420);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < 600);
    for (const t of this.texts) { if (t.delay > 0) t.delay -= dt; else t.t += dt; }
    this.texts = this.texts.filter((t) => t.t < (t.style === 'score' ? 900 : 1500));
    this.shakeAmp *= Math.pow(0.86, k);
    this.shakeX = (Math.random() - 0.5) * this.shakeAmp;
    this.shakeY = (Math.random() - 0.5) * this.shakeAmp;
  }

  drawFlashes(ctx) {
    for (const f of this.flashes) {
      if (f.delay > 0) continue;
      const p = f.t / 420;
      const s = f.size * (1 + p * 0.35);
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.globalCompositeOperation = 'lighter';     // additive: reads as light, not as a grey box
      ctx.fillStyle = f.color;
      if (f.shape === 'circle') {
        if (typeof ctx.createRadialGradient === 'function') {
          const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, s / 2);
          g.addColorStop(0, f.color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, Math.max(0, s / 2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = s * 0.2;
        ctx.beginPath();
        ctx.roundRect(f.x - s / 2, f.y - s / 2, s, s, r);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    for (const r of this.rings) {
      const p = ease.outCubic(r.t / 600);
      ctx.globalAlpha = (1 - p) * 0.8;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 6 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0, r.radius * p), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = Math.min(1, a * 1.4);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0, p.s * 0.45), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        const s = p.s * 0.7;
        ctx.moveTo(0, -s); ctx.lineTo(s * 0.3, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.3, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2 * (0.6 + 0.4 * Math.sin(p.life * 0.2)));
      } else {
        ctx.beginPath();
        ctx.roundRect(-p.s / 2, -p.s / 2, p.s, p.s, p.s * 0.25);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawTexts(ctx, unit) {
    for (const t of this.texts) {
      if (t.delay > 0) continue;
      const dur = t.style === 'score' ? 900 : 1500;
      const p = t.t / dur;
      const pop = ease.outBack(Math.min(1, t.t / 260));
      const fade = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
      const size = {
        score: unit * 0.42, praise: unit * 0.95, combo: unit * 0.6, perfect: unit * 1.15
      }[t.style];
      const rise = t.style === 'score' ? p * unit * 1.2 : ease.outCubic(p) * unit * 0.6;
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade);
      ctx.translate(t.x, t.y - rise);
      ctx.scale(pop, pop);
      ctx.font = `900 ${size}px "Baloo 2", ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = 'rgba(20,10,40,0.85)';
      ctx.strokeText(t.str, 0, 0);
      const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, t.color);
      g.addColorStop(1, t.color);
      if (t.style !== 'score') {          // soft glow without shadowBlur
        ctx.globalAlpha = Math.max(0, fade) * 0.35;
        ctx.lineWidth = size * 0.42;
        ctx.strokeStyle = t.color;
        ctx.strokeText(t.str, 0, 0);
        ctx.globalAlpha = Math.max(0, fade);
        ctx.lineWidth = size * 0.16;
        ctx.strokeStyle = 'rgba(20,10,40,0.85)';
        ctx.strokeText(t.str, 0, 0);
      }
      ctx.fillStyle = t.style === 'score' ? '#fff' : g;
      ctx.fillText(t.str, 0, 0);
      ctx.restore();
    }
  }
}

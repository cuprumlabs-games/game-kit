/**
 * Synthesized sound (WebAudio, no asset files). Clears play notes from a
 * pentatonic scale that climb with the combo, so streaks sound musical.
 */

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export class Sound {
  constructor() { this.ctx = null; this.enabled = true; this.master = null; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
  }

  tone(freq, { dur = 0.15, type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.08, vol = 0.15, at = 0, freq = 1800 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + at;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start(t0);
  }

  note(semi, base = 523.25) { return base * Math.pow(2, semi / 12); }

  pick() { this.tone(880, { dur: 0.06, type: 'triangle', vol: 0.12, slide: 1.3 }); }
  cancel() { this.tone(330, { dur: 0.12, type: 'triangle', vol: 0.12, slide: 0.7 }); }

  place() {
    this.tone(180, { dur: 0.12, type: 'sine', vol: 0.35, slide: 0.55 });
    this.noise({ dur: 0.05, vol: 0.12, freq: 2400 });
  }

  clear(lines, combo) {
    const start = Math.min(PENTA.length - 4, Math.max(0, combo - 1));
    const n = Math.min(5, 2 + lines);
    for (let i = 0; i < n; i++) {
      const f = this.note(PENTA[start + i]);
      this.tone(f, { dur: 0.32, type: 'triangle', vol: 0.18, at: i * 0.055 });
      this.tone(f * 2, { dur: 0.2, type: 'sine', vol: 0.06, at: i * 0.055 });
    }
    this.noise({ dur: 0.25, vol: 0.08, freq: 5000, at: 0.02 });
  }

  perfect() {
    [0, 4, 7, 12, 16].forEach((s, i) => this.tone(this.note(s, 392), { dur: 0.7, type: 'triangle', vol: 0.16, at: 0.15 + i * 0.07 }));
  }

  revive() { [0, 7, 12].forEach((s, i) => this.tone(this.note(s, 440), { dur: 0.35, type: 'sine', vol: 0.2, at: i * 0.08 })); }

  gameOver() { [7, 4, 0, -5].forEach((s, i) => this.tone(this.note(s, 392), { dur: 0.4, type: 'triangle', vol: 0.16, at: i * 0.14 })); }

  coin() { this.tone(1318, { dur: 0.08, type: 'square', vol: 0.06 }); this.tone(1760, { dur: 0.2, type: 'square', vol: 0.06, at: 0.07 }); }

  click() { this.tone(660, { dur: 0.05, type: 'triangle', vol: 0.1 }); }
}

/** Haptics: Capacitor Haptics on device, navigator.vibrate fallback. */
export function makeHaptics(isEnabled) {
  const cap = () => window.Capacitor?.Plugins?.Haptics;
  const patterns = { light: 8, select: 4, medium: 14, heavy: [18, 30, 18], success: [10, 40, 16], error: [30, 50, 30] };
  return (kind) => {
    if (!isEnabled()) return;
    const h = cap();
    if (h) {
      if (kind === 'select') h.selectionChanged?.();
      else if (kind === 'success' || kind === 'error') h.notification?.({ type: kind.toUpperCase() });
      else h.impact?.({ style: kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT' });
      return;
    }
    navigator.vibrate?.(patterns[kind] || 10);
  };
}

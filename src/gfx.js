/** Color helpers and pre-rendered block sprites (drawn once per size/theme). */

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mix(hex, target, t) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export const lighten = (hex, t) => mix(hex, '#ffffff', t);
export const darken = (hex, t) => mix(hex, '#000000', t);

export function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * A glossy, bevelled block: base gradient, darker bottom bevel, light top
 * bevel, soft specular highlight and a thin inner rim. Rendered at device
 * resolution so it stays crisp on high-DPI phones.
 */
export function makeBlockSprite(color, size, dpr, { gray = false } = {}) {
  const px = Math.ceil(size * dpr);
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const base = gray ? '#6b6f80' : color;
  const g = size * 0.06;           // gap inside the cell
  const s = size - g * 2;
  const r = s * 0.2;

  // drop shadow under the block
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = s * 0.12;
  ctx.shadowOffsetY = s * 0.06;
  roundRect(ctx, g, g, s, s, r);
  ctx.fillStyle = darken(base, 0.35);
  ctx.fill();
  ctx.restore();

  // bottom bevel (body)
  roundRect(ctx, g, g, s, s, r);
  ctx.fillStyle = darken(base, 0.28);
  ctx.fill();

  // face
  const inset = s * 0.07;
  const face = ctx.createLinearGradient(0, g, 0, g + s);
  face.addColorStop(0, lighten(base, 0.28));
  face.addColorStop(0.5, base);
  face.addColorStop(1, darken(base, 0.12));
  roundRect(ctx, g + inset * 0.6, g + inset * 0.4, s - inset * 1.2, s - inset * 1.5, r * 0.85);
  ctx.fillStyle = face;
  ctx.fill();

  // specular highlight
  const hl = ctx.createLinearGradient(0, g, 0, g + s * 0.5);
  hl.addColorStop(0, 'rgba(255,255,255,0.55)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  roundRect(ctx, g + s * 0.14, g + s * 0.09, s * 0.72, s * 0.32, r * 0.7);
  ctx.fillStyle = hl;
  ctx.fill();

  // tiny glint
  ctx.beginPath();
  ctx.ellipse(g + s * 0.27, g + s * 0.2, s * 0.07, s * 0.045, -0.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fill();

  // inner rim
  roundRect(ctx, g + 0.5, g + 0.5, s - 1, s - 1, r);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  return cv;
}

/** Sprite cache keyed by theme + size, rebuilt on resize or theme change. */
export class SpriteBank {
  constructor() { this.key = ''; this.blocks = []; this.gray = null; }

  ensure(theme, size, dpr) {
    const key = `${theme.id}|${size.toFixed(2)}|${dpr}`;
    if (key === this.key) return;
    this.key = key;
    this.blocks = theme.blocks.map((c) => makeBlockSprite(c, size, dpr));
    this.gray = makeBlockSprite('#777', size, dpr, { gray: true });
  }
}

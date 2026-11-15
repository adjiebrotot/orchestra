import { CanvasTexture, SRGBColorSpace } from 'three';

/** The color of each lane, from the left (design 2.9). */
export const LANE_COLORS = ['#ff8a73', '#ffc861', '#62d6b4', '#93a9ff'] as const;

/** The body color of a gold note (design 2.9). */
export const GOLD_COLOR = '#ffe39a';

/** The gold of the app (`--accent` of `ui/ui.css`). */
export const ACCENT = '#e7b45a';

/** The color of a miss (`--danger` of `ui/ui.css`). */
export const DANGER = '#e0796a';

/** The size of a gem texture and its pad for the glow, in pixels. */
export const GEM_TEXTURE = { width: 192, height: 96, pad: 22 } as const;

/**
 * Mixes a color of the form `#rrggbb` with an alpha.
 *
 * @param color The color.
 * @param alpha The alpha, from 0 to 1.
 * @returns The CSS color.
 */
export function withAlpha(color: string, alpha: number): string {
  const value = Number.parseInt(color.slice(1), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${a.toFixed(3)})`;
}

/**
 * Makes a canvas and its 2D context for a texture.
 *
 * @param width The width, in pixels.
 * @param height The height, in pixels.
 * @returns The canvas and the context.
 * @throws Error if the browser has no 2D canvas.
 */
function textureCanvas(
  width: number,
  height: number,
): readonly [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) {
    throw new Error('The browser has no 2D canvas for the textures of the game.');
  }
  return [canvas, g];
}

/**
 * Makes a texture of a canvas in the sRGB color space.
 *
 * @param canvas The canvas.
 * @returns The texture.
 */
function textureOf(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Draws a five-point star.
 *
 * @param g The context.
 * @param x The middle.
 * @param y The middle.
 * @param radius The outer radius.
 * @param color The fill.
 */
function drawStar(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) {
      g.moveTo(px, py);
    } else {
      g.lineTo(px, py);
    }
  }
  g.closePath();
  g.fillStyle = color;
  g.fill();
}

/** The kinds of gem: the color of a lane, a gold note, or a missed note. */
export type GemKind = { readonly lane: number } | 'gold' | 'missed';

/**
 * Draws the stripes of the head of a roll on a gem: three bright slants (design 2.9).
 *
 * @param g The context.
 * @param x The left of the body.
 * @param y The top of the body.
 * @param w The width of the body.
 * @param h The height of the body.
 */
function drawRollStripes(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.clip();
  const step = w / 5;
  for (let i = 1; i <= 3; i++) {
    const cx = x + step * (i + 0.5);
    g.beginPath();
    g.moveTo(cx - h * 0.18, y + h);
    g.lineTo(cx + h * 0.06, y + h);
    g.lineTo(cx + h * 0.42, y);
    g.lineTo(cx + h * 0.18, y);
    g.closePath();
    g.fillStyle = 'rgba(255, 255, 255, 0.78)';
    g.fill();
  }
  g.restore();
}

/**
 * Makes the texture of a gem: a glossy capsule with a soft glow (design 2.9). The head of a roll
 * has bright slants.
 *
 * @param kind The kind of gem.
 * @param roll True for the head of a roll.
 * @returns The texture.
 */
export function gemTexture(kind: GemKind, roll = false): CanvasTexture {
  const [canvas, g] = textureCanvas(GEM_TEXTURE.width, GEM_TEXTURE.height);
  const { pad } = GEM_TEXTURE;
  const w = GEM_TEXTURE.width - 2 * pad;
  const h = GEM_TEXTURE.height - 2 * pad;
  const gold = kind === 'gold';
  const dim = kind === 'missed';
  const color = gold || dim ? GOLD_COLOR : (LANE_COLORS[kind.lane] ?? ACCENT);
  const body = (): void => {
    g.beginPath();
    g.roundRect(pad, pad, w, h, h / 2);
  };

  if (!dim) {
    g.shadowColor = withAlpha(gold ? '#ffd877' : color, 0.95);
    g.shadowBlur = 20;
  }
  body();
  const fill = g.createLinearGradient(0, pad, 0, pad + h);
  if (dim) {
    fill.addColorStop(0, '#6d655c');
    fill.addColorStop(1, '#3a342e');
  } else if (gold) {
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.45, '#fff3cf');
    fill.addColorStop(1, '#e2a23c');
  } else {
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.18, color);
    fill.addColorStop(1, color);
  }
  g.fillStyle = fill;
  g.fill();
  g.shadowBlur = 0;

  // The lower half is darker, so the gem reads as a round body.
  body();
  const shade = g.createLinearGradient(0, pad + h * 0.45, 0, pad + h);
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
  shade.addColorStop(1, dim ? 'rgba(0, 0, 0, 0.2)' : 'rgba(20, 8, 0, 0.35)');
  g.fillStyle = shade;
  g.fill();

  body();
  g.lineWidth = 3;
  g.strokeStyle = dim ? 'rgba(255, 240, 220, 0.18)' : 'rgba(255, 255, 255, 0.8)';
  g.stroke();

  g.beginPath();
  g.ellipse(pad + w / 2, pad + h * 0.3, w * 0.36, h * 0.16, 0, 0, Math.PI * 2);
  g.fillStyle = dim ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.55)';
  g.fill();

  if (roll) {
    drawRollStripes(g, pad, pad, w, h);
  } else if (gold) {
    drawStar(g, pad + w / 2, pad + h / 2 + 1, h * 0.34, '#b8741a');
  }
  return textureOf(canvas);
}

/**
 * Makes the texture of the pad of a lane: a capsule ring, with the key of the lane in it on a
 * keyboard (design 2.9).
 *
 * @param lane The lane.
 * @param pressed True for the pressed pad: filled and glowing.
 * @param key The key of the lane, or `null` on a touch screen.
 * @returns The texture.
 */
export function padTexture(lane: number, pressed: boolean, key: string | null): CanvasTexture {
  const [canvas, g] = textureCanvas(GEM_TEXTURE.width, GEM_TEXTURE.height);
  const { pad } = GEM_TEXTURE;
  const w = GEM_TEXTURE.width - 2 * pad;
  const h = GEM_TEXTURE.height - 2 * pad;
  const color = LANE_COLORS[lane] ?? ACCENT;
  g.beginPath();
  g.roundRect(pad, pad, w, h, h / 2);
  if (pressed) {
    g.shadowColor = color;
    g.shadowBlur = 22;
    g.fillStyle = withAlpha(color, 0.55);
  } else {
    g.fillStyle = 'rgba(14, 11, 9, 0.62)';
  }
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = pressed ? 6 : 4.5;
  g.strokeStyle = withAlpha(color, pressed ? 1 : 0.85);
  g.stroke();
  if (key) {
    g.font = `700 ${Math.round(h * 0.62)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = pressed ? '#1a140d' : 'rgba(239, 232, 220, 0.75)';
    g.fillText(key, pad + w / 2, pad + h / 2 + 1);
  }
  return textureOf(canvas);
}

/**
 * Makes the texture of a soft round glow: white in the middle, clear at the edge. The material
 * gives it its color.
 *
 * @returns The texture.
 */
export function glowTexture(): CanvasTexture {
  const size = 64;
  const [canvas, g] = textureCanvas(size, size);
  const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glow.addColorStop(0.25, 'rgba(255, 255, 255, 0.65)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  return textureOf(canvas);
}

/**
 * Makes the texture of a star flare: four thin soft rays and a bright core, for the glints on the
 * gems and the flares of a hit (design 2.9). The material gives it its color.
 *
 * @returns The texture.
 */
export function starTexture(): CanvasTexture {
  const size = 128;
  const half = size / 2;
  const [canvas, g] = textureCanvas(size, size);
  const core = g.createRadialGradient(half, half, 0, half, half, half * 0.42);
  core.addColorStop(0, 'rgba(255, 255, 255, 1)');
  core.addColorStop(0.3, 'rgba(255, 255, 255, 0.5)');
  core.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = core;
  g.fillRect(0, 0, size, size);
  for (const [w, h] of [
    [half, 3.2],
    [3.2, half],
  ] as const) {
    const ray = g.createRadialGradient(half, half, 0, half, half, half);
    ray.addColorStop(0, 'rgba(255, 255, 255, 1)');
    ray.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = ray;
    g.beginPath();
    g.ellipse(half, half, w, h, 0, 0, Math.PI * 2);
    g.fill();
  }
  return textureOf(canvas);
}

/**
 * Makes the texture of a thin ring, for the rings that grow from a pad after a hit.
 *
 * @returns The texture.
 */
export function ringTexture(): CanvasTexture {
  const size = 128;
  const [canvas, g] = textureCanvas(size, size);
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2);
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(255, 255, 255, 1)';
  g.shadowColor = 'rgba(255, 255, 255, 1)';
  g.shadowBlur = 8;
  g.stroke();
  return textureOf(canvas);
}

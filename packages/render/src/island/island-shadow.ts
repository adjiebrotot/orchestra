import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat } from 'three';

import { ISLAND_CASTS, SUN_DIRECTION, isLeafSurface, surfaceCover } from './island-mesh.ts';
import type { IslandFaces } from './island-mesh.ts';

/**
 * The shadow map of the sunny island (design 4.5, venues): the shadows of the sun on a level
 * plane, as a texture that the build of the island draws one time.
 */
const ISLAND_SHADOW = {
  /** In texels. */
  size: 1024,
  /**
   * The largest height above the plane of the lowest corner of a triangle that gives a contact
   * shade, in meters.
   */
  contactHeight: 0.2,
  /** The radius of one blur, in texels of the contact channel (half the side of the map). */
  contactBlur: 2,
} as const;

/** The square of the ground that a shadow map covers, and the height of its plane, in meters. */
export interface ShadowFrame {
  /** The least x of the square. */
  readonly x: number;
  /** The least z of the square. */
  readonly z: number;
  readonly span: number;
  readonly y: number;
}

/**
 * `p` holds the three corners in texels. `solid` takes the three weights, or is `null` for a solid
 * triangle.
 */
function fill(
  plane: Uint8Array,
  size: number,
  p: readonly [number, number, number, number, number, number],
  solid: ((w0: number, w1: number, w2: number) => boolean) | null,
): void {
  const [ax, ay, bx, by, cx, cy] = p;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-9) {
    return;
  }
  const x0 = Math.max(1, Math.floor(Math.min(ax, bx, cx)));
  const x1 = Math.min(size - 2, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(1, Math.floor(Math.min(ay, by, cy)));
  const y1 = Math.min(size - 2, Math.ceil(Math.max(ay, by, cy)));
  const scale = 1 / area;
  // A small margin closes the seam between two triangles of one surface.
  const margin = -0.02;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * scale;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * scale;
      const w2 = 1 - w0 - w1;
      if (w0 < margin || w1 < margin || w2 < margin) {
        continue;
      }
      if (solid && !solid(w0, w1, w2)) {
        continue;
      }
      plane[y * size + x] = 255;
    }
  }
}

/**
 * Marks the edges of a triangle, so that a face that stands upright leaves a line on the ground.
 */
function trace(
  plane: Uint8Array,
  size: number,
  p: readonly [number, number, number, number, number, number],
): void {
  for (let k = 0; k < 3; k++) {
    const ax = p[k * 2] ?? 0;
    const ay = p[k * 2 + 1] ?? 0;
    const bx = p[((k + 1) % 3) * 2] ?? 0;
    const by = p[((k + 1) % 3) * 2 + 1] ?? 0;
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
    for (let i = 0; i <= steps; i++) {
      const x = Math.floor(ax + ((bx - ax) * i) / steps);
      const y = Math.floor(ay + ((by - ay) * i) / steps);
      if (x >= 1 && x < size - 1 && y >= 1 && y < size - 1) {
        plane[y * size + x] = 255;
      }
    }
  }
}

function blur(plane: Uint8Array, size: number, radius: number): void {
  const line = new Float32Array(size);
  const width = radius * 2 + 1;
  for (const step of [1, size]) {
    const other = step === 1 ? size : 1;
    for (let row = 0; row < size; row++) {
      const start = row * other;
      for (let i = 0; i < size; i++) {
        line[i] = plane[start + i * step] ?? 0;
      }
      let sum = 0;
      for (let i = -radius; i <= radius; i++) {
        sum += line[Math.min(size - 1, Math.max(0, i))] ?? 0;
      }
      for (let i = 0; i < size; i++) {
        plane[start + i * step] = sum / width;
        sum +=
          (line[Math.min(size - 1, i + radius + 1)] ?? 0) - (line[Math.max(0, i - radius)] ?? 0);
      }
    }
  }
}

function soften(plane: Uint8Array, size: number): void {
  for (let y = 0; y < size; y++) {
    const row = y * size;
    let before = plane[row] ?? 0;
    let here = before;
    for (let x = 0; x < size; x++) {
      const after = plane[row + Math.min(x + 1, size - 1)] ?? 0;
      plane[row + x] = (before + here + after) / 3;
      before = here;
      here = after;
    }
  }
  let above = plane.slice(0, size);
  let current = new Uint8Array(size);
  for (let y = 0; y < size; y++) {
    const row = y * size;
    current.set(plane.subarray(row, row + size));
    const below = Math.min(y + 1, size - 1) * size;
    for (let x = 0; x < size; x++) {
      plane[row + x] = ((above[x] ?? 0) + (current[x] ?? 0) + (plane[below + x] ?? 0)) / 3;
    }
    [above, current] = [current, above];
  }
}

/**
 * Red holds the shadows of the still low parts, green the parts that sway, blue the still parts
 * above the deck of the pier, and alpha the contact shade around the foot of each low part.
 */
export function bakeShadowMap(frame: ShadowFrame, lists: readonly IslandFaces[]): DataTexture {
  const { size, contactHeight, contactBlur } = ISLAND_SHADOW;
  const count = size * size;
  const low = new Uint8Array(count);
  const sway = new Uint8Array(count);
  const tall = new Uint8Array(count);
  const half = size / 2;
  const contact = new Uint8Array(half * half);
  const planes = [null, low, sway, tall] as const;
  const runX = SUN_DIRECTION[0] / SUN_DIRECTION[1];
  const runZ = SUN_DIRECTION[2] / SUN_DIRECTION[1];
  const texels = size / frame.span;

  for (const list of lists) {
    const { positions, casts, surfaces, uvs } = list;
    for (let t = 0; t < casts.length; t++) {
      const plane = planes[casts[t] ?? 0];
      if (!plane) {
        continue;
      }
      const i = t * 9;
      const shadow: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
      const foot: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
      let lowest = Infinity;
      for (let k = 0; k < 3; k++) {
        const x = positions[i + k * 3] ?? 0;
        const y = positions[i + k * 3 + 1] ?? 0;
        const z = positions[i + k * 3 + 2] ?? 0;
        const rise = y - frame.y;
        shadow[k * 2] = (x - rise * runX - frame.x) * texels;
        shadow[k * 2 + 1] = (z - rise * runZ - frame.z) * texels;
        foot[k * 2] = (x - frame.x) * texels * 0.5;
        foot[k * 2 + 1] = (z - frame.z) * texels * 0.5;
        lowest = Math.min(lowest, rise);
      }
      const surface = surfaces[t * 3] ?? 0;
      const u0 = uvs[t * 6] ?? 0;
      const v0 = uvs[t * 6 + 1] ?? 0;
      const u1 = uvs[t * 6 + 2] ?? 0;
      const v1 = uvs[t * 6 + 3] ?? 0;
      const u2 = uvs[t * 6 + 4] ?? 0;
      const v2 = uvs[t * 6 + 5] ?? 0;
      fill(
        plane,
        size,
        shadow,
        isLeafSurface(surface)
          ? (w0, w1, w2) =>
              surfaceCover(surface, u0 * w0 + u1 * w1 + u2 * w2, v0 * w0 + v1 * w1 + v2 * w2) > 0
          : null,
      );
      if (casts[t] !== ISLAND_CASTS.sway && lowest < contactHeight) {
        fill(contact, half, foot, null);
        trace(contact, half, foot);
      }
    }
  }
  soften(low, size);
  soften(sway, size);
  soften(tall, size);
  blur(contact, half, contactBlur);
  blur(contact, half, contactBlur);

  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = low[i] ?? 0;
    data[i * 4 + 1] = sway[i] ?? 0;
    data[i * 4 + 2] = tall[i] ?? 0;
    data[i * 4 + 3] = contact[((i / size) >> 1) * half + ((i % size) >> 1)] ?? 0;
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

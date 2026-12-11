import type { PlacedBox } from '@pawchestra/core/models/footprint.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { StageClearance } from '@pawchestra/core/shots/clearance.ts';

/** In CSS pixels (design 2.5). */
export const CLICK_SLOP_PX = 4;

/** In CSS pixels on the canvas. */
export interface PointerPoint {
  readonly x: number;
  readonly y: number;
}

export function isClick(down: PointerPoint, up: PointerPoint): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_SLOP_PX;
}

/** In stage axes. */
export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

function rayBoxDistance(box: PlacedBox, ray: Ray): number | null {
  const [ox, oy, oz] = ray.origin;
  const [dx, dy, dz] = ray.direction;
  const rx = ox - box.x;
  const rz = oz - box.z;
  const midY = (box.minY + box.maxY) / 2;
  const origin = [rx * box.cos - rz * box.sin, oy - midY, rx * box.sin + rz * box.cos] as const;
  const direction = [dx * box.cos - dz * box.sin, dy, dx * box.sin + dz * box.cos] as const;
  const halves = [box.halfX, (box.maxY - box.minY) / 2, box.halfZ] as const;
  let enter = 0;
  let exit = Number.POSITIVE_INFINITY;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis] ?? 0;
    const d = direction[axis] ?? 0;
    const half = halves[axis] ?? 0;
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(o) > half) {
        return null;
      }
      continue;
    }
    const a = (-half - o) / d;
    const b = (half - o) / d;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) {
      return null;
    }
  }
  return enter;
}

/**
 * Finds the nearest player under a click (design 2.3): player index, `null` for empty space, or
 * `undefined` for the conductor. The ray passes through stands and risers, because the box of a
 * thin stand covers the player behind it.
 */
export function pickPlayer(clearance: StageClearance, ray: Ray): number | null | undefined {
  let nearest = Number.POSITIVE_INFINITY;
  let hit: number | null | undefined = null;
  for (const obstacle of clearance.obstacles) {
    if (obstacle.kind !== 'player' && obstacle.kind !== 'conductor') {
      continue;
    }
    for (const box of obstacle.boxes) {
      const distance = rayBoxDistance(box, ray);
      if (distance !== null && distance < nearest) {
        nearest = distance;
        hit = obstacle.kind === 'player' ? obstacle.owner : undefined;
      }
    }
  }
  return hit;
}

import { BufferAttribute, BufferGeometry } from 'three';

import { STAGE_CORNER_CUT, STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import { smoothstepBetween } from '@pawchestra/core/math.ts';

/**
 * The land and the sea of the sunny island (design 4.5, venues). The values are in meters, unless a
 * comment gives parts of the island unit `u` ({@link islandUnit}).
 */
export const ISLAND_LAND = {
  /** The smallest island unit, in meters, so that a small stage still stands on a wide beach. */
  minUnit: 9,
  /** The height of the water below the floor of the stage. */
  waterDrop: 0.42,
  /** The distance from the back edge of the stage to the shore, as a part of `u`. */
  back: 0.62,
  /** The distance from the side edges of the stage to the shore at the stage middle, as a part of `u`. */
  side: 1.0,
  /** The distance from the stage middle to the middle of the island, toward the front, as a part of `u`. */
  middle: 1.55,
  /**
   * The rocky point of the lighthouse at the back left: its distance past the left edge and past
   * the back edge of the stage, and its radius, as parts of `u`.
   */
  point: { x: 0.85, z: 1.85, radius: 0.42 },
  /**
   * The spit of sand that joins the point to the beach: the distance of its root past the left
   * edge and past the back edge of the stage, and its half width, as parts of `u`.
   */
  spit: { x: 0.35, z: 0.1, width: 0.2 },
  rays: 150,
  /**
   * The height of the top of the beach above the floor of the stage, the length over which it
   * rises, and the two lengths that make its foot at the water nearly flat, so the water runs far
   * up the sand and back.
   */
  beach: { top: 0.08, run: 2.1, flat: [0.4, 1.6] },
  /**
   * The sand that the wind piles against the posts of the deck. The drift is low, so that the
   * space under the deck stays open.
   */
  drift: { height: 0.08, reach: 1.1 },
  seabed: { slope: 0.32, depth: 3.5 },
  seaReach: 2400,
} as const;

export interface IslandPlan {
  readonly unit: number;
  /** The half of the stage side. */
  readonly half: number;
  /** The height of the foot of the stage. */
  readonly floor: number;
  /** The height of the still water. */
  readonly water: number;
  readonly center: readonly [number, number];
  readonly radii: readonly [number, number];
  /** The rocky point: x, z, and radius. */
  readonly point: readonly [number, number, number];
  /** The root of the spit on the beach (x, z), and its half width. */
  readonly spit: readonly [number, number, number];
  /** The distance from the middle of the island to the shore on each ray. */
  readonly shore: readonly number[];
  /**
   * The distance from the middle of the island to the end of the ground on each ray. It is more
   * than the shore on a ray beside the spit, so that the ground covers the land between two rays.
   */
  readonly landEnd: readonly number[];
}

export function islandUnit(stageSide: number): number {
  return Math.max(stageSide, ISLAND_LAND.minUnit);
}

function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/**
 * Returns a negative distance on the land and a positive distance in the sea, in meters.
 * `shoreAt()` of `SHORE_GLSL` (`scene/island-shaders.ts`) holds the same rule for the swash.
 */
export function shoreDistance(
  plan: Omit<IslandPlan, 'shore' | 'landEnd'>,
  x: number,
  z: number,
): number {
  const [cx, cz] = plan.center;
  const [a, b] = plan.radii;
  const dx = x - cx;
  const dz = z - cz;
  const r = Math.hypot(dx, dz);
  const phi = Math.atan2(dx, dz);
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const edge = 1 / Math.sqrt((s / a) ** 2 + (c / b) ** 2);
  const k = plan.unit / 9;
  const wave =
    k *
    (0.45 * Math.sin(3 * phi + 0.7) + 0.3 * Math.sin(5 * phi + 2.1) + 0.18 * Math.sin(11 * phi));
  // The wave is small behind the stage, so that the beach there keeps its width.
  const back = Math.max(0, -c);
  const ellipse = r - edge - wave * (1 - 0.8 * back ** 4);
  const [px, pz, pr] = plan.point;
  const point =
    Math.hypot(x - px, z - pz) - pr - 0.4 * k * Math.sin(Math.atan2(x - px, z - pz) * 4);
  const [sx, sz, sw] = plan.spit;
  const ax = px - sx;
  const az = pz - sz;
  const t = Math.min(1, Math.max(0, ((x - sx) * ax + (z - sz) * az) / (ax * ax + az * az)));
  const spit =
    Math.hypot(x - sx - ax * t, z - sz - az * t) - sw * (1 - 0.35 * Math.sin(Math.PI * t));
  return smoothMin(smoothMin(ellipse, spit, 4 * k), point, 3 * k);
}

export function planIsland(stageSide: number): IslandPlan {
  const unit = islandUnit(stageSide);
  const half = stageSide / 2;
  const land = ISLAND_LAND;
  const cz = land.middle * unit;
  const b = cz + half + land.back * unit;
  // The ellipse passes the side gap at the stage middle (z = 0).
  const a = (half + land.side * unit) / Math.sqrt(1 - (cz / b) ** 2);
  const floor = -STAGE_THICKNESS;
  const base = {
    unit,
    half,
    floor,
    water: floor - land.waterDrop,
    center: [0, cz] as const,
    radii: [a, b] as const,
    point: [
      -(half + land.point.x * unit),
      -(half + land.point.z * unit),
      land.point.radius * unit,
    ] as const,
    spit: [
      -(half + land.spit.x * unit),
      -(half + land.spit.z * unit),
      land.spit.width * unit,
    ] as const,
  };
  const shore: number[] = [];
  const landEnd: number[] = [];
  const limit = Math.max(a, b) * 1.6;
  for (let k = 0; k < land.rays; k++) {
    const phi = (k / land.rays) * Math.PI * 2;
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    // The land holds the middle. A ray that passes beside the spit can cross the shore more than
    // once. The shore of the ray is its first crossing, so that the sea covers the water between
    // the beach and the spit. The ground reaches the last land of the ray.
    let low = 0;
    let high = limit;
    let last = 0;
    let found = false;
    for (let r = 0.25; r < limit; r += 0.25) {
      if (shoreDistance(base, s * r, cz + c * r) < 0) {
        last = r;
      } else if (!found) {
        found = true;
        low = r - 0.25;
        high = r;
      }
    }
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (shoreDistance(base, s * mid, cz + c * mid) < 0) {
        low = mid;
      } else {
        high = mid;
      }
    }
    shore.push((low + high) / 2);
    landEnd.push(Math.max(last, (low + high) / 2));
  }
  // The land between two rays has no ground past the end of the shorter ray, so each ray takes the
  // longest end of the rays near it.
  const reachEnd = landEnd.map((_, k) => {
    let longest = 0;
    for (let d = -3; d <= 3; d++) {
      longest = Math.max(longest, landEnd[(k + d + land.rays) % land.rays]!);
    }
    return longest;
  });
  return { ...base, shore, landEnd: reachEnd };
}

/**
 * Returns a positive distance outside the octagon outline of the stage and a negative distance
 * inside, in meters.
 */
export function stageDistance(half: number, x: number, z: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const cut = STAGE_CORNER_CUT * 2 * half;
  const square = Math.max(ax, az) - half;
  const corner = (ax + az - (2 * half - cut)) / Math.SQRT2;
  return Math.max(square, corner);
}

/**
 * Returns a value from 0 at the shore to 1 at the top of the beach. `beachHeight()` of
 * `SHORE_GLSL` (`scene/island-shaders.ts`) holds the same rule for the swash.
 */
export function beachRise(inland: number): number {
  const { run, flat } = ISLAND_LAND.beach;
  const reach = (inland * (inland + flat[0])) / (inland + flat[1]);
  return 1 - Math.exp(-reach / run);
}

/** From -1 to 1. */
function duneNoise(x: number, z: number): number {
  return (
    0.55 * Math.sin(x * 0.23 + Math.sin(z * 0.17) * 1.3) * Math.cos(z * 0.19 - 0.6) +
    0.3 * Math.sin(x * 0.61 - z * 0.47 + 1.4) +
    0.15 * Math.sin(x * 1.37 + z * 1.11)
  );
}

interface GroundAt {
  readonly y: number;
  /** In meters, positive on the land. */
  readonly inland: number;
  /** From 0 to 1. */
  readonly grass: number;
  /** From 0 to 1. */
  readonly rock: number;
}

export function groundAt(
  plan: Omit<IslandPlan, 'shore' | 'landEnd'>,
  x: number,
  z: number,
): GroundAt {
  const inland = -shoreDistance(plan, x, z);
  const { beach, seabed } = ISLAND_LAND;
  const rise = plan.floor + beach.top - plan.water;
  let y =
    inland >= 0
      ? plan.water + rise * beachRise(inland)
      : plan.water - Math.min(seabed.depth, seabed.slope * -inland);
  const noise = duneNoise(x, z);
  const dunes = smoothstepBetween(6, 18, inland);
  y += dunes * (0.55 + 0.45 * noise) * 1.1;
  const foot = stageDistance(plan.half, x, z);
  // In front of the stage, under the steps and the start of the boardwalk, the ground rises over a
  // longer distance. With the short rise, the faces of the ground stood above the planks of the
  // boardwalk, because a face is flat between two rings.
  const open = z > 0 ? smoothstepBetween(0.9, 3.6, Math.abs(x)) : 1;
  const near = smoothstepBetween(0.35 + 0.3 * (1 - open), 3.2 + 1.6 * (1 - open), foot);
  y = plan.floor + (y - plan.floor) * near;
  const { drift } = ISLAND_LAND;
  const pile = 0.35 + 0.65 * (0.5 + 0.5 * duneNoise(x * 2.3 + 7, z * 2.3));
  y += drift.height * pile * open * (1 - smoothstepBetween(0, drift.reach, foot));
  const clear = foot - plan.unit * 0.75;
  const path = Math.abs(x) - 2.2 - 0.1 * Math.max(0, z - plan.half);
  const grass = smoothstepBetween(5, 9, Math.min(inland, clear * 2, path * 2 + 5) + noise * 3);
  const [px, pz, pr] = plan.point;
  const rock = 1 - smoothstepBetween(pr * 0.45, pr * 1.05, Math.hypot(x - px, z - pz));
  y += rock * 0.6 * plan.unit * 0.09 * Math.max(0, inland + 1) ** 0.5;
  return { y, inland, grass, rock };
}

function rayPoint(plan: IslandPlan, ray: number, r: number): [number, number] {
  const phi = (ray / plan.shore.length) * Math.PI * 2;
  return [plan.center[0] + Math.sin(phi) * r, plan.center[1] + Math.cos(phi) * r];
}

/**
 * Uses rings at the same distances on each ray, so that no face shears between two rays with
 * shores at other distances. The attribute `land` holds distance inland, grass, and rock.
 */
export function groundGeometry(plan: IslandPlan): BufferGeometry {
  const rays = plan.shore.length;
  const reach = Math.max(...plan.landEnd) + 7;
  const near = plan.center[1] - plan.half - plan.unit * 0.4;
  const far = plan.center[1] + plan.half + plan.unit * 1.2;
  const rings: number[] = [];
  for (let r = 2; r < reach; r += r < near ? 2 : r < far ? 0.9 : 1.8) {
    rings.push(r);
  }
  rings.push(reach);
  const positions: number[] = [];
  const lands: number[] = [];
  const index: number[] = [];
  const push = (x: number, z: number): void => {
    const ground = groundAt(plan, x, z);
    positions.push(x, ground.y, z);
    lands.push(ground.inland, ground.grass, ground.rock);
  };
  for (let k = 0; k < rays; k++) {
    const end = plan.landEnd[k]! + 7;
    for (const r of rings) {
      const [x, z] = rayPoint(plan, k, Math.min(r, end));
      push(x, z);
    }
  }
  const count = rings.length;
  for (let k = 0; k < rays; k++) {
    const j = (k + 1) % rays;
    for (let i = 0; i < count - 1; i++) {
      // The rings past the end of both rays lie on their ends: they give no face.
      const r = rings[i]!;
      if (r >= plan.landEnd[k]! + 7 && r >= plan.landEnd[j]! + 7) {
        continue;
      }
      const a = k * count + i;
      const b = j * count + i;
      const c = k * count + i + 1;
      const d = j * count + i + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const middle = positions.length / 3;
  push(plan.center[0], plan.center[1]);
  for (let k = 0; k < rays; k++) {
    const j = (k + 1) % rays;
    index.push(middle, k * count, j * count);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('land', new BufferAttribute(new Float32Array(lands), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * The sea stays out from under the land, so that it does not cover the far beach where both lie
 * past the far plane.
 */
export function seaGeometry(plan: IslandPlan): BufferGeometry {
  const rays = plan.shore.length;
  const steps = [
    // The sea starts 3 m inland, because the swash runs up the sand and a ray can meet the shore at
    // a slant. A shorter start left a straight gap beside the spit.
    -3.2,
    -2,
    -1,
    0,
    0.6,
    1.3,
    2.1,
    3,
    4,
    5.2,
    6.5,
    8,
    9.6,
    11.4,
    13.4,
    15.6,
    18,
    20.8,
    24,
    28,
    33,
    39,
    47,
    58,
    75,
    100,
    140,
    210,
    330,
    550,
    950,
    1600,
    ISLAND_LAND.seaReach,
  ];
  const positions: number[] = [];
  const shores: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < rays; k++) {
    // A ray can run through the root of the spit while the rays beside it meet the shore much
    // nearer. The inland rings of this ray then reach back to the nearest shore of its neighbors,
    // so that the sea covers the water in the notch beside the spit.
    let nearest = plan.shore[k]!;
    for (let d = -4; d <= 4; d++) {
      nearest = Math.min(nearest, plan.shore[(k + d + rays) % rays]!);
    }
    const reach = plan.shore[k]! - nearest;
    for (const g of steps) {
      const r = plan.shore[k]! + g + (g < 0 ? -(reach * g) / steps[0]! : 0);
      const [x, z] = rayPoint(plan, k, r);
      positions.push(x, plan.water, z);
      // Near the island, the true distance to the shore: a ray can pass close to the spit or the
      // point beside it.
      shores.push(
        g < 60 ? (g < 0 ? shoreDistance(plan, x, z) : Math.min(g, shoreDistance(plan, x, z))) : g,
      );
    }
  }
  const count = steps.length;
  for (let k = 0; k < rays; k++) {
    const j = (k + 1) % rays;
    for (let i = 0; i < count - 1; i++) {
      const a = k * count + i;
      const b = j * count + i;
      const c = k * count + i + 1;
      const d = j * count + i + 1;
      // The diagonal of each quad turns from ray to ray, so the waves show no long straight lines.
      if ((i + k) % 2 === 0) {
        index.push(a, c, b, b, c, d);
      } else {
        index.push(a, c, d, a, d, b);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('shore', new BufferAttribute(new Float32Array(shores), 1));
  geometry.setIndex(index);
  return geometry;
}

import { Vector2 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { addColumn } from './hall-balcony.ts';
import { addLamp } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { COVE, addCove, coveEdge } from './hall-cove.ts';
import type { PlanPoint } from './hall-cove.ts';
import { addBox, addFacing, addPrism } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { oddBays, roomCenter } from './hall-room.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { CHANDELIER_SLOTS, FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import { splayWalls } from './hall-splay.ts';

/** The values of the ceiling and its chandeliers, as parts of the hall unit (design 4.5, hall). */
export const CEILING = {
  coffer: 0.4,
  /**
   * The depth under the plane of the ceiling, and the half width and the drop of the gilded boss
   * where two beams cross.
   */
  beam: { width: 0.06, depth: 0.03, boss: 0.022, drop: 0.008 },
  /**
   * A chandelier of crystal on gilded rings, as the chandeliers of the Golden Hall of Vienna. It
   * hangs close under the ceiling, so that it does not hide the top of the organ from the seats.
   * Each tier gives its distance under the top ring.
   */
  chandelier: {
    drop: 0.03,
    rose: { radius: 0.03, height: 0.008 },
    tiers: [
      { down: 0, radius: 0.036, lamps: 0, drops: 12 },
      { down: 0.06, radius: 0.074, lamps: 6, drops: 24 },
      { down: 0.12, radius: 0.105, lamps: 12, drops: 36 },
      { down: 0.175, radius: 0.055, lamps: 0, drops: 16 },
    ],
    band: 0.006,
    strings: 12,
    beads: 5,
    sag: 0.025,
    pendant: 0.05,
    /** The distance of the top of the pendant drop under the foot of the stem. */
    pendantGap: 0.02,
  },
  /**
   * The cornice at the foot of the cove ({@link COVE}): three steps from the top down, each with
   * its distances under the foot of the cove.
   */
  cornice: [
    { low: 0.012, high: 0, out: 0.04, gilded: false },
    { low: 0.02, high: 0.012, out: 0.028, gilded: true },
    { low: 0.032, high: 0.02, out: 0.014, gilded: false },
  ],
  /** The half width and the half height of a drop. */
  drop: { radius: 0.0045, height: 0.014 },
  /** The half width and the half height of a bead. */
  bead: { radius: 0.003, height: 0.004 },
} as const;

/** In meters. */
export interface CeilingPlan {
  /** The width along x, and along z. */
  readonly coffer: readonly [number, number];
  /** The x and the z of each chandelier. */
  readonly chandeliers: readonly (readonly [number, number])[];
}

/**
 * Gives the plan of the ceiling. An odd number of coffers fills each direction, so that the middle
 * coffer stands at the middle of the room.
 */
export function ceilingPlan(room: HallRoom): CeilingPlan {
  const width = room.x1 - room.x0;
  const length = room.z1 - room.z0;
  const wanted = CEILING.coffer * room.unit;
  const countX = oddBays(width, wanted);
  const countZ = oddBays(length, wanted);
  const [centerX] = roomCenter(room);
  const chandeliers: [number, number][] = [];
  for (let k = 1; k < countZ && chandeliers.length < CHANDELIER_SLOTS; k += 2) {
    chandeliers.push([centerX, room.z0 + ((k + 0.5) * length) / countZ]);
  }
  return { coffer: [width / countX, length / countZ], chandeliers };
}

/**
 * Adds a flat strip with a face up and a face down, so that it shows from below and from above.
 * `color` is linear.
 */
function addStrip(
  list: TriangleList,
  from: readonly [number, number],
  to: readonly [number, number],
  width: number,
  y: number,
  color: Rgb,
): void {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz) || 1;
  const px = (-dz / length) * (width / 2);
  const pz = (dx / length) * (width / 2);
  const corners: [Vec3, Vec3, Vec3, Vec3] = [
    [from[0] - px, y, from[1] - pz],
    [to[0] - px, y, to[1] - pz],
    [to[0] + px, y, to[1] + pz],
    [from[0] + px, y, from[1] + pz],
  ];
  addFacing(list, corners, color, HALL_KIND.chandelier, [0, 1, 0]);
  addFacing(list, corners, color, HALL_KIND.chandelier, [0, -1, 0]);
}

/** The linear color of the crystal, above 1 for the bloom. No part of the hall is cool. */
const CRYSTAL: Rgb = [2.1, 1.75, 1.2];

/**
 * Adds a crystal drop that hangs from `top`. `size` is the half width and the half height, in
 * meters.
 */
function addDrop(list: TriangleList, top: Vec3, size: readonly [number, number]): void {
  const [x, y, z] = top;
  const [radius, height] = size;
  const apex: Vec3 = [x, y, z];
  const tip: Vec3 = [x, y - 2 * height, z];
  const mid = y - 0.7 * height;
  const ring: Vec3[] = [
    [x + radius, mid, z],
    [x, mid, z + radius],
    [x - radius, mid, z],
    [x, mid, z - radius],
  ];
  for (let i = 0; i < 4; i++) {
    const a = ring[i] ?? apex;
    const b = ring[(i + 1) % 4] ?? apex;
    list.add([a, apex, b], CRYSTAL, [x, z], HALL_KIND.chandelier, [0, 0, 0]);
    list.add([a, b, tip], CRYSTAL, [x, z], HALL_KIND.chandelier, [0, 0, 0]);
  }
}

export interface ChandelierLamps {
  readonly bodies: TriangleList;
  readonly list: HallLamp[];
  /** In linear values. */
  readonly color: Rgb;
  /** In meters. */
  readonly radius: number;
  /** In meters. */
  readonly glow: number;
}

function addRing(
  list: TriangleList,
  place: readonly [number, number],
  y: number,
  radius: number,
  unit: number,
  palette: HallPalette,
): void {
  const steps = 24;
  const band = CEILING.chandelier.band * unit;
  const at = (k: number, yy: number): Vec3 => {
    const angle = (k / steps) * 2 * Math.PI;
    return [place[0] + radius * Math.cos(angle), yy, place[1] + radius * Math.sin(angle)];
  };
  for (let k = 0; k < steps; k++) {
    const angle = ((k + 0.5) / steps) * 2 * Math.PI;
    addFacing(
      list,
      [at(k, y), at(k + 1, y), at(k + 1, y + band), at(k, y + band)],
      palette.gold,
      HALL_KIND.chandelier,
      [Math.cos(angle), 0, Math.sin(angle)],
    );
    const a = at(k, y);
    const b = at(k + 1, y);
    addStrip(list, [a[0], a[2]], [b[0], b[2]], 0.004 * unit, y, palette.gold);
  }
}

function addBeads(
  list: TriangleList,
  from: Vec3,
  to: Vec3,
  sag: number,
  count: number,
  size: readonly [number, number],
): void {
  for (let j = 1; j <= count; j++) {
    const t = j / (count + 1);
    const top: Vec3 = [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t - 4 * sag * t * (1 - t),
      from[2] + (to[2] - from[2]) * t,
    ];
    addDrop(list, top, size);
  }
}

function addChandelier(
  list: TriangleList,
  lamps: ChandelierLamps,
  room: HallRoom,
  place: readonly [number, number],
  palette: HallPalette,
): void {
  const { unit, top } = room;
  const spec = CEILING.chandelier;
  const hang = top - spec.drop * unit;
  const rose = spec.rose;
  addColumn(
    list,
    place,
    rose.radius * unit,
    top - rose.height * unit,
    top,
    palette,
    HALL_KIND.chandelier,
  );
  addColumn(list, place, 0.004 * unit, hang, top, palette, HALL_KIND.chandelier);
  const last = spec.tiers.at(-1);
  const bottom = hang - (last?.down ?? 0) * unit;
  addColumn(list, place, 0.006 * unit, bottom, hang, palette, HALL_KIND.chandelier);
  const ring = (tier: (typeof spec.tiers)[number], k: number, count: number, lift = 0): Vec3 => {
    const angle = (k / count) * 2 * Math.PI;
    const radius = tier.radius * unit;
    return [
      place[0] + radius * Math.cos(angle),
      hang - tier.down * unit + lift,
      place[1] + radius * Math.sin(angle),
    ];
  };
  const drop = [CEILING.drop.radius * unit, CEILING.drop.height * unit] as const;
  const bead = [CEILING.bead.radius * unit, CEILING.bead.height * unit] as const;
  for (const tier of spec.tiers) {
    const y = hang - tier.down * unit;
    addRing(list, place, y, tier.radius * unit, unit, palette);
    for (let k = 0; k < tier.drops; k++) {
      const long = k % 2 === 0 ? 1.6 : 1;
      addDrop(lamps.bodies, ring(tier, k + 0.5, tier.drops, -0.002 * unit), [
        drop[0],
        drop[1] * long,
      ]);
    }
    for (let k = 0; k < tier.lamps; k++) {
      const center = ring(tier, k, tier.lamps, 0.012 * unit);
      lamps.list.push({ center, glow: lamps.glow, solid: true });
      addLamp(lamps.bodies, center, lamps.radius * 0.7, lamps.color, HALL_KIND.chandelier);
      addColumn(
        list,
        [center[0], center[2]],
        0.003 * unit,
        y,
        center[1],
        palette,
        HALL_KIND.chandelier,
      );
    }
  }
  const [first, , widest] = spec.tiers;
  if (first && widest) {
    for (let k = 0; k < spec.strings; k++) {
      const from = ring(first, k + 0.5, spec.strings, -0.004 * unit);
      const to = ring(widest, k + 0.5, spec.strings, 0.004 * unit);
      addBeads(lamps.bodies, from, to, -0.008 * unit, spec.beads, bead);
    }
    for (let k = 0; k < widest.lamps; k++) {
      const from = ring(widest, k, widest.lamps, -0.004 * unit);
      const to = ring(widest, k + 1, widest.lamps, -0.004 * unit);
      addBeads(lamps.bodies, from, to, spec.sag * unit, spec.beads, bead);
    }
  }
  const hub: Vec3 = [place[0], hang - 0.09 * unit, place[1]];
  lamps.list.push({ center: hub, glow: lamps.glow, solid: true });
  addLamp(lamps.bodies, hub, lamps.radius * 1.2, lamps.color, HALL_KIND.chandelier);
  addLamp(
    lamps.bodies,
    [place[0], bottom - 0.01 * unit, place[1]],
    0.012 * unit,
    CRYSTAL,
    HALL_KIND.chandelier,
  );
  addDrop(
    lamps.bodies,
    [place[0], bottom - spec.pendantGap * unit, place[1]],
    [drop[0] * 1.8, (spec.pendant * unit) / 2],
  );
}

/**
 * Gives the height of the tip of the pendant drop, in meters. A drop reaches twice its height
 * parameter under its top (`addDrop()`), so the pendant ends a full
 * {@link CEILING}.chandelier.pendant under its top.
 */
export function chandelierBottom(room: HallRoom): number {
  const spec = CEILING.chandelier;
  const stem = spec.drop + (spec.tiers.at(-1)?.down ?? 0);
  return room.top - (stem + spec.pendantGap + spec.pendant) * room.unit;
}

export interface CeilingUniforms {
  /**
   * The depth of a beam under the plane of the ceiling, and the height of that plane, in meters.
   */
  readonly uBeam: { value: Vector2 };
}

export function ceilingUniforms(room: HallRoom): CeilingUniforms {
  return { uBeam: { value: new Vector2(CEILING.beam.depth * room.unit, room.top) } };
}

/**
 * Gives the part of a line on the plan that lies inside a convex outline. `axis` is 0 for a line
 * of fixed x that runs along z, and 1 for a line of fixed z that runs along x.
 */
function spanInside(
  edge: readonly PlanPoint[],
  axis: 0 | 1,
  at: number,
): readonly [number, number] | undefined {
  const other = axis === 0 ? 1 : 0;
  const hits: number[] = [];
  for (const [i, a] of edge.entries()) {
    const b = edge[(i + 1) % edge.length] ?? a;
    const da = a[axis] - at;
    const db = b[axis] - at;
    if (da * db <= 0 && da !== db) {
      const t = da / (da - db);
      hits.push(a[other] + (b[other] - a[other]) * t);
    }
  }
  return hits.length < 2 ? undefined : [Math.min(...hits), Math.max(...hits)];
}

/**
 * Adds the beams and the gilded bosses of the coffered ceiling. The beams have the kind `ceiling`
 * and the bosses have the kind `cove`, so both take the light of the ceiling. The parts have no
 * top face, so a camera above the room sees through them.
 */
function addBeams(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, top, x0, z0 } = room;
  const [width, length] = ceilingPlan(room).coffer;
  const edge = coveEdge(room);
  const half = (CEILING.beam.width * unit) / 2;
  const foot = top - CEILING.beam.depth * unit;
  const xs: number[] = [];
  const zs: number[] = [];
  for (let x = x0 + width; x < room.x1 - width / 2; x += width) {
    xs.push(x);
  }
  for (let z = z0 + length; z < room.z1 - length / 2; z += length) {
    zs.push(z);
  }
  for (const x of xs) {
    const span = spanInside(edge, 0, x);
    if (span) {
      addBox(
        list,
        [x - half, foot, span[0]],
        [x + half, top, span[1]],
        palette.plaster,
        HALL_KIND.ceiling,
        ['+y'],
      );
    }
  }
  for (const z of zs) {
    const span = spanInside(edge, 1, z);
    if (span) {
      addBox(
        list,
        [span[0], foot, z - half],
        [span[1], top, z + half],
        palette.plaster,
        HALL_KIND.ceiling,
        ['+y'],
      );
    }
  }
  const boss = CEILING.beam.boss * unit;
  const drop = CEILING.beam.drop * unit;
  for (const x of xs) {
    const span = spanInside(edge, 0, x);
    for (const z of zs) {
      if (span && z > span[0] && z < span[1]) {
        addBox(
          list,
          [x - boss, foot - drop, z - boss],
          [x + boss, foot, z + boss],
          palette.gold,
          HALL_KIND.cove,
          ['+y'],
        );
      }
    }
  }
}

/**
 * Adds the ceiling (design 4.5, hall). A camera above the room sees through the ceiling, because
 * its face turns down.
 */
export function addCeiling(
  list: TriangleList,
  lamps: ChandelierLamps,
  room: HallRoom,
  palette: HallPalette,
): void {
  const { x0, x1, z0, z1, top } = room;
  addFacing(
    list,
    [
      [x0, top, z0],
      [x1, top, z0],
      [x1, top, z1],
      [x0, top, z1],
    ],
    palette.wood,
    HALL_KIND.ceiling,
    [0, -1, 0],
  );
  addBeams(list, room, palette);
  addCove(list, room, palette);
  addCornice(list, room, palette);
  for (const place of ceilingPlan(room).chandeliers) {
    addChandelier(list, lamps, room, place, palette);
  }
}

/**
 * Adds the cornice at the foot of the cove. A run along a slat wall reaches past its two ends by
 * its reach, so that it meets the runs of the walls beside it with no gap. The faces are fixed
 * ({@link FIXED_KIND}): they stand on a wall.
 */
function addCornice(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, x0, x1, z0, z1 } = room;
  const top = room.top - COVE.height * unit;
  const kind = HALL_KIND.ornament + FIXED_KIND;
  for (const step of CEILING.cornice) {
    const low = top - step.low * unit;
    const high = top - step.high * unit;
    const out = step.out * unit;
    const color = step.gilded ? palette.gold : palette.plaster;
    addBox(list, [x0, low, z0], [x1, high, z0 + out], color, kind, ['-z', '+y']);
    addBox(list, [x0, low, z1 - out], [x1, high, z1], color, kind, ['+z', '+y']);
    addBox(list, [x0, low, z0], [x0 + out, high, z1], color, kind, ['-x', '+y']);
    addBox(list, [x1 - out, low, z0], [x1, high, z1], color, kind, ['+x', '+y']);
    for (const wall of splayWalls(room)) {
      const span = { s: [-out, wall.length + out], d: [0, out], y: [low, high] } as const;
      addPrism(list, wall.frame, span, color, kind, ['back', 'top']);
    }
  }
}

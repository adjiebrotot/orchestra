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
  /** The wanted width of a coffer of the ceiling. */
  coffer: 0.4,
  /**
   * A beam between two coffers: its width and its depth under the plane of the ceiling, and the
   * half width and the drop of the gilded boss where two beams cross.
   */
  beam: { width: 0.06, depth: 0.03, boss: 0.022, drop: 0.008 },
  /**
   * A chandelier of crystal on gilded rings, as the chandeliers of the Golden Hall of Vienna. It
   * hangs close under the ceiling, so that it does not hide the top of the organ from the seats.
   * It has the length of its chain from the ceiling to its top ring, the radius and the height of
   * the gilded rose on the ceiling, and the tiers from the top down. Each tier is a gilded ring:
   * its distance under the top ring, its radius, the number of lamps on it, and the number of
   * crystal drops that hang from it.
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
    /** The height of the gilded band of a ring. */
    band: 0.006,
    /** The number of strings of crystal beads from the top ring to the widest ring. */
    strings: 12,
    /** The number of beads on a string or on a swag. */
    beads: 5,
    /** How far a swag of beads between two lamps of the widest ring sags at its middle. */
    sag: 0.025,
    /** The length of the pendant drop under the lowest ring. */
    pendant: 0.05,
    /** The distance of the top of the pendant drop under the foot of the stem. */
    pendantGap: 0.02,
  },
  /**
   * The cornice around the top of the walls, at the foot of the cove ({@link COVE}): three steps,
   * each with its distance under the foot of the cove, its height, and how far it stands out from
   * the wall. The steps go from the top down.
   */
  cornice: [
    { low: 0.012, high: 0, out: 0.04, gilded: false },
    { low: 0.02, high: 0.012, out: 0.028, gilded: true },
    { low: 0.032, high: 0.02, out: 0.014, gilded: false },
  ],
  /** The crystal drops of a chandelier: the half width of a drop, and its half height. */
  drop: { radius: 0.0045, height: 0.014 },
  /** The crystal beads of the strings and the swags: the half width, and the half height. */
  bead: { radius: 0.003, height: 0.004 },
} as const;

/** The plan of the ceiling in meters. */
export interface CeilingPlan {
  /** The width of a coffer along x, and along z. */
  readonly coffer: readonly [number, number];
  /** The x and the z of each chandelier: the middle of a coffer in the middle column. */
  readonly chandeliers: readonly (readonly [number, number])[];
}

/**
 * Gives the plan of the ceiling. A whole and odd number of coffers fills each direction, so that
 * the middle coffer stands at the middle of the room. A chandelier hangs in the middle of every
 * second coffer along the middle column.
 *
 * @param room The plan of the room.
 * @returns The plan.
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
 * Adds a flat strip between two points on the floor plan at one height: a face that turns up and
 * a face that turns down, so that the strip shows from below and from above.
 *
 * @param list The triangles of the shell.
 * @param from The x and the z of the start.
 * @param to The x and the z of the end.
 * @param width The width of the strip.
 * @param y The height.
 * @param color The linear color.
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

/**
 * The linear color of the crystal of a chandelier: a warm champagne white, above 1 for the bloom.
 * No part of the hall is cool.
 */
const CRYSTAL: Rgb = [2.1, 1.75, 1.2];

/**
 * Adds a crystal drop: a long octahedron that hangs from its top.
 *
 * @param list The triangles of the bright bodies.
 * @param top The x, the height, and the z of the top of the drop.
 * @param size The half width and the height of the drop, in meters.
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

/** The bodies and the glows of the lamps of the chandeliers. */
export interface ChandelierLamps {
  /** The triangles of the bright bodies of the lamps. */
  readonly bodies: TriangleList;
  /** The lamps, for their glows. */
  readonly list: HallLamp[];
  /** The linear color of a lamp. */
  readonly color: Rgb;
  /** The radius of the body of a lamp, in meters. */
  readonly radius: number;
  /** The radius of the soft glow of a lamp, in meters. */
  readonly glow: number;
}

/**
 * Adds a gilded ring of a chandelier: a band that faces out, and a flat strip at its foot, so that
 * it shows from the side and from below.
 *
 * @param list The triangles of the shell.
 * @param place The x and the z of the chandelier.
 * @param y The height of the foot of the band.
 * @param radius The radius of the ring.
 * @param unit The hall unit.
 * @param palette The colors.
 */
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

/**
 * Adds a row of crystal beads along a curve.
 *
 * @param list The triangles of the bright bodies.
 * @param from The start of the curve.
 * @param to The end of the curve.
 * @param sag How far the curve sags at its middle, in meters.
 * @param count The number of beads.
 * @param size The half width and the half height of a bead, in meters.
 */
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

/**
 * Adds a chandelier: a gilded rose on the ceiling, a short chain, and tiers of gilded rings around
 * a gilded stem. Crystal drops of two lengths hang from each ring, strings of crystal beads run
 * from the top ring to the widest ring, and a swag of beads hangs between two lamps of the widest
 * ring. A crystal ball and a long pendant drop end the stem.
 *
 * @param list The triangles of the shell, for the frame.
 * @param lamps The bodies and the glows of the lamps.
 * @param room The plan.
 * @param place The x and the z of the chandelier.
 * @param palette The colors.
 */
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
  // The hub lamp in the middle of the tiers, and the crystal ball and the pendant at the foot.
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
 * Gives the height of the lowest point of a chandelier: the tip of its pendant drop. A drop
 * reaches twice its height parameter under its top (`addDrop()`), so the pendant ends a full
 * {@link CEILING}.chandelier.pendant under its top.
 *
 * @param room The plan.
 * @returns The height, in meters.
 */
export function chandelierBottom(room: HallRoom): number {
  const spec = CEILING.chandelier;
  const stem = spec.drop + (spec.tiers.at(-1)?.down ?? 0);
  return room.top - (stem + spec.pendantGap + spec.pendant) * room.unit;
}

/** The uniforms of the shell shader for the beams of the ceiling. */
export interface CeilingUniforms {
  /** The depth of a beam under the plane of the ceiling, and the height of that plane, in meters. */
  readonly uBeam: { value: Vector2 };
}

/**
 * Gives the uniforms of the shell shader for the beams of the ceiling.
 *
 * @param room The plan.
 * @returns The uniforms.
 */
export function ceilingUniforms(room: HallRoom): CeilingUniforms {
  return { uBeam: { value: new Vector2(CEILING.beam.depth * room.unit, room.top) } };
}

/**
 * Gives the part of a line on the plan that lies inside a convex outline: the least and the
 * largest value along the line.
 *
 * @param edge The convex outline.
 * @param axis 0 for a line of fixed x that runs along z, 1 for a line of fixed z that runs along x.
 * @param at The fixed value of the line.
 * @returns The first and the last value along the line, or undefined when the line misses.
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
 * Adds the beams of the coffered ceiling: a beam of ivory under each line between two coffers,
 * from the inner edge of the cove to the other edge, and a gilded boss where two beams cross. The
 * beams have the kind `ceiling`, so the shader draws their gilded beads and they take the light of
 * the ceiling. A boss has the kind `cove` with the color of the gold, so it also takes that light.
 * The parts have no top face, so a camera above the room sees through them.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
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
 * Adds the ceiling (design 4.5, hall): one quad that turns down, which the shader draws as coffers,
 * and the chandeliers that hang from it. A camera above the room sees through the ceiling, because
 * its face turns down.
 *
 * @param list The triangles of the shell.
 * @param lamps The bodies and the glows of the lamps of the chandeliers.
 * @param room The plan.
 * @param palette The colors.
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
 * Adds the cornice around the top of the four walls and of the two slat walls, at the foot of the
 * cove: three steps that stand out more and more toward the cove. A run along a slat wall reaches past its two ends
 * by its reach, so that it meets the runs of the walls beside it with no gap. The faces are fixed
 * ({@link FIXED_KIND}): they stand on a wall.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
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

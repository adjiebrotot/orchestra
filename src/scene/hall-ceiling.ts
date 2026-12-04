import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addColumn } from './hall-balcony.ts';
import { addLamp } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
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
   * A chandelier, as a bell of crystal (the Golden Hall of Vienna, the Konzerthaus in Berlin). It
   * has the distance from the ceiling to the top of the bell, the profile of the bell, the number
   * of its facets, the width of the strips of its ring, the number of lamps on the ring, and the
   * number of crystal drops that hang from the ring.
   */
  chandelier: {
    drop: 0.32,
    bell: [
      { down: 0, radius: 0.016 },
      { down: 0.052, radius: 0.052 },
      { down: 0.117, radius: 0.081 },
      { down: 0.19, radius: 0.099 },
      { down: 0.25, radius: 0.107 },
    ],
    facets: 14,
    strip: 0.01,
    lamps: 12,
    fringe: 28,
  },
  /**
   * The cornice around the top of the walls: three steps, each with its distance under the top,
   * its height, and how far it stands out from the wall. The steps go from the top down.
   */
  cornice: [
    { low: 0.012, high: 0, out: 0.04, gilded: false },
    { low: 0.02, high: 0.012, out: 0.028, gilded: true },
    { low: 0.032, high: 0.02, out: 0.014, gilded: false },
  ],
  /** The crystal drops of a chandelier: the half width of a drop, and its half height. */
  drop: { radius: 0.0045, height: 0.014 },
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

/** The linear color of the bowl under a bell: a warm white, for the light of its lamps. */
const BOWL: Rgb = [2.4, 2, 1.5];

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
 * Adds the bell of a chandelier: a faceted body of crystal that widens from the top to the rim,
 * with a facet that is darker next to each lighter one, and a bowl of warm light under it. The
 * faces are bright bodies, as the crystal drops.
 *
 * @param list The triangles of the bright bodies.
 * @param place The x and the z of the chandelier.
 * @param top The height of the top of the bell.
 * @param unit The hall unit.
 * @returns The height of the rim and its radius.
 */
function addBell(
  list: TriangleList,
  place: readonly [number, number],
  top: number,
  unit: number,
): readonly [rim: number, radius: number] {
  const { bell, facets } = CEILING.chandelier;
  const at = (ring: number, facet: number): Vec3 => {
    const spot = bell[ring] ?? bell[0];
    const angle = (facet / facets) * 2 * Math.PI;
    const radius = (spot?.radius ?? 0) * unit;
    return [
      place[0] + radius * Math.cos(angle),
      top - (spot?.down ?? 0) * unit,
      place[1] + radius * Math.sin(angle),
    ];
  };
  for (let ring = 0; ring + 1 < bell.length; ring++) {
    for (let facet = 0; facet < facets; facet++) {
      const angle = ((facet + 0.5) / facets) * 2 * Math.PI;
      const tone = 0.72 + 0.28 * ((ring + facet) % 2);
      const color: Rgb = [CRYSTAL[0] * tone, CRYSTAL[1] * tone, CRYSTAL[2] * tone];
      const corners: [Vec3, Vec3, Vec3, Vec3] = [
        at(ring + 1, facet),
        at(ring + 1, facet + 1),
        at(ring, facet + 1),
        at(ring, facet),
      ];
      addFacing(list, corners, color, HALL_KIND.chandelier, [
        Math.cos(angle),
        0.2,
        Math.sin(angle),
      ]);
    }
  }
  const last = bell[bell.length - 1];
  const rim = top - (last?.down ?? 0) * unit;
  const center: Vec3 = [place[0], rim - 0.012 * unit, place[1]];
  for (let facet = 0; facet < facets; facet++) {
    list.add(
      [center, at(bell.length - 1, facet + 1), at(bell.length - 1, facet)],
      BOWL,
      place,
      HALL_KIND.chandelier,
      [0, 0, 0],
    );
  }
  return [rim, (last?.radius ?? 0) * unit];
}

/**
 * Adds a chandelier: a chain, a cap, a bell of crystal, a ring of gold with lamps around the rim
 * of the bell, and a fringe of crystal drops under the ring.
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
  const width = spec.strip * unit;
  addColumn(list, place, 0.005 * unit, hang, top, palette, HALL_KIND.chandelier);
  addColumn(
    list,
    place,
    0.02 * unit,
    hang - 0.012 * unit,
    hang + 0.012 * unit,
    palette,
    HALL_KIND.chandelier,
  );
  const [rim, bellRadius] = addBell(lamps.bodies, place, hang, unit);
  const radius = bellRadius + 0.006 * unit;
  const ring: [number, number][] = [];
  for (let k = 0; k < spec.lamps; k++) {
    const angle = (k / spec.lamps) * 2 * Math.PI;
    ring.push([place[0] + radius * Math.cos(angle), place[1] + radius * Math.sin(angle)]);
  }
  for (const [k, point] of ring.entries()) {
    addStrip(
      list,
      point,
      ring[(k + 1) % ring.length] ?? point,
      width,
      rim - 0.004 * unit,
      palette.gold,
    );
    const center: Vec3 = [point[0], rim + 0.008 * unit, point[1]];
    lamps.list.push({ center, glow: lamps.glow, solid: true });
    addLamp(lamps.bodies, center, lamps.radius * 0.8, lamps.color, HALL_KIND.chandelier);
  }
  // The fringe: crystal drops of two lengths under the ring.
  const drop = [CEILING.drop.radius * unit, CEILING.drop.height * unit] as const;
  for (let k = 0; k < spec.fringe; k++) {
    const angle = (k / spec.fringe) * 2 * Math.PI;
    const long = k % 2 === 0 ? 1.6 : 1;
    const spot: Vec3 = [
      place[0] + radius * Math.cos(angle),
      rim - 0.006 * unit,
      place[1] + radius * Math.sin(angle),
    ];
    addDrop(lamps.bodies, spot, [drop[0], drop[1] * long]);
  }
  const hub: Vec3 = [place[0], rim - 0.014 * unit, place[1]];
  lamps.list.push({ center: hub, glow: lamps.glow, solid: true });
  addLamp(lamps.bodies, hub, lamps.radius * 1.2, lamps.color, HALL_KIND.chandelier);
  addDrop(lamps.bodies, [place[0], rim - 0.02 * unit, place[1]], [drop[0] * 1.6, drop[1] * 3]);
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
  addCornice(list, room, palette);
  for (const place of ceilingPlan(room).chandeliers) {
    addChandelier(list, lamps, room, place, palette);
  }
}

/**
 * Adds the cornice around the top of the four walls and of the two slat walls: three steps that
 * stand out more and more toward the ceiling. A run along a slat wall reaches past its two ends
 * by its reach, so that it meets the runs of the walls beside it with no gap. The faces are fixed
 * ({@link FIXED_KIND}): they stand on a wall.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
function addCornice(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, x0, x1, z0, z1, top } = room;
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

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addColumn } from './hall-balcony.ts';
import { addLamp } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { oddBays, roomCenter } from './hall-room.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { CHANDELIER_SLOTS, FIXED_KIND, HALL_KIND } from './hall-shader.ts';

/** The values of the ceiling and its chandeliers, as parts of the hall unit (design 4.5, hall). */
export const CEILING = {
  /** The wanted width of a coffer of the ceiling. */
  coffer: 0.4,
  /**
   * A chandelier: how far it hangs under the ceiling, the radius of its ring, the width of the
   * strips of its frame, and the number of lamps on its ring.
   */
  chandelier: { drop: 0.2, radius: 0.11, strip: 0.014, lamps: 8 },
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
  drop: { radius: 0.0035, height: 0.011 },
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

/** The linear color of the crystal drops of a chandelier: a cool white, above 1 for the bloom. */
const CRYSTAL: Rgb = [1.7, 1.8, 2.1];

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
 * Adds a chandelier: a chain, a hub, a ring with spokes, and the lamps on the ring.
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
  const radius = spec.radius * unit;
  const width = spec.strip * unit;
  addColumn(list, place, 0.006 * unit, hang + 0.03 * unit, top, palette, HALL_KIND.chandelier);
  addColumn(
    list,
    place,
    0.022 * unit,
    hang - 0.02 * unit,
    hang + 0.03 * unit,
    palette,
    HALL_KIND.chandelier,
  );
  const ring: [number, number][] = [];
  for (let k = 0; k < spec.lamps; k++) {
    const angle = (k / spec.lamps) * 2 * Math.PI;
    ring.push([place[0] + radius * Math.cos(angle), place[1] + radius * Math.sin(angle)]);
  }
  for (const [k, point] of ring.entries()) {
    addStrip(list, point, ring[(k + 1) % ring.length] ?? point, width, hang, palette.gold);
    if (k % 2 === 0) {
      addStrip(list, place, point, width * 0.7, hang, palette.gold);
    }
    const center: Vec3 = [point[0], hang + 0.035 * unit, point[1]];
    lamps.list.push({ center, glow: lamps.glow, solid: true });
    addLamp(lamps.bodies, center, lamps.radius, lamps.color, HALL_KIND.chandelier);
  }
  // The crystal drops: two at each lamp of the ring, a ring of short drops inside, and a long
  // drop under the hub.
  const drop = [CEILING.drop.radius * unit, CEILING.drop.height * unit] as const;
  for (const [k, point] of ring.entries()) {
    addDrop(lamps.bodies, [point[0], hang - 0.004 * unit, point[1]], drop);
    addDrop(lamps.bodies, [point[0], hang - 0.03 * unit, point[1]], drop);
    const angle = (k / spec.lamps) * 2 * Math.PI;
    const inner: Vec3 = [
      place[0] + radius * 0.55 * Math.cos(angle),
      hang - 0.012 * unit,
      place[1] + radius * 0.55 * Math.sin(angle),
    ];
    addDrop(lamps.bodies, inner, drop);
  }
  addDrop(lamps.bodies, [place[0], hang - 0.1 * unit, place[1]], [drop[0] * 1.6, drop[1] * 2.4]);
  const hub: Vec3 = [place[0], hang - 0.06 * unit, place[1]];
  lamps.list.push({ center: hub, glow: lamps.glow, solid: true });
  addLamp(lamps.bodies, hub, lamps.radius * 1.4, lamps.color, HALL_KIND.chandelier);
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
 * Adds the cornice around the top of the four walls: three steps that stand out more and more
 * toward the ceiling. The faces are fixed ({@link FIXED_KIND}): they stand on a wall.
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
  }
}

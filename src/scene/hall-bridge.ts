import { LAMP_RIG, lampBeam } from '../models/beam.ts';
import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { coneSides } from './beam.ts';
import { addLamp } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallRoom } from './hall-room.ts';

/**
 * The lighting bridge (design 4.5, hall): a truss that hangs above the front of the stage on two
 * ropes from the ceiling, as the lighting bars of a concert hall. It carries the lamps of
 * `LAMP_RIG`, one for each beam. Each lamp is a dark housing that turns to the foot of its beam,
 * with a bright lens at its front end.
 */
export const BRIDGE = {
  /** The length of a lamp housing along the beam, in meters. */
  lampLength: 0.55,
  /** The width of a lamp housing, in meters. */
  lampWidth: 0.34,
  /** The radius of the lens of a lamp, in meters. */
  lens: 0.15,
  /** The radius of the glow of a lens, in meters. */
  glow: 0.9,
  /** The size of the cross section of the truss, in meters. */
  truss: 0.28,
  /** The height of the bottom of the truss above the highest point of a housing, in meters. */
  clearance: 0.12,
  /** The distance that the truss reaches past the first and the last lamp, in meters. */
  overhang: 1.1,
  /** The size of the cross section of a rope, in meters. */
  rope: 0.05,
  /** The linear color of the truss, the housings, and the ropes: dark graphite. */
  color: [0.018, 0.017, 0.016],
} as const;

/** The kind of the faces of the bridge: dark, and never see-through. */
const BRIDGE_KIND = HALL_KIND.underside + FIXED_KIND;

/**
 * Gives the opposite of a vector.
 *
 * @param v The vector.
 * @returns The vector with the opposite direction.
 */
function negate(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

/**
 * Adds a box at any turn: its center, the three unit axes, and the half sizes along them. The faces
 * turn outward.
 *
 * @param list The triangles.
 * @param center The center of the box.
 * @param axes The unit axes of the box.
 * @param half The half size along each axis.
 */
function addTurnedBox(
  list: TriangleList,
  center: Vec3,
  axes: readonly [Vec3, Vec3, Vec3],
  half: Vec3,
): void {
  const corner = (a: number, b: number, c: number): Vec3 => {
    const [wa, wb, wc] = [a * half[0], b * half[1], c * half[2]];
    const [u, v, w] = axes;
    return [
      center[0] + u[0] * wa + v[0] * wb + w[0] * wc,
      center[1] + u[1] * wa + v[1] * wb + w[1] * wc,
      center[2] + u[2] * wa + v[2] * wb + w[2] * wc,
    ];
  };
  // Each face: the three signs of its corners in order, and the outward direction.
  const faces: readonly [readonly [number, number, number][], Vec3][] = [
    [
      [
        [1, -1, -1],
        [1, 1, -1],
        [1, 1, 1],
        [1, -1, 1],
      ],
      axes[0],
    ],
    [
      [
        [-1, -1, -1],
        [-1, 1, -1],
        [-1, 1, 1],
        [-1, -1, 1],
      ],
      negate(axes[0]),
    ],
    [
      [
        [-1, 1, -1],
        [1, 1, -1],
        [1, 1, 1],
        [-1, 1, 1],
      ],
      axes[1],
    ],
    [
      [
        [-1, -1, -1],
        [1, -1, -1],
        [1, -1, 1],
        [-1, -1, 1],
      ],
      negate(axes[1]),
    ],
    [
      [
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
      ],
      axes[2],
    ],
    [
      [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
      ],
      negate(axes[2]),
    ],
  ];
  for (const [signs, outward] of faces) {
    const [a, b, c, d] = signs.map(([x, y, z]) => corner(x, y, z));
    if (a && b && c && d) {
      addFacing(list, [a, b, c, d], BRIDGE.color, BRIDGE_KIND, outward);
    }
  }
}

/**
 * Adds the lighting bridge to the hall: the truss, the two ropes, and a lamp for each beam of
 * `LAMP_RIG` with its lens and its glow.
 *
 * @param shell The triangles of the shell.
 * @param bodies The triangles of the lamp bodies, which have their own light.
 * @param glows The lamps with a glow.
 * @param room The plan of the room.
 * @param stageSide The stage side `S`, in meters.
 * @param lampColor The linear light of a lens.
 */
export function addBridge(
  shell: TriangleList,
  bodies: TriangleList,
  glows: HallLamp[],
  room: HallRoom,
  stageSide: number,
  lampColor: Rgb,
): void {
  const { lampLength, lampWidth, lens, glow, truss, clearance, overhang, rope } = BRIDGE;
  const places: Vec3[] = [];
  let highest = -Infinity;
  for (let i = 0; i < LAMP_RIG.count; i++) {
    const { apex, axis } = lampBeam(stageSide, i);
    const [side1, side2] = coneSides(axis);
    // The housing stands behind the lens, so its middle is half a length back along the beam.
    const middle: Vec3 = [
      apex[0] - (axis[0] * lampLength) / 2,
      apex[1] - (axis[1] * lampLength) / 2,
      apex[2] - (axis[2] * lampLength) / 2,
    ];
    addTurnedBox(
      shell,
      middle,
      [side1, side2, axis],
      [lampWidth / 2, lampWidth / 2, lampLength / 2],
    );
    places.push(middle);
    // The back end of the housing is the highest part: its top corner, with the half width.
    highest = Math.max(highest, apex[1] - axis[1] * lampLength + lampWidth / 2);
    addLamp(bodies, apex, lens, [lampColor[0] * 1.6, lampColor[1] * 1.6, lampColor[2] * 1.6]);
    glows.push({ center: apex, glow, solid: true });
  }
  const xs = places.map((p) => p[0]);
  const zs = places.map((p) => p[2]);
  const x0 = Math.min(...xs) - overhang;
  const x1 = Math.max(...xs) + overhang;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const bottom = highest + clearance;
  addBox(
    shell,
    [x0, bottom, z - truss / 2],
    [x1, bottom + truss, z + truss / 2],
    BRIDGE.color,
    BRIDGE_KIND,
  );
  // A short hanger joins each housing to the truss.
  for (const [x, y, hz] of places) {
    addBox(
      shell,
      [x - rope, y, hz - rope],
      [x + rope, bottom, hz + rope],
      BRIDGE.color,
      BRIDGE_KIND,
    );
  }
  // The two ropes go up to the ceiling.
  for (const x of [x0 + truss / 2, x1 - truss / 2]) {
    addBox(
      shell,
      [x - rope, bottom + truss, z - rope],
      [x + rope, room.top, z + rope],
      BRIDGE.color,
      BRIDGE_KIND,
    );
  }
}

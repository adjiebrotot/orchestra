import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { TriangleList, addQuad } from './hall-mesh.ts';
import { HALL_KIND } from './hall-shader.ts';

/**
 * The organ on the wall behind the stage (design 4.5, hall): five flats of gilded pipes in front of
 * a dark case. It fills the wall above the balconies, which the wide and the low views see above the
 * orchestra. The values are parts of the hall unit.
 */
export const ORGAN = {
  /** The organ spans this angle on each side of the back of the hall, in degrees. */
  halfSpan: 40,
  /** The height of the foot of the pipes above the floor. */
  base: 0.8,
  /** The height of the tallest pipe. */
  height: 0.4,
  /** The angle of the center of each flat from the back, in degrees, and its height as a part of the tallest pipe. */
  flats: [
    { angle: -30, height: 0.6 },
    { angle: -15, height: 0.82 },
    { angle: 0, height: 1 },
    { angle: 15, height: 0.82 },
    { angle: 30, height: 0.6 },
  ],
  /** The pipes of a flat, and the angle that a flat spans, in degrees. */
  pipes: 7,
  flatSpan: 11,
  /** The radius of a tall pipe, as a part of the hall unit. */
  radius: 0.02,
  /** The pipes stand this far in front of the wall, in meters. */
  setback: 0.45,
} as const;

/** The faces of a pipe. */
const PIPE_SIDES = 6;

/** The result of {@link addOrgan}: the places of the uplights at the foot of the flats. */
export interface OrganLights {
  /** The centers of the uplights. */
  readonly centers: readonly Vec3[];
  /** The height of the row of uplights. */
  readonly row: number;
}

/**
 * Adds the organ to the shell: the case on the wall, the impost under the pipes, and the pipes.
 *
 * @param list The triangles of the shell.
 * @param unit The hall unit.
 * @param ring Gives a point of a circle around the ring center: its radius, its angle in radians
 *   from +z toward +x, and its height.
 * @param wallRadius The radius of the wall.
 * @param floorY The height of the floor.
 * @param colors The linear colors of the case and of the gold.
 * @returns The uplights.
 */
export function addOrgan(
  list: TriangleList,
  unit: number,
  ring: (radius: number, angle: number, y: number) => Vec3,
  wallRadius: number,
  floorY: number,
  colors: { readonly wood: Rgb; readonly gold: Rgb },
): OrganLights {
  const rad = Math.PI / 180;
  const y0 = floorY + ORGAN.base * unit;
  const top = y0 + ORGAN.height * unit;
  const caseRadius = wallRadius - 0.04 * unit * 0.1;
  const half = ORGAN.halfSpan * rad;
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const a0 = Math.PI - half + (2 * half * i) / steps;
    const a1 = Math.PI - half + (2 * half * (i + 1)) / steps;
    // The case: a dark band on the wall, with a gilded impost under the pipes.
    addQuad(
      list,
      [
        ring(caseRadius, a1, y0 - 0.04 * unit),
        ring(caseRadius, a0, y0 - 0.04 * unit),
        ring(caseRadius, a0, top + 0.06 * unit),
        ring(caseRadius, a1, top + 0.06 * unit),
      ],
      colors.wood,
      HALL_KIND.organCase,
    );
    const impost = wallRadius - ORGAN.setback - 0.3;
    addQuad(
      list,
      [
        ring(impost, a1, y0 - 0.03 * unit),
        ring(impost, a0, y0 - 0.03 * unit),
        ring(impost, a0, y0),
        ring(impost, a1, y0),
      ],
      colors.gold,
      HALL_KIND.trim,
    );
    addQuad(
      list,
      [
        ring(impost, a0, y0),
        ring(wallRadius - ORGAN.setback + 0.1, a0, y0),
        ring(wallRadius - ORGAN.setback + 0.1, a1, y0),
        ring(impost, a1, y0),
      ],
      colors.wood,
      HALL_KIND.balconyFloor,
    );
  }

  const radius = wallRadius - ORGAN.setback;
  for (const flat of ORGAN.flats) {
    const centerAngle = Math.PI + flat.angle * rad;
    for (let k = 0; k < ORGAN.pipes; k++) {
      const t = k / (ORGAN.pipes - 1) - 0.5;
      const angle = centerAngle + t * ORGAN.flatSpan * rad;
      const profile = 1 - 0.5 * Math.abs(2 * t) ** 1.3;
      const height = ORGAN.height * unit * flat.height * profile;
      const pipeRadius = unit * ORGAN.radius * (0.7 + 0.3 * profile);
      addPipe(list, ring(radius, angle, y0), pipeRadius, height, colors.gold);
    }
  }

  const centers: Vec3[] = [];
  for (const flat of ORGAN.flats) {
    for (const side of [-1, 1]) {
      const angle = Math.PI + flat.angle * rad + side * 0.5 * ORGAN.flatSpan * rad;
      centers.push(ring(radius - 0.35, angle, y0 + 0.1));
    }
  }
  return { centers, row: y0 + 0.1 };
}

/**
 * Adds one pipe: a prism with a flat cap. Its faces turn outward from its axis.
 *
 * @param list The triangles of the shell.
 * @param foot The center of the foot.
 * @param radius The radius of the prism.
 * @param height The height of the prism.
 * @param gold The linear color of the metal.
 */
function addPipe(list: TriangleList, foot: Vec3, radius: number, height: number, gold: Rgb): void {
  const corner = (k: number, y: number): Vec3 => {
    const angle = ((k + 0.5) / PIPE_SIDES) * Math.PI * 2;
    return [foot[0] + radius * Math.cos(angle), y, foot[2] + radius * Math.sin(angle)];
  };
  const [x, y, z] = foot;
  for (let k = 0; k < PIPE_SIDES; k++) {
    addQuad(
      list,
      [corner(k + 1, y), corner(k, y), corner(k, y + height), corner(k + 1, y + height)],
      gold,
      HALL_KIND.pipe,
    );
    list.add(
      [[x, y + height, z], corner(k + 1, y + height), corner(k, y + height)],
      gold,
      [x, z],
      HALL_KIND.pipe,
      [1, 1, 1],
    );
  }
}

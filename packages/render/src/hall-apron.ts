import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { FRONT_STEP, frontCenter, frontCorners, frontZ } from './hall-front.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The edge of the stage of the hall (design 4.5, hall), in meters: the round lip of polished wood
 * along the front edge. Its top is a little higher than the boards and covers the end of the
 * boards, so the edge has no crack. Its front is a quarter round and a little more, so that the lip
 * curls under itself and throws a shadow line on the skirt.
 */
export const NOSING = {
  /** How far the lip stands above the boards. */
  height: 0.012,
  /** How far the lip goes back over the boards. */
  back: 0.04,
  /** How far the middle of the round stands out of the skirt. */
  out: 0.03,
  /** The radius of the round. */
  radius: 0.04,
  /** The angle under the level where the round ends, in degrees. */
  turn: 60,
  /** The number of flat parts of the round. */
  steps: 6,
} as const;

/**
 * The skirt of the stage under the lip (design 4.5, hall), in meters: a dark plinth at the floor
 * that stands back from the skirt, and a gilded bead under the lip.
 */
export const SKIRT = {
  /** The height of the plinth, and how far it stands back from the face of the skirt. */
  plinth: { height: 0.06, back: 0.025 },
  /** The height of the gilded bead under the lip, and how far it stands out of the skirt. */
  bead: { height: 0.018, out: 0.01 },
} as const;

/**
 * Gives the distance from the boards down to the foot of the lip.
 *
 * @returns The distance, in meters.
 */
function lipDrop(): number {
  const turn = (NOSING.turn * Math.PI) / 180;
  return NOSING.radius * (1 + Math.sin(turn)) - NOSING.height;
}

/**
 * Gives the height of the front of the stage: from the floor of the hall to the foot of the lip.
 *
 * @param room The plan.
 * @returns The height, in meters.
 */
export function apronHeight(room: HallRoom): number {
  return -room.floorY - lipDrop();
}

/**
 * Gives a point at a distance from the arc of the front edge, along the radius through a corner.
 *
 * @param room The plan.
 * @param x The x of the corner on the arc.
 * @param offset The distance from the arc: positive toward the audience.
 * @param y The height.
 * @returns The point.
 */
function onArc(room: HallRoom, x: number, offset: number, y: number): Vec3 {
  const z = frontZ(room.front, x);
  const radial = z - frontCenter(room.front);
  const length = Math.hypot(x, radial) || 1;
  return [x + (x / length) * offset, y, z + (radial / length) * offset];
}

/** A point of the profile of the edge: the distance out of the skirt, and the height. */
type ProfilePoint = readonly [offset: number, y: number];

/**
 * Gives the profile of the lip, from its back edge on the boards over the round to its foot at the
 * skirt.
 *
 * @returns The points, in order.
 */
function lipProfile(): ProfilePoint[] {
  const { height, back, out, radius, turn, steps } = NOSING;
  const points: ProfilePoint[] = [[-back, height]];
  for (let k = 0; k <= steps; k++) {
    const angle = Math.PI / 2 - (k / steps) * (Math.PI / 2 + (turn * Math.PI) / 180);
    points.push([out + radius * Math.cos(angle), height - radius + radius * Math.sin(angle)]);
  }
  points.push([0, -lipDrop()]);
  return points;
}

/**
 * Adds the front of the stage (design 4.5, hall): along the curved front edge from one side wall
 * to the other, a dark plinth at the floor, a panelled skirt of wood, a gilded bead under the lip,
 * and the round lip of polished wood that covers the end of the boards. Each part is a polyline of
 * the corners of {@link frontCorners}, the same corners as the edge of the boards. The shader draws
 * a raised panel in each step along the arc. The faces are fixed: they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addApron(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { floorY } = room;
  const foot = -lipDrop();
  const plinth = floorY + SKIRT.plinth.height;
  const bead = foot - SKIRT.bead.height;
  const profile = lipProfile();
  const corners = frontCorners(room.x0, room.x1, FRONT_STEP);
  for (const [k, x] of corners.entries()) {
    const next = corners[k + 1];
    if (next === undefined) {
      break;
    }
    const run: Vec3 = [-(frontZ(room.front, next) - frontZ(room.front, x)), 0, next - x];
    const length = Math.hypot(run[0], run[2]) || 1;
    const outward: Vec3 = [run[0] / length, 0, run[2] / length];
    // A band along the arc between two heights at a distance out of the skirt.
    const band = (offset: number, low: number, high: number): [Vec3, Vec3, Vec3, Vec3] => [
      onArc(room, x, offset, low),
      onArc(room, next, offset, low),
      onArc(room, next, offset, high),
      onArc(room, x, offset, high),
    ];
    addFacing(
      list,
      band(-SKIRT.plinth.back, floorY, plinth),
      palette.dark,
      HALL_KIND.ornament + FIXED_KIND,
      outward,
    );
    addFacing(
      list,
      [
        onArc(room, x, -SKIRT.plinth.back, plinth),
        onArc(room, next, -SKIRT.plinth.back, plinth),
        onArc(room, next, 0, plinth),
        onArc(room, x, 0, plinth),
      ],
      palette.dark,
      HALL_KIND.ornament + FIXED_KIND,
      [0, -1, 0],
    );
    addFacing(list, band(0, plinth, foot), palette.caseWood, HALL_KIND.apron + FIXED_KIND, outward);
    // The gilded bead: its face, and its top under the lip.
    const gilt = HALL_KIND.rail + FIXED_KIND;
    addFacing(list, band(SKIRT.bead.out, bead, foot), palette.gold, gilt, outward);
    addFacing(
      list,
      [
        onArc(room, x, 0, bead),
        onArc(room, next, 0, bead),
        onArc(room, next, SKIRT.bead.out, bead),
        onArc(room, x, SKIRT.bead.out, bead),
      ],
      palette.gold,
      gilt,
      [0, -1, 0],
    );
    // The lip: each flat part of the profile faces away from the middle of the round.
    for (let i = 0; i + 1 < profile.length; i++) {
      const [o0, y0] = profile[i] ?? [0, 0];
      const [o1, y1] = profile[i + 1] ?? [0, 0];
      const across = [y0 - y1, o1 - o0] as const;
      const away: Vec3 = [outward[0] * across[0], across[1], outward[2] * across[0]];
      addFacing(
        list,
        [
          onArc(room, x, o0, y0),
          onArc(room, next, o0, y0),
          onArc(room, next, o1, y1),
          onArc(room, x, o1, y1),
        ],
        palette.caseWood,
        HALL_KIND.lip + FIXED_KIND,
        away,
      );
    }
  }
}

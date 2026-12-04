import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { BALCONY, balconyRuns, isBoxBay } from './hall-balcony.ts';
import { addLamp } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The boxes near the stage (design 4.5, hall), as the boxes beside the stage of
 * `docs/reference/hall-target.webp`: on each side wall, the bays next to the slat walls hold
 * separate boxes on three levels. A box has a curved front of cream plaster with gilded
 * ornament, a partition on each side, a red curtain on the wall behind it, and a lamp on the
 * partition. The values are parts of the hall unit, or meters where the name says so.
 */
export const BOXES = {
  /** How far the curved front stands out of the straight front of its balcony. */
  bulge: 0.04,
  /** The number of flat parts of the curve of a front. */
  steps: 10,
  /** The thickness of a partition. */
  partition: 0.012,
  /** The width of the gilded post at the front end of a partition. */
  post: 0.016,
  /** The height of the floor of the lowest level above the stage top, and its depth from the wall. */
  ground: { floor: 0.05, depth: 0.12 },
  /** The height of the front of a box, from its foot to the top of its rail. */
  front: 0.08,
  /** The height of the canopy over the highest level, above its floor. */
  canopy: 0.26,
  /** The thickness of the canopy. */
  roof: 0.016,
  /** The height of the lamp on a post above the floor of its level, and its radius in meters. */
  lamp: { height: 0.15, radius: 0.1 },
  /** The distance of a curtain from the wall. */
  curtain: 0.004,
} as const;

/** One level of boxes: the heights of its floor and its top, and its depth from the wall. */
interface BoxLevel {
  /** The height of the floor of the boxes. */
  readonly floor: number;
  /** The height of the foot of the front. */
  readonly foot: number;
  /** The height of the ceiling of the boxes. */
  readonly top: number;
  /** The depth of the straight front from the wall. */
  readonly depth: number;
  /**
   * True when the floor of the level is not the slab of a balcony: the level needs a floor and a
   * skirt down to the floor of the hall.
   */
  readonly needsFloor: boolean;
  /** True when the level has no balcony above it, so the level needs a canopy. */
  readonly needsRoof: boolean;
}

/**
 * Gives the three levels of the boxes: the lowest on the level of the stage, and one on each
 * balcony tier.
 *
 * @param room The plan.
 * @returns The levels, from the lowest.
 */
export function boxLevels(room: HallRoom): readonly BoxLevel[] {
  const { unit } = room;
  const [low] = room.tiers;
  const levels: BoxLevel[] = [];
  const ground = BOXES.ground.floor * unit;
  if (low) {
    levels.push({
      floor: ground,
      foot: ground - 0.03 * unit,
      top: low.underside,
      depth: BOXES.ground.depth * unit,
      needsFloor: true,
      needsRoof: false,
    });
  }
  for (const [index, tier] of room.tiers.entries()) {
    const above = room.tiers[index + 1];
    levels.push({
      floor: tier.floor,
      foot: tier.underside,
      top: above ? above.underside : tier.floor + BOXES.canopy * unit,
      depth: tier.depth,
      needsFloor: false,
      needsRoof: !above,
    });
  }
  return levels;
}

/**
 * Adds the boxes of the two side walls (design 4.5, hall). The faces are fixed
 * ({@link FIXED_KIND}): the boxes stand at the wall, so they never hide a player.
 *
 * @param shell The triangles of the shell.
 * @param bodies The triangles of the lamp bodies.
 * @param glows The lamps with a glow.
 * @param room The plan.
 * @param palette The colors.
 * @param lampColor The linear light of a lamp.
 * @param glow The radius of the glow of a lamp, in meters.
 */
export function addBoxes(
  shell: TriangleList,
  bodies: TriangleList,
  glows: HallLamp[],
  room: HallRoom,
  palette: HallPalette,
  lampColor: Rgb,
  glow: number,
): void {
  const unit = room.unit;
  const levels = boxLevels(room);
  const front = HALL_KIND.boxFront + FIXED_KIND;
  const wallKind = HALL_KIND.ornament + FIXED_KIND;
  const curtainKind = HALL_KIND.curtain + FIXED_KIND;
  const up: Vec3 = [0, 1, 0];
  const down: Vec3 = [0, -1, 0];
  const first = room.tiers[0];
  if (!first) {
    return;
  }
  for (const run of balconyRuns(room, first)) {
    if (!isBoxBay(run, 0)) {
      continue;
    }
    const place = (s: number, depth: number, y: number): Vec3 => [
      run.origin[0] + run.along[0] * s + run.inward[0] * depth,
      y,
      run.origin[1] + run.along[1] * s + run.inward[1] * depth,
    ];
    const inward: Vec3 = [run.inward[0], 0, run.inward[1]];
    const toward: Vec3 = [run.along[0], 0, run.along[1]];
    const away: Vec3 = [-toward[0], 0, -toward[1]];
    // The axis aligned box between two places of the plan.
    const block = (
      s: readonly [number, number],
      depth: readonly [number, number],
      y: readonly [number, number],
      color: Rgb,
      skip: Parameters<typeof addBox>[5] = [],
    ): void => {
      const a = place(s[0], depth[0], y[0]);
      const b = place(s[1], depth[1], y[1]);
      addBox(
        shell,
        [Math.min(a[0], b[0]), y[0], Math.min(a[2], b[2])],
        [Math.max(a[0], b[0]), y[1], Math.max(a[2], b[2])],
        color,
        wallKind,
        skip,
      );
    };
    for (const level of levels) {
      const d0 = level.depth;
      const bulge = BOXES.bulge * unit;
      const rail = level.foot + BOXES.front * unit;
      const half = (BOXES.partition * unit) / 2;
      for (let k = 0; k <= BALCONY.boxBays; k++) {
        const s = k * run.bay;
        // The partition: a plaster wall with a gilded post at its front end.
        for (const [side, facing] of [
          [-half, away],
          [half, toward],
        ] as const) {
          addFacing(
            shell,
            [
              place(s + side, 0, level.floor),
              place(s + side, d0, level.floor),
              place(s + side, d0, level.top),
              place(s + side, 0, level.top),
            ],
            palette.plaster,
            wallKind,
            facing,
          );
        }
        const post = (BOXES.post * unit) / 2;
        block([s - post, s + post], [d0 - post, d0 + post], [level.floor, level.top], palette.gold);
        if (k < BALCONY.boxBays) {
          const lamp = place(s + post * 2.2, d0, level.floor + BOXES.lamp.height * unit);
          addLamp(bodies, lamp, BOXES.lamp.radius, lampColor);
          glows.push({ center: lamp, glow });
        }
      }
      // The boxes: the curved front, the floor and the underside of the part that bulges, and the
      // curtain on the wall.
      for (let k = 0; k < BALCONY.boxBays; k++) {
        const s0 = k * run.bay;
        const middle = s0 + run.bay / 2;
        if (level.needsFloor) {
          const floor = (s: number, depth: number): Vec3 => place(s, depth, level.floor);
          addFacing(
            shell,
            [floor(s0, 0), floor(s0 + run.bay, 0), floor(s0 + run.bay, d0), floor(s0, d0)],
            palette.fabric,
            HALL_KIND.balconyFloor + FIXED_KIND,
            up,
          );
        }
        const curve = Array.from({ length: BOXES.steps + 1 }, (_, i) => {
          const angle = ((i / BOXES.steps) * 2 - 1) * (Math.PI / 2);
          return [middle + (run.bay / 2) * Math.sin(angle), d0 + bulge * Math.cos(angle)] as const;
        });
        for (let i = 0; i < BOXES.steps; i++) {
          const a = curve[i];
          const b = curve[i + 1];
          if (!a || !b) {
            continue;
          }
          const ahead = b[0] - a[0];
          const outward = (b[1] - a[1]) / ahead;
          // The normal of the part, in the plan: out of the box, and a little along the wall.
          const normal: Vec3 = [
            inward[0] - toward[0] * outward,
            0,
            inward[2] - toward[2] * outward,
          ];
          addFacing(
            shell,
            [
              place(a[0], a[1], level.foot),
              place(b[0], b[1], level.foot),
              place(b[0], b[1], rail),
              place(a[0], a[1], rail),
            ],
            palette.plaster,
            front,
            normal,
          );
          const flat = [
            place(a[0], d0, 0),
            place(b[0], d0, 0),
            place(b[0], b[1], 0),
            place(a[0], a[1], 0),
          ] as const;
          if (level.needsFloor) {
            // The skirt of the platform, from the floor of the hall to the foot of the front.
            addFacing(
              shell,
              [
                place(a[0], a[1], room.floorY),
                place(b[0], b[1], room.floorY),
                place(b[0], b[1], level.foot),
                place(a[0], a[1], level.foot),
              ],
              palette.wood,
              wallKind,
              normal,
            );
            const at = (p: Vec3): Vec3 => [p[0], level.floor, p[2]];
            addFacing(
              shell,
              [at(flat[0]), at(flat[1]), at(flat[2]), at(flat[3])],
              palette.fabric,
              HALL_KIND.balconyFloor + FIXED_KIND,
              up,
            );
          } else {
            const at = (p: Vec3): Vec3 => [p[0], level.foot, p[2]];
            addFacing(
              shell,
              [at(flat[0]), at(flat[1]), at(flat[2]), at(flat[3])],
              palette.dark,
              HALL_KIND.underside + FIXED_KIND,
              down,
            );
            const top = (p: Vec3): Vec3 => [p[0], level.floor, p[2]];
            addFacing(
              shell,
              [top(flat[0]), top(flat[1]), top(flat[2]), top(flat[3])],
              palette.fabric,
              HALL_KIND.balconyFloor + FIXED_KIND,
              up,
            );
          }
        }
        // The red curtain on the wall behind the box.
        const lift = BOXES.curtain * unit;
        addFacing(
          shell,
          [
            place(s0 + half, lift, level.floor),
            place(s0 + run.bay - half, lift, level.floor),
            place(s0 + run.bay - half, lift, level.top),
            place(s0 + half, lift, level.top),
          ],
          palette.fabric,
          curtainKind,
          inward,
        );
      }
      // The canopy over a level with no balcony above it.
      if (level.needsRoof) {
        block(
          [0, BALCONY.boxBays * run.bay],
          [0, d0 + 0.5 * BOXES.bulge * unit],
          [level.top, level.top + BOXES.roof * unit],
          palette.plaster,
        );
      }
    }
  }
}

import type { MeshBuilder, Rgb } from '@pawchestra/core/models/mesh.ts';
import { quad } from '@pawchestra/core/models/primitives.ts';
import { STAGE_COLORS } from '@pawchestra/core/models/props.ts';
import {
  PLANK_LENGTH,
  PLANK_LINE_WIDTH,
  PLANK_WIDTH,
  STAGE_THICKNESS,
  plankColor,
  plankHash,
} from '@pawchestra/core/models/stage.ts';
import type { StageParts } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { WALNUT_STAGE } from '../stage.ts';
import type { StageStyle } from '../stage.ts';
import { WOOD_ROOM, woodHallUnit } from './wood-hall-room.ts';

/**
 * The stage of the wood hall (design 4.5, wood hall): a floor with a half circle at the audience
 * side, and curved steps down to the floor of the hall along its edge.
 */
export const WOOD_STAGE = {
  /** The middle of the half circle behind the stage center, in stage sides. */
  centerZ: -0.1,
  /**
   * The radius of the half circle, in stage sides, and its margin in meters. The corners of the
   * stage outline are 0.72 stage sides from the middle of the circle.
   */
  radius: 0.72,
  margin: 0.4,
  /** The count of steps down to the floor, and the depth of a step in meters. */
  steps: 3,
  tread: 0.36,
  /** The plan scale of the back edge of the stage top, behind the feet of the parapets. */
  back: 1.1,
} as const;

/** The half circle at the front of the stage, in meters. */
export interface StageArc {
  readonly centerZ: number;
  readonly radius: number;
}

/** `stageSide` is in meters. */
export function woodStageArc(stageSide: number): StageArc {
  return {
    centerZ: WOOD_STAGE.centerZ * stageSide,
    radius: WOOD_STAGE.radius * stageSide + WOOD_STAGE.margin,
  };
}

/** Gives the half width of the stage at `z`, from the half circle and its straight sides. */
function arcHalfWidth(arc: StageArc, z: number): number {
  const ahead = z - arc.centerZ;
  return ahead <= 0 ? arc.radius : Math.sqrt(Math.max(0, arc.radius ** 2 - ahead ** 2));
}

/** Gives the half width of the stage top at `z`: the smaller of the arc and of the back edge. */
function topHalfWidth(arc: StageArc, unit: number, z: number): number {
  const scale = WOOD_STAGE.back;
  const behind = (WOOD_ROOM.centerZ * unit - z) / (scale * WOOD_ROOM.reach[0] * unit);
  const plan = scale * WOOD_ROOM.halfWidth * unit * Math.sqrt(Math.max(0, 1 - behind ** 2));
  return Math.min(arcHalfWidth(arc, z), plan);
}

type Corner = readonly [x: number, z: number];

/** Cuts a convex polygon to the part with `a * x + b * z <= c`. */
function cutPolygon(polygon: readonly Corner[], a: number, b: number, c: number): Corner[] {
  const kept: Corner[] = [];
  for (const [i, from] of polygon.entries()) {
    const to = polygon[(i + 1) % polygon.length] ?? from;
    const inFrom = c - a * from[0] - b * from[1];
    const inTo = c - a * to[0] - b * to[1];
    if (inFrom >= 0) {
      kept.push(from);
    }
    if (inFrom >= 0 !== inTo >= 0) {
      const t = inFrom / (inFrom - inTo);
      kept.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
  }
  return kept;
}

/** The z of the back edge of the stage top, in meters. */
function stageBack(unit: number): number {
  return (WOOD_ROOM.centerZ - WOOD_STAGE.back * WOOD_ROOM.reach[0]) * unit;
}

/**
 * Adds the boards of the stage top, with the plank rules of `packages/core/src/models/stage.ts`.
 */
function addBoards(builder: MeshBuilder, stageSide: number): void {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const back = stageBack(unit);
  const front = arc.centerZ + arc.radius;
  const half = PLANK_LINE_WIDTH / 2;
  const rows = Math.ceil((front - back) / PLANK_WIDTH - 1e-9);
  for (let row = 0; row < rows; row++) {
    const z0 = back + row * PLANK_WIDTH;
    const z1 = Math.min(z0 + PLANK_WIDTH, front);
    const w0 = topHalfWidth(arc, unit, z0);
    const w1 = topHalfWidth(arc, unit, z1);
    const reach = Math.max(w0, w1);
    const slope = (w1 - w0) / (z1 - z0);
    // A piece of the row between two x, cut at the two edges of the stage top.
    const piece = (x0: number, x1: number, from: number, to: number, color: Rgb): void => {
      let polygon: Corner[] = [
        [x0, from],
        [x0, to],
        [x1, to],
        [x1, from],
      ];
      polygon = cutPolygon(polygon, 1, -slope, w0 - slope * z0);
      polygon = cutPolygon(polygon, -1, -slope, w0 - slope * z0);
      const [first] = polygon;
      if (!first) {
        return;
      }
      for (let i = 1; i + 1 < polygon.length; i++) {
        const p = polygon[i] ?? first;
        const q = polygon[i + 1] ?? first;
        builder.add([first[0], 0, first[1], p[0], 0, p[1], q[0], 0, q[1]], { color });
      }
    };

    const isLast = row === rows - 1;
    const plankZ0 = row === 0 ? z0 : z0 + half;
    const plankZ1 = isLast ? z1 : z1 - half;
    piece(-reach, reach, z0, plankZ0, STAGE_COLORS.seam);
    piece(-reach, reach, plankZ1, z1, STAGE_COLORS.seam);
    let x0 = -reach - plankHash(row, -1) * (PLANK_LENGTH.min + PLANK_LENGTH.extra);
    for (let index = 0; x0 < reach - 1e-9; index++) {
      const x1 = x0 + PLANK_LENGTH.min + PLANK_LENGTH.extra * plankHash(row, index);
      const plankLeft = x0 <= -reach ? -reach : x0 + half;
      const plankRight = x1 >= reach ? reach : x1 - half;
      if (plankRight > plankLeft) {
        piece(plankLeft, plankRight, plankZ0, plankZ1, plankColor(row, index));
      }
      if (x1 < reach) {
        piece(plankRight, x1 + half, plankZ0, plankZ1, STAGE_COLORS.seam);
      }
      x0 = x1;
    }
  }
}

/**
 * Adds the steps along the edge of the stage. The points of the edge are at the borders of the
 * rows of the boards, so the steps meet the boards with no crack.
 */
function addSteps(builder: MeshBuilder, stageSide: number): void {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const back = stageBack(unit);
  const front = arc.centerZ + arc.radius;
  const rows = Math.ceil((front - back) / PLANK_WIDTH - 1e-9);
  const rise = STAGE_THICKNESS / WOOD_STAGE.steps;

  // The edge on the +x side from the back to the front: each point, and its direction away from
  // the stage. The straight side needs only its two ends.
  const edge: (readonly [Corner, Corner])[] = [
    [
      [arc.radius, back],
      [1, 0],
    ],
  ];
  for (let row = 0; row <= rows; row++) {
    const z = Math.min(back + row * PLANK_WIDTH, front);
    if (z > arc.centerZ - PLANK_WIDTH) {
      const x = arcHalfWidth(arc, z);
      const ahead = Math.max(0, z - arc.centerZ);
      edge.push([
        [x, z],
        [x / arc.radius, ahead / arc.radius],
      ]);
    }
  }

  for (const side of [-1, 1]) {
    const at = ([point, away]: readonly [Corner, Corner], out: number, y: number): Vec3 => [
      side * (point[0] + away[0] * out),
      y,
      point[1] + away[1] * out,
    ];
    for (let k = 0; k + 1 < edge.length; k++) {
      // The corners go counterclockwise, seen from outside the stage.
      const [from, to] = side > 0 ? [edge[k + 1], edge[k]] : [edge[k], edge[k + 1]];
      if (!from || !to) {
        continue;
      }
      for (let step = 0; step < WOOD_STAGE.steps; step++) {
        const out = step * WOOD_STAGE.tread;
        const top = -step * rise;
        const low = top - rise;
        builder.add(
          quad(at(from, out, low), at(to, out, low), at(to, out, top), at(from, out, top)),
          {
            color: STAGE_COLORS.skirt,
          },
        );
        if (step + 1 < WOOD_STAGE.steps) {
          const next = out + WOOD_STAGE.tread;
          builder.add(
            quad(at(from, out, low), at(from, next, low), at(to, next, low), at(to, out, low)),
            { color: STAGE_COLORS.skirt },
          );
        }
      }
    }
  }
}

function woodStageParts(stageSide: number): StageParts {
  return {
    addTop: (builder) => {
      addBoards(builder, stageSide);
    },
    addEdge: (builder) => {
      addSteps(builder, stageSide);
    },
  };
}

/** Gives the style of the stage of the wood hall (design 4.5, wood hall; `stageSide` in meters). */
export function woodHallStage(stageSide: number): StageStyle {
  return { parts: woodStageParts(stageSide), surface: WALNUT_STAGE.surface };
}

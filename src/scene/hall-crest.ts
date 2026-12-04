import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND, ORGAN_KIND } from './hall-shader.ts';
import type { HallPalette } from './hall-room.ts';

/**
 * A point on the plane of the crest: x from the stage axis and y from the middle of the wreath, as
 * parts of the hall unit.
 */
type CrestPoint = readonly [x: number, y: number];

/**
 * The crest on the middle tower of the organ (design 4.5, hall): a gilded lyre in an open wreath of
 * laurel, tied with a ribbon at its foot. The lyre is the classical sign of music
 * (`docs/reference/hall-reference.md`, "The organ"). Each part is a relief of faces that slope
 * from a raised ridge to the plane of the crest, so that one face takes the light and the other
 * the shade, and the form reads from far away. The values are parts of the hall unit.
 */
export const CREST = {
  /** The plinth on the cornice of the tower: its half width, its height, and its depth. */
  plinth: { half: 0.045, height: 0.012, depth: 0.012 },
  /** The gap between the top of the plinth and the knot of the ribbon at the foot of the wreath. */
  lift: 0.02,
  /** The open wreath of two branches of laurel. */
  wreath: {
    /** The radius of the stem of a branch. */
    radius: 0.128,
    /**
     * The angles of the ends of the right branch, in degrees from the horizontal: its foot at the
     * ribbon and its tip at the open top. The left branch mirrors it.
     */
    ends: [-80, 62],
    /** The number of pairs of leaves on a branch. */
    leaves: 13,
    /** The length and the width of a leaf, and how far its midrib stands out. */
    leaf: { length: 0.04, width: 0.017, raise: 0.007 },
    /** The angle of a leaf from the stem, in degrees. */
    spread: 30,
    /** The half width of the stem, and how far its ridge stands out. */
    stem: { half: 0.0035, raise: 0.005 },
  },
  /** The lyre in the middle of the wreath. */
  lyre: {
    /**
     * The sound box at the foot: its half width, the height of its flat top, the depth of its round
     * foot under the top, and how far its middle stands out.
     */
    box: { half: 0.036, top: -0.046, depth: 0.03, raise: 0.012 },
    /**
     * The middle line of the right arm, from its foot on the sound box up to its tip, which turns
     * outward. The left arm mirrors it.
     */
    arm: [
      [0.028, -0.046],
      [0.042, -0.03],
      [0.05, -0.008],
      [0.051, 0.014],
      [0.045, 0.034],
      [0.037, 0.05],
      [0.035, 0.061],
      [0.04, 0.071],
      [0.05, 0.077],
      [0.058, 0.078],
    ],
    /** The half width of an arm at its foot and at its tip, and how far its ridge stands out. */
    armWidth: { foot: 0.007, tip: 0.0045, raise: 0.008 },
    /** The radius of the round knob at the tip of each arm. */
    knob: 0.006,
    /** The yoke between the arms: its height, its half length, its half width, and its raise. */
    yoke: { y: 0.056, half: 0.041, width: 0.004, raise: 0.007 },
    /**
     * The strings from the sound box to the yoke: their number, their half spread at the box and at
     * the yoke, their half width, and their raise.
     */
    strings: { count: 5, foot: 0.016, top: 0.02, half: 0.0018, raise: 0.003 },
  },
  /** The ribbon at the foot of the wreath: the half size of its knot, its two loops, and its two tails. */
  ribbon: {
    knot: 0.011,
    /** The angle of a loop from the horizontal in degrees, its length, and its width. */
    loop: { angle: 30, length: 0.03, width: 0.014 },
    /** The angle of a tail below the horizontal in degrees, its length, and its width. */
    tail: { angle: 22, length: 0.046, width: 0.01 },
  },
} as const;

/** The unit direction of the light that the relief takes: from above, the left, and the front. */
const RELIEF_LIGHT: Vec3 = (() => {
  const light: Vec3 = [-0.35, 0.75, 0.55];
  const length = Math.hypot(...light);
  return [light[0] / length, light[1] / length, light[2] / length];
})();

/** The place and the material of the relief of the crest. */
interface Relief {
  /** The triangles of the shell. */
  readonly list: TriangleList;
  /** The hall unit. */
  readonly unit: number;
  /** The x of the stage axis, the height of the middle of the wreath, and the z of the plane. */
  readonly origin: Vec3;
  /** 1 for the right half of the crest, -1 for its mirror on the left. */
  readonly mirror: number;
  /** The linear color of the gilding. */
  readonly color: Rgb;
}

/** The kind of each face of the relief: a moulded block, lit by the wash of the stage end. */
const RELIEF_KIND = HALL_KIND.ornament + ORGAN_KIND;

/**
 * Gives the place of a point of the crest in the room.
 *
 * @param relief The relief.
 * @param p The point on the plane of the crest.
 * @param raise How far the point stands out of the plane, as a part of the hall unit.
 * @returns The point in meters.
 */
function place(relief: Relief, p: CrestPoint, raise: number): Vec3 {
  const { unit, origin, mirror } = relief;
  return [origin[0] + mirror * p[0] * unit, origin[1] + p[1] * unit, origin[2] + raise * unit];
}

/**
 * Adds one face of the relief. The face turns to the side of `outward`, and its local value is
 * high where it turns to the light, so that the shader gives each face its own shade.
 *
 * @param relief The relief.
 * @param corners The three corners in meters.
 * @param outward The side that the face turns to, the front by default.
 */
function addFacet(
  relief: Relief,
  corners: readonly [Vec3, Vec3, Vec3],
  outward: Vec3 = [0, 0, 1],
): void {
  const [a, b, c] = corners;
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...n);
  if (length === 0) {
    return;
  }

  const sign = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0 ? -1 : 1;
  const facing =
    (sign * (n[0] * RELIEF_LIGHT[0] + n[1] * RELIEF_LIGHT[1] + n[2] * RELIEF_LIGHT[2])) / length;
  const local = Math.min(1, Math.max(0, (facing + 0.15) / 1.05));
  const ordered: readonly [Vec3, Vec3, Vec3] = sign > 0 ? [a, b, c] : [a, c, b];
  const anchor: [number, number] = [relief.origin[0], relief.origin[2]];
  relief.list.add(ordered, relief.color, anchor, RELIEF_KIND, [local, local, local]);
}

/**
 * Adds a ridge along a line: two strips that slope from a raised middle line to the edges on the
 * plane, and a cap at each end.
 *
 * @param relief The relief.
 * @param path The middle line.
 * @param half The half width at the start and at the end of the line.
 * @param raise How far the middle line stands out.
 */
function addRidge(
  relief: Relief,
  path: readonly CrestPoint[],
  half: readonly [number, number],
  raise: number,
): void {
  const last = path.length - 1;
  const rows = path.map((p, i) => {
    const before = path[Math.max(0, i - 1)] ?? p;
    const after = path[Math.min(last, i + 1)] ?? p;
    const tx = after[0] - before[0];
    const ty = after[1] - before[1];
    const length = Math.hypot(tx, ty) || 1;
    const w = half[0] + (half[1] - half[0]) * (last > 0 ? i / last : 0);
    const nx = (-ty / length) * w;
    const ny = (tx / length) * w;
    return {
      left: place(relief, [p[0] + nx, p[1] + ny], 0),
      ridge: place(relief, p, raise),
      right: place(relief, [p[0] - nx, p[1] - ny], 0),
      along: [(relief.mirror * tx) / length, ty / length, 0] satisfies Vec3,
    };
  });
  for (let i = 0; i < last; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    if (!a || !b) {
      continue;
    }
    addFacet(relief, [a.left, b.left, b.ridge]);
    addFacet(relief, [a.left, b.ridge, a.ridge]);
    addFacet(relief, [a.ridge, b.ridge, b.right]);
    addFacet(relief, [a.ridge, b.right, a.right]);
  }

  const first = rows[0];
  const end = rows[last];
  if (first && end) {
    const back: Vec3 = [-first.along[0], -first.along[1], 0];
    addFacet(relief, [first.left, first.right, first.ridge], back);
    addFacet(relief, [end.left, end.right, end.ridge], end.along);
  }
}

/**
 * Adds a leaf: a lozenge with a raised midrib, from its foot along a direction.
 *
 * @param relief The relief.
 * @param foot The foot of the leaf.
 * @param angle The direction from the foot to the tip, in radians from the x axis.
 * @param length The length of the leaf.
 * @param width The width of the leaf.
 * @param raise How far the midrib stands out.
 */
function addLeaf(
  relief: Relief,
  foot: CrestPoint,
  angle: number,
  length: number,
  width: number,
  raise: number,
): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // A point along the leaf and across it, as parts of its length and of its half width.
  const at = (along: number, across: number, up: number): Vec3 =>
    place(
      relief,
      [
        foot[0] + dx * along * length - dy * across * 0.5 * width,
        foot[1] + dy * along * length + dx * across * 0.5 * width,
      ],
      up * raise,
    );
  const base = at(0, 0, 0);
  const tip = at(1, 0, 0);
  for (const side of [-1, 1]) {
    // The outline of a laurel leaf: wide in its lower half, with a long point.
    const edge = LEAF_OUTLINE.map(([along, across]) => at(along, side * across, 0));
    const rib = LEAF_OUTLINE.map(([along]) => at(along, 0, 1));
    const [e0, e1, e2] = edge;
    const [r0, r1, r2] = rib;
    if (!e0 || !e1 || !e2 || !r0 || !r1 || !r2) {
      continue;
    }
    addFacet(relief, [base, e0, r0]);
    addFacet(relief, [e0, e1, r1]);
    addFacet(relief, [e0, r1, r0]);
    addFacet(relief, [e1, e2, r2]);
    addFacet(relief, [e1, r2, r1]);
    addFacet(relief, [e2, tip, r2]);
  }
}

/**
 * The outline of a leaf on one side of its midrib, from its foot to its tip: the place along the
 * leaf as a part of its length, and the place across as a part of its half width.
 */
const LEAF_OUTLINE: readonly CrestPoint[] = [
  [0.18, 0.75],
  [0.45, 1],
  [0.75, 0.6],
];

/**
 * Adds a dome: a ring of faces that rises from a closed outline on the plane, and a low fan to its
 * raised middle, so that the dome reads round and shows no rays.
 *
 * @param relief The relief.
 * @param middle The middle of the dome.
 * @param outline The outline, in order.
 * @param raise How far the middle stands out.
 */
function addDome(
  relief: Relief,
  middle: CrestPoint,
  outline: readonly CrestPoint[],
  raise: number,
): void {
  const apex = place(relief, middle, raise);
  const inner = (p: CrestPoint): Vec3 =>
    place(
      relief,
      [middle[0] + 0.6 * (p[0] - middle[0]), middle[1] + 0.6 * (p[1] - middle[1])],
      0.8 * raise,
    );
  for (const [i, p] of outline.entries()) {
    const q = outline[(i + 1) % outline.length];
    if (q) {
      addFacet(relief, [place(relief, p, 0), place(relief, q, 0), inner(q)]);
      addFacet(relief, [place(relief, p, 0), inner(q), inner(p)]);
      addFacet(relief, [apex, inner(p), inner(q)]);
    }
  }
}

/**
 * Gives the points of a circle.
 *
 * @param middle The middle of the circle.
 * @param radius The radius.
 * @param steps The number of points.
 * @returns The points, in order.
 */
function circle(middle: CrestPoint, radius: number, steps: number): CrestPoint[] {
  return Array.from({ length: steps }, (_, k): CrestPoint => {
    const angle = (k / steps) * Math.PI * 2;
    return [middle[0] + radius * Math.cos(angle), middle[1] + radius * Math.sin(angle)];
  });
}

/**
 * Adds the right branch of the wreath, or its mirror: a stem on a circle, with pairs of leaves
 * that point to its tip, one leaf out of the circle and one into it, and a leaf at the tip.
 *
 * @param relief The relief.
 */
function addBranch(relief: Relief): void {
  const { radius, ends, leaves, leaf, spread, stem } = CREST.wreath;
  const start = (ends[0] * Math.PI) / 180;
  const stop = (ends[1] * Math.PI) / 180;
  const at = (angle: number): CrestPoint => [radius * Math.cos(angle), radius * Math.sin(angle)];
  const steps = 36;
  const path = Array.from({ length: steps + 1 }, (_, k) =>
    at(start + ((stop - start) * k) / steps),
  );
  addRidge(relief, path, [stem.half, stem.half * 0.7], stem.raise);

  const turn = (spread * Math.PI) / 180;
  const pitch = (stop - start) / leaves;
  for (let k = 0; k < leaves; k++) {
    const size = 1 - (0.3 * k) / leaves;
    const outer = start + (k + 0.3) * pitch;
    const inner = start + (k + 0.8) * pitch;
    // The stem runs toward larger angles, so its direction is the angle plus a quarter turn.
    const length = leaf.length * size;
    const width = leaf.width * size;
    addLeaf(relief, at(outer), outer + Math.PI / 2 - turn, length, width, leaf.raise);
    addLeaf(relief, at(inner), inner + Math.PI / 2 + turn, length, width, leaf.raise);
  }
  addLeaf(relief, at(stop), stop + Math.PI / 2, leaf.length * 0.75, leaf.width * 0.7, leaf.raise);
}

/**
 * Adds the right arm of the lyre with its knob, or its mirror.
 *
 * @param relief The relief.
 */
function addArm(relief: Relief): void {
  const { arm, armWidth, knob } = CREST.lyre;
  // A smooth line through the points of the arm (Catmull-Rom), with four steps in each part.
  const path: CrestPoint[] = [];
  for (let i = 0; i + 1 < arm.length; i++) {
    const p0 = arm[Math.max(0, i - 1)];
    const p1 = arm[i];
    const p2 = arm[i + 1];
    const p3 = arm[Math.min(arm.length - 1, i + 2)];
    if (!p0 || !p1 || !p2 || !p3) {
      continue;
    }
    for (let s = 0; s < 4; s++) {
      const t = s / 4;
      const curve = (k: 0 | 1): number =>
        0.5 *
        (2 * p1[k] +
          (p2[k] - p0[k]) * t +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
          (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
      path.push([curve(0), curve(1)]);
    }
  }
  const tip = arm.at(-1);
  if (tip) {
    path.push(tip);
    addDome(relief, tip, circle(tip, knob, 10), armWidth.raise);
  }
  addRidge(relief, path, [armWidth.foot, armWidth.tip], armWidth.raise);
}

/**
 * Adds the parts of the crest on the stage axis: the sound box, the yoke, and the strings of the
 * lyre, and the knot, the loops, and the tails of the ribbon.
 *
 * @param relief The relief, with no mirror.
 */
function addMiddle(relief: Relief): void {
  const { box, yoke, strings } = CREST.lyre;
  const bowl: CrestPoint[] = [];
  const steps = 24;
  for (let k = 0; k <= steps; k++) {
    const angle = -(k / steps) * Math.PI;
    bowl.push([box.half * Math.cos(angle), box.top + box.depth * Math.sin(angle)]);
  }
  addDome(relief, [0, box.top - 0.4 * box.depth], bowl, box.raise);

  addRidge(
    relief,
    [
      [-yoke.half, yoke.y],
      [yoke.half, yoke.y],
    ],
    [yoke.width, yoke.width],
    yoke.raise,
  );
  for (let k = 0; k < strings.count; k++) {
    const t = strings.count > 1 ? (2 * k) / (strings.count - 1) - 1 : 0;
    addRidge(
      relief,
      [
        [t * strings.foot, box.top],
        [t * strings.top, yoke.y - yoke.width],
      ],
      [strings.half, strings.half],
      strings.raise,
    );
  }

  const { knot, loop, tail } = CREST.ribbon;
  const foot: CrestPoint = [0, -CREST.wreath.radius];
  const raise = CREST.wreath.leaf.raise;
  for (const side of [-1, 1]) {
    const up = (loop.angle * Math.PI) / 180;
    const down = (tail.angle * Math.PI) / 180;
    addLeaf(relief, foot, side > 0 ? up : Math.PI - up, loop.length, loop.width, raise);
    addLeaf(relief, foot, side > 0 ? -down : Math.PI + down, tail.length, tail.width, raise);
  }
  addDome(
    relief,
    foot,
    [
      [knot, foot[1]],
      [0, foot[1] + 0.8 * knot],
      [-knot, foot[1]],
      [0, foot[1] - 0.8 * knot],
    ],
    1.4 * raise,
  );
}

/**
 * Adds the gilded crest on the cornice of the middle tower of the organ: the plinth, and on it a
 * lyre in an open wreath of laurel, tied with a ribbon at its foot.
 *
 * @param list The triangles of the shell.
 * @param y The height of the top of the cornice.
 * @param z The z of the plane of the crest.
 * @param unit The hall unit.
 * @param palette The colors.
 */
export function addCrest(
  list: TriangleList,
  y: number,
  z: number,
  unit: number,
  palette: HallPalette,
): void {
  const { plinth, lift, wreath } = CREST;
  addBox(
    list,
    [-plinth.half * unit, y, z - plinth.depth * unit],
    [plinth.half * unit, y + plinth.height * unit, z],
    palette.gold,
    HALL_KIND.gilt + ORGAN_KIND,
    ['-y', '-z'],
  );

  const middle = y + (plinth.height + lift + wreath.radius) * unit;
  for (const mirror of [1, -1]) {
    const relief: Relief = { list, unit, origin: [0, middle, z], mirror, color: palette.gold };
    addBranch(relief);
    addArm(relief);
    if (mirror > 0) {
      addMiddle(relief);
    }
  }
}

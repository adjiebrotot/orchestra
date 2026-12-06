import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/** With no index: three vertices for each triangle. */
export interface HallMesh {
  /** In meters. */
  readonly positions: Float32Array;
  /** Linear r, g, b. */
  readonly colors: Float32Array;
  readonly normals: Float32Array;
  /** The kind of each face ({@link HALL_KIND}). */
  readonly kinds: Float32Array;
  /** From 0 at the foot to 1 at the top. */
  readonly locals: Float32Array;
  /**
   * The x and z of the center of the quad or the lamp. The cutaway keeps or drops each part as a
   * whole.
   */
  readonly anchors: Float32Array;
}

export class TriangleList {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly normals: number[] = [];
  readonly kinds: number[] = [];
  readonly locals: number[] = [];
  readonly anchors: number[] = [];

  /** Adds a triangle. The corners go counterclockwise, seen from the side that shows. */
  add(
    corners: readonly [Vec3, Vec3, Vec3],
    color: Rgb,
    anchor: readonly [number, number],
    kind: number,
    locals: readonly [number, number, number],
  ): void {
    const [a, b, c] = corners;
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Vec3 = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const length = Math.hypot(...n) || 1;
    for (const [i, p] of corners.entries()) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(color[0], color[1], color[2]);
      this.normals.push(n[0] / length, n[1] / length, n[2] / length);
      this.kinds.push(kind);
      this.locals.push(locals[i] ?? 0);
      this.anchors.push(anchor[0], anchor[1]);
    }
  }

  build(): HallMesh {
    return {
      positions: new Float32Array(this.positions),
      colors: new Float32Array(this.colors),
      normals: new Float32Array(this.normals),
      kinds: new Float32Array(this.kinds),
      locals: new Float32Array(this.locals),
      anchors: new Float32Array(this.anchors),
    };
  }
}

/**
 * Adds a quad, counterclockwise from the side that shows. The height on the face goes from 0 at
 * the first two corners to 1 at the last two.
 */
function addQuad(
  list: TriangleList,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  color: Rgb,
  kind: number,
): void {
  const [a, b, c, d] = corners;
  const anchor: [number, number] = [
    (a[0] + b[0] + c[0] + d[0]) / 4,
    (a[2] + b[2] + c[2] + d[2]) / 4,
  ];
  list.add([a, b, c], color, anchor, kind, [0, 0, 1]);
  list.add([a, c, d], color, anchor, kind, [0, 1, 1]);
}

/**
 * Adds a quad that shows to `facing`, whatever the order of its corners. The first two corners
 * stay at the foot. `color` is linear.
 */
export function addFacing(
  list: TriangleList,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  color: Rgb,
  kind: number,
  facing: Vec3,
): void {
  const [a, b, c, d] = corners;
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const turned = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] >= 0;
  addQuad(list, turned ? [a, b, c, d] : [b, a, d, c], color, kind);
}

export interface WallFrame {
  /** The x and the z on the wall. */
  readonly origin: readonly [number, number];
  /** The unit direction along the wall. */
  readonly along: readonly [number, number];
  /** The unit direction into the room. */
  readonly inward: readonly [number, number];
}

export type PrismFace = 'back' | 'front' | 'start' | 'end' | 'top' | 'bottom';

export interface PrismSpan {
  /** The first and the last place along the wall, from the origin. */
  readonly s: readonly [number, number];
  /** The distance from the wall. */
  readonly d: readonly [number, number];
  /** The height of the foot and of the top. */
  readonly y: readonly [number, number];
}

export function framePoint(frame: WallFrame, s: number, d: number, y: number): Vec3 {
  return [
    frame.origin[0] + frame.along[0] * s + frame.inward[0] * d,
    y,
    frame.origin[1] + frame.along[1] * s + frame.inward[1] * d,
  ];
}

/**
 * Adds a prism on a wall of any direction. The front face goes from `s[0]` to `s[1]`, so its place
 * across the face runs along the wall. `color` is linear.
 */
export function addPrism(
  list: TriangleList,
  frame: WallFrame,
  span: PrismSpan,
  color: Rgb,
  kind: number,
  skip: readonly PrismFace[] = [],
): void {
  const [s0, s1] = span.s;
  const [d0, d1] = span.d;
  const [y0, y1] = span.y;
  const at = (s: number, d: number, y: number): Vec3 => framePoint(frame, s, d, y);
  const inward: Vec3 = [frame.inward[0], 0, frame.inward[1]];
  const along: Vec3 = [frame.along[0], 0, frame.along[1]];
  const faces: readonly [PrismFace, readonly [Vec3, Vec3, Vec3, Vec3], Vec3][] = [
    ['front', [at(s0, d1, y0), at(s1, d1, y0), at(s1, d1, y1), at(s0, d1, y1)], inward],
    ['back', [at(s0, d0, y0), at(s1, d0, y0), at(s1, d0, y1), at(s0, d0, y1)], neg(inward)],
    ['start', [at(s0, d0, y0), at(s0, d1, y0), at(s0, d1, y1), at(s0, d0, y1)], neg(along)],
    ['end', [at(s1, d0, y0), at(s1, d1, y0), at(s1, d1, y1), at(s1, d0, y1)], along],
    ['top', [at(s0, d0, y1), at(s1, d0, y1), at(s1, d1, y1), at(s0, d1, y1)], [0, 1, 0]],
    ['bottom', [at(s0, d0, y0), at(s1, d0, y0), at(s1, d1, y0), at(s0, d1, y0)], [0, -1, 0]],
  ];
  for (const [face, corners, facing] of faces) {
    if (!skip.includes(face)) {
      addFacing(list, corners, color, kind, facing);
    }
  }
}

function neg(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

export type BoxFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

export function addBox(
  list: TriangleList,
  min: Vec3,
  max: Vec3,
  color: Rgb,
  kind: number,
  skip: readonly BoxFace[] = [],
): void {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const faces: readonly [BoxFace, readonly [Vec3, Vec3, Vec3, Vec3], Vec3][] = [
    [
      '+z',
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
    ],
    [
      '-z',
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      [0, 0, -1],
    ],
    [
      '+x',
      [
        [x1, y0, z0],
        [x1, y0, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [1, 0, 0],
    ],
    [
      '-x',
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
    ],
    [
      '+y',
      [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 1, 0],
    ],
    [
      '-y',
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
    ],
  ];
  for (const [face, corners, facing] of faces) {
    if (!skip.includes(face)) {
      addFacing(list, corners, color, kind, facing);
    }
  }
}

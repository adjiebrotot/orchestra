import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';

/** The geometry of one part of the hall, with no index: three vertices for each triangle. */
export interface HallMesh {
  /** x, y, z of each vertex, in meters. */
  readonly positions: Float32Array;
  /** Linear r, g, b of each vertex. */
  readonly colors: Float32Array;
  /** The normal of the face of each vertex. */
  readonly normals: Float32Array;
  /** The kind of the face of each vertex ({@link HALL_KIND}). */
  readonly kinds: Float32Array;
  /** The height on the face of each vertex, from 0 at the foot to 1 at the top. */
  readonly locals: Float32Array;
  /**
   * The anchor of the part of each vertex on the floor: x and z of the center of its quad or its
   * lamp. The cutaway keeps or drops each part as a whole.
   */
  readonly anchors: Float32Array;
}

/** Collects triangles with a color, a kind, and a normal for each vertex. */
export class TriangleList {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly normals: number[] = [];
  readonly kinds: number[] = [];
  readonly locals: number[] = [];
  readonly anchors: number[] = [];

  /**
   * Adds a triangle. The corners go counterclockwise, seen from the side that shows.
   *
   * @param corners The corners.
   * @param color The color of the triangle.
   * @param anchor The anchor of the part on the floor (x, z).
   * @param kind The kind of the face.
   * @param locals The height on the face of each corner.
   * @param smooth The unit normal of each corner of a round surface. Without it, each corner takes
   *   the normal of the flat face.
   */
  add(
    corners: readonly [Vec3, Vec3, Vec3],
    color: Rgb,
    anchor: readonly [number, number],
    kind: number,
    locals: readonly [number, number, number],
    smooth?: readonly [Vec3, Vec3, Vec3],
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
      const normal = smooth?.[i];
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(color[0], color[1], color[2]);
      if (normal) {
        this.normals.push(normal[0], normal[1], normal[2]);
      } else {
        this.normals.push(n[0] / length, n[1] / length, n[2] / length);
      }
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
 * Adds a quad: two triangles, corners counterclockwise from the side that shows. The height on
 * the face goes from 0 at the first two corners to 1 at the last two, as in a vertical face that
 * starts at its foot.
 */
export function addQuad(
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
 * Adds a quad that shows to one side, whatever the order of its corners. The quad flips when the
 * normal of its first triangle points away from the wanted side, and the first two corners stay
 * at the foot.
 *
 * @param list The triangles.
 * @param corners The corners of a rectangle, in the order of {@link addQuad}.
 * @param color The linear color.
 * @param kind The kind of the face.
 * @param facing The direction that the face turns to, such as the vector from the face to the
 *   inside of the hall.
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

/**
 * A frame on the floor plan for a part on a wall of any direction: a point on the wall, the unit
 * direction along the wall, and the unit direction from the wall into the room.
 */
export interface WallFrame {
  /** The x and the z of the origin, on the wall. */
  readonly origin: readonly [number, number];
  /** The unit direction along the wall. */
  readonly along: readonly [number, number];
  /** The unit direction from the wall into the room. */
  readonly inward: readonly [number, number];
}

/**
 * A face of a prism on a wall: the face on the wall (`back`), the face toward the room (`front`),
 * the ends along the wall (`start`, `end`), and the top and the foot.
 */
export type PrismFace = 'back' | 'front' | 'start' | 'end' | 'top' | 'bottom';

/** The extent of a prism in a {@link WallFrame}: along the wall, from the wall, and in height. */
export interface PrismSpan {
  /** The first and the last place along the wall, from the origin. */
  readonly s: readonly [number, number];
  /** The least and the largest distance from the wall. */
  readonly d: readonly [number, number];
  /** The height of the foot and of the top. */
  readonly y: readonly [number, number];
}

/**
 * Gives a point of a wall frame.
 *
 * @param frame The frame.
 * @param s The place along the wall.
 * @param d The distance from the wall.
 * @param y The height.
 * @returns The point.
 */
export function framePoint(frame: WallFrame, s: number, d: number, y: number): Vec3 {
  return [
    frame.origin[0] + frame.along[0] * s + frame.inward[0] * d,
    y,
    frame.origin[1] + frame.along[1] * s + frame.inward[1] * d,
  ];
}

/**
 * Adds a prism that stands on a wall of any direction: a box with its faces along the wall, so
 * that a part of the angled slat walls has the same form as a part of a straight wall. The front
 * face goes from the start (`s[0]`) to the end (`s[1]`), so its place across the face runs along
 * the wall.
 *
 * @param list The triangles.
 * @param frame The frame of the wall.
 * @param span The extent of the prism.
 * @param color The linear color.
 * @param kind The kind of the faces.
 * @param skip The faces to leave out.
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

/**
 * Gives the opposite of a vector.
 *
 * @param v The vector.
 * @returns The vector with each part negated.
 */
function neg(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

/** A face of a box: the axis and the side, such as `+z` for the face that points to +z. */
export type BoxFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

/**
 * Adds the faces of a box that shows to the room. A part that stands on a wall or on a slab needs
 * no face on its back or on its foot, so a call can leave faces out.
 *
 * @param list The triangles.
 * @param min The corner with the least x, y, and z.
 * @param max The corner with the largest x, y, and z.
 * @param color The linear color.
 * @param kind The kind of the faces.
 * @param skip The faces to leave out.
 */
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

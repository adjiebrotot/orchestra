import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';

/** The kind of a face of the wood hall, for its shader (`wood-hall-shader.ts`). */
export const WOOD_KIND = {
  /** The thin edge and the back of a shell. */
  edge: 1,
  plaster: 2,
  seat: 3,
  pipe: 4,
  floor: 5,
  /** The floors and the steps of the terraces. */
  deck: 6,
  /** The face of a tall shell: a shell with a wash of light from a hidden lamp at its foot. */
  sail: 7,
  /** A lamp: a bright strip or a disc that shows its own color. */
  lamp: 8,
  /** The face of a wall of vertical slats. */
  slat: 9,
  /** The face of a leaf of the canopy: a tall shell with a concave shade across its width. */
  leaf: 10,
  /** The face of a big wall of the room: a lit top edge and a wash that falls to a mid wood tone. */
  wall: 11,
} as const;

export type WoodKind = (typeof WOOD_KIND)[keyof typeof WOOD_KIND];

/**
 * The distance of a point from the nearest cove lamp along its surface, when no lamp is near, in
 * meters.
 */
export const NO_COVE = 99;

/**
 * The look of a flat face: its linear color, its kind, its share of the stage light, and its
 * distance from the nearest cove lamp (`edge`, in meters). A grid also gives each point its place
 * across the grid, from the lit edge at 0 to the far edge at 1 (`across`).
 */
export interface FaceLook {
  readonly color: Rgb;
  readonly kind: WoodKind;
  readonly share: number;
  readonly edge?: number;
}

/**
 * The longest distance, in meters, over which the light structure of a shell goes from the lit
 * edge to the far edge. A taller shell has its far side from this distance on, so a wall keeps a
 * narrow lit band along its cove.
 */
const ACROSS_LIMIT = 4;

/**
 * Gives the place of a point across a grid, from 0 at the edge with the cove lamp to 1 at the far
 * edge. A grid with no lamp gives 0.
 */
function litShare(edges: Float32Array | undefined, k: number, width: number, rows: number): number {
  if (!edges) {
    return 0;
  }
  const i = k % width;
  const total = Math.min(Math.max(edges[i] ?? 0, edges[rows * width + i] ?? 0), ACROSS_LIMIT);
  return total > 0 ? Math.min((edges[k] ?? 0) / total, 1) : 0;
}

type Quad = readonly [Vec3, Vec3, Vec3, Vec3];

function cross(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/**
 * The faces of the wood hall as one indexed mesh (design 4.5, wood hall). A grid shares its points
 * between its faces, so its light is smooth. A flat face has its own points.
 */
export class WoodHallFaces {
  readonly #positions: number[] = [];
  readonly #normals: number[] = [];
  readonly #colors: number[] = [];
  readonly #uvs: number[] = [];
  readonly #kinds: number[] = [];
  readonly #shares: number[] = [];
  readonly #edges: number[] = [];
  readonly #acrosses: number[] = [];
  readonly #indices: number[] = [];

  #point(
    p: Vec3,
    n: Vec3,
    uv: readonly [number, number],
    color: Rgb,
    kind: number,
    share: number,
    edge: number,
    across = 0,
  ): number {
    this.#positions.push(p[0], p[1], p[2]);
    this.#normals.push(n[0], n[1], n[2]);
    this.#colors.push(color[0], color[1], color[2]);
    this.#uvs.push(uv[0], uv[1]);
    this.#kinds.push(kind);
    this.#shares.push(share);
    this.#edges.push(edge);
    this.#acrosses.push(across);
    return this.#kinds.length - 1;
  }

  /**
   * Adds a grid. It shows to the side of its normals, or to the other side when `lift` is less
   * than 0. `lift` moves each point along its normal, in meters. `shares` gives the light share of
   * each point, or one value for all points. `edges` gives the distance of each point from the
   * nearest cove lamp.
   */
  addGrid(
    grid: SurfaceGrid,
    color: Rgb,
    kind: WoodKind,
    shares: Float32Array | number,
    lift = 0,
    edges?: Float32Array,
  ): void {
    const { positions, normals, uvs, columns, rows } = grid;
    const width = columns + 1;
    const side = lift < 0 ? -1 : 1;
    const first = this.#kinds.length;
    for (let k = 0; k < width * (rows + 1); k++) {
      const n: Vec3 = [normals[k * 3] ?? 0, normals[k * 3 + 1] ?? 0, normals[k * 3 + 2] ?? 0];
      this.#point(
        [
          (positions[k * 3] ?? 0) + n[0] * lift,
          (positions[k * 3 + 1] ?? 0) + n[1] * lift,
          (positions[k * 3 + 2] ?? 0) + n[2] * lift,
        ],
        [n[0] * side, n[1] * side, n[2] * side],
        [uvs[k * 2] ?? 0, uvs[k * 2 + 1] ?? 0],
        color,
        kind,
        shares instanceof Float32Array ? (shares[k] ?? 0) : shares,
        edges?.[k] ?? NO_COVE,
        litShare(edges, k, width, rows),
      );
    }

    // The order of the corners that shows to the normals of the grid.
    const at = (k: number): Vec3 => [
      positions[k * 3] ?? 0,
      positions[k * 3 + 1] ?? 0,
      positions[k * 3 + 2] ?? 0,
    ];
    const face = cross(at(0), at(1), at(width));
    const turned =
      (face[0] * (normals[0] ?? 0) + face[1] * (normals[1] ?? 0) + face[2] * (normals[2] ?? 0)) *
        side <
      0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const a = first + j * width + i;
        const b = a + 1;
        const c = b + width;
        const d = a + width;
        if (turned) {
          this.#indices.push(a, c, b, a, d, c);
        } else {
          this.#indices.push(a, b, c, a, c, d);
        }
      }
    }
  }

  /**
   * Adds a shell with a thickness in meters: its face, its back, and the thin edge between them.
   * The back and the edge take the color `edge` of `look`. With `lamp`, the thin edge of the top
   * border is a line of the lamp kind.
   */
  addShell(
    grid: SurfaceGrid,
    thickness: number,
    look: {
      readonly color: Rgb;
      readonly edge: Rgb;
      readonly kind: WoodKind;
      readonly lamp?: boolean;
    },
    shares: Float32Array,
    edges?: Float32Array,
  ): void {
    const { color, edge, kind, lamp = false } = look;
    this.addGrid(grid, color, kind, shares, 0, edges);
    this.addGrid(grid, edge, WOOD_KIND.edge, 0.5, -thickness);

    const { positions, normals, columns, rows } = grid;
    const width = columns + 1;
    const front = (k: number): Vec3 => [
      positions[k * 3] ?? 0,
      positions[k * 3 + 1] ?? 0,
      positions[k * 3 + 2] ?? 0,
    ];
    const back = (k: number): Vec3 => [
      (positions[k * 3] ?? 0) - (normals[k * 3] ?? 0) * thickness,
      (positions[k * 3 + 1] ?? 0) - (normals[k * 3 + 1] ?? 0) * thickness,
      (positions[k * 3 + 2] ?? 0) - (normals[k * 3 + 2] ?? 0) * thickness,
    ];
    // Each border of the grid, with a point one step in from it.
    const borders: (readonly [from: number, to: number, inner: number])[] = [];
    for (let i = 0; i < columns; i++) {
      borders.push([i, i + 1, i + width]);
      const top: readonly [number, number, number] = [
        rows * width + i,
        rows * width + i + 1,
        (rows - 1) * width + i,
      ];
      if (lamp) {
        this.#addEdge(top, front, back, { color: edge, kind: WOOD_KIND.lamp, share: 1 });
      } else {
        borders.push(top);
      }
    }
    for (let j = 0; j < rows; j++) {
      borders.push([j * width, (j + 1) * width, j * width + 1]);
      borders.push([j * width + columns, (j + 1) * width + columns, j * width + columns - 1]);
    }
    for (const border of borders) {
      const [from, to] = border;
      this.#addEdge(border, front, back, {
        color: edge,
        kind: WOOD_KIND.edge,
        share: ((shares[from] ?? 0) + (shares[to] ?? 0)) / 2,
      });
    }
  }

  /** Adds the thin quad between the front and the back of one border segment of a shell. */
  #addEdge(
    [from, to, inner]: readonly [number, number, number],
    front: (k: number) => Vec3,
    back: (k: number) => Vec3,
    look: FaceLook,
  ): void {
    const a = front(from);
    const b = front(to);
    const inside = front(inner);
    this.addQuad([a, b, back(to), back(from)], look, [
      a[0] - inside[0],
      a[1] - inside[1],
      a[2] - inside[2],
    ]);
  }

  /**
   * Adds a flat quad that shows to `facing`, whatever the order of its corners. The first two
   * corners are at the foot of the face. `uvs` replaces the distances of the corners from the
   * first corner.
   */
  addQuad(
    corners: Quad,
    look: FaceLook,
    facing: Vec3,
    uvs?: readonly (readonly [number, number])[],
  ): void {
    const [a, b, , d] = corners;
    const n = cross(a, b, d);
    const length = Math.hypot(...n) || 1;
    const turned = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] < 0;
    const sign = turned ? -1 : 1;
    const normal: Vec3 = [(n[0] / length) * sign, (n[1] / length) * sign, (n[2] / length) * sign];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const rise = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const corner: readonly (readonly [number, number])[] = uvs ?? [
      [0, 0],
      [run, 0],
      [run, rise],
      [0, rise],
    ];
    const first = this.#kinds.length;
    for (const [k, point] of corners.entries()) {
      this.#point(
        point,
        normal,
        corner[k] ?? [0, 0],
        look.color,
        look.kind,
        look.share,
        look.edge ?? NO_COVE,
      );
    }
    if (turned) {
      this.#indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
    } else {
      this.#indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }

  /** Adds a flat disc around `center` that shows to `normal`, as a fan of `segments` triangles. */
  addDisc(center: Vec3, normal: Vec3, radius: number, look: FaceLook, segments = 10): void {
    const axis: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = cross([0, 0, 0], normal, axis);
    const length = Math.hypot(...u) || 1;
    const unit: Vec3 = [u[0] / length, u[1] / length, u[2] / length];
    const v = cross([0, 0, 0], normal, unit);
    const rim = (k: number): Vec3 => {
      const angle = (2 * Math.PI * k) / segments;
      const c = Math.cos(angle) * radius;
      const s = Math.sin(angle) * radius;
      return [
        center[0] + unit[0] * c + v[0] * s,
        center[1] + unit[1] * c + v[1] * s,
        center[2] + unit[2] * c + v[2] * s,
      ];
    };
    for (let k = 0; k < segments; k++) {
      this.addTriangle([center, rim(k), rim(k + 1)], look, normal, [
        [0, 0],
        [0, 0],
        [0, 0],
      ]);
    }
  }

  /** Adds a flat triangle that shows to `facing`, whatever the order of its corners. */
  addTriangle(
    corners: readonly [Vec3, Vec3, Vec3],
    look: FaceLook,
    facing: Vec3,
    uvs: readonly (readonly [number, number])[],
  ): void {
    const [a, b, c] = corners;
    const n = cross(a, b, c);
    const length = Math.hypot(...n) || 1;
    const turned = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] < 0;
    const sign = turned ? -1 : 1;
    const normal: Vec3 = [(n[0] / length) * sign, (n[1] / length) * sign, (n[2] / length) * sign];
    const first = this.#kinds.length;
    for (const [k, point] of corners.entries()) {
      this.#point(
        point,
        normal,
        uvs[k] ?? [0, 0],
        look.color,
        look.kind,
        look.share,
        look.edge ?? NO_COVE,
      );
    }
    if (turned) {
      this.#indices.push(first, first + 2, first + 1);
    } else {
      this.#indices.push(first, first + 1, first + 2);
    }
  }

  /**
   * Adds a box with no bottom, turned around y. `center` is the middle of its foot, `half` gives
   * half of its width and of its depth and its full height, in meters, and `turn` is in radians.
   */
  addBox(center: Vec3, half: Vec3, turn: number, look: FaceLook): void {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (x: number, y: number, z: number): Vec3 => [
      center[0] + x * cos + z * sin,
      center[1] + y,
      center[2] - x * sin + z * cos,
    ];
    const [w, h, d] = half;
    const side = (x0: number, z0: number, x1: number, z1: number): void => {
      const out = at((x0 + x1) / 2, 0, (z0 + z1) / 2);
      this.addQuad([at(x0, 0, z0), at(x1, 0, z1), at(x1, h, z1), at(x0, h, z0)], look, [
        out[0] - center[0],
        0,
        out[2] - center[2],
      ]);
    };
    side(-w, d, w, d);
    side(-w, -d, w, -d);
    side(w, -d, w, d);
    side(-w, -d, -w, d);
    this.addQuad([at(-w, h, d), at(w, h, d), at(w, h, -d), at(-w, h, -d)], look, [0, 1, 0]);
  }

  /**
   * Adds a prism with no bottom: the polygon `profile` of (forward, height) pairs in meters, in
   * order around its edge, extruded over `halfWidth` to each side. `center` is the middle of its
   * foot, and `turn` is in radians around y. The second value of each `uvs` is the height above
   * the foot.
   */
  addPrism(
    center: Vec3,
    turn: number,
    halfWidth: number,
    profile: readonly (readonly [number, number])[],
    look: FaceLook,
  ): void {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (x: number, forward: number, y: number): Vec3 => [
      center[0] + x * cos + forward * sin,
      center[1] + y,
      center[2] - x * sin + forward * cos,
    ];
    const count = profile.length;
    const middle = profile.reduce<[number, number]>(
      (sum, [f, y]) => [sum[0] + f / count, sum[1] + y / count],
      [0, 0],
    );
    const width = 2 * halfWidth;
    for (let k = 0; k < count; k++) {
      const [f0, y0] = profile[k] ?? middle;
      const [f1, y1] = profile[(k + 1) % count] ?? middle;
      if (y0 === 0 && y1 === 0) {
        continue;
      }
      const out = at(0, (f0 + f1) / 2 - middle[0], (y0 + y1) / 2 - middle[1]);
      this.addQuad(
        [
          at(-halfWidth, f0, y0),
          at(halfWidth, f0, y0),
          at(halfWidth, f1, y1),
          at(-halfWidth, f1, y1),
        ],
        look,
        [out[0] - center[0], out[1] - center[1], out[2] - center[2]],
        [
          [0, y0],
          [width, y0],
          [width, y1],
          [0, y1],
        ],
      );
    }
    for (const side of [-1, 1]) {
      const x = side * halfWidth;
      const outward: Vec3 = [side * cos, 0, -side * sin];
      for (let k = 1; k + 1 < count; k++) {
        const [f0, y0] = profile[0] ?? middle;
        const [f1, y1] = profile[k] ?? middle;
        const [f2, y2] = profile[k + 1] ?? middle;
        this.addTriangle([at(x, f0, y0), at(x, f1, y1), at(x, f2, y2)], look, outward, [
          [0, y0],
          [0, y1],
          [0, y2],
        ]);
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.#positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.#normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.#colors), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.#uvs), 2));
    geometry.setAttribute('kind', new BufferAttribute(new Float32Array(this.#kinds), 1));
    geometry.setAttribute('share', new BufferAttribute(new Float32Array(this.#shares), 1));
    geometry.setAttribute('edge', new BufferAttribute(new Float32Array(this.#edges), 1));
    geometry.setAttribute('across', new BufferAttribute(new Float32Array(this.#acrosses), 1));
    geometry.setIndex(new BufferAttribute(new Uint32Array(this.#indices), 1));
    return geometry;
  }
}

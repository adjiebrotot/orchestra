import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { SURFACES, addBall, lightAt } from './christmas-town-mesh.ts';
import { mix, normalOf } from '../venue-mesh.ts';
import type { Bake, BakeLight, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';

/**
 * The facades of the Christmas town (design 4.5, venues): the frame of a facade, and the parts of
 * an old facade. The values are in meters.
 */
export const FACADE = {
  /** The size of a cell of a wall, so that the bake shows the pool of light of each window. */
  cell: 0.55,
  /** The share of the lit windows with an advent candle arch, and with a paper star. */
  candleShare: 0.26,
  starShare: 0.16,
  surround: { width: 0.13, depth: 0.1 },
  /** A wall lantern: the height of its middle, and its distance from the wall. */
  lantern: { height: 2.35, out: 0.44 },
  /**
   * The pool of a lit window on the snow in front of it: the highest sill of a window with a
   * pool, the height of the light of the pool and its distance from the wall, its reach, and its
   * linear strength for a window with the light 1.
   */
  pool: { sill: 1.6, height: 0.5, out: 1.5, reach: 1.5, light: 0.42 },
} as const;

/** In linear values. A light value above 1 goes into the bloom. */
export const FACADE_COLORS = {
  snow: [0.7, 0.72, 0.82],
  icicle: [0.55, 0.65, 0.85],
  iron: [0.014, 0.014, 0.016],
  lanternGlass: [5.2, 2.9, 1.0],
  wreath: [0.02, 0.09, 0.03],
  berry: [0.5, 0.02, 0.02],
  darkGlass: [0.01, 0.012, 0.022],
  darkGlassTop: [0.03, 0.04, 0.08],
  star: [3.4, 2.0, 0.8],
} as const;

/**
 * The frame of a facade: the foot of its left end, seen from the square, the unit direction to
 * its right, and the unit direction out of it toward the square.
 */
export interface Facade {
  readonly origin: Vec3;
  readonly along: Vec3;
  readonly out: Vec3;
}

/** A rectangle of a facade: the left, the bottom, the right, and the top. */
export type Box = readonly [number, number, number, number];

/**
 * The right direction is up × out, so that a face of the facade that goes counterclockwise faces
 * the square. `out` is the unit direction out of the facade, on the floor.
 */
export function facadeOf(origin: Vec3, out: Vec3): Facade {
  return { origin, along: [out[2], 0, -out[0]], out };
}

/**
 * `u` goes to the right along the facade, `v` goes up from the foot, and `d` goes out of the
 * facade toward the square (below 0 is inside the house).
 */
export function onFacade(f: Facade, u: number, v: number, d: number): Vec3 {
  return [
    f.origin[0] + f.along[0] * u + f.out[0] * d,
    f.origin[1] + v,
    f.origin[2] + f.along[2] * u + f.out[2] * d,
  ];
}

/** Adds a quad with the light of each corner, from four corners in counterclockwise order. */
export function quad(
  list: Triangles,
  bake: Bake,
  p: Vec3,
  q: Vec3,
  r: Vec3,
  s: Vec3,
  color: Rgb,
): void {
  list.smooth(bake, p, q, r, color);
  list.smooth(bake, p, r, s, color);
}

/**
 * Adds a quad cut into cells of `size` meters, so that the bake shows the pools of light on it.
 * The corners go counterclockwise from the outside.
 */
export function grid(
  list: Triangles,
  bake: Bake,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  color: Rgb,
  size: number = FACADE.cell,
): void {
  const [p, q, r, s] = corners;
  const nu = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / size));
  const nv = Math.max(1, Math.round(Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]) / size));
  const lerp = (k: 0 | 1 | 2, a: number, b: number): number => {
    const low = p[k] + (q[k] - p[k]) * a;
    const high = s[k] + (r[k] - s[k]) * a;
    return low + (high - low) * b;
  };
  // The quad is flat, so the bake reads the light of each corner of the cells one time.
  const n = normalOf(p, q, r);
  const points: Vec3[] = [];
  const colors: Rgb[] = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const at: Vec3 = [lerp(0, i / nu, j / nv), lerp(1, i / nu, j / nv), lerp(2, i / nu, j / nv)];
      const light = lightAt(bake, at, n);
      points.push(at);
      colors.push([color[0] * light[0], color[1] * light[1], color[2] * light[2]]);
    }
  }
  const index = (i: number, j: number): number => i * (nv + 1) + j;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = index(i, j);
      const b = index(i + 1, j);
      const c = index(i + 1, j + 1);
      const e = index(i, j + 1);
      list.addColors(points[a]!, points[b]!, points[c]!, colors[a]!, colors[b]!, colors[c]!);
      list.addColors(points[a]!, points[c]!, points[e]!, colors[a]!, colors[c]!, colors[e]!);
    }
  }
}

/** Adds a rectangle of a facade plane at the distance `d`. `back` faces into the facade. */
export function panel(
  list: Triangles,
  bake: Bake,
  f: Facade,
  box: Box,
  d: number,
  color: Rgb,
  back = false,
): void {
  const [u0, v0, u1, v1] = box;
  if (back) {
    grid(
      list,
      bake,
      [
        onFacade(f, u1, v0, d),
        onFacade(f, u0, v0, d),
        onFacade(f, u0, v1, d),
        onFacade(f, u1, v1, d),
      ],
      color,
    );
  } else {
    grid(
      list,
      bake,
      [
        onFacade(f, u0, v0, d),
        onFacade(f, u1, v0, d),
        onFacade(f, u1, v1, d),
        onFacade(f, u0, v1, d),
      ],
      color,
    );
  }
}

/** `depth` is the distance of the back and of the front out of the facade. */
export function block(
  list: Triangles,
  bake: Bake,
  f: Facade,
  box: Box,
  depth: readonly [number, number],
  color: Rgb,
): void {
  const [u0, v0, u1, v1] = box;
  const [d0, d1] = depth;
  const p = (u: number, v: number, d: number): Vec3 => onFacade(f, u, v, d);
  panel(list, bake, f, box, d1, color);
  grid(list, bake, [p(u0, v1, d1), p(u1, v1, d1), p(u1, v1, d0), p(u0, v1, d0)], color);
  grid(list, bake, [p(u0, v0, d0), p(u1, v0, d0), p(u1, v0, d1), p(u0, v0, d1)], color);
  grid(list, bake, [p(u0, v0, d0), p(u0, v0, d1), p(u0, v1, d1), p(u0, v1, d0)], color);
  grid(list, bake, [p(u1, v0, d1), p(u1, v0, d0), p(u1, v1, d0), p(u1, v1, d1)], color);
}

/** `u0` and `u1` are the ends of the ledge, `v` is its top, and `depth` is its back and front. */
export function snowLedge(
  list: Triangles,
  bake: Bake,
  f: Facade,
  u0: number,
  u1: number,
  v: number,
  depth: readonly [number, number],
  height = 0.06,
): void {
  const snow = FACADE_COLORS.snow;
  const [d0, d1] = depth;
  const inset = Math.min(0.03, (u1 - u0) * 0.1);
  const front = d1 - 0.015;
  const p = (u: number, h: number, d: number): Vec3 => onFacade(f, u, v + h, d);
  const a = u0 + inset;
  const b = u1 - inset;
  grid(
    list,
    bake,
    [p(a, 0, front), p(b, 0, front), p(b, height * 0.7, front), p(a, height * 0.7, front)],
    snow,
  );
  const middle = (d0 + front) / 2;
  grid(
    list,
    bake,
    [
      p(a, height * 0.7, front),
      p(b, height * 0.7, front),
      p(b, height, middle),
      p(a, height, middle),
    ],
    snow,
  );
  grid(
    list,
    bake,
    [p(a, height, middle), p(b, height, middle), p(b, height * 0.8, d0), p(a, height * 0.8, d0)],
    snow,
  );
  for (const [u, sign] of [
    [a, -1],
    [b, 1],
  ] as const) {
    const corners: Vec3[] = [
      p(u, 0, d0),
      p(u, 0, front),
      p(u, height * 0.7, front),
      p(u, height, middle),
      p(u, height * 0.8, d0),
    ];
    const fan = sign < 0 ? corners : corners.toReversed();
    for (let k = 1; k + 1 < fan.length; k++) {
      list.smooth(bake, fan[0]!, fan[k]!, fan[k + 1]!, snow);
    }
  }
}

/**
 * A band of the outline of a gable: from the height `v0` to `v1`, the half width goes from `w0` to
 * `w1`.
 */
export type Band = readonly [number, number, number, number];

/**
 * Adds a face that is the same on the two sides of `middle` at the distance `d`, with `bands` from
 * the bottom to the top.
 */
export function outlinePanel(
  list: Triangles,
  bake: Bake,
  f: Facade,
  middle: number,
  bands: readonly Band[],
  d: number,
  color: Rgb,
): void {
  for (const [v0, v1, w0, w1] of bands) {
    const rows = Math.max(1, Math.round((v1 - v0) / FACADE.cell));
    for (let j = 0; j < rows; j++) {
      const va = v0 + ((v1 - v0) * j) / rows;
      const vb = v0 + ((v1 - v0) * (j + 1)) / rows;
      const ha = w0 + ((w1 - w0) * j) / rows;
      const hb = w0 + ((w1 - w0) * (j + 1)) / rows;
      const columns = Math.max(1, Math.round((2 * Math.max(ha, hb)) / FACADE.cell));
      for (let i = 0; i < columns; i++) {
        const a = onFacade(f, middle - ha + (2 * ha * i) / columns, va, d);
        const b = onFacade(f, middle - ha + (2 * ha * (i + 1)) / columns, va, d);
        const c = onFacade(f, middle - hb + (2 * hb * (i + 1)) / columns, vb, d);
        const e = onFacade(f, middle - hb + (2 * hb * i) / columns, vb, d);
        list.smooth(bake, a, b, c, color);
        if (hb > 1e-4) {
          list.smooth(bake, a, c, e, color);
        }
      }
    }
  }
}

/** A point of a facade plane: the distance along the facade, and the height. */
export type FacadePoint = readonly [number, number];

/** Gives the left and the right end of a convex outline at the height `v`. */
function spanAt(points: readonly FacadePoint[], v: number): [number, number] {
  let left = Infinity;
  let right = -Infinity;
  for (const [k, [u0, v0]] of points.entries()) {
    const [u1, v1] = points[(k + 1) % points.length]!;
    if (Math.abs(v1 - v0) < 1e-6) {
      if (Math.abs(v - v0) < 1e-6) {
        left = Math.min(left, u0, u1);
        right = Math.max(right, u0, u1);
      }
      continue;
    }
    const t = (v - v0) / (v1 - v0);
    if (t >= -1e-6 && t <= 1 + 1e-6) {
      const u = u0 + (u1 - u0) * t;
      left = Math.min(left, u);
      right = Math.max(right, u);
    }
  }
  if (left <= right) {
    return [left, right];
  }
  // Past the top or the foot of the outline, its nearest corner.
  const nearest = points.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a));
  return [nearest[0], nearest[0]];
}

/**
 * Adds a face inside a convex outline whose `points` go in order around it, at the distance `d`.
 */
export function polygonPanel(
  list: Triangles,
  bake: Bake,
  f: Facade,
  points: readonly FacadePoint[],
  d: number,
  color: Rgb,
): void {
  const heights: number[] = [];
  for (const v of points.map(([, h]) => h).toSorted((a, b) => a - b)) {
    if (heights.length === 0 || v - heights[heights.length - 1]! > 1e-6) {
      heights.push(v);
    }
  }
  for (let k = 0; k + 1 < heights.length; k++) {
    const low = heights[k]!;
    const high = heights[k + 1]!;
    const rows = Math.max(1, Math.round((high - low) / FACADE.cell));
    // Inside a band, each end is a straight line, so the ends at the two heights of a row fix it.
    const inside = (v: number): [number, number] =>
      spanAt(points, Math.min(high, Math.max(low, v)));
    for (let j = 0; j < rows; j++) {
      const va = low + ((high - low) * j) / rows;
      const vb = low + ((high - low) * (j + 1)) / rows;
      const [la, ra] = inside(va + (j === 0 ? 1e-5 : 0));
      const [lb, rb] = inside(vb - (j === rows - 1 ? 1e-5 : 0));
      const columns = Math.max(1, Math.round(Math.max(ra - la, rb - lb) / FACADE.cell));
      for (let i = 0; i < columns; i++) {
        const a = onFacade(f, la + ((ra - la) * i) / columns, va, d);
        const b = onFacade(f, la + ((ra - la) * (i + 1)) / columns, va, d);
        const c = onFacade(f, lb + ((rb - lb) * (i + 1)) / columns, vb, d);
        const e = onFacade(f, lb + ((rb - lb) * i) / columns, vb, d);
        if (ra - la > 1e-4) {
          list.smooth(bake, a, b, c, color);
        }
        if (rb - lb > 1e-4) {
          list.smooth(bake, a, c, e, color);
        }
      }
    }
  }
}

export function bar(
  list: Triangles,
  bake: Bake,
  f: Facade,
  from: readonly [number, number],
  to: readonly [number, number],
  width: number,
  d: number,
  color: Rgb,
): void {
  const du = to[0] - from[0];
  const dv = to[1] - from[1];
  const length = Math.hypot(du, dv) || 1;
  const nu = (-dv / length) * (width / 2);
  const nv = (du / length) * (width / 2);
  // The offset (nu, nv) points to the left of the bar, so the corners from its right side at the
  // start, along the bar, and back on its left side turn counterclockwise from the outside.
  grid(
    list,
    bake,
    [
      onFacade(f, from[0] - nu, from[1] - nv, d),
      onFacade(f, to[0] - nu, to[1] - nv, d),
      onFacade(f, to[0] + nu, to[1] + nv, d),
      onFacade(f, from[0] + nu, from[1] + nv, d),
    ],
    color,
  );
}

export interface WindowPlan {
  /** The middle of the window along the facade. */
  readonly u: number;
  /** The height of its sill. */
  readonly v: number;
  readonly width: number;
  readonly height: number;
  /** The strength of its light: 0 for a dark window. */
  readonly light: number;
  readonly decor: 'none' | 'candles' | 'star';
}

export interface WindowStyle {
  readonly frame: Rgb;
  readonly surround: Rgb | null;
  readonly surroundSurface: Surface;
  /** The top of a window with a surround. */
  readonly hood: 'lintel' | 'key' | 'cornice' | 'pediment';
  readonly shutters: Rgb | null;
}

export function windowLights(f: Facade, w: WindowPlan): BakeLight[] {
  if (w.light <= 0) {
    return [];
  }
  const k = 0.2 * w.light;
  const lights: BakeLight[] = [
    {
      at: onFacade(f, w.u, w.v + w.height * 0.4, 0.55),
      color: [k, k * 0.55, k * 0.2],
      reach: 1.3,
    },
  ];
  if (w.v < FACADE.pool.sill) {
    const p = FACADE.pool.light * w.light;
    lights.push({
      at: onFacade(f, w.u, FACADE.pool.height, FACADE.pool.out),
      color: [p, p * 0.52, p * 0.17],
      reach: FACADE.pool.reach,
    });
  }
  return lights;
}

export function addWindow(
  list: Triangles,
  bake: Bake,
  f: Facade,
  w: WindowPlan,
  style: WindowStyle,
  bulbs: Bulb[],
  random: () => number,
): void {
  const { u, v, width, height } = w;
  const l = u - width / 2;
  const r = u + width / 2;
  const top = v + height;
  const sw = FACADE.surround.width;
  const sd = FACADE.surround.depth;
  list.surface = SURFACES.plain;

  let sillOut = 0.13;
  let ledgeTop = top;
  if (style.surround) {
    const stone = style.surround;
    list.withSurface(style.surroundSurface, () => {
      block(list, bake, f, [l - sw, v, l, top], [0, sd], stone);
      block(list, bake, f, [r, v, r + sw, top], [0, sd], stone);
      block(list, bake, f, [l - sw, top, r + sw, top + sw], [0, sd], stone);
    });
    ledgeTop = top + sw;
    if (style.hood === 'key') {
      block(
        list,
        bake,
        f,
        [u - 0.09, top - 0.03, u + 0.09, top + sw + 0.05],
        [0, sd + 0.04],
        mix(stone, [1, 1, 1], 0.08),
      );
    } else if (style.hood === 'cornice' || style.hood === 'pediment') {
      const a = l - sw - 0.07;
      const b = r + sw + 0.07;
      block(list, bake, f, [a, ledgeTop, b, ledgeTop + 0.1], [0, sd + 0.07], stone);
      ledgeTop += 0.1;
      if (style.hood === 'pediment') {
        const peak = 0.3;
        const front = sd + 0.04;
        const left = onFacade(f, a + 0.03, ledgeTop, front);
        const right = onFacade(f, b - 0.03, ledgeTop, front);
        const apex = onFacade(f, u, ledgeTop + peak, front);
        list.smooth(bake, left, right, apex, stone);
        const backLeft = onFacade(f, a + 0.03, ledgeTop, 0);
        const backRight = onFacade(f, b - 0.03, ledgeTop, 0);
        const backApex = onFacade(f, u, ledgeTop + peak, 0);
        const snow = mix(FACADE_COLORS.snow, stone, 0.25);
        quad(list, bake, left, apex, backApex, backLeft, snow);
        quad(list, bake, apex, right, backRight, backApex, snow);
      } else {
        snowLedge(list, bake, f, a, b, ledgeTop, [0, sd + 0.07], 0.05);
      }
    }
    block(list, bake, f, [l - sw - 0.05, v - 0.1, r + sw + 0.05, v], [0, sd + 0.06], stone);
    sillOut = sd + 0.06;
  } else {
    block(list, bake, f, [l - 0.08, v - 0.07, r + 0.08, v], [0, 0.13], style.frame);
  }
  snowLedge(
    list,
    bake,
    f,
    l - (style.surround ? sw : 0.06),
    r + (style.surround ? sw : 0.06),
    v,
    [0, sillOut],
    0.055,
  );

  const fw = 0.055;
  const gl = l + fw;
  const gr = r - fw;
  const gb = v + fw * 1.3;
  const gt = top - fw;
  const d = 0.015;
  if (w.light > 0) {
    const k = w.light;
    const low: Rgb = [1.9 * k, 1.05 * k, 0.42 * k];
    const high: Rgb = [1.15 * k, 0.58 * k, 0.2 * k];
    const curtain: Rgb =
      random() < 0.5 ? [0.75 * k, 0.24 * k, 0.1 * k] : [1.3 * k, 0.9 * k, 0.5 * k];
    const c = (gr - gl) * 0.2;
    list.addColors(
      onFacade(f, gl + c, gb, d),
      onFacade(f, gr - c, gb, d),
      onFacade(f, gr - c, gt, d),
      low,
      low,
      high,
    );
    list.addColors(
      onFacade(f, gl + c, gb, d),
      onFacade(f, gr - c, gt, d),
      onFacade(f, gl + c, gt, d),
      low,
      high,
      high,
    );
    for (const [a, b] of [
      [gl, gl + c],
      [gr - c, gr],
    ] as const) {
      list.add(onFacade(f, a, gb, d), onFacade(f, b, gb, d), onFacade(f, b, gt, d), curtain);
      list.add(onFacade(f, a, gb, d), onFacade(f, b, gt, d), onFacade(f, a, gt, d), curtain);
    }
    const valance = gt - (gt - gb) * 0.12;
    list.add(
      onFacade(f, gl, valance, d + 0.002),
      onFacade(f, gr, valance, d + 0.002),
      onFacade(f, gr, gt, d + 0.002),
      curtain,
    );
    list.add(
      onFacade(f, gl, valance, d + 0.002),
      onFacade(f, gr, gt, d + 0.002),
      onFacade(f, gl, gt, d + 0.002),
      curtain,
    );
    if (w.decor === 'star') {
      addPaperStar(
        list,
        f,
        [u, gb + (gt - gb) * 0.62],
        Math.min(0.17, width * 0.2),
        d + 0.006,
        bulbs,
        random,
      );
    }
  } else {
    const dark = FACADE_COLORS.darkGlass;
    const sky = FACADE_COLORS.darkGlassTop;
    list.addColors(
      onFacade(f, gl, gb, d),
      onFacade(f, gr, gb, d),
      onFacade(f, gr, gt, d),
      dark,
      dark,
      sky,
    );
    list.addColors(
      onFacade(f, gl, gb, d),
      onFacade(f, gr, gt, d),
      onFacade(f, gl, gt, d),
      dark,
      sky,
      sky,
    );
  }

  const frame = style.frame;
  block(list, bake, f, [l, v, gl, top], [0, 0.045], frame);
  block(list, bake, f, [gr, v, r, top], [0, 0.045], frame);
  block(list, bake, f, [gl, gt, gr, top], [0, 0.045], frame);
  block(list, bake, f, [gl, v, gr, gb], [0, 0.045], frame);
  block(list, bake, f, [u - 0.03, gb, u + 0.03, gt], [0, 0.04], frame);
  const rows = height > 1.15 ? 3 : 2;
  for (let k = 1; k < rows; k++) {
    const y = gb + ((gt - gb) * k) / rows;
    panel(list, bake, f, [gl, y - 0.014, gr, y + 0.014], 0.03, frame);
  }
  if (width > 1.0) {
    for (const x of [(gl + u) / 2, (u + gr) / 2]) {
      panel(list, bake, f, [x - 0.013, gb, x + 0.013, gt], 0.03, frame);
    }
  }

  if (style.shutters) {
    const leaf = width / 2 + 0.03;
    const edge = style.surround ? sw : 0.02;
    const paint = style.shutters;
    for (const [a, b] of [
      [l - edge - leaf, l - edge],
      [r + edge, r + edge + leaf],
    ] as const) {
      list.withSurface(SURFACES.planks, () =>
        block(list, bake, f, [a, v - 0.02, b, top + 0.02], [0.005, 0.04], paint),
      );
      const rail = mix(paint, [0, 0, 0], 0.45);
      for (const y of [v + height * 0.2, v + height * 0.8]) {
        panel(list, bake, f, [a + 0.03, y - 0.03, b - 0.03, y + 0.03], 0.045, rail);
      }
    }
  }

  if (w.decor === 'candles') {
    for (let k = 0; k < 7; k++) {
      const t = (k - 3) / 3;
      bulbs.push({
        at: onFacade(f, u + t * width * 0.34, gb + 0.1 + (1 - t * t) * 0.16, 0.03),
        color: [4.5, 2.6, 0.9],
        size: 0.05,
        phase: random() * 6,
      });
    }
  }
}

function addPaperStar(
  list: Triangles,
  f: Facade,
  at: readonly [number, number],
  size: number,
  d: number,
  bulbs: Bulb[],
  random: () => number,
): void {
  const [u, v] = at;
  const middle = onFacade(f, u, v, d);
  const star = FACADE_COLORS.star;
  for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * Math.PI * 2;
    const a1 = ((k + 1) / 10) * Math.PI * 2;
    const r0 = k % 2 === 0 ? size : size * 0.45;
    const r1 = k % 2 === 0 ? size * 0.45 : size;
    const shade = k % 2 === 0 ? 1 : 0.75;
    list.add(
      middle,
      onFacade(f, u - Math.sin(a0) * r0, v + Math.cos(a0) * r0, d),
      onFacade(f, u - Math.sin(a1) * r1, v + Math.cos(a1) * r1, d),
      [star[0] * shade, star[1] * shade, star[2] * shade],
    );
  }
  bulbs.push({
    at: onFacade(f, u, v, d + 0.02),
    color: [2.2, 1.3, 0.5],
    size: 0.32,
    phase: random() * 6,
  });
}

function lanternPoint(f: Facade, u: number, v: number): Vec3 {
  return onFacade(f, u, v, FACADE.lantern.out);
}

export function lanternLight(f: Facade, u: number, v: number = FACADE.lantern.height): BakeLight {
  return { at: lanternPoint(f, u, v), color: [0.55, 0.3, 0.1], reach: 2.3 };
}

export function addWallLantern(
  list: Triangles,
  bake: Bake,
  f: Facade,
  u: number,
  bulbs: Bulb[],
  random: () => number,
  v: number = FACADE.lantern.height,
): void {
  list.surface = SURFACES.plain;
  const iron = FACADE_COLORS.iron;
  const { out } = FACADE.lantern;
  const arm = v + 0.36;
  block(list, bake, f, [u - 0.06, v - 0.02, u + 0.06, arm + 0.12], [0, 0.025], iron);
  block(list, bake, f, [u - 0.018, arm, u + 0.018, arm + 0.04], [0, out + 0.04], iron);
  const brace = (k: number): Vec3 => onFacade(f, u, v + 0.05 + (arm - v - 0.05) * k, out * 0.8 * k);
  const lift = (p: Vec3, h: number): Vec3 => [p[0], p[1] + h, p[2]];
  quad(list, bake, brace(0), brace(1), lift(brace(1), 0.035), lift(brace(0), 0.035), iron);
  const s = 0.1;
  const low = v - 0.13;
  const high = v + 0.13;
  const center = onFacade(f, u, 0, out);
  const corner = (k: number, r: number, y: number): Vec3 => {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    return [center[0] + Math.cos(a) * r, y + f.origin[1], center[2] + Math.sin(a) * r];
  };
  const glass = FACADE_COLORS.lanternGlass;
  const r = s * Math.SQRT2;
  for (let k = 0; k < 4; k++) {
    list.add(corner(k, r, low), corner(k + 1, r, low), corner(k + 1, r, high), glass);
    list.add(corner(k, r, low), corner(k + 1, r, high), corner(k, r, high), glass);
    const p0 = corner(k, r + 0.012, low);
    const p1 = corner(k, r + 0.012, high + 0.02);
    const tangent: Vec3 = [-(p0[2] - center[2]), 0, p0[0] - center[0]];
    const t = Math.hypot(tangent[0], tangent[2]) || 1;
    const dx = (tangent[0] / t) * 0.014;
    const dz = (tangent[2] / t) * 0.014;
    list.lit(
      bake,
      [p0[0] - dx, p0[1], p0[2] - dz],
      [p0[0] + dx, p0[1], p0[2] + dz],
      [p1[0] + dx, p1[1], p1[2] + dz],
      iron,
    );
    list.lit(
      bake,
      [p0[0] - dx, p0[1], p0[2] - dz],
      [p1[0] + dx, p1[1], p1[2] + dz],
      [p1[0] - dx, p1[1], p1[2] - dz],
      iron,
    );
  }
  const roofTop: Vec3 = [center[0], high + f.origin[1] + 0.14, center[2]];
  const footTip: Vec3 = [center[0], low + f.origin[1] - 0.08, center[2]];
  for (let k = 0; k < 4; k++) {
    const e0 = corner(k, r * 1.45, high);
    const e1 = corner(k + 1, r * 1.45, high);
    const m0: Vec3 = [
      e0[0] + (roofTop[0] - e0[0]) * 0.45,
      e0[1] + (roofTop[1] - e0[1]) * 0.45,
      e0[2] + (roofTop[2] - e0[2]) * 0.45,
    ];
    const m1: Vec3 = [
      e1[0] + (roofTop[0] - e1[0]) * 0.45,
      e1[1] + (roofTop[1] - e1[1]) * 0.45,
      e1[2] + (roofTop[2] - e1[2]) * 0.45,
    ];
    list.lit(bake, e0, m1, e1, iron);
    list.lit(bake, e0, m0, m1, iron);
    list.lit(bake, m0, roofTop, m1, FACADE_COLORS.snow);
    list.lit(bake, e0, e1, [center[0], high + f.origin[1], center[2]], iron);
    list.lit(bake, corner(k, r, low), footTip, corner(k + 1, r, low), iron);
  }
  addBall(list, bake, [roofTop[0], roofTop[1] + 0.025, roofTop[2]], 0.03, iron, 0.3, 0);
  const rod0: Vec3 = [center[0], arm + f.origin[1], center[2]];
  list.lit(
    bake,
    [rod0[0] - 0.01, rod0[1], rod0[2]],
    [roofTop[0] - 0.01, roofTop[1], roofTop[2]],
    [roofTop[0] + 0.01, roofTop[1], roofTop[2]],
    iron,
  );
  bulbs.push({
    at: lanternPoint(f, u, v),
    color: [3.2, 1.75, 0.55],
    size: 0.5,
    phase: random() * 6,
  });
}

export function addQuoins(
  list: Triangles,
  bake: Bake,
  f: Facade,
  width: number,
  from: number,
  to: number,
  stone: Rgb,
  random: () => number,
): void {
  list.surface = SURFACES.plain;
  const courses = Math.max(2, Math.round((to - from) / 0.36));
  const step = (to - from) / courses;
  for (let k = 0; k < courses; k++) {
    const long = k % 2 === 0 ? 0.56 : 0.34;
    const tone = mix(stone, [0, 0, 0], random() * 0.12);
    const v0 = from + k * step + 0.012;
    const v1 = from + (k + 1) * step - 0.012;
    block(list, bake, f, [0, v0, long, v1], [0, 0.035], tone);
    block(list, bake, f, [width - long, v0, width, v1], [0, 0.035], tone);
  }
}

export function addStringCourse(
  list: Triangles,
  bake: Bake,
  f: Facade,
  width: number,
  v: number,
  color: Rgb,
): void {
  list.surface = SURFACES.plain;
  block(list, bake, f, [0, v - 0.16, width, v], [0, 0.09], color);
  snowLedge(list, bake, f, 0, width, v, [0, 0.09], 0.04);
}

export function addIcicles(
  list: Triangles,
  f: Facade,
  from: number,
  to: number,
  v: number,
  d: number,
  random: () => number,
): void {
  list.surface = SURFACES.plain;
  for (let u = from + 0.1; u < to - 0.08; u += 0.13 + 0.12 * random()) {
    const length = 0.06 + 0.34 * random() ** 2;
    list.add(
      onFacade(f, u - 0.03, v, d),
      onFacade(f, u, v - length, d),
      onFacade(f, u + 0.03, v, d),
      FACADE_COLORS.icicle,
    );
  }
}

export function addWreath(
  list: Triangles,
  bake: Bake,
  f: Facade,
  at: FacadePoint,
  radius: number,
  d: number,
): void {
  const [u, v] = at;
  const small = radius < 0.16;
  const count = small ? 8 : 10;
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2;
    addBall(
      list,
      bake,
      onFacade(f, u + Math.cos(a) * radius, v + Math.sin(a) * radius, d),
      radius * 0.34,
      FACADE_COLORS.wreath,
      0.2,
      small ? 0 : 1,
    );
  }
  addBall(
    list,
    bake,
    onFacade(f, u, v - radius, d + 0.03),
    radius * 0.29,
    FACADE_COLORS.berry,
    0.4,
  );
}

export interface ArchedDoor {
  /** The middle of the door along the facade. */
  readonly u: number;
  readonly width: number;
  /** The height of the spring of the round top. */
  readonly spring: number;
  readonly paint: Rgb;
  readonly frame: 'stone' | 'wood';
  /** True for a door with a small round lit pane, and false for a door with a wreath. */
  readonly pane: boolean;
}

function archOutline(door: ArchedDoor): FacadePoint[] {
  const half = door.width / 2;
  const points: FacadePoint[] = [
    [door.u - half, 0],
    [door.u + half, 0],
  ];
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI;
    points.push([door.u + Math.cos(a) * half, door.spring + Math.sin(a) * half]);
  }
  return points;
}

export function archedDoorLights(f: Facade, door: ArchedDoor): BakeLight[] {
  return door.pane
    ? [{ at: onFacade(f, door.u, door.spring + 0.05, 0.4), color: [0.1, 0.055, 0.02], reach: 0.8 }]
    : [];
}

export function addArchedDoor(
  list: Triangles,
  bake: Bake,
  f: Facade,
  door: ArchedDoor,
  color: Rgb,
  random: () => number,
): void {
  const { u, width, spring, paint } = door;
  const half = width / 2;
  list.withSurface(SURFACES.planks, () =>
    polygonPanel(list, bake, f, archOutline(door), 0.02, paint),
  );
  list.surface = SURFACES.plain;

  const iron = FACADE_COLORS.iron;
  const hinge = random() < 0.5 ? -1 : 1;
  for (const v of [0.32, spring - 0.42]) {
    const from = u + hinge * (half - 0.03);
    const to = u - hinge * (half - 0.28);
    block(
      list,
      bake,
      f,
      [Math.min(from, to), v - 0.03, Math.max(from, to), v + 0.03],
      [0.02, 0.04],
      iron,
    );
    list.smooth(
      bake,
      onFacade(f, to, v - 0.045, 0.041),
      onFacade(f, to - hinge * 0.1, v, 0.041),
      onFacade(f, to, v + 0.045, 0.041),
      iron,
    );
  }
  const latch = u - hinge * (half - 0.14);
  block(list, bake, f, [latch - 0.035, 0.92, latch + 0.035, 1.06], [0.02, 0.04], iron);
  addBall(list, bake, onFacade(f, latch, 0.95, 0.07), 0.035, iron, 0.4, 0);

  if (door.pane) {
    const middle = onFacade(f, u, spring + 0.05, 0.03);
    const r = 0.13;
    const glow: Rgb = [1.7, 0.9, 0.32];
    for (let k = 0; k < 10; k++) {
      const a0 = (k / 10) * Math.PI * 2;
      const a1 = ((k + 1) / 10) * Math.PI * 2;
      list.addColors(
        middle,
        onFacade(f, u + Math.cos(a0) * r, spring + 0.05 + Math.sin(a0) * r, 0.03),
        onFacade(f, u + Math.cos(a1) * r, spring + 0.05 + Math.sin(a1) * r, 0.03),
        glow,
        [1.2, 0.6, 0.2],
        [1.2, 0.6, 0.2],
      );
    }
    bar(list, bake, f, [u - r, spring + 0.05], [u + r, spring + 0.05], 0.03, 0.035, paint);
    bar(list, bake, f, [u, spring + 0.05 - r], [u, spring + 0.05 + r], 0.03, 0.035, paint);
    addRing(list, bake, f, [u, spring + 0.05], r, r + 0.045, 0.04, mix(paint, [0, 0, 0], 0.3));
  } else {
    addWreath(list, bake, f, [u, spring - 0.08], 0.17, 0.1);
  }

  if (door.frame === 'stone') {
    const course = 0.22;
    const step = spring / 4;
    for (let k = 0; k < 4; k++) {
      const wide = k % 2 === 0 ? course + 0.08 : course;
      const tone = mix(color, [0.02, 0.02, 0.02], random() * 0.2);
      for (const [a, b] of [
        [u - half - wide, u - half],
        [u + half, u + half + wide],
      ] as const) {
        block(list, bake, f, [a, k * step + 0.01, b, (k + 1) * step - 0.01], [0, 0.09], tone);
      }
    }
    const stones = 7;
    for (let k = 0; k < stones; k++) {
      const a0 = (k / stones) * Math.PI + 0.02;
      const a1 = ((k + 1) / stones) * Math.PI - 0.02;
      const key = k === (stones - 1) / 2;
      const outer = half + course + (key ? 0.07 : 0);
      const tone = key
        ? mix(color, [1, 1, 1], 0.06)
        : mix(color, [0.02, 0.02, 0.02], random() * 0.2);
      const p = (a: number, r: number, d: number): Vec3 =>
        onFacade(f, u + Math.cos(a) * r, spring + Math.sin(a) * r, d);
      list.smooth(bake, p(a1, half, 0.1), p(a0, half, 0.1), p(a0, outer, 0.1), tone);
      list.smooth(bake, p(a1, half, 0.1), p(a0, outer, 0.1), p(a1, outer, 0.1), tone);
      quad(
        list,
        bake,
        p(a0, outer, 0),
        p(a1, outer, 0),
        p(a1, outer, 0.1),
        p(a0, outer, 0.1),
        tone,
      );
    }
  } else {
    block(list, bake, f, [u - half - 0.1, 0, u - half, spring], [0, 0.07], color);
    block(list, bake, f, [u + half, 0, u + half + 0.1, spring], [0, 0.07], color);
    addRing(list, bake, f, [u, spring], half, half + 0.1, 0.07, color, true);
  }

  // The stone step, swept in its middle, with snow at its two ends.
  const step = mix(color, [0.12, 0.12, 0.13], 0.6);
  block(list, bake, f, [u - half - 0.28, -0.12, u + half + 0.28, 0.15], [0, 0.42], step);
  snowLedge(list, bake, f, u - half - 0.28, u - half + 0.02, 0.15, [0.02, 0.42], 0.08);
  snowLedge(list, bake, f, u + half - 0.02, u + half + 0.28, 0.15, [0.02, 0.42], 0.08);
}

function addRing(
  list: Triangles,
  bake: Bake,
  f: Facade,
  at: FacadePoint,
  inner: number,
  outer: number,
  d: number,
  color: Rgb,
  upper = false,
): void {
  const [u, v] = at;
  const steps = upper ? 8 : 14;
  const sweep = upper ? Math.PI : Math.PI * 2;
  const p = (a: number, r: number): Vec3 =>
    onFacade(f, u + Math.cos(a) * r, v + Math.sin(a) * r, d);
  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * sweep;
    const a1 = ((k + 1) / steps) * sweep;
    quad(list, bake, p(a0, inner), p(a0, outer), p(a1, outer), p(a1, inner), color);
  }
}

/** `radius` is the radius of the glass, and `light` is 0 for a dark window. */
export function addRoundWindow(
  list: Triangles,
  bake: Bake,
  f: Facade,
  at: FacadePoint,
  radius: number,
  light: number,
  frame: Rgb,
  surround: Rgb,
): void {
  const [u, v] = at;
  list.surface = SURFACES.plain;
  const middle = onFacade(f, u, v, 0.015);
  const steps = 14;
  const low: Rgb = light > 0 ? [1.9 * light, 1.05 * light, 0.42 * light] : FACADE_COLORS.darkGlass;
  const high: Rgb =
    light > 0 ? [1.2 * light, 0.6 * light, 0.2 * light] : FACADE_COLORS.darkGlassTop;
  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * Math.PI * 2;
    const a1 = ((k + 1) / steps) * Math.PI * 2;
    const c0 = Math.sin(a0) > 0 ? high : low;
    const c1 = Math.sin(a1) > 0 ? high : low;
    list.addColors(
      middle,
      onFacade(f, u + Math.cos(a0) * radius, v + Math.sin(a0) * radius, 0.015),
      onFacade(f, u + Math.cos(a1) * radius, v + Math.sin(a1) * radius, 0.015),
      low,
      c0,
      c1,
    );
  }
  bar(list, bake, f, [u - radius, v], [u + radius, v], 0.04, 0.03, frame);
  bar(list, bake, f, [u, v - radius], [u, v + radius], 0.04, 0.03, frame);
  addRing(list, bake, f, [u, v], radius - 0.01, radius + 0.05, 0.04, frame);
  addRing(list, bake, f, [u, v], radius + 0.05, radius + 0.15, 0.07, surround);
  snowLedge(list, bake, f, u - radius * 0.55, u + radius * 0.55, v - radius - 0.13, [0, 0.1], 0.05);
}

/** `u` is the middle of the window, and `v` is the height of the sill. */
export function addFlowerBox(
  list: Triangles,
  bake: Bake,
  f: Facade,
  u: number,
  v: number,
  width: number,
  paint: Rgb,
  random: () => number,
): void {
  list.surface = SURFACES.plain;
  const l = u - width / 2 - 0.06;
  const r = u + width / 2 + 0.06;
  const top = v - 0.12;
  list.withSurface(SURFACES.planks, () =>
    block(list, bake, f, [l, top - 0.2, r, top], [0.02, 0.25], paint),
  );
  const count = 3 + Math.floor(random() * 3);
  for (let k = 0; k < count; k++) {
    const x = l + 0.08 + ((r - l - 0.16) * (k + 0.5)) / count + (random() - 0.5) * 0.05;
    const height = 0.12 + 0.08 * random();
    const base = onFacade(f, x, top + 0.04, 0.14);
    const tip = onFacade(f, x + (random() - 0.5) * 0.04, top + 0.04 + height, 0.14);
    for (const [du, dd] of [
      [-0.05, 0.05],
      [0.05, 0.05],
      [0, -0.05],
    ] as const) {
      list.lit(bake, onFacade(f, x + du, top + 0.04, 0.14 + dd), base, tip, FACADE_COLORS.wreath);
    }
    if (random() < 0.5) {
      addBall(list, bake, onFacade(f, x + 0.04, top + 0.1, 0.2), 0.03, FACADE_COLORS.berry, 0.5, 0);
    }
  }
  snowLedge(list, bake, f, l, r, top, [0.02, 0.25], 0.08);
}

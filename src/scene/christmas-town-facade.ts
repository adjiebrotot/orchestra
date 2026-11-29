import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { SURFACES, addBall, lightAt, mix, normalOf } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';

/**
 * The facades of the Christmas town (design 4.5, venues): the frame of a facade, and the parts of
 * an old facade, such as windows with small panes, stone portals, plank doors, iron wall
 * lanterns, wall anchors, and corner stones. The values are in meters.
 */
export const FACADE = {
  /** The size of a cell of a wall, so that the bake shows the pool of light of each window. */
  cell: 0.55,
  /** The share of the lit windows with an advent candle arch, and with a paper star. */
  candleShare: 0.26,
  starShare: 0.16,
  /** The width of a stone or painted surround of a window, and how far it stands out. */
  surround: { width: 0.13, depth: 0.1 },
  /** A portal: the width of its opening, the height of the spring of its arch, and its stones. */
  portal: { width: 1.3, spring: 2.1, stone: 0.3 },
  /** A wall lantern: the height of its middle, and its distance from the wall. */
  lantern: { height: 2.35, out: 0.44 },
} as const;

/** The colors of the parts of a facade, in linear values. A light value above 1 goes into the bloom. */
export const FACADE_COLORS = {
  snow: [0.62, 0.7, 0.86],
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
  /** The foot of the left end. */
  readonly origin: Vec3;
  /** The unit direction to the right. */
  readonly along: Vec3;
  /** The unit direction out of the facade. */
  readonly out: Vec3;
}

/** A rectangle of a facade: the left, the bottom, the right, and the top. */
export type Box = readonly [number, number, number, number];

/**
 * Makes the frame of a facade from its foot and its out direction: the right direction is
 * up × out, so that a face of the facade that goes counterclockwise faces the square.
 *
 * @param origin The foot of the left end of the facade.
 * @param out The unit direction out of the facade, on the floor.
 * @returns The frame.
 */
export function facadeOf(origin: Vec3, out: Vec3): Facade {
  return { origin, along: [out[2], 0, -out[0]], out };
}

/**
 * Gives a point in the frame of a facade.
 *
 * @param f The frame.
 * @param u The distance to the right along the facade.
 * @param v The height above the foot.
 * @param d The distance out of the facade toward the square: below 0 is inside the house.
 * @returns The point.
 */
export function onFacade(f: Facade, u: number, v: number, d: number): Vec3 {
  return [
    f.origin[0] + f.along[0] * u + f.out[0] * d,
    f.origin[1] + v,
    f.origin[2] + f.along[2] * u + f.out[2] * d,
  ];
}

/**
 * Adds a quad with the light of each corner, from four corners in counterclockwise order.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param p The first corner.
 * @param q The second corner.
 * @param r The third corner.
 * @param s The fourth corner.
 * @param color The linear color.
 */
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
 * Adds a quad cut into cells, so that the bake shows the pools of light on it. The corners go
 * counterclockwise from the outside, and the cells follow the edges from `p` to `q` and from `p`
 * to `s`.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param corners The four corners.
 * @param color The linear color.
 * @param size The size of a cell, in meters.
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

/**
 * Adds a rectangle of a facade plane at the distance `d`, cut into cells, with the light of each
 * corner. It faces out of the facade, or into it with `back`.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param box The rectangle.
 * @param d The distance out of the facade.
 * @param color The linear color.
 * @param back True for a face that looks into the facade.
 */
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

/**
 * Adds a block that stands out of a facade: its front, its top, its bottom, and its two ends.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param box The rectangle of its front.
 * @param depth The distance of its back and of its front out of the facade.
 * @param color The linear color.
 */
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

/**
 * Adds a block of snow on a ledge: a block a little narrower than the ledge, with a round top.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param u0 The left end of the ledge.
 * @param u1 The right end of the ledge.
 * @param v The height of the top of the ledge.
 * @param depth The back and the front of the ledge.
 * @param height The height of the snow.
 */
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
  // The front face, the round top in two strips, and the two ends.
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

/** A band of the outline of a gable: from the height `v0` to `v1`, the half width goes from `w0` to `w1`. */
export type Band = readonly [number, number, number, number];

/**
 * Adds a face of a facade plane inside an outline that is the same on the two sides of a middle,
 * such as a gable: each band of the outline is cut into rows and cells.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param middle The middle of the outline along the facade.
 * @param bands The bands, from the bottom to the top.
 * @param d The distance out of the facade.
 * @param color The linear color.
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

/**
 * Gives the left and the right end of a convex outline at a height.
 *
 * @param points The corners of the outline.
 * @param v The height.
 * @returns The two ends along the facade.
 */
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
 * Adds a face of a facade plane inside a convex outline, such as a wall with its gable under a
 * roof of two pitches. The outline is cut into bands at the heights of its corners, and each band
 * into rows and cells, so that the bake shows the pools of light on it.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param points The corners of the outline, in order around it.
 * @param d The distance out of the facade.
 * @param color The linear color.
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

/**
 * Adds a thin flat bar in a facade plane from one point to another, such as a brace of a timber
 * frame or a glazing bar.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param from The start: along the facade, and up.
 * @param to The end: along the facade, and up.
 * @param width The width of the bar, across it.
 * @param d The distance out of the facade.
 * @param color The linear color.
 */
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

/** One window of a facade. */
export interface WindowPlan {
  /** The middle of the window along the facade. */
  readonly u: number;
  /** The height of its sill. */
  readonly v: number;
  /** The width of the opening. */
  readonly width: number;
  /** The height of the opening. */
  readonly height: number;
  /** The strength of its light: 0 for a dark window. */
  readonly light: number;
  /** The decoration of a lit window: an advent candle arch, a paper star, or none. */
  readonly decor: 'none' | 'candles' | 'star';
}

/** The look of the windows of one house. */
export interface WindowStyle {
  /** The paint of the sashes and of the glazing bars. */
  readonly frame: Rgb;
  /** The color of the stone or painted surround, or null for a window with no surround. */
  readonly surround: Rgb | null;
  /** The kind of surface of the surround. */
  readonly surroundSurface: Surface;
  /** The top of a window with a surround: a plain lintel, a key stone, a cornice, or a pediment. */
  readonly hood: 'lintel' | 'key' | 'cornice' | 'pediment';
  /** The paint of the shutters, or null for a window with no shutters. */
  readonly shutters: Rgb | null;
}

/**
 * Gives the lights that a window adds to the bake: the glow of its room on the wall and on the
 * snow in front of it.
 *
 * @param f The frame of the facade.
 * @param w The window.
 * @returns The lights.
 */
export function windowLights(f: Facade, w: WindowPlan): BakeLight[] {
  if (w.light <= 0) {
    return [];
  }
  const k = 0.2 * w.light;
  return [
    {
      at: onFacade(f, w.u, w.v + w.height * 0.4, 0.55),
      color: [k, k * 0.55, k * 0.2],
      reach: 1.3,
    },
  ];
}

/**
 * Adds one old window: a deep stone or painted surround with a hood, a sill under snow, two sashes
 * with small panes, the warm light of the room with its curtains or a dark pane, painted
 * shutters, and an advent candle arch or a paper star.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param w The window.
 * @param style The look of the windows of the house.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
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

  // The surround, its hood, and the sill under snow.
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
        // The two slopes of the pediment, under a thin coat of snow.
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

  // The glass: the light of the room, warmer and brighter low, with its curtains, or a dark pane.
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
    // A valance across the top of the window.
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

  // The frame of the two sashes, the bar between them, and the glazing bars: three rows of panes,
  // and two columns in each sash of a wide window.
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

  // The shutters: two leaves of planks, open against the wall, each with two dark rails.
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

/**
 * Adds a lit paper star, as the advent stars that hang in Nordic windows: a five-point star with
 * a warm glow.
 *
 * @param list The triangles.
 * @param f The frame of the facade.
 * @param at The middle: along the facade, and up.
 * @param size The outer radius.
 * @param d The distance out of the facade.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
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

/** The door of a house: its kind, its middle along the facade, and its paint. */
export interface DoorPlan {
  /**
   * An arched stone portal with a lit fanlight, a plank door under a lintel beam, or a door in a
   * stone frame with a lit transom and a cornice.
   */
  readonly kind: 'portal' | 'plank' | 'framed';
  /** The middle of the door along the facade. */
  readonly u: number;
  /** The paint of the leaves. */
  readonly paint: Rgb;
}

/**
 * Gives the width of a door with its frame, for the plan of the windows beside it.
 *
 * @param kind The kind of door.
 * @returns The width, in meters.
 */
export function doorWidth(kind: DoorPlan['kind']): number {
  if (kind === 'portal') {
    return FACADE.portal.width + 2 * FACADE.portal.stone + 0.1;
  }
  return kind === 'plank' ? 1.5 : 1.7;
}

/**
 * Gives the lights that a door adds to the bake: the glow of its fanlight or its transom.
 *
 * @param f The frame of the facade.
 * @param door The door.
 * @returns The lights.
 */
export function doorLights(f: Facade, door: DoorPlan): BakeLight[] {
  if (door.kind === 'plank') {
    return [];
  }
  return [{ at: onFacade(f, door.u, 2.5, 0.5), color: [0.22, 0.12, 0.04], reach: 1.1 }];
}

/**
 * Adds the leaves of a door: planks with raised panels, a dark split between two leaves, and a
 * wreath of fir with a red bow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param box The opening of the door.
 * @param paint The paint of the leaves.
 * @param leaves The number of leaves.
 */
function addLeaves(
  list: Triangles,
  bake: Bake,
  f: Facade,
  box: Box,
  paint: Rgb,
  leaves: number,
): void {
  const [l, b, r, t] = box;
  list.withSurface(SURFACES.planks, () => panel(list, bake, f, box, 0.02, paint));
  const raised = mix(paint, [1, 1, 1], 0.06);
  const width = (r - l) / leaves;
  for (let k = 0; k < leaves; k++) {
    const a = l + width * k + 0.1;
    const e = l + width * (k + 1) - 0.1;
    const h = t - b;
    block(list, bake, f, [a, b + h * 0.12, e, b + h * 0.45], [0.02, 0.045], raised);
    block(list, bake, f, [a, b + h * 0.53, e, t - h * 0.08], [0.02, 0.045], raised);
  }
  if (leaves === 2) {
    panel(
      list,
      bake,
      f,
      [(l + r) / 2 - 0.012, b, (l + r) / 2 + 0.012, t],
      0.05,
      mix(paint, [0, 0, 0], 0.7),
    );
  }
  // The wreath: a ring of fir with a red bow at its foot.
  const u = (l + r) / 2;
  const v = b + (t - b) * 0.68;
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    addBall(
      list,
      bake,
      onFacade(f, u + Math.cos(a) * 0.19, v + Math.sin(a) * 0.19, 0.12),
      0.065,
      FACADE_COLORS.wreath,
      0.2,
    );
  }
  addBall(list, bake, onFacade(f, u, v - 0.2, 0.15), 0.055, FACADE_COLORS.berry, 0.4);
}

/**
 * Adds the door of a house with its frame: an arched stone portal with a lit fanlight and a stone
 * step, a plank door under a lintel beam, or a door in a stone frame with a lit transom.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param door The door.
 * @param stone The color of the stones of the frame, or of the lintel beam of a plank door.
 * @param random The random source.
 */
export function addDoor(
  list: Triangles,
  bake: Bake,
  f: Facade,
  door: DoorPlan,
  stone: Rgb,
  random: () => number,
): void {
  list.surface = SURFACES.plain;
  const u = door.u;
  if (door.kind === 'plank') {
    const half = 0.52;
    addLeaves(list, bake, f, [u - half, 0, u + half, 2.0], door.paint, 1);
    // A small lit pane in the door, and the lintel beam above it.
    const glow: Rgb = [1.5, 0.8, 0.28];
    list.add(
      onFacade(f, u - 0.14, 1.62, 0.05),
      onFacade(f, u + 0.14, 1.62, 0.05),
      onFacade(f, u + 0.14, 1.84, 0.05),
      glow,
    );
    list.add(
      onFacade(f, u - 0.14, 1.62, 0.05),
      onFacade(f, u + 0.14, 1.84, 0.05),
      onFacade(f, u - 0.14, 1.84, 0.05),
      glow,
    );
    block(list, bake, f, [u - half - 0.22, 2.0, u + half + 0.22, 2.24], [0, 0.08], stone);
    block(
      list,
      bake,
      f,
      [u - half - 0.4, -0.12, u + half + 0.4, 0.12],
      [0, 0.4],
      mix(stone, [0.3, 0.3, 0.3], 0.7),
    );
    return;
  }
  const shade = (k: number): Rgb => mix(stone, [0.02, 0.02, 0.02], 0.12 * k);
  if (door.kind === 'framed') {
    const half = 0.62;
    const top = 2.25;
    addLeaves(list, bake, f, [u - half, 0, u + half, top], door.paint, 2);
    // The lit transom: three panes over the door.
    const transom = top + 0.08;
    const lit: Rgb = [1.9, 1.05, 0.4];
    list.addColors(
      onFacade(f, u - half, transom, 0.02),
      onFacade(f, u + half, transom, 0.02),
      onFacade(f, u + half, transom + 0.42, 0.02),
      lit,
      lit,
      [1.3, 0.65, 0.22],
    );
    list.addColors(
      onFacade(f, u - half, transom, 0.02),
      onFacade(f, u + half, transom + 0.42, 0.02),
      onFacade(f, u - half, transom + 0.42, 0.02),
      lit,
      [1.3, 0.65, 0.22],
      [1.3, 0.65, 0.22],
    );
    block(list, bake, f, [u - half, top, u + half, transom], [0, 0.05], door.paint);
    for (const x of [u - half / 3, u + half / 3]) {
      block(list, bake, f, [x - 0.025, transom, x + 0.025, transom + 0.42], [0, 0.04], door.paint);
    }
    const head = transom + 0.42;
    block(list, bake, f, [u - half - 0.2, 0, u - half, head], [0, 0.12], stone);
    block(list, bake, f, [u + half, 0, u + half + 0.2, head], [0, 0.12], stone);
    block(list, bake, f, [u - half - 0.2, head, u + half + 0.2, head + 0.18], [0, 0.12], shade(1));
    block(
      list,
      bake,
      f,
      [u - half - 0.3, head + 0.18, u + half + 0.3, head + 0.3],
      [0, 0.24],
      stone,
    );
    snowLedge(list, bake, f, u - half - 0.3, u + half + 0.3, head + 0.3, [0, 0.24], 0.07);
    block(list, bake, f, [u - half - 0.35, -0.12, u + half + 0.35, 0.14], [0, 0.42], shade(2));
    return;
  }

  // The portal: the leaves under a fanlight in a round arch of stones, with a key stone.
  const { width, spring, stone: course } = FACADE.portal;
  const half = width / 2;
  addLeaves(list, bake, f, [u - half, 0, u + half, spring], door.paint, 2);
  block(list, bake, f, [u - half, spring - 0.04, u + half, spring + 0.05], [0, 0.06], door.paint);
  const segments = 10;
  const center = onFacade(f, u, spring + 0.05, 0.02);
  const glowLow: Rgb = [2.2, 1.25, 0.45];
  const glowHigh: Rgb = [1.4, 0.72, 0.25];
  for (let k = 0; k < segments; k++) {
    const a0 = (k / segments) * Math.PI;
    const a1 = ((k + 1) / segments) * Math.PI;
    const r = half - 0.02;
    list.addColors(
      center,
      onFacade(f, u + Math.cos(a0) * r, spring + 0.05 + Math.sin(a0) * r, 0.02),
      onFacade(f, u + Math.cos(a1) * r, spring + 0.05 + Math.sin(a1) * r, 0.02),
      glowLow,
      glowHigh,
      glowHigh,
    );
  }
  // The bars of the fanlight, as the rays of a fan.
  for (let k = 1; k < 5; k++) {
    const a = (k / 5) * Math.PI;
    bar(
      list,
      bake,
      f,
      [u, spring + 0.05],
      [u + Math.cos(a) * half, spring + 0.05 + Math.sin(a) * half],
      0.035,
      0.035,
      door.paint,
    );
  }
  // The jambs: blocks of stone, long and short in turn.
  const courses = 6;
  const step = (spring + 0.05) / courses;
  for (let k = 0; k < courses; k++) {
    const wide = k % 2 === 0 ? course + 0.1 : course;
    const tone = shade(random() * 1.5);
    block(
      list,
      bake,
      f,
      [u - half - wide, k * step + 0.012, u - half, (k + 1) * step - 0.012],
      [0, 0.12],
      tone,
    );
    block(
      list,
      bake,
      f,
      [u + half, k * step + 0.012, u + half + wide, (k + 1) * step - 0.012],
      [0, 0.12],
      tone,
    );
  }
  // The arch: wedge stones between two half circles, with a larger key stone that stands out.
  const stones = 9;
  const inner = half;
  const outer = half + course;
  for (let k = 0; k < stones; k++) {
    const gap = 0.018;
    const a0 = (k / stones) * Math.PI + gap;
    const a1 = ((k + 1) / stones) * Math.PI - gap;
    const key = k === (stones - 1) / 2;
    const reach = key ? outer + 0.12 : outer;
    const front = key ? 0.17 : 0.12;
    const p = (a: number, r: number, d: number): Vec3 =>
      onFacade(f, u + Math.cos(a) * r, spring + 0.05 + Math.sin(a) * r, d);
    const tone = key ? mix(stone, [1, 1, 1], 0.06) : shade(random() * 1.5);
    // The front, the soffit under the arch, and the outer face. The angle runs from the right
    // to the left, so the front goes counterclockwise from a1 to a0.
    list.smooth(bake, p(a1, inner, front), p(a0, inner, front), p(a0, reach, front), tone);
    list.smooth(bake, p(a1, inner, front), p(a0, reach, front), p(a1, reach, front), tone);
    quad(
      list,
      bake,
      p(a1, inner, 0),
      p(a0, inner, 0),
      p(a0, inner, front),
      p(a1, inner, front),
      mix(tone, [0, 0, 0], 0.3),
    );
    quad(
      list,
      bake,
      p(a0, reach, 0),
      p(a1, reach, 0),
      p(a1, reach, front),
      p(a0, reach, front),
      tone,
    );
  }
  // The stone step in front of the portal.
  block(
    list,
    bake,
    f,
    [u - half - course - 0.15, -0.12, u + half + course + 0.15, 0.15],
    [0, 0.45],
    shade(2),
  );
}

/**
 * Gives the place of a wall lantern: its middle, in front of the wall.
 *
 * @param f The frame of the facade.
 * @param u The place of the lantern along the facade.
 * @param v The height of the middle of the lantern.
 * @returns The middle of its glass.
 */
function lanternPoint(f: Facade, u: number, v: number): Vec3 {
  return onFacade(f, u, v, FACADE.lantern.out);
}

/**
 * Gives the light that a wall lantern adds to the bake.
 *
 * @param f The frame of the facade.
 * @param u The place of the lantern along the facade.
 * @param v The height of the middle of the lantern.
 * @returns The light.
 */
export function lanternLight(f: Facade, u: number, v: number = FACADE.lantern.height): BakeLight {
  return { at: lanternPoint(f, u, v), color: [0.55, 0.3, 0.1], reach: 2.3 };
}

/**
 * Adds an iron wall lantern: a plate on the wall, an arm with a brace, and a lantern that hangs
 * from the arm, with lit glass, iron posts, a roof under snow, and a glow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param u The place of the lantern along the facade.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 * @param v The height of the middle of the lantern.
 */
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
  // The brace: a thin bar from the wall up to the arm, seen from the sides.
  const brace = (k: number): Vec3 => onFacade(f, u, v + 0.05 + (arm - v - 0.05) * k, out * 0.8 * k);
  const lift = (p: Vec3, h: number): Vec3 => [p[0], p[1] + h, p[2]];
  quad(list, bake, brace(0), brace(1), lift(brace(1), 0.035), lift(brace(0), 0.035), iron);
  // The lantern: four lit panes, iron posts at the corners, a pyramid roof under snow, a foot,
  // and a ball on its top.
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
    // A post at the corner.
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
  // The rod from the arm to the roof of the lantern.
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

/**
 * Adds an iron wall anchor in the shape of an S, which ties a floor beam to the facade.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param u The place along the facade.
 * @param v The height of the floor beam.
 */
export function addAnchor(list: Triangles, bake: Bake, f: Facade, u: number, v: number): void {
  const iron = FACADE_COLORS.iron;
  list.surface = SURFACES.plain;
  // A thin bar along an S curve, with curled ends, and a boss in its middle.
  const steps = 8;
  const point = (t: number): [number, number] => [
    u + 0.075 * Math.sin(Math.PI * 2 * t) * Math.min(1, 1.6 - Math.abs(t - 0.5) * 1.4),
    v + (t - 0.5) * 0.5,
  ];
  for (let k = 0; k < steps; k++) {
    bar(list, bake, f, point(k / steps), point((k + 1) / steps), 0.028, 0.02, iron);
  }
  block(list, bake, f, [u - 0.035, v - 0.035, u + 0.035, v + 0.035], [0, 0.04], iron);
}

/**
 * Adds the corner stones of a facade: blocks at its two ends, long and short in turn.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param width The width of the facade.
 * @param from The height of the lowest stone.
 * @param to The height of the top of the highest stone.
 * @param stone The color of the stones.
 * @param random The random source.
 */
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

/**
 * Adds a string course: a narrow ledge across a facade between two floors, under a line of snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param width The width of the facade.
 * @param v The height of the top of the ledge.
 * @param color The color of the ledge.
 */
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

/**
 * Adds icicles under an edge in front of a facade.
 *
 * @param list The triangles.
 * @param f The frame of the facade.
 * @param from The left end of the edge.
 * @param to The right end of the edge.
 * @param v The height of the edge.
 * @param d The distance of the edge out of the facade.
 * @param random The random source.
 */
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

/**
 * Adds a wreath of fir with a red bow: a ring of small green balls.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param at The middle of the ring: along the facade, and up.
 * @param radius The radius of the ring.
 * @param d The distance out of the facade.
 */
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

/** The round-topped plank door of a cottage. */
export interface ArchedDoor {
  /** The middle of the door along the facade. */
  readonly u: number;
  /** The width of the opening, which is also the span of its round top. */
  readonly width: number;
  /** The height of the spring of the round top. */
  readonly spring: number;
  /** The paint of the planks. */
  readonly paint: Rgb;
  /** The frame of the opening: an arch of stones, or a frame of wood in the color of the trim. */
  readonly frame: 'stone' | 'wood';
  /** True for a door with a small round lit pane, and false for a door with a wreath. */
  readonly pane: boolean;
}

/**
 * Gives the outline of the opening of a round-topped door.
 *
 * @param door The door.
 * @param grow How far the outline goes out past the opening.
 * @returns The corners, counterclockwise from the lower left.
 */
function archOutline(door: ArchedDoor, grow: number): FacadePoint[] {
  const half = door.width / 2 + grow;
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

/**
 * Gives the light that a round-topped door adds to the bake: the glow of its pane.
 *
 * @param f The frame of the facade.
 * @param door The door.
 * @returns The lights.
 */
export function archedDoorLights(f: Facade, door: ArchedDoor): BakeLight[] {
  return door.pane
    ? [{ at: onFacade(f, door.u, door.spring + 0.05, 0.4), color: [0.1, 0.055, 0.02], reach: 0.8 }]
    : [];
}

/**
 * Adds a round-topped plank door: the planks with iron straps and a ring, a small round lit pane
 * or a wreath, a frame of wood or an arch of stones, and a stone step with snow at its two ends.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param door The door.
 * @param color The color of the frame: the trim, or the stones.
 * @param random The random source.
 */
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
    polygonPanel(list, bake, f, archOutline(door, 0), 0.02, paint),
  );
  list.surface = SURFACES.plain;

  // The iron straps across the planks, each with a pointed end, and the ring of the latch.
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

  // A small round lit pane with a cross of bars, or a wreath.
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

  // The frame: an arch of wedge stones on two jambs, or a frame of wood.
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

/**
 * Adds a flat ring in a facade plane, or its upper half, such as the frame of a round window.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param at The middle: along the facade, and up.
 * @param inner The inner radius.
 * @param outer The outer radius.
 * @param d The distance out of the facade.
 * @param color The linear color.
 * @param upper True for the upper half only.
 */
export function addRing(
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

/**
 * Adds a round window: the warm light of the room or a dark pane, a cross of bars, a frame, and a
 * surround.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param at The middle: along the facade, and up.
 * @param radius The radius of the glass.
 * @param light The strength of its light: 0 for a dark window.
 * @param frame The paint of the frame and the bars.
 * @param surround The color of the surround.
 */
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
  // The thin snow on the lower edge of the surround.
  snowLedge(list, bake, f, u - radius * 0.55, u + radius * 0.55, v - radius - 0.13, [0, 0.1], 0.05);
}

/**
 * Adds a flower box under a window: a painted box under a mound of snow, with fir sprigs and red
 * berries.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param u The middle of the window along the facade.
 * @param v The height of the sill.
 * @param width The width of the window.
 * @param paint The paint of the box.
 * @param random The random source.
 */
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

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND, ORGAN_KIND } from './hall-shader.ts';
import type { HallPalette } from './hall-room.ts';

/**
 * A point on the plane of the crest: x from the stage axis and y from the foot of the paw, as parts
 * of the hall unit.
 */
type CrestPoint = readonly [x: number, y: number];

/** A point of the paw mark of the logo, in the units of its box of 24, with y down. */
type LogoPoint = readonly [x: number, y: number];

/** A toe pad of the logo: its middle, its two radii, and its turn in degrees, as in the SVG. */
type LogoToe = readonly [x: number, y: number, rx: number, ry: number, turn: number];

/** A cubic Bézier part of the outline of the main pad of the logo: its four points. */
type LogoCurve = readonly [LogoPoint, LogoPoint, LogoPoint, LogoPoint];

/**
 * The crest on the middle tower of the organ (design 4.5, hall): the paw mark of Pawchestra in gold
 * relief, so that the hall carries the mark of the app. The paw is the vector paw of the logo
 * (`index.html`): a main pad and four toe pads in an arc above it. Each pad is a dome of rings,
 * so that it reads as cast gilt with faces in the light and faces in the shade. A C scroll stands
 * at each side of the foot, so that the paw sits in the classical case. The paw has no wreath, no
 * ring, no shield, and no rays around it, because a sign inside a wreath or a ring reads as the
 * emblem of a party or of a state. The values are parts of the hall unit.
 */
export const CREST = {
  /** The plinth on the cornice of the tower: its half width, its height, and its depth. */
  plinth: { half: 0.045, height: 0.012, depth: 0.012 },
  /** The gap between the top of the plinth and the foot of the main pad. */
  lift: 0.004,
  /** The size of one unit of the box of 24 of the logo. */
  scale: 0.0155,
  /** The x of the middle of the logo and the y of the foot of its main pad, in logo units. */
  logoFoot: [12, 21.2],
  /** The toe pads of the logo, from the left (`<ellipse>` of `index.html`). */
  toes: [
    [4.8, 10.6, 2.1, 2.7, -24],
    [9.3, 5.6, 2.2, 2.9, -8],
    [14.7, 5.6, 2.2, 2.9, 8],
    [19.2, 10.6, 2.1, 2.7, 24],
  ],
  /** The outline of the main pad of the logo (`<path>` of `index.html`), with absolute points. */
  pad: [
    [
      [12, 11.6],
      [8.6, 11.6],
      [5.4, 15.3],
      [5.4, 18.2],
    ],
    [
      [5.4, 18.2],
      [5.4, 20.1],
      [6.9, 21.2],
      [8.6, 21.2],
    ],
    [
      [8.6, 21.2],
      [10, 21.2],
      [10.9, 20.5],
      [12, 20.5],
    ],
    [
      [12, 20.5],
      [13.1, 20.5],
      [14, 21.2],
      [15.4, 21.2],
    ],
    [
      [15.4, 21.2],
      [17.1, 21.2],
      [18.6, 20.1],
      [18.6, 18.2],
    ],
    [
      [18.6, 18.2],
      [18.6, 15.3],
      [15.4, 11.6],
      [12, 11.6],
    ],
  ] satisfies readonly LogoCurve[],
  /** The top of the dome of the main pad, in logo units: a little under its middle. */
  padTop: [12, 17.4],
  /** How far the top of a toe pad and of the main pad stand out. */
  raise: { toe: 0.022, pad: 0.034 },
  /**
   * The rings of a dome, from the outline to the top: the scale toward the top and the height as a
   * part of the raise. The steep outer ring makes a clear edge, and the inner rings round the top.
   */
  dome: [
    [1, 0],
    [0.94, 0.34],
    [0.77, 0.64],
    [0.5, 0.87],
    [0.26, 0.97],
  ],
  /**
   * The C scroll at the right side of the foot (the left one mirrors it): the middle of its volute,
   * its radius at the start and at the end, the angles of the start and the end in degrees, its
   * half width at the start and at the end, how far its ridge stands out, and how far it stands
   * behind the plane of the paw, so that its tail from the plinth passes behind the main pad.
   */
  scroll: {
    middle: [0.135, 0.03],
    radius: [0.024, 0.007],
    angles: [-110, 250],
    half: [0.0075, 0.004],
    raise: 0.012,
    back: 0.014,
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
  /** The x of the stage axis, the height of the foot of the paw, and the z of the plane. */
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
 * Gives the point of the crest for a point of the logo: the logo is centered on the stage axis,
 * its main pad stands on the foot, and its y turns up.
 *
 * @param p The point of the logo.
 * @returns The point on the plane of the crest.
 */
function fromLogo(p: LogoPoint): CrestPoint {
  const [x0, y0] = CREST.logoFoot;
  return [(p[0] - x0) * CREST.scale, (y0 - p[1]) * CREST.scale];
}

/**
 * Adds one face of the relief. The face turns to the side of `outward`, and its local value is
 * high where it turns to the light, so that the shader gives each face its own shade.
 *
 * @param relief The relief.
 * @param corners The three corners in meters.
 * @param outward The side that the face turns to, the front by default.
 * @param smooth The unit normal of each corner of a round surface, which turns to the front.
 *   Without it, the face is flat.
 */
function addFacet(
  relief: Relief,
  corners: readonly [Vec3, Vec3, Vec3],
  outward: Vec3 = [0, 0, 1],
  smooth?: readonly [Vec3, Vec3, Vec3],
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
  const flat: Vec3 = [(sign * n[0]) / length, (sign * n[1]) / length, (sign * n[2]) / length];
  const [na, nb, nc] = smooth ?? [flat, flat, flat];
  const ordered: readonly [Vec3, Vec3, Vec3] = sign > 0 ? [a, b, c] : [a, c, b];
  const normals: readonly [Vec3, Vec3, Vec3] = sign > 0 ? [na, nb, nc] : [na, nc, nb];
  const anchor: [number, number] = [relief.origin[0], relief.origin[2]];
  relief.list.add(
    ordered,
    relief.color,
    anchor,
    RELIEF_KIND,
    [shadeOf(normals[0]), shadeOf(normals[1]), shadeOf(normals[2])],
    smooth ? normals : undefined,
  );
}

/**
 * Gives the local value of a point of the relief: high where its normal turns to the light.
 *
 * @param normal The unit normal.
 * @returns The local value, from 0 to 1.
 */
function shadeOf(normal: Vec3): number {
  const facing =
    normal[0] * RELIEF_LIGHT[0] + normal[1] * RELIEF_LIGHT[1] + normal[2] * RELIEF_LIGHT[2];
  return Math.min(1, Math.max(0, (facing + 0.15) / 1.05));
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
 * Adds a dome over a closed outline: rings that close in on the top and rise to it
 * ({@link CREST}.dome), and a fan from the inner ring to the top.
 *
 * @param relief The relief.
 * @param outline The outline on the plane, in order.
 * @param top The point under the top of the dome.
 * @param raise How far the top stands out.
 */
function addDome(
  relief: Relief,
  outline: readonly CrestPoint[],
  top: CrestPoint,
  raise: number,
): void {
  const rings = CREST.dome.map(([scale, height]) =>
    outline.map((p) =>
      place(
        relief,
        [top[0] + scale * (p[0] - top[0]), top[1] + scale * (p[1] - top[1])],
        height * raise,
      ),
    ),
  );
  const apex = place(relief, top, raise);
  const count = outline.length;
  // The smooth normal of each point of a ring: across the tangent of the ring and the line from
  // the ring outside it to the ring inside it, turned to the front.
  const normals = rings.map((ring, r) =>
    ring.map((p, i): Vec3 => {
      const before = ring[(i + count - 1) % count] ?? p;
      const after = ring[(i + 1) % count] ?? p;
      const outer = rings[r - 1]?.[i] ?? p;
      const inner = rings[r + 1]?.[i] ?? apex;
      const t: Vec3 = [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
      const u: Vec3 = [inner[0] - outer[0], inner[1] - outer[1], inner[2] - outer[2]];
      const n: Vec3 = [
        t[1] * u[2] - t[2] * u[1],
        t[2] * u[0] - t[0] * u[2],
        t[0] * u[1] - t[1] * u[0],
      ];
      const length = (n[2] < 0 ? -1 : 1) * (Math.hypot(...n) || 1);
      return [n[0] / length, n[1] / length, n[2] / length];
    }),
  );
  for (let r = 0; r + 1 < rings.length; r++) {
    const outer = rings[r];
    const inner = rings[r + 1];
    const outerNormals = normals[r];
    const innerNormals = normals[r + 1];
    if (!outer || !inner || !outerNormals || !innerNormals) {
      continue;
    }
    for (const [i, a] of outer.entries()) {
      const j = (i + 1) % count;
      const b = outer[j];
      const c = inner[j];
      const d = inner[i];
      const na = outerNormals[i];
      const nb = outerNormals[j];
      const nc = innerNormals[j];
      const nd = innerNormals[i];
      if (b && c && d && na && nb && nc && nd) {
        addFacet(relief, [a, b, c], [0, 0, 1], [na, nb, nc]);
        addFacet(relief, [a, c, d], [0, 0, 1], [na, nc, nd]);
      }
    }
  }

  const last = rings.at(-1) ?? [];
  const lastNormals = normals.at(-1) ?? [];
  for (const [i, a] of last.entries()) {
    const b = last[(i + 1) % count];
    const na = lastNormals[i];
    const nb = lastNormals[(i + 1) % count];
    if (b && na && nb) {
      addFacet(relief, [apex, a, b], [0, 0, 1], [[0, 0, 1], na, nb]);
    }
  }
}

/**
 * Gives the outline of a toe pad of the logo on the plane of the crest: the ellipse of the SVG,
 * turned as the SVG turns it.
 *
 * @param toe The toe pad of the logo.
 * @param steps The number of points.
 * @returns The points, in order.
 */
function toeOutline(toe: LogoToe, steps: number): CrestPoint[] {
  const [cx, cy, rx, ry, turn] = toe;
  const angle = (turn * Math.PI) / 180;
  return Array.from({ length: steps }, (_, k) => {
    const t = (k / steps) * Math.PI * 2;
    const x = rx * Math.cos(t);
    const y = ry * Math.sin(t);
    // The rotate() of an SVG, in its own frame with y down.
    return fromLogo([
      cx + x * Math.cos(angle) - y * Math.sin(angle),
      cy + x * Math.sin(angle) + y * Math.cos(angle),
    ]);
  });
}

/**
 * Gives the outline of the main pad of the logo on the plane of the crest.
 *
 * @param steps The number of points on each Bézier part.
 * @returns The points, in order.
 */
function padOutline(steps: number): CrestPoint[] {
  const points: CrestPoint[] = [];
  for (const [p0, p1, p2, p3] of CREST.pad) {
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const s = 1 - t;
      const mix = (i: 0 | 1): number =>
        s * s * s * p0[i] + 3 * s * s * t * p1[i] + 3 * s * t * t * p2[i] + t * t * t * p3[i];
      points.push(fromLogo([mix(0), mix(1)]));
    }
  }
  return points;
}

/**
 * Adds the C scroll at the right side of the foot, or its mirror: a tail from the end of the
 * plinth into a volute that turns in to its eye.
 *
 * @param relief The relief.
 * @param foot The x of the end of the plinth and the y of its top, on the plane of the crest.
 */
function addScroll(relief: Relief, foot: CrestPoint): void {
  const { middle, radius, angles, half, raise } = CREST.scroll;
  const steps = 40;
  const path: CrestPoint[] = [foot];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const angle = ((angles[0] + (angles[1] - angles[0]) * t) * Math.PI) / 180;
    const r = radius[0] + (radius[1] - radius[0]) * t;
    path.push([middle[0] + r * Math.cos(angle), middle[1] + r * Math.sin(angle)]);
  }
  addRidge(relief, path, half, raise);
}

/**
 * Adds the gilded crest on the cornice of the middle tower of the organ: the plinth, and on it the
 * paw mark of the logo in relief, with a C scroll at each side of its foot.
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
  const { plinth, lift, toes, padTop, raise } = CREST;
  addBox(
    list,
    [-plinth.half * unit, y, z - plinth.depth * unit],
    [plinth.half * unit, y + plinth.height * unit, z],
    palette.gold,
    HALL_KIND.gilt + ORGAN_KIND,
    ['-y', '-z'],
  );

  const foot = y + (plinth.height + lift) * unit;
  const relief: Relief = { list, unit, origin: [0, foot, z], mirror: 1, color: palette.gold };
  addDome(relief, padOutline(16), fromLogo(padTop), raise.pad);
  for (const toe of toes) {
    addDome(relief, toeOutline(toe, 40), fromLogo([toe[0], toe[1]]), raise.toe);
  }
  for (const mirror of [1, -1]) {
    const behind: Vec3 = [0, foot, z - CREST.scroll.back * unit];
    addScroll({ ...relief, origin: behind, mirror }, [plinth.half, -lift]);
  }
}

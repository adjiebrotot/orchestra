import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { FACADE_COLORS, grid, onFacade } from './christmas-town-facade.ts';
import type { Facade, FacadePoint } from './christmas-town-facade.ts';
import { SURFACES, lightAt, mix, normalOf, towardHint } from './christmas-town-mesh.ts';
import type { Bake, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';

/**
 * The roofs of the cottages of the Christmas town (design 4.5, venues): steep roofs that sweep out
 * to flatter eaves, under thick snow with round edges over the eaves, the verges, and the ridge.
 * Bargeboards hang under the verges, icicles under the eaves, and crooked chimneys rise through
 * the roofs or beside the gables. The values are in meters.
 *
 * A roof has its own coordinates: `x` goes across the ridge from the first wall, `v` goes up, and
 * `s` goes along the ridge. A roof with its gable to the square has `x` along the facade and `s`
 * out of it. A roof with its eave to the square has `s` along the facade and `x` into the house.
 */
export const ROOFS = {
  /** The thickness of a roof with its snow, at right angles to the roof. */
  thickness: 0.34,
  /**
   * The round edge of the snow over an eave or a verge: pairs of the distance out past the edge
   * and the height over the roof, at right angles to the roof, from the roof back to the
   * underside of the edge.
   */
  rim: [
    [-0.34, 0],
    [-0.15, 0.085],
    [0.03, 0.09],
    [0.15, -0.02],
    [0.18, -0.16],
    [0.11, -0.28],
    [-0.04, -0.34],
  ],
  /** The height of the snow crest over the ridge, and its half width. */
  crest: { height: 0.15, half: 0.42 },
  /** The bargeboard under a verge: the heights of its top and of its foot under the roof. */
  barge: [-0.24, -0.5],
  /** The size of a cell of a roof plane, for the bake. */
  cell: 0.9,
} as const;

/** The plan of the roof of a cottage, in its own coordinates ({@link ROOFS}). */
interface RoofPlan {
  /** The frame of the facade of the house. */
  readonly frame: Facade;
  /** True for a ridge at right angles to the facade, and false for a ridge along it. */
  readonly gableFront: boolean;
  /** The distance across the ridge between the two walls. */
  readonly span: number;
  /** The heights of the tops of the two walls: at `x` = 0 and at `x` = span. */
  readonly walls: readonly [number, number];
  /** The pitch of the roof over the walls, in radians. */
  readonly pitch: number;
  /** The pitch of the overhang of the eaves, flatter than the roof, in radians. */
  readonly kick: number;
  /** How far the two eaves reach out past their walls. */
  readonly over: readonly [number, number];
  /** The places of the two verges along the ridge. */
  readonly ends: readonly [number, number];
  /** How far the middle of the ridge sags under the snow. */
  readonly sag: number;
  /** The scale of the thickness and of the snow edges: 1 for a house, less for a small roof. */
  readonly scale: number;
}

/** The form of a roof: its plan, the top of its snow across the ridge, and its ridge. */
export interface RoofForm {
  /** The plan. */
  readonly plan: RoofPlan;
  /**
   * The top of the snow across the ridge at the verges: the first eave, the first wall, the
   * ridge, the second wall, and the second eave.
   */
  readonly profile: readonly FacadePoint[];
  /** The place of the ridge across the roof. */
  readonly ridgeX: number;
  /** The height of the ridge at the verges. */
  readonly ridge: number;
  /** The upright thickness of the roof over a wall. */
  readonly lift: number;
}

/**
 * Makes the form of a roof from its plan. With two walls of different heights, the ridge moves
 * toward the higher wall, so that the two sides keep one pitch and the lower side sweeps lower.
 *
 * @param plan The plan.
 * @returns The form.
 */
export function roofForm(plan: RoofPlan): RoofForm {
  const t = Math.tan(plan.pitch);
  const k = Math.tan(plan.kick);
  const lift = (ROOFS.thickness * plan.scale) / Math.cos(plan.pitch);
  const [wl, wr] = plan.walls;
  const ridgeX = (wr - wl + plan.span * t) / (2 * t);
  const ridge = wl + lift + ridgeX * t;
  const [ol, or] = plan.over;
  return {
    plan,
    profile: [
      [-ol, wl + lift - ol * k],
      [0, wl + lift],
      [ridgeX, ridge],
      [plan.span, wr + lift],
      [plan.span + or, wr + lift - or * k],
    ],
    ridgeX,
    ridge,
    lift,
  };
}

/**
 * Gives a point of a roof from its own coordinates.
 *
 * @param form The roof.
 * @param x The place across the ridge.
 * @param v The height.
 * @param s The place along the ridge.
 * @returns The point.
 */
function roofPoint(form: RoofForm, x: number, v: number, s: number): Vec3 {
  const { frame, gableFront } = form.plan;
  return gableFront ? onFacade(frame, x, v, s) : onFacade(frame, s, v, -x);
}

/**
 * Gives how far the roof sags at a place: most at the middle of the ridge, and nothing at the
 * walls, the eaves, and the verges.
 *
 * @param form The roof.
 * @param x The place across the ridge.
 * @param s The place along the ridge.
 * @returns The sag.
 */
function sagAt(form: RoofForm, x: number, s: number): number {
  const { sag, ends, span } = form.plan;
  if (sag <= 0) {
    return 0;
  }
  const along = Math.min(1, Math.max(0, (s - ends[0]) / (ends[1] - ends[0])));
  const across =
    x <= form.ridgeX ? x / form.ridgeX : (span - x) / Math.max(1e-3, span - form.ridgeX);
  return sag * Math.sin(Math.PI * along) * Math.min(1, Math.max(0, across));
}

/**
 * Gives the height of the top of the snow of a roof at a place.
 *
 * @param form The roof.
 * @param x The place across the ridge.
 * @param s The place along the ridge.
 * @returns The height.
 */
export function roofTop(form: RoofForm, x: number, s: number): number {
  const points = form.profile;
  let v = points[0]![1];
  for (let k = 0; k + 1 < points.length; k++) {
    const [x0, v0] = points[k]!;
    const [x1, v1] = points[k + 1]!;
    if (x >= x0 && x <= x1) {
      v = v0 + ((v1 - v0) * (x - x0)) / (x1 - x0);
      break;
    }
    if (k + 2 === points.length) {
      v = v1;
    }
  }
  return v - sagAt(form, x, s);
}

/**
 * Gives the outline of a wall under a roof across its ridge, such as a gable: from the foot of the
 * first wall, along the foot, up the second wall, and under the roof to the ridge and back down.
 *
 * @param form The roof.
 * @returns The corners: the place across the ridge, and the height.
 */
export function gableOutline(form: RoofForm): FacadePoint[] {
  const { span, walls } = form.plan;
  return [
    [0, 0],
    [span, 0],
    [span, walls[1]],
    [form.ridgeX, form.ridge - form.lift],
    [0, walls[0]],
  ];
}

/** The look of the parts of a roof. */
export interface RoofLook {
  /** The color of the bargeboards under the verges, or null for no bargeboards. */
  readonly barge: Rgb | null;
  /** True for bargeboards with a carved edge of small teeth. */
  readonly carved: boolean;
  /** True for crossed boards over the first end of the ridge, as on old Nordic gables. */
  readonly crossed: boolean;
  /** For each end of the ridge, true for an end in the open: an end inside a larger roof gets no snow edge. */
  readonly ends: readonly [boolean, boolean];
  /** True for icicles under the eaves. */
  readonly icicles: boolean;
  /** True for a string of warm bulbs under the first verge. */
  readonly bulbs: boolean;
}

/**
 * Gives the unit normals of a line of the cross-section at its corners: each points up and out of
 * the roof, and a corner gets the mean of its two sides, longer, so that an offset keeps its
 * distance from the two sides.
 *
 * @param points The line, from the first eave to the second.
 * @returns The normals.
 */
function cornerNormals(points: readonly FacadePoint[]): FacadePoint[] {
  const sides: FacadePoint[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const dx = points[k + 1]![0] - points[k]![0];
    const dv = points[k + 1]![1] - points[k]![1];
    const l = Math.hypot(dx, dv) || 1;
    sides.push([-dv / l, dx / l]);
  }
  return points.map((_, k) => {
    const a = sides[Math.max(0, k - 1)]!;
    const b = sides[Math.min(sides.length - 1, k)]!;
    const mx = a[0] + b[0];
    const mv = a[1] + b[1];
    const l = Math.hypot(mx, mv) || 1;
    const scale = 1 / Math.max(0.6, (mx / l) * b[0] + (mv / l) * b[1]);
    return [(mx / l) * scale, (mv / l) * scale];
  });
}

/**
 * Adds a quad of a roof from four corners in its own coordinates, turned to face a direction.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param corners The corners: the place across the ridge, the height, and the place along it.
 * @param hint A direction out of the outer side, in the coordinates of the roof.
 * @param color The linear color.
 * @param size The size of a cell, for the bake.
 */
function roofQuad(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  hint: Vec3,
  color: Rgb,
  size: number,
): void {
  const points = corners.map(([x, v, s]) => roofPoint(form, x, v, s));
  const origin = roofPoint(form, 0, 0, 0);
  const tip = roofPoint(form, hint[0], hint[1], hint[2]);
  const direction: Vec3 = [tip[0] - origin[0], tip[1] - origin[1], tip[2] - origin[2]];
  grid(
    list,
    bake,
    towardHint([points[0]!, points[1]!, points[2]!, points[3]!], direction),
    color,
    size,
  );
}

/**
 * Rounds a profile once: each inner corner gives way to two points at a quarter and at three
 * quarters of its sides (Chaikin), and the two ends stay.
 *
 * @param profile The points.
 * @returns The rounded profile.
 */
function rounded(profile: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [[...profile[0]!]];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [ax, ay] = profile[i]!;
    const [bx, by] = profile[i + 1]!;
    if (i > 0) {
      out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by]);
    }
    if (i + 2 < profile.length) {
      out.push([0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
  }
  out.push([...profile[profile.length - 1]!]);
  return out;
}

/** The round edge of the snow over an eave or a verge, rounded once more ({@link ROOFS}.rim). */
const RIM = rounded(ROOFS.rim);

/**
 * Gives the normal of each point of the edge of the snow, in the plane of the distance out and the
 * height: it turns from the up side on the roof over the lip to the down side under it.
 */
const RIM_NORMALS: readonly (readonly [number, number])[] = RIM.map((_point, r) => {
  const [a0, b0] = RIM[Math.max(0, r - 1)]!;
  const [a1, b1] = RIM[Math.min(RIM.length - 1, r + 1)]!;
  const l = Math.hypot(a1 - a0, b1 - b0) || 1;
  return [-(b1 - b0) / l, (a1 - a0) / l] as const;
});

/**
 * Adds a quad of the snow of a roof with a round normal at each corner, so that the snow edge
 * shows no flat faces. The quad is cut into cells, and the bake reads the light of each corner.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param corners The corners in a ring, in the coordinates of the roof.
 * @param hints The direction out of the snow at each corner, in the coordinates of the roof.
 * @param color The linear color.
 * @param size The size of a cell, for the bake.
 */
function roofSoft(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  hints: readonly [Vec3, Vec3, Vec3, Vec3],
  color: Rgb,
  size: number,
): void {
  const origin = roofPoint(form, 0, 0, 0);
  const points = corners.map(([x, v, s]) => roofPoint(form, x, v, s));
  const normals = hints.map(([x, v, s]): Vec3 => {
    const tip = roofPoint(form, x, v, s);
    const d: Vec3 = [tip[0] - origin[0], tip[1] - origin[1], tip[2] - origin[2]];
    const l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
  });
  const p = points[0]!;
  const q = points[1]!;
  const e = points[3]!;
  const nu = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / size));
  const nv = Math.max(1, Math.round(Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2]) / size));
  const mixAt = (list3: readonly Vec3[], a: number, b: number): Vec3 => {
    const low = mix(list3[0]!, list3[1]!, a);
    const high = mix(list3[3]!, list3[2]!, a);
    return mix(low, high, b);
  };
  const lattice: { at: Vec3; color: Rgb }[] = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const at = mixAt(points, i / nu, j / nv);
      const n = mixAt(normals, i / nu, j / nv);
      const l = Math.hypot(...n) || 1;
      const light = lightAt(bake, at, [n[0] / l, n[1] / l, n[2] / l]);
      lattice.push({ at, color: [color[0] * light[0], color[1] * light[1], color[2] * light[2]] });
    }
  }
  const index = (i: number, j: number): number => i * (nv + 1) + j;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = lattice[index(i, j)]!;
      const b = lattice[index(i + 1, j)]!;
      const c = lattice[index(i + 1, j + 1)]!;
      const d = lattice[index(i, j + 1)]!;
      list.addColors(a.at, b.at, c.at, a.color, b.color, c.color);
      list.addColors(a.at, c.at, d.at, a.color, c.color, d.color);
    }
  }
}

/**
 * Adds a fan of triangles that closes the end of a snow edge, turned to face a direction.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param ring The corners of the end, in the coordinates of the roof.
 * @param hint A direction out of the end, in the coordinates of the roof.
 */
function roofFan(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  ring: readonly Vec3[],
  hint: Vec3,
): void {
  const points = ring.map(([x, v, s]) => roofPoint(form, x, v, s));
  const origin = roofPoint(form, 0, 0, 0);
  const tip = roofPoint(form, hint[0], hint[1], hint[2]);
  const direction: Vec3 = [tip[0] - origin[0], tip[1] - origin[1], tip[2] - origin[2]];
  for (let k = 1; k + 1 < points.length; k++) {
    const a = points[0]!;
    const b = points[k]!;
    const c = points[k + 1]!;
    const n = normalOf(a, b, c);
    const turned = n[0] * direction[0] + n[1] * direction[1] + n[2] * direction[2] < 0;
    list.smooth(bake, a, turned ? c : b, turned ? b : c, FACADE_COLORS.snow);
  }
}

/**
 * Adds a roof: the two sides under the shader of the tiles and the snow, a round crest of snow on
 * the ridge, thick round edges of snow over the eaves and the verges, the bargeboards with their
 * crossed ends, a string of bulbs, and the icicles.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param look The look of the parts.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
export function addRoof(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  look: RoofLook,
  bulbs: Bulb[],
  random: () => number,
): void {
  const { ends, sag, scale: k } = form.plan;
  const profile = form.profile;
  const snow = FACADE_COLORS.snow;
  const lo = Math.min(ends[0], ends[1]);
  const hi = Math.max(ends[0], ends[1]);
  const sign = (e: number): number => (ends[e]! > ends[1 - e]! ? 1 : -1);
  const reach = 0.2 * k;

  // The two sides: strips along the ridge, so that a sag bends them. A small roof, such as the
  // hood of a door or a dormer, is too small for the patches of tiles, so a coat of plain snow
  // lies on it, and its underside stays dark.
  const strips = sag > 0 ? 6 : 1;
  const coats: readonly (readonly [Surface, number])[] =
    k < 1
      ? [
          [SURFACES.roof, 0],
          [SURFACES.plain, 0.012],
        ]
      : [[SURFACES.roof, 0]];
  for (const [surface, lift] of coats) {
    list.withSurface(surface, () => {
      for (let i = 0; i + 1 < profile.length; i++) {
        const x0 = profile[i]![0];
        const x1 = profile[i + 1]![0];
        for (let j = 0; j < strips; j++) {
          const sa = ends[0] + ((ends[1] - ends[0]) * j) / strips;
          const sb = ends[0] + ((ends[1] - ends[0]) * (j + 1)) / strips;
          roofQuad(
            list,
            bake,
            form,
            [
              [x0, roofTop(form, x0, sa) + lift, sa],
              [x1, roofTop(form, x1, sa) + lift, sa],
              [x1, roofTop(form, x1, sb) + lift, sb],
              [x0, roofTop(form, x0, sb) + lift, sb],
            ],
            [0, 1, 0],
            surface === SURFACES.roof ? [1, 1, 1] : snow,
            ROOFS.cell,
          );
        }
      }
    });
  }
  list.surface = SURFACES.plain;

  // The crest of snow over the ridge: a round bolster that fills the angle of the two sides.
  const { height, half } = ROOFS.crest;
  const xr = form.ridgeX;
  const offsets = [-1, -0.62, -0.28, 0, 0.28, 0.62, 1].map((t) => t * half * k);
  const crestPoint = (dx: number, s: number): Vec3 => {
    const top = roofTop(form, xr, s) + height * k;
    const edge = (roofTop(form, xr - half * k, s) + roofTop(form, xr + half * k, s)) / 2;
    const fall = top - edge - 0.01;
    return [xr + dx, top - fall * (dx / (half * k)) ** 2, s];
  };
  const crestFrom = look.ends[ends[0] < ends[1] ? 0 : 1] ? lo - reach * 0.6 : lo;
  const crestTo = look.ends[ends[0] < ends[1] ? 1 : 0] ? hi + reach * 0.6 : hi;
  for (let j = 0; j < strips; j++) {
    const sa = crestFrom + ((crestTo - crestFrom) * j) / strips;
    const sb = crestFrom + ((crestTo - crestFrom) * (j + 1)) / strips;
    for (let i = 0; i + 1 < offsets.length; i++) {
      const a = offsets[i]!;
      const b = offsets[i + 1]!;
      roofQuad(
        list,
        bake,
        form,
        [crestPoint(a, sa), crestPoint(b, sa), crestPoint(b, sb), crestPoint(a, sb)],
        [(a + b) / 2, 0.4, 0],
        snow,
        1.2,
      );
    }
  }
  for (const [s, out] of [
    [crestFrom, -1],
    [crestTo, 1],
  ] as const) {
    roofFan(
      list,
      bake,
      form,
      offsets.map((dx) => crestPoint(dx, s)),
      [0, 0, out],
    );
  }

  // The thick round edges of snow over the two verges, from eave to eave over the ridge.
  const normals = cornerNormals(profile);
  const rim = RIM;
  for (const e of [0, 1]) {
    if (!look.ends[e]) {
      continue;
    }
    const s0 = ends[e]!;
    const out = sign(e);
    const at = (i: number, a: number, b: number): Vec3 => [
      profile[i]![0] + b * k * normals[i]![0],
      profile[i]![1] + b * k * normals[i]![1],
      s0 + out * a * k,
    ];
    for (let i = 0; i + 1 < profile.length; i++) {
      for (let r = 0; r + 1 < rim.length; r++) {
        const [a0, b0] = rim[r]!;
        const [a1, b1] = rim[r + 1]!;
        const [na0, nb0] = RIM_NORMALS[r]!;
        const [na1, nb1] = RIM_NORMALS[r + 1]!;
        const hint = (j: number, na: number, nb: number): Vec3 => [
          nb * normals[j]![0],
          nb * normals[j]![1],
          out * na,
        ];
        roofSoft(
          list,
          bake,
          form,
          [at(i, a0, b0), at(i + 1, a0, b0), at(i + 1, a1, b1), at(i, a1, b1)],
          [hint(i, na0, nb0), hint(i + 1, na0, nb0), hint(i + 1, na1, nb1), hint(i, na1, nb1)],
          snow,
          1.2,
        );
      }
    }
    // The two ends of the edge, at the eaves.
    for (const [i, j] of [
      [0, 1],
      [profile.length - 1, profile.length - 2],
    ] as const) {
      const [px, pv] = profile[i]!;
      const [qx, qv] = profile[j]!;
      roofFan(
        list,
        bake,
        form,
        rim.map(([a, b]) => at(i, a, b)),
        [px - qx, pv - qv, 0],
      );
    }
  }

  // The thick round edges of snow over the two eaves, along the ridge past the verges.
  for (const [i, j] of [
    [0, 1],
    [profile.length - 1, profile.length - 2],
  ] as const) {
    const [px, pv] = profile[i]!;
    const [qx, qv] = profile[j]!;
    const l = Math.hypot(px - qx, pv - qv) || 1;
    const t: FacadePoint = [(px - qx) / l, (pv - qv) / l];
    // The normal of the overhang points up and out of the roof.
    const n: FacadePoint = t[0] < 0 ? [t[1], -t[0]] : [-t[1], t[0]];
    const at = (a: number, b: number, s: number): Vec3 => [
      px + (a * t[0] + b * n[0]) * k,
      pv + (a * t[1] + b * n[1]) * k,
      s,
    ];
    const from = look.ends[ends[0] < ends[1] ? 0 : 1] ? lo - reach : lo;
    const to = look.ends[ends[0] < ends[1] ? 1 : 0] ? hi + reach : hi;
    for (let r = 0; r + 1 < rim.length; r++) {
      const [a0, b0] = rim[r]!;
      const [a1, b1] = rim[r + 1]!;
      const [na0, nb0] = RIM_NORMALS[r]!;
      const [na1, nb1] = RIM_NORMALS[r + 1]!;
      const h0: Vec3 = [na0 * t[0] + nb0 * n[0], na0 * t[1] + nb0 * n[1], 0];
      const h1: Vec3 = [na1 * t[0] + nb1 * n[0], na1 * t[1] + nb1 * n[1], 0];
      roofSoft(
        list,
        bake,
        form,
        [at(a0, b0, from), at(a0, b0, to), at(a1, b1, to), at(a1, b1, from)],
        [h0, h0, h1, h1],
        snow,
        1.2,
      );
    }
    for (const [s, out] of [
      [from, -1],
      [to, 1],
    ] as const) {
      roofFan(
        list,
        bake,
        form,
        rim.map(([a, b]) => at(a, b, s)),
        [0, 0, out],
      );
    }
    // The icicles under the edge.
    if (look.icicles) {
      const [a, b] = rim[rim.length - 2]!;
      for (let s = from + 0.12; s < to - 0.1; s += 0.14 + 0.16 * random()) {
        const length = (0.08 + 0.42 * random() ** 2) * k;
        const top = at(a, b, s);
        list.add(
          roofPoint(form, top[0], top[1] + 0.02, s - 0.035),
          roofPoint(form, top[0], top[1] - length, s),
          roofPoint(form, top[0], top[1] + 0.02, s + 0.035),
          FACADE_COLORS.icicle,
        );
      }
    }
  }

  // The bargeboards under the verges, with an edge of small carved teeth, and crossed boards over
  // the first end of the ridge.
  if (look.barge) {
    const barge = look.barge;
    const [top, foot] = ROOFS.barge;
    for (const e of [0, 1]) {
      if (!look.ends[e]) {
        continue;
      }
      const s = ends[e]! - sign(e) * 0.02 * k;
      const at = (i: number, b: number): Vec3 => [
        profile[i]![0] + b * k * normals[i]![0],
        profile[i]![1] + b * k * normals[i]![1],
        s,
      ];
      const hint: Vec3 = [0, 0, sign(e)];
      for (let i = 0; i + 1 < profile.length; i++) {
        roofQuad(
          list,
          bake,
          form,
          [at(i, top), at(i + 1, top), at(i + 1, foot), at(i, foot)],
          hint,
          barge,
          0.8,
        );
        if (look.carved) {
          const a = at(i, foot);
          const b = at(i + 1, foot);
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const teeth = Math.max(1, Math.round(length / 0.2));
          const nx = (normals[i]![0] + normals[i + 1]![0]) / 2;
          const nv = (normals[i]![1] + normals[i + 1]![1]) / 2;
          for (let m = 0; m < teeth; m++) {
            const t0 = m / teeth;
            const t1 = (m + 1) / teeth;
            const p = (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, s];
            // A round scallop: a fan from the middle of the edge over five points of a half disc.
            const middle = p((t0 + t1) / 2);
            const depth = 0.065 * k;
            const arc = (angle: number): Vec3 => {
              const q = p((t0 + t1) / 2 + ((t1 - t0) / 2) * Math.cos(angle));
              const down = depth * Math.sin(angle);
              return [q[0] - down * nx, q[1] - down * nv, s];
            };
            for (let j = 0; j < 4; j++) {
              const a0 = (j / 4) * Math.PI;
              const a1 = ((j + 1) / 4) * Math.PI;
              roofFanColor(list, bake, form, [middle, arc(a0), arc(a1)], hint, barge);
            }
          }
        }
      }
      if (e === 0 && look.crossed) {
        const t = Math.tan(form.plan.pitch);
        const drop = 0.38 * k;
        for (const side of [-1, 1]) {
          const from: Vec3 = [xr + side * 0.75 * k, form.ridge - drop - 0.75 * k * t, s + 0.01];
          const to: Vec3 = [xr - side * 0.55 * k, form.ridge - drop + 0.55 * k * t, s + 0.01];
          const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
          const wx = (-(to[1] - from[1]) / length) * 0.07 * k;
          const wv = ((to[0] - from[0]) / length) * 0.07 * k;
          roofQuad(
            list,
            bake,
            form,
            [
              [from[0] - wx, from[1] - wv, from[2]],
              [to[0] - wx, to[1] - wv, to[2]],
              [to[0] + wx, to[1] + wv, to[2]],
              [from[0] + wx, from[1] + wv, from[2]],
            ],
            hint,
            barge,
            0.8,
          );
        }
      }
    }
  }

  // A string of warm bulbs under the first verge.
  if (look.bulbs) {
    const s = ends[0] + sign(0) * 0.04 * k;
    const foot = ROOFS.barge[1] - 0.06;
    for (let i = 0; i + 1 < profile.length; i++) {
      const ax = profile[i]![0] + foot * k * normals[i]![0];
      const av = profile[i]![1] + foot * k * normals[i]![1];
      const bx = profile[i + 1]![0] + foot * k * normals[i + 1]![0];
      const bv = profile[i + 1]![1] + foot * k * normals[i + 1]![1];
      const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bv - av) / 0.3));
      for (let m = 0; m < steps; m++) {
        const t = m / steps;
        bulbs.push({
          at: roofPoint(form, ax + (bx - ax) * t, av + (bv - av) * t, s),
          color: [5.5, 3.6, 1.6],
          size: 0.17,
          phase: random() * Math.PI * 2,
        });
      }
    }
  }
}

/**
 * Adds a triangle of a roof in its own coordinates, turned to face a direction.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param corners The three corners, in the coordinates of the roof.
 * @param hint A direction out of the outer side, in the coordinates of the roof.
 * @param color The linear color.
 */
function roofFanColor(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  corners: readonly [Vec3, Vec3, Vec3],
  hint: Vec3,
  color: Rgb,
): void {
  const a = roofPoint(form, ...corners[0]);
  const b = roofPoint(form, ...corners[1]);
  const c = roofPoint(form, ...corners[2]);
  const origin = roofPoint(form, 0, 0, 0);
  const tip = roofPoint(form, hint[0], hint[1], hint[2]);
  const n = normalOf(a, b, c);
  const turned =
    n[0] * (tip[0] - origin[0]) + n[1] * (tip[1] - origin[1]) + n[2] * (tip[2] - origin[2]) < 0;
  list.smooth(bake, a, turned ? c : b, turned ? b : c, color);
}

/** The chimney of a cottage. */
export interface ChimneyPlan {
  /** A stack through the roof near the ridge, or a stack of stone at the outside of a gable wall. */
  readonly kind: 'ridge' | 'end';
  /** The middle of the stack across the ridge. */
  readonly x: number;
  /** The middle of the stack along the ridge. */
  readonly s: number;
  /** The height of the top of the stack over the ridge. */
  readonly height: number;
  /** The lean of each upper part of the stack, across the ridge and along it, so that it is crooked. */
  readonly lean: readonly [number, number];
  /** The color of the stones or of the bricks. */
  readonly color: Rgb;
  /** True for a stack of bricks, and false for a stack of stones. */
  readonly brick: boolean;
  /** True for a clay pot on the cap. */
  readonly pot: boolean;
}

/** A section of a stack: its middle, its two half widths, and its height. */
interface Section {
  /** The middle across the ridge. */
  readonly x: number;
  /** The middle along the ridge. */
  readonly s: number;
  /** The half width across the ridge. */
  readonly hx: number;
  /** The half width along the ridge. */
  readonly hs: number;
  /** The height. */
  readonly v: number;
}

/**
 * Adds a part of a stack between two sections: four sides and a top, so that a part can taper and
 * lean.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param a The lower section.
 * @param b The upper section.
 * @param color The linear color.
 */
function stackPart(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  a: Section,
  b: Section,
  color: Rgb,
): void {
  const corners = (c: Section): Vec3[] => [
    [c.x - c.hx, c.v, c.s - c.hs],
    [c.x + c.hx, c.v, c.s - c.hs],
    [c.x + c.hx, c.v, c.s + c.hs],
    [c.x - c.hx, c.v, c.s + c.hs],
  ];
  const low = corners(a);
  const high = corners(b);
  for (let k = 0; k < 4; k++) {
    const m = (k + 1) % 4;
    const middle: Vec3 = [
      (low[k]![0] + low[m]![0]) / 2 - a.x,
      0,
      (low[k]![2] + low[m]![2]) / 2 - a.s,
    ];
    roofQuad(list, bake, form, [low[k]!, low[m]!, high[m]!, high[k]!], middle, color, 0.55);
  }
  roofQuad(list, bake, form, [high[0]!, high[1]!, high[2]!, high[3]!], [0, 1, 0], color, 0.55);
}

/**
 * Adds a chimney: a crooked stack of stones or bricks in two or three parts, each a little
 * narrower and leaning its own way, with a cap, a mound of snow, and a clay pot on some. A stack
 * at the end of the house stands on a wide base beside the gable wall, with a sloped shoulder.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param form The roof.
 * @param chimney The plan of the chimney.
 * @returns The top of the chimney, for its smoke.
 */
export function addChimney(
  list: Triangles,
  bake: Bake,
  form: RoofForm,
  chimney: ChimneyPlan,
): Vec3 {
  const { x, s, height, lean, color } = chimney;
  const surface = chimney.brick ? SURFACES.brick : SURFACES.stone;
  const top = roofTop(form, form.ridgeX, s) + height;
  const parts: Section[] = [];
  if (chimney.kind === 'end') {
    const wall = Math.max(form.plan.walls[0], form.plan.walls[1]);
    const shoulder = wall + 0.55;
    const { ends } = form.plan;
    const inward = s < (ends[0] + ends[1]) / 2 ? 1 : -1;
    parts.push(
      { x, s, hx: 0.55, hs: 0.34, v: -0.25 },
      { x, s, hx: 0.53, hs: 0.33, v: shoulder },
      { x, s: s + inward * 0.06, hx: 0.3, hs: 0.25, v: shoulder + 0.6 },
    );
  } else {
    const corners = [
      roofTop(form, x - 0.31, s - 0.28),
      roofTop(form, x + 0.31, s - 0.28),
      roofTop(form, x - 0.31, s + 0.28),
      roofTop(form, x + 0.31, s + 0.28),
    ];
    parts.push(
      { x, s, hx: 0.31, hs: 0.28, v: Math.min(...corners) - 0.35 },
      { x, s, hx: 0.3, hs: 0.27, v: Math.max(...corners) + 0.2 },
    );
  }
  // The upper parts: each narrower, and leaning its own way.
  let previous = parts[parts.length - 1]!;
  const start = previous.v;
  const shares = top - start > 1.3 ? [0.5, 1] : [1];
  for (const [k, share] of shares.entries()) {
    const turn = k === 0 ? 1 : -0.8;
    previous = {
      x: previous.x + lean[0] * turn,
      s: previous.s + lean[1] * turn,
      hx: previous.hx * 0.92,
      hs: previous.hs * 0.92,
      v: start + (top - start) * share,
    };
    parts.push(previous);
  }
  list.withSurface(surface, () => {
    for (let k = 0; k + 1 < parts.length; k++) {
      stackPart(list, bake, form, parts[k]!, parts[k + 1]!, color);
    }
  });
  const head = parts[parts.length - 1]!;
  // The cap, a wider slab of stone, under a round mound of snow.
  const cap = mix(color, [0.5, 0.5, 0.5], 0.3);
  stackPart(
    list,
    bake,
    form,
    { ...head, hx: head.hx + 0.06, hs: head.hs + 0.06 },
    { ...head, hx: head.hx + 0.06, hs: head.hs + 0.06, v: head.v + 0.1 },
    cap,
  );
  stackPart(
    list,
    bake,
    form,
    { ...head, hx: head.hx + 0.08, hs: head.hs + 0.08, v: head.v + 0.1 },
    { ...head, hx: head.hx - 0.04, hs: head.hs - 0.04, v: head.v + 0.24 },
    FACADE_COLORS.snow,
  );
  if (chimney.pot) {
    const pot: Rgb = [0.3, 0.1, 0.05];
    stackPart(
      list,
      bake,
      form,
      { ...head, hx: 0.1, hs: 0.1, v: head.v + 0.12 },
      { ...head, hx: 0.075, hs: 0.075, v: head.v + 0.42 },
      pot,
    );
    return roofPoint(form, head.x, head.v + 0.55, head.s);
  }
  return roofPoint(form, head.x, head.v + 0.4, head.s);
}

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { FACADE_COLORS, facadeOf, onFacade, panel, quad } from './christmas-town-facade.ts';
import type { Facade } from './christmas-town-facade.ts';
import { SURFACES, addBall, addBox, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Triangles } from './christmas-town-mesh.ts';

/**
 * The church and the market stalls of the Christmas town (design 4.5, venues). The values are in
 * meters.
 */
export const BUILDINGS = {
  /** A market stall: its width, its depth, the height of its walls, and the height of its ridge. */
  stall: { width: 2.7, depth: 1.8, wall: 2.3, ridge: 3.05 },
} as const;

/** The colors of the church and of the stalls, in linear values. */
export const BUILDING_COLORS = {
  trim: [0.66, 0.64, 0.58],
  church: [0.55, 0.52, 0.45],
  copper: [0.07, 0.22, 0.16],
  gold: [6, 4.2, 1.4],
  stallWood: [0.16, 0.07, 0.03],
  stallInside: [0.3, 0.16, 0.07],
} as const;

/** The church behind the square: the place of the foot of its tower front and its size. */
export interface Church {
  readonly facade: Facade;
  /** The side of the square tower. */
  readonly tower: number;
  /** The height of the walls of the tower, and the top of its spire. */
  readonly height: number;
  readonly spire: number;
}

/**
 * Gives the lights that the church adds to the bake: its lit door and its lit round window.
 *
 * @param church The church.
 * @returns The lights.
 */
export function churchLights(church: Church): BakeLight[] {
  const f = church.facade;
  const t = church.tower;
  return [
    { at: onFacade(f, t / 2, 1.6, 1.2), color: [0.9, 0.5, 0.18], reach: 3.5 },
    { at: onFacade(f, t / 2, 8.5, 1.0), color: [0.35, 0.2, 0.08], reach: 3 },
  ];
}

/**
 * Adds the church: a whitewashed tower with a lit door, a lit round window, and a belfry, an
 * eight-sided spire of green copper with a gold ball and a star, and the nave behind it under
 * snow with tall lit windows.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param church The church.
 * @param bulbs The bulbs of the scene.
 */
export function addChurch(list: Triangles, bake: Bake, church: Church, bulbs: Bulb[]): void {
  const f = church.facade;
  const t = church.tower;
  const h = church.height;
  const wall = BUILDING_COLORS.church;
  const trim = BUILDING_COLORS.trim;
  // The four walls of the tower.
  const corners: Vec3[] = [
    onFacade(f, 0, 0, 0),
    onFacade(f, t, 0, 0),
    onFacade(f, t, 0, -t),
    onFacade(f, 0, 0, -t),
  ];
  for (let k = 0; k < 4; k++) {
    const a = corners[k]!;
    const b = corners[(k + 1) % 4]!;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    const along: Vec3 = [dx / length, 0, dz / length];
    // The corners go around the tower, so the out direction of each wall points away from it.
    const face: Facade = { origin: a, along, out: [-along[2], 0, along[0]] };
    list.withSurface(SURFACES.plaster, () => panel(list, bake, face, [0, 0, length, h], 0, wall));
    panel(list, bake, face, [-0.15, h - 0.5, length + 0.15, h], 0.12, trim);
    // The belfry: an opening with an arch on each side, with a faint warm light inside.
    const top = h - 3.6;
    list.addColors(
      onFacade(face, length * 0.3, top, 0.05),
      onFacade(face, length * 0.7, top, 0.05),
      onFacade(face, length * 0.7, top + 2.0, 0.05),
      [0.12, 0.06, 0.02],
      [0.12, 0.06, 0.02],
      [0.03, 0.02, 0.01],
    );
    list.addColors(
      onFacade(face, length * 0.3, top, 0.05),
      onFacade(face, length * 0.7, top + 2.0, 0.05),
      onFacade(face, length * 0.3, top + 2.0, 0.05),
      [0.12, 0.06, 0.02],
      [0.03, 0.02, 0.01],
      [0.03, 0.02, 0.01],
    );
    list.add(
      onFacade(face, length * 0.3, top + 2.0, 0.05),
      onFacade(face, length * 0.7, top + 2.0, 0.05),
      onFacade(face, length * 0.5, top + 2.6, 0.05),
      [0.03, 0.02, 0.01],
    );
  }
  // The door and the round window of the front.
  panel(list, bake, f, [t / 2 - 0.95, 0, t / 2 + 0.95, 3.1], 0.06, trim);
  list.addColors(
    onFacade(f, t / 2 - 0.75, 0, 0.09),
    onFacade(f, t / 2 + 0.75, 0, 0.09),
    onFacade(f, t / 2 + 0.75, 2.6, 0.09),
    [2.2, 1.2, 0.45],
    [2.2, 1.2, 0.45],
    [1.5, 0.75, 0.25],
  );
  list.addColors(
    onFacade(f, t / 2 - 0.75, 0, 0.09),
    onFacade(f, t / 2 + 0.75, 2.6, 0.09),
    onFacade(f, t / 2 - 0.75, 2.6, 0.09),
    [2.2, 1.2, 0.45],
    [1.5, 0.75, 0.25],
    [1.5, 0.75, 0.25],
  );
  const rose = onFacade(f, t / 2, 8.5, 0.06);
  for (let k = 0; k < 16; k++) {
    const a0 = (k / 16) * Math.PI * 2;
    const a1 = ((k + 1) / 16) * Math.PI * 2;
    const color: Rgb = k % 2 === 0 ? [1.8, 0.9, 0.35] : [1.2, 0.5, 0.5];
    list.add(
      rose,
      onFacade(f, t / 2 + Math.cos(a0) * 0.9, 8.5 + Math.sin(a0) * 0.9, 0.06),
      onFacade(f, t / 2 + Math.cos(a1) * 0.9, 8.5 + Math.sin(a1) * 0.9, 0.06),
      color,
    );
  }
  // The spire: eight sides of copper with snow on the lower part of each side.
  const middle = onFacade(f, t / 2, 0, -t / 2);
  const apex: Vec3 = [middle[0], church.spire, middle[2]];
  const ring: Vec3[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    ring.push([middle[0] + Math.cos(a) * t * 0.62, h, middle[2] + Math.sin(a) * t * 0.62]);
  }
  for (let k = 0; k < 8; k++) {
    const a = ring[k]!;
    const b = ring[(k + 1) % 8]!;
    const m = 0.18;
    const ma: Vec3 = [
      a[0] + (apex[0] - a[0]) * m,
      a[1] + (apex[1] - a[1]) * m,
      a[2] + (apex[2] - a[2]) * m,
    ];
    const mb: Vec3 = [
      b[0] + (apex[0] - b[0]) * m,
      b[1] + (apex[1] - b[1]) * m,
      b[2] + (apex[2] - b[2]) * m,
    ];
    list.lit(bake, b, a, ma, mix(BUILDING_COLORS.copper, FACADE_COLORS.snow, 0.55));
    list.lit(bake, b, ma, mb, mix(BUILDING_COLORS.copper, FACADE_COLORS.snow, 0.55));
    list.lit(bake, mb, ma, apex, BUILDING_COLORS.copper);
  }
  addBall(list, bake, [apex[0], apex[1] + 0.25, apex[2]], 0.3, BUILDING_COLORS.gold, 0);
  bulbs.push({
    at: [apex[0], apex[1] + 0.3, apex[2]],
    color: [2.5, 1.7, 0.6],
    size: 1.2,
    phase: 0,
  });

  // The nave behind the tower, with a steep roof under snow and tall lit windows on each side.
  const naveWidth = t * 2.1;
  const naveLength = t * 4.2;
  const naveHeight = h * 0.55;
  const naveFar = facadeOf(onFacade(f, t / 2 + naveWidth / 2, 0, -t - naveLength), [
    -f.out[0],
    0,
    -f.out[2],
  ]);
  list.withSurface(SURFACES.plaster, () =>
    panel(list, bake, naveFar, [0, 0, naveWidth, naveHeight], 0, wall),
  );
  for (const sign of [-1, 1]) {
    const foot = onFacade(f, t / 2 + (sign * naveWidth) / 2, 0, sign < 0 ? -t - naveLength : -t);
    const out: Vec3 = [f.along[0] * sign, 0, f.along[2] * sign];
    const g = facadeOf(foot, out);
    list.withSurface(SURFACES.plaster, () =>
      panel(list, bake, g, [0, 0, naveLength, naveHeight], 0, wall),
    );
    for (let k = 0; k < 4; k++) {
      const u = (naveLength * (k + 0.5)) / 4;
      list.addColors(
        onFacade(g, u - 0.45, 2.2, 0.05),
        onFacade(g, u + 0.45, 2.2, 0.05),
        onFacade(g, u + 0.45, 5.2, 0.05),
        [1.6, 0.85, 0.3],
        [1.6, 0.85, 0.3],
        [1.0, 0.5, 0.18],
      );
      list.addColors(
        onFacade(g, u - 0.45, 2.2, 0.05),
        onFacade(g, u + 0.45, 5.2, 0.05),
        onFacade(g, u - 0.45, 5.2, 0.05),
        [1.6, 0.85, 0.3],
        [1.0, 0.5, 0.18],
        [1.0, 0.5, 0.18],
      );
      list.add(
        onFacade(g, u - 0.45, 5.2, 0.05),
        onFacade(g, u + 0.45, 5.2, 0.05),
        onFacade(g, u, 5.7, 0.05),
        [1.0, 0.5, 0.18],
      );
    }
  }
  const ridgeHeight = naveHeight + naveWidth * 0.75;
  const left = (d: number): Vec3 => onFacade(f, t / 2 - naveWidth / 2 - 0.3, naveHeight - 0.2, d);
  const right = (d: number): Vec3 => onFacade(f, t / 2 + naveWidth / 2 + 0.3, naveHeight - 0.2, d);
  const top = (d: number): Vec3 => onFacade(f, t / 2, ridgeHeight, d);
  const front = -t + 0.01;
  const back = -t - naveLength - 0.3;
  quad(list, bake, left(front), top(front), top(back), left(back), FACADE_COLORS.snow);
  quad(list, bake, top(front), right(front), right(back), top(back), FACADE_COLORS.snow);
  list.smooth(
    bake,
    onFacade(f, t / 2 - naveWidth / 2, naveHeight, back + 0.3),
    onFacade(f, t / 2, ridgeHeight, back + 0.3),
    onFacade(f, t / 2 + naveWidth / 2, naveHeight, back + 0.3),
    wall,
  );
}

/** One stall of the market. */
export interface Stall {
  readonly facade: Facade;
  readonly paint: Rgb;
  /** True for a stall with colored bulbs, false for warm white bulbs. */
  readonly colored: boolean;
  readonly seed: number;
}

/**
 * Gives the lights that a stall adds to the bake: the lamp inside it, and its glow on the snow
 * in front of it.
 *
 * @param stall The stall.
 * @returns The lights.
 */
export function stallLights(stall: Stall): BakeLight[] {
  const { width, depth } = BUILDINGS.stall;
  const f = stall.facade;
  return [
    { at: onFacade(f, width / 2, 1.9, -depth * 0.45), color: [1.1, 0.62, 0.22], reach: 1.5 },
    { at: onFacade(f, width / 2, 1.2, 1.1), color: [0.4, 0.22, 0.07], reach: 2.6 },
  ];
}

/**
 * Adds one market stall: wooden walls, a lit inside with a counter of goods, a gable roof under
 * snow with a painted board, a garland of fir with red berries, and a string of bulbs.
 *
 * @param list The triangles.
 * @param bake The lights of the bake, with the lamp of the stall.
 * @param stall The stall.
 * @param bulbs The bulbs of the scene.
 */
export function addStall(list: Triangles, bake: Bake, stall: Stall, bulbs: Bulb[]): void {
  const random = randomOf(stall.seed);
  const f = stall.facade;
  const { width: w, depth, wall, ridge } = BUILDINGS.stall;
  const wood = BUILDING_COLORS.stallWood;
  const inside = BUILDING_COLORS.stallInside;
  // The back wall, the two side walls inside and out, and the floor, of boards.
  list.surface = SURFACES.boards;
  const back = facadeOf(onFacade(f, 0, 0, -depth), f.out);
  panel(list, bake, back, [0, 0, w, wall], 0, inside);
  panel(list, bake, back, [0, 0, w, wall], -0.06, wood, true);
  for (const [u, sign] of [
    [0, 1],
    [w, -1],
  ] as const) {
    const g = facadeOf(onFacade(f, u, 0, sign > 0 ? 0 : -depth), [
      f.along[0] * sign,
      0,
      f.along[2] * sign,
    ]);
    panel(list, bake, g, [0, 0, depth, wall], 0, inside);
    panel(list, bake, g, [0, 0, depth, wall], -0.06, wood, true);
  }
  // The counter, its front in the paint of the stall, and its goods.
  panel(list, bake, f, [0, 0, w, 1.0], -0.15, stall.paint);
  list.surface = SURFACES.plain;
  quad(
    list,
    bake,
    onFacade(f, 0, 1.0, -0.15),
    onFacade(f, w, 1.0, -0.15),
    onFacade(f, w, 1.0, -0.75),
    onFacade(f, 0, 1.0, -0.75),
    inside,
  );
  for (let k = 0; k < 9; k++) {
    const u = 0.25 + (w - 0.5) * random();
    const d = -0.3 - 0.35 * random();
    const p = onFacade(f, u, 1.0, d);
    const colors: readonly Rgb[] = [
      [0.45, 0.02, 0.02],
      [0.5, 0.33, 0.06],
      [0.03, 0.15, 0.05],
      [0.4, 0.2, 0.08],
    ];
    const color = colors[Math.floor(random() * colors.length)]!;
    if (random() < 0.5) {
      addBall(list, bake, [p[0], p[1] + 0.09, p[2]], 0.09, color, 0.5);
    } else {
      addBox(list, bake, p, [0.18, 0.12 + 0.1 * random(), 0.14], random() * Math.PI, [
        color,
        [0.6, 0.55, 0.45],
      ]);
    }
  }
  // The roof under snow, with the gable triangles of the side walls.
  const over = 0.4;
  const front = (u: number): Vec3 => onFacade(f, u, wall - 0.05, over);
  const top = (u: number): Vec3 => onFacade(f, u, ridge, -depth / 2);
  const rear = (u: number): Vec3 => onFacade(f, u, wall - 0.05, -depth - over);
  // Each plane: a band of red wooden shingles at the eave, and snow above it.
  const lerp = (p: Vec3, q: Vec3, t: number): Vec3 => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
    p[2] + (q[2] - p[2]) * t,
  ];
  const shingles: Rgb = [0.11, 0.025, 0.015];
  for (const [edge, flip] of [
    [front, false],
    [rear, true],
  ] as const) {
    const m = (u: number): Vec3 => lerp(edge(u), top(u), 0.3);
    const corners = (p: Vec3, q: Vec3, r: Vec3, t: Vec3, color: Rgb): void => {
      if (flip) {
        quad(list, bake, q, p, t, r, color);
      } else {
        quad(list, bake, p, q, r, t, color);
      }
    };
    corners(edge(-over), edge(w + over), m(w + over), m(-over), shingles);
    corners(m(-over), m(w + over), top(w + over), top(-over), FACADE_COLORS.snow);
  }
  list.surface = SURFACES.boards;
  for (const u of [0, w]) {
    list.lit(
      bake,
      onFacade(f, u, wall, 0),
      onFacade(f, u, wall, -depth),
      onFacade(f, u, ridge - 0.05, -depth / 2),
      wood,
    );
    list.lit(
      bake,
      onFacade(f, u, wall, 0),
      onFacade(f, u, ridge - 0.05, -depth / 2),
      onFacade(f, u, wall, -depth),
      wood,
    );
  }
  // The painted board under the front eave, and the garland on it.
  list.surface = SURFACES.plain;
  panel(list, bake, f, [-over, wall - 0.42, w + over, wall - 0.05], over + 0.01, stall.paint);
  for (let u = -over + 0.1; u < w + over; u += 0.11) {
    const sag = 0.08 * Math.sin(((u + over) / (w + 2 * over)) * Math.PI * 3) ** 2;
    const p = onFacade(f, u, wall - 0.5 - sag, over + 0.06);
    addBall(list, bake, p, 0.07, FACADE_COLORS.wreath, 0);
    if (random() < 0.25) {
      addBall(list, bake, [p[0], p[1] - 0.06, p[2]], 0.035, FACADE_COLORS.berry, 0.6);
    }
  }
  // The bulbs along the front edge of the roof.
  const colors: readonly Rgb[] = [
    [6, 0.7, 0.35],
    [6.5, 3.4, 0.7],
    [0.7, 4.5, 1.2],
    [0.8, 1.4, 6.5],
  ];
  for (let k = 0; k <= 12; k++) {
    const u = -over + ((w + 2 * over) * k) / 12;
    bulbs.push({
      at: onFacade(f, u, wall - 0.03, over + 0.05),
      color: stall.colored ? colors[k % colors.length]! : [5.5, 3.6, 1.6],
      size: 0.16,
      phase: random() * 6,
    });
  }
}

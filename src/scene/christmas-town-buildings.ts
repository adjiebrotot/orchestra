import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import {
  FACADE_COLORS,
  addIcicles,
  addQuoins,
  addStringCourse,
  addWallLantern,
  bar,
  block,
  facadeOf,
  grid,
  lanternLight,
  onFacade,
  outlinePanel,
  panel,
  quad,
  snowLedge,
} from './christmas-town-facade.ts';
import type { Band, Facade } from './christmas-town-facade.ts';
import { addCap, addSnowRun } from './christmas-town-caps.ts';
import { addMound } from './christmas-town-props.ts';
import { addBarrel, addCrate } from './christmas-town-clutter.ts';
import { addDrift } from './christmas-town-houses.ts';
import { SURFACES, addBall, addBox, mix } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';

/**
 * The church and the market stalls of the Christmas town (design 4.5, venues). The values are in
 * meters.
 */
export const BUILDINGS = {
  /**
   * A market stall: its width, its depth, the height of its walls, the height of its ridge, and
   * the number of spaces between the bulbs along the front edge of its roof. `snow` is the thick
   * round snow on each plane of its roof: the share of the slope at which it starts above the
   * shingles, the steps of its outline, the height of its crest over the ridge, and how far it
   * reaches past the two ends of the roof. A step holds its share of the slope, its height over
   * the roof, and its slide along the slope.
   */
  stall: {
    width: 2.7,
    depth: 1.8,
    wall: 2.3,
    ridge: 3.05,
    bulbs: 6,
    snow: {
      start: 0.3,
      steps: [
        [0.3, 0, 0],
        [0.3, 0.1, -0.08],
        [0.3, 0.2, 0.03],
        [0.7, 0.24, 0],
      ],
      crest: 0.22,
      past: 0.05,
    },
  },
  /**
   * The church: the string courses of its tower, the middle of its clocks, the foot of the
   * openings of its belfry, and the spring of their arches, as parts of the height of the tower;
   * the radius of a dial, the width of an opening of the belfry, the portal, the height of the
   * round window, the place of the lanterns beside the portal, and the nave as parts of the side
   * and of the height of the tower.
   */
  church: {
    courses: [0.38, 0.68],
    clock: 0.75,
    belfry: 0.83,
    spring: 0.925,
    dial: 0.68,
    belfryWidth: 0.5,
    door: { width: 1.5, spring: 2.3 },
    /**
     * The doors of the portal: the linear color of the planks, the light of the fanlight at its
     * foot and at its apex, and the half width of the line of light between the two leaves.
     */
    portal: {
      wood: [0.13, 0.065, 0.03],
      glow: [2.2, 1.2, 0.45],
      apex: [1.4, 0.7, 0.24],
      seam: 0.018,
    },
    rose: 5.3,
    lantern: 1.45,
    nave: { width: 2.1, length: 4.2, height: 0.55 },
  },
} as const;

/** The sizes of the church ({@link BUILDINGS}). */
const CHURCH = BUILDINGS.church;

/** The colors of the church and of the stalls, in linear values. */
export const BUILDING_COLORS = {
  trim: [0.66, 0.64, 0.58],
  church: [0.55, 0.52, 0.45],
  stone: [0.36, 0.34, 0.3],
  copper: [0.07, 0.22, 0.16],
  gold: [6, 4.2, 1.4],
  stallWood: [0.16, 0.07, 0.03],
  stallInside: [0.3, 0.16, 0.07],
  /** The one warm light of each bulb of a stall, as the bulbs of the square. */
  bulb: [4.4, 2.7, 1.05],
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

/** The heights of the parts of the tower of the church. */
interface TowerStages {
  /** The tops of the two string courses. */
  readonly courses: readonly [number, number];
  /** The middle of the clocks. */
  readonly clock: number;
  /** The foot of the openings of the belfry. */
  readonly belfry: number;
  /** The spring of the arches of the openings of the belfry. */
  readonly spring: number;
}

/**
 * Gives the height of each part of the tower of the church from the parts of
 * {@link BUILDINGS}.church.
 *
 * @param h The height of the walls of the tower.
 * @returns The heights.
 */
function towerStages(h: number): TowerStages {
  return {
    courses: [h * CHURCH.courses[0], h * CHURCH.courses[1]],
    clock: h * CHURCH.clock,
    belfry: h * CHURCH.belfry,
    spring: h * CHURCH.spring,
  };
}

/**
 * Gives the lights that the church adds to the bake: the fanlight and the line of light of its
 * doors, its lanterns, its round window, and its clock.
 *
 * @param church The church.
 * @returns The lights.
 */
export function churchLights(church: Church): BakeLight[] {
  const f = church.facade;
  const t = church.tower;
  const { clock } = towerStages(church.height);
  return [
    { at: onFacade(f, t / 2, 2.6, 1.2), color: [0.45, 0.25, 0.09], reach: 3.5 },
    { at: onFacade(f, t / 2, CHURCH.rose, 0.9), color: [0.3, 0.17, 0.07], reach: 2.2 },
    { at: onFacade(f, t / 2, clock, 0.8), color: [0.22, 0.2, 0.14], reach: 1.8 },
    lanternLight(f, t / 2 - CHURCH.lantern),
    lanternLight(f, t / 2 + CHURCH.lantern),
  ];
}

/**
 * Gives the outline of a pointed opening: up the left side, over the two arcs of a pointed arch,
 * and down the right side. Each arc has the width of the opening as its radius.
 *
 * @param u The middle of the opening along the facade.
 * @param bottom The height of its foot.
 * @param spring The height of the spring of its arch.
 * @param width The width of the opening.
 * @returns The points of the outline: along the facade, and up.
 */
function lancetOutline(
  u: number,
  bottom: number,
  spring: number,
  width: number,
): [number, number][] {
  const l = u - width / 2;
  const r = u + width / 2;
  const points: [number, number][] = [
    [l, bottom],
    [l, spring],
  ];
  const steps = 5;
  for (let k = 1; k <= steps; k++) {
    const a = Math.PI - ((Math.PI / 3) * k) / steps;
    points.push([r + Math.cos(a) * width, spring + Math.sin(a) * width]);
  }
  for (let k = 1; k <= steps; k++) {
    const a = Math.PI / 3 - ((Math.PI / 3) * k) / steps;
    points.push([l + Math.cos(a) * width, spring + Math.sin(a) * width]);
  }
  points.push([r, bottom]);
  return points;
}

/**
 * Adds a pointed opening as a fan from its middle: lit glass or a dark opening with the colors of
 * its foot and its apex, or a stone frame with the baked light.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param outline The outline of the opening ({@link lancetOutline}).
 * @param d The distance out of the facade.
 * @param colors The color at the foot and at the apex, or one color with the baked light.
 */
function addLancet(
  list: Triangles,
  bake: Bake,
  f: Facade,
  outline: readonly (readonly [number, number])[],
  d: number,
  colors: readonly [Rgb, Rgb] | Rgb,
): void {
  const low = Math.min(...outline.map((p) => p[1]));
  const high = Math.max(...outline.map((p) => p[1]));
  const middle: [number, number] = [
    outline.reduce((sum, p) => sum + p[0], 0) / outline.length,
    (low + high) / 2,
  ];
  const lit = colors.length === 2;
  const colorAt = (v: number): Rgb =>
    lit ? mix(colors[0], colors[1], (v - low) / (high - low)) : colors;
  const center = onFacade(f, middle[0], middle[1], d);
  for (let k = 0; k < outline.length; k++) {
    const p = outline[k]!;
    const q = outline[(k + 1) % outline.length]!;
    // The outline turns clockwise from the outside, so each triangle takes it backward.
    const a = onFacade(f, q[0], q[1], d);
    const b = onFacade(f, p[0], p[1], d);
    if (lit) {
      list.addColors(center, a, b, colorAt(middle[1]), colorAt(q[1]), colorAt(p[1]));
    } else {
      list.smooth(bake, center, a, b, colors);
    }
  }
}

/**
 * Adds the doors of the portal of the church: two leaves of dark planks with iron straps and
 * rings, a thin line of warm light between them, and a lit pointed fanlight over a stone lintel
 * with a mullion. A portal that was one lit face was a flat bright slab at the top of a wide shot.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the front of the tower.
 * @param u The middle of the portal along the front.
 * @param stone The color of the lintel and of the mullion.
 */
function addPortalDoor(list: Triangles, bake: Bake, f: Facade, u: number, stone: Rgb): void {
  const { width, spring } = CHURCH.door;
  const { wood, glow, apex, seam } = CHURCH.portal;
  const l = u - width / 2;
  const r = u + width / 2;
  const top = spring - 0.08;

  // The fanlight: lit glass in the pointed part over the spring.
  addLancet(list, bake, f, lancetOutline(u, spring, spring, width).slice(1), 0.13, [glow, apex]);
  bar(list, bake, f, [u, spring], [u, spring + width * 0.84], 0.07, 0.15, stone);
  block(list, bake, f, [l - 0.02, top, r + 0.02, spring + 0.04], [0.11, 0.17], stone);

  // The two leaves, with a line of light between them.
  list.add(
    onFacade(f, u - seam, 0, 0.125),
    onFacade(f, u + seam, 0, 0.125),
    onFacade(f, u + seam, top, 0.125),
    apex,
  );
  list.add(
    onFacade(f, u - seam, 0, 0.125),
    onFacade(f, u + seam, top, 0.125),
    onFacade(f, u - seam, top, 0.125),
    apex,
  );
  for (const [a, b] of [
    [l, u - seam],
    [u + seam, r],
  ] as const) {
    list.withSurface(SURFACES.planks, () => panel(list, bake, f, [a, 0, b, top], 0.13, wood));
    for (const v of [0.45, 1.2, 1.9]) {
      block(
        list,
        bake,
        f,
        [a + 0.05, v - 0.035, b - 0.05, v + 0.035],
        [0.13, 0.155],
        FACADE_COLORS.iron,
      );
    }
  }
  for (const sign of [-1, 1]) {
    addBall(list, bake, onFacade(f, u + sign * 0.14, 1.05, 0.18), 0.05, FACADE_COLORS.iron, 0.4, 0);
  }
}

/**
 * Adds a clock face: a lit dial in a ring of stone, a dark rim, the marks of the hours, and two
 * hands.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the face of the tower.
 * @param u The middle of the dial along the face.
 * @param v The height of the middle of the dial.
 * @param stone The color of the ring of stone.
 */
function addClock(list: Triangles, bake: Bake, f: Facade, u: number, v: number, stone: Rgb): void {
  const r = CHURCH.dial;
  const sides = 24;
  const rim = 0.08;
  const ring = 0.2;
  const at = (a: number, radius: number, d: number): Vec3 =>
    onFacade(f, u + Math.cos(a) * radius, v + Math.sin(a) * radius, d);
  const dial: Rgb = [2.0, 1.75, 1.2];
  const edge: Rgb = [1.3, 1.05, 0.7];
  for (let k = 0; k < sides; k++) {
    const a0 = (k / sides) * Math.PI * 2;
    const a1 = ((k + 1) / sides) * Math.PI * 2;
    list.addColors(onFacade(f, u, v, 0.08), at(a0, r, 0.08), at(a1, r, 0.08), dial, edge, edge);
    quad(
      list,
      bake,
      at(a0, r, 0.09),
      at(a0, r + rim, 0.09),
      at(a1, r + rim, 0.09),
      at(a1, r, 0.09),
      FACADE_COLORS.iron,
    );
    quad(
      list,
      bake,
      at(a0, r + rim, 0.05),
      at(a0, r + rim + ring, 0.05),
      at(a1, r + rim + ring, 0.05),
      at(a1, r + rim, 0.05),
      stone,
    );
  }
  const dark: Rgb = [0.02, 0.018, 0.016];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const long = k % 3 === 0 ? 0.2 : 0.11;
    bar(
      list,
      bake,
      f,
      [u + Math.cos(a) * (r - 0.05 - long), v + Math.sin(a) * (r - 0.05 - long)],
      [u + Math.cos(a) * (r - 0.05), v + Math.sin(a) * (r - 0.05)],
      0.05,
      0.095,
      dark,
    );
  }
  // The hands, at ten past ten.
  const hour = Math.PI / 2 + (Math.PI * 2 * 2) / 12;
  const minute = Math.PI / 2 - (Math.PI * 2 * 2) / 12;
  bar(
    list,
    bake,
    f,
    [u, v],
    [u + Math.cos(hour) * r * 0.5, v + Math.sin(hour) * r * 0.5],
    0.08,
    0.1,
    dark,
  );
  bar(
    list,
    bake,
    f,
    [u, v],
    [u + Math.cos(minute) * r * 0.78, v + Math.sin(minute) * r * 0.78],
    0.05,
    0.105,
    dark,
  );
}

/**
 * Gives the number of steps on each side of a stepped gable.
 *
 * @param width The width of the facade.
 * @returns The number of steps.
 */
function stepCount(width: number): number {
  return Math.min(5, Math.max(3, Math.round(width / 1.25)));
}

/**
 * Gives the bands of a stepped gable: one band for each step, and a taller pinnacle at the top.
 *
 * @param w The width of the facade.
 * @param e The height of the eave.
 * @param r The rise of the roof.
 * @returns The bands.
 */
function steppedBands(w: number, e: number, r: number): Band[] {
  const steps = stepCount(w);
  const h = r / steps;
  const bands: Band[] = [];
  for (let i = 0; i < steps; i++) {
    const half = (w / 2) * (1 - i / steps);
    bands.push([e + i * h, e + (i + 1) * h + (i === steps - 1 ? 0.55 : 0), half, half]);
  }
  return bands;
}

/**
 * Adds a stepped gable: the wall of each step, the two sides of each step back to the roof, and a
 * coping stone with snow on each tread and on the pinnacle.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade of the gable.
 * @param sizes The middle of the gable along the facade, its width, the height of its foot, and
 *   the rise of the roof behind it.
 * @param wall The color of the wall.
 * @param stone The color of the coping stones.
 * @param surface The kind of surface of the wall.
 * @returns The bands of the steps, from the bottom to the top.
 */
function addSteppedGable(
  list: Triangles,
  bake: Bake,
  f: Facade,
  sizes: readonly [number, number, number, number],
  wall: Rgb,
  stone: Rgb,
  surface: Surface,
): Band[] {
  const [c, w, e, r] = sizes;
  const bands = steppedBands(w, e, r);
  list.withSurface(surface, () => outlinePanel(list, bake, f, c, bands, 0, wall));
  const coping = mix(stone, [0, 0, 0], 0.1);
  for (const [i, [v0, v1, half]] of bands.entries()) {
    const next = bands[i + 1];
    const inner = next ? next[2] : 0;
    // The two sides of the step, back to the roof.
    list.withSurface(surface, () => {
      for (const sign of [-1, 1]) {
        const u = c + sign * half;
        const side: [Vec3, Vec3, Vec3, Vec3] =
          sign < 0
            ? [
                onFacade(f, u, v0, -0.32),
                onFacade(f, u, v0, 0),
                onFacade(f, u, v1, 0),
                onFacade(f, u, v1, -0.32),
              ]
            : [
                onFacade(f, u, v0, 0),
                onFacade(f, u, v0, -0.32),
                onFacade(f, u, v1, -0.32),
                onFacade(f, u, v1, 0),
              ];
        grid(list, bake, side, mix(wall, [0, 0, 0], 0.15));
      }
    });
    // The coping stones and the snow on each tread, or on the top of the pinnacle.
    list.surface = SURFACES.plain;
    const treads: (readonly [number, number])[] = next
      ? [
          [c - half - 0.05, c - inner],
          [c + inner, c + half + 0.05],
        ]
      : [[c - half - 0.05, c + half + 0.05]];
    for (const [a, b] of treads) {
      block(list, bake, f, [a, v1, b, v1 + 0.1], [-0.36, 0.06], coping);
      snowLedge(list, bake, f, a, b, v1 + 0.1, [-0.34, 0.05], 0.08);
    }
  }
  return bands;
}

/**
 * Adds the church: a tower of whitewashed plaster with corner stones, string courses, a pointed
 * portal with plank doors under a lit fanlight and iron lanterns, a round window, a lit clock on
 * each side, paired pointed openings of the belfry, an eight-sided spire of green copper with a
 * gold ball, and the nave behind it with buttresses, pointed lit windows, a stepped gable, and a
 * tiled roof under snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param church The church.
 * @param bulbs The bulbs of the scene.
 */
export function addChurch(list: Triangles, bake: Bake, church: Church, bulbs: Bulb[]): void {
  const random = mulberry32(4711);
  const f = church.facade;
  const t = church.tower;
  const h = church.height;
  const wall = BUILDING_COLORS.church;
  const stone = BUILDING_COLORS.stone;
  const stages = towerStages(h);
  const darkLow: Rgb = [0.1, 0.05, 0.02];
  const darkHigh: Rgb = [0.02, 0.015, 0.01];

  // The four walls of the tower, with their plinth, corner stones, string courses, cornice, clock,
  // and belfry. The corners go around the tower, so the out direction of each wall points away
  // from it.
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
    const face: Facade = { origin: a, along, out: [-along[2], 0, along[0]] };
    list.withSurface(SURFACES.plaster, () => panel(list, bake, face, [0, 0, length, h], 0, wall));
    list.withSurface(SURFACES.stone, () =>
      block(
        list,
        bake,
        face,
        [-0.1, -0.3, length + 0.1, 0.7],
        [0, 0.12],
        mix(stone, [0, 0, 0], 0.2),
      ),
    );
    addQuoins(list, bake, face, length, 0.7, h - 0.5, stone, random);
    for (const v of stages.courses) {
      addStringCourse(list, bake, face, length, v, stone);
    }
    list.surface = SURFACES.plain;
    block(list, bake, face, [-0.12, h - 0.5, length + 0.12, h - 0.3], [0, 0.14], stone);
    block(list, bake, face, [-0.18, h - 0.3, length + 0.18, h], [0, 0.24], stone);
    snowLedge(list, bake, face, -0.18, length + 0.18, h, [0, 0.24], 0.1);
    addClock(list, bake, face, length / 2, stages.clock, stone);
    // The belfry: two pointed openings side by side in one frame of stone, with a faint warm
    // light and dark louvers inside.
    const width = CHURCH.belfryWidth;
    for (const sign of [-1, 1]) {
      const u = length / 2 + sign * (width / 2 + 0.1);
      addLancet(
        list,
        bake,
        face,
        lancetOutline(u, stages.belfry - 0.1, stages.spring, width + 0.22),
        0.03,
        stone,
      );
      addLancet(list, bake, face, lancetOutline(u, stages.belfry, stages.spring, width), 0.06, [
        darkLow,
        darkHigh,
      ]);
      for (let s = 1; s < 6; s++) {
        const v = stages.belfry + ((stages.spring - stages.belfry) * s) / 6;
        panel(
          list,
          bake,
          face,
          [u - width / 2, v - 0.035, u + width / 2, v + 0.035],
          0.07,
          [0.03, 0.022, 0.016],
        );
      }
    }
    block(
      list,
      bake,
      face,
      [length / 2 - 0.3, stages.belfry - 0.22, length / 2 + 0.3, stages.belfry - 0.08],
      [0, 0.18],
      stone,
    );
    snowLedge(
      list,
      bake,
      face,
      length / 2 - width - 0.3,
      length / 2 + width + 0.3,
      stages.belfry - 0.1,
      [0, 0.12],
      0.06,
    );
    // A narrow dark window in the middle stage of each side but the front.
    if (k > 0) {
      const v = (stages.courses[0] + stages.courses[1]) / 2;
      addLancet(list, bake, face, lancetOutline(length / 2, v - 1.0, v + 0.6, 0.62), 0.03, stone);
      addLancet(list, bake, face, lancetOutline(length / 2, v - 0.9, v + 0.6, 0.4), 0.05, [
        darkLow,
        darkHigh,
      ]);
    }
  }

  // The front: a pointed portal with steps of stone around two leaves of planks under a lit
  // fanlight, two iron lanterns, a round window over it, and a tall lit window in the middle
  // stage.
  const u = t / 2;
  const door = CHURCH.door;
  addLancet(
    list,
    bake,
    f,
    lancetOutline(u, 0, door.spring, door.width + 0.8),
    0.05,
    mix(stone, [0, 0, 0], 0.15),
  );
  addLancet(list, bake, f, lancetOutline(u, 0, door.spring, door.width + 0.4), 0.1, stone);
  addPortalDoor(list, bake, f, u, stone);
  for (const [k, reach] of [0.3, 0.55].entries()) {
    block(
      list,
      bake,
      f,
      [
        u - door.width / 2 - 0.6 + k * 0.2,
        -0.3 + k * 0.15,
        u + door.width / 2 + 0.6 - k * 0.2,
        -0.15 + k * 0.15,
      ],
      [0, reach + 0.3 - k * 0.3],
      mix(stone, [0, 0, 0], 0.1),
    );
  }
  for (const sign of [-1, 1]) {
    addWallLantern(list, bake, f, u + sign * CHURCH.lantern, bulbs, random);
  }
  const rose = CHURCH.rose;
  for (let k = 0; k < 16; k++) {
    const a0 = (k / 16) * Math.PI * 2;
    const a1 = ((k + 1) / 16) * Math.PI * 2;
    const color: Rgb = k % 2 === 0 ? [1.8, 0.9, 0.35] : [1.2, 0.5, 0.5];
    list.add(
      onFacade(f, u, rose, 0.08),
      onFacade(f, u + Math.cos(a0) * 0.72, rose + Math.sin(a0) * 0.72, 0.08),
      onFacade(f, u + Math.cos(a1) * 0.72, rose + Math.sin(a1) * 0.72, 0.08),
      color,
    );
    quad(
      list,
      bake,
      onFacade(f, u + Math.cos(a0) * 0.72, rose + Math.sin(a0) * 0.72, 0.07),
      onFacade(f, u + Math.cos(a0) * 0.95, rose + Math.sin(a0) * 0.95, 0.07),
      onFacade(f, u + Math.cos(a1) * 0.95, rose + Math.sin(a1) * 0.95, 0.07),
      onFacade(f, u + Math.cos(a1) * 0.72, rose + Math.sin(a1) * 0.72, 0.07),
      stone,
    );
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI;
    bar(
      list,
      bake,
      f,
      [u - Math.cos(a) * 0.72, rose - Math.sin(a) * 0.72],
      [u + Math.cos(a) * 0.72, rose + Math.sin(a) * 0.72],
      0.05,
      0.09,
      [0.03, 0.02, 0.015],
    );
  }
  const middle = (stages.courses[0] + stages.courses[1]) / 2;
  addLancet(list, bake, f, lancetOutline(u, middle - 1.3, middle + 0.7, 0.98), 0.03, stone);
  addLancet(list, bake, f, lancetOutline(u, middle - 1.2, middle + 0.7, 0.7), 0.05, [
    [1.5, 0.8, 0.28],
    [0.9, 0.42, 0.16],
  ]);
  bar(list, bake, f, [u, middle - 1.2], [u, middle + 1.1], 0.05, 0.06, [0.03, 0.02, 0.015]);

  // The spire: eight sides of copper with snow on the lower part of each side, and a gold ball.
  const center = onFacade(f, u, 0, -t / 2);
  const apex: Vec3 = [center[0], church.spire, center[2]];
  const ring: Vec3[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    ring.push([
      center[0] + Math.cos(a) * t * 0.62,
      h + f.origin[1],
      center[2] + Math.sin(a) * t * 0.62,
    ]);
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

  // The nave behind the tower: plaster walls with buttresses and pointed lit windows, a stepped
  // gable on its front beside the tower, and a steep tiled roof under snow.
  const naveWidth = t * CHURCH.nave.width;
  const naveLength = t * CHURCH.nave.length;
  const naveHeight = h * CHURCH.nave.height;
  const rise = naveWidth * 0.75;
  const ridge = naveHeight + rise;
  const back = facadeOf(onFacade(f, u + naveWidth / 2, 0, -t - naveLength), [
    -f.out[0],
    0,
    -f.out[2],
  ]);
  list.withSurface(SURFACES.plaster, () => {
    panel(list, bake, back, [0, 0, naveWidth, naveHeight], 0, wall);
    outlinePanel(list, bake, back, naveWidth / 2, [[naveHeight, ridge, naveWidth / 2, 0]], 0, wall);
  });
  const front = facadeOf(onFacade(f, u - naveWidth / 2, 0, -t), f.out);
  list.withSurface(SURFACES.plaster, () =>
    panel(list, bake, front, [0, 0, naveWidth, naveHeight], 0, wall),
  );
  addSteppedGable(
    list,
    bake,
    front,
    [naveWidth / 2, naveWidth, naveHeight, rise],
    wall,
    stone,
    SURFACES.plaster,
  );
  for (const sign of [-1, 1]) {
    const foot = onFacade(f, u + (sign * naveWidth) / 2, 0, sign < 0 ? -t - naveLength : -t);
    const g = facadeOf(foot, [f.along[0] * sign, 0, f.along[2] * sign]);
    list.withSurface(SURFACES.plaster, () =>
      panel(list, bake, g, [0, 0, naveLength, naveHeight], 0, wall),
    );
    list.withSurface(SURFACES.stone, () =>
      block(list, bake, g, [0, -0.3, naveLength, 0.6], [0, 0.1], mix(stone, [0, 0, 0], 0.2)),
    );
    for (let k = 0; k <= 4; k++) {
      const x = (naveLength * k) / 4;
      const left = Math.max(0, x - 0.32);
      const right = Math.min(naveLength, x + 0.32);
      list.withSurface(SURFACES.stone, () =>
        block(list, bake, g, [left, 0, right, naveHeight - 1.6], [0, 0.7], mix(stone, wall, 0.4)),
      );
      // The sloped top of the buttress, under snow.
      quad(
        list,
        bake,
        onFacade(g, left, naveHeight - 1.6, 0.7),
        onFacade(g, right, naveHeight - 1.6, 0.7),
        onFacade(g, right, naveHeight - 0.9, 0),
        onFacade(g, left, naveHeight - 0.9, 0),
        mix(FACADE_COLORS.snow, stone, 0.2),
      );
    }
    for (let k = 0; k < 4; k++) {
      const x = (naveLength * (k + 0.5)) / 4;
      addLancet(list, bake, g, lancetOutline(x, 2.1, 5.0, 1.12), 0.03, stone);
      addLancet(list, bake, g, lancetOutline(x, 2.2, 5.0, 0.86), 0.05, [
        [1.6, 0.85, 0.3],
        [1.0, 0.5, 0.18],
      ]);
      bar(list, bake, g, [x, 2.2], [x, 5.5], 0.05, 0.06, [0.03, 0.02, 0.015]);
    }
  }
  const slope = rise / (naveWidth / 2);
  const over = 0.35;
  const low = naveHeight - over * slope;
  const p = (x: number, v: number, d: number): Vec3 => onFacade(f, u + x, v, d);
  const roofFront = -t - 0.32;
  const roofBack = -t - naveLength - 0.3;
  list.withSurface(SURFACES.roof, () => {
    grid(
      list,
      bake,
      [
        p(-naveWidth / 2 - over, low, roofFront),
        p(0, ridge, roofFront),
        p(0, ridge, roofBack),
        p(-naveWidth / 2 - over, low, roofBack),
      ],
      [1, 1, 1],
      1.2,
    );
    grid(
      list,
      bake,
      [
        p(0, ridge, roofFront),
        p(naveWidth / 2 + over, low, roofFront),
        p(naveWidth / 2 + over, low, roofBack),
        p(0, ridge, roofBack),
      ],
      [1, 1, 1],
      1.2,
    );
  });
  for (const sign of [-1, 1]) {
    const x = sign * (naveWidth / 2 + over);
    const lip: [Vec3, Vec3, Vec3, Vec3] =
      sign < 0
        ? [
            p(x, low - 0.14, roofBack),
            p(x, low - 0.14, roofFront),
            p(x, low + 0.04, roofFront),
            p(x, low + 0.04, roofBack),
          ]
        : [
            p(x, low - 0.14, roofFront),
            p(x, low - 0.14, roofBack),
            p(x, low + 0.04, roofBack),
            p(x, low + 0.04, roofFront),
          ];
    grid(list, bake, lip, FACADE_COLORS.snow, 1.2);
    const side = facadeOf(onFacade(f, u + x, 0, sign < 0 ? roofBack : roofFront), [
      f.along[0] * sign,
      0,
      f.along[2] * sign,
    ]);
    addIcicles(list, side, 0, naveLength + 0.62, low - 0.13, 0.01, random);
  }
}

/** One stall of the market. */
export interface Stall {
  readonly facade: Facade;
  readonly paint: Rgb;
  readonly seed: number;
  /** The end of the stall where a barrel stands, seen from the square: -1 left, 1 right, 0 none. */
  readonly barrel: number;
  /** The end of the stall where crates stand in front of it: -1 left, 1 right, 0 none. */
  readonly crates: number;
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
 * thick round snow with a painted board, a garland of fir with red berries, and a string of bulbs.
 *
 * @param list The triangles.
 * @param bake The lights of the bake, with the lamp of the stall.
 * @param stall The stall.
 * @param bulbs The bulbs of the scene.
 */
export function addStall(list: Triangles, bake: Bake, stall: Stall, bulbs: Bulb[]): void {
  const random = mulberry32(stall.seed);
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
      const boxHeight = 0.12 + 0.1 * random();
      const boxTurn = random() * Math.PI;
      addBox(list, bake, p, [0.18, boxHeight, 0.14], boxTurn, [color, [0.6, 0.55, 0.45]]);
      // A few boxes at the front of the counter have snow that the wind blew under the roof.
      if (d > -0.5 && random() < 0.7) {
        addCap(
          list,
          bake,
          [p[0], p[1] + boxHeight, p[2]],
          [0.075, 0.055],
          0.035,
          boxTurn,
          stall.seed + k,
          FACADE_COLORS.snow,
        );
      }
    }
  }
  // A thin run of snow along the front edge of the counter, with small gaps.
  addSnowRun(
    list,
    bake,
    onFacade(f, 0.05, 1.005, -0.2),
    onFacade(f, w - 0.05, 1.005, -0.2),
    0.075,
    0.04,
    stall.seed + 5,
    FACADE_COLORS.snow,
    0.3,
  );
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
  const { start, steps, crest, past } = BUILDINGS.stall.snow;
  const eave = wall - 0.05;
  for (const [edge, flip] of [
    [front, false],
    [rear, true],
  ] as const) {
    const m = (u: number): Vec3 => lerp(edge(u), top(u), start);
    const corners = (p: Vec3, q: Vec3, r: Vec3, t: Vec3, color: Rgb): void => {
      if (flip) {
        quad(list, bake, q, p, t, r, color);
      } else {
        quad(list, bake, p, q, r, t, color);
      }
    };
    corners(edge(-over), edge(w + over), m(w + over), m(-over), shingles);
    // The thick snow above the shingles: a round lip at its low edge, and a round crest. The
    // slope goes from the eave to the ridge, and the normal points up and out of the roof.
    const side = flip ? -1 : 1;
    const dEave = flip ? -depth - over : over;
    const slopeY = ridge - eave;
    const slopeD = -depth / 2 - dEave;
    const length = Math.hypot(slopeY, slopeD);
    const [sy, sd] = [slopeY / length, slopeD / length];
    const [ny, nd] = [-side * sd, side * sy];
    const profile = (u: number): Vec3[] => [
      ...steps.map(([share, lift, slide]) =>
        onFacade(
          f,
          u,
          eave + slopeY * share + ny * lift + sy * slide,
          dEave + slopeD * share + nd * lift + sd * slide,
        ),
      ),
      onFacade(f, u, ridge + crest, -depth / 2),
    ];
    const [u0, u1] = [-over - past, w + over + past];
    const [low, high] = [profile(u0), profile(u1)];
    for (let k = 0; k + 1 < low.length; k++) {
      corners(low[k]!, high[k]!, high[k + 1]!, low[k + 1]!, FACADE_COLORS.snow);
      // The two ends of the snow, as fans from the ridge of the roof.
      for (const [ring, u, turn] of [
        [low, u0, flip],
        [high, u1, !flip],
      ] as const) {
        const [a, b] = turn ? [ring[k + 1]!, ring[k]!] : [ring[k]!, ring[k + 1]!];
        list.lit(bake, top(u), b, a, FACADE_COLORS.snow);
      }
    }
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
  // A few warm bulbs along the front edge of the roof.
  const count = BUILDINGS.stall.bulbs;
  for (let k = 0; k <= count; k++) {
    const u = -over + ((w + 2 * over) * k) / count;
    bulbs.push({
      at: onFacade(f, u, wall - 0.03, over + 0.05),
      color: BUILDING_COLORS.bulb,
      size: 0.2,
      phase: random() * 6,
    });
  }
  addStallSnow(list, bake, stall);
}

/**
 * Adds the snow at the foot of a stall, as if people shoveled it to the sides: a drift at each
 * end of the front, with a clear place in the middle for the customers, a drift along each side
 * and the back, and a barrel and crates with caps of snow at the free ends of a row.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param stall The stall.
 */
function addStallSnow(list: Triangles, bake: Bake, stall: Stall): void {
  const random = mulberry32(stall.seed + 77);
  const f = stall.facade;
  const { width: w, depth } = BUILDINGS.stall;
  // The snow of the front lies in a round heap at each end, with a clear place in the middle for
  // the customers.
  for (const [k, u] of [0.35, w - 0.35].entries()) {
    list.withSurface(SURFACES.snow, () =>
      addMound(
        list,
        bake,
        onFacade(f, u, 0, 0.42),
        0.5 + 0.1 * random(),
        0.24 + 0.08 * random(),
        stall.seed + 60 + k,
        FACADE_COLORS.snow,
      ),
    );
  }
  list.surface = SURFACES.snow;
  addDrift(
    list,
    bake,
    facadeOf(onFacade(f, 0, 0, -depth), [-f.along[0], 0, -f.along[2]]),
    0.02,
    depth - 0.02,
    random,
    0.02,
  );
  addDrift(list, bake, facadeOf(onFacade(f, w, 0, 0), f.along), 0.02, depth - 0.02, random, 0.02);
  addDrift(
    list,
    bake,
    facadeOf(onFacade(f, w, 0, -depth), [-f.out[0], 0, -f.out[2]]),
    0.02,
    w - 0.02,
    random,
    0.02,
  );
  list.surface = SURFACES.plain;
  if (stall.barrel !== 0) {
    const u = stall.barrel < 0 ? -0.36 : w + 0.36;
    addBarrel(list, bake, onFacade(f, u, 0, -0.35), 0.25, 0.7, stall.seed + 11, FACADE_COLORS.snow);
  }
  if (stall.crates !== 0) {
    const u = stall.crates < 0 ? 0.4 : w - 0.4;
    const turn = Math.atan2(f.along[2], f.along[0]);
    addCrate(
      list,
      bake,
      onFacade(f, u, 0, 0.62),
      [0.5, 0.46, 0.5],
      turn + 0.12,
      stall.seed + 21,
      FACADE_COLORS.snow,
    );
    addCrate(
      list,
      bake,
      onFacade(f, u + (stall.crates < 0 ? 0.02 : -0.02), 0.46, 0.6),
      [0.36, 0.34, 0.38],
      turn - 0.3,
      stall.seed + 31,
      FACADE_COLORS.snow,
    );
    addCrate(
      list,
      bake,
      onFacade(f, u + (stall.crates < 0 ? 0.5 : -0.5), 0, 0.68),
      [0.38, 0.3, 0.38],
      turn + 0.5,
      stall.seed + 41,
      FACADE_COLORS.snow,
    );
  }
}

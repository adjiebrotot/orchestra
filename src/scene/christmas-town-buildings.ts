import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { SURFACES, addBall, addBox, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Triangles } from './christmas-town-mesh.ts';

/**
 * The buildings of the Christmas town (design 4.5, venues): the gabled houses around the square,
 * the church behind it, and the wooden stalls of the Christmas market. The values are in meters.
 */
export const BUILDINGS = {
  /** The width of a house along the square: the smallest and the largest. */
  houseWidth: [4.4, 6.4],
  /** The depth of a house from its facade. */
  houseDepth: 8,
  /** The height of the eave of a house: the lowest and the highest. */
  eave: [6.4, 9.6],
  /** The share of the houses whose gable faces the square. */
  gableShare: 0.7,
  /** The height of one floor, and the height of the ground floor. */
  floor: { height: 2.6, ground: 3.0 },
  /** The size of a window. */
  window: { width: 0.82, height: 1.3 },
  /** The share of the windows with light, and of the lit windows with a candle arch. */
  litShare: 0.62,
  candleShare: 0.28,
  /** The size of a cell of a wall, so that the bake shows the pool of light of each window. */
  cell: 0.55,
  /** A market stall: its width, its depth, the height of its walls, and the height of its ridge. */
  stall: { width: 2.7, depth: 1.8, wall: 2.3, ridge: 3.05 },
} as const;

/** The paints of the facades, in linear values: ochre, oxblood, mustard, teal, salmon, and more. */
const FACADES: readonly Rgb[] = [
  [0.42, 0.24, 0.07],
  [0.26, 0.045, 0.03],
  [0.52, 0.36, 0.08],
  [0.05, 0.18, 0.18],
  [0.55, 0.22, 0.15],
  [0.6, 0.56, 0.46],
  [0.2, 0.3, 0.42],
  [0.06, 0.15, 0.08],
  [0.52, 0.27, 0.28],
];

/** The other colors of the buildings, in linear values. */
export const BUILDING_COLORS = {
  trim: [0.66, 0.64, 0.58],
  snow: [0.62, 0.7, 0.86],
  roofEdge: [0.025, 0.022, 0.02],
  door: [0.06, 0.025, 0.015],
  wreath: [0.02, 0.09, 0.03],
  berry: [0.5, 0.02, 0.02],
  church: [0.55, 0.52, 0.45],
  copper: [0.07, 0.22, 0.16],
  gold: [6, 4.2, 1.4],
  stallWood: [0.16, 0.07, 0.03],
  stallInside: [0.3, 0.16, 0.07],
  icicle: [0.55, 0.65, 0.85],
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
function at(f: Facade, u: number, v: number, d: number): Vec3 {
  return [
    f.origin[0] + f.along[0] * u + f.out[0] * d,
    f.origin[1] + v,
    f.origin[2] + f.along[2] * u + f.out[2] * d,
  ];
}

/**
 * Gives a point on the floor in the frame of a facade, for a caller outside this module.
 *
 * @param f The frame.
 * @param u The distance to the right along the facade.
 * @param d The distance out of the facade toward the square.
 * @returns The point.
 */
export function facadePoint(f: Facade, u: number, d: number): Vec3 {
  return at(f, u, 0, d);
}

/**
 * Adds a rectangle of a facade plane at the distance `d`, cut into cells, with the light of each
 * corner. It faces out of the facade, or into it with `back`.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame.
 * @param box The left, the bottom, the right, and the top.
 * @param d The distance out of the facade.
 * @param color The linear color.
 * @param back True for a face that looks into the facade.
 */
function panel(
  list: Triangles,
  bake: Bake,
  f: Facade,
  box: readonly [number, number, number, number],
  d: number,
  color: Rgb,
  back = false,
): void {
  const [u0, v0, u1, v1] = box;
  const nu = Math.max(1, Math.round((u1 - u0) / BUILDINGS.cell));
  const nv = Math.max(1, Math.round((v1 - v0) / BUILDINGS.cell));
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = at(f, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv, d);
      const b = at(f, u0 + ((u1 - u0) * (i + 1)) / nu, v0 + ((v1 - v0) * j) / nv, d);
      const c = at(f, u0 + ((u1 - u0) * (i + 1)) / nu, v0 + ((v1 - v0) * (j + 1)) / nv, d);
      const e = at(f, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * (j + 1)) / nv, d);
      if (back) {
        list.smooth(bake, a, c, b, color);
        list.smooth(bake, a, e, c, color);
      } else {
        list.smooth(bake, a, b, c, color);
        list.smooth(bake, a, c, e, color);
      }
    }
  }
}

/**
 * Adds a quad with one flat light, from four corners in counterclockwise order.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param p The first corner.
 * @param q The second corner.
 * @param r The third corner.
 * @param s The fourth corner.
 * @param color The linear color.
 */
function quad(list: Triangles, bake: Bake, p: Vec3, q: Vec3, r: Vec3, s: Vec3, color: Rgb): void {
  list.smooth(bake, p, q, r, color);
  list.smooth(bake, p, r, s, color);
}

/** One window of a house, in the frame of its facade. */
interface Window {
  /** The middle of the window along the facade. */
  readonly u: number;
  /** The height of its sill. */
  readonly v: number;
  readonly width: number;
  readonly height: number;
  /** The strength of its light: 0 for a dark window. */
  readonly light: number;
  /** True for a window with an advent candle arch on its sill. */
  readonly candles: boolean;
}

/** The plan of one house of the square. */
export interface House {
  readonly facade: Facade;
  readonly width: number;
  readonly depth: number;
  readonly eave: number;
  readonly ridge: number;
  /** True when the gable faces the square, false when the eave does. */
  readonly gable: boolean;
  readonly paint: Rgb;
  readonly windows: readonly Window[];
  /** The middle of the door along the facade. */
  readonly door: number;
  /** True for a house with a lamp above its door. */
  readonly doorLamp: boolean;
  /** True for a house with a string of bulbs along its gable. */
  readonly gableLights: boolean;
  readonly seed: number;
}

/**
 * Plans one house: its size, its paint, and its windows on each floor and in its gable.
 *
 * @param facade The frame of its facade.
 * @param width The width of the facade.
 * @param paint The paint of its facade.
 * @param random The random source.
 * @returns The house.
 */
function planHouse(facade: Facade, width: number, paint: Rgb, random: () => number): House {
  const { eave: eaves, floor, window } = BUILDINGS;
  const floors = Math.max(
    2,
    Math.floor((eaves[0] + (eaves[1] - eaves[0]) * random() - floor.ground) / floor.height) + 1,
  );
  const eave = floor.ground + (floors - 1) * floor.height + 0.6;
  const gable = random() < BUILDINGS.gableShare;
  const depth = BUILDINGS.houseDepth;
  const ridge = gable ? eave + (width / 2) * 1.25 : eave + (depth / 2) * 0.85;
  const columns = Math.max(2, Math.floor(width / 1.55));
  const windows: Window[] = [];
  const door = width * (0.25 + 0.5 * random());
  const lit = (): number => (random() < BUILDINGS.litShare ? 0.7 + 0.5 * random() : 0);
  for (let level = 0; level < floors; level++) {
    const v = level === 0 ? 0.95 : floor.ground + (level - 1) * floor.height + 0.75;
    for (let k = 0; k < columns; k++) {
      const u = (width * (k + 0.5)) / columns;
      if (level === 0 && Math.abs(u - door) < 0.95) {
        continue;
      }
      const light = lit();
      windows.push({
        u,
        v,
        width: window.width,
        height: level === 0 ? window.height * 1.15 : window.height,
        light,
        candles: light > 0 && random() < BUILDINGS.candleShare,
      });
    }
  }
  if (gable) {
    // One small window in the gable, under the ridge.
    const light = lit();
    windows.push({ u: width / 2, v: eave + 0.45, width: 0.6, height: 0.9, light, candles: false });
  }
  return {
    facade,
    width,
    depth,
    eave,
    ridge,
    gable,
    paint,
    windows,
    door,
    doorLamp: random() < 0.6,
    gableLights: gable && random() < 0.45,
    seed: Math.floor(random() * 1e9),
  };
}

/**
 * Plans a row of houses along a line of the square, with a random width for each house.
 *
 * @param start The foot of the left end of the row, seen from the square.
 * @param out The unit direction out of the row toward the square.
 * @param length The length of the row.
 * @param random The random source.
 * @param paints The paints, which the houses take in turn.
 * @returns The houses.
 */
export function planRow(
  start: Vec3,
  out: Vec3,
  length: number,
  random: () => number,
  paints: { next: number },
): House[] {
  const [low, high] = BUILDINGS.houseWidth;
  const along: Vec3 = [out[2], 0, -out[0]];
  const houses: House[] = [];
  let u = 0;
  while (length - u >= low) {
    let width = low + (high - low) * random();
    if (length - u - width < low) {
      width = length - u;
    }
    const origin: Vec3 = [start[0] + along[0] * u, start[1], start[2] + along[2] * u];
    const paint = FACADES[paints.next % FACADES.length]!;
    paints.next += 1 + Math.floor(random() * 2);
    houses.push(planHouse(facadeOf(origin, out), width, paint, random));
    u += width;
  }
  return houses;
}

/**
 * Gives the lights that the houses add to the bake: the glow of each lit window and of each door
 * lamp on the walls and on the snow in front of them.
 *
 * @param houses The houses.
 * @returns The lights.
 */
export function houseLights(houses: readonly House[]): BakeLight[] {
  const lights: BakeLight[] = [];
  for (const house of houses) {
    for (const w of house.windows) {
      if (w.light > 0) {
        const k = 0.2 * w.light;
        lights.push({
          at: at(house.facade, w.u, w.v + w.height * 0.4, 0.55),
          color: [k, k * 0.55, k * 0.2],
          reach: 1.3,
        });
      }
    }
    if (house.doorLamp) {
      lights.push({
        at: at(house.facade, house.door, 2.55, 0.35),
        color: [0.55, 0.3, 0.1],
        reach: 2.4,
      });
    }
  }
  return lights;
}

/**
 * Adds one house: the facade with its windows, its door, and its trims, the side walls, the
 * roof under snow with a white bargeboard or icicles, and a chimney.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 * @param bulbs The bulbs of the scene, which take the candle arches, the door lamps, and the
 *   strings of the gables.
 * @returns The top of the chimney, for its smoke.
 */
export function addHouse(list: Triangles, bake: Bake, house: House, bulbs: Bulb[]): Vec3 {
  const random = randomOf(house.seed);
  const f = house.facade;
  const { width: w, depth, eave, ridge } = house;
  const trim = BUILDING_COLORS.trim;
  const snow = BUILDING_COLORS.snow;

  // The facade, the plinth, and the cornice.
  list.surface = SURFACES.plaster;
  panel(list, bake, f, [0, 0, w, eave], 0, house.paint);
  list.surface = SURFACES.stone;
  panel(list, bake, f, [0, -0.3, w, 0.45], 0.04, mix(house.paint, [0.03, 0.03, 0.03], 0.6));
  list.surface = SURFACES.plaster;
  if (house.gable) {
    // The gable: strips that narrow to the ridge.
    const rows = Math.max(2, Math.round((ridge - eave) / BUILDINGS.cell));
    for (let j = 0; j < rows; j++) {
      const v0 = eave + ((ridge - eave) * j) / rows;
      const v1 = eave + ((ridge - eave) * (j + 1)) / rows;
      const h0 = (w / 2) * (1 - j / rows);
      const h1 = (w / 2) * (1 - (j + 1) / rows);
      quad(
        list,
        bake,
        at(f, w / 2 - h0, v0, 0),
        at(f, w / 2 + h0, v0, 0),
        at(f, w / 2 + h1, v1, 0),
        at(f, w / 2 - h1, v1, 0),
        house.paint,
      );
    }
  } else {
    list.withSurface(SURFACES.plain, () =>
      panel(list, bake, f, [-0.05, eave - 0.25, w + 0.05, eave + 0.05], 0.08, trim),
    );
  }

  // The side walls: the left one runs from the back to the front, the right one from the front
  // to the back, so that each faces out of the house.
  const shade = mix(house.paint, [0, 0, 0], 0.25);
  for (const g of [
    facadeOf(at(f, 0, 0, -depth), [-f.along[0], 0, -f.along[2]]),
    facadeOf(at(f, w, 0, 0), f.along),
  ]) {
    panel(list, bake, g, [0, 0, depth, eave], 0, shade);
    if (!house.gable) {
      list.smooth(
        bake,
        at(g, 0, eave, 0),
        at(g, depth, eave, 0),
        at(g, depth / 2, ridge, 0),
        shade,
      );
    }
  }

  // The roof under snow.
  const over = 0.35;
  const light: Rgb = [1, 1, 1];
  list.surface = SURFACES.plain;
  if (house.gable) {
    const ridgeFront = at(f, w / 2, ridge + 0.12, over);
    const ridgeBack = at(f, w / 2, ridge + 0.12, -depth - over);
    const leftFront = at(f, -over, eave - over * 1.25, over);
    const leftBack = at(f, -over, eave - over * 1.25, -depth - over);
    const rightFront = at(f, w + over, eave - over * 1.25, over);
    const rightBack = at(f, w + over, eave - over * 1.25, -depth - over);
    list.withSurface(SURFACES.roof, () => {
      quad(list, bake, leftFront, ridgeFront, ridgeBack, leftBack, light);
      quad(list, bake, ridgeFront, rightFront, rightBack, ridgeBack, light);
    });
    // The white bargeboards on the two edges of the gable, and the dark edge of the roof.
    for (const [low, top] of [
      [leftFront, ridgeFront],
      [rightFront, ridgeFront],
    ] as const) {
      const drop = (p: Vec3, k: number): Vec3 => [
        p[0] + f.out[0] * 0.02,
        p[1] - k,
        p[2] + f.out[2] * 0.02,
      ];
      if (low === leftFront) {
        quad(list, bake, drop(low, 0.3), drop(top, 0.3), drop(top, 0.06), drop(low, 0.06), trim);
      } else {
        quad(list, bake, drop(top, 0.3), drop(low, 0.3), drop(low, 0.06), drop(top, 0.06), trim);
      }
    }
    if (house.gableLights) {
      for (let k = 1; k < 14; k++) {
        const t = k / 14;
        for (const end of [leftFront, rightFront]) {
          bulbs.push({
            at: [
              end[0] + (ridgeFront[0] - end[0]) * t + f.out[0] * 0.06,
              end[1] + (ridgeFront[1] - end[1]) * t - 0.36,
              end[2] + (ridgeFront[2] - end[2]) * t + f.out[2] * 0.06,
            ],
            color: [5.5, 3.6, 1.6],
            size: 0.18,
            phase: random() * Math.PI * 2,
          });
        }
      }
    }
  } else {
    const frontLow = at(f, -over, eave, over * 1.2);
    const frontLowRight = at(f, w + over, eave, over * 1.2);
    const ridgeLeft = at(f, -over, ridge + 0.1, -depth / 2);
    const ridgeRight = at(f, w + over, ridge + 0.1, -depth / 2);
    const backLow = at(f, -over, eave, -depth - over);
    const backLowRight = at(f, w + over, eave, -depth - over);
    list.withSurface(SURFACES.roof, () => {
      quad(list, bake, frontLow, frontLowRight, ridgeRight, ridgeLeft, light);
      quad(list, bake, ridgeLeft, ridgeRight, backLowRight, backLow, light);
    });
    // The edge of the snow at the eave, and a row of icicles under it.
    quad(
      list,
      bake,
      at(f, -over, eave - 0.14, over * 1.2 + 0.01),
      at(f, w + over, eave - 0.14, over * 1.2 + 0.01),
      frontLowRight,
      frontLow,
      snow,
    );
    for (let u = -over + 0.12; u < w + over - 0.1; u += 0.14 + 0.1 * random()) {
      const length = 0.08 + 0.35 * random() ** 2;
      const top = eave - 0.13;
      const d = over * 1.2;
      list.add(
        at(f, u - 0.035, top, d),
        at(f, u, top - length, d),
        at(f, u + 0.035, top, d),
        BUILDING_COLORS.icicle,
      );
    }
  }

  // A chimney with a cap of snow.
  const cu = w * (0.25 + 0.5 * random());
  const cd = -depth * (0.3 + 0.3 * random());
  const roofAt = house.gable
    ? eave + (ridge - eave) * (1 - Math.abs(cu - w / 2) / (w / 2))
    : eave + (ridge - eave) * (1 - Math.abs(cd + depth / 2) / (depth / 2));
  const base = at(f, cu, 0, cd);
  addBox(
    list,
    bake,
    [base[0], roofAt - 0.4, base[2]],
    [0.55, 1.4 + (ridge - roofAt) * 0.2, 0.55],
    Math.atan2(f.along[2], f.along[0]),
    [mix(house.paint, [0.1, 0.05, 0.03], 0.5), mix(house.paint, [0.1, 0.05, 0.03], 0.5)],
  );
  const chimneyTop = roofAt + 1.0 + (ridge - roofAt) * 0.2;
  addBox(
    list,
    bake,
    [base[0], chimneyTop, base[2]],
    [0.7, 0.1, 0.7],
    Math.atan2(f.along[2], f.along[0]),
    [snow, snow],
  );

  // The door, its frame, its wreath, and its lamp.
  const dw = 1.05;
  panel(
    list,
    bake,
    f,
    [house.door - dw / 2 - 0.12, 0, house.door + dw / 2 + 0.12, 2.35],
    0.03,
    trim,
  );
  panel(
    list,
    bake,
    f,
    [house.door - dw / 2, 0, house.door + dw / 2, 2.2],
    0.05,
    mix(BUILDING_COLORS.door, house.paint, 0.2),
  );
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    addBall(
      list,
      bake,
      at(f, house.door + Math.cos(a) * 0.2, 1.55 + Math.sin(a) * 0.2, 0.1),
      0.07,
      BUILDING_COLORS.wreath,
      0.2,
    );
  }
  addBall(list, bake, at(f, house.door, 1.36, 0.13), 0.06, BUILDING_COLORS.berry, 0.4);
  if (house.doorLamp) {
    const lamp = at(f, house.door, 2.6, 0.22);
    addBox(list, bake, [lamp[0], lamp[1] - 0.18, lamp[2]], [0.16, 0.3, 0.16], 0, [
      [3.2, 1.7, 0.55],
      [0.02, 0.02, 0.02],
    ]);
    bulbs.push({ at: lamp, color: [3.5, 1.9, 0.6], size: 0.55, phase: random() * 6 });
  }

  for (const window of house.windows) {
    addWindow(list, bake, f, window, bulbs, random);
  }
  return [base[0], chimneyTop + 0.1, base[2]];
}

/**
 * Adds one window: a white frame, the glass with the warm light of the room and its curtains or
 * a dark pane, a cross of mullions, a sill of snow, and an advent candle arch.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade.
 * @param window The window.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
function addWindow(
  list: Triangles,
  bake: Bake,
  f: Facade,
  window: Window,
  bulbs: Bulb[],
  random: () => number,
): void {
  const { u, v, width, height, light } = window;
  const l = u - width / 2;
  const r = u + width / 2;
  const trim = BUILDING_COLORS.trim;
  panel(list, bake, f, [l - 0.09, v - 0.09, r + 0.09, v + height + 0.09], 0.03, trim);
  if (light > 0) {
    // The light of the room: warmer and brighter low, as from a lamp on a table.
    const low: Rgb = [1.9 * light, 1.05 * light, 0.42 * light];
    const top: Rgb = [1.15 * light, 0.58 * light, 0.2 * light];
    const curtain: Rgb =
      random() < 0.5
        ? [0.75 * light, 0.24 * light, 0.1 * light]
        : [1.3 * light, 0.9 * light, 0.5 * light];
    const d = 0.045;
    const c = width * 0.2;
    list.addColors(
      at(f, l + c, v, d),
      at(f, r - c, v, d),
      at(f, r - c, v + height, d),
      low,
      low,
      top,
    );
    list.addColors(
      at(f, l + c, v, d),
      at(f, r - c, v + height, d),
      at(f, l + c, v + height, d),
      low,
      top,
      top,
    );
    for (const [a, b] of [
      [l, l + c],
      [r - c, r],
    ] as const) {
      list.add(at(f, a, v, d), at(f, b, v, d), at(f, b, v + height, d), curtain);
      list.add(at(f, a, v, d), at(f, b, v + height, d), at(f, a, v + height, d), curtain);
    }
  } else {
    const d = 0.045;
    list.addColors(
      at(f, l, v, d),
      at(f, r, v, d),
      at(f, r, v + height, d),
      [0.01, 0.012, 0.022],
      [0.01, 0.012, 0.022],
      [0.03, 0.04, 0.08],
    );
    list.addColors(
      at(f, l, v, d),
      at(f, r, v + height, d),
      at(f, l, v + height, d),
      [0.01, 0.012, 0.022],
      [0.03, 0.04, 0.08],
      [0.03, 0.04, 0.08],
    );
  }
  panel(list, bake, f, [u - 0.035, v, u + 0.035, v + height], 0.06, trim);
  panel(list, bake, f, [l, v + height * 0.62 - 0.035, r, v + height * 0.62 + 0.035], 0.06, trim);
  // The sill under its snow.
  const sill = v - 0.1;
  quad(
    list,
    bake,
    at(f, l - 0.14, sill, 0.2),
    at(f, r + 0.14, sill, 0.2),
    at(f, r + 0.14, sill, 0),
    at(f, l - 0.14, sill, 0),
    BUILDING_COLORS.snow,
  );
  quad(
    list,
    bake,
    at(f, l - 0.14, sill - 0.08, 0.2),
    at(f, r + 0.14, sill - 0.08, 0.2),
    at(f, r + 0.14, sill, 0.2),
    at(f, l - 0.14, sill, 0.2),
    trim,
  );
  if (window.candles) {
    for (let k = 0; k < 7; k++) {
      const t = (k - 3) / 3;
      bulbs.push({
        at: at(f, u + t * width * 0.36, v + 0.12 + (1 - t * t) * 0.18, 0.06),
        color: [4.5, 2.6, 0.9],
        size: 0.05,
        phase: random() * 6,
      });
    }
  }
}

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
    { at: at(f, t / 2, 1.6, 1.2), color: [0.9, 0.5, 0.18], reach: 3.5 },
    { at: at(f, t / 2, 8.5, 1.0), color: [0.35, 0.2, 0.08], reach: 3 },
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
  const corners: Vec3[] = [at(f, 0, 0, 0), at(f, t, 0, 0), at(f, t, 0, -t), at(f, 0, 0, -t)];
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
      at(face, length * 0.3, top, 0.05),
      at(face, length * 0.7, top, 0.05),
      at(face, length * 0.7, top + 2.0, 0.05),
      [0.12, 0.06, 0.02],
      [0.12, 0.06, 0.02],
      [0.03, 0.02, 0.01],
    );
    list.addColors(
      at(face, length * 0.3, top, 0.05),
      at(face, length * 0.7, top + 2.0, 0.05),
      at(face, length * 0.3, top + 2.0, 0.05),
      [0.12, 0.06, 0.02],
      [0.03, 0.02, 0.01],
      [0.03, 0.02, 0.01],
    );
    list.add(
      at(face, length * 0.3, top + 2.0, 0.05),
      at(face, length * 0.7, top + 2.0, 0.05),
      at(face, length * 0.5, top + 2.6, 0.05),
      [0.03, 0.02, 0.01],
    );
  }
  // The door and the round window of the front.
  panel(list, bake, f, [t / 2 - 0.95, 0, t / 2 + 0.95, 3.1], 0.06, trim);
  list.addColors(
    at(f, t / 2 - 0.75, 0, 0.09),
    at(f, t / 2 + 0.75, 0, 0.09),
    at(f, t / 2 + 0.75, 2.6, 0.09),
    [2.2, 1.2, 0.45],
    [2.2, 1.2, 0.45],
    [1.5, 0.75, 0.25],
  );
  list.addColors(
    at(f, t / 2 - 0.75, 0, 0.09),
    at(f, t / 2 + 0.75, 2.6, 0.09),
    at(f, t / 2 - 0.75, 2.6, 0.09),
    [2.2, 1.2, 0.45],
    [1.5, 0.75, 0.25],
    [1.5, 0.75, 0.25],
  );
  const rose = at(f, t / 2, 8.5, 0.06);
  for (let k = 0; k < 16; k++) {
    const a0 = (k / 16) * Math.PI * 2;
    const a1 = ((k + 1) / 16) * Math.PI * 2;
    const color: Rgb = k % 2 === 0 ? [1.8, 0.9, 0.35] : [1.2, 0.5, 0.5];
    list.add(
      rose,
      at(f, t / 2 + Math.cos(a0) * 0.9, 8.5 + Math.sin(a0) * 0.9, 0.06),
      at(f, t / 2 + Math.cos(a1) * 0.9, 8.5 + Math.sin(a1) * 0.9, 0.06),
      color,
    );
  }
  // The spire: eight sides of copper with snow on the lower part of each side.
  const middle = at(f, t / 2, 0, -t / 2);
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
    list.lit(bake, b, a, ma, mix(BUILDING_COLORS.copper, BUILDING_COLORS.snow, 0.55));
    list.lit(bake, b, ma, mb, mix(BUILDING_COLORS.copper, BUILDING_COLORS.snow, 0.55));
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
  const naveFar = facadeOf(at(f, t / 2 + naveWidth / 2, 0, -t - naveLength), [
    -f.out[0],
    0,
    -f.out[2],
  ]);
  list.withSurface(SURFACES.plaster, () =>
    panel(list, bake, naveFar, [0, 0, naveWidth, naveHeight], 0, wall),
  );
  for (const sign of [-1, 1]) {
    const foot = at(f, t / 2 + (sign * naveWidth) / 2, 0, sign < 0 ? -t - naveLength : -t);
    const out: Vec3 = [f.along[0] * sign, 0, f.along[2] * sign];
    const g = facadeOf(foot, out);
    list.withSurface(SURFACES.plaster, () =>
      panel(list, bake, g, [0, 0, naveLength, naveHeight], 0, wall),
    );
    for (let k = 0; k < 4; k++) {
      const u = (naveLength * (k + 0.5)) / 4;
      list.addColors(
        at(g, u - 0.45, 2.2, 0.05),
        at(g, u + 0.45, 2.2, 0.05),
        at(g, u + 0.45, 5.2, 0.05),
        [1.6, 0.85, 0.3],
        [1.6, 0.85, 0.3],
        [1.0, 0.5, 0.18],
      );
      list.addColors(
        at(g, u - 0.45, 2.2, 0.05),
        at(g, u + 0.45, 5.2, 0.05),
        at(g, u - 0.45, 5.2, 0.05),
        [1.6, 0.85, 0.3],
        [1.0, 0.5, 0.18],
        [1.0, 0.5, 0.18],
      );
      list.add(
        at(g, u - 0.45, 5.2, 0.05),
        at(g, u + 0.45, 5.2, 0.05),
        at(g, u, 5.7, 0.05),
        [1.0, 0.5, 0.18],
      );
    }
  }
  const ridgeHeight = naveHeight + naveWidth * 0.75;
  const left = (d: number): Vec3 => at(f, t / 2 - naveWidth / 2 - 0.3, naveHeight - 0.2, d);
  const right = (d: number): Vec3 => at(f, t / 2 + naveWidth / 2 + 0.3, naveHeight - 0.2, d);
  const top = (d: number): Vec3 => at(f, t / 2, ridgeHeight, d);
  const front = -t + 0.01;
  const back = -t - naveLength - 0.3;
  quad(list, bake, left(front), top(front), top(back), left(back), BUILDING_COLORS.snow);
  quad(list, bake, top(front), right(front), right(back), top(back), BUILDING_COLORS.snow);
  list.smooth(
    bake,
    at(f, t / 2 - naveWidth / 2, naveHeight, back + 0.3),
    at(f, t / 2, ridgeHeight, back + 0.3),
    at(f, t / 2 + naveWidth / 2, naveHeight, back + 0.3),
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
    { at: at(f, width / 2, 1.9, -depth * 0.45), color: [1.1, 0.62, 0.22], reach: 1.5 },
    { at: at(f, width / 2, 1.2, 1.1), color: [0.4, 0.22, 0.07], reach: 2.6 },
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
  const back = facadeOf(at(f, 0, 0, -depth), f.out);
  panel(list, bake, back, [0, 0, w, wall], 0, inside);
  panel(list, bake, back, [0, 0, w, wall], -0.06, wood, true);
  for (const [u, sign] of [
    [0, 1],
    [w, -1],
  ] as const) {
    const g = facadeOf(at(f, u, 0, sign > 0 ? 0 : -depth), [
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
    at(f, 0, 1.0, -0.15),
    at(f, w, 1.0, -0.15),
    at(f, w, 1.0, -0.75),
    at(f, 0, 1.0, -0.75),
    inside,
  );
  for (let k = 0; k < 9; k++) {
    const u = 0.25 + (w - 0.5) * random();
    const d = -0.3 - 0.35 * random();
    const p = at(f, u, 1.0, d);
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
  const front = (u: number): Vec3 => at(f, u, wall - 0.05, over);
  const top = (u: number): Vec3 => at(f, u, ridge, -depth / 2);
  const rear = (u: number): Vec3 => at(f, u, wall - 0.05, -depth - over);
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
    corners(m(-over), m(w + over), top(w + over), top(-over), BUILDING_COLORS.snow);
  }
  list.surface = SURFACES.boards;
  for (const u of [0, w]) {
    list.lit(
      bake,
      at(f, u, wall, 0),
      at(f, u, wall, -depth),
      at(f, u, ridge - 0.05, -depth / 2),
      wood,
    );
    list.lit(
      bake,
      at(f, u, wall, 0),
      at(f, u, ridge - 0.05, -depth / 2),
      at(f, u, wall, -depth),
      wood,
    );
  }
  // The painted board under the front eave, and the garland on it.
  list.surface = SURFACES.plain;
  panel(list, bake, f, [-over, wall - 0.42, w + over, wall - 0.05], over + 0.01, stall.paint);
  for (let u = -over + 0.1; u < w + over; u += 0.11) {
    const sag = 0.08 * Math.sin(((u + over) / (w + 2 * over)) * Math.PI * 3) ** 2;
    const p = at(f, u, wall - 0.5 - sag, over + 0.06);
    addBall(list, bake, p, 0.07, BUILDING_COLORS.wreath, 0);
    if (random() < 0.25) {
      addBall(list, bake, [p[0], p[1] - 0.06, p[2]], 0.035, BUILDING_COLORS.berry, 0.6);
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
      at: at(f, u, wall - 0.03, over + 0.05),
      color: stall.colored ? colors[k % colors.length]! : [5.5, 3.6, 1.6],
      size: 0.16,
      phase: random() * 6,
    });
  }
}

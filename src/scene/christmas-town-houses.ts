import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import {
  FACADE,
  FACADE_COLORS,
  addAnchor,
  addDoor,
  addIcicles,
  addQuoins,
  addStringCourse,
  addWallLantern,
  addWindow,
  bar,
  block,
  doorLights,
  doorWidth,
  facadeOf,
  grid,
  lanternLight,
  onFacade,
  outlinePanel,
  panel,
  quad,
  snowLedge,
  windowLights,
} from './christmas-town-facade.ts';
import type { Band, DoorPlan, Facade, WindowPlan, WindowStyle } from './christmas-town-facade.ts';
import { SURFACES, mix, normalOf, randomOf } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';

/**
 * The houses of the old town around the square (design 4.5, venues): Hanseatic merchant houses
 * with stepped gables, baroque houses with curved gables, half-timbered houses with jettied
 * floors, and houses with their eaves to the square and dormers in steep roofs. The values are in
 * meters.
 */

/** The kind of a house: the form of its gable or its roof. */
export type HouseKind = 'stepped' | 'baroque' | 'timber' | 'eave';

/** The plan of one kind of house: its widths, its floors, and the pitch of its roof. */
interface KindPlan {
  /** The smallest and the largest width of the facade. */
  readonly width: readonly [number, number];
  /** The smallest and the largest number of floors. */
  readonly floors: readonly [number, number];
  /** The pitch of the roof, in radians. */
  readonly pitch: number;
}

/** The sizes of the houses. */
export const HOUSES = {
  /**
   * The kinds: a stepped gable (Lübeck, Tallinn), a curved baroque gable (Stockholm), a
   * half-timbered gable house (Ribe, Ystad), and a house with its eave to the square. Each row
   * takes the kinds from a shuffled bag of the four kinds, so that each kind comes in turn.
   */
  kinds: {
    stepped: { width: [4.4, 5.8], floors: [3, 4], pitch: (58 * Math.PI) / 180 },
    baroque: { width: [4.8, 6.2], floors: [3, 4], pitch: (55 * Math.PI) / 180 },
    timber: { width: [4.6, 6.2], floors: [2, 3], pitch: (52 * Math.PI) / 180 },
    eave: { width: [6.0, 7.6], floors: [2, 3], pitch: (48 * Math.PI) / 180 },
  } satisfies Record<HouseKind, KindPlan>,
  /** The largest mean width of the houses of a row: a row takes as many houses as it needs. */
  meanWidth: 6.2,
  /** The depth of a house from its facade. */
  depth: 8,
  /** The height of the ground floor and of an upper floor of a merchant house. */
  floor: { ground: 3.45, height: 2.7 },
  /** The height of the ground floor and of an upper floor of a half-timbered house. */
  timberFloor: { ground: 2.75, height: 2.45 },
  /** How far each upper floor of a half-timbered house stands out over the floor below it. */
  jetty: 0.14,
  /** The largest step of a facade out of or back from the line of its row. */
  setback: 0.12,
  /** The share of the windows of the floors with light, and of the windows of the gables. */
  litShare: 0.6,
  gableLitShare: 0.45,
} as const;

/** The paints and the materials of the houses, in linear values. */
export const HOUSE_COLORS = {
  /** Old lime paints: ochre, burnt orange, rust red, salmon, pale yellow, terracotta, more. */
  plaster: [
    [0.5, 0.3, 0.07],
    [0.5, 0.19, 0.055],
    [0.34, 0.075, 0.04],
    [0.56, 0.26, 0.17],
    [0.6, 0.48, 0.2],
    [0.44, 0.15, 0.075],
    [0.22, 0.04, 0.03],
    [0.2, 0.25, 0.14],
    [0.62, 0.55, 0.4],
  ],
  brick: [
    [0.3, 0.075, 0.04],
    [0.24, 0.065, 0.04],
  ],
  /** The plaster between the beams of a half-timbered house. */
  infill: [
    [0.64, 0.58, 0.45],
    [0.58, 0.42, 0.15],
    [0.58, 0.32, 0.25],
    [0.66, 0.63, 0.56],
    [0.62, 0.5, 0.22],
  ],
  beams: [
    [0.035, 0.02, 0.013],
    [0.12, 0.025, 0.018],
    [0.016, 0.016, 0.018],
  ],
  stone: [
    [0.44, 0.38, 0.29],
    [0.42, 0.41, 0.37],
    [0.3, 0.29, 0.28],
  ],
  frames: [
    [0.68, 0.66, 0.6],
    [0.025, 0.08, 0.04],
    [0.16, 0.03, 0.02],
  ],
  doors: [
    [0.05, 0.025, 0.012],
    [0.015, 0.06, 0.03],
    [0.14, 0.025, 0.015],
    [0.02, 0.04, 0.09],
  ],
  shutters: [
    [0.02, 0.1, 0.05],
    [0.18, 0.03, 0.02],
    [0.06, 0.1, 0.15],
    [0.4, 0.25, 0.05],
  ],
  trim: [0.66, 0.62, 0.53],
  whitewash: [0.6, 0.58, 0.53],
  chimney: [0.26, 0.07, 0.04],
} as const satisfies Record<string, Rgb | readonly Rgb[]>;

/** One window of a house: its plan, the level of its floor, and the top of its surround. */
interface HouseWindow {
  /** The place, the size, the light, and the decoration of the window. */
  readonly plan: WindowPlan;
  /** The floor of the window, from 0 for the ground floor, or the number of floors for a gable. */
  readonly level: number;
  /** The top of the surround of the window. */
  readonly hood: WindowStyle['hood'];
}

/** The plan of one house of the square. */
export interface House {
  /** The kind of the house: the form of its gable or its roof. */
  readonly kind: HouseKind;
  /** The frame of the facade, with the step of the facade out of or back from its row. */
  readonly facade: Facade;
  /** The width of the facade. */
  readonly width: number;
  /** The depth of the house from its facade. */
  readonly depth: number;
  /** The number of floors under the eave. */
  readonly floors: number;
  /** The height of the ground floor. */
  readonly ground: number;
  /** The height of each upper floor. */
  readonly floor: number;
  /** The height of the top of the walls of the facade. */
  readonly eave: number;
  /** The rise of the roof from the eave to the ridge. */
  readonly rise: number;
  /** The pitch of the roof, in radians. */
  readonly pitch: number;
  /** The paint of the walls, or the brick of a brick facade. */
  readonly wall: Rgb;
  /** True for a facade of brick. */
  readonly brick: boolean;
  /** The stone of the plinth, the portal, and the corner stones. */
  readonly stone: Rgb;
  /** The paint of the surrounds and the cornices. */
  readonly trim: Rgb;
  /** The color of the beams of a half-timbered house and of a hoist beam. */
  readonly beams: Rgb;
  /** The look of the windows. */
  readonly style: WindowStyle;
  /** The windows of the floors, of the gable, and of the dormers. */
  readonly windows: readonly HouseWindow[];
  /** The door. */
  readonly door: DoorPlan;
  /** The place of the wall lantern along the facade, or null. */
  readonly lantern: number | null;
  /** The middles of the dormers of a house with its eave to the square. */
  readonly dormers: readonly number[];
  /** True for a facade with corner stones. */
  readonly quoins: boolean;
  /** True for a merchant house with a ground floor of stone. */
  readonly stoneGround: boolean;
  /** True for a facade with iron wall anchors at its floors. */
  readonly anchors: boolean;
  /** True for a gable with a hoist beam and a loading hatch. */
  readonly hoist: boolean;
  /** True for a house with a string of bulbs along its gable. */
  readonly gableLights: boolean;
  /** True for a half-timbered house with crosses of beams under its windows. */
  readonly crosses: boolean;
  /** The seed of the random details of the house. */
  readonly seed: number;
}

/**
 * Picks one item of a list.
 *
 * @param items The items.
 * @param random The random source.
 * @returns The item.
 */
function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length) % items.length]!;
}

/** The plan of the rows of a town: the next paint, and the kinds that are left in the bag. */
export interface RowPlan {
  /** The index of the next paint of {@link HOUSE_COLORS}. */
  paint: number;
  /** The kinds that are left in the bag. */
  kinds: HouseKind[];
  /** The number of houses with a stepped gable so far: every second one is of brick. */
  stepped: number;
}

/**
 * Picks the kind of the next house of a row from the bag of the kinds, with no two houses of a
 * kind side by side. An empty bag takes the four kinds again, in a random order.
 *
 * @param plan The plan of the rows, with its bag.
 * @param previous The kind of the house before it, or null.
 * @param random The random source.
 * @returns The kind.
 */
function pickKind(plan: RowPlan, previous: HouseKind | null, random: () => number): HouseKind {
  if (plan.kinds.length === 0) {
    const kinds: HouseKind[] = ['stepped', 'baroque', 'timber', 'eave'];
    for (let k = kinds.length - 1; k > 0; k--) {
      const j = Math.floor(random() * (k + 1));
      [kinds[k], kinds[j]] = [kinds[j]!, kinds[k]!];
    }
    plan.kinds.push(...kinds);
  }
  const index =
    plan.kinds[plan.kinds.length - 1] === previous && plan.kinds.length > 1
      ? plan.kinds.length - 2
      : plan.kinds.length - 1;
  const [kind] = plan.kinds.splice(index, 1);
  return kind ?? 'stepped';
}

/**
 * Gives the half width of the gable of a house at a height, for the plan of its windows.
 *
 * @param house The sizes of the house.
 * @param v The height above the foot.
 * @returns The half width, or 0 above the gable.
 */
function gableHalfWidth(house: Pick<House, 'kind' | 'width' | 'eave' | 'rise'>, v: number): number {
  const { kind, width: w, eave: e, rise: r } = house;
  const t = v - e;
  if (t < 0) {
    return w / 2;
  }
  if (kind === 'stepped') {
    const steps = stepCount(w);
    const k = Math.floor(t / (r / steps));
    return k >= steps ? 0 : (w / 2) * (1 - k / steps);
  }
  if (kind === 'baroque') {
    for (const [v0, v1, w0, w1] of baroqueBands(w, e, r)) {
      if (v >= v0 && v <= v1) {
        return w0 + ((w1 - w0) * (v - v0)) / (v1 - v0);
      }
    }
    return 0;
  }
  return Math.max(0, (w / 2) * (1 - t / r));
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
 * Gives the bands of a curved baroque gable: a short base on the cornice, shoulders in an S curve,
 * the upright attic, and its pediment.
 *
 * @param w The width of the facade.
 * @param e The height of the eave.
 * @param r The rise of the roof.
 * @returns The bands.
 */
function baroqueBands(w: number, e: number, r: number): Band[] {
  const base = w / 2 - 0.15;
  const attic = 0.22 * w;
  const shoulder = 0.75 * r;
  const top = e + r + 0.4;
  const bands: Band[] = [[e, e + 0.3, base, base]];
  const steps = 8;
  const at = (t: number): number => attic + (base - attic) * (1 + Math.cos(Math.PI * t)) * 0.5;
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps;
    const t1 = (k + 1) / steps;
    bands.push([e + 0.3 + shoulder * t0, e + 0.3 + shoulder * t1, at(t0), at(t1)]);
  }
  bands.push([e + 0.3 + shoulder, top, attic, attic]);
  return bands;
}

/**
 * Plans the windows of the gable of a house: rows that get smaller toward the top, with as many
 * windows as the gable is wide.
 *
 * @param house The sizes of the house.
 * @param limit The highest top of a window.
 * @param lit The light of a window of the gable.
 * @param jitter The small random offsets of a window.
 * @returns The windows.
 */
function gableWindows(
  house: Pick<House, 'kind' | 'width' | 'eave' | 'rise' | 'floors'>,
  limit: number,
  lit: () => number,
  jitter: (u: number, v: number, w: number, h: number) => WindowPlan,
): HouseWindow[] {
  const sizes: readonly (readonly [number, number])[] = [
    [0.66, 1.0],
    [0.56, 0.85],
    [0.48, 0.72],
  ];
  const margin = house.kind === 'timber' ? 0.4 : 0.3;
  const windows: HouseWindow[] = [];
  for (const [j, [width, height]] of sizes.entries()) {
    const v = house.eave + 0.5 + j * 1.9;
    if (v + height > limit) {
      break;
    }
    const half = gableHalfWidth(house, v + height + 0.25) - margin;
    const count = Math.min(3, Math.floor((2 * half) / 1.15));
    if (count < 1) {
      break;
    }
    const spacing = Math.min(1.25, (2 * half) / count);
    for (let i = 0; i < count; i++) {
      const u = house.width / 2 + (i - (count - 1) / 2) * spacing;
      const plan = jitter(u, v, width, height);
      windows.push({
        plan: { ...plan, light: lit(), decor: 'none' },
        level: house.floors,
        hood: 'lintel',
      });
    }
  }
  return windows;
}

/**
 * Plans one house: its kind, its size, its paints, its windows, its door, and its details.
 *
 * @param facade The frame of its facade, on the line of its row.
 * @param kind The kind of the house.
 * @param width The width of the facade.
 * @param paint The paint of its walls.
 * @param brick True for a facade of brick.
 * @param random The random source.
 * @returns The house.
 */
function planHouse(
  facade: Facade,
  kind: HouseKind,
  width: number,
  paint: Rgb,
  brick: boolean,
  random: () => number,
): House {
  const plan = HOUSES.kinds[kind];
  const timber = kind === 'timber';
  const merchant = kind !== 'timber';
  const sizes = timber ? HOUSES.timberFloor : HOUSES.floor;
  const [low, high] = plan.floors;
  const floors = low + Math.floor(random() * (high - low + 1));
  const top = timber ? 0.2 : kind === 'eave' ? 0.55 : 0.45;
  const eave = sizes.ground + (floors - 1) * sizes.height + top;
  const depth = HOUSES.depth;
  const rise =
    kind === 'eave'
      ? (depth / 2 + 0.45) * Math.tan(plan.pitch)
      : (width / 2) * Math.tan(plan.pitch);
  const setback = (random() * 2 - 1) * HOUSES.setback;
  const shifted = facadeOf(onFacade(facade, 0, 0, setback), facade.out);

  const wall = brick
    ? pick(HOUSE_COLORS.brick, random)
    : timber
      ? pick(HOUSE_COLORS.infill, random)
      : paint;
  const stone = pick(HOUSE_COLORS.stone, random);
  const trim = brick ? HOUSE_COLORS.whitewash : mix(HOUSE_COLORS.trim, wall, 0.12);
  const beams = pick(HOUSE_COLORS.beams, random);
  const frame =
    merchant || random() < 0.55 ? HOUSE_COLORS.frames[0] : pick(HOUSE_COLORS.frames, random);
  const shutters =
    (timber && random() < 0.55) || (kind === 'eave' && random() < 0.4)
      ? pick(HOUSE_COLORS.shutters, random)
      : null;
  const style: WindowStyle = {
    frame,
    surround: timber ? null : kind === 'baroque' && random() < 0.5 ? stone : trim,
    surroundSurface: kind === 'baroque' ? SURFACES.stone : SURFACES.plaster,
    hood: 'lintel',
    shutters,
  };

  // The door: a portal for a merchant house, a framed door for some houses with their eaves to
  // the square, and a plank door for a half-timbered house.
  const doorKind: DoorPlan['kind'] = timber
    ? 'plank'
    : kind === 'eave' && random() < 0.6
      ? 'framed'
      : 'portal';
  const span = doorWidth(doorKind);
  const door: DoorPlan = {
    kind: doorKind,
    u: Math.min(width - span / 2 - 0.45, Math.max(span / 2 + 0.45, width * (0.3 + 0.4 * random()))),
    paint: pick(HOUSE_COLORS.doors, random),
  };
  const lanternSide = door.u < width / 2 ? 1 : -1;
  const lantern = random() < 0.8 ? door.u + lanternSide * (span / 2 + 0.32) : null;

  // The windows of the floors: in upright axes, with small random offsets, smaller toward the
  // top. The ground floor of a merchant house has no window near its door.
  const quoins = !timber && !brick && random() < 0.45;
  const margin = quoins ? 1.0 : 0.85;
  const axes = Math.min(
    kind === 'eave' ? 5 : 4,
    Math.max(2, Math.floor((width - 2 * margin) / 1.25) + 1),
  );
  const spacing = (width - 2 * margin) / (axes - 1);
  const lit = (share: number): number => (random() < share ? 0.7 + 0.5 * random() : 0);
  const jitter = (u: number, v: number, w: number, h: number): WindowPlan => {
    const size = 0.96 + 0.08 * random();
    return {
      u: u + (random() - 0.5) * 0.1,
      v: v + (random() - 0.5) * 0.08,
      width: w * size,
      height: h * size,
      light: 0,
      decor: 'none',
    };
  };
  const decor = (light: number): WindowPlan['decor'] => {
    if (light <= 0) {
      return 'none';
    }
    const t = random();
    return t < FACADE.candleShare
      ? 'candles'
      : t < FACADE.candleShare + FACADE.starShare
        ? 'star'
        : 'none';
  };
  const windows: HouseWindow[] = [];
  for (let level = 0; level < floors; level++) {
    const base = level === 0 ? 0 : sizes.ground + (level - 1) * sizes.height;
    const width0 = timber ? 0.78 : level === 1 ? 0.92 : 0.86;
    const height0 = timber
      ? level === 0
        ? 1.2
        : 1.15
      : level === 0
        ? 1.45
        : ([1.55, 1.42, 1.3][level - 1] ?? 1.3);
    const sill = level === 0 ? (timber ? 0.85 : 1.0) : base + (timber ? 0.72 : 0.72);
    const hood: WindowStyle['hood'] =
      kind === 'baroque'
        ? level === 1
          ? 'pediment'
          : level === 0
            ? 'key'
            : 'cornice'
        : kind === 'eave'
          ? level === 1
            ? 'cornice'
            : 'key'
          : level === 0 && !brick
            ? 'key'
            : 'lintel';
    for (let k = 0; k < axes; k++) {
      const u = margin + k * spacing;
      if (level === 0) {
        const room = span / 2 + width0 / 2 + 0.2 + (timber ? 0.1 : 0.2);
        if (
          Math.abs(u - door.u) < room ||
          (lantern !== null && Math.abs(u - lantern) < width0 / 2 + 0.35)
        ) {
          continue;
        }
      }
      const placed = jitter(u, sill, width0, height0);
      const light = lit(HOUSES.litShare);
      windows.push({ plan: { ...placed, light, decor: decor(light) }, level, hood });
    }
  }
  const hoist = (kind === 'stepped' && random() < 0.6) || (kind === 'baroque' && random() < 0.3);
  const sized = { kind, width, eave, rise, floors };
  if (kind !== 'eave') {
    const limit =
      kind === 'stepped'
        ? eave + rise - (hoist ? 1.6 : 0.2)
        : kind === 'baroque'
          ? eave + rise + 0.2 - (hoist ? 1.2 : 0)
          : eave + rise - 0.9;
    windows.push(...gableWindows(sized, limit, () => lit(HOUSES.gableLitShare), jitter));
  }
  const dormers: number[] = [];
  if (kind === 'eave') {
    const count = width > 6.8 ? 2 : 1;
    for (let k = 0; k < count; k++) {
      dormers.push(width * (count === 1 ? 0.5 : 0.28 + 0.44 * k) + (random() - 0.5) * 0.3);
    }
    for (const u of dormers) {
      const light = lit(HOUSES.gableLitShare + 0.1);
      windows.push({
        plan: { u, v: 0, width: 0.6, height: 0.78, light, decor: 'none' },
        level: floors,
        hood: 'lintel',
      });
    }
  }

  return {
    kind,
    facade: shifted,
    width,
    depth,
    floors,
    ground: sizes.ground,
    floor: sizes.height,
    eave,
    rise,
    pitch: plan.pitch,
    wall,
    brick,
    stone,
    trim,
    beams,
    style,
    windows,
    door,
    lantern,
    dormers,
    quoins,
    stoneGround: merchant && !brick && random() < 0.35,
    anchors: merchant && random() < 0.65,
    hoist,
    gableLights: kind !== 'eave' && random() < 0.35,
    crosses: timber && random() < 0.5,
    seed: Math.floor(random() * 1e9),
  };
}

/**
 * Plans a row of houses along a line of the square: as many houses as {@link HOUSES}.meanWidth
 * needs, each with a kind from the bag and a width from the range of its kind, scaled so that the
 * houses fill the row.
 *
 * @param start The foot of the left end of the row, seen from the square.
 * @param out The unit direction out of the row toward the square.
 * @param length The length of the row.
 * @param random The random source.
 * @param plan The plan of the rows: the paints, which the houses take in turn, and the bag of
 *   the kinds.
 * @returns The houses.
 */
export function planRow(
  start: Vec3,
  out: Vec3,
  length: number,
  random: () => number,
  plan: RowPlan,
): House[] {
  const along: Vec3 = [out[2], 0, -out[0]];
  const count = Math.max(1, Math.ceil(length / HOUSES.meanWidth));
  const kinds: HouseKind[] = [];
  for (let k = 0; k < count; k++) {
    kinds.push(pickKind(plan, kinds[k - 1] ?? null, random));
  }
  const widths = kinds.map((kind) => {
    const [low, high] = HOUSES.kinds[kind].width;
    return low + (high - low) * random();
  });
  const scale = length / widths.reduce((sum, width) => sum + width, 0);
  const houses: House[] = [];
  let u = 0;
  for (const [k, kind] of kinds.entries()) {
    const width = widths[k]! * scale;
    const origin: Vec3 = [start[0] + along[0] * u, start[1], start[2] + along[2] * u];
    const paint = HOUSE_COLORS.plaster[plan.paint % HOUSE_COLORS.plaster.length]!;
    plan.paint += 1 + Math.floor(random() * 2);
    const brick = kind === 'stepped' && plan.stepped % 2 === 1;
    if (kind === 'stepped') {
      plan.stepped += 1;
    }
    houses.push(planHouse(facadeOf(origin, out), kind, width, paint, brick, random));
    u += width;
  }
  return houses;
}

/**
 * Gives the distance of a floor of a house out of the line of its facade: a jettied floor of a
 * half-timbered house stands out over the floor below it.
 *
 * @param house The house.
 * @param level The floor, or the number of floors for the gable.
 * @returns The distance.
 */
function jettyOf(house: House, level: number): number {
  return house.kind === 'timber' ? Math.min(level, house.floors) * HOUSES.jetty : 0;
}

/**
 * Gives the frame of the facade of a floor of a house.
 *
 * @param house The house.
 * @param level The floor, or the number of floors for the gable.
 * @returns The frame.
 */
function floorFacade(house: House, level: number): Facade {
  const d = jettyOf(house, level);
  return d === 0 ? house.facade : facadeOf(onFacade(house.facade, 0, 0, d), house.facade.out);
}

/**
 * Gives the window of a dormer of a house with its eave to the square, with its sill on the
 * front wall of the dormer.
 *
 * @param house The house.
 * @param w The window of the plan.
 * @returns The frame of the front of the dormer, and the window on it.
 */
function dormerWindow(house: House, w: HouseWindow): [Facade, WindowPlan] {
  const dormer = dormerOf(house);
  const f = facadeOf(onFacade(house.facade, 0, 0, dormer.front), house.facade.out);
  return [f, { ...w.plan, v: dormer.bottom + 0.32 }];
}

/** The sizes of a dormer: its front, the foot of its front wall, and the top of its walls. */
interface Dormer {
  /** The distance of the front wall out of the facade: below 0, behind it. */
  readonly front: number;
  /** The height of the foot of the front wall. */
  readonly bottom: number;
  /** The height of the top of the walls. */
  readonly top: number;
}

/**
 * Gives the sizes of the dormers of a house with its eave to the square.
 *
 * @param house The house.
 * @returns The sizes.
 */
function dormerOf(house: House): Dormer {
  const front = -0.6;
  const bottom = roofHeight(house, front) - 0.12;
  return { front, bottom, top: bottom + 1.3 };
}

/**
 * Gives the height of the front roof of a house with its eave to the square at a distance out of
 * its facade.
 *
 * @param house The house.
 * @param d The distance out of the facade.
 * @returns The height of the roof.
 */
function roofHeight(house: House, d: number): number {
  return house.eave + 0.02 + (0.45 - d) * Math.tan(house.pitch);
}

/**
 * Gives the lights that the houses add to the bake: the glow of each lit window, of each
 * fanlight, and of each wall lantern on the walls and on the snow in front of them.
 *
 * @param houses The houses.
 * @returns The lights.
 */
export function houseLights(houses: readonly House[]): BakeLight[] {
  const lights: BakeLight[] = [];
  for (const house of houses) {
    for (const w of house.windows) {
      if (house.kind === 'eave' && w.level === house.floors) {
        const [f, plan] = dormerWindow(house, w);
        lights.push(...windowLights(f, plan));
      } else {
        lights.push(...windowLights(floorFacade(house, w.level), w.plan));
      }
    }
    lights.push(...doorLights(house.facade, house.door));
    if (house.lantern !== null) {
      lights.push(lanternLight(house.facade, house.lantern));
    }
  }
  return lights;
}

/**
 * Adds a roof plane cut into cells, under the shader of the tiles and the snow: the color of each
 * corner holds the light alone.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param corners The corners, counterclockwise from above.
 */
function roofPlane(list: Triangles, bake: Bake, corners: readonly [Vec3, Vec3, Vec3, Vec3]): void {
  list.withSurface(SURFACES.roof, () => grid(list, bake, facingUp(corners), [1, 1, 1], 0.9));
}

/**
 * Gives the corners of a quad in the order that faces up, so that the bake lights its top and the
 * shader of the roof sees its front from above.
 *
 * @param corners The four corners.
 * @returns The corners, reversed when they face down.
 */
function facingUp(corners: readonly [Vec3, Vec3, Vec3, Vec3]): [Vec3, Vec3, Vec3, Vec3] {
  const [p, q, r, s] = corners;
  return normalOf(p, q, r)[1] < 0 ? [s, r, q, p] : [p, q, r, s];
}

/**
 * Adds the snow on a ridge: a low crest over the line from one end to the other.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param a The first end of the ridge.
 * @param b The second end of the ridge.
 * @param side The unit direction across the ridge, on the floor.
 */
function ridgeSnow(list: Triangles, bake: Bake, a: Vec3, b: Vec3, side: Vec3): void {
  const snow = FACADE_COLORS.snow;
  const offset = (p: Vec3, s: number, h: number): Vec3 => [
    p[0] + side[0] * s,
    p[1] + h,
    p[2] + side[2] * s,
  ];
  grid(
    list,
    bake,
    facingUp([
      offset(a, -0.2, -0.1),
      offset(b, -0.2, -0.1),
      offset(b, 0, 0.07),
      offset(a, 0, 0.07),
    ]),
    snow,
    1.2,
  );
  grid(
    list,
    bake,
    facingUp([offset(a, 0, 0.07), offset(b, 0, 0.07), offset(b, 0.2, -0.1), offset(a, 0.2, -0.1)]),
    snow,
    1.2,
  );
}

/**
 * Adds a chimney of brick with a cap of stone under snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the facade of the house.
 * @param u The middle of the chimney along the facade.
 * @param d The middle of the chimney in the depth of the house.
 * @param foot The height of the roof at the chimney.
 * @param top The height of the top of the chimney.
 * @param stone The color of the cap.
 */
function addChimney(
  list: Triangles,
  bake: Bake,
  f: Facade,
  u: number,
  d: number,
  foot: number,
  top: number,
  stone: Rgb,
): void {
  const s = 0.3;
  list.withSurface(SURFACES.brick, () => {
    block(list, bake, f, [u - s, foot - 0.6, u + s, top], [d - s, d + s], HOUSE_COLORS.chimney);
    panel(list, bake, f, [u - s, foot - 0.6, u + s, top], d - s, HOUSE_COLORS.chimney, true);
  });
  block(
    list,
    bake,
    f,
    [u - s - 0.07, top, u + s + 0.07, top + 0.1],
    [d - s - 0.07, d + s + 0.07],
    stone,
  );
  panel(list, bake, f, [u - s - 0.07, top, u + s + 0.07, top + 0.1], d - s - 0.07, stone, true);
  snowLedge(
    list,
    bake,
    f,
    u - s - 0.07,
    u + s + 0.07,
    top + 0.1,
    [d - s - 0.07, d + s + 0.07],
    0.09,
  );
}

/**
 * Adds one house: its facade by its kind, its side walls, its roof of tiles under snow with a
 * chimney, its windows, its door with a wreath, its wall lantern, and its details.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 * @param bulbs The bulbs of the scene, which take the candle arches, the lanterns, and the
 *   strings of the gables.
 * @returns The top of the chimney, for its smoke.
 */
export function addHouse(list: Triangles, bake: Bake, house: House, bulbs: Bulb[]): Vec3 {
  const random = randomOf(house.seed);
  const f = house.facade;
  const { width: w, depth, eave, rise } = house;
  const wallSurface = house.brick ? SURFACES.brick : SURFACES.plaster;

  // The facade walls of the floors, the plinth, and the side walls.
  if (house.kind === 'timber') {
    addTimberFloors(list, bake, house);
  } else {
    list.surface = wallSurface;
    if (house.stoneGround) {
      list.withSurface(SURFACES.stone, () =>
        panel(list, bake, f, [0, 0, w, house.ground], 0, mix(house.stone, [0, 0, 0], 0.1)),
      );
      panel(list, bake, f, [0, house.ground, w, eave], 0, house.wall);
    } else {
      panel(list, bake, f, [0, 0, w, eave], 0, house.wall);
    }
    list.withSurface(SURFACES.stone, () =>
      block(list, bake, f, [0, -0.3, w, 0.42], [0, 0.07], mix(house.stone, [0, 0, 0], 0.25)),
    );
  }
  const sideTop = house.kind === 'timber' ? eave : eave;
  const shade = mix(
    house.brick ? house.wall : mix(house.wall, HOUSE_COLORS.trim, 0.15),
    [0, 0, 0],
    0.2,
  );
  list.surface = house.brick ? SURFACES.brick : SURFACES.plaster;
  for (const g of [
    facadeOf(onFacade(f, 0, 0, -depth), [-f.along[0], 0, -f.along[2]]),
    facadeOf(onFacade(f, w, 0, 0), f.along),
  ]) {
    panel(list, bake, g, [0, 0, depth, sideTop], 0, shade);
    if (house.kind === 'eave') {
      outlinePanel(list, bake, g, depth / 2, [[eave, eave + rise, depth / 2 + 0.45, 0]], 0, shade);
    }
  }

  // The gable or the eave of the facade, and the roof.
  let chimney: Vec3;
  if (house.kind === 'eave') {
    chimney = addEaveRoof(list, bake, house, random);
  } else {
    addGable(list, bake, house, bulbs, random);
    chimney = addGableRoof(list, bake, house);
  }

  // The details of a merchant facade: string courses, corner stones, and wall anchors.
  if (house.kind !== 'timber') {
    if (house.kind !== 'stepped' || house.stoneGround) {
      addStringCourse(list, bake, f, w, house.ground, house.trim);
    }
    if (house.quoins) {
      addQuoins(
        list,
        bake,
        f,
        w,
        0.42,
        eave - (house.kind === 'baroque' ? 0.25 : 0.05),
        house.kind === 'baroque' ? house.stone : house.trim,
        random,
      );
    }
    if (house.anchors) {
      // An anchor at each end and one between the middle windows, at the beam of each upper floor.
      const end = house.quoins ? 0.78 : 0.35;
      for (let level = 1; level < house.floors; level++) {
        const v = house.ground + (level - 1) * house.floor + 0.32;
        const places = [end, w - end];
        const axes = house.windows
          .filter((x) => x.level === level)
          .map((x) => x.plan.u)
          .toSorted((a, b) => a - b);
        const middle = Math.floor((axes.length - 2) / 2);
        if (axes.length >= 3) {
          places.push((axes[middle]! + axes[middle + 1]!) / 2);
        }
        for (const u of places) {
          addAnchor(list, bake, f, u, v);
        }
      }
    }
  }

  // The windows, the door, and the wall lantern.
  for (const window of house.windows) {
    const style: WindowStyle = {
      ...house.style,
      hood: window.hood,
      shutters: window.level < house.floors ? house.style.shutters : null,
    };
    if (house.kind === 'eave' && window.level === house.floors) {
      const [g, plan] = dormerWindow(house, window);
      addWindow(list, bake, g, plan, { ...style, surround: null }, bulbs, random);
    } else {
      addWindow(list, bake, floorFacade(house, window.level), window.plan, style, bulbs, random);
    }
  }
  addDoor(list, bake, f, house.door, house.kind === 'timber' ? house.beams : house.stone, random);
  if (house.lantern !== null) {
    addWallLantern(list, bake, f, house.lantern, bulbs, random);
  }
  return chimney;
}

/**
 * Adds the floors of a half-timbered house: the plaster between the beams, the sill beams, the
 * plates, the posts beside the windows, the rails at the sills and the lintels of the windows,
 * the braces in the closed bays, the jetties with the ends of their joists, and the stone plinth.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 */
function addTimberFloors(list: Triangles, bake: Bake, house: House): void {
  const { width: w, beams } = house;
  const beam = 0.15;
  list.withSurface(SURFACES.stone, () =>
    block(
      list,
      bake,
      house.facade,
      [0, -0.3, w, 0.38],
      [0, 0.06],
      mix(house.stone, [0, 0, 0], 0.3),
    ),
  );
  for (let level = 0; level < house.floors; level++) {
    const f = floorFacade(house, level);
    const v0 = level === 0 ? 0.38 : house.ground + (level - 1) * house.floor;
    const v1 = level === house.floors - 1 ? house.eave : house.ground + level * house.floor;
    list.withSurface(SURFACES.plaster, () => panel(list, bake, f, [0, v0, w, v1], 0, house.wall));
    list.surface = SURFACES.plain;
    const d: readonly [number, number] = [0, 0.045];
    block(list, bake, f, [0, v0, w, v0 + beam + 0.03], d, beams);
    block(list, bake, f, [0, v1 - beam, w, v1], d, beams);

    // The openings of the floor: its windows, and the door on the ground floor.
    const openings: [number, number][] = [];
    const windows = house.windows.filter((x) => x.level === level).map((x) => x.plan);
    for (const x of windows) {
      openings.push([x.u - x.width / 2, x.u + x.width / 2]);
    }
    if (level === 0) {
      openings.push([house.door.u - 0.52, house.door.u + 0.52]);
    }
    const posts = [0, w - beam, ...openings.flatMap(([l, r]) => [l - beam, r])].toSorted(
      (a, b) => a - b,
    );
    // A post in each wide bay, so that no bay is wider than about 1.2 m.
    const filled: number[] = [];
    for (const [k, p] of posts.entries()) {
      filled.push(p);
      const next = posts[k + 1];
      if (next !== undefined) {
        const gap = next - (p + beam);
        const extra = Math.floor(gap / 1.2);
        for (let i = 1; i <= extra; i++) {
          filled.push(p + beam + (gap * i) / (extra + 1) - beam / 2);
        }
      }
    }
    for (const p of filled) {
      block(list, bake, f, [p, v0 + beam, p + beam, v1 - beam], d, beams);
    }

    // The rails under the sills and over the lintels of the windows, across the floor.
    const sample = windows[0];
    const sill = sample ? sample.v - 0.14 : v0 + 0.75;
    const lintel = sample ? sample.v + sample.height + 0.09 : v1 - 0.45;
    const spans: (readonly [number, number])[] =
      level === 0
        ? [
            [0, house.door.u - 0.52],
            [house.door.u + 0.52, w],
          ]
        : [[0, w]];
    for (const y of [sill, lintel]) {
      for (const [a, b] of spans) {
        if (b - a > 0.05) {
          block(list, bake, f, [a, y - 0.07, b, y + 0.07], [0, 0.04], beams);
        }
      }
    }

    // A brace in each closed bay, and crosses under the windows on some houses.
    const ordered = filled.toSorted((a, b) => a - b);
    for (let k = 0; k + 1 < ordered.length; k++) {
      const a = ordered[k]! + beam;
      const b = ordered[k + 1]!;
      if (b - a < 0.45) {
        continue;
      }
      const open = openings.some(([l, r]) => l < b - 0.05 && r > a + 0.05);
      if (open) {
        if (house.crosses && windows.some((x) => x.u > a && x.u < b)) {
          const top = sill - 0.07;
          const bottom = v0 + beam + 0.03;
          if (top - bottom > 0.3) {
            bar(list, bake, f, [a, bottom], [b, top], 0.11, 0.03, beams);
            bar(list, bake, f, [b, bottom], [a, top], 0.11, 0.03, beams);
          }
        }
        continue;
      }
      const toLeft = (a + b) / 2 > w / 2;
      const bottom = v0 + beam + 0.03;
      const top = v1 - beam;
      if (toLeft) {
        bar(list, bake, f, [a, top], [b, bottom], 0.15, 0.03, beams);
      } else {
        bar(list, bake, f, [a, bottom], [b, top], 0.15, 0.03, beams);
      }
    }

    // The jetty under an upper floor: the soffit, and the ends of the joists.
    if (level > 0) {
      const below = jettyOf(house, level - 1);
      const here = jettyOf(house, level);
      const base = house.facade;
      grid(
        list,
        bake,
        [
          onFacade(base, 0, v0, here),
          onFacade(base, 0, v0, below),
          onFacade(base, w, v0, below),
          onFacade(base, w, v0, here),
        ],
        mix(beams, [0, 0, 0], 0.3),
      );
      for (let u = 0.25; u < w - 0.1; u += 0.55) {
        block(list, bake, base, [u - 0.07, v0 - 0.15, u + 0.07, v0], [below, here + 0.03], beams);
      }
    }
  }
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
export function addSteppedGable(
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
 * Adds the gable of a house: a stepped gable with copings under snow and blind niches on brick, a
 * curved baroque gable with a cornice, scrolls, and a pediment, or a half-timbered gable. A gable
 * can have a hoist beam with a loading hatch, and a string of bulbs along its outline.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
function addGable(
  list: Triangles,
  bake: Bake,
  house: House,
  bulbs: Bulb[],
  random: () => number,
): void {
  const { width: w, eave: e, rise: r } = house;
  const c = w / 2;
  const f = floorFacade(house, house.floors);
  const wallSurface = house.brick ? SURFACES.brick : SURFACES.plaster;
  const lights: [number, number][] = [];
  if (house.kind === 'stepped') {
    const bands = addSteppedGable(
      list,
      bake,
      f,
      [c, w, e, r],
      house.wall,
      house.stone,
      wallSurface,
    );
    for (const [i, [, v1, half]] of bands.entries()) {
      const next = bands[i + 1];
      const inner = next ? next[2] : 0;
      lights.push([c - half, v1 + 0.02]);
      if (next) {
        lights.push([c - inner, v1 + 0.02]);
      }
      // A blind niche in each column of a brick gable, white with a pointed top.
      if (house.brick) {
        const columns: number[] = next ? [c - (half + inner) / 2, c + (half + inner) / 2] : [c];
        const nw = next ? (half - inner) * 0.36 : half * 0.5;
        for (const x of columns) {
          const top = v1 - 0.3;
          const bottom = e + 0.35;
          const busy = house.windows.some(
            (win) =>
              win.level === house.floors &&
              Math.abs(win.plan.u - x) < win.plan.width / 2 + nw + 0.05 &&
              win.plan.v < top &&
              win.plan.v + win.plan.height > bottom,
          );
          if (top - bottom < 0.6 || busy) {
            continue;
          }
          list.withSurface(SURFACES.plaster, () => {
            panel(list, bake, f, [x - nw, bottom, x + nw, top - nw], 0.012, HOUSE_COLORS.whitewash);
            list.smooth(
              bake,
              onFacade(f, x - nw, top - nw, 0.012),
              onFacade(f, x + nw, top - nw, 0.012),
              onFacade(f, x, top, 0.012),
              HOUSE_COLORS.whitewash,
            );
          });
        }
      }
    }
  } else if (house.kind === 'baroque') {
    // The cornice under the gable.
    list.surface = SURFACES.plain;
    block(list, bake, f, [-0.06, e - 0.34, w + 0.06, e - 0.18], [0, 0.14], house.trim);
    block(list, bake, f, [-0.1, e - 0.18, w + 0.1, e], [0, 0.26], house.trim);
    snowLedge(list, bake, f, -0.1, w + 0.1, e, [0, 0.26], 0.08);
    const bands = baroqueBands(w, e, r);
    list.withSurface(wallSurface, () => outlinePanel(list, bake, f, c, bands, 0, house.wall));
    // A band of trim along the outline, with snow on its gentle parts, and the edge back to the roof.
    for (const [v0, v1, w0, w1] of bands.slice(1)) {
      for (const sign of [-1, 1]) {
        const a: [number, number] = [c + sign * w0, v0];
        const b: [number, number] = [c + sign * w1, v1];
        bar(
          list,
          bake,
          f,
          [a[0] - sign * 0.07, a[1]],
          [b[0] - sign * 0.07, b[1]],
          0.15,
          0.03,
          house.trim,
        );
        const slope = Math.abs(v1 - v0) / Math.max(1e-3, Math.abs(w1 - w0));
        const top =
          slope < 1.6 ? mix(FACADE_COLORS.snow, house.trim, 0.2) : mix(house.trim, [0, 0, 0], 0.2);
        const p = (x: [number, number], d: number): Vec3 =>
          onFacade(f, x[0], x[1] + (slope < 1.6 ? 0.04 : 0), d);
        if (sign < 0) {
          quad(list, bake, p(a, -0.32), p(a, 0.05), p(b, 0.05), p(b, -0.32), top);
        } else {
          quad(list, bake, p(a, 0.05), p(a, -0.32), p(b, -0.32), p(b, 0.05), top);
        }
        lights.push([c + sign * w0, v0 + 0.03]);
      }
    }
    // The scrolls at the foot of the shoulders: discs of trim.
    for (const sign of [-1, 1]) {
      const x = c + sign * (w / 2 - 0.32);
      const middle = onFacade(f, x, e + 0.32, 0.06);
      for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI * 2;
        const a1 = ((k + 1) / 10) * Math.PI * 2;
        list.smooth(
          bake,
          middle,
          onFacade(f, x + Math.cos(a0) * 0.2, e + 0.32 + Math.sin(a0) * 0.2, 0.04),
          onFacade(f, x + Math.cos(a1) * 0.2, e + 0.32 + Math.sin(a1) * 0.2, 0.04),
          house.trim,
        );
      }
    }
    // The pediment on the attic: a cornice, a low triangle with snow on its slopes, and a ball.
    const attic = 0.22 * w;
    const top = e + r + 0.4;
    block(
      list,
      bake,
      f,
      [c - attic - 0.1, top, c + attic + 0.1, top + 0.14],
      [-0.34, 0.12],
      house.trim,
    );
    const peak = top + 0.14 + 0.62;
    const left = onFacade(f, c - attic - 0.04, top + 0.14, 0.04);
    const right = onFacade(f, c + attic + 0.04, top + 0.14, 0.04);
    const apex = onFacade(f, c, peak, 0.04);
    list.withSurface(wallSurface, () => list.smooth(bake, left, right, apex, house.wall));
    const backLeft = onFacade(f, c - attic - 0.04, top + 0.14, -0.34);
    const backRight = onFacade(f, c + attic + 0.04, top + 0.14, -0.34);
    const backApex = onFacade(f, c, peak, -0.34);
    const snow = FACADE_COLORS.snow;
    quad(list, bake, left, apex, backApex, backLeft, snow);
    quad(list, bake, apex, right, backRight, backApex, snow);
    bar(list, bake, f, [c - attic, top + 0.2], [c, peak - 0.05], 0.1, 0.05, house.trim);
    bar(list, bake, f, [c, peak - 0.05], [c + attic, top + 0.2], 0.1, 0.05, house.trim);
    block(list, bake, f, [c - 0.07, peak - 0.02, c + 0.07, peak + 0.14], [-0.07, 0.07], house.trim);
    const ball = onFacade(f, c, peak + 0.26, 0);
    list.withSurface(SURFACES.plain, () => {
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI * 2;
        const a1 = ((k + 1) / 8) * Math.PI * 2;
        list.smooth(
          bake,
          ball,
          onFacade(f, c + Math.cos(a0) * 0.13, peak + 0.26 + Math.sin(a0) * 0.13, 0.02),
          onFacade(f, c + Math.cos(a1) * 0.13, peak + 0.26 + Math.sin(a1) * 0.13, 0.02),
          house.trim,
        );
      }
    });
    lights.push([c - attic - 0.1, top + 0.16], [c, peak + 0.05]);
  } else {
    // The half-timbered gable: the plaster, the beams along its foot and its two edges, a collar
    // beam, a king post, and braces.
    const beams = house.beams;
    list.withSurface(SURFACES.plaster, () =>
      outlinePanel(list, bake, f, c, [[e, e + r, w / 2, 0]], 0, house.wall),
    );
    list.surface = SURFACES.plain;
    block(list, bake, f, [0, e, w, e + 0.18], [0, 0.045], beams);
    const slope = r / (w / 2);
    bar(list, bake, f, [0.12, e + 0.1], [c, e + r - 0.12], 0.2, 0.035, beams);
    bar(list, bake, f, [c, e + r - 0.12], [w - 0.12, e + 0.1], 0.2, 0.035, beams);
    const collar = e + 1.85;
    const collarHalf = (w / 2) * (1 - (collar - e) / r) - 0.05;
    const gableRows = house.windows.filter((x) => x.level === house.floors);
    if (collarHalf > 0.4) {
      block(
        list,
        bake,
        f,
        [c - collarHalf, collar - 0.08, c + collarHalf, collar + 0.08],
        [0, 0.04],
        beams,
      );
    }
    const kingFree = !gableRows.some((x) => Math.abs(x.plan.u - c) < x.plan.width / 2 + 0.12);
    if (kingFree) {
      block(list, bake, f, [c - 0.08, e + 0.18, c + 0.08, e + r - 0.3], [0, 0.04], beams);
    }
    for (const sign of [-1, 1]) {
      const x = c + sign * w * 0.27;
      const top = e + (w / 2 - Math.abs(x - c)) * slope - 0.15;
      const free = !gableRows.some((g) => Math.abs(g.plan.u - x) < g.plan.width / 2 + 0.12);
      if (free && top - e > 0.6) {
        block(list, bake, f, [x - 0.08, e + 0.18, x + 0.08, top], [0, 0.04], beams);
        const outer = c + sign * (w / 2 - 0.35);
        bar(list, bake, f, [outer, e + 0.2], [x, Math.min(top, e + 1.2)], 0.12, 0.03, beams);
      }
    }
    // A post at each side of each window of the gable.
    for (const g of gableRows) {
      const { u, v, width, height } = g.plan;
      for (const x of [u - width / 2 - 0.15, u + width / 2]) {
        block(list, bake, f, [x, v - 0.08, x + 0.15, v + height + 0.1], [0, 0.04], beams);
      }
    }
    // The bulbs of a half-timbered gable hang under the edges of the roof over the gable.
    lights.push([-0.2, e + 0.1 - 0.2 * Math.tan(house.pitch)], [c, e + r + 0.1]);
  }

  // The hoist beam high in the gable, with its hook, and the loading hatch under it.
  if (house.hoist) {
    list.surface = SURFACES.plain;
    const beamTop = house.kind === 'stepped' ? e + r + 0.1 : e + r + 0.15;
    block(list, bake, f, [c - 0.1, beamTop - 0.2, c + 0.1, beamTop], [0, 0.85], house.beams);
    snowLedge(list, bake, f, c - 0.1, c + 0.1, beamTop, [0, 0.85], 0.06);
    block(
      list,
      bake,
      f,
      [c - 0.015, beamTop - 0.48, c + 0.015, beamTop - 0.2],
      [0.74, 0.77],
      FACADE_COLORS.iron,
    );
    const hatchTop = beamTop - 0.45;
    const hatch: readonly [number, number, number, number] = [
      c - 0.4,
      hatchTop - 1.05,
      c + 0.4,
      hatchTop,
    ];
    block(
      list,
      bake,
      f,
      [hatch[0] - 0.08, hatch[1] - 0.08, hatch[2] + 0.08, hatch[3] + 0.08],
      [0, 0.05],
      house.brick ? HOUSE_COLORS.whitewash : house.trim,
    );
    list.withSurface(SURFACES.planks, () => panel(list, bake, f, hatch, 0.06, [0.2, 0.1, 0.05]));
    panel(list, bake, f, [c - 0.012, hatch[1], c + 0.012, hatch[3]], 0.07, [0.005, 0.005, 0.005]);
    snowLedge(list, bake, f, hatch[0] - 0.08, hatch[2] + 0.08, hatch[1] - 0.08, [0, 0.12], 0.05);
  }

  // A string of warm bulbs along the outline of the gable.
  if (house.gableLights) {
    const out = house.kind === 'timber' ? 0.5 : 0.1;
    const drop = house.kind === 'timber' ? 0.3 : 0.08;
    const points = lights.toSorted((a, b) => a[1] - b[1]);
    const left = points.filter((p) => p[0] <= c + 1e-3);
    const path: [number, number][] = [
      ...left,
      ...left.toReversed().map(([u, v]): [number, number] => [2 * c - u, v]),
    ];
    for (let k = 0; k + 1 < path.length; k++) {
      const [u0, v0] = path[k]!;
      const [u1, v1] = path[k + 1]!;
      const steps = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / 0.3));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        bulbs.push({
          at: onFacade(f, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t - drop, out),
          color: [5.5, 3.6, 1.6],
          size: 0.17,
          phase: random() * Math.PI * 2,
        });
      }
    }
  }
}

/**
 * Adds the roof of a gable house: two planes of tiles under snow from behind the gable, or from
 * over the gable of a half-timbered house with its bargeboards, to the back, a snow crest on the
 * ridge, the back gable, and a chimney.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 * @returns The top of the chimney.
 */
function addGableRoof(list: Triangles, bake: Bake, house: House): Vec3 {
  const f = house.facade;
  const { width: w, depth, eave: e, rise: r } = house;
  const c = w / 2;
  const timber = house.kind === 'timber';
  const over = 0.28;
  const slope = Math.tan(house.pitch);
  const front = timber ? jettyOf(house, house.floors) + 0.45 : -0.32;
  const back = -depth - 0.3;
  const ridge = e + r + (timber ? 0.1 : -0.05);
  const low = e - over * slope + (timber ? 0.1 : -0.05);
  const p = (u: number, v: number, d: number): Vec3 => onFacade(f, u, v, d);
  roofPlane(list, bake, [
    p(-over, low, front),
    p(c, ridge, front),
    p(c, ridge, back),
    p(-over, low, back),
  ]);
  roofPlane(list, bake, [
    p(c, ridge, front),
    p(w + over, low, front),
    p(w + over, low, back),
    p(c, ridge, back),
  ]);
  list.surface = SURFACES.plain;
  ridgeSnow(list, bake, p(c, ridge, front + 0.05), p(c, ridge, back), f.along);
  // The snow on the side eaves.
  for (const u of [-over, w + over]) {
    const lip = mix(FACADE_COLORS.snow, [0, 0, 0], 0.05);
    grid(
      list,
      bake,
      u < 0
        ? [
            p(u, low - 0.12, back),
            p(u, low - 0.12, front),
            p(u, low + 0.04, front),
            p(u, low + 0.04, back),
          ]
        : [
            p(u, low - 0.12, front),
            p(u, low - 0.12, back),
            p(u, low + 0.04, back),
            p(u, low + 0.04, front),
          ],
      lip,
      1.2,
    );
  }
  // The back gable, plain.
  const backWall = facadeOf(onFacade(f, w, 0, -depth), [-f.out[0], 0, -f.out[2]]);
  list.withSurface(SURFACES.plaster, () =>
    outlinePanel(
      list,
      bake,
      backWall,
      c,
      [[e, e + r, w / 2, 0]],
      0,
      mix(house.wall, [0, 0, 0], 0.3),
    ),
  );
  if (timber) {
    // The bargeboards under the two edges of the roof over the gable, and crossed ends above the
    // ridge, as on old Nordic gables.
    const beams = house.beams;
    const g = facadeOf(onFacade(f, 0, 0, front + 0.01), f.out);
    bar(list, bake, g, [-over, low - 0.14], [c, ridge - 0.14], 0.26, 0, beams);
    bar(list, bake, g, [c, ridge - 0.14], [w + over, low - 0.14], 0.26, 0, beams);
    bar(list, bake, g, [c - 0.45, ridge + 0.38], [c + 0.12, ridge - 0.12], 0.12, 0.01, beams);
    bar(list, bake, g, [c - 0.12, ridge - 0.12], [c + 0.45, ridge + 0.38], 0.12, 0.01, beams);
    addIcicles(list, g, -over, -over + 0.5, low - 0.25, 0, randomOf(house.seed + 1));
  }
  const cu = c + (house.seed % 2 === 0 ? -1 : 1) * w * 0.12;
  const cd = -depth * (0.35 + ((house.seed >> 3) % 10) * 0.03);
  const foot = ridge - Math.abs(cu - c) * slope;
  const top = ridge + 0.9;
  addChimney(list, bake, f, cu, cd, foot, top, house.stone);
  return onFacade(f, cu, top + 0.25, cd);
}

/**
 * Adds the front of a house with its eave to the square: a cornice under snow with icicles, a
 * steep roof of tiles under snow from the cornice to the ridge and down to the back, dormers with
 * lit windows, a snow crest on the ridge, and a chimney.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The house.
 * @param random The random source.
 * @returns The top of the chimney.
 */
function addEaveRoof(list: Triangles, bake: Bake, house: House, random: () => number): Vec3 {
  const f = house.facade;
  const { width: w, depth, eave: e, rise: r } = house;
  const over = 0.2;
  const slope = Math.tan(house.pitch);
  const p = (u: number, v: number, d: number): Vec3 => onFacade(f, u, v, d);
  list.surface = SURFACES.plain;
  block(list, bake, f, [-0.06, e - 0.42, w + 0.06, e - 0.26], [0, 0.14], house.trim);
  block(list, bake, f, [-0.12, e - 0.26, w + 0.12, e + 0.02], [0, 0.4], house.trim);
  const ridge = e + 0.02 + r;
  const frontLow = 0.45;
  roofPlane(list, bake, [
    p(-over, e + 0.02, frontLow),
    p(w + over, e + 0.02, frontLow),
    p(w + over, ridge, -depth / 2),
    p(-over, ridge, -depth / 2),
  ]);
  roofPlane(list, bake, [
    p(-over, ridge, -depth / 2),
    p(w + over, ridge, -depth / 2),
    p(w + over, e + 0.02, -depth - 0.3),
    p(-over, e + 0.02, -depth - 0.3),
  ]);
  ridgeSnow(list, bake, p(-over, ridge, -depth / 2), p(w + over, ridge, -depth / 2), f.out);
  // The thick edge of the snow over the cornice, and the icicles under it.
  grid(
    list,
    bake,
    [
      p(-over, e - 0.1, frontLow + 0.01),
      p(w + over, e - 0.1, frontLow + 0.01),
      p(w + over, e + 0.08, frontLow + 0.01),
      p(-over, e + 0.08, frontLow + 0.01),
    ],
    FACADE_COLORS.snow,
    1.2,
  );
  addIcicles(list, f, -over, w + over, e - 0.09, frontLow + 0.01, random);

  // The dormers: a front wall with the window, a small gable, two cheeks, and a small roof.
  const dormer = dormerOf(house);
  const half = 0.68;
  const peak = dormer.top + 0.62;
  const back = (v: number): number => 0.45 - (v - e - 0.02) / slope;
  for (const u of house.dormers) {
    const g = facadeOf(onFacade(f, 0, 0, dormer.front), f.out);
    list.withSurface(SURFACES.plaster, () => {
      panel(list, bake, g, [u - half, dormer.bottom, u + half, dormer.top], 0, house.wall);
      outlinePanel(list, bake, g, u, [[dormer.top, peak, half, 0]], 0, house.wall);
      for (const sign of [-1, 1]) {
        const x = u + sign * half;
        const corners: Vec3[] = [
          p(x, dormer.bottom, dormer.front),
          p(x, dormer.top, dormer.front),
          p(x, dormer.top, back(dormer.top)),
        ];
        if (sign > 0) {
          list.smooth(bake, corners[0]!, corners[2]!, corners[1]!, mix(house.wall, [0, 0, 0], 0.2));
        } else {
          list.smooth(bake, corners[0]!, corners[1]!, corners[2]!, mix(house.wall, [0, 0, 0], 0.2));
        }
      }
    });
    const eaveBack = back(dormer.top - 0.06);
    const ridgeBack = back(peak + 0.06);
    const out = dormer.front + 0.22;
    roofPlane(list, bake, [
      p(u - half - 0.14, dormer.top - 0.06, out),
      p(u, peak + 0.06, out),
      p(u, peak + 0.06, ridgeBack),
      p(u - half - 0.14, dormer.top - 0.06, eaveBack),
    ]);
    roofPlane(list, bake, [
      p(u, peak + 0.06, out),
      p(u + half + 0.14, dormer.top - 0.06, out),
      p(u + half + 0.14, dormer.top - 0.06, eaveBack),
      p(u, peak + 0.06, ridgeBack),
    ]);
    list.surface = SURFACES.plain;
    ridgeSnow(list, bake, p(u, peak + 0.06, out), p(u, peak + 0.06, ridgeBack), f.along);
    bar(
      list,
      bake,
      facadeOf(onFacade(f, 0, 0, out + 0.005), f.out),
      [u - half - 0.14, dormer.top - 0.1],
      [u, peak + 0.02],
      0.12,
      0,
      house.trim,
    );
    bar(
      list,
      bake,
      facadeOf(onFacade(f, 0, 0, out + 0.005), f.out),
      [u, peak + 0.02],
      [u + half + 0.14, dormer.top - 0.1],
      0.12,
      0,
      house.trim,
    );
  }

  const cu = w * (0.2 + 0.6 * random());
  const cd = -depth / 2;
  const top = ridge + 0.9;
  addChimney(list, bake, f, cu, cd, ridge, top, house.stone);
  return onFacade(f, cu, top + 0.25, cd);
}

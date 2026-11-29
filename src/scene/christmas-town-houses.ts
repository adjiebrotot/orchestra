import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import {
  FACADE,
  FACADE_COLORS,
  addArchedDoor,
  addFlowerBox,
  addRoundWindow,
  addWallLantern,
  addWindow,
  addWreath,
  archedDoorLights,
  bar,
  block,
  facadeOf,
  grid,
  lanternLight,
  onFacade,
  panel,
  polygonPanel,
  windowLights,
} from './christmas-town-facade.ts';
import type {
  ArchedDoor,
  Facade,
  FacadePoint,
  WindowPlan,
  WindowStyle,
} from './christmas-town-facade.ts';
import { SURFACES, mix, randomOf, towardHint } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Surface, Triangles } from './christmas-town-mesh.ts';
import {
  ROOFS,
  addChimney,
  addRoof,
  gableOutline,
  roofForm,
  roofTop,
} from './christmas-town-roofs.ts';
import type { ChimneyPlan, RoofForm, RoofLook } from './christmas-town-roofs.ts';

/**
 * The cottages of the town around the square (design 4.5, venues): low houses of one floor under
 * big, steep roofs with thick snow, as in a winter village of a fairy tale. The values are in
 * meters.
 */

/** One degree, in radians. */
const DEG = Math.PI / 180;

/**
 * The kind of a cottage: a half-timbered cottage, a cottage of whitewashed stone, or a timber
 * cottage of painted boards, each with its gable to the square, or a long cottage with its eave
 * to the square.
 */
export type HouseKind = 'timber' | 'stone' | 'log' | 'eave';

/** The ranges of the sizes of one kind of cottage. */
interface KindPlan {
  /** The smallest and the largest width of the facade. */
  readonly width: readonly [number, number];
  /** The smallest and the largest depth from the facade. */
  readonly depth: readonly [number, number];
  /** The lowest and the highest top of the walls under the eaves. */
  readonly wall: readonly [number, number];
  /** The lowest and the highest pitch of the roof, in radians. */
  readonly pitch: readonly [number, number];
}

/** The sizes of the cottages. */
export const HOUSES = {
  /**
   * The kinds. Each row takes the kinds from a shuffled bag of the four kinds, so that each kind
   * comes in turn and no two neighbors have one kind.
   */
  kinds: {
    timber: { width: [4, 4.7], depth: [6, 6.8], wall: [2.15, 2.4], pitch: [57 * DEG, 62 * DEG] },
    stone: { width: [4.3, 5], depth: [5.8, 6.6], wall: [2.05, 2.3], pitch: [53 * DEG, 58 * DEG] },
    log: { width: [3.9, 4.6], depth: [5.8, 6.6], wall: [2.2, 2.45], pitch: [55 * DEG, 60 * DEG] },
    eave: { width: [5.8, 6.8], depth: [5.4, 6], wall: [2.45, 2.6], pitch: [50 * DEG, 55 * DEG] },
  } satisfies Record<HouseKind, KindPlan>,
  /** How far the eaves reach out past the walls, and the verges past the gables. */
  eaves: [0.42, 0.55],
  verges: [0.34, 0.5],
  /** How much flatter the overhang of an eave is than the roof, so that the eaves sweep out. */
  kick: 16 * DEG,
  /** The share of the roofs with a sag in the middle of the ridge, and the depth of the sag. */
  sag: { share: 0.6, depth: [0.1, 0.24] },
  /**
   * How much lower one wall of every second stone cottage is, from the first, so that one side of
   * its roof sweeps down nearer to the ground: the least and the most.
   */
  catslide: [0.75, 1.05],
  /** How far a cottage reaches past its walls at each side, with its eaves and their snow. */
  reach: 0.74,
  /** The free space between the snow of two neighbors: the smallest and the largest. */
  clear: [0.15, 0.6],
  /** The step of a facade back from the line of its row (below 0) or out of it. */
  setback: [-0.6, 0.12],
  /** The largest turn of a cottage out of the line of its row. */
  turn: 2.5 * DEG,
  /** The share of the lit windows of the walls, and of the windows of the gables and the dormers. */
  litShare: 0.65,
  gableLitShare: 0.5,
  /** The height of the middle of a wall lantern beside a door. */
  lantern: 1.85,
  /** The round-topped doors: the width of the opening, and the height of the spring of its top. */
  door: { width: [0.92, 1.04], spring: [1.38, 1.48] },
  /** The windows of the walls: the width and the height of the opening, and the height of the sill. */
  window: { width: [0.62, 0.74], height: [0.82, 0.96], sill: [0.86, 0.96] },
  /** The share of the windows with a flower box under snow, and with a wreath. */
  flowerShare: 0.45,
  wreathShare: 0.22,
} as const;

/** The paints and the materials of the cottages, in linear values. */
export const HOUSE_COLORS = {
  /** Lime washes: cream, butter, pale ochre, salmon, rose, sage, and a gray blue. */
  plaster: [
    [0.62, 0.54, 0.38],
    [0.62, 0.5, 0.22],
    [0.55, 0.36, 0.14],
    [0.56, 0.3, 0.2],
    [0.52, 0.34, 0.3],
    [0.32, 0.38, 0.25],
    [0.34, 0.4, 0.46],
  ],
  /** The plaster between the beams of a half-timbered cottage. */
  infill: [
    [0.64, 0.58, 0.45],
    [0.62, 0.5, 0.3],
    [0.6, 0.42, 0.32],
    [0.66, 0.63, 0.56],
  ],
  /** Whitewashed stone. */
  stone: [
    [0.58, 0.56, 0.5],
    [0.52, 0.5, 0.45],
    [0.6, 0.55, 0.44],
  ],
  /** Painted boards: Falu red, dark brown, ochre, forest green, and deep blue. */
  boards: [
    [0.25, 0.035, 0.02],
    [0.11, 0.055, 0.03],
    [0.45, 0.28, 0.06],
    [0.04, 0.12, 0.06],
    [0.045, 0.07, 0.16],
  ],
  beams: [
    [0.035, 0.02, 0.013],
    [0.12, 0.03, 0.018],
    [0.02, 0.018, 0.02],
  ],
  /** Rough stone of the plinths and of the chimneys. */
  rough: [
    [0.3, 0.27, 0.23],
    [0.26, 0.25, 0.24],
    [0.33, 0.29, 0.24],
  ],
  frames: [
    [0.66, 0.64, 0.58],
    [0.025, 0.08, 0.04],
    [0.16, 0.03, 0.02],
  ],
  doors: [
    [0.12, 0.05, 0.02],
    [0.015, 0.06, 0.03],
    [0.16, 0.025, 0.015],
    [0.02, 0.04, 0.1],
    [0.2, 0.1, 0.04],
  ],
  shutters: [
    [0.02, 0.1, 0.05],
    [0.18, 0.03, 0.02],
    [0.06, 0.1, 0.15],
    [0.4, 0.25, 0.05],
  ],
  trim: [0.64, 0.62, 0.56],
  brick: [0.26, 0.07, 0.04],
} as const satisfies Record<string, Rgb | readonly Rgb[]>;

/** A wall of a cottage: its front, one of its two sides, or the front of a dormer. */
type WallSide = 'front' | 'left' | 'right' | 'dormer';

/** One window of a cottage. */
interface CottageWindow {
  /** The wall of the window. */
  readonly wall: WallSide;
  /** The index of the dormer of a window of a dormer, or 0. */
  readonly dormer: number;
  /** The place, the size, the light, and the decoration. A round window fills its box. */
  readonly plan: WindowPlan;
  /** True for a round window. */
  readonly round: boolean;
  /** True for a window with shutters. */
  readonly shutters: boolean;
  /** True for a window with a flower box under snow. */
  readonly flowers: boolean;
  /** True for a window with a wreath. */
  readonly wreath: boolean;
}

/** A dormer in the roof of a long cottage. */
interface Dormer {
  /** The middle along the facade. */
  readonly u: number;
  /** The half width of its front wall. */
  readonly half: number;
  /** The distance of its front wall behind the facade. */
  readonly back: number;
  /** The foot of its front wall, under the roof. */
  readonly bottom: number;
  /** The top of its walls. */
  readonly top: number;
  /** Its small roof. */
  readonly roof: RoofForm;
}

/** The plan of one cottage of the square. */
export interface House {
  /** The kind of the cottage. */
  readonly kind: HouseKind;
  /** The frame of the facade, with the step and the turn of the cottage out of its row. */
  readonly facade: Facade;
  /** The width of the facade. */
  readonly width: number;
  /** The depth of the cottage from its facade. */
  readonly depth: number;
  /** The roof. */
  readonly roof: RoofForm;
  /** The look of the parts of the roof. */
  readonly look: RoofLook;
  /** The paint of the walls, the infill, the stone, or the boards. */
  readonly wall: Rgb;
  /** The kind of surface of the walls. */
  readonly wallSurface: Surface;
  /** The rough stone of the plinth. */
  readonly base: Rgb;
  /** The paint of the trim: the corner boards, the bargeboards, and the frames of some doors. */
  readonly trim: Rgb;
  /** The color of the beams of a half-timbered cottage. */
  readonly beams: Rgb;
  /** The look of the windows, with no shutters. */
  readonly style: WindowStyle;
  /** The paint of the shutters and of the flower boxes. */
  readonly shutters: Rgb;
  /** The windows. */
  readonly windows: readonly CottageWindow[];
  /** The door. */
  readonly door: ArchedDoor;
  /** The small roof of the hood over the door, or null. */
  readonly hood: RoofForm | null;
  /** The place of the wall lantern along the facade, or null. */
  readonly lantern: number | null;
  /** The dormers of a long cottage. */
  readonly dormers: readonly Dormer[];
  /** The chimney. */
  readonly chimney: ChimneyPlan;
  /** True for a small lit heart cut in the top of the gable. */
  readonly heart: boolean;
  /** The seed of the random details of the cottage. */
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

/**
 * Picks a value in a range.
 *
 * @param range The smallest and the largest value.
 * @param random The random source.
 * @returns The value.
 */
function within(range: readonly [number, number], random: () => number): number {
  return range[0] + (range[1] - range[0]) * random();
}

/** The plan of the rows of a town: the next paint, and the kinds that are left in the bag. */
export interface RowPlan {
  /** The index of the next paint of {@link HOUSE_COLORS}. */
  paint: number;
  /** The kinds that are left in the bag. */
  kinds: HouseKind[];
  /** The number of stone cottages so far: every second one, from the first, has a lower wall. */
  stones: number;
}

/**
 * Picks the kind of the next cottage of a row from the bag of the kinds, with no two cottages of
 * a kind side by side. An empty bag takes the four kinds again, in a random order.
 *
 * @param plan The plan of the rows, with its bag.
 * @param previous The kind of the cottage before it, or null.
 * @param random The random source.
 * @returns The kind.
 */
function pickKind(plan: RowPlan, previous: HouseKind | null, random: () => number): HouseKind {
  if (plan.kinds.length === 0) {
    const kinds: HouseKind[] = ['timber', 'stone', 'log', 'eave'];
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
  return kind ?? 'timber';
}

/**
 * Gives the height of the top of a wall under a roof at a place across the ridge: the outline of
 * a gable.
 *
 * @param form The roof.
 * @param x The place across the ridge.
 * @returns The height.
 */
function gableHeight(form: RoofForm, x: number): number {
  const { span, walls, pitch } = form.plan;
  const t = Math.tan(pitch);
  const top = form.ridge - form.lift;
  if (x <= form.ridgeX) {
    return Math.max(walls[0], Math.min(top, walls[0] + Math.max(0, x) * t));
  }
  return Math.max(walls[1], Math.min(top, walls[1] + Math.max(0, span - x) * t));
}

/** The room of a wall for its windows. */
interface WallRoom {
  /** The free spans along the wall. */
  readonly spans: readonly (readonly [number, number])[];
  /** Gives the height of the top of the wall at a place along it. */
  readonly height: (u: number) => number;
}

/**
 * Plans the windows of the free spans of a wall: as many windows as fit, each with shutters when
 * the span has room for them, and each under the top of the wall.
 *
 * @param room The free spans and the height of the wall.
 * @param wall The wall.
 * @param size The width and the height of the windows, and the height of their sills.
 * @param limit The largest number of windows in a span.
 * @param random The random source.
 * @returns The windows, with no light yet.
 */
function fillWall(
  room: WallRoom,
  wall: WallSide,
  size: readonly [number, number, number],
  limit: number,
  random: () => number,
): CottageWindow[] {
  const [width, height, sill] = size;
  const windows: CottageWindow[] = [];
  for (const [a, b] of room.spans) {
    const length = b - a;
    const count = Math.min(limit, Math.floor((length + 0.3) / (width + 0.75)));
    if (count < 1) {
      continue;
    }
    const share = length / count;
    for (let i = 0; i < count; i++) {
      const u = a + share * (i + 0.5) + (random() - 0.5) * 0.08;
      const shutters = share >= 2 * width + 0.25;
      const reach = shutters ? width + 0.05 : width / 2 + 0.12;
      const need = sill + height + 0.22;
      if (room.height(u - reach) < need || room.height(u + reach) < need) {
        continue;
      }
      windows.push({
        wall,
        dormer: 0,
        plan: { u, v: sill + (random() - 0.5) * 0.04, width, height, light: 0, decor: 'none' },
        round: false,
        shutters,
        flowers: false,
        wreath: false,
      });
    }
  }
  return windows;
}

/**
 * Plans one cottage: its size, its roof, its paints, its door, its windows, and its details.
 *
 * @param row The frame of its facade, on the line of its row.
 * @param kind The kind of the cottage.
 * @param width The width of the facade.
 * @param paint The index of the paint of its walls.
 * @param catslide True for a stone cottage with one lower wall.
 * @param random The random source.
 * @returns The cottage.
 */
function planHouse(
  row: Facade,
  kind: HouseKind,
  width: number,
  paint: number,
  catslide: boolean,
  random: () => number,
): House {
  const plan = HOUSES.kinds[kind];
  const gableFront = kind !== 'eave';
  const depth = within(plan.depth, random);
  const wallTop = within(plan.wall, random);
  const pitch = within(plan.pitch, random);

  // The frame: a step back from or out of the row, and a small turn about the middle.
  const setback = within(HOUSES.setback, random);
  const turn = (random() * 2 - 1) * HOUSES.turn;
  const middle = onFacade(row, width / 2, 0, setback);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const out: Vec3 = [row.out[0] * c - row.out[2] * s, 0, row.out[0] * s + row.out[2] * c];
  const f = facadeOf(onFacade(facadeOf(middle, out), -width / 2, 0, 0), out);

  // The paints and the surfaces.
  const boarded = kind === 'log' || (kind === 'eave' && random() < 0.4);
  const wall: Rgb =
    kind === 'timber'
      ? pick(HOUSE_COLORS.infill, random)
      : kind === 'stone'
        ? pick(HOUSE_COLORS.stone, random)
        : boarded
          ? HOUSE_COLORS.boards[paint % HOUSE_COLORS.boards.length]!
          : HOUSE_COLORS.plaster[paint % HOUSE_COLORS.plaster.length]!;
  const wallSurface: Surface =
    kind === 'stone' ? SURFACES.stone : boarded ? SURFACES.boards : SURFACES.plaster;
  const base = pick(HOUSE_COLORS.rough, random);
  const trim = HOUSE_COLORS.trim;
  const beams = pick(HOUSE_COLORS.beams, random);
  const frame: Rgb =
    boarded || random() < 0.6 ? HOUSE_COLORS.frames[0] : pick(HOUSE_COLORS.frames, random);
  const shutters = pick(HOUSE_COLORS.shutters, random);
  const style: WindowStyle = {
    frame,
    surround: kind === 'timber' ? null : kind === 'stone' ? mix(base, [1, 1, 1], 0.15) : trim,
    surroundSurface: kind === 'stone' ? SURFACES.stone : SURFACES.plain,
    hood: kind === 'log' ? (random() < 0.5 ? 'pediment' : 'cornice') : 'lintel',
    shutters: null,
  };

  // The roof: a stone cottage with one lower wall has a roof that sweeps lower on that side. One
  // draw gives the side and the drop.
  const walls: [number, number] = [wallTop, wallTop];
  if (kind === 'stone') {
    const t = random();
    if (catslide) {
      walls[t < 0.5 ? 0 : 1] -= within(HOUSES.catslide, () => (t * 2) % 1);
    }
  }
  const eaves = within(HOUSES.eaves, random);
  const verge = within(HOUSES.verges, random);
  const endChimney = kind === 'eave' && random() < 0.65;
  const chimneySide = random() < 0.5 ? 0 : 1;
  const dormerCount = kind === 'eave' && random() < 0.75 ? (width > 6.7 ? 2 : 1) : 0;
  const sag =
    dormerCount === 0 && random() < HOUSES.sag.share ? within(HOUSES.sag.depth, random) : 0;
  const roof = roofForm({
    frame: f,
    gableFront,
    span: gableFront ? width : depth,
    walls,
    pitch,
    kick: pitch - HOUSES.kick,
    over: gableFront ? [eaves, eaves] : [eaves, eaves * 0.8],
    ends: gableFront
      ? [verge, -depth - verge * 0.8]
      : [
          -(endChimney && chimneySide === 0 ? 0.2 : verge),
          width + (endChimney && chimneySide === 1 ? 0.2 : verge),
        ],
    sag,
    scale: 1,
  });
  const look: RoofLook = {
    barge: kind === 'stone' ? mix(beams, [0, 0, 0], 0.2) : kind === 'timber' ? beams : trim,
    carved: kind === 'log' || random() < 0.4,
    crossed: kind === 'log' || (kind === 'timber' && random() < 0.5),
    ends: [true, true],
    icicles: random() < 0.6,
    bulbs: gableFront && random() < 0.3,
  };

  // The door: at the middle of the gable or beside it, or along the long facade.
  const door: ArchedDoor = {
    u: gableFront
      ? roof.ridgeX + (random() < 0.45 ? 0 : (random() < 0.5 ? -1 : 1) * width * 0.15)
      : width * (0.32 + 0.36 * random()),
    width: within(HOUSES.door.width, random),
    spring: within(HOUSES.door.spring, random),
    paint: pick(HOUSE_COLORS.doors, random),
    frame: kind === 'stone' || (kind === 'eave' && !boarded) ? 'stone' : 'wood',
    pane: random() < 0.5,
  };
  const hooded = kind === 'log' || (kind === 'timber' && random() < 0.4);
  const doorTop = door.spring + door.width / 2;
  const hoodHalf = door.width / 2 + 0.32;
  const hood = hooded
    ? roofForm({
        frame: facadeOf(onFacade(f, door.u - hoodHalf, doorTop + 0.16, 0), out),
        gableFront: true,
        span: 2 * hoodHalf,
        walls: [0, 0],
        pitch: 40 * DEG,
        kick: 40 * DEG,
        over: [0.05, 0.05],
        ends: [0.7, 0],
        sag: 0,
        scale: 0.42,
      })
    : null;

  // The lantern beside the door, on the side with more room, and the windows of the front.
  const frameHalf = door.width / 2 + 0.14;
  const left: [number, number] = [0.32, door.u - frameHalf];
  const right: [number, number] = [door.u + frameHalf, width - 0.32];
  let lantern: number | null = null;
  if (random() < 0.85) {
    const gap = hood ? 0.45 : 0.24;
    const leftSide = left[1] - left[0] >= right[1] - right[0];
    const span = leftSide ? left : right;
    if (span[1] - span[0] > gap + 0.2) {
      lantern = leftSide ? door.u - frameHalf - gap : door.u + frameHalf + gap;
      if (leftSide) {
        left[1] = lantern - 0.25;
      } else {
        right[0] = lantern + 0.25;
      }
    }
  }
  const size: [number, number, number] = [
    within(HOUSES.window.width, random),
    within(HOUSES.window.height, random),
    within(HOUSES.window.sill, random),
  ];
  const frontHeight = (u: number): number => (gableFront ? gableHeight(roof, u) : walls[0]);
  const windows: CottageWindow[] = fillWall(
    { spans: [left, right], height: frontHeight },
    'front',
    size,
    2,
    random,
  );

  // The window of a gable, round on stone, over the hood of the door, and a small lit heart at
  // the top of some gables.
  const hoodTop = hood ? doorTop + 0.16 + hood.ridge + 0.1 : 0;
  const gableWindow = (
    onWall: WallSide,
    x: number,
    height: (u: number) => number,
  ): WindowPlan | null => {
    const roundWindow = kind === 'stone' || random() < 0.35;
    const w = roundWindow ? 0.62 : 0.56;
    const h = roundWindow ? 0.62 : 0.72;
    const overHood = onWall === 'front' && Math.abs(x - door.u) < hoodHalf + w / 2 + 0.4;
    const sill = Math.max(Math.max(walls[0], walls[1]) + 0.32, overHood ? hoodTop + 0.22 : 0);
    if (height(x - w / 2 - 0.25) < sill + h + 0.15 || height(x + w / 2 + 0.25) < sill + h + 0.15) {
      return null;
    }
    const box: WindowPlan = { u: x, v: sill, width: w, height: h, light: 0, decor: 'none' };
    windows.push({
      wall: onWall,
      dormer: 0,
      plan: box,
      round: roundWindow,
      shutters: !roundWindow && kind !== 'log' && random() < 0.5,
      flowers: false,
      wreath: false,
    });
    return box;
  };
  let heart = false;
  if (gableFront) {
    const below = gableWindow('front', roof.ridgeX, frontHeight);
    const low = below ? below.v + below.height + 0.12 : Math.max(walls[0], hoodTop);
    heart = kind === 'log' && random() < 0.7 && roof.ridge - roof.lift - 0.82 > low;
  }

  // The windows of the two sides: one in each long wall that is high enough, or one in each gable
  // of a long cottage and one beside it. The left wall runs from the back to the front, and the
  // right wall from the front to the back.
  for (const side of ['left', 'right'] as const) {
    const index = side === 'left' ? 0 : 1;
    const mirror = (u: number): number => (side === 'left' ? depth - u : u);
    if (gableFront) {
      if (walls[index] < 2.05) {
        continue;
      }
      const u = mirror(depth * (0.35 + 0.2 * random()));
      windows.push(
        ...fillWall(
          { spans: [[u - 0.6, u + 0.6]], height: () => walls[index] },
          side,
          size,
          1,
          random,
        ),
      );
    } else {
      if (!(endChimney && chimneySide === index)) {
        gableWindow(side, mirror(roof.ridgeX), (u) => gableHeight(roof, mirror(u)));
      }
      const u = mirror(depth * 0.2);
      windows.push(
        ...fillWall(
          { spans: [[u - 0.55, u + 0.55]], height: () => walls[0] },
          side,
          size,
          1,
          random,
        ),
      );
    }
  }

  // The dormers of a long cottage: a front wall with a window, a small gable roof, and cheeks.
  const dormers: Dormer[] = [];
  const dormerPitch = 48 * DEG;
  for (let k = 0; k < dormerCount; k++) {
    const u = width * (dormerCount === 1 ? 0.5 : 0.28 + 0.44 * k) + (random() - 0.5) * 0.3;
    const half = 0.62;
    const back = 0.95;
    const bottom = roofTop(roof, back, u) - 0.12;
    const top = bottom + 1.08;
    const peak =
      top + (ROOFS.thickness * 0.55) / Math.cos(dormerPitch) + half * Math.tan(dormerPitch);
    const deep = (peak - roof.profile[1]![1]) / Math.tan(pitch) + 0.3;
    dormers.push({
      u,
      half,
      back,
      bottom,
      top,
      roof: roofForm({
        frame: facadeOf(onFacade(f, u - half, 0, -back), out),
        gableFront: true,
        span: 2 * half,
        walls: [top, top],
        pitch: dormerPitch,
        kick: dormerPitch,
        over: [0.12, 0.12],
        ends: [0.26, -(deep - back)],
        sag: 0,
        scale: 0.55,
      }),
    });
    windows.push({
      wall: 'dormer',
      dormer: k,
      plan: { u: half, v: bottom + 0.22, width: 0.58, height: 0.66, light: 0, decor: 'none' },
      round: random() < 0.3,
      shutters: false,
      flowers: false,
      wreath: false,
    });
  }

  // The light and the decoration of each window.
  const low = Math.min(walls[0], walls[1]);
  const lit: CottageWindow[] = [];
  for (const w of windows) {
    const high = w.wall === 'dormer' || w.plan.v > low;
    const share = high ? HOUSES.gableLitShare : HOUSES.litShare;
    const light = random() < share ? 0.7 + 0.5 * random() : 0;
    const t = random();
    const wreath = !high && !w.round && light > 0 && t < HOUSES.wreathShare;
    const candles = HOUSES.wreathShare + FACADE.candleShare;
    const decor: WindowPlan['decor'] =
      light <= 0 || wreath || w.round
        ? 'none'
        : t < candles
          ? 'candles'
          : t < candles + FACADE.starShare
            ? 'star'
            : 'none';
    lit.push({
      wall: w.wall,
      dormer: w.dormer,
      plan: { ...w.plan, light, decor },
      round: w.round,
      shutters: w.shutters,
      flowers: !high && !w.round && random() < (w.wall === 'front' ? HOUSES.flowerShare : 0.25),
      wreath,
    });
  }

  // The chimney: a crooked stack near the ridge, on the back side of a long cottage, or a stack
  // of stone beside a gable.
  const side = gableFront ? (random() < 0.5 ? -1 : 1) : 1;
  const lean: [number, number] = [(random() - 0.5) * 0.2, (random() - 0.5) * 0.2];
  const brick = kind !== 'stone' && random() < 0.35;
  const chimney: ChimneyPlan = endChimney
    ? {
        kind: 'end',
        x: roof.ridgeX,
        s: chimneySide === 0 ? -0.36 : width + 0.36,
        height: 0.55 + 0.6 * random(),
        lean,
        color: pick(HOUSE_COLORS.rough, random),
        brick: false,
        pot: random() < 0.5,
      }
    : {
        kind: 'ridge',
        x: roof.ridgeX + side * (0.35 + 0.35 * random()),
        s: gableFront ? -depth * (0.25 + 0.45 * random()) : width * (0.15 + 0.7 * random()),
        height: random() < 0.35 ? 1.35 + 0.5 * random() : 0.6 + 0.5 * random(),
        lean,
        color: brick ? HOUSE_COLORS.brick : pick(HOUSE_COLORS.rough, random),
        brick,
        pot: random() < 0.5,
      };

  return {
    kind,
    facade: f,
    width,
    depth,
    roof,
    look,
    wall,
    wallSurface,
    base,
    trim,
    beams,
    style,
    shutters,
    windows: lit,
    door,
    hood,
    lantern,
    dormers,
    chimney,
    heart,
    seed: Math.floor(random() * 1e9),
  };
}

/**
 * Plans a row of cottages along a line of the square: cottages of the kinds from the bag, with
 * free space between their snowy eaves, as many as fill the row. Their widths and the free spaces
 * scale so that the cottages fill the row.
 *
 * @param start The foot of the left end of the row, seen from the square.
 * @param out The unit direction out of the row toward the square.
 * @param length The length of the row.
 * @param random The random source.
 * @param plan The plan of the rows: the paints, which the cottages take in turn, and the bag of
 *   the kinds.
 * @returns The cottages.
 */
export function planRow(
  start: Vec3,
  out: Vec3,
  length: number,
  random: () => number,
  plan: RowPlan,
): House[] {
  const along: Vec3 = [out[2], 0, -out[0]];
  const kinds: HouseKind[] = [];
  const widths: number[] = [];
  const clears: number[] = [];
  let total = 0;
  // Draw cottages until they fill the row, then keep the count that scales them least.
  const scaleOf = (count: number): number => {
    let sum = 0;
    for (let k = 0; k < count; k++) {
      sum += widths[k]! + clears[k]!;
    }
    return (length - 2 * HOUSES.reach * count) / sum;
  };
  while (total < length) {
    const kind = pickKind(plan, kinds[kinds.length - 1] ?? null, random);
    const width = within(HOUSES.kinds[kind].width, random);
    const clear = within(HOUSES.clear, random);
    kinds.push(kind);
    widths.push(width);
    clears.push(clear);
    total += width + 2 * HOUSES.reach + clear;
  }
  if (
    kinds.length > 1 &&
    Math.abs(Math.log(scaleOf(kinds.length - 1))) < Math.abs(Math.log(scaleOf(kinds.length)))
  ) {
    kinds.pop();
  }
  const scale = scaleOf(kinds.length);
  const houses: House[] = [];
  let u = 0;
  for (const [k, kind] of kinds.entries()) {
    const width = widths[k]! * scale;
    const clear = clears[k]! * scale;
    u += clear / 2 + HOUSES.reach;
    const origin: Vec3 = [start[0] + along[0] * u, start[1], start[2] + along[2] * u];
    const catslide = kind === 'stone' && plan.stones % 2 === 0;
    if (kind === 'stone') {
      plan.stones += 1;
    }
    // Each cottage draws from its own stream, so that a change of one cottage keeps the others.
    const own = randomOf(Math.floor(random() * 1e9));
    houses.push(planHouse(facadeOf(origin, out), kind, width, plan.paint, catslide, own));
    plan.paint += 1 + Math.floor(random() * 2);
    u += width + HOUSES.reach + clear / 2;
  }
  return houses;
}

/** The frames of the four walls of a cottage. */
interface WallFrames {
  /** The front, toward the square. */
  readonly front: Facade;
  /** The left side, seen from the square, from the back to the front. */
  readonly left: Facade;
  /** The right side, from the front to the back. */
  readonly right: Facade;
  /** The back, from the right to the left. */
  readonly back: Facade;
}

/**
 * Gives the frames of the walls of a cottage, each seen from outside.
 *
 * @param house The cottage.
 * @returns The frames.
 */
function wallFrames(house: House): WallFrames {
  const f = house.facade;
  return {
    front: f,
    left: facadeOf(onFacade(f, 0, 0, -house.depth), [-f.along[0], 0, -f.along[2]]),
    right: facadeOf(onFacade(f, house.width, 0, 0), f.along),
    back: facadeOf(onFacade(f, house.width, 0, -house.depth), [-f.out[0], 0, -f.out[2]]),
  };
}

/**
 * Gives the frame of the wall of a window.
 *
 * @param house The cottage.
 * @param window The window.
 * @returns The frame.
 */
function windowFrame(house: House, window: CottageWindow): Facade {
  if (window.wall === 'dormer') {
    const dormer = house.dormers[window.dormer]!;
    return facadeOf(
      onFacade(house.facade, dormer.u - dormer.half, 0, -dormer.back),
      house.facade.out,
    );
  }
  return wallFrames(house)[window.wall];
}

/**
 * Gives the lights that the cottages add to the bake: the glow of each lit window, of each pane
 * of a door, and of each wall lantern on the walls and on the snow in front of them.
 *
 * @param houses The cottages.
 * @returns The lights.
 */
export function houseLights(houses: readonly House[]): BakeLight[] {
  const lights: BakeLight[] = [];
  for (const house of houses) {
    for (const w of house.windows) {
      lights.push(...windowLights(windowFrame(house, w), w.plan));
    }
    lights.push(...archedDoorLights(house.facade, house.door));
    if (house.lantern !== null) {
      lights.push(lanternLight(house.facade, house.lantern, HOUSES.lantern));
    }
  }
  return lights;
}

/** An opening in a timber frame: its left, its right, its foot, and its top. */
type Opening = readonly [number, number, number, number];

/**
 * Adds the timber frame of a wall of one floor: the sill beam, the plate, the posts at the corners
 * and beside the openings, more posts in the wide bays, the rails at the sills and the lintels of
 * the windows, and a brace in each closed bay.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the wall.
 * @param width The width of the wall.
 * @param band The foot and the top of the frame.
 * @param openings The windows.
 * @param door The left and the right of the door, or null.
 * @param beams The color of the beams.
 */
function addFraming(
  list: Triangles,
  bake: Bake,
  f: Facade,
  width: number,
  band: readonly [number, number],
  openings: readonly Opening[],
  door: readonly [number, number] | null,
  beams: Rgb,
): void {
  const [v0, v1] = band;
  const beam = 0.15;
  const d: readonly [number, number] = [0, 0.045];
  list.surface = SURFACES.plain;
  block(list, bake, f, [0, v0, width, v0 + beam], d, beams);
  block(list, bake, f, [0, v1 - beam, width, v1], d, beams);
  const all: Opening[] = [...openings];
  if (door) {
    all.push([door[0], door[1], v0, v1]);
  }
  const posts = [0, width - beam];
  for (const [l, r] of all) {
    for (const p of [l - beam, r]) {
      if (p >= 0 && p <= width - beam) {
        posts.push(p);
      }
    }
  }
  const sorted = posts.toSorted((a, b) => a - b);
  // A post in each wide bay, so that no bay is wider than about 1.2 m.
  const filled: number[] = [];
  for (const [k, p] of sorted.entries()) {
    filled.push(p);
    const next = sorted[k + 1];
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

  // The rails under the sills and over the lintels of the windows, across the wall.
  const sample = openings[0];
  if (sample) {
    const spans: (readonly [number, number])[] = door
      ? [
          [0, door[0]],
          [door[1], width],
        ]
      : [[0, width]];
    for (const y of [sample[2] - 0.14, sample[3] + 0.09]) {
      for (const [a, b] of spans) {
        if (b - a > 0.05) {
          block(list, bake, f, [a, y - 0.07, b, y + 0.07], [0, 0.04], beams);
        }
      }
    }
  }

  // A brace in each closed bay.
  const ordered = filled.toSorted((a, b) => a - b);
  for (let k = 0; k + 1 < ordered.length; k++) {
    const a = ordered[k]! + beam;
    const b = ordered[k + 1]!;
    if (b - a < 0.45 || all.some(([l, r]) => l < b - 0.05 && r > a + 0.05)) {
      continue;
    }
    const bottom = v0 + beam;
    const top = v1 - beam;
    if ((a + b) / 2 > width / 2) {
      bar(list, bake, f, [a, top], [b, bottom], 0.15, 0.03, beams);
    } else {
      bar(list, bake, f, [a, bottom], [b, top], 0.15, 0.03, beams);
    }
  }
}

/**
 * Adds the timber frame of the gable of a half-timbered cottage: the rafters under its two edges,
 * a collar beam, a king post or two posts beside the window of the gable, and two braces.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 */
function addGableFraming(list: Triangles, bake: Bake, house: House): void {
  const f = house.facade;
  const { roof, beams, width: w } = house;
  const e = roof.plan.walls[0];
  const xr = roof.ridgeX;
  const top = roof.ridge - roof.lift;
  const t = Math.tan(roof.plan.pitch);
  list.surface = SURFACES.plain;
  bar(list, bake, f, [0.1, e + 0.04], [xr, top - 0.14], 0.2, 0.035, beams);
  bar(list, bake, f, [xr, top - 0.14], [w - 0.1, e + 0.04], 0.2, 0.035, beams);
  const gable = house.windows.filter((x) => x.wall === 'front' && x.plan.v > e);
  const collar = e + 1.55;
  const collarHalf = (top - collar) / t - 0.12;
  const clear = (v: number): boolean =>
    !gable.some((g) => v > g.plan.v - 0.2 && v < g.plan.v + g.plan.height + 0.2);
  if (collarHalf > 0.4 && clear(collar)) {
    block(
      list,
      bake,
      f,
      [xr - collarHalf, collar - 0.08, xr + collarHalf, collar + 0.08],
      [0, 0.04],
      beams,
    );
  }
  if (gable.length === 0) {
    block(list, bake, f, [xr - 0.08, e, xr + 0.08, top - 0.3], [0, 0.04], beams);
  }
  for (const g of gable) {
    const { u, v, width, height } = g.plan;
    for (const x of [u - width / 2 - 0.17, u + width / 2 + 0.02]) {
      const high = Math.min(v + height + 0.12, gableHeight(roof, x + 0.075) - 0.2);
      if (high > e + 0.3) {
        block(list, bake, f, [x, e, x + 0.15, high], [0, 0.04], beams);
      }
    }
  }
  for (const sign of [-1, 1]) {
    const x = xr + sign * w * 0.3;
    const high = Math.min(e + 1.0, gableHeight(roof, x) - 0.2);
    if (high > e + 0.5 && !gable.some((g) => Math.abs(g.plan.u - x) < g.plan.width / 2 + 0.3)) {
      bar(list, bake, f, [xr + sign * (w / 2 - 0.25), e + 0.12], [x, high], 0.12, 0.03, beams);
    }
  }
}

/**
 * Adds the walls of a cottage: the front, the two sides, and the back, with the gables under the
 * roof, the stone plinth, the corner boards of a boarded cottage, and the timber frame of a
 * half-timbered one.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 */
function addWalls(list: Triangles, bake: Bake, house: House): void {
  const frames = wallFrames(house);
  const { roof, width: w, depth, wall } = house;
  const walls = roof.plan.walls;
  const outline = gableOutline(roof);
  const span = roof.plan.span;
  const mirrored = outline.map(([x, v]): FacadePoint => [span - x, v]);
  const side = mix(wall, [0, 0, 0], 0.15);
  const back = mix(wall, [0, 0, 0], 0.3);
  const gableFront = roof.plan.gableFront;

  list.withSurface(house.wallSurface, () => {
    if (gableFront) {
      if (house.kind === 'log') {
        // Boards across the wall, and upright planks in the gable over a trim board.
        const e = walls[0];
        panel(list, bake, frames.front, [0, 0, w, e], 0, wall);
        list.withSurface(SURFACES.planks, () =>
          polygonPanel(
            list,
            bake,
            frames.front,
            [
              [0, e],
              [w, e],
              [roof.ridgeX, roof.ridge - roof.lift],
            ],
            0,
            mix(wall, [0, 0, 0], 0.08),
          ),
        );
      } else {
        polygonPanel(list, bake, frames.front, outline, 0, wall);
      }
      polygonPanel(list, bake, frames.back, mirrored, 0, back);
      panel(list, bake, frames.left, [0, 0, depth, walls[0]], 0, side);
      panel(list, bake, frames.right, [0, 0, depth, walls[1]], 0, side);
    } else {
      panel(list, bake, frames.front, [0, 0, w, walls[0]], 0, wall);
      panel(list, bake, frames.back, [0, 0, w, walls[1]], 0, back);
      polygonPanel(list, bake, frames.right, outline, 0, side);
      polygonPanel(list, bake, frames.left, mirrored, 0, side);
    }
  });

  // The plinth of rough stone along the foot of the walls.
  const plinth = house.kind === 'log' ? 0.3 : 0.38;
  list.withSurface(SURFACES.stone, () => {
    for (const [g, length] of [
      [frames.front, w],
      [frames.back, w],
      [frames.left, depth],
      [frames.right, depth],
    ] as const) {
      block(list, bake, g, [-0.06, -0.3, length + 0.06, plinth], [0, 0.06], house.base);
    }
  });

  // The corner boards of a boarded cottage, and the trim board under the gable of a log cottage.
  list.surface = SURFACES.plain;
  if (house.wallSurface === SURFACES.boards) {
    const corner = (g: Facade, length: number, left: number, right: number): void => {
      block(list, bake, g, [0, plinth, 0.14, left], [0, 0.05], house.trim);
      block(list, bake, g, [length - 0.14, plinth, length, right], [0, 0.05], house.trim);
    };
    if (gableFront) {
      corner(frames.front, w, walls[0], walls[1]);
      corner(frames.left, depth, walls[0], walls[0]);
      corner(frames.right, depth, walls[1], walls[1]);
      if (house.kind === 'log') {
        block(
          list,
          bake,
          frames.front,
          [0, walls[0] - 0.08, w, walls[0] + 0.06],
          [0, 0.06],
          house.trim,
        );
      }
    } else {
      corner(frames.front, w, walls[0], walls[0]);
      corner(frames.left, depth, walls[1], walls[0]);
      corner(frames.right, depth, walls[0], walls[1]);
    }
  }

  // The timber frame of a half-timbered cottage.
  if (house.kind === 'timber') {
    const openings = (wallSide: WallSide): Opening[] =>
      house.windows
        .filter((x) => x.wall === wallSide && x.plan.v < walls[0])
        .map((x): Opening => [
          x.plan.u - x.plan.width / 2,
          x.plan.u + x.plan.width / 2,
          x.plan.v,
          x.plan.v + x.plan.height,
        ]);
    const half = house.door.width / 2 + 0.1;
    const band: [number, number] = [plinth, walls[0]];
    const door: [number, number] = [house.door.u - half, house.door.u + half];
    addFraming(list, bake, frames.front, w, band, openings('front'), door, house.beams);
    addFraming(list, bake, frames.left, depth, band, openings('left'), null, house.beams);
    addFraming(list, bake, frames.right, depth, band, openings('right'), null, house.beams);
    addGableFraming(list, bake, house);
  }
}

/**
 * Adds the dormers of a long cottage: the front wall with its small gable, the two cheeks down to
 * the roof, and the small roof under snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
function addDormers(
  list: Triangles,
  bake: Bake,
  house: House,
  bulbs: Bulb[],
  random: () => number,
): void {
  const f = house.facade;
  const { roof } = house;
  const t = Math.tan(roof.plan.pitch);
  const wallTop = roof.profile[1]![1];
  const p = (u: number, v: number, x: number): Vec3 => onFacade(f, u, v, -x);
  for (const dormer of house.dormers) {
    const { u, half, back, bottom, top } = dormer;
    const g = facadeOf(onFacade(f, u - half, 0, -back), f.out);
    const behind = (top - wallTop) / t;
    const cheek = mix(house.wall, [0, 0, 0], 0.2);
    list.withSurface(house.wallSurface, () => {
      polygonPanel(
        list,
        bake,
        g,
        [
          [0, bottom],
          [2 * half, bottom],
          [2 * half, top],
          [dormer.roof.ridgeX, dormer.roof.ridge - dormer.roof.lift],
          [0, top],
        ],
        0,
        house.wall,
      );
      const l = u - half;
      const r = u + half;
      list.smooth(bake, p(l, bottom, back), p(l, top, behind), p(l, top, back), cheek);
      list.smooth(bake, p(r, bottom, back), p(r, top, back), p(r, top, behind), cheek);
    });
    addRoof(
      list,
      bake,
      dormer.roof,
      {
        barge: house.trim,
        carved: false,
        crossed: false,
        ends: [true, false],
        icicles: false,
        bulbs: false,
      },
      bulbs,
      random,
    );
  }
}

/**
 * Adds the hood over the door: a small gable roof under snow on two brackets, with a board in its
 * gable.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 * @param hood The roof of the hood.
 * @param bulbs The bulbs of the scene.
 * @param random The random source.
 */
function addHood(
  list: Triangles,
  bake: Bake,
  house: House,
  hood: RoofForm,
  bulbs: Bulb[],
  random: () => number,
): void {
  const f = house.facade;
  const wood = house.kind === 'timber' ? house.beams : house.trim;
  const base = hood.plan.frame.origin[1] - f.origin[1];
  const u0 = house.door.u - hood.plan.span / 2;
  list.surface = SURFACES.plain;
  polygonPanel(
    list,
    bake,
    facadeOf(onFacade(f, u0, 0, hood.plan.ends[0] - 0.025), f.out),
    [
      [0.04, base],
      [hood.plan.span - 0.04, base],
      [hood.ridgeX, hood.ridge + base - hood.lift - 0.02],
    ],
    0,
    mix(wood, [0, 0, 0], 0.1),
  );
  for (const x of [u0 + 0.06, u0 + hood.plan.span - 0.06]) {
    const g = facadeOf(onFacade(f, x, 0, 0), f.along);
    bar(list, bake, g, [0, base - 0.04], [-0.66, base - 0.04], 0.09, 0, wood);
    bar(list, bake, g, [0, base - 0.55], [-0.5, base - 0.06], 0.08, 0, wood);
  }
  addRoof(
    list,
    bake,
    hood,
    {
      barge: wood,
      carved: true,
      crossed: false,
      ends: [true, false],
      icicles: false,
      bulbs: false,
    },
    bulbs,
    random,
  );
}

/**
 * Adds a small heart cut in the top of a gable, lit from the loft.
 *
 * @param list The triangles.
 * @param f The frame of the gable.
 * @param u The middle along the facade.
 * @param v The height of the middle.
 */
function addHeart(list: Triangles, f: Facade, u: number, v: number): void {
  const size = 0.011;
  const middle = onFacade(f, u, v, 0.012);
  const glow: Rgb = [1.3, 0.6, 0.2];
  const steps = 16;
  const at = (k: number): Vec3 => {
    const a = (k / steps) * Math.PI * 2;
    const x = 16 * Math.sin(a) ** 3;
    const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    return onFacade(f, u + x * size, v + y * size, 0.012);
  };
  for (let k = 0; k < steps; k++) {
    list.add(middle, at(k + 1), at(k), glow);
  }
}

/**
 * The cross-section of a drift of snow at the foot of a wall: pairs of the distance out of the
 * wall and the share of the height of the drift, from the wall to under the ground.
 */
const DRIFT: readonly FacadePoint[] = [
  [0, 1],
  [0.5, 0.92],
  [1.05, 0.6],
  [1.6, 0.14],
  [1.95, -0.25],
];

/**
 * Adds a soft drift of snow along the foot of a wall: a low round bank that rises and falls along
 * the wall and thins out at its two ends.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param f The frame of the wall.
 * @param from The start along the wall.
 * @param to The end along the wall.
 * @param random The random source.
 */
function addDrift(
  list: Triangles,
  bake: Bake,
  f: Facade,
  from: number,
  to: number,
  random: () => number,
): void {
  const pieces = Math.max(1, Math.round((to - from) / 0.9));
  const heights: number[] = [];
  for (let i = 0; i <= pieces; i++) {
    heights.push(i === 0 || i === pieces ? 0.07 : 0.17 + 0.17 * random());
  }
  const at = (i: number, k: number): Vec3 => {
    const [out, share] = DRIFT[k]!;
    const h = heights[i]!;
    return onFacade(f, from + ((to - from) * i) / pieces, h * share, out * h);
  };
  for (let i = 0; i < pieces; i++) {
    for (let k = 0; k + 1 < DRIFT.length; k++) {
      const [o0, s0] = DRIFT[k]!;
      const [o1, s1] = DRIFT[k + 1]!;
      const hint: Vec3 = [f.out[0] * (s0 - s1), o1 - o0, f.out[2] * (s0 - s1)];
      grid(
        list,
        bake,
        towardHint([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], hint),
        FACADE_COLORS.snow,
        1.2,
      );
    }
  }
}

/**
 * Adds the drifts of snow along the foot of the front and the two sides of a cottage, with a gap
 * at the step of the door.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 * @param random The random source.
 */
function addDrifts(list: Triangles, bake: Bake, house: House, random: () => number): void {
  const frames = wallFrames(house);
  const gap = house.door.width / 2 + 0.45;
  list.surface = SURFACES.plain;
  addDrift(list, bake, frames.front, 0.02, house.door.u - gap, random);
  addDrift(list, bake, frames.front, house.door.u + gap, house.width - 0.02, random);
  addDrift(list, bake, frames.left, 0.02, house.depth - 0.02, random);
  addDrift(list, bake, frames.right, 0.02, house.depth - 0.02, random);
}

/**
 * Adds one cottage: its walls, its roof under thick snow with its chimney, its windows, its door
 * with a hood on some, its wall lantern, and its dormers.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param house The cottage.
 * @param bulbs The bulbs of the scene, which take the candle arches, the stars, the lanterns, and
 *   the strings of the gables.
 * @returns The top of the chimney, for its smoke.
 */
export function addHouse(list: Triangles, bake: Bake, house: House, bulbs: Bulb[]): Vec3 {
  const random = randomOf(house.seed);
  const f = house.facade;
  addWalls(list, bake, house);
  addDrifts(list, bake, house, random);
  addRoof(list, bake, house.roof, house.look, bulbs, random);
  addDormers(list, bake, house, bulbs, random);

  // The windows, with their shutters, flower boxes, and wreaths.
  for (const window of house.windows) {
    const g = windowFrame(house, window);
    const { u, v, width, height, light } = window.plan;
    if (window.round) {
      const surround = house.style.surround ?? house.beams;
      const middle: FacadePoint = [u, v + height / 2];
      addRoundWindow(list, bake, g, middle, width / 2 - 0.08, light, house.style.frame, surround);
    } else {
      const style: WindowStyle = {
        ...house.style,
        surround: window.wall === 'dormer' ? house.trim : house.style.surround,
        shutters: window.shutters ? house.shutters : null,
      };
      addWindow(list, bake, g, window.plan, style, bulbs, random);
    }
    if (window.flowers) {
      addFlowerBox(list, bake, g, u, v, width, house.shutters, random);
    }
    if (window.wreath) {
      addWreath(list, bake, g, [u, v + height * 0.56], 0.13, 0.08);
    }
  }
  if (house.heart) {
    addHeart(list, f, house.roof.ridgeX, house.roof.ridge - house.roof.lift - 0.62);
  }

  // The door, its hood, and the wall lantern.
  const doorFrame =
    house.door.frame === 'stone'
      ? mix(house.base, [1, 1, 1], 0.18)
      : house.kind === 'timber'
        ? house.beams
        : house.trim;
  addArchedDoor(list, bake, f, house.door, doorFrame, random);
  if (house.hood) {
    addHood(list, bake, house, house.hood, bulbs, random);
  }
  if (house.lantern !== null) {
    addWallLantern(list, bake, f, house.lantern, bulbs, random, HOUSES.lantern);
  }
  return addChimney(list, bake, house.roof, house.chimney);
}

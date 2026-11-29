import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mix, randomOf } from './christmas-town-mesh.ts';
import { ISLAND_SURFACES, addBall, addBand, addCap, ring } from './island-mesh.ts';
import type { Caster, IslandFaces } from './island-mesh.ts';

/**
 * The buildings and the props of the sunny island (design 4.5, venues): a wooden pier with huts
 * on stilts over the lagoon, a lighthouse on the rocky point, boats, surfboards, rocks, and
 * starfish. The values are in meters.
 */
export const ISLAND_BUILDINGS = {
  /** The pier: its width, the height of its deck above the water, and the spacing of its posts. */
  pier: { width: 1.7, deck: 0.95, spacing: 2.2 },
  /** A hut on stilts: the side of its floor, the height of its walls, and of its roof. */
  hut: { side: 3.3, wall: 2.0, roof: 2.3, eave: 0.7 },
  /**
   * The lighthouse: the height of its tower, the radius of its foot and of its top, and the
   * number of red bands.
   */
  lighthouse: { height: 6.4, foot: 0.9, top: 0.58, bands: 3 },
} as const;

/** The colors of the buildings and the props, as base colors in linear values. */
export const BUILDING_COLORS = {
  plank: [0.32, 0.2, 0.11],
  plankLight: [0.42, 0.29, 0.17],
  post: [0.16, 0.1, 0.06],
  bamboo: [0.42, 0.29, 0.12],
  bambooDark: [0.22, 0.13, 0.05],
  thatch: [0.55, 0.38, 0.13],
  thatchDark: [0.3, 0.19, 0.06],
  window: [0.03, 0.025, 0.02],
  white: [0.85, 0.84, 0.8],
  red: [0.62, 0.03, 0.025],
  glass: [1.4, 1.25, 0.8],
  iron: [0.03, 0.03, 0.035],
  rock: [0.16, 0.14, 0.12],
  rockDark: [0.06, 0.055, 0.05],
  hull: [0.82, 0.8, 0.74],
  hullBlue: [0.02, 0.12, 0.42],
  sail: [0.95, 0.93, 0.86],
  canoe: [0.35, 0.16, 0.06],
  starfish: [0.9, 0.22, 0.05],
  driftwood: [0.56, 0.44, 0.31],
  driftwoodDark: [0.34, 0.25, 0.16],
} as const satisfies Readonly<Record<string, Rgb>>;

/** The colors of the surfboards: turquoise, coral, yellow, and white with a blue stripe. */
const BOARD_COLORS: readonly (readonly [Rgb, Rgb])[] = [
  [
    [0.0, 0.5, 0.48],
    [0.9, 0.88, 0.8],
  ],
  [
    [0.9, 0.2, 0.1],
    [0.95, 0.7, 0.1],
  ],
  [
    [0.95, 0.65, 0.04],
    [0.0, 0.25, 0.6],
  ],
];

/**
 * Adds a box with its four sides and its top, turned about the vertical axis.
 *
 * @param list The triangles.
 * @param c The middle of the bottom.
 * @param size The width, the height, and the depth.
 * @param turn The turn about the vertical axis, in radians.
 * @param color The linear base color.
 * @param bottom True to add the bottom face too.
 */
export function addBox(
  list: IslandFaces,
  c: Vec3,
  size: Vec3,
  turn: number,
  color: Rgb,
  bottom = false,
): void {
  const [w, h, d] = size;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const at = (x: number, y: number, z: number): Vec3 => [
    c[0] + x * cos + z * sin,
    c[1] + y,
    c[2] - x * sin + z * cos,
  ];
  const hw = w / 2;
  const hd = d / 2;
  const low = [at(-hw, 0, hd), at(hw, 0, hd), at(hw, 0, -hd), at(-hw, 0, -hd)];
  const high = [at(-hw, h, hd), at(hw, h, hd), at(hw, h, -hd), at(-hw, h, -hd)];
  addBand(list, low, high, color);
  list.quad(high[0]!, high[1]!, high[2]!, high[3]!, color);
  if (bottom) {
    list.quad(low[3]!, low[2]!, low[1]!, low[0]!, color);
  }
}

/** The plan of the pier: its path on the water and its huts. */
export interface PierPlan {
  /** The points of the middle line of the deck, from the beach out. */
  readonly path: readonly (readonly [number, number])[];
  /** The middle of each hut on the floor (x, z), and the turn of its door toward the pier. */
  readonly huts: readonly (readonly [number, number, number])[];
}

/**
 * Adds the pier: a deck of planks on posts, from the beach out over the lagoon, with a low rail
 * of posts and ropes at each side.
 *
 * @param list The triangles.
 * @param plan The plan of the pier.
 * @param water The height of the still water.
 * @param floorAt The height of the ground at a point, for the posts on the beach.
 */
export function addPier(
  list: IslandFaces,
  plan: PierPlan,
  water: number,
  floorAt: (x: number, z: number) => number,
): void {
  const { width, deck, spacing } = ISLAND_BUILDINGS.pier;
  const top = water + deck;
  const random = randomOf(321);
  for (let s = 0; s < plan.path.length - 1; s++) {
    const [x0, z0] = plan.path[s]!;
    const [x1, z1] = plan.path[s + 1]!;
    const length = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / length;
    const uz = (z1 - z0) / length;
    const sx = -uz;
    const sz = ux;
    // The planks: across the deck, each with its own tone.
    const plank = 0.24;
    const count = Math.floor(length / plank);
    for (let i = 0; i < count; i++) {
      const a = i * plank;
      const b = a + plank - 0.025;
      const lift = (random() - 0.5) * 0.015;
      const at = (t: number, side: number, y: number): Vec3 => [
        x0 + ux * t + sx * side * (width / 2),
        y,
        z0 + uz * t + sz * side * (width / 2),
      ];
      const color = mix(BUILDING_COLORS.plank, BUILDING_COLORS.plankLight, random());
      list.quad(
        at(a, -1, top + lift),
        at(a, 1, top + lift),
        at(b, 1, top + lift),
        at(b, -1, top + lift),
        color,
      );
      list.quad(
        at(a, -1, top - 0.08),
        at(a, -1, top + lift),
        at(b, -1, top + lift),
        at(b, -1, top - 0.08),
        BUILDING_COLORS.post,
      );
      list.quad(
        at(b, 1, top - 0.08),
        at(b, 1, top + lift),
        at(a, 1, top + lift),
        at(a, 1, top - 0.08),
        BUILDING_COLORS.post,
      );
    }
    // The posts: into the water, and up past the deck for the rail.
    const posts = Math.max(1, Math.round(length / spacing));
    for (let i = 0; i <= posts; i++) {
      if (i === posts && s < plan.path.length - 2) {
        continue;
      }
      const t = (i / posts) * length;
      for (const side of [-1, 1]) {
        const x = x0 + ux * t + sx * side * (width / 2 + 0.05);
        const z = z0 + uz * t + sz * side * (width / 2 + 0.05);
        const foot = Math.min(water - 0.6, floorAt(x, z) - 0.2);
        addBox(
          list,
          [x, foot, z],
          [0.16, top + 0.62 - foot, 0.16],
          Math.atan2(ux, uz),
          BUILDING_COLORS.post,
        );
      }
    }
    // The rail: a thin beam at each side, on the tops of the posts.
    for (const side of [-1, 1]) {
      const p: Vec3 = [
        x0 + sx * side * (width / 2 + 0.05),
        top + 0.56,
        z0 + sz * side * (width / 2 + 0.05),
      ];
      const q: Vec3 = [
        x1 + sx * side * (width / 2 + 0.05),
        top + 0.56,
        z1 + sz * side * (width / 2 + 0.05),
      ];
      const c: Vec3 = [(p[0] + q[0]) / 2, top + 0.53, (p[2] + q[2]) / 2];
      addBox(list, c, [0.07, 0.07, length], Math.atan2(ux, uz), BUILDING_COLORS.plankLight);
    }
  }
}

/**
 * Gives the shadow casters of a hut on stilts.
 *
 * @param at The middle of its floor (x, z).
 * @param water The height of the still water.
 * @returns The casters.
 */
export function hutCasters(at: readonly [number, number], water: number): Caster[] {
  const { side, wall, roof } = ISLAND_BUILDINGS.hut;
  const floor = water + ISLAND_BUILDINGS.pier.deck;
  return [
    { at: [at[0], floor + wall * 0.5, at[1]], radius: side * 0.7, density: 0.9 },
    { at: [at[0], floor + wall + roof * 0.3, at[1]], radius: side * 0.75, density: 0.9 },
  ];
}

/**
 * Adds a hut on stilts: a floor on posts over the water, walls of woven bamboo with a door and
 * two windows, and a tall roof of thatch with a ragged eave and a second, smaller roof on top.
 *
 * @param list The triangles.
 * @param at The middle of its floor (x, z), and the turn of its door.
 * @param water The height of the still water.
 * @param seed The seed.
 */
export function addHut(
  list: IslandFaces,
  at: readonly [number, number, number],
  water: number,
  seed: number,
): void {
  const random = randomOf(seed);
  const { side, wall, roof, eave } = ISLAND_BUILDINGS.hut;
  const [x, z, turn] = at;
  const floor = water + ISLAND_BUILDINGS.pier.deck;
  const half = side / 2;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (lx: number, y: number, lz: number): Vec3 => [
    x + lx * cos + lz * sin,
    y,
    z - lx * sin + lz * cos,
  ];
  // The stilts and the floor with its terrace in front of the door.
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 0, 1, 1.6]) {
      const p = local(sx * (half - 0.15), water - 0.7, sz * (half - 0.15));
      addBox(
        list,
        p,
        [0.18, 0.7 + ISLAND_BUILDINGS.pier.deck - 0.05, 0.18],
        turn,
        BUILDING_COLORS.post,
      );
    }
  }
  addBox(
    list,
    local(0, floor - 0.15, 0.35),
    [side + 0.3, 0.15, side + 1.0],
    turn,
    BUILDING_COLORS.plank,
    true,
  );
  // The walls: woven bamboo between darker corner posts.
  const wallInset = 0.1;
  const corners = [
    local(-half + wallInset, floor, half - wallInset),
    local(half - wallInset, floor, half - wallInset),
    local(half - wallInset, floor, -half + wallInset),
    local(-half + wallInset, floor, -half + wallInset),
  ];
  const high = corners.map((c): Vec3 => [c[0], floor + wall, c[2]]);
  list.withSurface(ISLAND_SURFACES.bamboo, () =>
    addBand(list, corners, high, [
      BUILDING_COLORS.bamboo,
      mix(BUILDING_COLORS.bamboo, BUILDING_COLORS.bambooDark, 0.25),
    ]),
  );
  for (const c of corners) {
    addBox(list, [c[0], floor, c[2]], [0.2, wall, 0.2], turn, BUILDING_COLORS.bambooDark);
  }
  // The door in the front wall and a window in each side wall: dark openings with a frame.
  const front = half - wallInset + 0.02;
  const opening = (
    cx: number,
    cz: number,
    w: number,
    y0: number,
    y1: number,
    facing: number,
  ): void => {
    const fc = Math.cos(facing);
    const fs = Math.sin(facing);
    const p = (u: number, y: number): Vec3 => local(cx + u * fc, y, cz - u * fs);
    list.quad(p(-w / 2, y0), p(w / 2, y0), p(w / 2, y1), p(-w / 2, y1), BUILDING_COLORS.window);
    const frame = BUILDING_COLORS.bambooDark;
    list.quad(
      p(-w / 2 - 0.08, y1),
      p(w / 2 + 0.08, y1),
      p(w / 2 + 0.08, y1 + 0.08),
      p(-w / 2 - 0.08, y1 + 0.08),
      frame,
    );
  };
  opening(0, front, 0.85, floor, floor + 1.7, 0);
  opening(front, 0, 0.8, floor + 0.85, floor + 1.5, Math.PI / 2);
  opening(-front, 0, 0.8, floor + 0.85, floor + 1.5, -Math.PI / 2);
  // The roof: a pyramid of thatch with an eave that hangs past the walls, a ragged fringe, and a
  // small second roof over the top.
  const eaveY = floor + wall - 0.05;
  const r = half + eave;
  const peak: Vec3 = [x, eaveY + roof, z];
  const base = [
    local(-r, eaveY - 0.25, r),
    local(r, eaveY - 0.25, r),
    local(r, eaveY - 0.25, -r),
    local(-r, eaveY - 0.25, -r),
  ];
  list.surface = ISLAND_SURFACES.thatch;
  for (let k = 0; k < 4; k++) {
    const a = base[k]!;
    const b = base[(k + 1) % 4]!;
    const tone = mix(BUILDING_COLORS.thatch, BUILDING_COLORS.thatchDark, random() * 0.3);
    // Each face of the roof in three bands, a little bent, so that the thatch looks full.
    const bands = 3;
    for (let i = 0; i < bands; i++) {
      const t0 = i / bands;
      const t1 = (i + 1) / bands;
      const sag = (t: number): number => 0.18 * Math.sin(Math.PI * t);
      const on = (p: Vec3, t: number): Vec3 => [
        p[0] + (peak[0] - p[0]) * t,
        p[1] + (peak[1] - p[1]) * t - sag(t),
        p[2] + (peak[2] - p[2]) * t,
      ];
      list.quad(
        on(a, t0),
        on(b, t0),
        on(b, t1),
        on(a, t1),
        mix(tone, BUILDING_COLORS.thatch, i * 0.15),
      );
    }
    // The ragged fringe under the eave: small teeth of thatch.
    const teeth = 9;
    for (let i = 0; i < teeth; i++) {
      const t0 = i / teeth;
      const t1 = (i + 1) / teeth;
      const p0: Vec3 = [a[0] + (b[0] - a[0]) * t0, a[1], a[2] + (b[2] - a[2]) * t0];
      const p1: Vec3 = [a[0] + (b[0] - a[0]) * t1, a[1], a[2] + (b[2] - a[2]) * t1];
      const tip: Vec3 = [(p0[0] + p1[0]) / 2, a[1] - 0.18 - 0.1 * random(), (p0[2] + p1[2]) / 2];
      list.lit(p0, tip, p1, BUILDING_COLORS.thatchDark);
    }
  }
  // The underside of the eave.
  addCap(list, base, [x, eaveY - 0.1, z], BUILDING_COLORS.thatchDark, true);
  const capBase = ring([x, peak[1] - 0.55, z], 0.55, 4, turn + Math.PI / 4);
  addCap(list, capBase, [x, peak[1] + 0.45, z], BUILDING_COLORS.thatchDark);
  list.surface = ISLAND_SURFACES.plain;
}

/**
 * Gives the shadow casters of the lighthouse.
 *
 * @param at The foot of the tower.
 * @returns The casters.
 */
export function lighthouseCasters(at: Vec3): Caster[] {
  const { height, foot } = ISLAND_BUILDINGS.lighthouse;
  const casters: Caster[] = [];
  for (let i = 1; i <= 4; i++) {
    casters.push({
      at: [at[0], at[1] + (height * i) / 4.5, at[2]],
      radius: foot * 0.9,
      density: 0.95,
    });
  }
  return casters;
}

/**
 * Adds the lighthouse: a tower of eight sides that narrows to its top, white with red bands, a
 * gallery with a rail, a lamp room of glass, and a red roof. A small white house with a red roof
 * stands at its foot.
 *
 * @param list The triangles.
 * @param at The foot of the tower.
 */
export function addLighthouse(list: IslandFaces, at: Vec3): void {
  const { height, foot, top, bands } = ISLAND_BUILDINGS.lighthouse;
  const sides = 8;
  const steps = bands * 2 + 1;
  const rings: Vec3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    rings.push(
      ring(
        [at[0], at[1] - 0.4 + (height + 0.4) * t, at[2]],
        foot + (top - foot) * t,
        sides,
        Math.PI / 8,
      ),
    );
  }
  for (let i = 0; i < steps; i++) {
    addBand(
      list,
      rings[i]!,
      rings[i + 1]!,
      i % 2 === 1 ? BUILDING_COLORS.red : BUILDING_COLORS.white,
    );
  }
  const deckY = at[1] + height;
  // The gallery: a floor that stands out, its rail posts, and its top rail.
  const gallery = ring([at[0], deckY, at[2]], top + 0.42, sides, Math.PI / 8);
  const galleryLow = ring([at[0], deckY - 0.14, at[2]], top + 0.42, sides, Math.PI / 8);
  addBand(list, galleryLow, gallery, BUILDING_COLORS.iron);
  addCap(list, gallery, [at[0], deckY, at[2]], BUILDING_COLORS.iron);
  addCap(list, galleryLow, [at[0], deckY - 0.3, at[2]], BUILDING_COLORS.iron, true);
  const railY = deckY + 0.55;
  for (const corner of gallery) {
    addBox(list, corner, [0.05, 0.55, 0.05], 0, BUILDING_COLORS.iron);
  }
  addBand(
    list,
    ring([at[0], railY - 0.05, at[2]], top + 0.42, sides, Math.PI / 8),
    ring([at[0], railY, at[2]], top + 0.42, sides, Math.PI / 8),
    BUILDING_COLORS.iron,
  );
  // The lamp room: glass panes between thin bars, and the red roof with a ball on top.
  const roomLow = ring([at[0], deckY, at[2]], top * 0.82, sides, Math.PI / 8);
  const roomHigh = ring([at[0], deckY + 1.0, at[2]], top * 0.82, sides, Math.PI / 8);
  for (let k = 0; k < sides; k++) {
    const j = (k + 1) % sides;
    list.add(roomLow[k]!, roomLow[j]!, roomHigh[j]!, BUILDING_COLORS.glass);
    list.add(roomLow[k]!, roomHigh[j]!, roomHigh[k]!, BUILDING_COLORS.glass);
    addBox(list, roomLow[k]!, [0.06, 1.0, 0.06], 0, BUILDING_COLORS.iron);
  }
  const roofBase = ring([at[0], deckY + 1.0, at[2]], top * 1.05, sides, Math.PI / 8);
  addCap(list, roofBase, [at[0], deckY + 1.85, at[2]], BUILDING_COLORS.red);
  addCap(list, roofBase, [at[0], deckY + 0.95, at[2]], BUILDING_COLORS.iron, true);
  addBall(list, [at[0], deckY + 1.95, at[2]], [0.12, 0.12, 0.12], BUILDING_COLORS.iron);
  // The house of the keeper, on a base of stone that goes down into the rocks of the point.
  const house: Vec3 = [at[0] + 1.6, at[1] - 0.15, at[2] + 0.5];
  addBox(list, [house[0], house[1] - 1.4, house[2]], [2.8, 1.45, 2.2], 0.5, BUILDING_COLORS.rock);
  addBox(list, house, [2.6, 1.9, 2.0], 0.5, BUILDING_COLORS.white);
  const turn = 0.5;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (lx: number, y: number, lz: number): Vec3 => [
    house[0] + lx * cos + lz * sin,
    y,
    house[2] - lx * sin + lz * cos,
  ];
  const eave = house[1] + 1.9;
  const ridge = eave + 1.0;
  const front = [
    local(-1.5, eave, 1.2),
    local(1.5, eave, 1.2),
    local(1.5, ridge, 0),
    local(-1.5, ridge, 0),
  ];
  const back = [
    local(1.5, eave, -1.2),
    local(-1.5, eave, -1.2),
    local(-1.5, ridge, 0),
    local(1.5, ridge, 0),
  ];
  list.quad(front[0]!, front[1]!, front[2]!, front[3]!, BUILDING_COLORS.red);
  list.quad(back[0]!, back[1]!, back[2]!, back[3]!, BUILDING_COLORS.red);
  list.lit(
    local(1.3, eave, 1.0),
    local(1.3, eave, -1.0),
    local(1.3, ridge, 0),
    BUILDING_COLORS.white,
  );
  list.lit(
    local(-1.3, eave, -1.0),
    local(-1.3, eave, 1.0),
    local(-1.3, ridge, 0),
    BUILDING_COLORS.white,
  );
  const door = (lx: number, w: number, y0: number, y1: number): void => {
    list.quad(
      local(lx - w / 2, y0, 1.01),
      local(lx + w / 2, y0, 1.01),
      local(lx + w / 2, y1, 1.01),
      local(lx - w / 2, y1, 1.01),
      BUILDING_COLORS.hullBlue,
    );
  };
  door(-0.5, 0.6, house[1], house[1] + 1.4);
  door(0.55, 0.55, house[1] + 0.8, house[1] + 1.35);
}

/**
 * Adds a low-poly rock: a ball with bumps, wider than high, half in the ground.
 *
 * @param list The triangles.
 * @param at The middle of its foot.
 * @param size The radius, in meters.
 * @param seed The seed.
 */
export function addRock(list: IslandFaces, at: Vec3, size: number, seed: number): void {
  const random = randomOf(seed);
  const tone = mix(BUILDING_COLORS.rock, BUILDING_COLORS.rockDark, random());
  const squash = 0.55 + 0.3 * random();
  addBall(
    list,
    [at[0], at[1] + size * squash * 0.35, at[2]],
    [size * (0.9 + 0.3 * random()), size * squash, size * (0.9 + 0.3 * random())],
    tone,
    random,
    0.22,
  );
}

/**
 * Adds a sailboat: a white hull with a blue stripe, a mast, a mainsail, and a jib. The boat rocks
 * on the water about its pivot (`FLOAT_VERTEX` of `scene/island-shaders.ts`).
 *
 * @param list The triangles.
 * @param at The middle of the hull on the water.
 * @param turn The direction of the bow on the ground, in radians.
 * @param size The length of the hull, in meters.
 */
export function addSailboat(list: IslandFaces, at: Vec3, turn: number, size: number): void {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (along: number, y: number, across: number): Vec3 => [
    at[0] + along * sin + across * cos,
    at[1] + y,
    at[2] + along * cos - across * sin,
  ];
  const l = size / 2;
  const w = size * 0.17;
  // The hull: a deck outline with a pointed bow, and its sides down to a keel line.
  const deck = [
    local(l, 0.45 * w, 0),
    local(l * 0.45, 0.4 * w, w),
    local(-l * 0.8, 0.35 * w, w * 0.85),
    local(-l, 0.35 * w, w * 0.5),
    local(-l, 0.35 * w, -w * 0.5),
    local(-l * 0.8, 0.35 * w, -w * 0.85),
    local(l * 0.45, 0.4 * w, -w),
  ];
  const keel = deck.map((p): Vec3 => [
    p[0] + (at[0] - p[0]) * 0.55,
    at[1] - 0.25 * w,
    p[2] + (at[2] - p[2]) * 0.55,
  ]);
  const stripe = deck.map((p, k): Vec3 => [
    p[0] + (keel[k]![0] - p[0]) * 0.3,
    p[1] - 0.3 * w,
    p[2] + (keel[k]![2] - p[2]) * 0.3,
  ]);
  for (let k = 0; k < deck.length; k++) {
    const j = (k + 1) % deck.length;
    list.quad(deck[j]!, deck[k]!, stripe[k]!, stripe[j]!, BUILDING_COLORS.hull);
    list.quad(stripe[j]!, stripe[k]!, keel[k]!, keel[j]!, BUILDING_COLORS.hullBlue);
  }
  addCap(list, deck, local(0, 0.4 * w, 0), BUILDING_COLORS.plankLight);
  // The mast and the sails.
  const mastFoot = local(l * 0.15, 0.4 * w, 0);
  const mastTop = local(l * 0.15, size * 1.15, 0);
  addBox(list, mastFoot, [0.06, mastTop[1] - mastFoot[1], 0.06], turn, BUILDING_COLORS.iron);
  const boom = local(-l * 0.75, size * 0.14, 0.05);
  list.litSunward(
    local(l * 0.13, size * 0.14, 0.05),
    boom,
    local(l * 0.13, size * 1.1, 0.05),
    BUILDING_COLORS.sail,
  );
  list.litSunward(
    local(l * 0.17, size * 1.05, -0.05),
    local(l * 0.95, 0.5 * w, -0.05),
    local(l * 0.17, size * 0.18, -0.05),
    mix(BUILDING_COLORS.sail, [0.9, 0.5, 0.2], 0.15),
  );
}

/**
 * Adds an outrigger canoe on the sand: a narrow dark hull with a float on two booms at one side.
 *
 * @param list The triangles.
 * @param at The middle of the hull on the sand.
 * @param turn The direction of the bow on the ground, in radians.
 */
export function addCanoe(list: IslandFaces, at: Vec3, turn: number): void {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (along: number, y: number, across: number): Vec3 => [
    at[0] + along * sin + across * cos,
    at[1] + y,
    at[2] + along * cos - across * sin,
  ];
  const l = 2.4;
  const w = 0.32;
  const rim = [
    local(l, 0.42, 0),
    local(l * 0.5, 0.36, w),
    local(-l * 0.5, 0.36, w),
    local(-l, 0.42, 0),
    local(-l * 0.5, 0.36, -w),
    local(l * 0.5, 0.36, -w),
  ];
  const low = rim.map((p): Vec3 => [
    p[0] + (at[0] - p[0]) * 0.35,
    at[1] + 0.02,
    p[2] + (at[2] - p[2]) * 0.35,
  ]);
  for (let k = 0; k < rim.length; k++) {
    const j = (k + 1) % rim.length;
    list.quad(rim[j]!, rim[k]!, low[k]!, low[j]!, BUILDING_COLORS.canoe);
  }
  const inner = rim.map((p): Vec3 => [
    p[0] + (at[0] - p[0]) * 0.2,
    at[1] + 0.2,
    p[2] + (at[2] - p[2]) * 0.2,
  ]);
  for (let k = 0; k < rim.length; k++) {
    const j = (k + 1) % rim.length;
    list.quad(rim[k]!, rim[j]!, inner[j]!, inner[k]!, mix(BUILDING_COLORS.canoe, [0, 0, 0], 0.4));
  }
  addCap(list, inner, local(0, 0.18, 0), mix(BUILDING_COLORS.canoe, [0, 0, 0], 0.5));
  for (const along of [-0.8, 0.8]) {
    const p = local(along, 0.38, 0);
    const q = local(along, 0.3, 1.1);
    addBox(
      list,
      [(p[0] + q[0]) / 2, 0.3 + at[1], (p[2] + q[2]) / 2],
      [1.15, 0.06, 0.07],
      turn,
      BUILDING_COLORS.plankLight,
    );
  }
  const float = local(0, 0.05, 1.1);
  addBox(list, [float[0], at[1] + 0.02, float[2]], [0.16, 0.16, 2.6], turn, BUILDING_COLORS.plank);
}

/**
 * Adds a surfboard that stands in the sand: a long rounded board with a stripe, a little tilted.
 *
 * @param list The triangles.
 * @param at The point where it goes into the sand.
 * @param turn The direction of its face on the ground, in radians.
 * @param tilt The tilt from upright, in radians.
 * @param index The index of its colors.
 */
export function addSurfboard(
  list: IslandFaces,
  at: Vec3,
  turn: number,
  tilt: number,
  index: number,
): void {
  const [color, stripe] = BOARD_COLORS[index % BOARD_COLORS.length]!;
  const length = 2.1;
  const width = 0.5;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const up = Math.cos(tilt);
  const lean = Math.sin(tilt);
  const local = (across: number, along: number, depth: number): Vec3 => [
    at[0] + across * cos + (depth + along * lean) * sin,
    at[1] - 0.35 + along * up,
    at[2] - across * sin + (depth + along * lean) * cos,
  ];
  const steps = 8;
  const outline: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const half = (width / 2) * Math.sin(Math.PI * (0.06 + 0.88 * t)) ** 0.6;
    outline.push([half, length * t]);
  }
  for (let i = 0; i < steps; i++) {
    const [h0, y0] = outline[i]!;
    const [h1, y1] = outline[i + 1]!;
    const tone = i === 3 || i === 4 ? stripe : color;
    for (const face of [1, -1]) {
      const d = face * 0.035;
      const a = local(-h0, y0, d);
      const b = local(h0, y0, d);
      const c = local(h1, y1, d);
      const e = local(-h1, y1, d);
      if (face > 0) {
        list.quad(a, b, c, e, tone);
      } else {
        list.quad(b, a, e, c, tone);
      }
    }
    for (const sign of [-1, 1]) {
      const a = local(sign * h0, y0, 0.035);
      const b = local(sign * h1, y1, 0.035);
      const c = local(sign * h1, y1, -0.035);
      const e = local(sign * h0, y0, -0.035);
      if (sign > 0) {
        list.quad(a, e, c, b, color);
      } else {
        list.quad(a, b, c, e, color);
      }
    }
  }
}

/**
 * Adds a boardwalk on the sand: planks across a path, each on the sand at its own height, with
 * small gaps and its own tone, and two rails of wood under the planks at the sides.
 *
 * @param list The triangles.
 * @param from The start of the path on the ground (x, z).
 * @param to The end of the path on the ground (x, z).
 * @param width The width, in meters.
 * @param floorAt The height of the ground at a point.
 */
export function addBoardwalk(
  list: IslandFaces,
  from: readonly [number, number],
  to: readonly [number, number],
  width: number,
  floorAt: (x: number, z: number) => number,
): void {
  const random = randomOf(2468);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / length;
  const uz = (to[1] - from[1]) / length;
  // The side +1 lies to the left of the walk, seen along it from above, so that each face of a
  // plank faces out.
  const sx = uz;
  const sz = -ux;
  const plank = 0.26;
  const count = Math.floor(length / plank);
  const at = (t: number, side: number, lift: number): Vec3 => {
    const x = from[0] + ux * t + sx * side * (width / 2);
    const z = from[1] + uz * t + sz * side * (width / 2);
    return [x, floorAt(x, z) + lift, z];
  };
  for (let i = 0; i < count; i++) {
    const a = i * plank;
    const b = a + plank - 0.035;
    const lift = 0.05 + (random() - 0.5) * 0.012;
    const color = mix(BUILDING_COLORS.driftwood, BUILDING_COLORS.plankLight, 0.4 * random());
    // A plank is a little shorter or longer at each end, as on a walk built by hand.
    const left = -1 - 0.06 * random();
    const right = 1 + 0.06 * random();
    const side = mix(BUILDING_COLORS.driftwood, BUILDING_COLORS.driftwoodDark, 0.5);
    list.quad(at(a, right, lift), at(a, left, lift), at(b, left, lift), at(b, right, lift), color);
    list.quad(at(a, left, lift), at(a, left, 0), at(b, left, 0), at(b, left, lift), side);
    list.quad(at(b, right, lift), at(b, right, 0), at(a, right, 0), at(a, right, lift), side);
    list.quad(at(a, right, lift), at(a, right, 0), at(a, left, 0), at(a, left, lift), side);
    list.quad(at(b, left, lift), at(b, left, 0), at(b, right, 0), at(b, right, lift), side);
  }
}

/**
 * Adds a starfish on the sand: a flat star of five arms with a low middle.
 *
 * @param list The triangles.
 * @param at The middle on the sand.
 * @param size The radius, in meters.
 * @param turn The turn, in radians.
 */
export function addStarfish(list: IslandFaces, at: Vec3, size: number, turn: number): void {
  const middle: Vec3 = [at[0], at[1] + size * 0.25, at[2]];
  for (let k = 0; k < 5; k++) {
    const a = turn + (k / 5) * Math.PI * 2;
    const b = a + Math.PI / 5;
    const tip: Vec3 = [at[0] + Math.sin(a) * size, at[1] + 0.01, at[2] + Math.cos(a) * size];
    const notch: Vec3 = [
      at[0] + Math.sin(b) * size * 0.38,
      at[1] + 0.02,
      at[2] + Math.cos(b) * size * 0.38,
    ];
    const prev: Vec3 = [
      at[0] + Math.sin(a - Math.PI / 5) * size * 0.38,
      at[1] + 0.02,
      at[2] + Math.cos(a - Math.PI / 5) * size * 0.38,
    ];
    list.lit(middle, prev, tip, BUILDING_COLORS.starfish);
    list.lit(middle, tip, notch, mix(BUILDING_COLORS.starfish, [1, 0.6, 0.3], 0.2));
  }
}

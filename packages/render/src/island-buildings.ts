import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { mix } from './christmas-town-mesh.ts';
import {
  ISLAND_CASTS,
  BOULDER,
  ISLAND_SURFACES,
  addBall,
  addBand,
  addBoulder,
  addCap,
  ring,
} from './island-mesh.ts';
import type { Caster, IslandFaces, IslandSurface } from './island-mesh.ts';

/**
 * The buildings and the props of the sunny island (design 4.5, venues): a wooden pier with huts
 * on stilts over the lagoon, a lighthouse on the rocky point, boats, surfboards, a parasol with a
 * lounger, rocks, driftwood, and starfish. The values are in meters.
 */
export const ISLAND_BUILDINGS = {
  /**
   * The pier: its width, the height of its deck above the water, the spacing of its posts, and
   * the width of a plank with its gap.
   */
  pier: { width: 1.7, deck: 0.95, spacing: 2.2, plank: 0.24 },
  /** A hut on stilts: the side of its floor, the height of its walls, and of its roof. */
  hut: { side: 3.3, wall: 2.0, roof: 2.5, eave: 0.75 },
  /**
   * The lighthouse: the height of its tower, the radius of its foot and of its top, and the
   * number of red bands.
   */
  lighthouse: { height: 6.4, foot: 0.9, top: 0.58, bands: 3 },
  /**
   * A door or a window of a painted wall: how far the front of its frame and its pane stand out of
   * the wall. The pane lies between the wall and the front of the frame. Reason: a pane in the
   * plane of its frame, or a few millimeters from the wall, has almost the depth of the face
   * behind it, and the two faces flickered in stripes.
   */
  opening: { frame: 0.05, pane: 0.025 },
} as const;

/** The colors of the buildings and the props, as base colors in linear values. */
export const BUILDING_COLORS = {
  plank: [0.19, 0.082, 0.036],
  plankLight: [0.335, 0.158, 0.074],
  post: [0.135, 0.063, 0.032],
  rope: [0.5, 0.4, 0.24],
  bamboo: [0.33, 0.22, 0.09],
  bambooDark: [0.17, 0.1, 0.042],
  thatch: [0.26, 0.17, 0.068],
  thatchDark: [0.13, 0.08, 0.034],
  window: [0.02, 0.016, 0.012],
  glassSky: [0.16, 0.36, 0.62],
  glassDeep: [0.012, 0.03, 0.05],
  white: [0.85, 0.84, 0.8],
  red: [0.46, 0.022, 0.018],
  roofRed: [0.36, 0.035, 0.022],
  glass: [1.4, 1.25, 0.8],
  iron: [0.03, 0.03, 0.035],
  rock: [0.27, 0.25, 0.22],
  rockDark: [0.13, 0.122, 0.108],
  hull: [0.82, 0.8, 0.74],
  hullBlue: [0.02, 0.12, 0.42],
  sail: [0.95, 0.93, 0.86],
  canoe: [0.35, 0.16, 0.06],
  starfish: [0.9, 0.22, 0.05],
  driftwood: [0.5, 0.41, 0.31],
  driftwoodDark: [0.3, 0.23, 0.16],
  cloth: [0.0, 0.42, 0.42],
  clothCoral: [0.9, 0.2, 0.1],
  clothYellow: [0.95, 0.62, 0.05],
  pennant: [1.5, 0.16, 0.08],
  crab: [0.7, 0.07, 0.03],
  lantern: [0.105, 0.052, 0.028],
  lanternGlass: [5.2, 2.6, 0.6],
  lanternGlassLow: [1.1, 0.34, 0.04],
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

/**
 * Adds a thin bar between two points, such as a rope, a brace, or a pole: a prism with no caps.
 *
 * @param list The triangles.
 * @param a The first end.
 * @param b The second end.
 * @param radius The radius, in meters.
 * @param color The linear base color.
 * @param sides The number of sides. The default is 3.
 */
function addBar(list: IslandFaces, a: Vec3, b: Vec3, radius: number, color: Rgb, sides = 3): void {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const axis: Vec3 = [d[0] / l, d[1] / l, d[2] / l];
  // A direction across the bar: from the vertical, or from x for a bar that stands up.
  const hint: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const ux = axis[1] * hint[2] - axis[2] * hint[1];
  const uy = axis[2] * hint[0] - axis[0] * hint[2];
  const uz = axis[0] * hint[1] - axis[1] * hint[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  const u: Vec3 = [ux / ul, uy / ul, uz / ul];
  const v: Vec3 = [
    axis[1] * u[2] - axis[2] * u[1],
    axis[2] * u[0] - axis[0] * u[2],
    axis[0] * u[1] - axis[1] * u[0],
  ];
  const around = (p: Vec3): Vec3[] =>
    Array.from({ length: sides }, (_, k): Vec3 => {
      const angle = (k / sides) * Math.PI * 2;
      const cos = Math.cos(angle) * radius;
      const sin = Math.sin(angle) * radius;
      return [
        p[0] + u[0] * cos + v[0] * sin,
        p[1] + u[1] * cos + v[1] * sin,
        p[2] + u[2] * cos + v[2] * sin,
      ];
    });
  addBand(list, around(a), around(b), color);
}

/**
 * Adds a rope that hangs between two points, in three parts.
 *
 * @param list The triangles.
 * @param a The first end.
 * @param b The second end.
 * @param sag The depth of the middle of the rope below its ends, in meters.
 */
function addRope(list: IslandFaces, a: Vec3, b: Vec3, sag: number): void {
  const points: Vec3[] = [];
  const parts = 3;
  for (let i = 0; i <= parts; i++) {
    const t = i / parts;
    points.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  for (let i = 0; i < parts; i++) {
    addBar(list, points[i]!, points[i + 1]!, 0.028, BUILDING_COLORS.rope);
  }
}

/**
 * Adds a lantern that stands on a post: a base, four panes of glass that glow warm between corner
 * bars of dark wood, a roof of four faces that stands out over the glass, and a knob on top. The
 * glass has its color with no light of the sun, so it glows in each light.
 *
 * @param list The triangles.
 * @param at The middle of the foot of the lantern.
 * @param size The width of the glass, in meters. The lantern is about 1.9 times as high.
 */
export function addLantern(list: IslandFaces, at: Vec3, size: number): void {
  const frame = BUILDING_COLORS.lantern;
  const turn = Math.PI / 4;
  const reach = (size / 2) * Math.SQRT2;
  const foot = size * 0.16;
  const low = at[1] + foot;
  const high = low + size;
  addBox(list, at, [size * 1.2, foot, size * 1.2], 0, frame, true);
  const lowRing = ring([at[0], low, at[2]], reach, 4, turn);
  const highRing = ring([at[0], high, at[2]], reach, 4, turn);
  // The flame lights the glass from its middle, so the glass is a deep amber at its foot and a
  // bright warm yellow at its top.
  const amber = BUILDING_COLORS.lanternGlassLow;
  const glow = BUILDING_COLORS.lanternGlass;
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    list.addColors(lowRing[k]!, lowRing[j]!, highRing[j]!, [amber, amber, glow]);
    list.addColors(lowRing[k]!, highRing[j]!, highRing[k]!, [amber, glow, glow]);
    addBar(list, lowRing[k]!, highRing[k]!, size * 0.085, frame, 4);
  }
  const eave = ring([at[0], high, at[2]], reach * 1.45, 4, turn);
  const peak: Vec3 = [at[0], high + size * 0.5, at[2]];
  addCap(list, eave, peak, frame);
  addCap(list, eave, [at[0], high - size * 0.04, at[2]], frame, true);
  addBox(
    list,
    [peak[0], peak[1] - size * 0.14, peak[2]],
    [size * 0.2, size * 0.3, size * 0.2],
    0,
    frame,
  );
}

/** The plan of the pier: its path on the water and its huts. */
export interface PierPlan {
  /** The points of the middle line of the deck, from the beach out. */
  readonly path: readonly (readonly [number, number])[];
  /** The middle of each hut on the floor (x, z), and the turn of its door toward the pier. */
  readonly huts: readonly (readonly [number, number, number])[];
}

/**
 * Gives the color of one plank of the wood of the island: its own tone between the two colors of
 * a plank. The pier, the boardwalk, and the steps of the deck use it, so they are one wood.
 *
 * @param random The seeded random source.
 * @returns The linear base color.
 */
function plankColor(random: () => number): Rgb {
  return mix(BUILDING_COLORS.plank, BUILDING_COLORS.plankLight, random());
}

/**
 * Adds the top of a plank, or of a floor of planks: a quad of weathered wood that takes the
 * shadows of the shadow map. The bake gives it the full light of the sun. A quad wider than one
 * plank shows planks of the width of a plank of the pier. The `uv` holds the place along the
 * planks from their middle, in meters, so that the nails of all planks stand in lines. Across the
 * planks, it holds the number of the plank from a start of its own, which gives each plank its own
 * grain.
 *
 * @param list The triangles.
 * @param corners The four corners, counterclockwise from above. The first edge runs along the plank.
 * @param color The linear base color.
 * @param surface The kind of surface: `planks` over the water, or `walk` on the sand.
 * @param seed A number from 0 that sets the grain of the planks.
 */
function addPlankTop(
  list: IslandFaces,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  color: Rgb,
  surface: IslandSurface,
  seed: number,
): void {
  const [p, q, r, s] = corners;
  const half = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 2;
  const width = Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]);
  // The shader takes the start of the planks as a multiple of 32, and the end stays below the
  // next whole number, so that the last plank keeps its number at its edge.
  const start = 32 * (Math.floor(seed * 3.5) % 32);
  const end = start + Math.max(1, Math.round(width / ISLAND_BUILDINGS.pier.plank)) - 1e-3;
  const bake = list.bake;
  const cast = list.cast;
  list.bake = null;
  list.cast = ISLAND_CASTS.none;
  list.withSurface(surface, () =>
    list.quad(p, q, r, s, color, [
      [-half, start],
      [half, start],
      [half, end],
      [-half, end],
    ]),
  );
  list.bake = bake;
  list.cast = cast;
}

/**
 * Adds the pier: a deck of planks on posts, from the beach out over the lagoon, with a rail of
 * posts and ropes at each side, and a lantern on each third post.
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
  const { width, deck, spacing, plank } = ISLAND_BUILDINGS.pier;
  const top = water + deck;
  const random = mulberry32(321);
  for (let s = 0; s < plan.path.length - 1; s++) {
    const [x0, z0] = plan.path[s]!;
    const [x1, z1] = plan.path[s + 1]!;
    const length = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / length;
    const uz = (z1 - z0) / length;
    const sx = -uz;
    const sz = ux;
    // The planks: across the deck, each with its own tone, its own length, and a small tilt.
    const count = Math.floor(length / plank);
    for (let i = 0; i < count; i++) {
      const a = i * plank;
      const b = a + plank - 0.025;
      const lift = (random() - 0.5) * 0.02;
      const left = -1 - 0.05 * random();
      const right = 1 + 0.05 * random();
      const at = (t: number, side: number, y: number): Vec3 => [
        x0 + ux * t + sx * side * (width / 2),
        y,
        z0 + uz * t + sz * side * (width / 2),
      ];
      const color = plankColor(random);
      addPlankTop(
        list,
        [
          at(a, left, top + lift),
          at(a, right, top + lift),
          at(b, right, top + lift),
          at(b, left, top + lift),
        ],
        color,
        ISLAND_SURFACES.planks,
        random() * 9,
      );
      list.withSurface(ISLAND_SURFACES.timber, () => {
        list.quad(
          at(a, left, top - 0.08),
          at(a, left, top + lift),
          at(b, left, top + lift),
          at(b, left, top - 0.08),
          BUILDING_COLORS.post,
        );
        list.quad(
          at(b, right, top - 0.08),
          at(b, right, top + lift),
          at(a, right, top + lift),
          at(a, right, top - 0.08),
          BUILDING_COLORS.post,
        );
      });
    }
    // The posts: into the water, and up past the deck for the rail, with a rope from post to post.
    const posts = Math.max(1, Math.round(length / spacing));
    for (const side of [-1, 1]) {
      let before: Vec3 | null = null;
      for (let i = 0; i <= posts; i++) {
        const t = (i / posts) * length;
        const x = x0 + ux * t + sx * side * (width / 2 + 0.05);
        const z = z0 + uz * t + sz * side * (width / 2 + 0.05);
        const tall = top + 0.66 + 0.06 * random();
        if (i < posts || s === plan.path.length - 2) {
          const foot = Math.min(water - 0.6, floorAt(x, z) - 0.2);
          list.withSurface(ISLAND_SURFACES.wood, () =>
            addBox(
              list,
              [x, foot, z],
              [0.16, tall - foot, 0.16],
              Math.atan2(ux, uz),
              BUILDING_COLORS.post,
            ),
          );
        }
        if (i % 3 === 0 && (i < posts || s === plan.path.length - 2)) {
          addLantern(list, [x, tall, z], 0.19);
        }
        const knot: Vec3 = [x, tall - 0.1, z];
        if (before) {
          list.cast = ISLAND_CASTS.tall;
          addRope(list, before, knot, 0.14);
          list.cast = ISLAND_CASTS.low;
        }
        before = knot;
      }
    }
    // A beam under each edge of the deck.
    for (const side of [-1, 1]) {
      const c: Vec3 = [
        (x0 + x1) / 2 + sx * side * (width / 2 - 0.12),
        top - 0.2,
        (z0 + z1) / 2 + sz * side * (width / 2 - 0.12),
      ];
      list.withSurface(ISLAND_SURFACES.timber, () =>
        addBox(list, c, [0.1, 0.12, length], Math.atan2(ux, uz), BUILDING_COLORS.post),
      );
    }
  }
}

/**
 * Gives the shadow casters of a hut on stilts for the bake of the near parts.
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
 * Adds a hut on stilts: a floor on braced posts over the water, with a terrace, a rail, and a
 * ladder. Its walls are woven bamboo with a door, a cloth in the door, and two windows under
 * flaps of thatch. Its roof of thatch has two layers, a ragged eave, and a small cap.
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
  const random = mulberry32(seed);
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
  // The stilts, with a brace between each two at the sides, and the floor with its terrace in
  // front of the door.
  list.withSurface(ISLAND_SURFACES.wood, () => {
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
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 0]) {
        addBar(
          list,
          local(sx * (half - 0.15), water + 0.12, sz * (half - 0.15)),
          local(sx * (half - 0.15), floor - 0.2, (sz + 1) * (half - 0.15)),
          0.05,
          BUILDING_COLORS.post,
        );
      }
    }
  });
  const deckHalf = half + 0.15;
  const front = half + 0.85;
  list.withSurface(ISLAND_SURFACES.timber, () =>
    addBox(
      list,
      local(0, floor - 0.15, 0.35),
      [deckHalf * 2, 0.13, side + 1.0],
      turn,
      BUILDING_COLORS.plank,
      true,
    ),
  );
  addPlankTop(
    list,
    [
      local(-deckHalf, floor, front),
      local(deckHalf, floor, front),
      local(deckHalf, floor, -deckHalf),
      local(-deckHalf, floor, -deckHalf),
    ],
    mix(BUILDING_COLORS.plank, BUILDING_COLORS.plankLight, 0.6),
    ISLAND_SURFACES.planks,
    seed,
  );
  list.cast = ISLAND_CASTS.tall;
  // The walls: woven bamboo between darker corner posts, darker under the eave.
  const wallInset = 0.1;
  const corners = [
    local(-half + wallInset, floor, half - wallInset),
    local(half - wallInset, floor, half - wallInset),
    local(half - wallInset, floor, -half + wallInset),
    local(-half + wallInset, floor, -half + wallInset),
  ];
  list.withSurface(ISLAND_SURFACES.bamboo, () => {
    for (let k = 0; k < 4; k++) {
      const a = corners[k]!;
      const b = corners[(k + 1) % 4]!;
      const base =
        k % 2 === 0
          ? BUILDING_COLORS.bamboo
          : mix(BUILDING_COLORS.bamboo, BUILDING_COLORS.bambooDark, 0.25);
      const shade = mix(base, [0, 0, 0], 0.55);
      const a1: Vec3 = [a[0], floor + wall, a[2]];
      const b1: Vec3 = [b[0], floor + wall, b[2]];
      list.litEach(a, b, b1, [base, base, shade]);
      list.litEach(a, b1, a1, [base, shade, shade]);
    }
  });
  list.withSurface(ISLAND_SURFACES.wood, () => {
    for (const c of corners) {
      addBox(list, [c[0], floor, c[2]], [0.2, wall, 0.2], turn, BUILDING_COLORS.bambooDark);
    }
  });
  // The door in the front wall and a window in each side wall: dark openings with a frame. A
  // cloth hangs in the door, and a flap of thatch on two sticks keeps the sun from each window.
  const face = half - wallInset + 0.02;
  const cloth = [BUILDING_COLORS.cloth, BUILDING_COLORS.clothCoral, BUILDING_COLORS.clothYellow][
    seed % 3
  ]!;
  const opening = (
    cx: number,
    cz: number,
    w: number,
    y0: number,
    y1: number,
    facing: number,
    door: boolean,
  ): void => {
    const fc = Math.cos(facing);
    const fs = Math.sin(facing);
    const p = (u: number, y: number, out = 0): Vec3 =>
      local(cx + u * fc + out * fs, y, cz - u * fs + out * fc);
    list.quad(p(-w / 2, y0), p(w / 2, y0), p(w / 2, y1), p(-w / 2, y1), BUILDING_COLORS.window);
    const frame = BUILDING_COLORS.bambooDark;
    for (const sign of [-1, 1]) {
      addBar(
        list,
        p(sign * (w / 2 + 0.04), y0, 0.03),
        p(sign * (w / 2 + 0.04), y1 + 0.06, 0.03),
        0.045,
        frame,
      );
    }
    addBar(list, p(-w / 2 - 0.1, y1 + 0.05, 0.03), p(w / 2 + 0.1, y1 + 0.05, 0.03), 0.05, frame);
    if (door) {
      // The cloth: tied to one side, so a part of the door stays open.
      list.addColors(
        p(-w / 2, y1, 0.02),
        p(w / 2, y1, 0.02),
        p(-w / 2 + 0.12, y0 + 0.25, 0.05),
        [cloth, mix(cloth, [0, 0, 0], 0.3), mix(cloth, [0, 0, 0], 0.15)],
        [0, 0, 0.05],
      );
      list.addColors(
        p(w / 2, y1, 0.02),
        p(-w / 2 + 0.3, y0 + 0.85, 0.05),
        p(-w / 2 + 0.12, y0 + 0.25, 0.05),
        [mix(cloth, [0, 0, 0], 0.3), mix(cloth, [0, 0, 0], 0.4), mix(cloth, [0, 0, 0], 0.15)],
        [0, 0.04, 0.05],
      );
    } else {
      addBar(list, p(-w / 2 - 0.1, y0 - 0.03, 0.03), p(w / 2 + 0.1, y0 - 0.03, 0.03), 0.05, frame);
      const flap = [
        p(-w / 2 - 0.08, y1 + 0.08, 0.04),
        p(w / 2 + 0.08, y1 + 0.08, 0.04),
        p(w / 2 + 0.08, y1 - 0.2, 0.62),
        p(-w / 2 - 0.08, y1 - 0.2, 0.62),
      ];
      list.withSurface(ISLAND_SURFACES.thatch, () => {
        list.quad(flap[0]!, flap[3]!, flap[2]!, flap[1]!, BUILDING_COLORS.thatch);
        list.quad(flap[0]!, flap[1]!, flap[2]!, flap[3]!, BUILDING_COLORS.thatchDark);
      });
      for (const sign of [-1, 1]) {
        addBar(list, p(sign * w * 0.4, y0, 0.04), p(sign * w * 0.4, y1 - 0.2, 0.6), 0.02, frame);
      }
    }
  };
  opening(0, face, 0.85, floor, floor + 1.7, 0, true);
  opening(face, 0, 0.8, floor + 0.85, floor + 1.5, Math.PI / 2, false);
  opening(-face, 0, 0.8, floor + 0.85, floor + 1.5, -Math.PI / 2, false);

  // The roof: a wide lower layer of thatch with an eave that hangs past the walls and a ragged
  // fringe, a steep upper layer that lies over it, and a small cap over the top.
  const eaveY = floor + wall - 0.05;
  const r = half + eave;
  const peak: Vec3 = [x, eaveY + roof, z];
  const square = (radius: number, y: number): Vec3[] => [
    local(-radius, y, radius),
    local(radius, y, radius),
    local(radius, y, -radius),
    local(-radius, y, -radius),
  ];
  const base = square(r, eaveY - 0.25);
  const waist = square(half * 0.62, eaveY + roof * 0.3);
  const skirt = square(half * 0.62 + 0.2, eaveY + roof * 0.3 - 0.06);
  list.surface = ISLAND_SURFACES.thatch;
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    const tone = mix(BUILDING_COLORS.thatch, BUILDING_COLORS.thatchDark, random() * 0.3);
    list.quad(base[k]!, base[j]!, waist[j]!, waist[k]!, tone);
    // The upper layer, a little bent, so that the thatch looks full.
    const bend = (p: Vec3): Vec3 => [
      p[0] + (peak[0] - p[0]) * 0.5,
      p[1] + (peak[1] - p[1]) * 0.5 - 0.14,
      p[2] + (peak[2] - p[2]) * 0.5,
    ];
    const light = mix(tone, BUILDING_COLORS.thatch, 0.3);
    list.quad(skirt[k]!, skirt[j]!, bend(skirt[j]!), bend(skirt[k]!), light);
    list.lit(bend(skirt[k]!), bend(skirt[j]!), peak, light);
    // The dark edge under the upper layer.
    list.quad(waist[k]!, waist[j]!, skirt[j]!, skirt[k]!, BUILDING_COLORS.thatchDark);
    // The ragged fringe under the eave: small teeth of thatch.
    const a = base[k]!;
    const b = base[j]!;
    const teeth = 9;
    for (let i = 0; i < teeth; i++) {
      const t0 = i / teeth;
      const t1 = (i + 1) / teeth;
      const p0: Vec3 = [a[0] + (b[0] - a[0]) * t0, a[1], a[2] + (b[2] - a[2]) * t0];
      const p1: Vec3 = [a[0] + (b[0] - a[0]) * t1, a[1], a[2] + (b[2] - a[2]) * t1];
      const tip: Vec3 = [(p0[0] + p1[0]) / 2, a[1] - 0.18 - 0.12 * random(), (p0[2] + p1[2]) / 2];
      list.lit(p0, tip, p1, BUILDING_COLORS.thatchDark);
    }
  }
  // The underside of the eave.
  addCap(list, base, [x, eaveY - 0.1, z], BUILDING_COLORS.thatchDark, true);
  const capBase = ring([x, peak[1] - 0.55, z], 0.55, 4, turn + Math.PI / 4);
  addCap(list, capBase, [x, peak[1] + 0.5, z], BUILDING_COLORS.thatchDark);
  list.surface = ISLAND_SURFACES.plain;
  // The poles of the hips, which hold the thatch at the four corners of the roof.
  for (let k = 0; k < 4; k++) {
    const b = base[k]!;
    const m = skirt[k]!;
    const middle: Vec3 = [m[0], m[1] + 0.07, m[2]];
    addBar(list, [b[0], b[1] + 0.06, b[2]], middle, 0.04, BUILDING_COLORS.bambooDark);
    addBar(list, middle, [peak[0], peak[1] - 0.5, peak[2]], 0.04, BUILDING_COLORS.bambooDark);
  }

  // The rail of the terrace at the two sides of the door, with a cloth over it, and a ladder
  // from the terrace down into the water.
  const railY = floor + 0.7;
  list.withSurface(ISLAND_SURFACES.wood, () => {
    for (const sign of [-1, 1]) {
      const outer = local(sign * deckHalf * 0.94, floor, front - 0.08);
      const inner = local(sign * 0.75, floor, front - 0.08);
      addBox(list, outer, [0.1, 0.72, 0.1], turn, BUILDING_COLORS.post);
      addBox(list, inner, [0.1, 0.72, 0.1], turn, BUILDING_COLORS.post);
      addBar(
        list,
        [outer[0], railY, outer[2]],
        [inner[0], railY, inner[2]],
        0.04,
        BUILDING_COLORS.plankLight,
      );
      addBar(
        list,
        [outer[0], railY, outer[2]],
        local(sign * deckHalf * 0.94, railY, half),
        0.04,
        BUILDING_COLORS.plankLight,
      );
    }
    for (const sign of [-1, 1]) {
      addBar(
        list,
        local(deckHalf + 0.06, floor + 0.5, half + 0.3 + sign * 0.22),
        local(deckHalf + 0.3, water - 0.5, half + 0.3 + sign * 0.22),
        0.035,
        BUILDING_COLORS.post,
      );
    }
    for (let i = 0; i < 4; i++) {
      const t = 0.3 + i * 0.17;
      const y = floor + 0.5 + (water - 0.5 - floor - 0.5) * t;
      addBar(
        list,
        local(deckHalf + 0.06 + 0.24 * t, y, half + 0.08),
        local(deckHalf + 0.06 + 0.24 * t, y, half + 0.52),
        0.03,
        BUILDING_COLORS.plankLight,
      );
    }
  });
  const towel = [BUILDING_COLORS.clothYellow, BUILDING_COLORS.cloth, BUILDING_COLORS.clothCoral][
    seed % 3
  ]!;
  const tx = -deckHalf * 0.94 + 0.35;
  list.quad(
    local(tx, railY + 0.05, front - 0.03),
    local(tx + 0.55, railY + 0.05, front - 0.03),
    local(tx + 0.55, railY - 0.42, front + 0.03),
    local(tx, railY - 0.42, front + 0.03),
    towel,
  );
  list.quad(
    local(tx + 0.55, railY + 0.05, front - 0.03),
    local(tx, railY + 0.05, front - 0.03),
    local(tx, railY - 0.3, front - 0.15),
    local(tx + 0.55, railY - 0.3, front - 0.15),
    mix(towel, [0, 0, 0], 0.2),
  );
  list.cast = ISLAND_CASTS.low;
}

/** The sizes of an opening of a wall, in meters. */
interface Opening {
  /** The width with the frame. */
  readonly width: number;
  /** The height of the lower edge. */
  readonly low: number;
  /** The height of the upper edge. */
  readonly high: number;
  /** The width of the frame at each side, at the top, and at the bottom. Zero gives no frame there. */
  readonly border: readonly [side: number, top: number, bottom: number];
}

/**
 * Adds a door or a window on a flat wall: a pane with a frame around it. The frame stands out of
 * the wall, with faces at its outer sides and at its inner sides, and the pane lies between the
 * wall and the front of the frame (`opening` of {@link ISLAND_BUILDINGS}). Thus no two faces share
 * a plane.
 *
 * @param list The triangles.
 * @param place Gives a point at the wall: across the opening from its middle, up, and out of the
 *   wall, in meters. The direction across, then up, then out is a right-handed frame.
 * @param opening The sizes of the opening.
 * @param frame The linear base color of the frame.
 * @param pane The linear base color of the pane.
 */
function addOpening(
  list: IslandFaces,
  place: (across: number, y: number, out: number) => Vec3,
  opening: Opening,
  frame: Rgb,
  pane: Rgb,
): void {
  const { frame: front, pane: back } = ISLAND_BUILDINGS.opening;
  const { width, low, high } = opening;
  const [side, top, bottom] = opening.border;
  const half = width / 2;
  const inner = half - side;
  const paneLow = low + bottom;
  const paneHigh = high - top;
  // A face across the opening, at one distance out of the wall.
  const flat = (a0: number, a1: number, y0: number, y1: number, out: number, color: Rgb): void => {
    list.quad(
      place(a0, y0, out),
      place(a1, y0, out),
      place(a1, y1, out),
      place(a0, y1, out),
      color,
    );
  };
  // An upright face along the direction out of the wall, which looks toward the side `sign`.
  const upright = (
    across: number,
    y0: number,
    y1: number,
    out: readonly [number, number],
    sign: number,
  ): void => {
    const [a, b] = sign > 0 ? [out[1], out[0]] : out;
    list.quad(
      place(across, y0, a),
      place(across, y0, b),
      place(across, y1, b),
      place(across, y1, a),
      frame,
    );
  };
  // A level face along the direction out of the wall, which looks up or down.
  const level = (
    a0: number,
    a1: number,
    y: number,
    out: readonly [number, number],
    up: boolean,
  ): void => {
    const [a, b] = up ? [out[1], out[0]] : out;
    list.quad(place(a0, y, a), place(a1, y, a), place(a1, y, b), place(a0, y, b), frame);
  };
  // The pane, and the front of the frame: a strip at each side, at the top, and at the bottom.
  flat(-inner, inner, paneLow, paneHigh, back, pane);
  flat(-half, -inner, low, high, front, frame);
  flat(inner, half, low, high, front, frame);
  flat(-inner, inner, paneHigh, high, front, frame);
  // The outer sides of the frame, from the wall to its front.
  upright(-half, low, high, [0, front], -1);
  upright(half, low, high, [0, front], 1);
  level(-half, half, high, [0, front], true);
  // The inner sides of the frame, from its front back to the pane.
  upright(-inner, paneLow, paneHigh, [back, front], 1);
  upright(inner, paneLow, paneHigh, [back, front], -1);
  level(-inner, inner, paneHigh, [back, front], false);
  if (bottom > 0) {
    flat(-inner, inner, low, paneLow, front, frame);
    level(-half, half, low, [0, front], false);
    level(-inner, inner, paneLow, [back, front], true);
  }
}

/**
 * Gives the shadow casters of the lighthouse for the bake of the near parts.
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
 * Adds the lighthouse: a tower of eight sides that narrows to its top, white with red bands, on a
 * base of stone, with a door and small windows. On top are a gallery with a rail, a lamp room of
 * glass, and a red roof with a rod. A small white house with a red roof, a chimney, and blue
 * shutters stands at its foot, and a pennant flies from a pole beside it.
 *
 * @param list The triangles.
 * @param at The foot of the tower.
 */
export function addLighthouse(list: IslandFaces, at: Vec3): void {
  const { height, foot, top, bands } = ISLAND_BUILDINGS.lighthouse;
  const sides = 8;
  const steps = bands * 2 + 1;
  const first = Math.PI / 8;
  const radiusAt = (y: number): number => foot + (top - foot) * ((y + 0.4) / (height + 0.4));
  const rings: Vec3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const y = -0.4 + (height + 0.4) * (i / steps);
    rings.push(ring([at[0], at[1] + y, at[2]], radiusAt(y), sides, first));
  }
  list.surface = ISLAND_SURFACES.paint;
  for (let i = 0; i < steps; i++) {
    addBand(
      list,
      rings[i]!,
      rings[i + 1]!,
      i % 2 === 1 ? BUILDING_COLORS.red : BUILDING_COLORS.white,
    );
  }
  list.surface = ISLAND_SURFACES.rock;
  // The base of stone, wider than the tower.
  addBand(
    list,
    ring([at[0], at[1] - 0.6, at[2]], foot + 0.32, sides, first),
    ring([at[0], at[1] + 0.35, at[2]], foot + 0.2, sides, first),
    BUILDING_COLORS.rock,
  );
  addBand(
    list,
    ring([at[0], at[1] + 0.35, at[2]], foot + 0.2, sides, first),
    ring([at[0], at[1] + 0.35, at[2]], foot - 0.06, sides, first),
    mix(BUILDING_COLORS.rock, [1, 1, 1], 0.12),
  );
  list.surface = ISLAND_SURFACES.plain;
  // The door and the windows lie on the flat sides of the tower: a side has its middle at a turn
  // of a multiple of 45°. A point of a side is across the side, up, and out of the wall.
  const onSide =
    (turn: number) =>
    (across: number, y: number, out: number): Vec3 => {
      const r = radiusAt(y) * Math.cos(Math.PI / sides) + out;
      return [
        at[0] + Math.sin(turn) * r + Math.cos(turn) * across,
        at[1] + y,
        at[2] + Math.cos(turn) * r - Math.sin(turn) * across,
      ];
    };
  addOpening(
    list,
    onSide(Math.PI / 2),
    { width: 0.6, low: 0.36, high: 1.75, border: [0.06, 0.07, 0] },
    BUILDING_COLORS.iron,
    BUILDING_COLORS.hullBlue,
  );
  for (const [turn, y] of [
    [Math.PI / 4, 2.6],
    [0, 4.3],
    [Math.PI / 2, 4.9],
    [-Math.PI / 4, 3.4],
  ] as const) {
    addOpening(
      list,
      onSide(turn),
      { width: 0.38, low: y - 0.06, high: y + 0.56, border: [0.06, 0.06, 0.06] },
      BUILDING_COLORS.white,
      BUILDING_COLORS.window,
    );
  }
  const deckY = at[1] + height;
  // The gallery: a floor that stands out, its rail posts, and its top rail.
  const gallery = ring([at[0], deckY, at[2]], top + 0.42, sides, first);
  const galleryLow = ring([at[0], deckY - 0.14, at[2]], top + 0.42, sides, first);
  addBand(list, galleryLow, gallery, BUILDING_COLORS.iron);
  addCap(list, gallery, [at[0], deckY, at[2]], BUILDING_COLORS.iron);
  addCap(list, galleryLow, [at[0], deckY - 0.45, at[2]], BUILDING_COLORS.iron, true);
  const railY = deckY + 0.55;
  for (const corner of gallery) {
    addBar(list, corner, [corner[0], railY, corner[2]], 0.025, BUILDING_COLORS.iron);
  }
  for (const y of [railY - 0.28, railY]) {
    addBand(
      list,
      ring([at[0], y - 0.04, at[2]], top + 0.42, sides, first),
      ring([at[0], y, at[2]], top + 0.42, sides, first),
      BUILDING_COLORS.iron,
    );
  }
  // The lamp room: glass panes between thin bars, and the red roof with a rod on top.
  const roomLow = ring([at[0], deckY, at[2]], top * 0.82, sides, first);
  const roomHigh = ring([at[0], deckY + 1.0, at[2]], top * 0.82, sides, first);
  for (let k = 0; k < sides; k++) {
    const j = (k + 1) % sides;
    const glass =
      k % 2 === 0 ? BUILDING_COLORS.glass : mix(BUILDING_COLORS.glass, [0.3, 0.6, 0.9], 0.5);
    list.add(roomLow[k]!, roomLow[j]!, roomHigh[j]!, glass);
    list.add(roomLow[k]!, roomHigh[j]!, roomHigh[k]!, glass);
    addBar(list, roomLow[k]!, roomHigh[k]!, 0.03, BUILDING_COLORS.iron);
  }
  const roofBase = ring([at[0], deckY + 1.0, at[2]], top * 1.08, sides, first);
  addCap(list, roofBase, [at[0], deckY + 1.85, at[2]], BUILDING_COLORS.red);
  addCap(list, roofBase, [at[0], deckY + 0.95, at[2]], BUILDING_COLORS.iron, true);
  addBall(
    list,
    [at[0], deckY + 1.92, at[2]],
    [0.11, 0.11, 0.11],
    BUILDING_COLORS.iron,
    null,
    0,
    false,
  );
  addBar(
    list,
    [at[0], deckY + 1.9, at[2]],
    [at[0], deckY + 2.5, at[2]],
    0.015,
    BUILDING_COLORS.iron,
  );

  // The house of the keeper, on a base of stone that goes down into the rocks of the point.
  const house: Vec3 = [at[0] + 2.2, at[1] - 0.15, at[2] + 0.8];
  const turn = 0.5;
  list.withSurface(ISLAND_SURFACES.rock, () =>
    addBox(
      list,
      [house[0], house[1] - 1.4, house[2]],
      [2.8, 1.45, 2.2],
      turn,
      BUILDING_COLORS.rock,
    ),
  );
  list.withSurface(ISLAND_SURFACES.paint, () =>
    addBox(list, house, [2.6, 1.9, 2.0], turn, BUILDING_COLORS.white),
  );
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (lx: number, y: number, lz: number): Vec3 => [
    house[0] + lx * cos + lz * sin,
    y,
    house[2] - lx * sin + lz * cos,
  ];
  const eave = house[1] + 1.9;
  const ridge = eave + 1.0;
  const dark = mix(BUILDING_COLORS.red, [0, 0, 0], 0.25);
  // The roof takes the rows of the thatch pattern as rows of shingles.
  list.withSurface(ISLAND_SURFACES.thatch, () => {
    list.quad(
      local(-1.55, eave - 0.12, 1.3),
      local(1.55, eave - 0.12, 1.3),
      local(1.55, ridge, 0),
      local(-1.55, ridge, 0),
      BUILDING_COLORS.roofRed,
    );
    list.quad(
      local(1.55, eave - 0.12, -1.3),
      local(-1.55, eave - 0.12, -1.3),
      local(-1.55, ridge, 0),
      local(1.55, ridge, 0),
      BUILDING_COLORS.roofRed,
    );
  });
  // The underside of the roof at the eaves, and the gables.
  list.quad(
    local(1.55, eave - 0.12, 1.3),
    local(-1.55, eave - 0.12, 1.3),
    local(-1.55, eave - 0.02, 1.0),
    local(1.55, eave - 0.02, 1.0),
    dark,
  );
  list.quad(
    local(-1.55, eave - 0.12, -1.3),
    local(1.55, eave - 0.12, -1.3),
    local(1.55, eave - 0.02, -1.0),
    local(-1.55, eave - 0.02, -1.0),
    dark,
  );
  list.withSurface(ISLAND_SURFACES.paint, () => {
    list.lit(
      local(1.3, eave, 1.0),
      local(1.3, eave, -1.0),
      local(1.3, ridge - 0.17, 0),
      BUILDING_COLORS.white,
    );
    list.lit(
      local(-1.3, eave, -1.0),
      local(-1.3, eave, 1.0),
      local(-1.3, ridge - 0.17, 0),
      BUILDING_COLORS.white,
    );
    // The chimney.
    addBox(list, local(0.7, eave + 0.3, -0.5), [0.36, 1.0, 0.36], turn, BUILDING_COLORS.white);
  });
  addBox(list, local(0.7, eave + 1.3, -0.5), [0.44, 0.08, 0.44], turn, BUILDING_COLORS.red);
  const panel = (lx: number, w: number, y0: number, y1: number, out: number, color: Rgb): void => {
    list.quad(
      local(lx - w / 2, y0, out),
      local(lx + w / 2, y0, out),
      local(lx + w / 2, y1, out),
      local(lx - w / 2, y1, out),
      color,
    );
  };
  // The door with its frame and its step, and the window with its sill and its blue shutters.
  // The pane of the window, its bar, and the shutters each stand at a distance of their own from
  // the wall.
  const { frame, pane } = ISLAND_BUILDINGS.opening;
  addOpening(
    list,
    (across, y, out) => local(-0.5 + across, house[1] + y, 1 + out),
    { width: 0.74, low: 0, high: 1.5, border: [0.07, 0.08, 0] },
    BUILDING_COLORS.iron,
    BUILDING_COLORS.hullBlue,
  );
  addBox(list, local(-0.5, house[1] - 0.12, 1.2), [0.9, 0.12, 0.4], turn, BUILDING_COLORS.rock);
  // The pane is glass: it holds the blue of the sky at its top and the dark room at its bottom,
  // with a bright streak across it.
  const glass = (lx: number, y: number, tone: Rgb): [Vec3, Rgb] => [local(lx, y, 1 + pane), tone];
  const [g0, g1, g2, g3] = [
    glass(0.55 - 0.275, house[1] + 0.8, BUILDING_COLORS.glassDeep),
    glass(
      0.55 + 0.275,
      house[1] + 0.8,
      mix(BUILDING_COLORS.glassDeep, BUILDING_COLORS.glassSky, 0.35),
    ),
    glass(0.55 + 0.275, house[1] + 1.38, BUILDING_COLORS.glassSky),
    glass(
      0.55 - 0.275,
      house[1] + 1.38,
      mix(BUILDING_COLORS.glassSky, BUILDING_COLORS.glassDeep, 0.3),
    ),
  ];
  list.addColors(g0[0], g1[0], g2[0], [g0[1], g1[1], g2[1]]);
  list.addColors(g0[0], g2[0], g3[0], [g0[1], g2[1], g3[1]]);
  panel(0.55, 0.04, house[1] + 0.8, house[1] + 1.38, 1 + frame, BUILDING_COLORS.white);
  for (const sign of [-1, 1]) {
    panel(
      0.55 + sign * 0.42,
      0.26,
      house[1] + 0.76,
      house[1] + 1.42,
      1 + frame,
      BUILDING_COLORS.hullBlue,
    );
  }
  addBox(list, local(0.55, house[1] + 0.7, 1.05), [0.75, 0.06, 0.12], turn, BUILDING_COLORS.white);

  // The pole and its pennant, which flies in the wind.
  const pole = local(2.1, house[1] - 0.3, 1.6);
  const poleTop: Vec3 = [pole[0], pole[1] + 4.2, pole[2]];
  addBar(list, pole, poleTop, 0.035, BUILDING_COLORS.white, 4);
  list.phase = 0.37;
  const fly: Vec3 = [poleTop[0] + 0.39, poleTop[1] - 0.3, poleTop[2] + 1.04];
  const hoistLow: Vec3 = [poleTop[0], poleTop[1] - 0.55, poleTop[2]];
  list.cast = ISLAND_CASTS.sway;
  list.add(
    [poleTop[0], poleTop[1] - 0.05, poleTop[2]],
    hoistLow,
    fly,
    BUILDING_COLORS.pennant,
    [0, 0, 0.8],
  );
  list.cast = ISLAND_CASTS.low;
}

/**
 * Adds a rock: a round boulder with broad lumps (`addBoulder()`), wider than high, half in the
 * ground. It shades smoothly, with a dark foot.
 *
 * @param list The triangles.
 * @param at The middle of its foot.
 * @param size The radius, in meters.
 * @param seed The seed.
 * @param bumps The share of the radius that the lumps move a corner. A smaller share gives a
 *   rounder boulder.
 * @param splits The splits of each face of the boulder (`BOULDER` of `scene/island-mesh.ts`).
 */
export function addRock(
  list: IslandFaces,
  at: Vec3,
  size: number,
  seed: number,
  bumps = 0.22,
  splits: number = BOULDER.splits,
): void {
  const random = mulberry32(seed);
  const tone = mix(BUILDING_COLORS.rock, BUILDING_COLORS.rockDark, random() * 0.7);
  const squash = 0.55 + 0.3 * random();
  list.withSurface(ISLAND_SURFACES.rock, () =>
    addBoulder(
      list,
      [at[0], at[1] + size * squash * 0.35, at[2]],
      [size * (0.9 + 0.3 * random()), size * squash, size * (0.9 + 0.3 * random())],
      tone,
      random,
      bumps,
      at[1],
      splits,
    ),
  );
}

/**
 * Adds a sailboat: a white hull with a blue stripe and a low cabin, a mast, a mainsail, and a
 * jib. The boat rocks on the water about its pivot (`FLOAT_VERTEX` of `scene/island-shaders.ts`).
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
  addBox(
    list,
    local(-l * 0.3, 0.38 * w, 0),
    [w * 1.1, 0.3 * w, l * 0.55],
    turn,
    BUILDING_COLORS.hull,
  );
  // The mast and the sails. Each sail has a belly: its middle stands out from its plane.
  const mastFoot = local(l * 0.15, 0.4 * w, 0);
  const mastTop = local(l * 0.15, size * 1.15, 0);
  addBar(list, mastFoot, mastTop, 0.04, BUILDING_COLORS.iron, 4);
  addBar(
    list,
    local(l * 0.13, size * 0.14, 0),
    local(-l * 0.78, size * 0.14, 0),
    0.03,
    BUILDING_COLORS.iron,
  );
  const sail = (tack: Vec3, clew: Vec3, head: Vec3, belly: Vec3, color: Rgb): void => {
    list.litSunward(tack, clew, belly, color);
    list.litSunward(clew, head, belly, mix(color, [0, 0, 0], 0.06));
    list.litSunward(head, tack, belly, mix(color, [1, 1, 1], 0.04));
  };
  sail(
    local(l * 0.13, size * 0.16, 0.03),
    local(-l * 0.75, size * 0.16, 0.03),
    local(l * 0.13, size * 1.1, 0.03),
    local(-l * 0.12, size * 0.5, size * 0.07),
    BUILDING_COLORS.sail,
  );
  sail(
    local(l * 0.17, size * 0.18, -0.03),
    local(l * 0.95, 0.5 * w, -0.03),
    local(l * 0.17, size * 1.05, -0.03),
    local(l * 0.42, size * 0.42, size * 0.06),
    mix(BUILDING_COLORS.sail, [0.9, 0.5, 0.2], 0.15),
  );
}

/**
 * Adds a narrow open boat: a hull with pointed ends, an inner side, and a floor.
 *
 * @param list The triangles.
 * @param local A function that gives a point of the boat: along it, up, and across it.
 * @param l The half length, in meters.
 * @param w The half width, in meters.
 * @param color The linear base color of the hull.
 */
function addOpenHull(
  list: IslandFaces,
  local: (along: number, y: number, across: number) => Vec3,
  l: number,
  w: number,
  color: Rgb,
): void {
  const middle = local(0, 0, 0);
  const rim = [
    local(l, 0.42, 0),
    local(l * 0.5, 0.36, w),
    local(-l * 0.5, 0.36, w),
    local(-l, 0.42, 0),
    local(-l * 0.5, 0.36, -w),
    local(l * 0.5, 0.36, -w),
  ];
  const toward = (p: Vec3, share: number, y: number): Vec3 => [
    p[0] + (middle[0] - p[0]) * share,
    middle[1] + y,
    p[2] + (middle[2] - p[2]) * share,
  ];
  const low = rim.map((p) => toward(p, 0.35, 0.02));
  const inner = rim.map((p) => toward(p, 0.2, 0.2));
  list.withSurface(ISLAND_SURFACES.wood, () => {
    for (let k = 0; k < rim.length; k++) {
      const j = (k + 1) % rim.length;
      list.quad(rim[j]!, rim[k]!, low[k]!, low[j]!, color);
      list.quad(rim[k]!, rim[j]!, inner[j]!, inner[k]!, mix(color, [0, 0, 0], 0.4));
    }
  });
  addCap(list, inner, local(0, 0.18, 0), mix(color, [0, 0, 0], 0.5));
}

/**
 * Adds an outrigger canoe on the sand: a narrow dark hull with a float on two booms at one side,
 * and a paddle that leans in it.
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
  addOpenHull(list, local, 2.4, 0.32, BUILDING_COLORS.canoe);
  list.withSurface(ISLAND_SURFACES.wood, () => {
    for (const along of [-0.8, 0.8]) {
      addBar(
        list,
        local(along, 0.4, -0.2),
        local(along, 0.24, 1.1),
        0.035,
        BUILDING_COLORS.plankLight,
        4,
      );
    }
    addBar(list, local(-1.35, 0.1, 1.1), local(1.35, 0.1, 1.1), 0.09, BUILDING_COLORS.plank, 5);
  });
  addCap(list, ring(local(1.35, 0.1, 1.1), 0.09, 5), local(1.6, 0.14, 1.1), BUILDING_COLORS.plank);
  // The paddle: its shaft on the rim, and its blade on the sand.
  addBar(list, local(0.5, 0.42, 0.1), local(-0.5, 0.1, -0.75), 0.022, BUILDING_COLORS.plankLight);
  list.quad(
    local(-0.44, 0.1, -0.86),
    local(-0.58, 0.1, -0.68),
    local(-0.86, 0.03, -0.95),
    local(-0.74, 0.03, -1.1),
    BUILDING_COLORS.clothCoral,
  );
}

/**
 * Adds a small rowing boat on the water, as the boat of a hut.
 *
 * @param list The triangles.
 * @param at The middle of the hull on the water.
 * @param turn The direction of the bow on the ground, in radians.
 */
export function addDinghy(list: IslandFaces, at: Vec3, turn: number): void {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (along: number, y: number, across: number): Vec3 => [
    at[0] + along * sin + across * cos,
    at[1] + y - 0.12,
    at[2] + along * cos - across * sin,
  ];
  addOpenHull(list, local, 1.5, 0.55, BUILDING_COLORS.hull);
  for (const along of [-0.45, 0.4]) {
    addBox(list, local(along, 0.24, 0), [1.0, 0.04, 0.22], turn, BUILDING_COLORS.plankLight);
  }
  const rim = [
    local(1.5, 0.43, 0),
    local(0.75, 0.37, 0.56),
    local(-0.75, 0.37, 0.56),
    local(-1.5, 0.43, 0),
    local(-0.75, 0.37, -0.56),
    local(0.75, 0.37, -0.56),
  ];
  for (let k = 0; k < rim.length; k++) {
    addBar(list, rim[k]!, rim[(k + 1) % rim.length]!, 0.03, BUILDING_COLORS.clothCoral);
  }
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
 * Adds a boardwalk on the sand: planks across a path, with small gaps. Each plank is level across
 * the walk, at the height of the highest point of the sand below its edge, so the walk shows
 * straight lines from a low camera. The planks have the tones of the planks of the pier, and their
 * sides have the color of its posts.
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
  const random = mulberry32(2468);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / length;
  const uz = (to[1] - from[1]) / length;
  // The side +1 lies to the left of the walk, seen along it from above, so that each face of a
  // plank faces out.
  const sx = uz;
  const sz = -ux;
  const plank = 0.26;
  const count = Math.floor(length / plank);
  const place = (t: number, side: number): readonly [number, number] => [
    from[0] + ux * t + sx * side * (width / 2),
    from[1] + uz * t + sz * side * (width / 2),
  ];
  const cast = list.cast;
  list.cast = ISLAND_CASTS.none;
  for (let i = 0; i < count; i++) {
    const a = i * plank;
    const b = a + plank - 0.035;
    // A plank is a little shorter or longer at each end, as on a walk built by hand.
    const left = -1 - 0.03 * random();
    const right = 1 + 0.03 * random();
    const lift = 0.05 + (random() - 0.5) * 0.008;
    const color = plankColor(random);
    const side = BUILDING_COLORS.post;
    const high = (t: number, across: number): Vec3 => {
      const [x, z] = place(t, across);
      return [x, Math.max(...[left, 0, right].map((k) => floorAt(...place(t, k)))) + lift, z];
    };
    const low = (t: number, across: number): Vec3 => {
      const [x, z] = place(t, across);
      return [x, floorAt(x, z) - 0.02, z];
    };
    addPlankTop(
      list,
      [high(a, right), high(a, left), high(b, left), high(b, right)],
      color,
      ISLAND_SURFACES.walk,
      random() * 9,
    );
    list.withSurface(ISLAND_SURFACES.timber, () => {
      list.quad(high(a, left), low(a, left), low(b, left), high(b, left), side);
      list.quad(high(b, right), low(b, right), low(a, right), high(a, right), side);
      list.quad(high(b, left), low(b, left), low(b, right), high(b, right), side);
    });
  }
  list.cast = cast;
}

/** The steps from the sand to the deck of the stage (`DECK` of `scene/island-stage.ts`). */
interface DeckSteps {
  /** The width of the steps, in meters. */
  readonly width: number;
  /** The depth of a tread, in meters. */
  readonly depth: number;
  /** The number of steps. */
  readonly count: number;
}

/**
 * Adds the steps from the sand to the deck of the stage: each step is a tread of two planks on a
 * block of dark boards, which stands back from the front of the tread. The planks have the tones
 * of the planks of the pier, and their sides and the block have the color of its posts.
 *
 * @param list The triangles.
 * @param from The middle of the top step at the edge of the deck (x, z). The steps go down
 *   toward +z.
 * @param steps The sizes of the steps.
 * @param floorAt The height of the ground at a point.
 */
export function addDeckSteps(
  list: IslandFaces,
  from: readonly [number, number],
  steps: DeckSteps,
  floorAt: (x: number, z: number) => number,
): void {
  const random = mulberry32(1357);
  const { width, depth, count } = steps;
  const [x, z] = from;
  const half = width / 2;
  const ground = floorAt(x, z + count * depth) - 0.12;
  const rise = -floorAt(x, z + (count + 0.5) * depth) / (count + 1);
  const edge = BUILDING_COLORS.post;
  // A small light at each side of a riser: a pane of glass that glows, as the glass of a lantern.
  const light = (y: number, front: number): void => {
    const [w, h] = [0.03, 0.014];
    for (const sign of [-1, 1]) {
      const cx = x + sign * half * 0.72;
      const corners: Vec3[] = [
        [cx - w, y - h, front],
        [cx + w, y - h, front],
        [cx + w, y + h, front],
        [cx - w, y + h, front],
      ];
      list.add(corners[0]!, corners[1]!, corners[2]!, BUILDING_COLORS.lanternGlass);
      list.add(corners[0]!, corners[2]!, corners[3]!, BUILDING_COLORS.lanternGlass);
    }
  };
  light(-rise / 2 - 0.03, z + 0.004);
  for (let k = 0; k < count; k++) {
    const top = -rise * (k + 1);
    const near = z + k * depth;
    light(top - 0.04 - (rise - 0.04) / 2, near + depth - 0.04 + 0.004);
    // The block under the tread: it stands 0.04 m back from the front and from the ends of the
    // tread.
    list.withSurface(ISLAND_SURFACES.wood, () =>
      addBox(
        list,
        [x, ground, near + (depth - 0.04) / 2],
        [width - 0.08, top - 0.04 - ground, depth - 0.04],
        0,
        BUILDING_COLORS.post,
      ),
    );
    // The tread: two planks along the step, each with its own tone, with a thin gap between them.
    // The front plank stands 0.015 m out over the step below.
    const plank = depth / 2;
    for (let i = 0; i < 2; i++) {
      const a = near + i * plank + (i === 0 ? 0 : 0.006);
      const b = near + (i + 1) * plank + (i === 0 ? -0.006 : 0.015);
      const left = -half - 0.02 * random();
      const right = half + 0.02 * random();
      const color = plankColor(random);
      addPlankTop(
        list,
        [
          [x + right, top, a],
          [x + left, top, a],
          [x + left, top, b],
          [x + right, top, b],
        ],
        color,
        ISLAND_SURFACES.planks,
        random() * 9,
      );
      const low = top - 0.04;
      list.withSurface(ISLAND_SURFACES.timber, () => {
        list.quad(
          [x + left, low, b],
          [x + right, low, b],
          [x + right, top, b],
          [x + left, top, b],
          edge,
        );
        list.quad(
          [x + left, low, a],
          [x + left, low, b],
          [x + left, top, b],
          [x + left, top, a],
          edge,
        );
        list.quad(
          [x + right, low, b],
          [x + right, low, a],
          [x + right, top, a],
          [x + right, top, b],
          edge,
        );
      });
    }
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
  const cast = list.cast;
  list.cast = ISLAND_CASTS.none;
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
  list.cast = cast;
}

/**
 * Adds a crab on the sand: a flat red shell, two claws in front of it, and three legs at each
 * side.
 *
 * @param list The triangles.
 * @param at The middle of the crab on the sand.
 * @param turn The direction of its front on the ground, in radians.
 */
export function addCrab(list: IslandFaces, at: Vec3, turn: number): void {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (along: number, y: number, across: number): Vec3 => [
    at[0] + along * sin + across * cos,
    at[1] + y,
    at[2] + along * cos - across * sin,
  ];
  const shell = BUILDING_COLORS.crab;
  const dark = mix(shell, [0, 0, 0], 0.35);
  addBall(list, local(0, 0.04, 0), [0.055, 0.026, 0.042], shell, null, 0, false);
  for (const side of [-1, 1]) {
    addBall(list, local(0.06, 0.036, side * 0.045), [0.022, 0.014, 0.019], shell, null, 0, false);
    addBar(list, local(0.02, 0.04, side * 0.04), local(0.06, 0.036, side * 0.045), 0.008, dark);
    for (const along of [-0.026, 0, 0.026]) {
      const knee = local(along * 1.3, 0.055, side * 0.085);
      addBar(list, local(along, 0.04, side * 0.04), knee, 0.007, dark);
      addBar(list, knee, local(along * 1.8, 0, side * 0.11), 0.006, dark);
    }
  }
}

/**
 * Adds a parasol in the sand: a pole that leans a little, and a low cone of cloth in two colors.
 *
 * @param list The triangles.
 * @param at The foot of the pole on the sand.
 * @param turn The direction of the lean on the ground, in radians.
 * @param colors The two linear colors of the cloth.
 */
export function addParasol(
  list: IslandFaces,
  at: Vec3,
  turn: number,
  colors: readonly [Rgb, Rgb],
): void {
  const lean = 0.16;
  const top: Vec3 = [
    at[0] + Math.sin(turn) * lean * 2.3,
    at[1] + 2.3,
    at[2] + Math.cos(turn) * lean * 2.3,
  ];
  addBar(list, [at[0], at[1] - 0.3, at[2]], top, 0.028, BUILDING_COLORS.white, 4);
  const gores = 8;
  const radius = 1.25;
  // The rim tilts with the pole.
  const rim = Array.from({ length: gores }, (_, k): Vec3 => {
    const a = (k / gores) * Math.PI * 2;
    const out = Math.sin(a) * Math.sin(turn) + Math.cos(a) * Math.cos(turn);
    return [
      top[0] + Math.sin(a) * radius,
      top[1] - 0.42 - out * radius * lean,
      top[2] + Math.cos(a) * radius,
    ];
  });
  const peak: Vec3 = [top[0], top[1] + 0.06, top[2]];
  for (let k = 0; k < gores; k++) {
    const a = rim[k]!;
    const b = rim[(k + 1) % gores]!;
    const color = colors[k % 2]!;
    list.lit(a, b, peak, color);
    // The sun shines through the thin cloth, so its underside glows in a warm tone of its color.
    list.add(b, a, peak, [color[0] * 0.95, color[1] * 0.78, color[2] * 0.62]);
  }
}

/**
 * Adds a wooden lounger on the sand: a low frame of slats with a raised back, and a towel.
 *
 * @param list The triangles.
 * @param at The middle of the lounger on the sand.
 * @param turn The direction of its head on the ground, in radians.
 * @param towel The linear color of the towel.
 */
export function addLounger(list: IslandFaces, at: Vec3, turn: number, towel: Rgb): void {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const local = (along: number, y: number, across: number): Vec3 => [
    at[0] + along * sin + across * cos,
    at[1] + y,
    at[2] + along * cos - across * sin,
  ];
  const w = 0.32;
  const seat = 0.3;
  list.withSurface(ISLAND_SURFACES.wood, () => {
    for (const side of [-1, 1]) {
      addBar(
        list,
        local(-0.95, seat, side * w),
        local(0.35, seat, side * w),
        0.03,
        BUILDING_COLORS.plankLight,
        4,
      );
      addBar(
        list,
        local(0.35, seat, side * w),
        local(0.95, seat + 0.42, side * w),
        0.03,
        BUILDING_COLORS.plankLight,
        4,
      );
      for (const along of [-0.85, 0.3]) {
        addBar(
          list,
          local(along, 0, side * w),
          local(along, seat, side * w),
          0.03,
          BUILDING_COLORS.plank,
          4,
        );
      }
    }
  });
  // The slats under the towel, and the towel on the seat and on the back.
  list.quad(
    local(-0.95, seat + 0.03, -w),
    local(-0.95, seat + 0.03, w),
    local(0.35, seat + 0.03, w),
    local(0.35, seat + 0.03, -w),
    towel,
  );
  list.quad(
    local(0.35, seat + 0.03, -w),
    local(0.35, seat + 0.03, w),
    local(0.95, seat + 0.45, w),
    local(0.95, seat + 0.45, -w),
    mix(towel, [1, 1, 1], 0.12),
  );
  list.quad(
    local(-0.95, seat + 0.03, w),
    local(-0.95, seat + 0.03, -w),
    local(0.35, seat + 0.03, -w),
    local(0.35, seat + 0.03, w),
    BUILDING_COLORS.plank,
  );
}

/**
 * Adds a log of driftwood on the sand: a pale trunk with a stub of a branch.
 *
 * @param list The triangles.
 * @param at The middle of the log on the sand.
 * @param turn The direction of the log on the ground, in radians.
 * @param length The length, in meters.
 */
export function addDriftwood(list: IslandFaces, at: Vec3, turn: number, length: number): void {
  const along: Vec3 = [Math.sin(turn) * length * 0.5, 0, Math.cos(turn) * length * 0.5];
  const a: Vec3 = [at[0] - along[0], at[1] + 0.07, at[2] - along[2]];
  const b: Vec3 = [at[0] + along[0], at[1] + 0.11, at[2] + along[2]];
  list.withSurface(ISLAND_SURFACES.wood, () => {
    addBar(list, a, b, 0.1, BUILDING_COLORS.driftwood, 5);
    addBar(
      list,
      [at[0] + along[0] * 0.3, at[1] + 0.1, at[2] + along[2] * 0.3],
      [
        at[0] + along[0] * 0.5 + along[2] * 0.3,
        at[1] + 0.36,
        at[2] + along[2] * 0.5 - along[0] * 0.3,
      ],
      0.045,
      BUILDING_COLORS.driftwoodDark,
      4,
    );
  });
  addCap(
    list,
    ring(b, 0.1, 5),
    [b[0] + along[0] * 0.06, b[1], b[2] + along[2] * 0.06],
    BUILDING_COLORS.driftwoodDark,
  );
}

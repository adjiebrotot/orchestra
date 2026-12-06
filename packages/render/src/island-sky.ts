import { BoxGeometry, BufferAttribute, BufferGeometry, Vector4 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { mix, normalOf } from './christmas-town-mesh.ts';
import { IslandFaces, OCTAHEDRON_AXES, OCTAHEDRON_FACES, SUN_DIRECTION } from './island-mesh.ts';

/**
 * The sky and the far parts of the sunny island (design 4.5, venues): the dome of the sky, the
 * clouds, the far islands on the horizon, and the gulls.
 */
const ISLAND_SKY = {
  /**
   * The rows of the clouds: a bank of heaped clouds over the horizon, and larger clouds above it.
   * Each row gives the number of its clouds, the lowest and the highest elevation of a cloud, in
   * radians, the smallest and the largest radius of a puff, as an angle in radians, and the number
   * of puffs that stand on the first row of a cloud. No cloud stands high in the sky, because a
   * view from below shows its flat bottom.
   */
  clouds: [
    { count: 18, elevation: [0.03, 0.085], size: [0.026, 0.05], towers: 7 },
    { count: 8, elevation: [0.16, 0.4], size: [0.045, 0.08], towers: 2 },
    { count: 16, elevation: [0.1, 0.32], size: [0.018, 0.034], towers: 2 },
  ],
  /**
   * The far volcanic island: its direction from the stage, as a turn from the back of the stage
   * axis toward the left, its distance, its radius, and its height, in meters.
   */
  volcano: { turn: 0.02, distance: 640, radius: 185, height: 37 },
  /** The low shoulder of hills that rises behind the volcano at its left: the same values. */
  hills: { turn: 0.17, distance: 700, radius: 120, height: 24 },
  /** The small far islet: its turn toward the left (negative: the right), its distance, its radius, and its height. */
  islet: { turn: -0.36, distance: 720, radius: 80, height: 12 },
  /**
   * The long far island behind the rocky point at the left, in the blue haze: the same values. A
   * camera at the front right of the stage sees it behind the lighthouse, so the horizon there has
   * a second plane of depth. The default view does not reach it.
   */
  cape: { turn: 0.55, distance: 900, radius: 170, height: 26 },
  /** The gulls: their number, and the lowest and the highest height of their flight. */
  gulls: { count: 12, height: [4.5, 14] },
} as const;

/** The colors of the far parts, in linear values. */
const SKY_COLORS = {
  cloudTop: [2.75, 2.72, 2.72],
  cloudSun: [3.5, 3.1, 2.55],
  cloudSide: [1.35, 1.62, 2.2],
  cloudUnder: [0.6, 0.86, 1.48],
  haze: [0.3, 0.7, 1.5],
  jungle: [0.002, 0.1, 0.04],
  jungleLight: [0.045, 0.3, 0.05],
  rock: [0.2, 0.16, 0.13],
  beach: [0.9, 0.82, 0.6],
  gull: [1.7, 1.75, 1.85],
  gullTip: [0.04, 0.04, 0.05],
} as const satisfies Readonly<Record<string, Rgb>>;

/**
 * Makes the dome of the sky: a box around the camera. The shader gives each pixel the color of
 * its direction, so the form of the box does not show.
 *
 * @returns The geometry, with an index.
 */
export function skyGeometry(): BufferGeometry {
  return new BoxGeometry(2, 2, 2);
}

/**
 * Gives the color of a point of a cloud from its normal and its height in the cloud: white on
 * top, warm toward the sun, and a soft blue gray at the sides near the flat bottom, below, and at
 * the edge of each puff.
 *
 * @param n The unit normal of the point.
 * @param height The height of the point in its cloud, from 0 at the bottom to 1 at the top.
 * @param view The unit direction from the stage to the middle of the puff.
 * @returns The linear color.
 */
function cloudColor(n: Vec3, height: number, view: Vec3): Rgb {
  const up = n[1];
  const sun = Math.max(
    0,
    n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2],
  );
  const base =
    up > 0
      ? mix(SKY_COLORS.cloudSide, SKY_COLORS.cloudTop, up)
      : mix(SKY_COLORS.cloudSide, SKY_COLORS.cloudUnder, Math.min(1, -up * 1.8));
  const lit = mix(base, SKY_COLORS.cloudSun, sun ** 2 * 0.7);
  // The edge of a puff, where its surface turns away from the stage, is thinner and takes the
  // blue gray of the side, so each puff shows its round form against the next.
  const facing = Math.max(0, -(n[0] * view[0] + n[1] * view[1] + n[2] * view[2]));
  const rimmed = mix(SKY_COLORS.cloudSide, lit, 0.45 + 0.55 * Math.sqrt(facing));
  return mix(SKY_COLORS.cloudUnder, rimmed, Math.min(1, 0.25 + height * 1.6));
}

/**
 * Adds one puff of a cloud in the space of directions: a ball with a flat bottom. Each corner takes
 * the color of its own normal, so the puff is round and soft.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param size The radius in x, y, and z.
 * @param bottom The height of the flat bottom.
 * @param tint A color that the puff mixes with, such as the haze of a far cloud.
 * @param share The share of the tint.
 * @param fine True for a ball of 128 faces, for a large puff with a round outline. Else the ball
 *   has 32 faces.
 */
function addPuff(
  list: IslandFaces,
  c: Vec3,
  size: Vec3,
  bottom: number,
  tint: Rgb = SKY_COLORS.haze,
  share = 0,
  fine = false,
): void {
  const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const view = unit(c);
  const corner = (n: Vec3): readonly [Vec3, Rgb] => {
    const y = c[1] + n[1] * size[1];
    const color = cloudColor(y < bottom ? [0, -1, 0] : n, (y - bottom) / (size[1] * 2.2), view);
    return [
      [c[0] + n[0] * size[0], Math.max(bottom, y), c[2] + n[2] * size[2]],
      mix(color, tint, share),
    ];
  };
  const half = (a: Vec3, b: Vec3): Vec3 => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  // Splits a face of the ball in four, down to the last level.
  const split = (a: Vec3, b: Vec3, d: Vec3, levels: number): void => {
    if (levels === 0) {
      const [pa, ca] = corner(a);
      const [pb, cb] = corner(b);
      const [pc, cc] = corner(d);
      list.addColors(pa, pb, pc, [ca, cb, cc]);
      return;
    }
    const ab = half(a, b);
    const bd = half(b, d);
    const da = half(d, a);
    split(a, ab, da, levels - 1);
    split(ab, b, bd, levels - 1);
    split(da, bd, d, levels - 1);
    split(ab, bd, da, levels - 1);
  };
  for (const [i, j, k] of OCTAHEDRON_FACES) {
    split(OCTAHEDRON_AXES[i]!, OCTAHEDRON_AXES[j]!, OCTAHEDRON_AXES[k]!, fine ? 2 : 1);
  }
}

/**
 * Builds the clouds in directions from the camera: soft heaps of puffs with flat bottoms, in the
 * rows of {@link ISLAND_SKY}. The farther puffs of a cloud draw first, because the far parts draw
 * with no depth test.
 *
 * @returns The geometry, with no index.
 */
export function cloudGeometry(): BufferGeometry {
  const list = new IslandFaces();
  const random = mulberry32(808);
  for (const row of ISLAND_SKY.clouds) {
    const [low, high] = row.elevation;
    const [small, large] = row.size;
    const first = random() * Math.PI * 2;
    for (let k = 0; k < row.count; k++) {
      const azimuth = first + (k / row.count) * Math.PI * 2 + (random() - 0.5) * 0.3;
      const elevation = low + (high - low) * random();
      const scale = small + (large - small) * random();
      // A cloud of a low row is far, so it is wide and flat.
      const width = scale * (2.2 + random() * 2.6);
      const puffs = 5 + Math.floor(random() * 3);
      const middle: Vec3 = [
        Math.cos(elevation) * Math.sin(azimuth),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(azimuth),
      ];
      const across: Vec3 = [Math.cos(azimuth), 0, -Math.sin(azimuth)];
      const bottom = middle[1] - scale * 0.2;
      const parts: { readonly c: Vec3; readonly size: Vec3; readonly depth: number }[] = [];
      for (let i = 0; i < puffs; i++) {
        const t = (i / (puffs - 1) - 0.5) * 2;
        const r = scale * (0.4 + 0.6 * (1 - Math.abs(t)) * (0.6 + 0.8 * random()) + 0.2 * random());
        const depth = (random() - 0.5) * scale * 0.6;
        const c: Vec3 = [
          middle[0] + across[0] * t * width * 0.5 + middle[0] * depth,
          bottom + r * (0.3 + 0.3 * random()),
          middle[2] + across[2] * t * width * 0.5 + middle[2] * depth,
        ];
        parts.push({ c, size: [r * 1.2, r * 0.85, r * 1.2], depth });
      }
      // A heap: smaller puffs stand on the middle of the first row, as the towers of a cumulus.
      for (let i = 0; i < row.towers; i++) {
        const t = (random() - 0.5) * 0.9;
        const r = scale * (0.42 + 0.3 * random()) * (1 - 0.4 * Math.abs(t));
        const depth = (random() - 0.5) * scale * 0.4;
        const c: Vec3 = [
          middle[0] + across[0] * t * width * 0.5 + middle[0] * depth,
          bottom + scale * (0.75 + 0.55 * random()) * (1 - 0.5 * Math.abs(t)),
          middle[2] + across[2] * t * width * 0.5 + middle[2] * depth,
        ];
        parts.push({ c, size: [r * 1.15, r * 0.9, r * 1.15], depth });
      }
      for (const part of parts.toSorted((a, b) => b.depth - a.depth)) {
        addPuff(list, part.c, part.size, bottom, SKY_COLORS.haze, 0, part.size[0] > 0.03);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(list.positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(list.colors), 3));
  return geometry;
}

/** One far island: its foot on the water, its radius, its height, and its seed. */
interface FarIsland {
  /** The middle of its foot, a little below the horizon. */
  readonly at: Vec3;
  /** The radius of its foot, in meters. */
  readonly radius: number;
  /** The height of its top above its foot, in meters. */
  readonly height: number;
  /** The seed of the wobble of its slopes. */
  readonly seed: number;
  /** The depth of the crater at the top, as a part of the height. */
  readonly crater: number;
  /** The number of ridges that run down its slopes. */
  readonly ridges: number;
}

/**
 * Adds a far island: a cone of rings from a thin beach up to its top, with ridges and valleys
 * down its slopes, green jungle low and rock high, in the blue haze of the distance. A slope that
 * faces the sun is light, and a valley is dark. The rows go from the foot up, because the far
 * parts draw with no depth test.
 *
 * @param list The triangles.
 * @param island The island.
 * @param haze The share of the haze, from 0 to 1.
 */
function addFarIsland(list: IslandFaces, island: FarIsland, haze: number): void {
  const random = mulberry32(island.seed);
  const sides = 40;
  // The profile of a volcano: the share of the height and of the radius of each ring, from a thin
  // beach at the water up long low slopes that get steep toward the rim of the crater. The foot
  // stands below the horizon, so the first ring holds the drop of the foot.
  const drop = -island.at[1];
  const profile: readonly (readonly [number, number])[] = [
    [0, 1],
    [(drop + 1.2) / island.height, 0.97],
    [0.1, 0.8],
    [0.22, 0.6],
    [0.38, 0.42],
    [0.56, 0.28],
    [0.76, 0.17],
    [0.92, 0.1],
    [1 - island.crater, 0.065],
  ];
  const offsets = Array.from({ length: sides }, () => 0.9 + 0.2 * random());
  const phase = random() * 6;
  const rings = profile.map(([h, r], i) =>
    Array.from({ length: sides }, (_, k): Vec3 => {
      const a = (k / sides) * Math.PI * 2;
      // The ridges are deepest at the middle height, and the top leans a little to one side.
      const ridge =
        1 + 0.16 * Math.sin(a * island.ridges + phase) * Math.sin(Math.PI * Math.min(1, h * 1.3));
      const wobble = i < 2 ? 1 : offsets[k]! * ridge * (0.95 + 0.1 * random());
      const rr = island.radius * r * wobble;
      const lean = island.radius * 0.1 * h * h;
      return [
        island.at[0] + Math.sin(a) * rr + lean,
        island.at[1] + island.height * h * (i < 2 ? 1 : 0.94 + 0.12 * random()),
        island.at[2] + Math.cos(a) * rr,
      ];
    }),
  );
  const colorAt = (i: number, n: Vec3): Rgb => {
    const h = profile[i]![0];
    if (i === 0) {
      return mix(SKY_COLORS.beach, SKY_COLORS.haze, haze);
    }
    const sun = Math.max(
      0,
      n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2],
    );
    const green = mix(SKY_COLORS.jungle, SKY_COLORS.jungleLight, sun);
    const base = mix(green, SKY_COLORS.rock, Math.min(1, Math.max(0, (h - 0.78) * 4)));
    const light = 0.3 + 0.95 * sun;
    const lit: Rgb = [base[0] * light, base[1] * light, base[2] * light];
    return mix(lit, SKY_COLORS.haze, haze);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const low = rings[i]!;
    const high = rings[i + 1]!;
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      for (const [a, b, c] of [
        [low[k]!, low[j]!, high[j]!],
        [low[k]!, high[j]!, high[k]!],
      ] as const) {
        list.add(a, b, c, colorAt(i, normalOf(a, b, c)));
      }
    }
  }
  const top = rings[rings.length - 1]!;
  const crater: Vec3 = [
    top.reduce((sum, p) => sum + p[0], 0) / sides,
    island.at[1] + island.height * (1 - island.crater * 2.5),
    top.reduce((sum, p) => sum + p[2], 0) / sides,
  ];
  for (let k = 0; k < sides; k++) {
    list.add(top[k]!, top[(k + 1) % sides]!, crater, mix(SKY_COLORS.rock, SKY_COLORS.haze, haze));
  }
}

/**
 * Gives the tops of the volcano and of the hills as directions, for the ridges of the jungle in
 * `FAR_FRAGMENT`.
 *
 * @returns The turn and the elevation of the volcano, then those of the hills, in radians. The
 *   turn is that of the shader: toward the right of the back axis.
 */
export function farPeaks(): Vector4 {
  const { volcano, hills } = ISLAND_SKY;
  const top = (far: {
    readonly turn: number;
    readonly distance: number;
    readonly height: number;
  }) => [-far.turn, (far.height * 0.94 - 0.004 * far.distance) / far.distance] as const;
  const [vt, ve] = top(volcano);
  const [ht, he] = top(hills);
  return new Vector4(vt, ve, ht, he);
}

/**
 * Builds the far islands on the horizon in directions from the camera: a green volcano behind the
 * stage, a little to the left, with a cap of cloud at its side, a low islet at the right, and a long
 * island in the haze behind the rocky point at the left.
 * They draw at the far plane after the clouds, and the mist of the far sea covers their foot.
 *
 * @returns The geometry, with no index.
 */
export function farIslandGeometry(): BufferGeometry {
  const list = new IslandFaces();
  const { volcano, hills, islet, cape } = ISLAND_SKY;
  const place = (turn: number, distance: number): Vec3 => [
    -Math.sin(turn) * distance,
    -0.004 * distance,
    -Math.cos(turn) * distance,
  ];
  // The cape draws first, because it is the farthest.
  addFarIsland(
    list,
    {
      at: place(cape.turn, cape.distance),
      radius: cape.radius,
      height: cape.height,
      seed: 47,
      crater: 0,
      ridges: 6,
    },
    0.3,
  );
  // The hills draw next, because they stand behind the volcano.
  addFarIsland(
    list,
    {
      at: place(hills.turn, hills.distance),
      radius: hills.radius,
      height: hills.height,
      seed: 31,
      crater: 0.02,
      ridges: 5,
    },
    0.2,
  );
  const at = place(volcano.turn, volcano.distance);
  addFarIsland(
    list,
    { at, radius: volcano.radius, height: volcano.height, seed: 11, crater: 0.05, ridges: 7 },
    0.06,
  );
  addFarIsland(
    list,
    {
      at: place(islet.turn, islet.distance),
      radius: islet.radius,
      height: islet.height,
      seed: 23,
      crater: 0,
      ridges: 4,
    },
    0.4,
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(list.positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(list.colors), 3));
  return geometry;
}

/**
 * Builds the gulls: a body and two bent wings for each gull, in the frame of the bird, with its
 * circle and its phase in the attribute `gull`, and its height in the attribute `height`
 * (`GULL_VERTEX` of `scene/island-shaders.ts`).
 *
 * @param center The middle of the island on the ground (x, z).
 * @param unit The island unit.
 * @param water The height of the still water.
 * @returns The geometry, with no index.
 */
export function gullGeometry(
  center: readonly [number, number],
  unit: number,
  water: number,
): BufferGeometry {
  const random = mulberry32(4040);
  const positions: number[] = [];
  const colors: number[] = [];
  const gulls: number[] = [];
  const heights: number[] = [];
  const [low, high] = ISLAND_SKY.gulls.height;
  for (let g = 0; g < ISLAND_SKY.gulls.count; g++) {
    const cx = center[0] + (random() - 0.5) * unit * 2.5;
    const cz = -unit * (0.4 + random() * 1.6);
    const radius = unit * (0.6 + random() * 1.1);
    const phase = random();
    const height = water + low + (high - low) * random();
    const wing = (sign: number): void => {
      const root: Vec3 = [0, 0, 0.05];
      const rootBack: Vec3 = [0, 0, -0.12];
      const elbow: Vec3 = [sign * 0.28, 0.06, 0.02];
      const tip: Vec3 = [sign * 0.62, -0.02, -0.12];
      const tris: [Vec3, Vec3, Vec3, Rgb][] = [
        [root, elbow, rootBack, SKY_COLORS.gull],
        [elbow, tip, rootBack, SKY_COLORS.gull],
        [elbow, [sign * 0.5, 0.0, -0.04], tip, SKY_COLORS.gullTip],
      ];
      for (const [a, b, c, color] of tris) {
        positions.push(...a, ...b, ...c);
        for (let k = 0; k < 3; k++) {
          colors.push(...color);
          gulls.push(cx, cz, radius, phase);
          heights.push(height);
        }
      }
    };
    wing(-1);
    wing(1);
    // The body: a thin diamond along the path.
    const body: [Vec3, Vec3, Vec3][] = [
      [
        [0, 0.02, 0.28],
        [-0.05, 0, 0],
        [0, 0.02, -0.25],
      ],
      [
        [0, 0.02, 0.28],
        [0, 0.02, -0.25],
        [0.05, 0, 0],
      ],
    ];
    for (const [a, b, c] of body) {
      positions.push(...a, ...b, ...c);
      for (let k = 0; k < 3; k++) {
        colors.push(...SKY_COLORS.gull);
        gulls.push(cx, cz, radius, phase);
        heights.push(height);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('gull', new BufferAttribute(new Float32Array(gulls), 4));
  geometry.setAttribute('height', new BufferAttribute(new Float32Array(heights), 1));
  return geometry;
}

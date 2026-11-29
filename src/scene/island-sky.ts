import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mix, normalOf, randomOf } from './christmas-town-mesh.ts';
import { IslandFaces, SUN_DIRECTION } from './island-mesh.ts';

/**
 * The sky and the far parts of the sunny island (design 4.5, venues): the dome of the sky, the
 * clouds, the far islands on the horizon, and the gulls.
 */
export const ISLAND_SKY = {
  /** The number of clouds. */
  clouds: 18,
  /** The lowest and the highest elevation of a cloud, in radians. */
  cloudElevation: [0.055, 0.34],
  /**
   * The far volcanic island: its direction from the stage, as a turn from the back of the stage
   * axis toward the left, its distance, its radius, and its height, in meters.
   */
  volcano: { turn: 0.05, distance: 640, radius: 125, height: 34 },
  /** The small far islet: its turn toward the left (negative: the right), its distance, its radius, and its height. */
  islet: { turn: -0.36, distance: 720, radius: 80, height: 11 },
  /** The gulls: their number, and the lowest and the highest height of their flight. */
  gulls: { count: 7, height: [7, 14] },
} as const;

/** The colors of the far parts, in linear values. */
const SKY_COLORS = {
  cloudTop: [4.6, 4.7, 5.0],
  cloudSide: [2.9, 3.1, 3.6],
  cloudUnder: [1.35, 1.65, 2.35],
  haze: [0.62, 1.05, 1.85],
  jungle: [0.006, 0.16, 0.035],
  slope: [0.05, 0.2, 0.03],
  rock: [0.17, 0.15, 0.13],
  beach: [0.9, 0.82, 0.6],
  gull: [1.7, 1.75, 1.85],
  gullTip: [0.04, 0.04, 0.05],
} as const satisfies Readonly<Record<string, Rgb>>;

/**
 * Makes the dome of the sky: a sphere of directions, finer near the horizon.
 *
 * @returns The geometry, with an index.
 */
export function skyGeometry(): BufferGeometry {
  const rows = 20;
  const columns = 48;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const elevation = Math.sign(v - 0.5) * Math.abs(v * 2 - 1) ** 1.8 * (Math.PI / 2);
    for (let k = 0; k <= columns; k++) {
      const a = (k / columns) * Math.PI * 2;
      positions.push(
        Math.cos(elevation) * Math.sin(a),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(a),
      );
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < columns; k++) {
      const a = i * (columns + 1) + k;
      const b = a + columns + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Gives the color of a face of a cloud: white on top and toward the sun, and a soft blue gray
 * below.
 *
 * @param n The unit normal of the face.
 * @returns The linear color.
 */
function cloudColor(n: Vec3): Rgb {
  const up = n[1];
  const sun = Math.max(
    0,
    n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2],
  );
  const base =
    up > 0
      ? mix(SKY_COLORS.cloudSide, SKY_COLORS.cloudTop, up)
      : mix(SKY_COLORS.cloudSide, SKY_COLORS.cloudUnder, Math.min(1, -up * 1.6));
  return mix(base, SKY_COLORS.cloudTop, sun * 0.35);
}

/**
 * Adds one puff of a cloud in the space of directions: a ball of 32 faces with a flat bottom.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param size The radius in x, y, and z.
 * @param bottom The height of the flat bottom.
 */
function addPuff(list: IslandFaces, c: Vec3, size: Vec3, bottom: number): void {
  const axes: Vec3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ];
  const faces: [number, number, number][] = [
    [0, 1, 2],
    [2, 1, 3],
    [3, 1, 5],
    [5, 1, 0],
    [2, 4, 0],
    [3, 4, 2],
    [5, 4, 3],
    [0, 4, 5],
  ];
  const at = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [
      c[0] + (v[0] / l) * size[0],
      Math.max(bottom, c[1] + (v[1] / l) * size[1]),
      c[2] + (v[2] / l) * size[2],
    ];
  };
  const half = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  for (const [i, j, k] of faces) {
    const a = axes[i]!;
    const b = axes[j]!;
    const d = axes[k]!;
    const ab = half(a, b);
    const bd = half(b, d);
    const da = half(d, a);
    for (const [p, q, r] of [
      [a, ab, da],
      [ab, b, bd],
      [da, bd, d],
      [ab, bd, da],
    ] as const) {
      const pa = at(p);
      const pb = at(q);
      const pc = at(r);
      list.add(pa, pb, pc, cloudColor(normalOf(pa, pb, pc)));
    }
  }
}

/**
 * Builds the clouds in directions from the camera: soft heaps of puffs with flat bottoms, more of
 * them low over the horizon. The farther puffs of a cloud draw first, because the far parts draw
 * with no depth test.
 *
 * @returns The geometry, with no index.
 */
export function cloudGeometry(): BufferGeometry {
  const list = new IslandFaces();
  const random = randomOf(808);
  const [low, high] = ISLAND_SKY.cloudElevation;
  for (let k = 0; k < ISLAND_SKY.clouds; k++) {
    const azimuth = (k / ISLAND_SKY.clouds) * Math.PI * 2 + (random() - 0.5) * 0.25;
    const elevation = low + (high - low) * random() ** 1.8;
    // A low cloud is far, so it looks small and flat.
    const scale = 0.035 + 0.07 * ((elevation - low) / (high - low)) + 0.02 * random();
    const width = scale * (1.2 + random() * 1.2);
    const puffs = 4 + Math.floor(random() * 4);
    const middle: Vec3 = [
      Math.cos(elevation) * Math.sin(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.cos(azimuth),
    ];
    const across: Vec3 = [Math.cos(azimuth), 0, -Math.sin(azimuth)];
    const bottom = middle[1] - scale * 0.12;
    const parts: { readonly c: Vec3; readonly size: Vec3; readonly depth: number }[] = [];
    for (let i = 0; i < puffs; i++) {
      const t = (i / (puffs - 1) - 0.5) * 2;
      const r = scale * (0.32 + 0.4 * (1 - Math.abs(t)) + 0.15 * random());
      const depth = (random() - 0.5) * scale * 0.6;
      const c: Vec3 = [
        middle[0] + across[0] * t * width * 0.5 + middle[0] * depth,
        bottom + r * (0.35 + 0.25 * random()),
        middle[2] + across[2] * t * width * 0.5 + middle[2] * depth,
      ];
      parts.push({ c, size: [r, r * 0.72, r], depth });
    }
    for (const part of parts.toSorted((a, b) => b.depth - a.depth)) {
      addPuff(list, part.c, part.size, bottom);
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
}

/**
 * Adds a far island: a cone of rings from a thin beach up to its top, green jungle low and rock
 * high, in the blue haze of the distance. The rows go from the foot up, because the far parts
 * draw with no depth test.
 *
 * @param list The triangles.
 * @param island The island.
 * @param haze The share of the haze, from 0 to 1.
 */
function addFarIsland(list: IslandFaces, island: FarIsland, haze: number): void {
  const random = randomOf(island.seed);
  const sides = 22;
  // The profile of a volcano: the share of the height and of the radius of each ring, from a thin
  // beach at the water up a wide foot and steep upper slopes to the rim of its crater. The foot
  // stands below the horizon, so the first ring holds the drop of the foot.
  const drop = -island.at[1];
  const profile: readonly (readonly [number, number, Rgb])[] = [
    [0, 1, SKY_COLORS.beach],
    [(drop + 1.4) / island.height, 0.97, SKY_COLORS.jungle],
    [0.12, 0.84, SKY_COLORS.jungle],
    [0.28, 0.64, SKY_COLORS.jungle],
    [0.48, 0.45, SKY_COLORS.slope],
    [0.68, 0.29, SKY_COLORS.slope],
    [0.86, 0.17, SKY_COLORS.rock],
    [1 - island.crater, 0.1, SKY_COLORS.rock],
  ];
  const offsets = Array.from({ length: sides }, () => 0.88 + 0.24 * random());
  const rings = profile.map(([h, r], i) =>
    Array.from({ length: sides }, (_, k): Vec3 => {
      const a = (k / sides) * Math.PI * 2;
      const wobble = i < 2 ? 1 : offsets[k]! * (0.92 + 0.16 * random());
      const rr = island.radius * r * wobble;
      return [
        island.at[0] + Math.sin(a) * rr,
        island.at[1] + island.height * h,
        island.at[2] + Math.cos(a) * rr,
      ];
    }),
  );
  for (let i = 0; i < rings.length - 1; i++) {
    const color = profile[i]![2];
    const low = rings[i]!;
    const high = rings[i + 1]!;
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      for (const [a, b, c] of [
        [low[k]!, low[j]!, high[j]!],
        [low[k]!, high[j]!, high[k]!],
      ] as const) {
        const n = normalOf(a, b, c);
        const sun = Math.max(
          0,
          n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2],
        );
        const lit: Rgb = [
          color[0] * (0.7 + 2.2 * sun),
          color[1] * (0.7 + 2.2 * sun),
          color[2] * (0.7 + 2.2 * sun),
        ];
        list.add(a, b, c, mix(lit, SKY_COLORS.haze, haze));
      }
    }
  }
  const top = rings[rings.length - 1]!;
  const crater: Vec3 = [
    island.at[0],
    island.at[1] + island.height * (1 - island.crater * 2.5),
    island.at[2],
  ];
  for (let k = 0; k < sides; k++) {
    list.add(
      top[k]!,
      top[(k + 1) % sides]!,
      crater,
      mix(SKY_COLORS.rock, SKY_COLORS.haze, haze * 0.8),
    );
  }
}

/**
 * Builds the far islands on the horizon in directions from the camera: a green volcano behind the
 * stage, a little to the left, and a low islet at the right. They draw at the far plane after the
 * clouds, and the sea covers their foot a little below the horizon.
 *
 * @returns The geometry, with no index.
 */
export function farIslandGeometry(): BufferGeometry {
  const list = new IslandFaces();
  const { volcano, islet } = ISLAND_SKY;
  const place = (turn: number, distance: number): Vec3 => [
    -Math.sin(turn) * distance,
    -0.004 * distance,
    -Math.cos(turn) * distance,
  ];
  addFarIsland(
    list,
    {
      at: place(volcano.turn, volcano.distance),
      radius: volcano.radius,
      height: volcano.height,
      seed: 11,
      crater: 0.06,
    },
    0.15,
  );
  addFarIsland(
    list,
    {
      at: place(islet.turn, islet.distance),
      radius: islet.radius,
      height: islet.height,
      seed: 23,
      crater: 0,
    },
    0.2,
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
  const random = randomOf(4040);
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

import { BoxGeometry, BufferAttribute, BufferGeometry, Vector4 } from 'three';

import { clamp01 } from '@pawchestra/core/math.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { IslandFaces, SUN_DIRECTION } from './island-mesh.ts';
import { OCTAHEDRON_AXES, OCTAHEDRON_FACES, mix, normalOf } from '../venue-mesh.ts';

/** The sky, the clouds, the far islands, and the gulls of the sunny island (design 4.5, venues). */
const ISLAND_SKY = {
  /**
   * `elevation` and `size` are in radians. No cloud stands high in the sky, because a view from
   * below shows its flat bottom.
   */
  clouds: [
    { count: 18, elevation: [0.03, 0.085], size: [0.026, 0.05], towers: 7 },
    { count: 8, elevation: [0.16, 0.4], size: [0.045, 0.08], towers: 2 },
    { count: 16, elevation: [0.1, 0.32], size: [0.018, 0.034], towers: 2 },
  ],
  /**
   * `turn` is from the back of the stage axis toward the left, in radians. The rest are in meters.
   */
  volcano: { turn: 0.02, distance: 640, radius: 185, height: 37 },
  hills: { turn: 0.17, distance: 700, radius: 120, height: 24 },
  islet: { turn: -0.36, distance: 720, radius: 80, height: 12 },
  /**
   * A camera at the front right of the stage sees it behind the lighthouse, so the horizon there
   * has a second plane of depth. The default view does not reach it.
   */
  cape: { turn: 0.55, distance: 900, radius: 170, height: 26 },
  /** `height` is in meters above the water. */
  gulls: { count: 12, height: [4.5, 14] },
} as const;

/** In linear values. */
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

/** A box around the camera. The shader gives each pixel the color of its direction. */
export function skyGeometry(): BufferGeometry {
  return new BoxGeometry(2, 2, 2);
}

/** `n` and `view` are unit vectors, and `height` is from 0 at the bottom to 1 at the top. */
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

/** `size` is the radius in x, y, and z. `fine` gives 128 faces instead of 32. */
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

/** The farther puffs of a cloud draw first, because the far parts draw with no depth test. */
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

/** In meters, except `crater` as a part of the height. */
interface FarIsland {
  readonly at: Vec3;
  readonly radius: number;
  readonly height: number;
  readonly seed: number;
  readonly crater: number;
  readonly ridges: number;
}

/**
 * The rows go from the foot up, because the far parts draw with no depth test. `haze` is from 0
 * to 1.
 */
function addFarIsland(list: IslandFaces, island: FarIsland, haze: number): void {
  const random = mulberry32(island.seed);
  const sides = 40;
  // The share of the height and of the radius of each ring. The foot stands below the horizon.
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
    const base = mix(green, SKY_COLORS.rock, clamp01((h - 0.78) * 4));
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
 * Returns the turn and the elevation of the volcano, then those of the hills, in radians, for
 * `FAR_FRAGMENT`. The turn is toward the right of the back axis.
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
 * Sets the attributes `gull` (the middle of the circle x and z, its radius, and its phase) and
 * `height` for `GULL_VERTEX`.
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

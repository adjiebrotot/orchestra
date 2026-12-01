import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mulberry32 } from '../pose/random.ts';
import { addMound } from './christmas-town-props.ts';
import { lightAt } from './christmas-town-mesh.ts';
import type { Bake, Triangles } from './christmas-town-mesh.ts';

/**
 * The rim of snow on the edge of the top of the stage of the Christmas town (design 4.5, venues):
 * the snow that fell on the edge of a timber stage and settled there. Its width and its height
 * change along the edge. It has soft lumps, a few small gaps where the wood shows, heaps at the
 * corners where the posts stand, and a soft lip that curls over the outer edge in places. The
 * values are in meters.
 */
export const RIM = {
  /** The largest distance between two cuts of the rim along the outline. */
  step: 0.1,
  /**
   * The cells of the noise along the outline, each with its length: the wide changes of the
   * width, the wide and the short changes of the height, the gaps, and the curl of the lip.
   */
  cells: { width: 1.5, height: 1.1, lump: 0.5, gap: 1.4, curl: 1.3 },
  /** The least and the largest width of the rim, from the outline in. */
  width: [0.08, 0.35],
  /** The least and the largest height of the round top of the rim above the stage top. */
  height: [0.05, 0.19],
  /**
   * A gap: the values of its noise between which the snow grows from a dust to its full size. A
   * lower noise gives a thinner rim.
   */
  gap: [0.07, 0.2],
  /** The height and the width of the dust of snow in a gap. */
  dust: [0.012, 0.07],
  /** The largest reach of the lip past the outline, and the values of its noise that grow it. */
  curl: { reach: 0.075, grow: [0.45, 0.85] },
  /** The largest depth of the droop of the lip over the top of the skirt. */
  drip: 0.05,
  /** The heap at a corner: how far it reaches along the outline, and its extra height and width. */
  corner: { reach: 0.6, height: 0.5, width: 0.3 },
  /** The distance from the end of a rim over which it falls to nothing, such as at the steps. */
  taper: 0.6,
  /** The tint of the light of the stage on the inner side, and of the night on the outer side. */
  warm: [1.3, 1.04, 0.74],
  cool: [0.82, 0.95, 1.25],
} as const;

/**
 * Makes a smooth noise along a closed line: a ring of random values that the function reads with
 * a smooth curve, so that the end of the line meets its start.
 *
 * @param random The random source.
 * @param length The length of the line.
 * @param cell The wanted length of one cell of the noise.
 * @returns A function that gives a number from 0 to 1 at a distance along the line.
 */
function loopNoise(random: () => number, length: number, cell: number): (s: number) => number {
  const count = Math.max(3, Math.round(length / cell));
  const values = Array.from({ length: count }, () => random());
  return (s) => {
    const x = (s / length) * count;
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    const a = values[((i % count) + count) % count]!;
    const b = values[(((i + 1) % count) + count) % count]!;
    return a + (b - a) * u;
  };
}

/**
 * Gives the smooth step of GLSL.
 *
 * @param a The value that gives 0.
 * @param b The value that gives 1.
 * @param x The value.
 * @returns The step, from 0 to 1.
 */
function step(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Adds the rim of snow on the edge of the top of the stage: a lumpy bank that follows the outline.
 * Each corner takes the light of the round bank, so the rim is soft. The inner side takes a warm
 * tint of the stage light, and the outer side a cool tint of the night.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param outline The corners of the outline of the stage, x and z, counterclockwise from above.
 * @param snow The linear color of the snow.
 * @param sides The sides of the outline with a rim, each by the index of its first corner.
 */
export function addSnowRim(
  list: Triangles,
  bake: Bake,
  outline: readonly (readonly [number, number])[],
  snow: Rgb,
  sides: readonly number[],
): void {
  const random = mulberry32(1224);
  const count = outline.length;
  const lengths = outline.map((a, i) => {
    const b = outline[(i + 1) % count]!;
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((sum, l) => sum + l, 0));
  const total = lengths.reduce((sum, l) => sum + l, 0);
  const outOf = (i: number): [number, number] => {
    const a = outline[(i + count) % count]!;
    const b = outline[(i + 1) % count]!;
    const length = lengths[(i + count) % count]!;
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  };
  const { cells, width, height, gap, dust, curl, corner, taper, warm, cool } = RIM;
  const noiseWidth = loopNoise(random, total, cells.width);
  const noiseHeight = loopNoise(random, total, cells.height);
  const noiseLump = loopNoise(random, total, cells.lump);
  const noiseGap = loopNoise(random, total, cells.gap);
  const noiseCurl = loopNoise(random, total, cells.curl);
  const noiseJitter = loopNoise(random, total, 0.17);
  const noiseDrip = loopNoise(random, total, 0.3);
  const noiseFine = loopNoise(random, total, 0.23);
  // The distance along the outline from a place to the nearest corner, and to the nearest side
  // with no rim.
  const cornerAt = (s: number): number => {
    let near = Infinity;
    for (const start of starts) {
      const d = Math.abs(s - start);
      near = Math.min(near, d, total - d);
    }
    return near;
  };
  const bare = outline.map((_, i) => i).filter((i) => !sides.includes(i));
  const bareAt = (s: number): number => {
    let near = Infinity;
    for (const i of bare) {
      const a = starts[i]!;
      const b = a + lengths[i]!;
      near = Math.min(
        near,
        s < a ? Math.min(a - s, s + total - b) : s > b ? Math.min(s - b, a + total - s) : 0,
      );
    }
    return near;
  };

  // The size of the rim at a distance along the outline: its height and its width, how far its lip
  // reaches past the outline, how deep the lip droops, and its share of full snow.
  const sizeAt = (s: number) => {
    const grow = step(gap[0], gap[1], noiseGap(s));
    const heap = Math.exp(-((cornerAt(s) / corner.reach) ** 2));
    const lump = (0.55 + 0.9 * noiseLump(s) ** 1.2) * (0.82 + 0.36 * noiseFine(s));
    const long = 0.35 + 0.9 * noiseHeight(s);
    const jitter = 0.94 + 0.12 * noiseJitter(s);
    const fade = step(0, taper, bareAt(s));
    const full = grow * fade;
    let h = (height[0] + (height[1] - height[0]) * Math.min(1, long * lump * 0.8)) * jitter;
    h *= 1 + corner.height * heap;
    let w = width[0] + (width[1] - width[0]) * (0.65 * noiseWidth(s) + 0.35 * noiseLump(s + 1.7));
    w = Math.min(
      width[1] + 0.03,
      w * (1 + corner.width * heap) * (0.9 + 0.2 * noiseJitter(s + 3.1)),
    );
    h = dust[0] + (h - dust[0]) * full;
    w = dust[1] + (w - dust[1]) * full;
    h *= fade;
    w = Math.max(0.02, w * (0.4 + 0.6 * fade));
    const o =
      curl.reach * step(curl.grow[0], curl.grow[1], noiseCurl(s)) * full * (0.6 + 0.4 * lump);
    // The lip droops over the top of the skirt in places, with a scalloped edge.
    const drip = RIM.drip * step(0.35, 0.8, noiseDrip(s)) * full * step(0.3, 0.6, noiseCurl(s + 5));
    return { h, w, o, drip, full };
  };

  // A cut of the rim: the points of its profile, and the color at each point.
  const cutAt = (at: readonly [number, number], out: readonly [number, number], s: number) => {
    const reachOut = Math.hypot(out[0], out[1]);
    const { h, w, o, drip, full } = sizeAt(s);
    const profile: [number, number][] = [
      [-o - 0.014, -0.014 - 0.4 * o - drip],
      [-o - 0.004, 0.012 + 0.2 * h - 0.3 * drip],
      [-0.45 * o, 0.012 + 0.72 * h],
      [0.12 * w, h],
      [0.38 * w, 0.94 * h],
      [0.68 * w, 0.52 * h],
      [0.88 * w, 0.16 * h],
      [w, 0.002],
    ];
    // Each point of the top has a small own shift, so that the rim has soft facets.
    const points = profile.map(([d, y], k): Vec3 => {
      const free = k >= 3 && k <= 6 ? 1 : 0;
      const dd = d + (random() - 0.5) * 0.05 * w * free * 2;
      const dy = y + (random() - 0.5) * 0.3 * h * free * full;
      return [at[0] - out[0] * dd, Math.max(0.002, dy), at[1] - out[1] * dd];
    });
    const colors = profile.map((_, k): Rgb => {
      const [d0, y0] = profile[Math.max(0, k - 1)]!;
      const [d1, y1] = profile[Math.min(profile.length - 1, k + 1)]!;
      // The profile goes up and in, so its normal is its direction turned out and up.
      const nOut = y1 - y0;
      const nUp = d1 - d0;
      const l = Math.hypot(nOut, nUp);
      const flat: [number, number] = [nOut / l, Math.max(0.25, nUp / l)];
      const n: Vec3 = [(out[0] / reachOut) * flat[0], flat[1], (out[1] / reachOut) * flat[0]];
      const light = lightAt(bake, points[k]!, n);
      // The inner side faces the stage, and the outer side faces the night.
      const inner = Math.min(1, Math.max(0, -flat[0] * 1.6));
      const outer = Math.min(1, Math.max(0, flat[0] * 1.6));
      const tint = (c: 0 | 1 | 2): number => 1 + inner * (warm[c] - 1) + outer * (cool[c] - 1);
      // Contact shade at the foot of the rim, and a dark underside of the lip.
      const occlusion =
        k === 0
          ? 0.55
          : k === 1
            ? 0.78
            : k === profile.length - 1
              ? 0.8
              : k === profile.length - 2
                ? 0.92
                : 1;
      return [
        snow[0] * light[0] * tint(0) * occlusion,
        snow[1] * light[1] * tint(1) * occlusion,
        snow[2] * light[2] * tint(2) * occlusion,
      ];
    });
    return { points, colors };
  };

  // The lumps: a few round heaps on the ridge of the rim, so that its top is not smooth. A lump
  // sits inside the width of the rim at its place.
  const lumps = loopNoise(random, total, 0.5);
  for (const side of sides) {
    const a = outline[side]!;
    const b = outline[(side + 1) % count]!;
    const out0 = outOf(side);
    const n = Math.floor(lengths[side]! / 0.4);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.15 + 0.7 * random()) / n;
      const s = starts[side]! + t * lengths[side]!;
      const size = sizeAt(s);
      if (random() > 0.25 + 0.5 * lumps(s) || size.full < 0.7 || size.w < 0.2) {
        continue;
      }
      const radius = Math.min(0.1, size.w * 0.34) * (0.8 + 0.4 * random());
      const across = size.w * (0.3 + 0.15 * random());
      // The heap stands on the ridge, so its foot is at the height of the ridge there.
      const place: Vec3 = [
        a[0] + (b[0] - a[0]) * t - out0[0] * across,
        size.h * 0.55,
        a[1] + (b[1] - a[1]) * t - out0[1] * across,
      ];
      addMound(
        list,
        bake,
        place,
        radius,
        size.h * (0.3 + 0.25 * random()),
        1300 + side * 101 + k,
        snow,
      );
    }
  }
  for (const side of sides) {
    const a = outline[side]!;
    const b = outline[(side + 1) % count]!;
    const out = outOf(side);
    // The cut at each end of the side takes the direction between its two sides, so that the rims
    // of two sides meet.
    const miter = (other: readonly [number, number]): [number, number] => {
      const scale = 1 / (1 + other[0] * out[0] + other[1] * out[1]);
      return [(other[0] + out[0]) * scale, (other[1] + out[1]) * scale];
    };
    const steps = Math.ceil(lengths[side]! / RIM.step);
    const cuts = [cutAt(a, miter(outOf(side - 1)), starts[side]!)];
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      cuts.push(
        cutAt(
          [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
          out,
          starts[side]! + t * lengths[side]!,
        ),
      );
    }
    cuts.push(cutAt(b, miter(outOf(side + 1)), starts[side]! + lengths[side]!));
    for (let i = 0; i + 1 < cuts.length; i++) {
      const p = cuts[i]!;
      const q = cuts[i + 1]!;
      for (let k = 0; k + 1 < p.points.length; k++) {
        list.addColors(
          p.points[k]!,
          q.points[k]!,
          q.points[k + 1]!,
          p.colors[k]!,
          q.colors[k]!,
          q.colors[k + 1]!,
        );
        list.addColors(
          p.points[k]!,
          q.points[k + 1]!,
          p.points[k + 1]!,
          p.colors[k]!,
          q.colors[k + 1]!,
          p.colors[k + 1]!,
        );
      }
    }
  }
}

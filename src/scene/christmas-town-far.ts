import type { BufferGeometry } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { Triangles, mix, normalOf } from './christmas-town-mesh.ts';
import { glslFloat } from './christmas-town-snow.ts';
import { HASH_GLSL } from './hash-glsl.ts';

/**
 * The far land of the Christmas town (design 4.5, venues): three ranges of mountains at the far
 * plane, the far forest on the horizon, and the far snow fields below it, with their shader.
 */

/** One range of the far mountains: a ring of peaks around the town. */
interface FarRange {
  /** The distance of the ridge of the range from the town, as a part of the far distance. */
  readonly distance: number;
  /** The number of peaks around the horizon. */
  readonly peaks: number;
  /** The lowest and the highest peak, as the tangent of the elevation of its top. */
  readonly height: readonly [number, number];
  /** How far the spur of each peak comes toward the town, as a part of the distance. */
  readonly spur: number;
  /** The elevation of the snow line, as a tangent: a slope has the color of the top above it. */
  readonly line: number;
  /** The linear color of a slope above the snow line: snow. */
  readonly top: Rgb;
  /** The linear color of a slope below the snow line: rock, or forest. */
  readonly foot: Rgb;
  /** The share of the mist in the colors of the range. A farther range has more mist. */
  readonly mist: number;
  /** The number of small pines on each edge of the outline, for a range with forest. */
  readonly pines: number;
  /** The seed of the range. */
  readonly seed: number;
}

/** The values of the far land. */
const FAR_LAND = {
  /**
   * The ranges, from the farthest to the nearest: far peaks with snow caps over rock, a middle
   * range of lower peaks, and a near ridge with forest and a dust of snow on its tops.
   */
  ranges: [
    {
      distance: 1,
      peaks: 22,
      height: [0.14, 0.31],
      spur: 0.3,
      line: 0.14,
      top: [0.62, 0.7, 0.9],
      foot: [0.13, 0.135, 0.18],
      mist: 0.2,
      pines: 0,
      seed: 11,
    },
    {
      distance: 0.9,
      peaks: 30,
      height: [0.08, 0.18],
      spur: 0.26,
      line: 0.1,
      top: [0.66, 0.74, 0.94],
      foot: [0.1, 0.105, 0.14],
      mist: 0.08,
      pines: 0,
      seed: 23,
    },
    {
      distance: 0.8,
      peaks: 38,
      height: [0.04, 0.09],
      spur: 0.22,
      line: 0.058,
      top: [0.34, 0.4, 0.56],
      foot: [0.035, 0.055, 0.075],
      mist: 0.02,
      pines: 4,
      seed: 37,
    },
  ] satisfies readonly FarRange[],
  /**
   * The unit direction toward the light of the moon on the far land: from the side of the moon of
   * the sky, and turned to the front, so that the slopes that face the town show a light side and
   * a side in shade. With the direction of the moon of the sky, both sides were in shade.
   */
  light: [0.8192, 0.4915, 0.2949],
  /** The light of the moon on a slope that faces it, in linear values. */
  moon: [0.34, 0.37, 0.46],
  /** The light of the night sky on each slope, in linear values: the blue of a side in shade. */
  sky: [0.03, 0.042, 0.09],
  /** The linear color of the blue mist of the night at the feet of the mountains. */
  mist: [0.04, 0.037, 0.092],
  /** The elevation, as a tangent, below which a slope goes into the mist. */
  mistTop: 0.05,
  /** The linear color of the far snow fields at the lowest edge of the far land. */
  field: [0.036, 0.047, 0.105],
  /** The linear color of the far forest on the horizon. */
  forest: [0.008, 0.011, 0.024],
  /** The number of pines of the far forest on the horizon. */
  pines: 260,
  /**
   * The gullies and the ribs of the slopes (`LAND_FRAGMENT`): the number of cells of the noise
   * around the horizon, its cells for each unit of the height of a direction, and the share of
   * the light that it takes away or adds. Flat slopes with one color looked like paper cut-outs
   * at the top of the wide shots.
   */
  gullies: { cells: 440, rise: 8, depth: 0.22 },
} as const;

/**
 * Adds one triangle of the far land with its front toward the town, so that the camera in the
 * middle sees it.
 *
 * @param list The triangles.
 * @param corners The three corners.
 * @param colors The linear color of each corner.
 */
function addInward(
  list: Triangles,
  corners: readonly [Vec3, Vec3, Vec3],
  colors: readonly [Rgb, Rgb, Rgb],
): void {
  const [a, b, c] = corners;
  const n = normalOf(a, b, c);
  const toward =
    n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]);
  if (toward < 0) {
    list.addColors(a, b, c, colors[0], colors[1], colors[2]);
  } else {
    list.addColors(a, c, b, colors[0], colors[2], colors[1]);
  }
}

/**
 * Gives the point of a line at a share of its length.
 *
 * @param a The start of the line.
 * @param b The end of the line.
 * @param t The share, from 0 at the start to 1 at the end.
 * @returns The point.
 */
function along(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Adds one slope of a mountain: a triangle from its top down to two low points. The part above
 * the snow line of the range has the color of the top, with a jagged lower edge, and the rest has
 * the color of the foot. The slope takes the light of the moon on its face, and its low points go
 * into the mist.
 *
 * @param list The triangles.
 * @param range The range of the mountain.
 * @param top The top of the slope.
 * @param lows The two low points of the slope.
 * @param random The random source.
 */
function addSlope(
  list: Triangles,
  range: FarRange,
  top: Vec3,
  lows: readonly [Vec3, Vec3],
  random: () => number,
): void {
  // The normal toward the town gives the light of the moon on the slope.
  let n = normalOf(top, lows[0], lows[1]);
  if (n[0] * top[0] + n[2] * top[2] > 0) {
    n = [-n[0], -n[1], -n[2]];
  }
  const [lx, ly, lz] = FAR_LAND.light;
  const moon = Math.max(0, n[0] * lx + n[1] * ly + n[2] * lz);
  const tone = 0.88 + 0.24 * random();
  const colorAt = (p: Vec3, base: Rgb): Rgb => {
    const low = Math.min(1, Math.max(0, 1 - p[1] / (FAR_LAND.mistTop * range.distance)));
    const mist = range.mist + (1 - range.mist) * low * low;
    const lit: Rgb = [
      base[0] * tone * (FAR_LAND.sky[0] + FAR_LAND.moon[0] * moon),
      base[1] * tone * (FAR_LAND.sky[1] + FAR_LAND.moon[1] * moon),
      base[2] * tone * (FAR_LAND.sky[2] + FAR_LAND.moon[2] * moon),
    ];
    return mix(lit, FAR_LAND.mist, mist);
  };
  const face = (a: Vec3, b: Vec3, c: Vec3, base: Rgb): void => {
    addInward(list, [a, b, c], [colorAt(a, base), colorAt(b, base), colorAt(c, base)]);
  };
  // The snow line cuts the slope at one height, which differs a little from slope to slope, so
  // that the line is jagged along the range. The part above the line is snow.
  const line = range.line * range.distance * (0.82 + 0.36 * random());
  const corners: readonly Vec3[] = [top, lows[0], lows[1]];
  const above: Vec3[] = [];
  const below: Vec3[] = [];
  for (const [k, p] of corners.entries()) {
    const q = corners[(k + 1) % 3]!;
    (p[1] >= line ? above : below).push(p);
    if (p[1] >= line !== q[1] >= line) {
      const cut = along(p, q, (line - p[1]) / (q[1] - p[1]));
      above.push(cut);
      below.push(cut);
    }
  }
  for (const [part, base] of [
    [above, range.top],
    [below, range.foot],
  ] as const) {
    for (let k = 1; k + 1 < part.length; k++) {
      face(part[0]!, part[k]!, part[k + 1]!, base);
    }
  }
}

/**
 * Adds one range of mountains: a ring of peaks with a saddle between two neighbors, and a shoulder
 * on each ridge from a peak to a saddle, so that the outline is jagged. A spur runs from each peak
 * toward the town, so each peak has slopes to each side of its spur, and one side takes the light
 * of the moon. A range with forest has small pines on its outline.
 *
 * @param list The triangles.
 * @param range The range.
 */
function addRange(list: Triangles, range: FarRange): void {
  const random = mulberry32(range.seed);
  const { distance: d, peaks: count } = range;
  const [low, high] = range.height;
  const step = (Math.PI * 2) / count;
  const point = (a: number, height: number, radius: number): Vec3 => [
    Math.sin(a) * radius,
    height * radius,
    -Math.cos(a) * radius,
  ];
  const turns: number[] = [];
  const heights: number[] = [];
  const feet: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5 + (random() - 0.5) * 0.5) * step;
    // The peaks come in groups of high and low peaks, so that the outline has high massifs.
    const group = 0.5 + 0.5 * Math.sin(a * 2 + range.seed) * Math.sin(a * 3.3 + range.seed * 1.7);
    turns.push(a);
    heights.push(low + (high - low) * Math.min(1, group * (0.45 + 0.75 * random())));
    feet.push(point(a + (random() - 0.5) * 0.7 * step, -0.03, d * (1 - range.spur)));
  }
  const saddleTurns: number[] = [];
  const saddleHeights: number[] = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    saddleTurns.push((i + 1 + (random() - 0.5) * 0.3) * step);
    saddleHeights.push(Math.min(heights[i]!, heights[j]!) * (0.38 + 0.3 * random()));
  }
  const pine = mix(FAR_LAND.forest, FAR_LAND.mist, range.mist);
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const before = (i + count - 1) % count;
    const top = point(turns[i]!, heights[i]!, d);
    const foot = feet[i]!;
    // Each side of the peak: the ridge from the top over a shoulder down to the saddle.
    for (const [saddleTurn, saddleHeight] of [
      [saddleTurns[before]! - (i === 0 ? Math.PI * 2 : 0), saddleHeights[before]!],
      [saddleTurns[i]!, saddleHeights[i]!],
    ] as const) {
      const saddle = point(saddleTurn, saddleHeight, d);
      const t = 0.35 + 0.3 * random();
      const bump = (heights[i]! - saddleHeight) * (random() - 0.35) * 0.3;
      const shoulder = point(
        turns[i]! + (saddleTurn - turns[i]!) * t,
        heights[i]! + (saddleHeight - heights[i]!) * t + bump,
        d,
      );
      addSlope(list, range, top, [shoulder, foot], random);
      addSlope(list, range, shoulder, [saddle, foot], random);
      // The pines of a range with forest: small dark teeth on the outline.
      const ridge: readonly [Vec3, Vec3][] = [
        [top, shoulder],
        [shoulder, saddle],
      ];
      for (const [from, to] of ridge) {
        for (let k = 0; k < range.pines / 2; k++) {
          const s = (k + 0.2 + 0.6 * random()) / (range.pines / 2);
          const width = 0.07 + 0.06 * random();
          const tip = along(from, to, s);
          addInward(
            list,
            [
              along(from, to, s - width),
              along(from, to, s + width),
              [tip[0], tip[1] + (0.008 + 0.01 * random()) * d, tip[2]],
            ],
            [pine, pine, pine],
          );
        }
      }
    }
    const valley = point(saddleTurns[i]!, saddleHeights[i]!, d);
    addSlope(list, range, valley, [foot, feet[j]!], random);
  }
}

/**
 * Builds the far land in directions from the camera: the ranges of mountains of {@link FAR_LAND}
 * from the farthest to the nearest, the far snow fields below the horizon, and a dark line of far
 * pines on the horizon. The shader puts each point at the far plane, so the land has no parallax
 * and the far plane does not cut it. A nearer range hides the feet of a farther range, because the
 * triangles draw in their order with no depth test.
 *
 * @returns The geometry, with no index.
 */
export function farGeometry(): BufferGeometry {
  const list = new Triangles();
  for (const range of FAR_LAND.ranges) {
    addRange(list, range);
  }
  // The far snow fields below the horizon, darker toward the far forest, and the forest: a dense
  // line of thin dark pines on the horizon. One tone for all pines gives no stripes.
  const random = mulberry32(4242);
  const { field, forest } = FAR_LAND;
  const n = 96;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    const top0: Vec3 = [Math.sin(a0), 0.006, -Math.cos(a0)];
    const top1: Vec3 = [Math.sin(a1), 0.006, -Math.cos(a1)];
    const low0: Vec3 = [top0[0], -0.3, top0[2]];
    const low1: Vec3 = [top1[0], -0.3, top1[2]];
    list.addColors(low0, top1, top0, field, forest, forest);
    list.addColors(low0, low1, top1, field, field, forest);
  }
  for (let k = 0; k < FAR_LAND.pines; k++) {
    const a = random() * Math.PI * 2;
    const w = 0.004 + 0.004 * random();
    const h = 0.01 + 0.022 * random() ** 2;
    const x = Math.sin(a);
    const z = -Math.cos(a);
    const tx = Math.cos(a) * w;
    const tz = Math.sin(a) * w;
    list.add([x - tx, 0.004, z - tz], [x + tx, 0.004, z + tz], [x, 0.004 + h, z], forest);
  }
  return list.geometry();
}

// The far land, with gullies and ribs that run down each slope: a ridged noise that is long up
// the slope and short across it, so that dark rock streaks break the snow and light ribs cross
// the rock. The noise wraps once around the horizon, so it has no seam behind the camera. The
// strip below the horizon keeps its colors.
export const LAND_FRAGMENT = /* glsl */ `
${HASH_GLSL}
varying vec3 vDirection;
varying vec3 vColor;

// A value noise whose cells repeat after \`period\` cells in x.
float wrapNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  float a = hash2(vec2(x0, i.y));
  float b = hash2(vec2(x1, i.y));
  float c = hash2(vec2(x0, i.y + 1.0));
  float d = hash2(vec2(x1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec3 d = normalize(vDirection);
  float cells = ${glslFloat(FAR_LAND.gullies.cells)};
  float x = (atan(d.x, -d.z) / 6.2831853 + 0.5) * cells;
  float y = d.y * ${glslFloat(FAR_LAND.gullies.rise)};
  float n = wrapNoise(vec2(x, y), cells) * 0.6 + wrapNoise(vec2(x * 2.0 + 3.0, y * 1.9 + 5.0), cells * 2.0) * 0.4;
  float rib = 1.0 - abs(2.0 * n - 1.0);
  float depth = ${glslFloat(FAR_LAND.gullies.depth)} * smoothstep(0.0, 0.02, d.y);
  gl_FragColor = vec4(vColor * (1.0 - depth + 2.0 * depth * rib * rib), 1.0);
  #include <colorspace_fragment>
}
`;

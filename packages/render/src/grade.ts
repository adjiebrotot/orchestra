import { Data3DTexture, LinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three';

import { runAll } from '@pawchestra/core/score/steps.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { clamp01, smoothstepBetween } from '@pawchestra/core/math.ts';

/** A color with three channels from 0 to 1. */
type GradeColor = readonly [r: number, g: number, b: number];

/** Input and output lightness, from 0 to 1. */
type CurvePoint = readonly [input: number, output: number];

/**
 * The values of the color grade on the display values, after AgX (design 4.5). The grade works in
 * Oklab (Ottosson, 2020), so that a change of the contrast moves no hue.
 */
export const GRADE = {
  /** The tone curve on the lightness: deeper shadows, and lights that stay below white. */
  curve: [
    [0, 0],
    [0.12, 0.09],
    [0.3, 0.27],
    [0.5, 0.525],
    [0.7, 0.76],
    [0.86, 0.91],
    [1, 1],
  ],
  /**
   * The turn of the reds and the oranges toward yellow. AgX moves a bright orange toward pink, so
   * the red fox, the copper, and the varnish looked salmon.
   */
  hue: {
    /** The largest turn, in degrees. */
    turn: 8,
    /** The hue of the largest turn, in degrees. The deep red of the hall is below its reach. */
    center: 40,
    /** The distance from the center at which the turn is 1/e of its largest value, in degrees. */
    width: 14,
  },
  chroma: {
    /** The factor of a clear color. AgX takes the chroma from the lit wood and the fur. */
    clear: 1.28,
    /** The factor of a neutral color, so that white and gray fur stay white and gray. */
    neutral: 0.92,
    /** The chroma at the end of the neutral colors and at the start of the clear colors. */
    range: [0.015, 0.075],
    /** The factor in black, so that the noise of a dark wall has no color. */
    shadow: 0.88,
  },
  /** Added to the two color axes (green to red, blue to yellow) of the lights. */
  highlightTint: [0.001, 0.004],
} as const;

/**
 * Makes a monotone cubic curve through points sorted by increasing input, with each value from 0
 * to 1 (Fritsch and Carlson, 1980).
 */
function monotoneCurve(points: readonly CurvePoint[]): (x: number) => number {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const n = points.length;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    slopes.push(((ys[i + 1] ?? 0) - (ys[i] ?? 0)) / ((xs[i + 1] ?? 0) - (xs[i] ?? 0)));
  }
  const tangents = xs.map((_, i) => {
    const before = slopes[i - 1] ?? slopes[i] ?? 0;
    const after = slopes[i] ?? before;
    return before * after <= 0 ? 0 : (before + after) / 2;
  });
  for (const [i, slope] of slopes.entries()) {
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = (tangents[i] ?? 0) / slope;
    const b = (tangents[i + 1] ?? 0) / slope;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      tangents[i] = t * a * slope;
      tangents[i + 1] = t * b * slope;
    }
  }

  return (x) => {
    const first = xs[0] ?? 0;
    const last = xs[n - 1] ?? 1;
    if (x <= first) {
      return ys[0] ?? 0;
    }
    if (x >= last) {
      return ys[n - 1] ?? 1;
    }
    let i = 0;
    while (x > (xs[i + 1] ?? last)) {
      i++;
    }
    const x0 = xs[i] ?? 0;
    const h = (xs[i + 1] ?? 1) - x0;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * (ys[i] ?? 0) +
      (t3 - 2 * t2 + t) * h * (tangents[i] ?? 0) +
      (-2 * t3 + 3 * t2) * (ys[i + 1] ?? 0) +
      (t3 - t2) * h * (tangents[i + 1] ?? 0)
    );
  };
}

const toLinear = (value: number): number =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const toDisplay = (value: number): number => {
  const v = clamp01(value);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
};

/** Converts a display color to Oklab: the lightness, green to red, and blue to yellow. */
function toOklab(color: GradeColor): [number, number, number] {
  const r = toLinear(clamp01(color[0]));
  const g = toLinear(clamp01(color[1]));
  const b = toLinear(clamp01(color[2]));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab(lightness: number, a: number, b: number): [number, number, number] {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toDisplay(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toDisplay(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toDisplay(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Grades one display color after AgX, with each channel from 0 to 1 (design 4.5). */
function gradeColor(color: GradeColor, curve: (x: number) => number): [number, number, number] {
  const { hue, chroma, highlightTint } = GRADE;
  const [lightness, a, b] = toOklab(color);
  const strength = Math.hypot(a, b);
  const angle = (Math.atan2(b, a) * 180) / Math.PI;
  const [from, to] = chroma.range;
  const clear = smoothstepBetween(from, to, strength);
  const reach = Math.exp(-(((angle - hue.center) / hue.width) ** 2));
  const turned = ((angle + hue.turn * reach * clear) * Math.PI) / 180;
  const gain =
    (chroma.neutral + (chroma.clear - chroma.neutral) * clear) *
    (chroma.shadow + (1 - chroma.shadow) * smoothstepBetween(0.1, 0.4, lightness));
  const light = smoothstepBetween(0.6, 1, lightness);
  return fromOklab(
    curve(lightness),
    strength * gain * Math.cos(turned) + highlightTint[0] * light,
    strength * gain * Math.sin(turned) + highlightTint[1] * light,
  );
}

/**
 * The number of entries of the lookup table on each axis. The middle of the first entry holds the
 * grade of 0, and the middle of the last entry the grade of 1.
 */
export const GRADE_LUT_SIZE = 33;

/**
 * Fills the lookup table in steps, one for each blue entry, as RGBA bytes with red fastest
 * (design 7.2).
 */
function* gradeLutDataSteps(size: number): Steps<Uint8Array> {
  const data = new Uint8Array(size * size * size * 4);
  // The curve reads `GRADE.curve` at the call, so that the look override of the dev server
  // (`apps/web/src/app/look-override.ts`) reaches it.
  const curve = monotoneCurve(GRADE.curve);
  for (let b = 0; b < size; b++) {
    yield;
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const graded = gradeColor([r / (size - 1), g / (size - 1), b / (size - 1)], curve);
        const i = ((b * size + g) * size + r) * 4;
        for (const [channel, value] of graded.entries()) {
          data[i + channel] = Math.round(clamp01(value) * 255);
        }
        data[i + 3] = 255;
      }
    }
  }
  return data;
}

let lut: Data3DTexture | null = null;

/**
 * Gives the shared 3D lookup table of the grade (design 4.5). Its pixels stay in memory, so a
 * restored WebGL context loads it again.
 */
export function gradeLut(): Data3DTexture {
  return lut ?? runAll(gradeLutSteps());
}

/** Makes the lookup table of {@link gradeLut} in steps (design 7.2). */
export function* gradeLutSteps(): Steps<Data3DTexture> {
  if (!lut) {
    const size = GRADE_LUT_SIZE;
    lut = new Data3DTexture(yield* gradeLutDataSteps(size), size, size, size);
    lut.format = RGBAFormat;
    lut.type = UnsignedByteType;
    lut.minFilter = LinearFilter;
    lut.magFilter = LinearFilter;
    lut.colorSpace = NoColorSpace;
    lut.needsUpdate = true;
  }
  return lut;
}

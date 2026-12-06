// The loudness meter of `pnpm loudness` (design 6.8). It measures a stereo signal at 48 kHz with
// the K-weighting and the gates of ITU-R BS.1770-4 and the loudness range of EBU Tech 3342. It
// also gives the true peak with 4 times oversampling, and the gain reduction of a limiter from
// its input and its output. All functions are pure.

/** The K-weighting coefficients are for this rate. */
export const METER_RATE = 48_000;

type Biquad = readonly [number, number, number, number, number];

const K_WEIGHTING: readonly Biquad[] = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621],
];

const HOP = METER_RATE / 10;

const MOMENTARY = (METER_RATE * 4) / 10;

const SHORT_TERM = METER_RATE * 3;

export const QUIET_LUFS = -30;

export interface Stereo {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

export interface Loudness {
  /** In LUFS: the absolute gate is -70 LUFS and the relative gate is -10 LU. */
  readonly integrated: number;
  /** In LU: the 10th to the 95th percentile of the gated short-term values. */
  readonly range: number;
  /** In LUFS. */
  readonly maxShortTerm: number;
  /**
   * Value `i` is the window that ends at `(i + 1) * 0.1 s`. The first 29 windows count the time
   * before the start as silence.
   */
  readonly shortTerm: Float64Array;
  /** In dBFS. */
  readonly samplePeak: number;
  /** In dBTP, from the 4 times oversampled signal. */
  readonly truePeak: number;
}

function filter(input: Float32Array, stages: readonly Biquad[]): Float64Array {
  let x: ArrayLike<number> = input;
  let y = new Float64Array(input.length);
  for (const [b0, b1, b2, a1, a2] of stages) {
    y = new Float64Array(input.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i] ?? 0;
      const out = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = v;
      y2 = y1;
      y1 = out;
      y[i] = out;
    }
    x = y;
  }
  return y;
}

function loudnessOfPower(power: number): number {
  return -0.691 + 10 * Math.log10(power + 1e-30);
}

/** Value `i` is the sum of the first `i` samples, so the array has one more value. */
function energySums(audio: Stereo): Float64Array {
  const left = filter(audio.left, K_WEIGHTING);
  const right = filter(audio.right, K_WEIGHTING);
  const sums = new Float64Array(left.length + 1);
  for (let i = 0; i < left.length; i++) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    sums[i + 1] = (sums[i] ?? 0) + l * l + r * r;
  }
  return sums;
}

/** A signal shorter than the window gives no value. */
function windowPowers(sums: Float64Array, size: number): Float64Array {
  const length = sums.length - 1;
  const count = length >= size ? Math.floor((length - size) / HOP) + 1 : 0;
  const powers = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    const start = k * HOP;
    powers[k] = ((sums[start + size] ?? 0) - (sums[start] ?? 0)) / size;
  }
  return powers;
}

function gatedMean(powers: ArrayLike<number>, gate: number): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < powers.length; i++) {
    const power = powers[i] ?? 0;
    if (loudnessOfPower(power) > gate) {
      sum += power;
      count += 1;
    }
  }
  return count ? sum / count : 0;
}

function percentile(sorted: readonly number[], share: number): number {
  const at = share * (sorted.length - 1);
  const low = sorted[Math.floor(at)] ?? 0;
  const high = sorted[Math.ceil(at)] ?? 0;
  return low + (high - low) * (at - Math.floor(at));
}

/** A Kaiser-windowed sinc of 4 × 48 taps. */
const OVERSAMPLE = 4;

const TAPS_PER_PHASE = 48;

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

function makePhases(): Float64Array[] {
  const length = OVERSAMPLE * TAPS_PER_PHASE;
  const center = (length - 1) / 2;
  const beta = 9;
  const phases = Array.from({ length: OVERSAMPLE }, () => new Float64Array(TAPS_PER_PHASE));
  for (let n = 0; n < length; n++) {
    const t = (n - center) / OVERSAMPLE;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const r = (2 * n) / (length - 1) - 1;
    const tap = sinc * (besselI0(beta * Math.sqrt(1 - r * r)) / besselI0(beta));
    const phase = phases[n % OVERSAMPLE];
    if (phase) {
      phase[Math.floor(n / OVERSAMPLE)] = tap;
    }
  }
  return phases;
}

const PHASES: readonly Float64Array[] = makePhases();

/**
 * It oversamples only near the samples above a quarter (-12 dB) of the sample peak, because an
 * inter-sample peak far above its neighbors does not occur in music.
 */
function truePeakOf(channel: Float32Array, samplePeak: number): number {
  const floor = samplePeak / 4;
  let peak = 0;
  for (let i = TAPS_PER_PHASE; i < channel.length; i++) {
    const near = Math.max(
      Math.abs(channel[i - TAPS_PER_PHASE / 2] ?? 0),
      Math.abs(channel[i - TAPS_PER_PHASE / 2 - 1] ?? 0),
    );
    if (near < floor) {
      continue;
    }
    for (const phase of PHASES) {
      let sum = 0;
      for (let k = 0; k < TAPS_PER_PHASE; k++) {
        sum += (phase[k] ?? 0) * (channel[i - k] ?? 0);
      }
      peak = Math.max(peak, Math.abs(sum));
    }
  }
  return peak;
}

function decibels(value: number): number {
  return 20 * Math.log10(value + 1e-30);
}

export function measureLoudness(audio: Stereo): Loudness {
  const sums = energySums(audio);
  const momentary = windowPowers(sums, MOMENTARY);
  const relative = loudnessOfPower(gatedMean(momentary, -70)) - 10;
  const integrated = loudnessOfPower(gatedMean(momentary, relative));

  const shortPowers = windowPowers(sums, SHORT_TERM);
  const shortGate = loudnessOfPower(gatedMean(shortPowers, -70)) - 20;
  const gated = [...shortPowers]
    .map(loudnessOfPower)
    .filter((value) => value > -70 && value > shortGate)
    .toSorted((a, b) => a - b);
  const range = gated.length ? percentile(gated, 0.95) - percentile(gated, 0.1) : 0;

  const steps = Math.floor((sums.length - 1) / HOP);
  const shortTerm = new Float64Array(steps);
  for (let i = 0; i < steps; i++) {
    const end = (i + 1) * HOP;
    const start = Math.max(0, end - SHORT_TERM);
    shortTerm[i] = loudnessOfPower(((sums[end] ?? 0) - (sums[start] ?? 0)) / SHORT_TERM);
  }

  let peak = 0;
  for (let i = 0; i < audio.left.length; i++) {
    peak = Math.max(peak, Math.abs(audio.left[i] ?? 0), Math.abs(audio.right[i] ?? 0));
  }
  const truePeak = Math.max(peak, truePeakOf(audio.left, peak), truePeakOf(audio.right, peak));

  return {
    integrated,
    range,
    maxShortTerm: Math.max(...shortTerm),
    shortTerm,
    samplePeak: decibels(peak),
    truePeak: decibels(truePeak),
  };
}

export function medianShortTerm(shortTerm: Float64Array, fromSec: number, toSec: number): number {
  const values = [...shortTerm.subarray(Math.round(fromSec * 10), Math.round(toSec * 10))];
  return values.length
    ? percentile(
        values.toSorted((a, b) => a - b),
        0.5,
      )
    : -Infinity;
}

export function shareBelow(shortTerm: Float64Array, toSec: number, below: number): number {
  const values = shortTerm.subarray(0, Math.round(toSec * 10));
  return values.length ? values.filter((value) => value < below).length / values.length : 0;
}

export interface GainReduction {
  /** In samples. */
  readonly delay: number;
  /** In dB. */
  readonly max: number;
  readonly over1: number;
  readonly over3: number;
  /** In dB. */
  readonly p95: number;
}

const GR_BLOCK = METER_RATE / 20;

/** -40 dBFS. */
const GR_FLOOR = 0.01;

function limiterDelay(input: Float32Array, output: Float32Array): number {
  const length = Math.min(input.length, output.length, METER_RATE * 60);
  let best = 0;
  let bestSum = -Infinity;
  for (let lag = 0; lag <= METER_RATE / 50; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < length; i += 4) {
      sum += (input[i] ?? 0) * (output[i + lag] ?? 0);
    }
    if (sum > bestSum) {
      bestSum = sum;
      best = lag;
    }
  }
  return best;
}

export function gainReduction(input: Stereo, output: Stereo): GainReduction {
  const delay = limiterDelay(input.left, output.left);
  const blockPeak = (audio: Stereo, start: number): number => {
    let peak = 0;
    for (let i = start; i < start + GR_BLOCK; i++) {
      peak = Math.max(peak, Math.abs(audio.left[i] ?? 0), Math.abs(audio.right[i] ?? 0));
    }
    return peak;
  };
  const reductions: number[] = [];
  for (let start = 0; start + delay + GR_BLOCK <= output.left.length; start += GR_BLOCK) {
    const before = blockPeak(input, start);
    if (before < GR_FLOOR) {
      continue;
    }
    reductions.push(Math.max(0, decibels(before) - decibels(blockPeak(output, start + delay))));
  }
  const sorted = reductions.toSorted((a, b) => a - b);
  const share = (limit: number): number =>
    sorted.length ? sorted.filter((reduction) => reduction > limit).length / sorted.length : 0;
  return {
    delay,
    max: sorted.at(-1) ?? 0,
    over1: share(1),
    over3: share(3),
    p95: sorted[Math.floor(0.95 * (sorted.length - 1))] ?? 0,
  };
}

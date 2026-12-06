interface LoopPoints {
  readonly start: number;
  readonly end: number;
}

export interface CutSample {
  readonly data: Float32Array;
  readonly loop: LoopPoints | undefined;
  /** The hold time until the tail starts, and the decay rate after it. */
  readonly tail: TailEnvelope | undefined;
}

interface TailEnvelope {
  /** In seconds. */
  readonly holdSec: number;
  readonly decayDbPerSec: number;
}

interface SustainCutOptions {
  readonly loopSec: number;
  readonly crossfadeSec: number;
  /** In dB, such as -15. */
  readonly startDb: number;
}

interface DecayCutOptions {
  /** In dB, such as -50. */
  readonly floorDb: number;
  readonly maxSec: number;
  /**
   * With a tail loop, a sound that is longer than `maxSec` loops its last part, and the volume
   * envelope continues its decay. With 0, such a sound fades out at `maxSec`.
   */
  readonly tailLoopSec: number;
}

const ENVELOPE_SEC = 0.01;

const MIN_DECAY_DB_PER_SEC = 2;

const LOOP_GUARD_FRAMES = 8;

export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) {
    throw new Error('The sound has no channel.');
  }
  const mono = new Float32Array(first.length);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) {
      mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length;
    }
  }
  return mono;
}

/** A first-order high-pass filter at about 3 Hz. The function changes the samples in place. */
export function removeDc(data: Float32Array, sampleRate: number): void {
  const pole = 1 - (2 * Math.PI * 3) / sampleRate;
  let previousIn = 0;
  let previousOut = 0;
  for (let i = 0; i < data.length; i++) {
    const input = data[i] ?? 0;
    const output = input - previousIn + pole * previousOut;
    previousIn = input;
    previousOut = output;
    data[i] = output;
  }
}

export function levelEnvelope(data: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.max(1, Math.round(ENVELOPE_SEC * sampleRate));
  const envelope = new Float32Array(Math.ceil(data.length / hop));
  for (let window = 0; window < envelope.length; window++) {
    let sum = 0;
    const end = Math.min(data.length, (window + 1) * hop);
    for (let i = window * hop; i < end; i++) {
      sum += (data[i] ?? 0) ** 2;
    }
    envelope[window] = Math.sqrt(sum / (end - window * hop));
  }
  return envelope;
}

function decibels(value: number): number {
  return 20 * Math.log10(Math.max(value, 1e-9));
}

function median(values: Float32Array): number {
  const sorted = Float32Array.from(values).toSorted();
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** The onset is the first window within `thresholdDb` of the loudest window, less a pre-roll of 2 ms. */
export function onsetFrame(data: Float32Array, sampleRate: number, thresholdDb: number): number {
  const envelope = levelEnvelope(data, sampleRate);
  const limit = Math.max(...envelope) * 10 ** (thresholdDb / 20);
  const window = envelope.findIndex((value) => value >= limit);
  const hop = Math.round(ENVELOPE_SEC * sampleRate);
  const frameInWindow = data
    .subarray(window * hop, (window + 1) * hop)
    .findIndex((value) => Math.abs(value) >= limit);
  return Math.max(0, window * hop + Math.max(0, frameInWindow) - Math.round(0.002 * sampleRate));
}

function correlation(data: Float32Array, a: number, b: number, length: number): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < length; i++) {
    const x = data[a + i] ?? 0;
    const y = data[b + i] ?? 0;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** The gains keep the power of the blend for any correlation of the two parts. */
function crossfade(data: Float32Array, loop: LoopPoints, length: number): void {
  const fadeStart = loop.end - length;
  const sourceStart = loop.start - length;
  const shared = Math.max(0, correlation(data, fadeStart, sourceStart, length));
  for (let i = 0; i < length; i++) {
    const fadeIn = (i + 0.5) / length;
    const fadeOut = 1 - fadeIn;
    const norm = Math.sqrt(fadeIn ** 2 + fadeOut ** 2 + 2 * shared * fadeIn * fadeOut);
    const out = data[fadeStart + i] ?? 0;
    const into = data[sourceStart + i] ?? 0;
    data[fadeStart + i] = (out * fadeOut + into * fadeIn) / norm;
  }
}

function alignLoopEnd(data: Float32Array, start: number, end: number, period: number): number {
  const window = Math.max(Math.round(2 * period), 64);
  const range = Math.max(1, Math.round(period));
  let best = end;
  let bestScore = -Infinity;
  for (let candidate = end - range; candidate <= end + range; candidate++) {
    if (candidate - window < 0 || candidate > data.length) {
      continue;
    }
    const score = correlation(data, candidate - window, start - window, window);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

function withGuard(data: Float32Array, loop: LoopPoints): Float32Array {
  const out = new Float32Array(loop.end + LOOP_GUARD_FRAMES);
  out.set(data.subarray(0, loop.end));
  for (let i = 0; i < LOOP_GUARD_FRAMES; i++) {
    out[loop.end + i] = data[loop.start + i] ?? 0;
  }
  return out;
}

function smoothEnvelope(envelope: Float32Array, width: number): Float32Array {
  const out = new Float32Array(envelope.length);
  const half = Math.floor(width / 2);
  for (let i = 0; i < envelope.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(envelope.length - 1, i + half); j++) {
      sum += (envelope[j] ?? 0) ** 2;
      count++;
    }
    out[i] = Math.sqrt(sum / count);
  }
  return out;
}

/**
 * The steady level is the median of a 100 ms envelope. The sample starts where this envelope
 * first reaches `startDb` below the steady level, so that a slow swell does not delay the note.
 * The loop starts after the attack, when the level is within 4 dB of the steady level, and it
 * ends before the release, the first point 12 dB below the steady level. The end of the loop
 * moves by up to one period to match the waveform at the loop start, and a crossfade hides the
 * jump. The function does not change `data`.
 *
 * @throws Error if the sound is too short for a loop of 0.2 s.
 */
export function cutSustain(
  data: Float32Array,
  sampleRate: number,
  pitchHz: number,
  options: SustainCutOptions,
): CutSample {
  const hop = Math.round(ENVELOPE_SEC * sampleRate);
  const smooth = smoothEnvelope(levelEnvelope(data, sampleRate), Math.round(0.1 / ENVELOPE_SEC));
  const from = Math.min(smooth.length - 1, Math.round(0.3 / ENVELOPE_SEC));
  const to = Math.max(from + 1, smooth.length - Math.round(0.5 / ENVELOPE_SEC));
  const steady = median(smooth.subarray(from, to));
  const level = (db: number): number => steady * 10 ** (db / 20);
  const startWindow = Math.max(
    0,
    smooth.findIndex((value) => value >= level(options.startDb)),
  );
  const attackEnd = Math.max(
    startWindow,
    smooth.findIndex((value) => value >= level(-4)),
  );
  const releaseWindow = smooth.findIndex((value, index) => index > attackEnd && value < level(-12));
  const head = Math.max(0, startWindow * hop - Math.round(0.01 * sampleRate));
  const releaseFrame = (releaseWindow < 0 ? data.length : releaseWindow * hop) - head;
  const copy = data.slice(head);
  const fadeIn = head > 0 ? Math.min(copy.length, Math.round(0.01 * sampleRate)) : 0;
  for (let i = 0; i < fadeIn; i++) {
    copy[i] = (copy[i] ?? 0) * (i / fadeIn);
  }
  const fade = Math.round(options.crossfadeSec * sampleRate);
  const start = attackEnd * hop - head + fade;
  const length = Math.min(Math.round(options.loopSec * sampleRate), releaseFrame - start - hop);
  if (length < 0.2 * sampleRate) {
    throw new Error(`The sound is too short for a loop: ${data.length / sampleRate} s.`);
  }
  const end = alignLoopEnd(copy, start, start + length, sampleRate / pitchHz);
  const loop = { start, end };
  crossfade(copy, loop, Math.min(fade, end - start));
  return { data: withGuard(copy, loop), loop, tail: undefined };
}

function decaySlope(envelope: Float32Array, from: number, to: number): number {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = Math.max(0, from); i < Math.min(envelope.length, to); i++) {
    const x = i * ENVELOPE_SEC;
    const y = decibels(envelope[i] ?? 0);
    n++;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return Number.isFinite(slope) ? slope : 0;
}

/**
 * A sound that reaches `floorDb` below its peak before `maxSec` ends there, with a short fade. A
 * longer sound either fades out at `maxSec`, or, with a tail loop, loops its last part at a flat
 * level while the volume envelope continues the decay. The decay rate comes from a line fit to
 * the level of the second half of the kept sound, and it is at least
 * {@link MIN_DECAY_DB_PER_SEC}. The function does not change `data`.
 */
export function cutDecay(
  data: Float32Array,
  sampleRate: number,
  pitchHz: number,
  options: DecayCutOptions,
): CutSample {
  const envelope = levelEnvelope(data, sampleRate);
  const hop = Math.round(ENVELOPE_SEC * sampleRate);
  const peak = Math.max(...envelope);
  const limit = peak * 10 ** (options.floorDb / 20);
  let last = envelope.length - 1;
  while (last > 0 && (envelope[last] ?? 0) < limit) {
    last--;
  }
  const floorFrame = Math.min(data.length, (last + 1) * hop);
  const maxFrame = Math.round(options.maxSec * sampleRate);
  if (floorFrame <= maxFrame || options.tailLoopSec <= 0) {
    const length = Math.min(floorFrame, maxFrame, data.length);
    const out = data.slice(0, length);
    const fadeLength = Math.min(length, Math.max(Math.round(0.05 * sampleRate), length * 0.25));
    for (let i = 0; i < fadeLength; i++) {
      out[length - 1 - i] =
        (out[length - 1 - i] ?? 0) * (0.5 - 0.5 * Math.cos((Math.PI * i) / fadeLength));
    }
    return { data: out, loop: undefined, tail: undefined };
  }
  const loopLength = Math.round(options.tailLoopSec * sampleRate);
  const fade = Math.round(loopLength / 2);
  const flatStart = maxFrame - loopLength - fade;
  // The fit covers the second half of the kept sound, so that the beats of a piano string do not
  // hide the decay.
  const fitted = decaySlope(envelope, Math.round(maxFrame / 2 / hop), Math.round(maxFrame / hop));
  const slope = Math.min(-MIN_DECAY_DB_PER_SEC, fitted);
  const copy = data.slice(0, maxFrame);
  for (let i = flatStart; i < maxFrame; i++) {
    copy[i] = (copy[i] ?? 0) * 10 ** ((-slope * (i - flatStart)) / sampleRate / 20);
  }
  const start = maxFrame - loopLength;
  const end = pitchHz > 0 ? alignLoopEnd(copy, start, maxFrame, sampleRate / pitchHz) : maxFrame;
  const loop = { start, end: Math.min(end, maxFrame) };
  crossfade(copy, loop, Math.min(fade, loop.end - loop.start));
  return {
    data: withGuard(copy, loop),
    loop,
    tail: { holdSec: flatStart / sampleRate, decayDbPerSec: -slope },
  };
}

interface PitchEstimate {
  readonly cents: number;
  readonly confidence: number;
}

/** `to` is the end of the window, which must leave one period after it. */
export function estimatePitch(
  data: Float32Array,
  sampleRate: number,
  expectedHz: number,
  from: number,
  to: number,
): PitchEstimate {
  const shortest = Math.floor(sampleRate / (expectedHz * 2 ** (100 / 1200)));
  const longest = Math.ceil(sampleRate / (expectedHz * 2 ** (-100 / 1200)));
  const length = Math.min(to, data.length - longest - 1) - from;
  if (length <= 0) {
    return { cents: 0, confidence: 0 };
  }
  const score = (lag: number): number => correlation(data, from, from + lag, length);
  let bestLag = shortest;
  let best = -Infinity;
  for (let lag = shortest; lag <= longest; lag++) {
    const value = score(lag);
    if (value > best) {
      best = value;
      bestLag = lag;
    }
  }
  const before = score(bestLag - 1);
  const after = score(bestLag + 1);
  const curve = before - 2 * best + after;
  const shift = curve < 0 ? (before - after) / (2 * curve) : 0;
  const hz = sampleRate / (bestLag + shift);
  return { cents: 1200 * Math.log2(hz / expectedHz), confidence: best };
}

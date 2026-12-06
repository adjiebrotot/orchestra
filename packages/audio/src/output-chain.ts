import konzerthausFlacUrl from '../../../assets/hall/detmold-konzerthaus-r2.flac?url';
import konzerthausWavUrl from '../../../assets/hall/detmold-konzerthaus-r2.wav?url';
import stPaulsFlacUrl from '../../../assets/hall/st-pauls-hall-c8m.flac?url';
import stPaulsWavUrl from '../../../assets/hall/st-pauls-hall-c8m.wav?url';

/** Design 6.8, `assets/hall/README.md`. */
interface HallImpulse {
  /** About a third of the size of the WAV file. */
  readonly flacUrl: string;
  /** The fallback for a browser whose `decodeAudioData()` refuses the FLAC file. */
  readonly wavUrl: string;
}

/** St Paul's Hall, Huddersfield: T30 about 2.1 s. */
const ST_PAULS_HALL: HallImpulse = { flacUrl: stPaulsFlacUrl, wavUrl: stPaulsWavUrl };

/** Konzerthaus of Detmold ("Choir and Orchestra"): T30 about 2.7 s. */
const KONZERTHAUS: HallImpulse = { flacUrl: konzerthausFlacUrl, wavUrl: konzerthausWavUrl };

/** The settings of a `DynamicsCompressorNode` (design 6.8). */
interface Compressor {
  /** In dBFS. */
  readonly threshold: number;
  /** In dB. */
  readonly knee: number;
  readonly ratio: number;
  /** In seconds. */
  readonly attack: number;
  /** In seconds. */
  readonly release: number;
}

/** In dB, at the frequencies of {@link TONE_EQ}. */
interface Tone {
  readonly lowShelf: number;
  readonly lowMid: number;
  readonly presence: number;
  readonly highShelf: number;
}

/** Design 6.8. */
interface MixBus {
  readonly hall: HallImpulse;
  /** In seconds. */
  readonly preDelay: number;
  /** In Hz. */
  readonly returnBand: readonly [highPass: number, lowPass: number];
  /** The gain of the side signal of the reverb return: 1 keeps the width. */
  readonly returnWidth: number;
  readonly wet: number;
  readonly tone: Tone;
  /** Its knee is 0, so {@link makeupTrimDb} is exact. */
  readonly glue: Compressor;
}

/** Design 6.8. */
export type MixName = 'hall' | 'cinematic';

/** The frequencies in Hz and the Q values (design 6.8). */
const TONE_EQ = {
  lowShelf: { frequency: 100 },
  lowMid: { frequency: 300, q: 1 },
  presence: { frequency: 3150, q: 1.4 },
  highShelf: { frequency: 12_000 },
} as const;

/** Design 6.8. */
export const MIX_BUSES: Readonly<Record<MixName, MixBus>> = {
  hall: {
    hall: ST_PAULS_HALL,
    preDelay: 0.022,
    returnBand: [150, 8000],
    returnWidth: 1.15,
    wet: 0.07,
    tone: { lowShelf: 1.5, lowMid: -1, presence: -1, highShelf: 1.2 },
    glue: { threshold: -10.5, knee: 0, ratio: 1.5, attack: 0.03, release: 0.3 },
  },
  cinematic: {
    hall: KONZERTHAUS,
    preDelay: 0.03,
    returnBand: [120, 7500],
    returnWidth: 1.4,
    wet: 0.017,
    tone: { lowShelf: 2.5, lowMid: -1.5, presence: -1, highShelf: 1.5 },
    glue: { threshold: -9.5, knee: 0, ratio: 1.8, attack: 0.03, release: 0.3 },
  },
};

/** Design 6.8. */
export const DRY_GAIN = 1;

/** In seconds. */
const MAX_PRE_DELAY = 0.1;

/**
 * The peak limiter (design 6.8). The compressor lets a short peak pass above its threshold; at
 * -3 dBFS, each demo at -16 LUFS keeps its true peak at or below -1 dBTP (`pnpm loudness`).
 */
export const LIMITER: Compressor = {
  threshold: -3,
  knee: 0,
  ratio: 20,
  attack: 0.002,
  release: 0.15,
};

/**
 * Calculates the trim gain in dB after a hard-knee (`knee === 0`) compressor (design 6.8). Web
 * Audio adds a fixed makeup gain of `(1 / g)^0.6`, where `g` is the gain of its curve at 0 dBFS.
 * This gain removes it, so the compressor does not change the level below its threshold.
 */
export function makeupTrimDb(compressor: Compressor): number {
  return 0.6 * compressor.threshold * (1 - 1 / compressor.ratio);
}

/** In dB (design 6.8). */
export const LIMITER_TRIM_DB = makeupTrimDb(LIMITER);

/**
 * In seconds (design 6.6, 6.8). A mute falls by 20 dB in 69 ms and by 60 dB in 0.21 s, with no
 * click.
 */
export const VOLUME_TIME_CONSTANT = 0.03;

/** The Web Audio nodes after the synth (design 6.8). */
export interface OutputChain {
  readonly bus: MixBus;
  /** Its gain is the gain of the piece. */
  readonly input: GainNode;
  /** It is silent until it gets the impulse response. */
  readonly convolver: ConvolverNode;
  readonly dry: GainNode;
  readonly wet: GainNode;
  /** The last filter of the tone EQ. */
  readonly tone: BiquadFilterNode;
  readonly glue: DynamicsCompressorNode;
  readonly glueTrim: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly trim: GainNode;
  /** At the end of the chain, so a mute also stops the reverb tail. */
  readonly volume: GainNode;
}

function makeFilter(
  context: BaseAudioContext,
  type: BiquadFilterType,
  frequency: number,
  gainDb = 0,
  q = Math.SQRT1_2,
): BiquadFilterNode {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.gain.value = gainDb;
  node.Q.value = q;
  return node;
}

function makeCompressor(context: BaseAudioContext, settings: Compressor): DynamicsCompressorNode {
  const node = context.createDynamicsCompressor();
  node.threshold.value = settings.threshold;
  node.knee.value = settings.knee;
  node.ratio.value = settings.ratio;
  node.attack.value = settings.attack;
  node.release.value = settings.release;
  return node;
}

function makeGain(context: BaseAudioContext, value: number): GainNode {
  const node = context.createGain();
  node.gain.value = value;
  return node;
}

interface WidthStage {
  readonly input: ChannelSplitterNode;
  readonly output: ChannelMergerNode;
}

/** Makes the mid-side width stage of the reverb return (design 6.8): scales the side signal by `width`. */
function widthStage(context: BaseAudioContext, width: number): WidthStage {
  const input = context.createChannelSplitter(2);
  const output = context.createChannelMerger(2);
  // L' = M + w S = L (1 + w) / 2 + R (1 - w) / 2, and R' is the same with L and R swapped.
  const same = (1 + width) / 2;
  const cross = (1 - width) / 2;
  for (const [from, to, value] of [
    [0, 0, same],
    [1, 0, cross],
    [1, 1, same],
    [0, 1, cross],
  ] as const) {
    const gain = makeGain(context, value);
    input.connect(gain, from);
    gain.connect(output, 0, to);
  }
  return { input, output };
}

/** Makes the output chain of the synth (design 6.8). */
export function createOutputChain(context: BaseAudioContext, bus: MixBus): OutputChain {
  const input = context.createGain();
  const dry = makeGain(context, DRY_GAIN);
  const preDelay = context.createDelay(MAX_PRE_DELAY);
  preDelay.delayTime.value = bus.preDelay;
  const convolver = context.createConvolver();
  // The wet gain sets the level, so the browser does not scale the impulse response.
  convolver.normalize = false;
  const [highPass, lowPass] = bus.returnBand;
  const returnHighPass = makeFilter(context, 'highpass', highPass);
  const returnLowPass = makeFilter(context, 'lowpass', lowPass);
  const width = widthStage(context, bus.returnWidth);
  const wet = makeGain(context, bus.wet);
  const sum = context.createGain();
  const toneFilters = [
    makeFilter(context, 'lowshelf', TONE_EQ.lowShelf.frequency, bus.tone.lowShelf),
    makeFilter(context, 'peaking', TONE_EQ.lowMid.frequency, bus.tone.lowMid, TONE_EQ.lowMid.q),
    makeFilter(
      context,
      'peaking',
      TONE_EQ.presence.frequency,
      bus.tone.presence,
      TONE_EQ.presence.q,
    ),
    makeFilter(context, 'highshelf', TONE_EQ.highShelf.frequency, bus.tone.highShelf),
  ] as const;
  const glue = makeCompressor(context, bus.glue);
  const glueTrim = makeGain(context, gainOfDb(makeupTrimDb(bus.glue)));
  const limiter = makeCompressor(context, LIMITER);
  const trim = makeGain(context, gainOfDb(LIMITER_TRIM_DB));
  const volume = context.createGain();

  input.connect(dry);
  input.connect(preDelay);
  preDelay.connect(convolver);
  convolver.connect(returnHighPass);
  returnHighPass.connect(returnLowPass);
  returnLowPass.connect(width.input);
  width.output.connect(wet);
  dry.connect(sum);
  wet.connect(sum);
  let last: AudioNode = sum;
  for (const node of toneFilters) {
    last.connect(node);
    last = node;
  }
  const tone = toneFilters[3];
  tone.connect(glue);
  glue.connect(glueTrim);
  glueTrim.connect(limiter);
  limiter.connect(trim);
  trim.connect(volume);
  volume.connect(context.destination);
  return { bus, input, convolver, dry, wet, tone, glue, glueTrim, limiter, trim, volume };
}

/** Moves the volume gain with {@link VOLUME_TIME_CONSTANT} (design 6.6, 6.8). `gain` is 0 for a mute. */
export function setOutputVolume(chain: OutputChain, gain: number): void {
  chain.volume.gain.setTargetAtTime(gain, chain.volume.context.currentTime, VOLUME_TIME_CONSTANT);
}

export function gainOfDb(db: number): number {
  return 10 ** (db / 20);
}

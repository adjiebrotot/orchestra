import type { DemoId, StageFile } from '@pawchestra/core/contract/demos.ts';
import type { MixName } from './output-chain.ts';

/**
 * The target loudness of each demo after the limiter, in LUFS (design 6.8): AES TD1008. At
 * -16 LUFS, the limiter acts on at most 2 % of the 50 ms blocks of a demo by more than 1 dB
 * (`pnpm loudness`).
 */
export const TARGET_LOUDNESS = -16;

/**
 * The loudness of each demo for each mix preset, in LUFS (ITU-R BS.1770-4, integrated): the
 * target minus the piece gain that gives {@link TARGET_LOUDNESS} after the limiter and its trim.
 * `pnpm loudness --fit --mix <name>` measures it in an OfflineAudioContext of headless Chromium.
 */
export const DEMO_LOUDNESS: Readonly<Record<MixName, Readonly<Record<DemoId, number>>>> = {
  hall: {
    'boulanger-matin': -16.6,
    'beethoven-9': -9.2,
    'pachelbel-p37': -17.0,
    'beethoven-5-4': -11.9,
    'beethoven-7-4': -13.4,
    'beethoven-6-1': -16.1,
    'mozart-k525': -22.7,
    'bach-bwv1048': -16.3,
    'beethoven-8': -21.7,
    'mozart-k315': -17.8,
    'beethoven-1': -13.9,
    'brahms-2': -15.1,
    'beethoven-8-4': -15.3,
    'bach-bwv1047': -13.9,
    'bach-bwv1050': -17.9,
    'mendelssohn-op61': -17.6,
    'mozart-k417': -18.0,
    'mozart-k191': -16.0,
  },
  cinematic: {
    'boulanger-matin': -14.9,
    'beethoven-9': -7.2,
    'pachelbel-p37': -14.9,
    'beethoven-5-4': -9.6,
    'beethoven-7-4': -11.4,
    'beethoven-6-1': -14.0,
    'mozart-k525': -20.8,
    'bach-bwv1048': -13.9,
    'beethoven-8': -20.5,
    'mozart-k315': -15.3,
    'beethoven-1': -11.6,
    'brahms-2': -13.1,
    'beethoven-8-4': -13.7,
    'bach-bwv1047': -12.5,
    'bach-bwv1050': -16.0,
    'mendelssohn-op61': -15.8,
    'mozart-k417': -16.0,
    'mozart-k191': -14.6,
  },
};

const LOUDNESS_OF_FILE: Readonly<Record<MixName, ReadonlyMap<string, number>>> = {
  hall: new Map(Object.entries(DEMO_LOUDNESS.hall)),
  cinematic: new Map(Object.entries(DEMO_LOUDNESS.cinematic)),
};

/**
 * Gives the gain of a piece in dB, rounded to 0.1 dB (design 6.8): brings a demo to
 * {@link TARGET_LOUDNESS}, and gives 0 dB for a file of the user (`null`) and `perf-60.mid`.
 */
export function pieceGainDb(file: StageFile | null, mix: MixName): number {
  const loudness = file ? LOUDNESS_OF_FILE[mix].get(file) : undefined;
  return loudness === undefined ? 0 : Math.round((TARGET_LOUDNESS - loudness) * 10) / 10;
}

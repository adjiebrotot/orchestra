import { CONTROL_CHANGE } from '../midi/types.ts';
import type { Score, SynthEvent } from './types.ts';

export const PAN_CONTROLLER = 10;

export const REVERB_SEND_CONTROLLER = 91;

/** Matches `DEFAULT_AZIMUTH` of `shots/view.ts`, on the audience axis (design 4.5). */
export const LISTENER_AZIMUTH = 0;

/** The share of the full pan range that the stage spans (design 6.1). */
const PAN_WIDTH = 0.8;

/** Distance from the podium center, in meters, up to which the reverb send is smallest. */
const NEAR_DEPTH = 2.4;

/** Distance from the podium center, in meters, from which the reverb send is largest. */
const FAR_DEPTH = 7.2;

/** CC 91 at {@link NEAR_DEPTH} or nearer. */
export const NEAR_REVERB_SEND = 40;

/** CC 91 at {@link FAR_DEPTH} or farther. */
export const FAR_REVERB_SEND = 80;

/**
 * In dB (design 6.1). Without this gain, one choir channel sat about 9 dB below the orchestra in
 * the tutti of Beethoven 9; with it, it sits about 3 dB below. Vocal soloists get no gain.
 */
const CHOIR_GAIN_DB = 6;

export interface ChannelMix {
  /** `port * 16 + channel` (design 3.4). */
  readonly channel: number;
  /** CC 10: 1 is full left, 64 is the center, and 127 is full right. */
  readonly pan: number;
  /** CC 91, from {@link NEAR_REVERB_SEND} to {@link FAR_REVERB_SEND}. */
  readonly reverbSend: number;
  /** In dB. */
  readonly gainDb: number;
}

/** Narrow view of `SceneLayout` to avoid an import cycle with `models/`. */
interface MixLayout {
  /** In meters. */
  readonly stageSide: number;
  readonly podium: readonly [number, number, number];
  readonly players: readonly {
    readonly position: readonly [number, number, number];
    readonly cast: { readonly seatIndex: number };
  }[];
}

/**
 * Calculates the pan, reverb send, and choir gain of each synth channel from the stage positions
 * of its players (design 6.1), in channel order.
 */
export function stageMix(
  score: Pick<Score, 'seats' | 'vocalSoloists'>,
  layout: MixLayout,
): ChannelMix[] {
  const sums = new Map<number, { x: number; depth: number; players: number }>();
  const choirs = new Set<number>();
  score.seats.forEach((seat, index) => {
    for (const source of seat.sources) {
      const channel = source.port * 16 + source.channel;
      sums.set(channel, { x: 0, depth: 0, players: 0 });
      if (seat.section === 'choir' && index !== score.vocalSoloists) {
        choirs.add(channel);
      }
    }
  });
  const rightX = Math.cos(LISTENER_AZIMUTH);
  const rightZ = -Math.sin(LISTENER_AZIMUTH);
  const [podiumX, , podiumZ] = layout.podium;
  for (const player of layout.players) {
    const seat = score.seats[player.cast.seatIndex];
    const [x, , z] = player.position;
    for (const source of seat?.sources ?? []) {
      const sum = sums.get(source.port * 16 + source.channel);
      if (sum) {
        sum.x += x * rightX + z * rightZ;
        sum.depth += Math.hypot(x - podiumX, z - podiumZ);
        sum.players += 1;
      }
    }
  }
  const half = layout.stageSide / 2;
  return [...sums.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([channel, sum]) => {
      const gainDb = choirs.has(channel) ? CHOIR_GAIN_DB : 0;
      if (sum.players === 0) {
        return { channel, pan: 64, reverbSend: sendAt((NEAR_DEPTH + FAR_DEPTH) / 2), gainDb };
      }
      const side = clamp((sum.x / sum.players / half) * PAN_WIDTH, -1, 1);
      return {
        channel,
        pan: Math.round(64 + 63 * side),
        reverbSend: sendAt(sum.depth / sum.players),
        gainDb,
      };
    });
}

/** Indexed by synth channel; missing channels get 0 dB (design 6.1). */
export function channelGainsDb(mix: readonly ChannelMix[]): number[] {
  const gains: number[] = [];
  for (const entry of mix) {
    while (gains.length <= entry.channel) {
      gains.push(0);
    }
    gains[entry.channel] = entry.gainDb;
  }
  return gains;
}

/**
 * Strips pan and reverb send events of the file and prepends the stage mix at time 0, so a seek
 * restores them with the other controllers (design 6.1, 6.5).
 */
export function mixSynthEvents(
  events: readonly SynthEvent[],
  mix: readonly ChannelMix[],
): SynthEvent[] {
  const controls = mix.flatMap((entry): SynthEvent[] => [
    controlAtStart(entry.channel, PAN_CONTROLLER, entry.pan),
    controlAtStart(entry.channel, REVERB_SEND_CONTROLLER, entry.reverbSend),
  ]);
  const kept = events.filter(
    (event) =>
      event.kind !== CONTROL_CHANGE ||
      (event.data1 !== PAN_CONTROLLER && event.data1 !== REVERB_SEND_CONTROLLER),
  );
  return [...controls, ...kept];
}

function controlAtStart(channel: number, controller: number, value: number): SynthEvent {
  return {
    timeSec: 0,
    channel,
    kind: CONTROL_CHANGE,
    data1: controller,
    data2: value,
    seatIndex: -1,
  };
}

function sendAt(depth: number): number {
  const t = clamp((depth - NEAR_DEPTH) / (FAR_DEPTH - NEAR_DEPTH), 0, 1);
  return Math.round(NEAR_REVERB_SEND + t * (FAR_REVERB_SEND - NEAR_REVERB_SEND));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

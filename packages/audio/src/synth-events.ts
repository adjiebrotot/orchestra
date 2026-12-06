import type { SynthEvent } from '@pawchestra/core/score/types.ts';

/**
 * The synth events of a score as typed arrays, transferred to the worklet with no copy
 * (design 3.2, 6.4).
 */
export interface SynthEventTable {
  /** Song seconds, in ascending order. */
  readonly timeSec: Float64Array<ArrayBuffer>;
  /** portIndex * 16 + channel. */
  readonly channel: Uint16Array<ArrayBuffer>;
  /** High nibble of the MIDI status byte, 0x80 to 0xe0. */
  readonly kind: Uint8Array<ArrayBuffer>;
  readonly data1: Uint8Array<ArrayBuffer>;
  readonly data2: Uint8Array<ArrayBuffer>;
  /** The seat of a note event, or -1 for an event of a full channel. */
  readonly seatIndex: Int16Array<ArrayBuffer>;
}

export function packSynthEvents(events: readonly SynthEvent[]): SynthEventTable {
  const count = events.length;
  const table: SynthEventTable = {
    timeSec: new Float64Array(count),
    channel: new Uint16Array(count),
    kind: new Uint8Array(count),
    data1: new Uint8Array(count),
    data2: new Uint8Array(count),
    seatIndex: new Int16Array(count),
  };
  let previous = -Infinity;
  events.forEach((event, i) => {
    if (event.timeSec < previous) {
      throw new Error(`Synth event ${i} at ${event.timeSec} s comes before ${previous} s.`);
    }
    previous = event.timeSec;
    table.timeSec[i] = event.timeSec;
    table.channel[i] = event.channel;
    table.kind[i] = event.kind;
    table.data1[i] = event.data1;
    table.data2[i] = event.data2;
    table.seatIndex[i] = event.seatIndex;
  });
  return table;
}

/** Lists the buffers for the transfer list of `postMessage`. */
export function tableBuffers(table: SynthEventTable): ArrayBuffer[] {
  return [
    table.timeSec.buffer,
    table.channel.buffer,
    table.kind.buffer,
    table.data1.buffer,
    table.data2.buffer,
    table.seatIndex.buffer,
  ];
}

/**
 * Calculates the synth channel count: 16 for each port, up to the port of the highest channel
 * (design 3.4, 6.4).
 */
export function synthChannelCount(table: SynthEventTable): number {
  const highest = table.channel.reduce((max, channel) => Math.max(max, channel), 0);
  return (Math.floor(highest / 16) + 1) * 16;
}

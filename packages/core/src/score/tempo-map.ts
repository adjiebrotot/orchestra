import type { MidiEvent, MidiFile } from '../midi/types.ts';

/** 120 quarter notes for each minute (design 3.3). */
const DEFAULT_MICROSECONDS_PER_QUARTER = 500_000;

/** Stable-sorted by tick so at the same tick, the later track comes last (design 3.3). */
export function eventsOfType<T extends MidiEvent['type']>(
  file: MidiFile,
  type: T,
): Extract<MidiEvent, { readonly type: T }>[] {
  return file.tracks
    .flatMap((track) => track.events)
    .filter((event): event is Extract<MidiEvent, { readonly type: T }> => event.type === type)
    .toSorted((a, b) => a.tick - b.tick);
}

/** Converts ticks to song seconds using tempo events from all tracks (design 3.3). */
export class TempoMap {
  readonly #ticksPerQuarter: number;
  readonly #ticks: number[] = [0];
  readonly #seconds: number[] = [0];
  /** In microseconds for each quarter note. */
  readonly #tempos: number[] = [DEFAULT_MICROSECONDS_PER_QUARTER];

  constructor(file: MidiFile) {
    this.#ticksPerQuarter = file.ticksPerQuarter;
    for (const event of eventsOfType(file, 'tempo')) {
      const last = this.#ticks.length - 1;
      if (event.tick === this.#ticks[last]) {
        this.#tempos[last] = event.microsecondsPerQuarter;
      } else {
        this.#seconds.push(this.toSeconds(event.tick));
        this.#ticks.push(event.tick);
        this.#tempos.push(event.microsecondsPerQuarter);
      }
    }
  }

  /** `tick` is at least 0. */
  toSeconds(tick: number): number {
    const i = this.#segment(tick);
    const start = this.#ticks[i] ?? 0;
    const seconds = this.#seconds[i] ?? 0;
    const tempo = this.#tempos[i] ?? DEFAULT_MICROSECONDS_PER_QUARTER;
    return seconds + ((tick - start) * tempo) / (this.#ticksPerQuarter * 1_000_000);
  }

  /** In microseconds for each quarter note; `tick` is at least 0. */
  tempoAt(tick: number): number {
    return this.#tempos[this.#segment(tick)] ?? DEFAULT_MICROSECONDS_PER_QUARTER;
  }

  #segment(tick: number): number {
    let low = 0;
    let high = this.#ticks.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((this.#ticks[middle] ?? 0) <= tick) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }
}

import { PERCUSSION_PARTS, RHYTHM_CHANNEL, drumPart } from '../score/drum-map.ts';
import type { PercussionPart } from '../score/drum-map.ts';
import type { Score, Seat, SectionId } from '../score/types.ts';
import { seatingFormOf } from '../seating/form.ts';
import type { SpeciesId } from './species.ts';
import { kettleCount } from './instruments/percussion.ts';
import type { KettleCount } from './instruments/percussion.ts';
import type { InstrumentId } from './instruments/types.ts';
import { orchestraOf } from './orchestra.ts';
import { supportOf } from './player.ts';
import type { Support } from './props.ts';

/** The species and the instrument of one player (design 4.3, 4.6). */
export interface PlayerCast {
  /** The index in `Score.seats`. */
  readonly seatIndex: number;
  /** 0 is the principal player of the seat. */
  readonly player: number;
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
  /** Used only for timpani (design 4.6). */
  readonly kettles: KettleCount;
  readonly support: Support;
}

export type PlayingSection = Exclude<SectionId, 'sound-only'>;

/** The playing sections in the order of design 4.3. */
export const PLAYING_SECTIONS: readonly PlayingSection[] = [
  'violin',
  'viola',
  'cello',
  'contrabass',
  'harp',
  'piano',
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
  'timpani',
  'percussion',
  'choir',
];

/** Design 4.3. */
export const SECTION_SPECIES = {
  violin: ['rabbit', 'fox-red'],
  viola: ['cat'],
  cello: ['dog'],
  contrabass: ['hippo'],
  harp: ['deer'],
  piano: ['polar-bear'],
  flute: ['fox-tan'],
  oboe: ['mouse'],
  clarinet: ['wolf'],
  bassoon: ['beaver'],
  horn: ['pig'],
  trumpet: ['monkey'],
  trombone: ['panda'],
  tuba: ['rhino'],
  timpani: ['elephant'],
  percussion: ['badger'],
  choir: ['penguin'],
} as const satisfies Readonly<Record<PlayingSection, readonly SpeciesId[]>>;

/** Design 4.6. */
export const SECTION_INSTRUMENTS = {
  violin: ['violin'],
  viola: ['viola'],
  cello: ['cello'],
  contrabass: ['contrabass'],
  harp: ['harp'],
  piano: ['piano'],
  flute: ['flute'],
  oboe: ['oboe'],
  clarinet: ['clarinet'],
  bassoon: ['bassoon'],
  horn: ['horn'],
  trumpet: ['trumpet'],
  trombone: ['trombone'],
  tuba: ['tuba'],
  timpani: ['timpani'],
  percussion: ['bass-drum', 'snare-drum', 'cymbals', 'small-percussion', 'xylophone'],
  choir: ['choir-folder'],
} as const satisfies Readonly<Record<PlayingSection, readonly InstrumentId[]>>;

/** Design 4.3, 4.6. Not a player of a seat. */
export const CONDUCTOR = { species: 'bear', instrument: 'baton' } as const satisfies {
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
};

const DEFAULT_KETTLES: KettleCount = 4;

/**
 * The species that takes the seats of the pig when the setting "No pig" is on (design 2.8, 4.3).
 * It plays the horn with the shared hold of the horn (design 5.3).
 */
export const NO_PIG_SPECIES = 'bear' as const satisfies SpeciesId;

/**
 * Gives the species of a seat (design 4.3).
 *
 * @param section The section of the seat.
 * @param indexInSection The index of the seat in its section.
 * @param noPig True when the setting "No pig" is on: {@link NO_PIG_SPECIES} replaces the pig.
 * @returns The species.
 */
export function speciesOf(
  section: PlayingSection,
  indexInSection: number,
  noPig = false,
): SpeciesId {
  const variants: readonly SpeciesId[] = SECTION_SPECIES[section];
  const species = variants[indexInSection % variants.length] ?? variants[0] ?? 'rabbit';
  return noPig && species === 'pig' ? NO_PIG_SPECIES : species;
}

/** The merge rule never mixes a rhythm channel with a melodic channel (design 3.7). */
function isDrumSeat(seat: Seat): boolean {
  return seat.sources.some((source) => source.channel === RHYTHM_CHANNEL);
}

interface SeatNotes {
  /** -1 when the seat has no notes. */
  highestKey: number;
  /** The first key group of each drum player, as an index in `PERCUSSION_PARTS`. */
  readonly drumParts: number[];
}

/**
 * Collects the highest key of each seat and the first key group of each drum player (design 3.8),
 * using the first drum kit of the seat.
 */
function collectNotes(score: Score): SeatNotes[] {
  const facts = score.seats.map((): SeatNotes => ({ highestKey: -1, drumParts: [] }));
  for (const note of score.notes) {
    const seat = score.seats[note.seatIndex];
    const fact = facts[note.seatIndex];
    if (!seat || !fact) {
      continue;
    }
    fact.highestKey = Math.max(fact.highestKey, note.pitch);
    if (isDrumSeat(seat)) {
      const found = drumPart(seat.kits[0] ?? 0, note.pitch);
      const part: PercussionPart = found === 'timpani' ? 'small-percussion' : found;
      const rank = PERCUSSION_PARTS.indexOf(part);
      fact.drumParts[note.player] = Math.min(fact.drumParts[note.player] ?? rank, rank);
    }
  }
  return facts;
}

/**
 * Gives each player of a score its species and its instrument (design 4.3, 4.6). The soloist of
 * the score stands when its instrument allows it (design 4.5). In a chamber group, the soloist
 * rule does not apply: a player alone and the partner of a pianist in a recital stand when their
 * instruments allow it, and the players of an arc sit (design 4.2).
 *
 * @param score The score.
 * @param noPig True when the setting "No pig" is on (design 2.8): no player is a pig.
 * @returns One entry for each player, in the order of the seats, then of the players in a seat
 *   (the order of `ScenePose.players`, design 5.1).
 */
export function castScore(score: Score, noPig = false): PlayerCast[] {
  const facts = collectNotes(score);
  const form = seatingFormOf(orchestraOf(score));
  const cast: PlayerCast[] = [];
  score.seats.forEach((seat, seatIndex) => {
    if (seat.section === 'sound-only') {
      return;
    }
    const section = seat.section;
    const fact = facts[seatIndex];
    const highestKey = fact?.highestKey ?? -1;
    const kettles = highestKey < 0 ? DEFAULT_KETTLES : kettleCount(highestKey);
    for (let player = 0; player < seat.playerCount; player++) {
      let instrument: InstrumentId = SECTION_INSTRUMENTS[section][0];
      if (section === 'percussion') {
        const rank = fact?.drumParts[player] ?? player;
        instrument = isDrumSeat(seat)
          ? (PERCUSSION_PARTS[rank] ?? 'small-percussion')
          : 'xylophone';
      }
      cast.push({
        seatIndex,
        player,
        species: speciesOf(section, seat.indexInSection, noPig),
        instrument,
        kettles,
        support: supportOf(
          instrument,
          form === 'orchestra' ? seatIndex === score.soloist : form !== 'chamber',
        ),
      });
    }
  });
  return cast;
}

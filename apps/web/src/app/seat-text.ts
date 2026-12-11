import { speciesOf } from '@pawchestra/core/models/cast.ts';
import { orchestraOf } from '@pawchestra/core/models/orchestra.ts';
import { seatingFormOf } from '@pawchestra/core/seating/form.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { Seat, SectionId } from '@pawchestra/core/score/types.ts';
import { relativeLuminance } from '../ui/title-shade.ts';

/** The name of each section in the seat list and the panel "Orchestra" (design 2.8). */
export const SECTION_NAMES = {
  violin: 'Violins',
  viola: 'Violas',
  cello: 'Cellos',
  contrabass: 'Contrabasses',
  harp: 'Harp',
  piano: 'Piano',
  flute: 'Flutes',
  oboe: 'Oboes',
  clarinet: 'Clarinets',
  bassoon: 'Bassoons',
  horn: 'Horns',
  trumpet: 'Trumpets',
  trombone: 'Trombones',
  tuba: 'Tuba',
  timpani: 'Timpani',
  percussion: 'Percussion',
  choir: 'Choir',
  'sound-only': 'Other sounds',
} as const satisfies Readonly<Record<SectionId, string>>;

const SECTION_SINGULARS = {
  ...SECTION_NAMES,
  violin: 'Violin',
  viola: 'Viola',
  cello: 'Cello',
  contrabass: 'Contrabass',
  flute: 'Flute',
  oboe: 'Oboe',
  clarinet: 'Clarinet',
  bassoon: 'Bassoon',
  horn: 'Horn',
  trumpet: 'Trumpet',
  trombone: 'Trombone',
  choir: 'Voice',
} as const satisfies Readonly<Record<SectionId, string>>;

/** Highest GM program of each keyboard group (design 2.8, 3.5). */
const KEYBOARD_NAMES: readonly (readonly [number, string])[] = [
  [5, 'Piano'],
  [6, 'Harpsichord'],
  [7, 'Clavinet'],
  [8, 'Celesta'],
  [20, 'Organ'],
  [21, 'Accordion'],
  [22, 'Harmonica'],
  [23, 'Accordion'],
];

export function keyboardName(program: number | undefined): string {
  if (program === undefined) {
    return SECTION_NAMES.piano;
  }
  return KEYBOARD_NAMES.find(([last]) => program <= last)?.[1] ?? SECTION_NAMES.piano;
}

export function listText(items: readonly string[]): string {
  if (items.length <= 2) {
    return items.join(' and ');
  }
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

/**
 * Gives the name of each seat (design 2.8). Uses "Flute soloist" rather than "Solo flute" so the
 * solo button does not read "Solo Solo flute".
 */
export function seatNames(
  seats: readonly Seat[],
  counts: readonly number[],
  soloist: number | null,
): string[] {
  const keys = seats.map((seat) =>
    seat.section === 'piano' ? keyboardName(seat.programs[0]) : seat.section,
  );
  const solo = (i: number): boolean => i === soloist && seats[i]?.section !== 'piano';
  const sizes = new Map<string, number>();
  keys.forEach((key, i) => {
    if (!solo(i)) {
      sizes.set(key, (sizes.get(key) ?? 0) + 1);
    }
  });
  const numbers = new Map<string, number>();
  return seats.map((seat, i) => {
    const key = keys[i] ?? '';
    if (seat.section === 'piano') {
      return numbered(key, key, sizes, numbers);
    }
    const one = SECTION_SINGULARS[seat.section];
    if (solo(i)) {
      return `${one} soloist`;
    }
    const name = counts[i] === 1 ? one : SECTION_NAMES[seat.section];
    return numbered(name, key, sizes, numbers);
  });
}

function numbered(
  name: string,
  key: string,
  sizes: ReadonlyMap<string, number>,
  numbers: Map<string, number>,
): string {
  if ((sizes.get(key) ?? 0) < 2) {
    return name;
  }
  const number = (numbers.get(key) ?? 0) + 1;
  numbers.set(key, number);
  return `${name} ${number}`;
}

function countedPart(noun: string, values: readonly number[]): string {
  if (values.length === 0) {
    return '';
  }
  return `${noun}${values.length > 1 ? 's' : ''} ${listText(values.map(String))}`;
}

/** Shows channels as 1 to 16 and ports from 0 (design 2.8). */
function channelPart(sources: Seat['sources']): string {
  const ports = new Set(sources.map((source) => source.port));
  const [first] = sources;
  if (ports.size === 1 && first) {
    const channels = countedPart(
      'channel',
      sources.map((source) => source.channel + 1),
    );
    return `Port ${first.port}, ${channels}`;
  }
  const items = sources.map((source) => `port ${source.port} channel ${source.channel + 1}`);
  return capitalize(items.join(', '));
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function sourceLine(seat: Seat): string {
  const parts = [countedPart('program', seat.programs), countedPart('kit', seat.kits)];
  if (seat.section !== 'sound-only') {
    parts.unshift(channelPart(seat.sources));
  }
  return capitalize(parts.filter((part) => part !== '').join(', '));
}

const SPECIES_NAMES = {
  rabbit: ['rabbit', 'rabbits'],
  'fox-red': ['red fox', 'red foxes'],
  'fox-tan': ['tan fox', 'tan foxes'],
  wolf: ['wolf', 'wolves'],
  elephant: ['elephant', 'elephants'],
  bear: ['bear', 'bears'],
  cat: ['cat', 'cats'],
  hippo: ['hippo', 'hippos'],
  deer: ['deer', 'deer'],
  panda: ['panda', 'pandas'],
  mouse: ['mouse', 'mice'],
  beaver: ['beaver', 'beavers'],
  dog: ['dog', 'dogs'],
  monkey: ['monkey', 'monkeys'],
  pig: ['pig', 'pigs'],
  rhino: ['rhino', 'rhinos'],
  badger: ['badger', 'badgers'],
  penguin: ['penguin', 'penguins'],
  'polar-bear': ['polar bear', 'polar bears'],
  mannequin: ['mannequin', 'mannequins'],
} as const satisfies Readonly<Record<SpeciesId, readonly [string, string]>>;

export const NO_ANIMAL_TEXT = 'No animal';

export function animalText(species: SpeciesId | null, count: number): string {
  if (!species || count === 0) {
    return NO_ANIMAL_TEXT;
  }
  const [one, more] = SPECIES_NAMES[species];
  return `${count} ${count === 1 ? one : more}`;
}

export function playerCounts(
  players: readonly { readonly seatIndex: number }[],
  seatCount: number,
): number[] {
  const counts = Array.from({ length: seatCount }, () => 0);
  for (const player of players) {
    counts[player.seatIndex] = (counts[player.seatIndex] ?? 0) + 1;
  }
  return counts;
}

export interface SeatRowText {
  readonly name: string;
  readonly animals: string;
  readonly source: string;
  readonly color: string | null;
  readonly ring: string | null;
}

/** From 0 to 255. */
type Rgb = readonly [number, number, number];

/** Matches `--text` in `ui.css`. */
const RING_LIGHT: Rgb = [0xef, 0xe8, 0xdc];

/** The lightest backdrop of a ring: `--line-faint` on `--panel-glass` over white fur. */
const RING_BACKDROP: Rgb = [44, 40, 37];

/** WCAG 1.4.11 non-text contrast. */
const RING_CONTRAST = 3;

const RING_STEP = 0.05;

/** WCAG 2.2 contrast ratio, from 1 to 21. */
function contrastOf(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(...a);
  const lb = relativeLuminance(...b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Mixes `fur` (`#rrggbb`) with `--text` until it reaches 3:1 on `RING_BACKDROP` (design 2.8). */
function ringColor(fur: string): string {
  const value = Number.parseInt(fur.slice(1), 16);
  const base: Rgb = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
  const mix = (share: number, i: 0 | 1 | 2): number =>
    Math.round(base[i] * (1 - share) + RING_LIGHT[i] * share);
  let ring = base;
  for (let step = 0; step * RING_STEP <= 1; step++) {
    const share = step * RING_STEP;
    ring = [mix(share, 0), mix(share, 1), mix(share, 2)];
    if (contrastOf(ring, RING_BACKDROP) >= RING_CONTRAST) {
      break;
    }
  }
  return `#${ring.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Gives the rows of the seat list (design 2.8). A chamber group names no soloist (design 4.2).
 * With `noPig` (the setting "No pig", design 2.8), no row names a pig.
 */
export function seatRows(
  seats: readonly Seat[],
  counts: readonly number[],
  soloist: number | null,
  noPig = false,
): SeatRowText[] {
  const form = seatingFormOf(orchestraOf({ seats, soloist, vocalSoloists: null }));
  const names = seatNames(seats, counts, form === 'orchestra' ? soloist : null);
  return seats.map((seat, i) => {
    const species =
      seat.section === 'sound-only' ? null : speciesOf(seat.section, seat.indexInSection, noPig);
    return {
      name: names[i] ?? '',
      animals: animalText(species, counts[i] ?? 0),
      source: sourceLine(seat),
      color: species ? SPECIES[species].colors.fur : null,
      ring: species ? ringColor(SPECIES[species].colors.fur) : null,
    };
  });
}

import {
  CONDUCTOR,
  SECTION_INSTRUMENTS,
  SECTION_SPECIES,
  speciesOf,
} from '@pawchestra/core/models/cast.ts';
import type { PlayingSection } from '@pawchestra/core/models/cast.ts';
import { supportOf } from '@pawchestra/core/models/player.ts';
import type { Support } from '@pawchestra/core/models/props.ts';
import { SPECIES_IDS } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { animalText } from '../app/seat-text.ts';
import { conductorPhrase } from './conductor-phrase.ts';
import type { PlayedInstrument } from './phrases.ts';

/**
 * The kind of a role of the test page: the conductor, a player of a section, the standing soloist
 * of a section, or a recast role.
 */
type RoleGroup = 'conductor' | 'section' | 'soloist' | 'recast';

/** The facts of each role of the test page (design 7.1). */
interface RoleFacts {
  /**
   * The name of the role in the URL hash: `<species>-<instrument>`, with the suffix `-standing`
   * for a standing soloist, or `<species>-conductor`. A recast species is never the own species of
   * the instrument, so a recast role needs no suffix.
   */
  readonly id: string;
  /** The name of the role: "Rabbit: violin (seated)". */
  readonly label: string;
  /** The text of the role under its species in the list: "violin (seated)". */
  readonly part: string;
  readonly species: SpeciesId;
  /**
   * The species whose bodies load before the build: the species of the role, and the
   * species that the score rules cast in the seats of the phrase (`speciesOf()`). The layout
   * builds the models of the seats before the role takes its place.
   */
  readonly bodies: readonly SpeciesId[];
}

/** A role of a player: a species with an instrument and a support. */
export interface PlayerRole extends RoleFacts {
  readonly group: Exclude<RoleGroup, 'conductor'>;
  readonly instrument: PlayedInstrument;
  /** The chair, the stool, the bench, the riser, or `stand` for a player who stands. */
  readonly support: Support;
}

/** The role of the conductor: the bear on its podium, which conducts a small orchestra. */
export interface ConductorRole extends RoleFacts {
  readonly group: 'conductor';
}

/** One role of the test page (design 7.1). */
export type TestRole = PlayerRole | ConductorRole;

/** The roles of one species in the list (design 7.1). */
interface SpeciesRoles {
  readonly species: SpeciesId;
  /** The name of the species: "Red fox". */
  readonly title: string;
  /** The roles of the species, in the order of {@link testRoles}. */
  readonly roles: readonly TestRole[];
}

/**
 * The instruments of the recast roles: the instruments of the roles of the cast matrix
 * (`CAST_ROLES` of `tools/rig/src/cast-matrix.ts`, design 4.4). The role tools test a recast species in
 * these roles.
 */
const RECAST_INSTRUMENTS = [
  'violin',
  'cello',
  'flute',
  'clarinet',
  'trumpet',
  'snare-drum',
] as const satisfies readonly PlayedInstrument[];

/** The sections in the order of design 4.3. */
const SECTIONS = Object.keys(SECTION_SPECIES).filter(
  (key): key is PlayingSection => key in SECTION_INSTRUMENTS,
);

/**
 * Gives the name of a species in a label, with a capital letter: "Red fox".
 *
 * @param species The species.
 * @returns The name.
 */
function speciesName(species: SpeciesId): string {
  const name = animalText(species, 1).replace(/^1 /u, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Gives the section of an instrument.
 *
 * @param instrument The instrument.
 * @returns The first section that plays it.
 * @throws Error if no section plays the instrument.
 */
function sectionOf(instrument: PlayedInstrument): PlayingSection {
  const section = SECTIONS.find((s) =>
    SECTION_INSTRUMENTS[s].some((played: PlayedInstrument) => played === instrument),
  );
  if (!section) {
    throw new Error(`No section plays the ${instrument}.`);
  }
  return section;
}

/**
 * Makes the role of the conductor (design 7.1). The bodies of the role are the bear and the first
 * species of the section of each part of the phrase of the conductor.
 *
 * @returns The role.
 */
function conductorRole(): ConductorRole {
  const species = CONDUCTOR.species;
  const seats = conductorPhrase().map((part) => speciesOf(sectionOf(part.instrument), 0));
  return {
    id: `${species}-conductor`,
    label: `${speciesName(species)}: conductor`,
    part: 'conductor',
    group: 'conductor',
    species,
    bodies: [...new Set([species, ...seats])],
  };
}

/**
 * Gives the name of a role and its text under its species in the list.
 *
 * @param species The species.
 * @param instrument The instrument.
 * @param form The form of the role in parentheses, or an empty text for none.
 * @returns For example "Rabbit: violin (seated)" and "violin (seated)".
 */
function labelOf(
  species: SpeciesId,
  instrument: PlayedInstrument,
  form: string,
): Pick<RoleFacts, 'label' | 'part'> {
  const text = instrument.replaceAll('-', ' ');
  const part = form === '' ? text : `${text} (${form})`;
  return { label: `${speciesName(species)}: ${part}`, part };
}

/**
 * Lists each role of the test page (design 7.1): the conductor, each species with each instrument
 * of its section, then the standing soloist of each instrument whose soloist stands, then each species in each
 * recast instrument that is not its own.
 *
 * @returns The roles, in the order of the groups and of the sections of design 4.3.
 */
export function testRoles(): TestRole[] {
  const own = SECTIONS.flatMap((section) =>
    SECTION_SPECIES[section].flatMap((species: SpeciesId) =>
      SECTION_INSTRUMENTS[section].map((instrument: PlayedInstrument) => ({
        species,
        seatSpecies: speciesOf(section, 0),
        instrument,
      })),
    ),
  );
  const roles: TestRole[] = [conductorRole()];
  for (const { species, seatSpecies, instrument } of own) {
    const seated = supportOf(instrument, false);
    const standing = supportOf(instrument, true);
    roles.push({
      id: `${species}-${instrument}`,
      ...labelOf(species, instrument, seated === standing ? '' : 'seated'),
      group: 'section',
      species,
      bodies: [species, seatSpecies],
      instrument,
      support: seated,
    });
    if (standing !== seated) {
      roles.push({
        id: `${species}-${instrument}-standing`,
        ...labelOf(species, instrument, 'standing soloist'),
        group: 'soloist',
        species,
        bodies: [species, seatSpecies],
        instrument,
        support: standing,
      });
    }
  }
  for (const instrument of RECAST_INSTRUMENTS) {
    const seats = own.filter((r) => r.instrument === instrument);
    const owners = new Set<SpeciesId>(seats.map((r) => r.species));
    const seatSpecies = seats[0]?.seatSpecies ?? 'rabbit';
    for (const species of SPECIES_IDS.filter((id) => !owners.has(id))) {
      roles.push({
        id: `${species}-${instrument}`,
        ...labelOf(species, instrument, 'recast'),
        group: 'recast',
        species,
        bodies: [species, seatSpecies],
        instrument,
        support: supportOf(instrument, false),
      });
    }
  }
  return roles;
}

/**
 * Finds the role of a URL hash, such as `#rabbit-violin`.
 *
 * @param roles The roles.
 * @param hash The hash, with or without the `#`.
 * @returns The role, or `null` when no role has the name.
 */
export function roleOfHash(roles: readonly TestRole[], hash: string): TestRole | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/u, ''));
  } catch {
    return null;
  }
  return roles.find((role) => role.id === id) ?? null;
}

/**
 * Groups the roles by species for the list of the test page (design 7.1). The groups have the
 * order of the first role of each species, so the bear of the conductor comes first.
 *
 * @param roles The roles, from {@link testRoles}.
 * @returns One group for each species.
 */
export function rolesBySpecies(roles: readonly TestRole[]): SpeciesRoles[] {
  const groups = new Map<SpeciesId, TestRole[]>();
  for (const role of roles) {
    const group = groups.get(role.species);
    if (group) {
      group.push(role);
    } else {
      groups.set(role.species, [role]);
    }
  }
  return [...groups].map(([species, members]) => ({
    species,
    title: speciesName(species),
    roles: members,
  }));
}

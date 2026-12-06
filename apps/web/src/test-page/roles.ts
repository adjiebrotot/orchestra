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

type RoleGroup = 'conductor' | 'section' | 'soloist' | 'recast';

interface RoleFacts {
  /**
   * The name of the role in the URL hash: `<species>-<instrument>`, with `-standing` for a
   * standing soloist, or `<species>-conductor`. A recast species is never the own species of the
   * instrument, so a recast role needs no suffix.
   */
  readonly id: string;
  readonly label: string;
  readonly part: string;
  readonly species: SpeciesId;
  /** The species of the role and of the seats of the phrase, because the layout builds the models of the seats first. */
  readonly bodies: readonly SpeciesId[];
}

export interface PlayerRole extends RoleFacts {
  readonly group: Exclude<RoleGroup, 'conductor'>;
  readonly instrument: PlayedInstrument;
  readonly support: Support;
}

export interface ConductorRole extends RoleFacts {
  readonly group: 'conductor';
}

export type TestRole = PlayerRole | ConductorRole;

interface SpeciesRoles {
  readonly species: SpeciesId;
  readonly title: string;
  readonly roles: readonly TestRole[];
}

/** The instruments of `CAST_ROLES` in `tools/rig/src/cast-matrix.ts` (design 4.4). */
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

function speciesName(species: SpeciesId): string {
  const name = animalText(species, 1).replace(/^1 /u, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function sectionOf(instrument: PlayedInstrument): PlayingSection {
  const section = SECTIONS.find((s) =>
    SECTION_INSTRUMENTS[s].some((played: PlayedInstrument) => played === instrument),
  );
  if (!section) {
    throw new Error(`No section plays the ${instrument}.`);
  }
  return section;
}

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

function labelOf(
  species: SpeciesId,
  instrument: PlayedInstrument,
  form: string,
): Pick<RoleFacts, 'label' | 'part'> {
  const text = instrument.replaceAll('-', ' ');
  const part = form === '' ? text : `${text} (${form})`;
  return { label: `${speciesName(species)}: ${part}`, part };
}

/** Lists each role of the test page in the order of the sections of design 4.3 (design 7.1). */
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

export function roleOfHash(roles: readonly TestRole[], hash: string): TestRole | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/u, ''));
  } catch {
    return null;
  }
  return roles.find((role) => role.id === id) ?? null;
}

/** Groups the roles by species in the order of the first role of each species, so the bear of the conductor comes first (design 7.1). */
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

import type { BowGrip } from './instruments/strings.ts';
import { isScaledInstrument } from './instruments/types.ts';
import type { CymbalForm, InstrumentId, ScaledInstrument } from './instruments/types.ts';
import type { BodyName } from './body.ts';
import type { BodyPalette } from './body-format.ts';
import { BODY_HEIGHTS } from './body-heights.ts';
import { SPECIES_COLORS } from './colors.ts';
import type { SpeciesColors } from './colors.ts';

/** The parameters of one species (design 4.3, 4.4, 4.5). */
export interface SpeciesParams {
  readonly colors: SpeciesColors;
  /** The head height `H` of the body, in meters (design 4.5). */
  readonly headHeight: number;
  /** The height of the seat above the floor, in H (design 4.5). */
  readonly seatHeight: number;
  /** Instrument scale factors relative to the default model (design 4.6); each defaults to 1. */
  readonly violinScale?: number;
  readonly violaScale?: number;
  readonly celloScale?: number;
  readonly bassScale?: number;
  readonly fluteScale?: number;
  readonly oboeScale?: number;
  readonly clarinetScale?: number;
  readonly bassoonScale?: number;
  readonly trumpetScale?: number;
  readonly tromboneScale?: number;
  readonly cymbalScale?: number;
  readonly harpScale?: number;
  /** Defaults to `hand` (design 4.6). */
  readonly cymbalForm?: CymbalForm;
  /**
   * The extra reach of the tuba lead pipe back and to the left from the mouthpiece, in meters
   * (design 4.6).
   */
  readonly tubaPipe?: readonly [back: number, left: number];
  /** Keeps the seated pose without building a chair under the player (design 4.5). */
  readonly noChair?: true;
  /** Defaults to `BOW_GRIP` (design 4.6). */
  readonly bowGrip?: BowGrip;
  readonly body: BodyName;
  readonly palette?: BodyPalette;
  /**
   * Disables idle tail sway on a seat so a curled tail does not clip the haunch or chair (design
   * 5.1).
   */
  readonly seatedTail?: 'curl';
  /**
   * Disables idle side ear twitch because it pushes hanging dog ears into the cheeks (design 5.1).
   */
  readonly hangingEars?: true;
}

/** Design 4.3. */
export const SPECIES_IDS = [
  'rabbit',
  'fox-red',
  'fox-tan',
  'wolf',
  'elephant',
  'bear',
  'cat',
  'hippo',
  'deer',
  'panda',
  'mouse',
  'beaver',
  'dog',
  'monkey',
  'pig',
  'rhino',
  'badger',
  'penguin',
  'polar-bear',
  'mannequin',
] as const;

export type SpeciesId = (typeof SPECIES_IDS)[number];

export function isSpeciesId(value: string): value is SpeciesId {
  return SPECIES_IDS.some((id) => id === value);
}

/** Design 4.6. */
export const SCALE_PARAMS = {
  violin: 'violinScale',
  viola: 'violaScale',
  cello: 'celloScale',
  contrabass: 'bassScale',
  flute: 'fluteScale',
  oboe: 'oboeScale',
  clarinet: 'clarinetScale',
  bassoon: 'bassoonScale',
  trumpet: 'trumpetScale',
  trombone: 'tromboneScale',
  cymbals: 'cymbalScale',
  harp: 'harpScale',
} as const satisfies Readonly<Record<ScaledInstrument, keyof SpeciesParams>>;

export function instrumentScale(params: SpeciesParams, instrument: InstrumentId): number {
  return isScaledInstrument(instrument) ? (params[SCALE_PARAMS[instrument]] ?? 1) : 1;
}

type SpeciesEntry = Omit<SpeciesParams, 'colors' | 'headHeight' | 'seatHeight'> & {
  /** Overrides the seat height of the body, in H. */
  readonly seatHeight?: number;
};

function speciesTable(): Readonly<Record<SpeciesId, SpeciesParams>> {
  const table: Partial<Record<SpeciesId, SpeciesParams>> = {};
  for (const id of SPECIES_IDS) {
    const entry: SpeciesEntry = SPECIES_ENTRIES[id];
    const heights = BODY_HEIGHTS[entry.body];
    const seat = heights.seatHeight === null ? null : heights.seatHeight / heights.headHeight;
    const seatHeight = entry.seatHeight ?? seat;
    if (seatHeight === null) {
      throw new Error(`The species ${id} has no seat height.`);
    }
    table[id] = {
      ...entry,
      colors: SPECIES_COLORS[id],
      headHeight: heights.headHeight,
      seatHeight,
    };
  }
  // SAFETY: the loop sets each id of SPECIES_IDS.
  return table as Record<SpeciesId, SpeciesParams>;
}

/** Design 4.3, 4.5. */
const SPECIES_ENTRIES = {
  /**
   * With a violin of 0.9, the left paw stopped the strings only from 0.64 of the fingerboard.
   * With the bow through the middle of the paw, the paw read as a mitten on a skewer; moving the
   * grip 1.6 cm toward the tip pushed the frog into the heel, and 3 cm toward the frog exposed
   * 4 cm of stick under the little finger (`pnpm wind-grip violinist`).
   */
  rabbit: {
    body: 'rabbit',
    violinScale: 0.75,
    bowGrip: { at: [-0.0854, -0.0788, -0.1383], turn: 40 * (Math.PI / 180) },
  },
  /**
   * At 0.85, the thick left paw went 1.9 cm into the violin (limit 1.6 cm, `pnpm body-clip
   * fox-red:violin`). A bow turn of 60° folds face 184 of the right arm in 43% of play samples,
   * and `BOW_GRIP` puts the stick 4.0 cm to 5.3 cm under the paw.
   */
  'fox-red': {
    body: 'fox',
    violinScale: 0.83,
    bowGrip: { at: [-0.0145, -0.0148, -0.0875], turn: 50 * (Math.PI / 180) },
  },
  'fox-tan': {
    body: 'fox',
    palette: 'tan',
  },
  /**
   * `violinScale` is only for the recast role `violinist@wolf`
   * (`pnpm hold-reach wolf --instrument violin`).
   */
  wolf: {
    body: 'wolf',
    violinScale: 0.75,
  },
  elephant: {
    body: 'elephant',
  },
  /** Binds standing, so it sets a fixed seat height. */
  bear: {
    body: 'bear',
    seatHeight: 0.75,
  },
  /**
   * At 0.85, the left paw reached only from 0.51 of the fingerboard (`CAT_HOLD` of
   * `pose/bowed-rig.ts`), while a 0.56 shop size read as a toy. The 50° bow turn aligns the stick
   * with the arc of the paw under `PAW_TURN`; `BOW_GRIP` put the stick 4.3 cm under the paw.
   */
  cat: {
    body: 'cat',
    seatedTail: 'curl',
    violaScale: 0.7,
    bowGrip: { at: [-0.002, 0.007, -0.079], turn: 50 * (Math.PI / 180) },
  },
  /**
   * At 0.8 with a 0.2 m end pin, the left arm went 7 cm through the upper bout (`HIPPO_HOLD` of
   * `pose/bowed-rig.ts`). The bow grip keeps the paw within 0.2 cm of the stick
   * (`pnpm wind-grip bassist`).
   */
  hippo: {
    body: 'hippo',
    bassScale: 0.7,
    bowGrip: { at: [-0.0061, 0.0257, -0.0894], turn: 23 * (Math.PI / 180) },
  },
  /**
   * The top of the soundbox rests against the chest (`docs/reference/harp-technique.md`, section
   * 6). At 0.85 the harp read as a child harp, and placing a larger harp at the right of the chest
   * put the right upper arm 6.5 cm through the strings from 0.875.
   */
  deer: {
    body: 'deer',
    harpScale: 0.975,
  },
  panda: {
    body: 'panda',
  },
  /**
   * At 0.5, the right paw reaches its grip with 1.1 cm to spare (0.2 cm at 0.55,
   * `pnpm hold-fit oboist`).
   */
  mouse: {
    body: 'mouse',
    oboeScale: 0.5,
    noChair: true,
  },
  /** At 0.8, the boot joint went 8 cm into the round belly. */
  beaver: {
    body: 'beaver',
    bassoonScale: 0.7,
    noChair: true,
  },
  /**
   * Matches the 1/10 body share scaled to the beagle `H` (`node tools/rig/src/cello-size.ts dog`).
   * With `BOW_GRIP`, the tips stayed 5.2 cm from the stick; a grip through the middle of the paw
   * needed a 105° curl that folded the knuckles (`DOG_HOLD.curlR` of `pose/bowed-rig.ts`).
   */
  dog: {
    body: 'dog',
    celloScale: 0.83,
    bowGrip: { at: [-0.0858, -0.0999, -0.0953], turn: 0 },
    hangingEars: true,
  },
  /**
   * At 0.75, the arms reach the valves of a level trumpet with 4.6 cm (left) and 1.7 cm (right) to
   * spare (`MONKEY_TRUMPET` of `pose/winds.ts`).
   */
  monkey: {
    body: 'monkey',
    noChair: true,
    trumpetScale: 0.75,
  },
  pig: {
    body: 'pig',
  },
  /**
   * Extends the lead pipe so the tuba stands under the long muzzle and the bell clears the horn and
   * head.
   */
  rhino: {
    body: 'rhino',
    tubaPipe: [0.25, 0.1],
  },
  /** Short arms cannot hold full-size hand cymbals clear of the round body. */
  badger: {
    body: 'badger',
    cymbalForm: 'suspended',
  },
  penguin: {
    body: 'penguin',
  },
  'polar-bear': {
    body: 'polar-bear',
  },
  /**
   * Test body only (design 4.4, `tools/rig/blender/mannequin.py`); no section casts it and the app
   * does not load it.
   */
  mannequin: {
    body: 'mannequin',
    violinScale: 0.7,
  },
} as const satisfies Readonly<Record<SpeciesId, SpeciesEntry>>;

/** Design 4.3, 4.5. */
export const SPECIES: Readonly<Record<SpeciesId, SpeciesParams>> = speciesTable();

/** Design 4.5. */
export const EYE_COLOR = '#15110e';

/** Design 4.5. */
export const EYE_LIGHT_COLOR = '#f6f2ea';

/**
 * The base head height `H`, in meters, for `INSTRUMENT_SCALE` (`instruments/strings.ts`, design
 * 4.6).
 */
export const DEFAULT_HEAD_HEIGHT = 0.38;

import { buildHarp } from './harp.ts';
import {
  buildBassDrum,
  buildCymbals,
  buildSmallPercussion,
  buildSnareDrum,
  buildSuspendedCymbal,
  buildTimpani,
  buildXylophone,
} from './percussion.ts';
import type { KettleCount } from './percussion.ts';
import { buildPiano } from './piano.ts';
import { buildBaton } from './baton.ts';
import { buildBrass } from './brass.ts';
import { buildChoirFolder } from './folder.ts';
import { buildBowedString } from './strings.ts';
import type { BowGrip } from './strings.ts';
import { buildWoodwind } from './woodwinds.ts';
import { isScaledInstrument } from './types.ts';
import type { CymbalForm, InstrumentId, InstrumentModel, ScaledInstrument } from './types.ts';

/** In the order of the inventory (design 4.6). */
export const INSTRUMENT_IDS = [
  'violin',
  'viola',
  'cello',
  'contrabass',
  'harp',
  'piano',
  'choir-folder',
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
  'timpani',
  'bass-drum',
  'snare-drum',
  'cymbals',
  'small-percussion',
  'xylophone',
  'baton',
] as const satisfies readonly InstrumentId[];

/**
 * Builds one instrument model (design 4.6). Scaled instruments go to {@link buildScaled} so
 * `typecheck` enforces every entry of `SCALED_INSTRUMENTS`. `tubaPipe` and `endPin` are in meters.
 */
export function buildInstrument(
  id: InstrumentId,
  kettles: KettleCount = 4,
  scale = 1,
  bowGrip?: BowGrip,
  cymbalForm: CymbalForm = 'hand',
  tubaPipe: readonly [back: number, left: number] = [0, 0],
  endPin?: number,
): InstrumentModel {
  if (isScaledInstrument(id)) {
    return buildScaled(id, scale, bowGrip, cymbalForm, endPin);
  }
  switch (id) {
    case 'piano':
      return buildPiano();
    case 'choir-folder':
      return buildChoirFolder();
    case 'horn':
      return buildBrass(id);
    case 'tuba':
      return buildBrass(id, 1, tubaPipe);
    case 'timpani':
      return buildTimpani(kettles);
    case 'bass-drum':
      return buildBassDrum();
    case 'snare-drum':
      return buildSnareDrum();
    case 'small-percussion':
      return buildSmallPercussion();
    case 'xylophone':
      return buildXylophone();
    case 'baton':
      return buildBaton();
    default: {
      const unhandled: never = id;
      throw new Error(`The instrument "${String(unhandled)}" is not known.`);
    }
  }
}

function buildScaled(
  id: ScaledInstrument,
  scale: number,
  bowGrip: BowGrip | undefined,
  cymbalForm: CymbalForm,
  endPin: number | undefined,
): InstrumentModel {
  switch (id) {
    case 'violin':
    case 'viola':
    case 'cello':
    case 'contrabass':
      return buildBowedString(id, scale, bowGrip, endPin);
    case 'flute':
    case 'oboe':
    case 'clarinet':
    case 'bassoon':
      return buildWoodwind(id, scale);
    case 'trumpet':
    case 'trombone':
      return buildBrass(id, scale);
    case 'cymbals':
      return cymbalForm === 'suspended' ? buildSuspendedCymbal(scale) : buildCymbals(scale);
    case 'harp':
      return buildHarp(scale);
    default: {
      const unhandled: never = id;
      throw new Error(`The scaled instrument "${String(unhandled)}" is not known.`);
    }
  }
}

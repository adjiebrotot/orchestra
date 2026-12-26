import type { InstrumentId } from './types.ts';

/**
 * The largest triangle count of each instrument with all its pieces (design 4.4, source meshes).
 * Only tests read it.
 */
export const INSTRUMENT_BUDGETS = {
  violin: 4200,
  viola: 4200,
  cello: 5800,
  contrabass: 5000,
  harp: 2900,
  piano: 5400,
  'choir-folder': 800,
  flute: 2200,
  oboe: 1900,
  clarinet: 2300,
  bassoon: 1700,
  horn: 10500,
  trumpet: 7800,
  trombone: 5700,
  tuba: 14500,
  timpani: 13000,
  'bass-drum': 1900,
  'snare-drum': 1800,
  cymbals: 2800,
  'small-percussion': 3100,
  xylophone: 1700,
  baton: 800,
} as const satisfies Readonly<Record<InstrumentId, number>>;

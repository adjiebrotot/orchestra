/**
 * The size rule of the trumpet, the clarinet, and the flute (design 4.6): the size of the
 * instrument for a seated body, as a child plays a smaller instrument. The instrument sits at the
 * mouth in the hold of the species (`windHoldOf()`), and shrinks toward the mouth. The rule takes
 * the largest size at which each palm reaches its grip in the playing pose with at most
 * {@link WIND_REACH_SHARE} of its arm (`windReach()` of `tools/rig/src/hold-reach.ts`), so that each elbow
 * keeps a bend. The size is then clamped to the real sizes ({@link REAL_WIND_SIZES}). When no real
 * size passes, the rule takes the real size with the nearest grips.
 *
 * Usage: node tools/rig/src/wind-size.ts <trumpet | clarinet | flute> [<species>,...]
 */
import { BRASS } from '@pawchestra/core/models/instruments/brass.ts';
import { WOODWINDS } from '@pawchestra/core/models/instruments/woodwinds.ts';
import {
  SCALE_PARAMS,
  SPECIES,
  SPECIES_IDS,
  isSpeciesId,
} from '@pawchestra/core/models/species.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';
import { windReach } from './hold-reach.ts';

type SizedWind = 'trumpet' | 'clarinet' | 'flute';

const SIZED_WINDS = ['trumpet', 'clarinet', 'flute'] as const satisfies SizedWind[];

export function isSizedWind(instrument: string): instrument is SizedWind {
  return SIZED_WINDS.some((wind) => wind === instrument);
}

const APP_SHARE = 0.85;

/**
 * The real sizes of each wind, as a factor of the instrument of the app, which stands for the
 * standard instrument at {@link APP_SHARE} of its real length (`docs/reference/wind-technique.md`,
 * section 4.2, "The size rule of the winds"). The smallest size is the smallest instrument with the
 * same hold and fingering: a pocket trumpet of 24 cm, an E-flat clarinet of 49 cm, and a piccolo
 * of 33 cm. The largest size is the size of the app, because a player with long arms bends the
 * elbows more, and no larger instrument has the same hold.
 */
const REAL_WIND_SIZES = {
  trumpet: { smallest: (0.24 * APP_SHARE) / BRASS.trumpet.length, largest: 1 },
  clarinet: { smallest: (0.49 * APP_SHARE) / WOODWINDS.clarinet.length, largest: 1 },
  flute: { smallest: (0.33 * APP_SHARE) / WOODWINDS.flute.length, largest: 1 },
} as const satisfies Readonly<Record<SizedWind, { smallest: number; largest: number }>>;

/**
 * The share of the monkey at its first accepted trumpet of 0.65. The monkey now plays the trumpet
 * of the app at a share of 0.96, with its spine turned back and its head upright (`MONKEY_TRUMPET`
 * of `packages/core/src/pose/winds.ts`).
 */
const WIND_REACH_SHARE = 0.95;

const STEP = 0.01;

/**
 * The source of the size of the rule. `rule`: the largest size at which each palm reaches its
 * grip. `largest`: the largest real size, which each palm reaches. `smallest`, `nearest`: no real
 * size passes, and the size with the nearest grips is the smallest real size, or another one.
 */
type WindSizeSource = 'rule' | 'largest' | 'smallest' | 'nearest';

interface WindRule {
  readonly scale: number;
  readonly source: WindSizeSource;
  readonly share: number;
}

function shareAt(species: SpeciesId, instrument: SizedWind, scale: number): number {
  Reflect.set(SPECIES[species], SCALE_PARAMS[instrument], scale);
  const reach = windReach(species, instrument, 'chair');
  return Math.max(reach.L.play / reach.L.arm, reach.R.play / reach.R.arm);
}

export function windRule(species: SpeciesId, instrument: SizedWind): WindRule {
  const params: SpeciesParams = SPECIES[species];
  const param = SCALE_PARAMS[instrument];
  const had = Object.hasOwn(params, param);
  const old = params[param];
  const real = REAL_WIND_SIZES[instrument];
  try {
    let nearest: Pick<WindRule, 'scale' | 'share'> = { scale: real.largest, share: Infinity };
    const steps = Math.floor((real.largest - real.smallest) / STEP + 1e-9);
    for (let i = 0; i <= steps; i += 1) {
      const scale = i === steps ? real.smallest : real.largest - i * STEP;
      const share = shareAt(species, instrument, scale);
      if (share <= WIND_REACH_SHARE) {
        return { scale, source: i === 0 ? 'largest' : 'rule', share };
      }
      if (share < nearest.share) {
        nearest = { scale, share };
      }
    }
    const source = nearest.scale === real.smallest ? 'smallest' : 'nearest';
    return { ...nearest, source };
  } finally {
    if (had) {
      Reflect.set(params, param, old);
    } else {
      Reflect.deleteProperty(params, param);
    }
  }
}

function main(): void {
  const instrument = process.argv[2] ?? '';
  if (!isSizedWind(instrument)) {
    throw new Error(
      'Usage: node tools/rig/src/wind-size.ts <trumpet | clarinet | flute> [<species>,...]',
    );
  }
  const list = (process.argv[3] ?? '').split(',').filter((name) => name !== '');
  const species = list.length > 0 ? list.filter(isSpeciesId) : SPECIES_IDS;
  for (const id of species) {
    const rule = windRule(id, instrument);
    console.log(
      `${id}: ${instrument} ${rule.scale.toFixed(2)} (${rule.source}), share ${rule.share.toFixed(3)}`,
    );
  }
}

if (import.meta.main) {
  main();
}

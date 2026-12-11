/**
 * The size rule of the instrument of a recast pair (design 4.4, "Cast matrix", and 4.6): a recast
 * species plays a violin or a viola of the size of the rule of a violin shop (`ruleSize()` of
 * `tools/rig/src/hold-reach.ts`), clamped to the real sizes ({@link REAL_LENGTHS}), and a cello of
 * the size of the cello rule (`celloRule()` of `tools/rig/src/cello-size.ts`). The cast matrix and
 * the recast roles `<role>@<species>` of `pnpm arm-check`, `pnpm pose-depth`, and
 * `pnpm close-views` take this size, so that a run of a recast role measures the pair of the matrix
 * with no `<species>.violinScale=` by hand. A trumpet, a clarinet, or a flute takes the size rule
 * of the winds (`windRule()` of `tools/rig/src/wind-size.ts`). A change of `--set` that names the
 * scale of the species takes the place of the rule.
 *
 * Usage: node tools/rig/src/recast-scale.ts <role>@<species>,... [<changes>]
 *
 * The tool prints `<changes>` (a `--set` text) with the rule scale of each recast species that it
 * does not name, for example `cat.violinScale=0.8123`.
 */
import { celloRule } from './cello-size.ts';
import { REAL_VIOLINS, holdReach, ruleSize } from './hold-reach.ts';
import { findRole } from './fold-probe.ts';
import { setHolds } from './hold-sets.ts';
import { isSizedWind, windRule } from './wind-size.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { isScaledInstrument } from '@pawchestra/core/models/instruments/types.ts';
import { SCALE_PARAMS, SPECIES } from '@pawchestra/core/models/species.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';

/**
 * The real total lengths of each instrument under the chin, from the tail end to the scroll, in
 * meters. The violin: the smallest and the largest violin of the size chart of a violin teacher
 * (`REAL_VIOLINS` of `tools/rig/src/hold-reach.ts`). The viola: the body lengths of 10 to 16.5
 * inches of a viola chart (`docs/reference/string-technique.md`, 1.10), times the 1.66 of the total
 * length of a full violin (0.59 m) to its body (0.356 m).
 */
const REAL_LENGTHS = {
  violin: REAL_VIOLINS,
  viola: { smallest: 0.42, largest: 0.7 },
} as const;

/**
 * `own`: the own role of the species, with the scale of the app. `nearest`: no real size of a wind
 * passes its rule, and the scale is the real size with the nearest grips. `none`: no rule fits the
 * instrument or the arm, so the scale is 1. `fixed`: the app has no scale of the instrument. `set`:
 * a change of `--set` or `--variant`.
 */
export type ScaleSource =
  | 'own'
  | 'rule'
  | 'smallest'
  | 'largest'
  | 'nearest'
  | 'none'
  | 'fixed'
  | 'set';

export interface PairScale {
  readonly value: number;
  readonly source: ScaleSource;
}

export function ruleScale(species: SpeciesId, instrument: InstrumentId): PairScale {
  if (!isScaledInstrument(instrument)) {
    return { value: 1, source: 'fixed' };
  }
  const params: SpeciesParams = SPECIES[species];
  const param = SCALE_PARAMS[instrument];
  const had = Object.hasOwn(params, param);
  const old = params[param];
  Reflect.deleteProperty(params, param);
  try {
    if (instrument === 'cello') {
      const cello = celloRule(species);
      const source =
        cello.source === 'smallest' || cello.source === 'largest' ? cello.source : 'rule';
      return { value: cello.scale, source };
    }
    if (isSizedWind(instrument)) {
      const wind = windRule(species, instrument);
      return { value: wind.scale, source: wind.source };
    }
    if (instrument !== 'violin' && instrument !== 'viola') {
      return { value: 1, source: 'none' };
    }
    const reach = holdReach(species, instrument, 'chair');
    const rule = ruleSize(reach);
    if (!rule) {
      return { value: 1, source: 'none' };
    }
    const real = REAL_LENGTHS[instrument];
    const perMeter = reach.scale / reach.length;
    return rule.length < real.smallest
      ? { value: real.smallest * perMeter, source: 'smallest' }
      : rule.length > real.largest
        ? { value: real.largest * perMeter, source: 'largest' }
        : { value: rule.scale, source: 'rule' };
  } finally {
    if (had) {
      Reflect.set(params, param, old);
    }
  }
}

export function setRecastScale(species: SpeciesId, instrument: InstrumentId): PairScale {
  const scale = ruleScale(species, instrument);
  if (isScaledInstrument(instrument)) {
    Reflect.set(SPECIES[species], SCALE_PARAMS[instrument], scale.value);
  }
  return scale;
}

export function recastChanges(roles: readonly string[], changes: string): string {
  const scales: string[] = [];
  const { undo } = setHolds(changes);
  try {
    for (const name of roles) {
      const role = findRole(name);
      if (role?.kind !== 'player' || !role.recast || !isScaledInstrument(role.instrument)) {
        continue;
      }
      const { species } = role.recast;
      const path = `${species}.${SCALE_PARAMS[role.instrument]}`;
      const named = [...changes.split(';'), ...scales].some((c) => c.trim().startsWith(`${path}=`));
      if (!named) {
        scales.push(`${path}=${ruleScale(species, role.instrument).value.toFixed(4)}`);
      }
    }
  } finally {
    undo();
  }
  return [changes, ...scales].filter((c) => c.trim() !== '').join(';');
}

export function setRecastHolds(
  roles: readonly string[],
  changes: string,
): ReturnType<typeof setHolds> {
  return setHolds(recastChanges(roles, changes));
}

function main(): void {
  const roles = (process.argv[2] ?? '').split(',').filter((role) => role !== '');
  if (roles.length === 0) {
    throw new Error('Usage: node tools/rig/src/recast-scale.ts <role>,... [<changes>]');
  }
  console.log(recastChanges(roles, process.argv[3] ?? ''));
}

if (import.meta.main) {
  main();
}

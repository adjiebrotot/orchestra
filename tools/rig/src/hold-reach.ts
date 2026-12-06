import { Quaternion, Vector3 } from 'three';

import { placePoint } from '@pawchestra/core/models/instruments/hold.ts';
import { STRING_SCALES, VIOLIN } from '@pawchestra/core/models/instruments/strings.ts';
import { buildPlayer } from '@pawchestra/core/models/player.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import {
  SPECIES,
  SPECIES_IDS,
  instrumentScale,
  isSpeciesId,
} from '@pawchestra/core/models/species.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';
import { toVec3 } from '@pawchestra/core/models/tuples.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { SPECIES_HOLDS, bowedRig, holdOf, playingFrames } from '@pawchestra/core/pose/bowed-rig.ts';
import { createBowPlaces, instrumentAt } from '@pawchestra/core/pose/bowed.ts';
import { poseShoulder } from '@pawchestra/core/pose/ik.ts';
import {
  SPECIES_WIND_HOLDS,
  WIND_HOLDS,
  windGrips,
  windHoldOf,
  windRig,
} from '@pawchestra/core/pose/winds.ts';
import type { WindInstrument } from '@pawchestra/core/pose/winds.ts';
import { runTool, speciesAnimal, takeGlb, withGlbBody } from './glb-swap.ts';
import { setHolds } from './hold-sets.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { probeDemos } from './probe-demos.ts';
import {
  PERCUSSION_INSTRUMENTS,
  isPercussion,
  strikeReach,
  strikeReachLines,
} from './strike-reach.ts';
import type { PercussionInstrument } from '@pawchestra/core/pose/percussion-rig.ts';
import { harpReach, harpReachLines } from './harp-reach.ts';

export type ChinInstrument = 'violin' | 'viola';

type ReachInstrument = ChinInstrument | WindInstrument | PercussionInstrument;

const CHIN_INSTRUMENTS = ['violin', 'viola'] as const satisfies readonly ChinInstrument[];

const WIND_INSTRUMENTS: readonly WindInstrument[] = Object.keys(WIND_HOLDS).filter(
  (id): id is WindInstrument => Object.hasOwn(WIND_HOLDS, id),
);

const REACH_INSTRUMENTS: readonly ReachInstrument[] = [
  ...CHIN_INSTRUMENTS,
  ...WIND_INSTRUMENTS,
  ...PERCUSSION_INSTRUMENTS,
];

function isWind(instrument: ReachInstrument): instrument is WindInstrument {
  return Object.hasOwn(WIND_HOLDS, instrument);
}

type ReachSupport = 'chair' | 'stand';

export const REAL_VIOLINS = { smallest: 0.33, largest: 0.59 } as const;

export interface HoldReach {
  readonly arms: Readonly<Record<'L' | 'R', number>>;
  readonly length: number;
  readonly scale: number;
  readonly scroll: number;
  readonly stopRange: readonly [low: number, high: number];
  readonly bowRange: readonly [low: number, high: number];
  readonly hairLength: number;
  readonly ruleFactor: number | null;
}

/**
 * The instrument grows from its tail end, which stays in place, and its scroll comes to the middle
 * of the palm of the extended left arm, as the rule of a violin shop says. The scroll is then `arm`
 * from the shoulder joint. The result is the largest factor `f > 0` of the current length that puts
 * the scroll at `tail + f (scroll - tail)` at that distance, or `null` when no factor does.
 */
export function ruleFactor(tail: Vec3, scroll: Vec3, shoulder: Vec3, arm: number): number | null {
  const d = new Vector3(...scroll).sub(new Vector3(...tail));
  const e = new Vector3(...tail).sub(new Vector3(...shoulder));
  const a = d.lengthSq();
  const b = d.dot(e);
  const disc = b * b - a * (e.lengthSq() - arm * arm);
  if (a === 0 || disc < 0) {
    return null;
  }

  const factor = (-b + Math.sqrt(disc)) / a;
  return factor > 0 ? factor : null;
}

function armLength(model: PlayerModel, side: 'L' | 'R'): number {
  const joint = (bone: 'upperArm' | 'forearm' | 'hand'): Vector3 =>
    new Vector3(...(model.skeleton.positions[boneIndex(`${bone}${side}`)] ?? [0, 0, 0]));
  const palm = new Vector3(...(side === 'L' ? model.body.palmL : model.body.palmR));
  return (
    joint('upperArm').distanceTo(joint('forearm')) +
    joint('forearm').distanceTo(joint('hand')) +
    joint('hand').distanceTo(palm)
  );
}

export function holdReach(
  species: SpeciesId,
  instrument: ChinInstrument,
  support: ReachSupport,
): HoldReach {
  const { model, rig, size, tail, scroll, shoulder } = posedViolin(species, instrument, support);
  const arms = { L: armLength(model, 'L'), R: armLength(model, 'R') };

  return {
    arms,
    length: VIOLIN.length * size,
    scale: size / STRING_SCALES[instrument],
    scroll: scroll.distanceTo(shoulder),
    stopRange: rig.stopRange,
    bowRange: rig.bowRange,
    hairLength: rig.hairLength,
    ruleFactor: ruleFactor(toVec3(tail), toVec3(scroll), toVec3(shoulder), arms.L),
  };
}

interface PosedViolin {
  readonly model: PlayerModel;
  readonly rig: ReturnType<typeof bowedRig>;
  readonly size: number;
  readonly tail: Vector3;
  readonly scroll: Vector3;
  readonly shoulder: Vector3;
}

function posedViolin(
  species: SpeciesId,
  instrument: ChinInstrument,
  support: ReachSupport,
): PosedViolin {
  const model = buildPlayer(species, instrument, 4, support);
  const rig = bowedRig(model, instrument, holdOf(species, instrument));
  const frames = playingFrames(rig);
  const { place } = createBowPlaces();
  instrumentAt(rig, frames, 1, place);
  const posed = (at: Vec3): Vector3 =>
    new Vector3(...placePoint(model.pieces, { bone: 'instrument', at }))
      .sub(new Vector3(...rig.pivot))
      .applyQuaternion(place.rotation)
      .add(place.pivot);

  const board = model.instrument.targets.find((target) => target.kind === 'fingerboard');
  if (!board) {
    throw new Error(`The ${instrument} has no fingerboard.`);
  }
  const size = board.from[0] / VIOLIN.nut;
  const tail = posed([0, 0, 0]);
  const scroll = posed([VIOLIN.length * size, VIOLIN.stringHeight * size, 0]);
  const shoulder = poseShoulder(rig.armL, frames.chest, rig.chestBind, new Quaternion()).position;
  return { model, rig, size, tail, scroll, shoulder };
}

export function violinReachAt(species: SpeciesId, support: ReachSupport, scale: number): HoldReach {
  const params: SpeciesParams = SPECIES[species];
  const had = Object.hasOwn(params, 'violinScale');
  const old = params.violinScale;
  Reflect.set(params, 'violinScale', scale);
  try {
    return holdReach(species, 'violin', support);
  } finally {
    if (had) {
      Reflect.set(params, 'violinScale', old);
    } else {
      Reflect.deleteProperty(params, 'violinScale');
    }
  }
}

export function scrollReach(tail: Vec3, scroll: Vec3, shoulder: Vec3, factor: number): number {
  return new Vector3(...scroll)
    .sub(new Vector3(...tail))
    .multiplyScalar(factor)
    .add(new Vector3(...tail))
    .distanceTo(new Vector3(...shoulder));
}

export function armFactorFor(reach: number, arm: number, paw: number): number {
  return (reach - paw) / (arm - paw);
}

interface SizeReach {
  readonly scale: number;
  readonly length: number;
  readonly reach: number;
  readonly rebuilt: number;
  readonly factor: number;
}

export interface SizeReport {
  readonly arm: number;
  readonly paw: number;
  readonly scale: number;
  readonly length: number;
  readonly sizes: readonly SizeReach[];
}

export function sizeReach(
  species: SpeciesId,
  support: ReachSupport,
  scales: readonly number[],
): SizeReport {
  const { model, size, tail, scroll, shoulder } = posedViolin(species, 'violin', support);
  const arm = armLength(model, 'L');
  const paw = new Vector3(
    ...(model.skeleton.positions[boneIndex('handL')] ?? [0, 0, 0]),
  ).distanceTo(new Vector3(...model.body.palmL));
  const scale = size / STRING_SCALES.violin;
  const sizes: SizeReach[] = scales.map((wanted) => {
    const reach = scrollReach(toVec3(tail), toVec3(scroll), toVec3(shoulder), wanted / scale);
    return {
      scale: wanted,
      length: (VIOLIN.length * size * wanted) / scale,
      reach,
      rebuilt: violinReachAt(species, support, wanted).scroll,
      factor: armFactorFor(reach, arm, paw),
    };
  });
  return { arm, paw, scale, length: VIOLIN.length * size, sizes };
}

function sizeReachLines(
  species: SpeciesId,
  support: ReachSupport,
  scales: readonly number[],
): string[] {
  const { arm, paw, scale, length, sizes } = sizeReach(species, support, scales);
  const m = (value: number): string => `${value.toFixed(3)} m`;
  return [
    `Violin sizes of ${species} on the ${support} (--size): the tail end stays in its place in the playing pose, and the violin grows along its axis.`,
    `  Arm L now ${m(arm)}, with a paw of ${m(paw)} from the wrist to the middle of the palm. Violin now ${m(length)}, scale ${scale.toFixed(3)}.`,
    '  The factor of the current arm is 1 at the size that the arm fits.',
    '',
    '| Scale | Violin m | Reach m | Rebuilt m | Factor of the current arm |',
    '|---:|---:|---:|---:|---:|',
    ...sizes.map(
      (row) =>
        `| ${row.scale.toFixed(3)} | ${row.length.toFixed(3)} | ${row.reach.toFixed(3)} | ${row.rebuilt.toFixed(3)} | ${row.factor.toFixed(3)} |`,
    ),
  ];
}

interface SizeArgs {
  readonly sizes: readonly number[];
  readonly rest: readonly string[];
}

export function takeSizes(args: readonly string[]): SizeArgs {
  const at = args.indexOf('--size');
  if (at < 0) {
    return { sizes: [], rest: args };
  }

  const text = args[at + 1];
  const rest = args.filter((...[, i]) => i !== at && i !== at + 1);
  if (text === undefined || text.startsWith('--') || rest.includes('--size')) {
    throw new Error('The option --size comes one time, with scales of the violin, such as 0.85,1.');
  }
  const sizes = text.split(',').map((part) => (part.trim() === '' ? Number.NaN : Number(part)));
  if (!sizes.every((size) => Number.isFinite(size) && size > 0)) {
    throw new Error(`The option --size takes scales above 0, and "${text}" has another value.`);
  }
  return { sizes, rest };
}

interface RuleSize {
  readonly scale: number;
  readonly length: number;
}

export function ruleSize(reach: HoldReach): RuleSize | null {
  if (reach.ruleFactor === null) {
    return null;
  }
  return { scale: reach.scale * reach.ruleFactor, length: reach.length * reach.ruleFactor };
}

interface GripReach {
  readonly arm: number;
  readonly play: number;
  readonly rest: number;
}

/**
 * A palm misses its grip by the distance less the arm when the distance is longer than the arm. The
 * grip of the trombone slide is at the first position.
 */
export function windReach(
  species: SpeciesId,
  instrument: WindInstrument,
  support: ReachSupport,
): Readonly<Record<'L' | 'R', GripReach>> {
  const model = buildPlayer(species, instrument, 4, support);
  const rig = windRig(model, instrument, windHoldOf(species, instrument));
  const play = windGrips(rig, 1);
  const rest = windGrips(rig, 0);
  const distance = (grip: { readonly joint: Vec3; readonly grip: Vec3 }): number =>
    new Vector3(...grip.joint).distanceTo(new Vector3(...grip.grip));
  const side = (s: 'L' | 'R'): GripReach => ({
    arm: armLength(model, s),
    play: distance(play[s]),
    rest: distance(rest[s]),
  });
  return { L: side('L'), R: side('R') };
}

interface FreeRestReach {
  readonly side: 'L' | 'R';
  readonly kind: 'lap' | 'hang';
  readonly arm: number;
  readonly palm: Vec3 | null;
  readonly distance: number | null;
}

export function freeRestReach(
  species: SpeciesId,
  instrument: WindInstrument,
  support: ReachSupport,
): FreeRestReach[] {
  const model = buildPlayer(species, instrument, 4, support);
  const rig = windRig(model, instrument, windHoldOf(species, instrument));
  const free = rig.freeL;
  if (!free) {
    return [];
  }
  const arm = armLength(model, 'L');
  if (free.kind === 'hang') {
    return [{ side: 'L', kind: 'hang', arm, palm: null, distance: null }];
  }
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  const joint = poseShoulder(rig.left.arm, chest, rig.chestBind, new Quaternion()).position;
  const palm = new Vector3(...rig.left.arm.palm)
    .applyQuaternion(new Quaternion(...free.rotation))
    .add(new Vector3(...free.wrist));
  return [{ side: 'L', kind: 'lap', arm, palm: toVec3(palm), distance: palm.distanceTo(joint) }];
}

export function reachShare(reach: FreeRestReach): number | null {
  return reach.distance === null ? null : reach.distance / reach.arm;
}

interface SlideReach {
  readonly travel: number;
  readonly reach: number;
}

export function slideReach(
  species: SpeciesId,
  instrument: WindInstrument,
  support: ReachSupport,
): SlideReach | null {
  const model = buildPlayer(species, instrument, 4, support);
  const slide = model.instrument.targets.find((t) => t.kind === 'slide');
  if (!slide) {
    return null;
  }
  const rig = windRig(model, instrument, windHoldOf(species, instrument));
  const at = (point: Vec3): Vector3 =>
    new Vector3(...placePoint(model.pieces, { bone: 'slide', at: point }));
  return { travel: at(slide.to).distanceTo(at(slide.from)), reach: rig.slideReach };
}

export function windReachLines(
  species: SpeciesId,
  instrument: WindInstrument,
  support: ReachSupport,
): string[] {
  const reach = windReach(species, instrument, support);
  const free = freeRestReach(species, instrument, support);
  const own = SPECIES_WIND_HOLDS[species]?.[instrument] !== undefined;
  const m = (value: number): string => `${value.toFixed(3)} m`;
  const miss = (distance: number, arm: number): string =>
    distance > arm
      ? `misses the grip by ${m(distance - arm)}`
      : `reaches the grip with ${m(arm - distance)} to spare`;
  const scale = instrumentScale(SPECIES[species], instrument);
  const lines = [
    `${species} with the ${instrument} on the ${support}, hold ${own ? `${instrument}@${species} (SPECIES_WIND_HOLDS)` : `${instrument} (WIND_HOLDS)`}, the mouthpiece at its place of the hold:`,
    `  Scale ${scale.toFixed(3)} of the ${instrument} of the app (instrumentScale())`,
  ];
  for (const s of ['L', 'R'] as const) {
    const { arm, play, rest } = reach[s];
    const freed = free.find((paw) => paw.side === s);
    lines.push(
      `  ${s}: arm ${m(arm)} from the shoulder joint to the middle of the palm`,
      `    Playing pose: shoulder joint to the grip ${m(play)}, the palm ${miss(play, arm)}`,
      freed
        ? freeRestLine(freed)
        : `    Rest pose: shoulder joint to the grip ${m(rest)}, the palm ${miss(rest, arm)}`,
    );
  }
  const slide = slideReach(species, instrument, support);
  if (slide) {
    lines.push(
      `  Slide: the right arm reaches ${m(slide.reach)} of the travel of ${m(slide.travel)} in the playing pose (slideReach)`,
    );
  }
  return lines;
}

function freeRestLine(reach: FreeRestReach): string {
  const share = reachShare(reach);
  if (reach.distance === null || share === null) {
    return '    Rest pose: the paw leaves its grip (restFreeL), and the arm hangs down.';
  }
  const over = share > 1 ? ', out of reach' : '';
  return `    Rest pose: the paw leaves its grip for the thigh (restFreeL), shoulder joint to the middle of the palm ${reach.distance.toFixed(3)} m, ${share.toFixed(3)} of the arm${over}`;
}

interface RangeTexts {
  readonly stop: string;
  readonly bow: string;
}

export function rangeTexts(reach: HoldReach): RangeTexts {
  const [stopLow, stopHigh] = reach.stopRange;
  const [bowLow, bowHigh] = reach.bowRange;
  return {
    stop: `${stopLow.toFixed(2)} to ${stopHigh.toFixed(2)}`,
    bow: `${bowLow.toFixed(3)} to ${bowHigh.toFixed(3)} m of ${reach.hairLength.toFixed(3)} m`,
  };
}

export function holdReachLines(
  species: SpeciesId,
  instrument: ChinInstrument,
  support: ReachSupport,
): string[] {
  const reach = holdReach(species, instrument, support);
  const own = SPECIES_HOLDS[species]?.[instrument] !== undefined;
  const ranges = rangeTexts(reach);
  const m = (value: number): string => `${value.toFixed(3)} m`;
  const spare = reach.arms.L - reach.scroll;
  const name = instrument === 'violin' ? 'Violin' : 'Viola';
  const lines = [
    `${species} with the ${instrument} on the ${support}, hold ${own ? `${instrument}@${species} (SPECIES_HOLDS)` : `${instrument} (BOWED_HOLDS)`}:`,
    `  Arm from the shoulder joint to the middle of the palm: L ${m(reach.arms.L)}, R ${m(reach.arms.R)}`,
    `  ${name}: ${m(reach.length)}, scale ${reach.scale.toFixed(3)} of the ${instrument} of the app (${instrument === 'violin' ? 'violinScale' : 'violaScale'})`,
    `  Left shoulder joint to the scroll in the playing pose: ${m(reach.scroll)} (arm L less this: ${Math.abs(spare) < 5e-4 ? '0.000' : spare.toFixed(3)} m)`,
    `  Reached part of the fingerboard (stopRange, 0 at the nut, 1 at the end): ${ranges.stop}`,
    `  Reached part of the bow hair (bowRange, from the frog end): ${ranges.bow}`,
    '  Rule of a violin shop (the scroll in the middle of the palm of the extended left arm):',
  ];
  const rule = ruleSize(reach);
  if (!rule) {
    lines.push('    No length of the instrument puts the scroll in the palm.');
    return lines;
  }

  const { scale: ruleScale, length: ruleLength } = rule;
  lines.push(`    scale ${ruleScale.toFixed(3)}, ${instrument} ${m(ruleLength)}`);
  if (instrument === 'viola') {
    lines.push(
      '    The tool rebuilds only a violin at this scale. Probe a viola at this scale with',
      `    --set '${species}.violaScale=${ruleScale.toFixed(3)}'.`,
    );
    return lines;
  }

  const fits =
    ruleLength < REAL_VIOLINS.smallest
      ? 'smaller than the smallest real violin'
      : ruleLength > REAL_VIOLINS.largest
        ? 'larger than the largest real violin'
        : 'a real violin size';
  lines.push(
    `    Real violins: ${m(REAL_VIOLINS.smallest)} (1/32) to ${m(REAL_VIOLINS.largest)} (4/4), so this is ${fits}.`,
  );
  const check = violinReachAt(species, support, ruleScale);
  const checked = rangeTexts(check);
  lines.push(
    `  Check, rebuilt with violinScale ${ruleScale.toFixed(3)}: scroll ${m(check.scroll)} (arm L ${m(check.arms.L)}),`,
    `    stopRange ${checked.stop}, bowRange ${checked.bow}`,
  );
  return lines;
}

interface ReachOptions {
  readonly instrument: ReachInstrument;
  readonly support: ReachSupport;
  readonly sets: readonly string[];
}

const USAGE =
  'Usage: pnpm hold-reach <species> [--instrument violin|viola|<wind>|<percussion>|harp] [--support chair|stand] [--set <path>=<value>[;<path>=<value>]...]... [--size <scale>[,<scale>]...] [--glb <file>]';

export function parseReachOptions(args: readonly string[]): ReachOptions {
  let instrument: ReachInstrument = 'violin';
  let support: ReachSupport = 'chair';
  const sets: string[] = [];
  const pick = <T extends string>(flag: string, text: string, values: readonly T[]): T => {
    const value = values.find((v) => v === text);
    if (value === undefined) {
      throw new Error(`${flag} takes one of: ${values.join(', ')}.`);
    }
    return value;
  };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i] ?? '';
    const value = args[i + 1];
    if (value === undefined) {
      throw new Error(`The option "${flag}" has no value.\n${USAGE}`);
    }
    switch (flag) {
      case '--instrument':
        instrument = pick(flag, value, REACH_INSTRUMENTS);
        break;
      case '--support':
        support = pick(flag, value, ['chair', 'stand'] as const);
        break;
      case '--set':
        sets.push(value);
        break;
      default:
        throw new Error(`The option "${flag}" is not known.\n${USAGE}`);
    }
  }
  return { instrument, support, sets };
}

export interface GripSpare {
  readonly play: number;
  readonly rest: number | null;
}

interface SpareRow {
  readonly variant: string;
  readonly spare: Readonly<
    Record<'L' | 'R', { readonly play: number; readonly rest: number | null }>
  >;
}

export function spareRow(
  variant: string,
  species: SpeciesId,
  instrument: WindInstrument,
  support: ReachSupport,
): SpareRow {
  const reach = windReach(species, instrument, support);
  const free = freeRestReach(species, instrument, support);
  const side = (s: 'L' | 'R'): GripSpare => ({
    play: reach[s].arm - reach[s].play,
    rest: free.some((paw) => paw.side === s) ? null : reach[s].arm - reach[s].rest,
  });
  return { variant, spare: { L: side('L'), R: side('R') } };
}

function spareTable(rows: readonly SpareRow[]): string[] {
  const cm = (value: number | null): string => {
    if (value === null) {
      return 'free';
    }
    return `${(value * 100).toFixed(1)}${value < 0 ? ' MISS' : ''}`;
  };
  return [
    'Spare reach of each grip in cm: the arm less the distance from the shoulder joint to the grip (MISS below 0, free for a paw that leaves its grip):',
    '',
    '| Variant | L play | L rest | R play | R rest |',
    '|---|---:|---:|---:|---:|',
    ...rows.map(
      ({ variant, spare }) =>
        `| ${variant || 'base'} | ${cm(spare.L.play)} | ${cm(spare.L.rest)} | ${cm(spare.R.play)} | ${cm(spare.R.rest)} |`,
    ),
  ];
}

/**
 * Each variant changes the holds in memory, as `pnpm pose-depth --set` does, and the old values
 * come back after its report.
 */
export function holdReachVariantLines(
  species: SpeciesId,
  options: ReachOptions,
  demos: readonly DemoFile[] = [],
): string[] {
  for (const set of options.sets) {
    setHolds(set).undo();
  }

  const lines: string[] = [];
  const spares: SpareRow[] = [];
  for (const set of ['', ...options.sets]) {
    const { undo, text } = setHolds(set);
    try {
      if (options.sets.length > 0) {
        lines.push(`${text || 'base'}:`);
      }
      const { instrument, support } = options;
      if (isPercussion(instrument)) {
        lines.push(
          ...strikeReachLines(species, instrument, strikeReach(species, instrument, demos)),
        );
      } else if (isWind(instrument)) {
        lines.push(...windReachLines(species, instrument, support));
        spares.push(spareRow(text, species, instrument, support));
      } else {
        lines.push(...holdReachLines(species, instrument, support));
      }
    } finally {
      undo();
    }
  }
  if (options.sets.length > 0 && spares.length > 0) {
    lines.push('', ...spareTable(spares));
  }
  return lines;
}

async function main(): Promise<void> {
  const [species = '', ...args] = process.argv.slice(2);
  if (!isSpeciesId(species)) {
    console.error(`${USAGE}, with a species of: ${SPECIES_IDS.join(', ')}.`);
    process.exit(1);
  }

  const { glb, rest } = takeGlb(args);
  const { sizes, rest: others } = takeSizes(rest);
  const harp = others.indexOf('--instrument');
  if (harp >= 0 && others[harp + 1] === 'harp') {
    const sets = others.flatMap((value, i) => (others[i - 1] === '--set' ? [value] : []));
    const demos = await probeDemos();
    for (const set of ['', ...sets]) {
      const { undo, text } = setHolds(set);
      try {
        console.log(
          [
            ...(sets.length > 0 ? [`${text || 'base'}:`] : []),
            ...harpReachLines(species, harpReach(species, demos)),
          ].join('\n'),
        );
      } finally {
        undo();
      }
    }
    return;
  }
  const options = parseReachOptions(others);
  if (sizes.length > 0 && options.instrument !== 'violin') {
    throw new Error('The option --size takes the violin only.');
  }
  if (glb) {
    const animal = speciesAnimal(species);
    if (!animal) {
      throw new Error(
        `The species ${species} has no body and no rig config tools/rig/mesh-rigs/${species}.json, so --glb does not apply.`,
      );
    }
    process.exitCode = await withGlbBody(animal, glb, (dir) =>
      runTool(dir, 'hold-reach.ts', [species, ...rest]),
    );
    return;
  }
  const demos = isPercussion(options.instrument) ? await probeDemos() : [];
  console.log(holdReachVariantLines(species, options, demos).join('\n'));
  if (sizes.length > 0) {
    console.log(['', ...sizeReachLines(species, options.support, sizes)].join('\n'));
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

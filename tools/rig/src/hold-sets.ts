import { MathUtils } from 'three';

import { BOWED_HOLDS, SPECIES_HOLDS } from '@pawchestra/core/pose/bowed-rig.ts';
import type { BowVia, BowedHold } from '@pawchestra/core/pose/bowed-rig.ts';
import { CHOIR_HOLD } from '@pawchestra/core/pose/choir.ts';
import { CHOIR_MOTION } from '@pawchestra/core/pose/choir-notes.ts';
import { CONDUCTOR_HOLD, LEFT_HAND_PLACES } from '@pawchestra/core/pose/conductor.ts';
import { CHOIR_FOLDER } from '@pawchestra/core/models/instruments/folder.ts';
import {
  BASS_DRUM,
  SNARE_DRUM,
  SUSPENDED_CYMBAL,
  TAMBOURINE,
  TIMPANI,
  TRIANGLE,
  XYLOPHONE,
} from '@pawchestra/core/models/instruments/percussion.ts';
import { SCALE_PARAMS, SPECIES, isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';
import type { CymbalForm } from '@pawchestra/core/models/instruments/types.ts';
import { HARP_PLACE } from '@pawchestra/core/models/instruments/harp.ts';
import { HANDS_HOLDS } from '@pawchestra/core/pose/hands.ts';
import type { HandAction } from '@pawchestra/core/pose/hand-notes.ts';
import {
  PERCUSSION_HOLDS,
  PERCUSSION_PLACES,
  SUSPENDED_CYMBAL_HOLD,
} from '@pawchestra/core/pose/percussion-rig.ts';
import type {
  HandsRule,
  MalletAcross,
  MalletSet,
  MalletTop,
} from '@pawchestra/core/pose/percussion-rig.ts';
import type { SideMove } from '@pawchestra/core/pose/side-move.ts';
import { IDENTITY } from '@pawchestra/core/models/tuples.ts';
import type { Quat } from '@pawchestra/core/models/tuples.ts';
import { SPECIES_WIND_HOLDS, WIND_HOLDS, holdTurn } from '@pawchestra/core/pose/winds.ts';
import type { FreePaw, WindHold } from '@pawchestra/core/pose/winds.ts';

/**
 * By the root `<instrument>@<species>`, such as `violin@rabbit` or `flute@fox-tan`. A species with
 * an own hold does not use the hold of its instrument.
 */
const OWN_HOLDS = Object.fromEntries(
  [...Object.entries(SPECIES_HOLDS), ...Object.entries(SPECIES_WIND_HOLDS)].flatMap(
    ([species, holds]) =>
      Object.entries(holds ?? {}).map(([instrument, hold]) => [`${instrument}@${species}`, hold]),
  ),
);

/**
 * The holds that `--set` can change, by the first name of a path (design 5.3, 5.4). The tools
 * change the objects of the modules in memory, before they build a scene, and the source files do
 * not change. The rabbits hold the violin with a hold of their own: `violin` does not change it,
 * and `violin@rabbit` does. The name of a wind instrument, such as `flute`, changes its shared
 * hold (`WIND_HOLDS`), which each recast species plays.
 */
const HOLDS = {
  ...WIND_HOLDS,
  piano: HANDS_HOLDS.piano,
  harp: HANDS_HOLDS.harp,
  violin: BOWED_HOLDS.violin,
  viola: BOWED_HOLDS.viola,
  cello: BOWED_HOLDS.cello,
  contrabass: BOWED_HOLDS.contrabass,
  conductor: CONDUCTOR_HOLD,
  conductorLeft: LEFT_HAND_PLACES,
  choir: CHOIR_HOLD,
  choirMotion: CHOIR_MOTION,
  folder: CHOIR_FOLDER,
  timpani: PERCUSSION_HOLDS.timpani,
  'bass-drum': PERCUSSION_HOLDS['bass-drum'],
  'snare-drum': PERCUSSION_HOLDS['snare-drum'],
  cymbals: PERCUSSION_HOLDS.cymbals,
  'suspended-cymbal': SUSPENDED_CYMBAL_HOLD,
  'small-percussion': PERCUSSION_HOLDS['small-percussion'],
  xylophone: PERCUSSION_HOLDS.xylophone,
  kettles: TIMPANI,
  harpPlace: HARP_PLACE,
  bassDrum: BASS_DRUM,
  snareDrum: SNARE_DRUM,
  suspendedCymbal: SUSPENDED_CYMBAL,
  tambourine: TAMBOURINE,
  triangle: TRIANGLE,
  bars: XYLOPHONE,
  percussion: PERCUSSION_PLACES,
  ...OWN_HOLDS,
};

type HoldValue = number | boolean | string | null | readonly HoldValue[] | HoldObject;

interface HoldObject {
  readonly [key: string]: HoldValue;
}

/**
 * A `--set` of a field whose value is `null` takes JSON text with the keys and the kinds of its
 * entry ({@link fitJson}). Each entry satisfies the type of its field, so a change of the type
 * stops the typecheck until the entry follows it. The fields of the bowed holds and of the wind
 * holds that can be `null` have other names, so a path names one field.
 */
const NULL_FIELDS: ReadonlyMap<string, HoldValue> = new Map<string, HoldValue>([
  [
    'rest',
    {
      axis: [0, 0, 0],
      top: [0, 0, 0],
      lap: { along: 0, offset: [0, 0, 0] },
    } satisfies NonNullable<BowedHold['rest']>,
  ],
  ['liftPoleL', [0, 0, 0] satisfies NonNullable<BowedHold['liftPoleL']>],
  ['carryVia', { axis: [0, 0, 0], top: [0, 0, 0] } satisfies NonNullable<BowedHold['carryVia']>],
  ['restPawTurnL', 0 satisfies NonNullable<BowedHold['restPawTurnL']>],
  ['stickTurnR', { forearm: 0, most: 0 } satisfies NonNullable<BowedHold['stickTurnR']>],
  ['farMouth', 0 satisfies NonNullable<WindHold['farMouth']>],
  ['restBow.via', { tip: [0, 0, 0], hair: [0, 0, 0], reach: [0, 0, 0] } satisfies BowVia],
  [
    'standBow',
    { tip: [0, 0, 0], hair: [0, 0, 0], via: null } satisfies NonNullable<BowedHold['standBow']>,
  ],
  ['standBow.via', { tip: [0, 0, 0], hair: [0, 0, 0], reach: [0, 0, 0] } satisfies BowVia],
  ['fit', { gap: 0, left: 0 } satisfies NonNullable<BowedHold['fit']>],
  ['chinFit', { side: 0, up: 0, back: 0, press: 0 } satisfies NonNullable<BowedHold['chinFit']>],
  [
    'restArms',
    {
      L: { forward: 0, bend: 0 },
      R: { forward: 0, bend: 0 },
    } satisfies NonNullable<BowedHold['restArms']>,
  ],
  [
    'restArms.L',
    { forward: 0, bend: 0, minOut: 0, extraOut: 0 } satisfies NonNullable<
      NonNullable<BowedHold['restArms']>['L']
    >,
  ],
  [
    'restFreeL',
    {
      lap: { along: 0, offset: [0, 0, 0] },
      palm: [0, 0, 0],
      fingers: [0, 0, 0],
      arc: [0, 0, 0],
    } satisfies FreePaw,
  ],
  ['across', { rest: 0, lift: 0, pitch: null, peak: 1 } satisfies MalletAcross],
  ['across.pitch', 0 satisfies NonNullable<MalletAcross['pitch']>],
  ['set', { raise: 0, rise: [0, 0] } satisfies MalletSet],
  ['side', { span: 0, hips: 0, spine: 0, moveSec: 0 } satisfies SideMove],
  ['gripRise', 0],
  ['aimL', [0, 0, -1]],
  ['aimR', [0, 0, -1]],
  ['restGripShiftL', [0, 0, 0]],
  ['restGripShiftR', [0, 0, 0]],
  ['gripCurl', [0, 0]],
  ['playCurl', [0, 0]],
  ['highDipL', 0],
  ['aimSigns', [0, 0]],
]);

/**
 * Each entry has each member of the union of its field as a key, so a change of the union stops the
 * typecheck until the entry follows it. A field with no entry, such as `kind` of a rest place,
 * changes with the JSON text of its object.
 */
const TEXT_FIELDS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'hands',
    Object.keys({ alternate: true, sides: true, right: true, pair: true } satisfies Record<
      HandsRule,
      true
    >),
  ],
  ['action', Object.keys({ strike: true, pluck: true } satisfies Record<HandAction, true>)],
  ['top', Object.keys({ up: true, shoulder: true } satisfies Record<MalletTop, true>)],
]);

function isHoldValue(value: unknown): value is HoldValue {
  if (value === null || value === true || value === false || Number.isFinite(value)) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item) => isHoldValue(item));
  }
  if (value instanceof Object) {
    return (
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.values(value).every((item) => isHoldValue(item))
    );
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the JSON text of `--set` is an I/O boundary.
  return typeof value === 'string';
}

function isNumber(value: HoldValue): value is number {
  return Number.isFinite(value);
}

function isFlag(value: HoldValue): value is boolean {
  return value === true || value === false;
}

function isText(value: HoldValue): value is string {
  return value !== null && !isNumber(value) && !isFlag(value) && !(value instanceof Object);
}

function isHoldList(value: HoldValue): value is readonly HoldValue[] {
  return Array.isArray(value);
}

function isHoldObject(value: HoldValue): value is HoldObject {
  return value instanceof Object && !Array.isArray(value);
}

function valueText(value: HoldValue): string {
  if (isNumber(value) || (isHoldList(value) && value.every((item) => isNumber(item)))) {
    return String(value);
  }
  return JSON.stringify(value);
}

/**
 * The new value keeps the keys and the kinds of the old value. A number takes a number, or a text
 * with the unit `deg` ({@link parseNumber}). A list takes a list of the same length. An object
 * takes an object with the same keys: a key that the old object does not have stops the change, and
 * so does a key that the new object does not have. `null` takes the entry of its field in {@link
 * NULL_FIELDS}, and a field of that table also takes `null`.
 */
function fitJson(old: HoldValue, value: HoldValue, path: string, field: string): HoldValue {
  const nullable = NULL_FIELDS.get(field);
  if (value === null) {
    if (old === null || nullable !== undefined) {
      return null;
    }
    throw new Error(`The value of ${path} cannot be null.`);
  }
  const like = old ?? nullable;
  if (like === undefined || like === null) {
    throw new Error(
      `The value of ${path} is null, and the tool knows no keys for it. Add its field ${field} to NULL_FIELDS of tools/rig/src/hold-sets.ts.`,
    );
  }

  if (isHoldList(like)) {
    if (!isHoldList(value) || value.length !== like.length) {
      throw new Error(
        `${path} takes a list of ${like.length} values, and the value is ${JSON.stringify(value)}.`,
      );
    }
    return like.map((item, k) => fitJson(item, value[k] ?? null, `${path}.${k}`, `${field}.${k}`));
  }
  if (isHoldObject(like)) {
    const keys = Object.keys(like);
    if (!isHoldObject(value)) {
      throw new Error(
        `${path} takes an object with the keys ${keys.join(', ')}, and the value is ${JSON.stringify(value)}.`,
      );
    }
    const unknown = Object.keys(value).find((key) => !keys.includes(key));
    if (unknown !== undefined) {
      throw new Error(
        `The key "${unknown}" of ${path} is not known. The keys are ${keys.join(', ')}.`,
      );
    }
    const missing = keys.find((key) => value[key] === undefined);
    if (missing !== undefined) {
      throw new Error(
        `The value of ${path} has no key "${missing}". The keys are ${keys.join(', ')}.`,
      );
    }
    return Object.fromEntries(
      keys.map((key) => [
        key,
        fitJson(like[key] ?? null, value[key] ?? null, `${path}.${key}`, `${field}.${key}`),
      ]),
    );
  }
  if (isNumber(like)) {
    if (isNumber(value)) {
      return value;
    }
    if (isText(value)) {
      return parseNumber(value, path);
    }
  } else if ((isFlag(like) && isFlag(value)) || (isText(like) && isText(value))) {
    return value;
  }
  throw new Error(
    `The value ${JSON.stringify(value)} of ${path} does not fit the old value ${JSON.stringify(like)}.`,
  );
}

const TURN_TEXT = /^holdTurn\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*(?:,\s*(.+?)\s*)?\)$/;

function parseTurn(text: string, path: string): Quat | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('holdTurn(')) {
    return null;
  }
  const match = TURN_TEXT.exec(trimmed);
  if (!match) {
    throw new Error(
      `The value "${text}" of ${path} is not holdTurn(<x>,<z>) or holdTurn(<x>,<z>,holdTurn(...)), with the turns in degrees.`,
    );
  }

  const [, x = '', z = '', first] = match;
  const degrees = (part: string): number => {
    const value = Number(part);
    if (part.trim() === '' || !Number.isFinite(value)) {
      throw new Error(`The turn "${part}" of ${path} is not a number of degrees.`);
    }
    return value;
  };
  const inner = first === undefined ? IDENTITY : parseTurn(first, path);
  if (!inner) {
    throw new Error(`The first turn "${first ?? ''}" of ${path} is not holdTurn(<x>,<z>).`);
  }
  return holdTurn(degrees(x), degrees(z), inner);
}

function parseValue(old: HoldValue, text: string, path: string, field: string): HoldValue {
  if (text.trim() === 'null' && NULL_FIELDS.has(field)) {
    return null;
  }
  const turn = parseTurn(text, path);
  if (turn) {
    if (!isHoldList(old) || old.length !== 4 || !old.every((item) => isNumber(item))) {
      throw new Error(
        `holdTurn() gives a turn of 4 numbers, and ${path} is ${JSON.stringify(old)}.`,
      );
    }
    return turn;
  }
  if (isHoldList(old) && old.every((item) => isNumber(item)) && !text.trim().startsWith('[')) {
    const value = text.split(',').map((part) => parseNumber(part, path));
    if (value.length !== old.length) {
      throw new Error(`${path} has ${old.length} numbers, and "${text}" has ${value.length}.`);
    }
    return value;
  }
  if (isNumber(old)) {
    return parseNumber(text, path);
  }
  if (old === true || old === false) {
    if (text !== 'true' && text !== 'false') {
      throw new Error(`${path} takes true or false, and the value is "${text}".`);
    }
    return text === 'true';
  }
  if (isText(old)) {
    const members = TEXT_FIELDS.get(field.split('.').at(-1) ?? '');
    if (!members) {
      throw new Error(
        `The text ${path} has no list of values in TEXT_FIELDS of tools/rig/src/hold-sets.ts, so --set cannot change it.`,
      );
    }
    if (!members.includes(text)) {
      throw new Error(`${path} takes one of ${members.join(', ')}, and the value is "${text}".`);
    }
    return text;
  }
  if (old !== null && !isHoldList(old) && !isHoldObject(old)) {
    throw new Error(
      `The value of ${path} is not a number, a list of numbers, a text, an object, or null.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`The value "${text}" of ${path} is not JSON text.`);
  }
  if (!isHoldValue(parsed)) {
    throw new Error(
      `The value "${text}" of ${path} holds a value that is not a number, a flag, a text, null, a list, or an object.`,
    );
  }
  return fitJson(old, parsed, path, field);
}

interface HoldChange {
  readonly undo: () => void;
  readonly before: string;
  readonly after: string;
  readonly also: readonly string[];
}

interface HoldChanges {
  readonly undo: () => void;
  readonly text: string;
}

const HOLD_NAMES = Object.keys(HOLDS);

const SCALE_KEYS = Object.values(SCALE_PARAMS);

function setScale(species: SpeciesId, keys: readonly string[], text: string): HoldChange {
  const path = [species, ...keys].join('.');
  const key = SCALE_KEYS.find((k) => keys.length === 1 && k === keys[0]);
  if (key === undefined) {
    throw new Error(`The path ${path} names no scale. A species takes ${SCALE_KEYS.join(', ')}.`);
  }
  const value = parseNumber(text, path);
  if (!(value > 0)) {
    throw new Error(`The scale ${path} must be above 0, and the value is "${text}".`);
  }
  const params: SpeciesParams = SPECIES[species];
  const had = Object.hasOwn(params, key);
  const old = params[key];
  Reflect.set(params, key, value);
  return {
    undo: () => {
      if (had) {
        Reflect.set(params, key, old);
      } else {
        Reflect.deleteProperty(params, key);
      }
    },
    before: String(old ?? 1),
    after: String(value),
    also: [],
  };
}

const CYMBAL_FORMS = Object.keys({ hand: true, suspended: true } satisfies Record<
  CymbalForm,
  true
>);

function setCymbalForm(species: SpeciesId, text: string): HoldChange {
  const form = CYMBAL_FORMS.find((f) => f === text);
  if (form === undefined) {
    throw new Error(
      `The form "${text}" of ${species}.cymbalForm is not one of ${CYMBAL_FORMS.join(', ')}.`,
    );
  }
  const params: SpeciesParams = SPECIES[species];
  const had = Object.hasOwn(params, 'cymbalForm');
  const old = params.cymbalForm;
  Reflect.set(params, 'cymbalForm', form);
  return {
    undo: () => {
      if (had) {
        Reflect.set(params, 'cymbalForm', old);
      } else {
        Reflect.deleteProperty(params, 'cymbalForm');
      }
    },
    before: old ?? 'hand',
    after: form,
    also: [],
  };
}

function setTubaPipe(species: SpeciesId, text: string): HoldChange {
  const path = `${species}.tubaPipe`;
  const parts = text.replace(/^\[|\]$/g, '').split(',');
  if (parts.length !== 2) {
    throw new Error(
      `The value of ${path} must be two numbers, back and left, and it is "${text}".`,
    );
  }
  const value = [parseNumber(parts[0] ?? '', path), parseNumber(parts[1] ?? '', path)] as const;
  const params: SpeciesParams = SPECIES[species];
  const had = Object.hasOwn(params, 'tubaPipe');
  const old = params.tubaPipe;
  Reflect.set(params, 'tubaPipe', value);
  return {
    undo: () => {
      if (had) {
        Reflect.set(params, 'tubaPipe', old);
      } else {
        Reflect.deleteProperty(params, 'tubaPipe');
      }
    },
    before: (old ?? [0, 0]).join(','),
    after: value.join(','),
    also: [],
  };
}

/**
 * The place of the stick from the middle of the right palm, in head heights, and its turn
 * (`SpeciesParams.bowGrip`, design 4.6). A grip that the species does not give is the grip of the
 * bind pose of the bow.
 */
function setBowGrip(species: SpeciesId, text: string): HoldChange {
  const path = `${species}.bowGrip`;
  const parts = text.replace(/^\[|\]$/g, '').split(',');
  if (parts.length !== 4) {
    throw new Error(
      `The value of ${path} must be four numbers, the place x, y, z and the turn, and it is "${text}".`,
    );
  }
  const [x, y, z, turn] = parts.map((p) => parseNumber(p, path));
  const value = { at: [x ?? 0, y ?? 0, z ?? 0], turn: turn ?? 0 } as const;
  const params: SpeciesParams = SPECIES[species];
  const had = Object.hasOwn(params, 'bowGrip');
  const old = params.bowGrip;
  Reflect.set(params, 'bowGrip', value);
  const textOf = (grip: SpeciesParams['bowGrip']): string =>
    grip ? `${grip.at.join(',')},${(grip.turn * MathUtils.RAD2DEG).toFixed(1)}deg` : 'bind';
  return {
    undo: () => {
      if (had) {
        Reflect.set(params, 'bowGrip', old);
      } else {
        Reflect.deleteProperty(params, 'bowGrip');
      }
    },
    before: textOf(old),
    after: textOf(value),
    also: [],
  };
}

function parseNumber(text: string, path: string): number {
  const degrees = text.endsWith('deg');
  const value = Number(degrees ? text.slice(0, -3) : text);
  if (text.trim() === '' || !Number.isFinite(value)) {
    throw new Error(`The value "${text}" of ${path} is not a number.`);
  }
  return degrees ? value * MathUtils.DEG2RAD : value;
}

// oxlint-disable-next-line anti-slop/no-object-parameters -- a `--set` path is an I/O boundary that walks any hold.
function entryOf(node: object, key: string): [string, unknown] | undefined {
  return Object.entries(node).find(([k]) => k === key);
}

// oxlint-disable-next-line anti-slop/no-object-parameters -- a `--set` path is an I/O boundary that walks any hold.
function pathsTo(target: object): string[] {
  const found: string[] = [];
  // oxlint-disable-next-line anti-slop/no-object-parameters -- the walk goes down into each hold.
  const walk = (node: object, path: string): void => {
    for (const [key, child] of Object.entries(node)) {
      if (!(child instanceof Object)) {
        continue;
      }
      const next = path ? `${path}.${key}` : key;
      if (child === target) {
        found.push(next);
      } else {
        walk(child, next);
      }
    }
  };
  walk(HOLDS, '');
  return found;
}

interface PathCopy {
  readonly target: object;
  readonly undo: () => void;
}

// oxlint-disable-next-line anti-slop/no-object-parameters -- a `--set` path is an I/O boundary that walks any hold.
function copyPath(hold: object, keys: readonly string[]): PathCopy {
  const copies: [parent: object, key: string, shared: object][] = [];
  let target = hold;
  for (const key of keys) {
    const shared = entryOf(target, key)?.[1];
    if (!(shared instanceof Object)) {
      break;
    }
    const copy = Array.isArray(shared) ? [...shared] : { ...shared };
    Reflect.set(target, key, copy);
    copies.push([target, key, shared]);
    target = copy;
  }
  return {
    target,
    undo: () => {
      for (const [parent, key, shared] of copies.toReversed()) {
        Reflect.set(parent, key, shared);
      }
    },
  };
}

/**
 * The path names the keys from a hold of {@link HOLDS}. The new value has the type of the old value
 * ({@link parseValue}). A path below a value that is `null` names no value, and the message gives
 * the keys of that value from {@link NULL_FIELDS}. A change of the own hold of a species, with the
 * root `<instrument>@<species>`, first copies each object on its path ({@link copyPath}), so that
 * it changes only that species. A change with the root of an instrument, such as
 * `violin.restBow.lap.along`, changes the shared object, and gives the other paths that it moves
 * too. A path with the id of a species as the root changes a scale of an instrument of the species
 * ({@link setScale}), the form of its cymbals ({@link setCymbalForm}), the lead pipe of its tuba
 * ({@link setTubaPipe}), or its bow grip ({@link setBowGrip}).
 */
export function setHold(change: string): HoldChange {
  const equals = change.indexOf('=');
  if (equals < 1) {
    throw new Error(`The change "${change}" is not <path>=<value>.`);
  }
  const path = change.slice(0, equals);
  const text = change.slice(equals + 1);
  const [first = '', ...keys] = path.split('.');
  if (isSpeciesId(first)) {
    if (keys.length === 1 && keys[0] === 'tubaPipe') {
      return setTubaPipe(first, text);
    }
    if (keys.length === 1 && keys[0] === 'bowGrip') {
      return setBowGrip(first, text);
    }
    return keys.length === 1 && keys[0] === 'cymbalForm'
      ? setCymbalForm(first, text)
      : setScale(first, keys, text);
  }
  const hold = entryOf(HOLDS, first)?.[1];
  if (!(hold instanceof Object) || keys.length === 0) {
    throw new Error(
      `The path ${path} names no hold value. The holds are ${HOLD_NAMES.join(', ')}, and a species takes ${SCALE_KEYS.join(', ')}.`,
    );
  }

  // oxlint-disable-next-line anti-slop/no-known-value-widening -- the walk goes down into each hold.
  let node: object = hold;
  let [key = ''] = keys;
  for (const [k, next] of keys.slice(1).entries()) {
    const child = entryOf(node, key)?.[1];
    if (child === null) {
      const field = keys.slice(0, k + 1).join('.');
      const entry = NULL_FIELDS.get(field);
      const example =
        entry === undefined
          ? ''
          : ` Set it first, such as ${first}.${field}=${JSON.stringify(entry)}.`;
      throw new Error(
        `The value of ${first}.${field} is null, so ${path} names no value.${example}`,
      );
    }
    if (!(child instanceof Object)) {
      throw new Error(`The key "${key}" of ${path} has no keys.`);
    }
    node = child;
    key = next;
  }
  const entry = entryOf(node, key);
  if (!entry) {
    throw new Error(`The key "${key}" of ${path} is not known.`);
  }

  const old = entry[1];
  if (!isHoldValue(old)) {
    throw new Error(`The value of ${path} is not a value that --set can write.`);
  }
  const value = parseValue(old, text, path, keys.join('.'));
  const copied: PathCopy = first.includes('@')
    ? copyPath(hold, keys.slice(0, -1))
    : { target: node, undo: () => {} };
  const target = copied.target;
  Reflect.set(target, key, value);
  const parent = [first, ...keys.slice(0, -1)].join('.');
  return {
    undo: () => {
      Reflect.set(target, key, old);
      copied.undo();
    },
    before: valueText(old),
    after: valueText(value),
    also: pathsTo(target)
      .filter((other) => other !== parent)
      .map((other) => `${other}.${key}`),
  };
}

export function setHolds(list: string): HoldChanges {
  const done: HoldChange[] = [];
  const undo = (): void => {
    for (const change of done.toReversed()) {
      change.undo();
    }
  };
  try {
    for (const change of list.split(';').filter((c) => c.trim() !== '')) {
      done.push(setHold(change.trim()));
    }
  } catch (error) {
    undo();
    throw error;
  }
  const also = done.flatMap((change) => change.also);
  const text = also.length > 0 ? `${list} (also moves ${also.join(', ')})` : list;
  return { undo, text };
}

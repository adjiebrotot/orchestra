import { MathUtils } from 'three';

import { KEY_PLACE, LAMP_RIG, RIM_PLACE } from '@pawchestra/core/models/beam.ts';
import type { PlayerPlace } from '@pawchestra/core/models/layout.ts';
import { INSTRUMENT_COLORS, SCENE_COLORS, SPECIES_COLORS } from '@pawchestra/core/models/colors.ts';
import { FINISHES, srgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_COLORS } from '@pawchestra/core/models/props.ts';
import { SPECIES_IDS, isSpeciesId } from '@pawchestra/core/models/species.ts';
import { FREE_BEAM_FADE, SHOT_BEAM_OPACITY } from '@pawchestra/core/shots/beam-opacity.ts';
import { ESTABLISH_MOVE, FOCUS_PULL } from '@pawchestra/core/shots/camera-at.ts';
import { CAMERA_DRIFT } from '@pawchestra/core/shots/drift.ts';
import {
  FREE_LIGHT_FADE,
  SHOT_LIGHT,
  SHOT_RIG,
  SHOT_SPOT,
} from '@pawchestra/core/shots/shot-light.ts';
import { BEAM_LOOK } from './beam.ts';
import { CAPTURE, ENVIRONMENT } from './environment.ts';
import { EYE_LIGHT_LOOK } from './eye-light.ts';
import { CONTACT_SHADE, FLOOR_GLOSS } from './surface.ts';
import { COAT_LOOK } from './fur-strands.ts';
import { FUR_LOOK } from './fur.ts';
import { HOLD_LENS, LENS } from '@pawchestra/core/lens/focus.ts';
import { GRADE } from './grade.ts';
import {
  GLOW_LIGHT,
  HALL_AO,
  HALL_COLORS,
  HALL_FINISH,
  HALL_FLOOR,
  HALL_LIGHT,
  HALL_MATERIAL,
  HALL_WOOD,
} from './hall/hall.ts';
import { HALL_SLOTS } from './hall/hall-slots.ts';
import { STRING_SWING } from './harp-strings.ts';
import { LAMP_POOL, LIGHT_POOL } from './light-pool.ts';
import { MODE_BLEND } from './mode-blend.ts';
import {
  BACK_ROW_LIGHT,
  CONDUCTOR_LIGHT,
  FILL,
  KEY_LIGHT,
  RIM_LIGHT,
  SIDE_LIGHT,
} from './lights.ts';
import { FRAME_VIGNETTE, POST_LOOK } from './post.ts';
import { TIER_SETTINGS } from './quality.ts';
import { STAGE_TONE } from './renderer.ts';
import { SHOT_LOOK } from './shot-light.ts';
import { SOLO_LIGHT } from './solo-light.ts';
import { STAGE_BAKE } from './stage-bake.ts';
import { SIDE_GLOW, STAGE_FINISH, STAGE_SHADOW } from './stage.ts';
import { WEAR_LOOK, WOOD_LOOK } from './surface-grain.ts';
import { HALL_AIR, TOWN_BACKDROP, TOWN_GLOW, TOWN_LOOK, WOOD_HALL_LOOK } from './venue.ts';

/**
 * The roots of the look paths (design 4.5). The look override of the dev server
 * (`apps/web/src/app/look-override.ts`), `pnpm look-variants`, and `pnpm light-probe` read this
 * list. A new constant of the look goes into it.
 */
const LOOK_ROOTS = {
  BACK_ROW_LIGHT,
  BEAM_LOOK,
  CAMERA_DRIFT,
  CAPTURE,
  COAT_LOOK,
  CONDUCTOR_LIGHT,
  CONTACT_SHADE,
  ENVIRONMENT,
  ESTABLISH_MOVE,
  EYE_LIGHT_LOOK,
  FILL,
  TOWN_BACKDROP,
  TOWN_GLOW,
  TOWN_LOOK,
  FINISHES,
  FLOOR_GLOSS,
  FOCUS_PULL,
  FRAME_VIGNETTE,
  FREE_BEAM_FADE,
  FREE_LIGHT_FADE,
  FUR_LOOK,
  GLOW_LIGHT,
  GRADE,
  HALL_AIR,
  HALL_AO,
  HALL_COLORS,
  HALL_FINISH,
  HALL_FLOOR,
  HALL_LIGHT,
  HALL_MATERIAL,
  HALL_SLOTS,
  HALL_WOOD,
  HOLD_LENS,
  INSTRUMENT_COLORS,
  KEY_LIGHT,
  KEY_PLACE,
  LAMP_POOL,
  LAMP_RIG,
  LENS,
  LIGHT_POOL,
  MODE_BLEND,
  POST_LOOK,
  RIM_LIGHT,
  RIM_PLACE,
  SCENE_COLORS,
  SHOT_BEAM_OPACITY,
  SHOT_LIGHT,
  SHOT_LOOK,
  SHOT_RIG,
  SHOT_SPOT,
  SIDE_GLOW,
  SIDE_LIGHT,
  SOLO_LIGHT,
  SPECIES_COLORS,
  STAGE_BAKE,
  STAGE_COLORS,
  STAGE_FINISH,
  STAGE_SHADOW,
  STAGE_TONE,
  STRING_SWING,
  TIER_SETTINGS,
  WEAR_LOOK,
  WOOD_HALL_LOOK,
  WOOD_LOOK,
} as const;

/**
 * The look paths that a module reads at its load, before the override acts. `*` stands for one
 * key. To change a refused value, read it at use time and remove it from the list.
 */
const LOAD_TIME_PATHS: ReadonlyMap<string, string> = new Map([
  ['STAGE_BAKE.offset', '`RECEIVER_FRAGMENT` of `packages/render/src/stage-bake.ts`'],
  ['STAGE_BAKE.bias', '`RECEIVER_FRAGMENT` of `packages/render/src/stage-bake.ts`'],
  ['STAGE_BAKE.skyReach', '`RECEIVER_FRAGMENT` of `packages/render/src/stage-bake.ts`'],
  ['FINISHES.*.crease', '`CREASE_COSINES` of `packages/core/src/models/shading.ts`'],
  ['LAMP_RIG.count', '`LAMP_COUNT` of `packages/render/src/light-pool.ts`'],
]);

export type LookValue = number | boolean | string | readonly LookValue[];

export type LookChanges = ReadonlyMap<string, LookValue>;

/** One change of a look path, with the old and the new value as JSON text. */
interface LookChange {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

const HEX_COLOR = /^#[\da-f]{6}$/i;

const DEGREES = /^(-?\d+(?:\.\d+)?)deg$/;

function isLookValue(value: unknown): value is LookValue {
  if (value === true || value === false || Number.isFinite(value)) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item) => isLookValue(item));
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the JSON of a look override is an I/O boundary.
  return typeof value === 'string';
}

function isNumber(value: LookValue): value is number {
  return Number.isFinite(value);
}

function isFlag(value: LookValue): value is boolean {
  return value === true || value === false;
}

function isText(value: LookValue): value is string {
  return !isNumber(value) && !isFlag(value) && !isList(value);
}

function isList(value: LookValue): value is readonly LookValue[] {
  return Array.isArray(value);
}

/** Reads the JSON text of a look override: an object of look paths and values. */
export function parseLook(text: string): LookChanges {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`The look override is no JSON text: ${text}`, { cause: error });
  }
  if (!(parsed instanceof Object) || Array.isArray(parsed)) {
    throw new Error(`The look override is no JSON object of path -> value: ${text}`);
  }
  const changes = new Map<string, LookValue>();
  for (const [path, value] of Object.entries(parsed)) {
    if (!isLookValue(value)) {
      throw new Error(
        `The value of the look path ${path} is no number, flag, text, or list: ${JSON.stringify(value)}.`,
      );
    }
    changes.set(path, value);
  }
  return changes;
}

// oxlint-disable-next-line anti-slop/no-object-parameters -- a look path is an I/O boundary that walks any root.
function entryOf(node: object, key: string): [string, unknown] | undefined {
  return Object.entries(node).find(([k]) => k === key);
}

function matchesPattern(keys: readonly string[], pattern: string): boolean {
  const parts = pattern.split('.');
  return parts.length === keys.length && parts.every((part, i) => part === '*' || part === keys[i]);
}

/**
 * Gives the new value of a look path in the kind of its old value. Degrees such as `"14deg"` give
 * radians for a number, and a CSS hex color gives linear values (`srgb()`) for three numbers.
 */
function convert(path: string, old: LookValue, value: LookValue): LookValue {
  const got = JSON.stringify(value);
  if (isNumber(old)) {
    if (isNumber(value)) {
      return value;
    }
    const degrees = isText(value) ? DEGREES.exec(value) : null;
    if (degrees) {
      return Number(degrees[1]) * MathUtils.DEG2RAD;
    }
    throw new Error(`The look path ${path} takes a number, or degrees such as "14deg": ${got}.`);
  }
  if (isFlag(old)) {
    if (isFlag(value)) {
      return value;
    }
    throw new Error(`The look path ${path} takes true or false: ${got}.`);
  }
  if (isList(old)) {
    const numbers = old.every((item) => isNumber(item));
    if (numbers && old.length === 3 && isText(value) && HEX_COLOR.test(value)) {
      return srgb(value);
    }
    if (!isList(value)) {
      throw new Error(`The look path ${path} takes a list such as ${JSON.stringify(old)}: ${got}.`);
    }
    if (numbers) {
      if (value.length !== old.length || !value.every((item) => isNumber(item))) {
        throw new Error(`The look path ${path} takes a list of ${old.length} numbers: ${got}.`);
      }
      return value;
    }
    const first = old[0];
    if (first === undefined) {
      throw new Error(`The look path ${path} is an empty list, so it has no kind of item.`);
    }
    return value.map((item, i) => convert(`${path}.${i}`, first, item));
  }
  if (!isText(value)) {
    throw new Error(`The look path ${path} takes a text: ${got}.`);
  }
  if (HEX_COLOR.test(old) && !HEX_COLOR.test(value)) {
    throw new Error(`The look path ${path} takes a CSS hex color such as "#ffca98": ${got}.`);
  }
  return value;
}

interface PlannedChange {
  /** The object or the list that holds the value, or `null` for a root that is a list. */
  readonly parent: object | null;
  readonly key: string;
  readonly old: LookValue;
  readonly value: LookValue;
  readonly change: LookChange;
}

interface LookPlace {
  /** The object or the list that holds the value, or `null` for a root that is a list. */
  readonly parent: object | null;
  readonly key: string;
  readonly old: LookValue;
}

function locate(path: string): LookPlace {
  const [first = '', ...keys] = path.split('.');
  const root = entryOf(LOOK_ROOTS, first)?.[1];
  if (!(root instanceof Object)) {
    const roots = Object.keys(LOOK_ROOTS).join(', ');
    throw new Error(`The look path ${path} has no known root. The roots are ${roots}.`);
  }
  const refused = [...LOAD_TIME_PATHS].find(([pattern]) =>
    matchesPattern([first, ...keys], pattern),
  );
  if (refused) {
    throw new Error(
      `The look path ${path} is read at the load of its module (${refused[1]}), before the override acts. Read it at use time first.`,
    );
  }

  let parent: object | null = null;
  let key = first;
  let walked = first;
  let node: unknown = root;
  for (const next of keys) {
    if (!(node instanceof Object)) {
      throw new Error(`The look path ${path} goes below ${walked}, which has no keys.`);
    }
    const entry = entryOf(node, next);
    if (!entry) {
      const known = Object.keys(node).join(', ');
      throw new Error(
        `The look path ${path} names no value: ${walked} has no key "${next}". The keys are ${known}.`,
      );
    }
    parent = node;
    key = next;
    walked = `${walked}.${next}`;
    node = entry[1];
  }
  if (!isLookValue(node)) {
    const example = node instanceof Object ? Object.keys(node)[0] : undefined;
    throw new Error(
      `The look path ${path} names an object. Give the path of a value in it, such as ${path}.${example ?? '<key>'}.`,
    );
  }
  return { parent, key, old: node };
}

export function lookValueAt(path: string): LookValue {
  return locate(path).old;
}

function plan(path: string, value: LookValue): PlannedChange {
  const { parent, key, old } = locate(path);
  const converted = convert(path, old, value);
  return {
    parent,
    key,
    old,
    value: converted,
    change: { path, before: JSON.stringify(old), after: JSON.stringify(converted) },
  };
}

/** Checks the changes of a look, and changes no value. */
export function checkLook(changes: LookChanges): LookChange[] {
  return [...changes].map(([path, value]) => plan(path, value).change);
}

/**
 * Changes the values of the look paths in {@link LOOK_ROOTS}. It checks each change first, so a
 * refused change changes no value. A list changes in place, so that a module that keeps the list
 * sees the new items.
 */
export function applyLook(changes: LookChanges): LookChange[] {
  const planned = [...changes].map(([path, value]) => plan(path, value));
  for (const { parent, key, old, value } of planned) {
    if (isList(old) && isList(value)) {
      // SAFETY: the roots are plain objects and lists, and `as const` makes them read-only only
      // for the type check.
      (old as LookValue[]).splice(0, old.length, ...value);
    } else if (parent) {
      Reflect.set(parent, key, value);
    }
  }
  return planned.map((item) => item.change);
}

/**
 * Gives the sorted, unique seat indices of `Score.seats` for a comma-separated list of seat
 * indices and species, such as `panda,0`.
 */
export function soloSeats(text: string, players: readonly PlayerPlace[]): number[] {
  const seats = new Set<number>();
  for (const item of text.split(',').map((part) => part.trim())) {
    const of = players.filter((p) =>
      /^\d+$/.test(item) ? p.cast.seatIndex === Number(item) : p.cast.species === item,
    );
    if (of.length === 0) {
      const kind = /^\d+$/.test(item)
        ? 'The seat has no player.'
        : isSpeciesId(item)
          ? 'No player of the layout has this species.'
          : `The species are ${SPECIES_IDS.join(', ')}.`;
      throw new Error(`The solo "${item}" names no seat of the layout. ${kind}`);
    }
    for (const p of of) {
      seats.add(p.cast.seatIndex);
    }
  }
  return [...seats].toSorted((a, b) => a - b);
}

import type { BodyName } from './body.ts';
import type { Body } from './body-format.ts';
import { BODY_BADGER } from './bodies/badger.ts';
import { BODY_BEAR } from './bodies/bear.ts';
import { BODY_BEAVER } from './bodies/beaver.ts';
import { BODY_CAT } from './bodies/cat.ts';
import { BODY_DEER } from './bodies/deer.ts';
import { BODY_DOG } from './bodies/dog.ts';
import { BODY_ELEPHANT } from './bodies/elephant.ts';
import { BODY_FOX } from './bodies/fox.ts';
import { BODY_HIPPO } from './bodies/hippo.ts';
import { BODY_MANNEQUIN } from './bodies/mannequin.ts';
import { BODY_MONKEY } from './bodies/monkey.ts';
import { BODY_MOUSE } from './bodies/mouse.ts';
import { BODY_PANDA } from './bodies/panda.ts';
import { BODY_PENGUIN } from './bodies/penguin.ts';
import { BODY_PIG } from './bodies/pig.ts';
import { BODY_POLAR_BEAR } from './bodies/polar-bear.ts';
import { BODY_RABBIT } from './bodies/rabbit.ts';
import { BODY_RHINO } from './bodies/rhino.ts';
import { BODY_WOLF } from './bodies/wolf.ts';
import { BODY_BADGER_UVS } from './bodies/badger-uvs.ts';
import { BODY_BEAR_UVS } from './bodies/bear-uvs.ts';
import { BODY_BEAVER_UVS } from './bodies/beaver-uvs.ts';
import { BODY_CAT_UVS } from './bodies/cat-uvs.ts';
import { BODY_DEER_UVS } from './bodies/deer-uvs.ts';
import { BODY_DOG_UVS } from './bodies/dog-uvs.ts';
import { BODY_ELEPHANT_UVS } from './bodies/elephant-uvs.ts';
import { BODY_FOX_UVS } from './bodies/fox-uvs.ts';
import { BODY_HIPPO_UVS } from './bodies/hippo-uvs.ts';
import { BODY_MONKEY_UVS } from './bodies/monkey-uvs.ts';
import { BODY_MOUSE_UVS } from './bodies/mouse-uvs.ts';
import { BODY_PANDA_UVS } from './bodies/panda-uvs.ts';
import { BODY_PENGUIN_UVS } from './bodies/penguin-uvs.ts';
import { BODY_PIG_UVS } from './bodies/pig-uvs.ts';
import { BODY_POLAR_BEAR_UVS } from './bodies/polar-bear-uvs.ts';
import { BODY_RABBIT_UVS } from './bodies/rabbit-uvs.ts';
import { BODY_RHINO_UVS } from './bodies/rhino-uvs.ts';
import { BODY_WOLF_UVS } from './bodies/wolf-uvs.ts';

/**
 * All bodies for Node tools and tests (design 4.4, 7.2). Browser builds replace this module with
 * empty records (`BROWSER_BODIES` of `apps/web/vite.config.ts`) and load bodies on demand.
 */
export const BODIES: Readonly<Partial<Record<BodyName, Body>>> = {
  badger: BODY_BADGER,
  bear: BODY_BEAR,
  beaver: BODY_BEAVER,
  cat: BODY_CAT,
  deer: BODY_DEER,
  dog: BODY_DOG,
  elephant: BODY_ELEPHANT,
  fox: BODY_FOX,
  hippo: BODY_HIPPO,
  mannequin: BODY_MANNEQUIN,
  monkey: BODY_MONKEY,
  mouse: BODY_MOUSE,
  panda: BODY_PANDA,
  penguin: BODY_PENGUIN,
  pig: BODY_PIG,
  rhino: BODY_RHINO,
  'polar-bear': BODY_POLAR_BEAR,
  rabbit: BODY_RABBIT,
  wolf: BODY_WOLF,
} satisfies Readonly<Record<BodyName, Body>>;

/**
 * Packed texture points for Node tools and tests (design 4.5, 7.2). It is empty in browser builds,
 * which load them through `loadBodyUvs()`.
 */
export const BODY_UVS: Readonly<Partial<Record<BodyName, string>>> = {
  badger: BODY_BADGER_UVS,
  bear: BODY_BEAR_UVS,
  beaver: BODY_BEAVER_UVS,
  cat: BODY_CAT_UVS,
  deer: BODY_DEER_UVS,
  dog: BODY_DOG_UVS,
  elephant: BODY_ELEPHANT_UVS,
  fox: BODY_FOX_UVS,
  hippo: BODY_HIPPO_UVS,
  monkey: BODY_MONKEY_UVS,
  mouse: BODY_MOUSE_UVS,
  panda: BODY_PANDA_UVS,
  penguin: BODY_PENGUIN_UVS,
  pig: BODY_PIG_UVS,
  'polar-bear': BODY_POLAR_BEAR_UVS,
  rabbit: BODY_RABBIT_UVS,
  rhino: BODY_RHINO_UVS,
  wolf: BODY_WOLF_UVS,
};

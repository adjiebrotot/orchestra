import { CONDUCTOR, speciesOf } from '@pawchestra/core/models/cast.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import { addBody, hasBody, isBodyName } from '@pawchestra/core/models/body.ts';
import type { BodyName } from '@pawchestra/core/models/body.ts';
import type { Body } from '@pawchestra/core/models/body-format.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Score } from '@pawchestra/core/score/types.ts';

/** Each body is a chunk of its own, so the first download holds no body (design 7.2). */
const BODY_LOADS = {
  badger: async () => (await import('@pawchestra/core/models/bodies/badger.ts')).BODY_BADGER,
  bear: async () => (await import('@pawchestra/core/models/bodies/bear.ts')).BODY_BEAR,
  beaver: async () => (await import('@pawchestra/core/models/bodies/beaver.ts')).BODY_BEAVER,
  cat: async () => (await import('@pawchestra/core/models/bodies/cat.ts')).BODY_CAT,
  deer: async () => (await import('@pawchestra/core/models/bodies/deer.ts')).BODY_DEER,
  dog: async () => (await import('@pawchestra/core/models/bodies/dog.ts')).BODY_DOG,
  elephant: async () => (await import('@pawchestra/core/models/bodies/elephant.ts')).BODY_ELEPHANT,
  fox: async () => (await import('@pawchestra/core/models/bodies/fox.ts')).BODY_FOX,
  hippo: async () => (await import('@pawchestra/core/models/bodies/hippo.ts')).BODY_HIPPO,
  mannequin: async () =>
    (await import('@pawchestra/core/models/bodies/mannequin.ts')).BODY_MANNEQUIN,
  monkey: async () => (await import('@pawchestra/core/models/bodies/monkey.ts')).BODY_MONKEY,
  mouse: async () => (await import('@pawchestra/core/models/bodies/mouse.ts')).BODY_MOUSE,
  panda: async () => (await import('@pawchestra/core/models/bodies/panda.ts')).BODY_PANDA,
  penguin: async () => (await import('@pawchestra/core/models/bodies/penguin.ts')).BODY_PENGUIN,
  pig: async () => (await import('@pawchestra/core/models/bodies/pig.ts')).BODY_PIG,
  'polar-bear': async () =>
    (await import('@pawchestra/core/models/bodies/polar-bear.ts')).BODY_POLAR_BEAR,
  rabbit: async () => (await import('@pawchestra/core/models/bodies/rabbit.ts')).BODY_RABBIT,
  rhino: async () => (await import('@pawchestra/core/models/bodies/rhino.ts')).BODY_RHINO,
  wolf: async () => (await import('@pawchestra/core/models/bodies/wolf.ts')).BODY_WOLF,
} as const satisfies Readonly<Record<BodyName, () => Promise<Body>>>;

const ALL_BODIES: readonly BodyName[] = Object.keys(BODY_LOADS).filter(isBodyName);

/** Loads each missing body module one time (design 7.2). */
export async function loadBodies(names: readonly BodyName[] = ALL_BODIES): Promise<void> {
  const loads = names
    .filter((name) => !hasBody(name))
    .map(async (name) => {
      addBody(name, await BODY_LOADS[name]());
    });
  await Promise.all(loads);
}

/** With `noPig` (the setting "No pig", design 2.8), no player is a pig. */
export function castBodies(score: Score, noPig = false): BodyName[] {
  const names = new Set<BodyName>([SPECIES[CONDUCTOR.species].body]);
  for (const seat of score.seats) {
    if (seat.section !== 'sound-only' && seat.playerCount > 0) {
      names.add(SPECIES[speciesOf(seat.section, seat.indexInSection, noPig)].body);
    }
  }
  return [...names];
}

/** Loads the missing bodies of a score as one build step (design 7.2). */
export function* castBodiesSteps(score: Score, noPig = false): Steps<void> {
  const missing = castBodies(score, noPig).filter((name) => !hasBody(name));
  if (missing.length > 0) {
    yield loadBodies(missing);
  }
}

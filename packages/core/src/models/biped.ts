import type { Stance } from './body-frame.ts';
import type { Vec3 } from './tuples.ts';
import type { MeshBuilder } from './mesh.ts';
import type { BoneName } from './rig.ts';
import type { SpeciesParams } from './species.ts';
import type { Steps } from '../score/steps.ts';
import { buildBody, buildBodySteps } from './body.ts';

export type BodyBoneName = Exclude<
  BoneName,
  'instrument' | 'bow' | 'malletL' | 'malletR' | 'baton' | 'slide'
>;

export interface BodyBones {
  readonly positions: Readonly<Record<BodyBoneName, Vec3>>;
  /** In meters (design 4.5, body proportions). */
  readonly headHeight: number;
  readonly headCenter: Vec3;
  /** At the front of the lips or the beak (`Body.mouth`, design 4.4, 4.6). */
  readonly mouth: Vec3;
  /** On the floor under the middle of the body. */
  readonly floor: Vec3;
  readonly palmL: Vec3;
  readonly palmR: Vec3;
  /** Middle of the left finger block, on its `fingers` bone. */
  readonly fingerBlockL: Vec3;
}

/**
 * Builds the body in its bind pose, facing -z with the left side at -x and the floor at y = 0
 * (design 4.4).
 */
export function buildBiped(
  builder: MeshBuilder,
  species: SpeciesParams,
  stance: Stance,
): BodyBones {
  return buildBody(builder, species.body, stance.kind === 'standing', species.palette);
}

/** Builds the body in steps (design 7.2). */
export function buildBipedSteps(
  builder: MeshBuilder,
  species: SpeciesParams,
  stance: Stance,
): Steps<BodyBones> {
  return buildBodySteps(builder, species.body, stance.kind === 'standing', species.palette);
}

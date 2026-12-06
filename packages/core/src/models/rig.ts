import type { Vec3 } from './tuples.ts';

/** The bones of every player skeleton, in pose rotation order (design 4.7, 5.1). */
export const BONE_NAMES = [
  'root',
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  'eyeL',
  'eyeR',
  'earL',
  'earR',
  'tail1',
  'tail2',
  'trunk1',
  'trunk2',
  'trunk3',
  'shoulderL',
  'upperArmL',
  'forearmL',
  'handL',
  'fingersL',
  'shoulderR',
  'upperArmR',
  'forearmR',
  'handR',
  'fingersR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
  'instrument',
  'bow',
  'malletL',
  'malletR',
  'baton',
  'slide',
] as const;

export type BoneName = (typeof BONE_NAMES)[number];

/** Design 4.7. */
export type InstrumentParent = 'chest' | 'root';

export function boneIndex(name: BoneName): number {
  return BONE_NAMES.indexOf(name);
}

const BONE_PARENTS = {
  root: null,
  hips: 'root',
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  jaw: 'head',
  eyeL: 'head',
  eyeR: 'head',
  earL: 'head',
  earR: 'head',
  tail1: 'hips',
  tail2: 'tail1',
  trunk1: 'head',
  trunk2: 'trunk1',
  trunk3: 'trunk2',
  shoulderL: 'chest',
  upperArmL: 'shoulderL',
  forearmL: 'upperArmL',
  handL: 'forearmL',
  fingersL: 'handL',
  shoulderR: 'chest',
  upperArmR: 'shoulderR',
  forearmR: 'upperArmR',
  handR: 'forearmR',
  fingersR: 'handR',
  thighL: 'hips',
  shinL: 'thighL',
  footL: 'shinL',
  thighR: 'hips',
  shinR: 'thighR',
  footR: 'shinR',
  bow: 'handR',
  malletL: 'handL',
  malletR: 'handR',
  baton: 'handR',
  slide: 'instrument',
} as const satisfies Readonly<Record<Exclude<BoneName, 'instrument'>, BoneName | null>>;

/** Bind-pose skeleton in {@link BONE_NAMES} order; all bones have identity bind rotation. */
export interface Skeleton {
  readonly positions: readonly Vec3[];
  /** Parent index, or -1 for the root. */
  readonly parents: readonly number[];
}

export function makeSkeleton(
  positions: Readonly<Record<BoneName, Vec3>>,
  instrumentParent: InstrumentParent,
): Skeleton {
  return {
    positions: BONE_NAMES.map((name) => positions[name]),
    parents: BONE_NAMES.map((name) => {
      const parent = name === 'instrument' ? instrumentParent : BONE_PARENTS[name];
      return parent === null ? -1 : boneIndex(parent);
    }),
  };
}

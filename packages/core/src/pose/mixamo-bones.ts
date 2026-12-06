import type { BoneName } from '../models/rig.ts';

/**
 * The bone of the player that each bone of a Mixamo skeleton drives, or `null` for a bone that
 * drives none (design 4.4, 4.7). The names have no `mixamorig:` prefix, and the left side of
 * Mixamo is the left side of the character, as the `L` bones of the player.
 *
 * - **Trunk.** Of several bones that drive one bone, the last bone of the chain gives the world
 *   turn ({@link mixamoDrivers}), so `spine` takes `Spine1`, which holds the bend of `Spine`.
 * - **Forearm roll.** Mixamo has no twist bone, and the hand turns with the roll of the forearm.
 *   The player hand takes the world turn of the hand, so the roll reaches the twist bone of the
 *   body (`TWIST_SHARE` of `models/body-rig.ts`).
 */
export const MIXAMO_BONES = {
  Hips: 'hips',
  Spine: 'spine',
  Spine1: 'spine',
  Spine2: 'chest',
  Neck: 'neck',
  Head: 'head',
  HeadTop_End: null,
  LeftShoulder: 'shoulderL',
  LeftArm: 'upperArmL',
  LeftForeArm: 'forearmL',
  LeftHand: 'handL',
  LeftHandThumb1: null,
  LeftHandThumb2: null,
  LeftHandThumb3: null,
  LeftHandThumb4: null,
  LeftHandIndex1: 'fingersL',
  LeftHandIndex2: 'fingersL',
  LeftHandIndex3: 'fingersL',
  LeftHandIndex4: null,
  LeftHandMiddle1: 'fingersL',
  LeftHandMiddle2: 'fingersL',
  LeftHandMiddle3: 'fingersL',
  LeftHandMiddle4: null,
  LeftHandRing1: 'fingersL',
  LeftHandRing2: 'fingersL',
  LeftHandRing3: 'fingersL',
  LeftHandRing4: null,
  LeftHandPinky1: 'fingersL',
  LeftHandPinky2: 'fingersL',
  LeftHandPinky3: 'fingersL',
  LeftHandPinky4: null,
  RightShoulder: 'shoulderR',
  RightArm: 'upperArmR',
  RightForeArm: 'forearmR',
  RightHand: 'handR',
  RightHandThumb1: null,
  RightHandThumb2: null,
  RightHandThumb3: null,
  RightHandThumb4: null,
  RightHandIndex1: 'fingersR',
  RightHandIndex2: 'fingersR',
  RightHandIndex3: 'fingersR',
  RightHandIndex4: null,
  RightHandMiddle1: 'fingersR',
  RightHandMiddle2: 'fingersR',
  RightHandMiddle3: 'fingersR',
  RightHandMiddle4: null,
  RightHandRing1: 'fingersR',
  RightHandRing2: 'fingersR',
  RightHandRing3: 'fingersR',
  RightHandRing4: null,
  RightHandPinky1: 'fingersR',
  RightHandPinky2: 'fingersR',
  RightHandPinky3: 'fingersR',
  RightHandPinky4: null,
  LeftUpLeg: 'thighL',
  LeftLeg: 'shinL',
  LeftFoot: 'footL',
  LeftToeBase: null,
  LeftToe_End: null,
  RightUpLeg: 'thighR',
  RightLeg: 'shinR',
  RightFoot: 'footR',
  RightToeBase: null,
  RightToe_End: null,
} as const satisfies Readonly<Record<string, BoneName | null>>;

type MixamoBone = keyof typeof MIXAMO_BONES;

/** `name` has no prefix. */
export function isMixamoBone(name: string): name is MixamoBone {
  return Object.hasOwn(MIXAMO_BONES, name);
}

/**
 * Gives the last source bone index in `names` that maps to each player bone in
 * {@link MIXAMO_BONES}. `names` must list each parent before its children. The fingers take a curl
 * in place of a turn, so they get no driver.
 */
export function mixamoDrivers(names: readonly string[]): Map<BoneName, number> {
  const drivers = new Map<BoneName, number>();
  for (const [i, name] of names.entries()) {
    const bone = isMixamoBone(name) ? MIXAMO_BONES[name] : null;
    if (bone && bone !== 'fingersL' && bone !== 'fingersR') {
      drivers.set(bone, i);
    }
  }
  return drivers;
}

import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

import type { MeshData } from '../models/mesh.ts';
import type { PlayerModel } from '../models/player.ts';
import { BONE_NAMES, boneIndex } from '../models/rig.ts';
import type { BoneName, Skeleton } from '../models/rig.ts';
import type { SourceClip, SourceFile, SourceTrack } from '../models/source-clips.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import {
  clearArms,
  clearFrames,
  clipBody,
  frontShare,
  hangShare,
  meetPaws,
  meetShare,
  restArm,
} from './clip-fit.ts';
import type { ClipBody, PawMeets, RestArm } from './clip-fit.ts';
import { chainFrames, createFrame, posePoint } from './frames.ts';
import { MIXAMO_BONES, isMixamoBone, mixamoDrivers } from './mixamo-bones.ts';

/** The frames for each second of a retargeted clip. Mixamo gives its clips at 30 frames. */
const CLIP_RATE = 30;

/**
 * The height of an adult in head heights, the canon of figure drawing. The source skeleton has no
 * chin, so its head height `H` is its height over this number.
 */
const HUMAN_HEADS = 7.5;

/**
 * The share of the mean bend of the four long fingers, over their three joints, that the
 * `fingers` block of the player turns. A fist bends each finger by about 230° over its joints,
 * and the block then turns about 90°, as a closed paw does.
 */
const FINGER_CURL_SHARE = 0.4;

const CURL_RANGE = [-20 * MathUtils.DEG2RAD, 100 * MathUtils.DEG2RAD] as const;

/**
 * The bones that keep their bind form at the rest pose of the source: both rest poses stand
 * upright with the head forward and the feet flat, so the trunk of each animal keeps its own lean.
 */
const OWN_FORM: ReadonlySet<BoneName> = new Set([
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'footL',
  'footR',
]);

const LIMB_CHILD: ReadonlyMap<BoneName, BoneName> = new Map([
  ['shoulderL', 'upperArmL'],
  ['upperArmL', 'forearmL'],
  ['forearmL', 'handL'],
  ['handL', 'fingersL'],
  ['shoulderR', 'upperArmR'],
  ['upperArmR', 'forearmR'],
  ['forearmR', 'handR'],
  ['handR', 'fingersR'],
  ['thighL', 'shinL'],
  ['shinL', 'footL'],
  ['thighR', 'shinR'],
  ['shinR', 'footR'],
]);

const SOLE_BONES = [
  'LeftFoot',
  'LeftToeBase',
  'LeftToe_End',
  'RightFoot',
  'RightToeBase',
  'RightToe_End',
];

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;

/** One point of a sole in the bind pose, in the model axes, with its foot bone index. */
interface SolePoint {
  readonly bone: number;
  readonly point: Vec3;
}

interface ClipTarget {
  readonly skeleton: Skeleton;
  /** In meters. */
  readonly headHeight: number;
  readonly soles: readonly SolePoint[];
  readonly restArms: { readonly L: RestArm; readonly R: RestArm };
  readonly body: ClipBody;
}

/**
 * A clip on the skeleton of a player (design 4.4, 5.1): plain data that the clip layer reads with
 * no state (`clipPoseAt()` of `pose/clip-pose.ts`).
 */
export interface PlayerClip {
  readonly name: string;
  /** The frames for each second. */
  readonly rate: number;
  /** The first frame is at 0 s, and the last is at the end of the clip. */
  readonly frames: number;
  /**
   * One quaternion (x, y, z, w) for each bone of `BONE_NAMES` in each frame, relative to the
   * parent bone, as `AnimalPose.rotations`: `frames × BONE_NAMES.length × 4` numbers.
   */
  readonly rotations: Float32Array;
  /** The offset of the root bone in each frame, in meters, in the model axes: `frames × 3`. */
  readonly rootOffsets: Float32Array;
  /**
   * The depth of the lowest sole under the floor in each frame, in head heights, before the floor
   * rule: the depth that a move of the hips in `H` alone gives. Positive is under the floor.
   */
  readonly floorDepths: Float32Array;
}

function solePoints(mesh: MeshData): SolePoint[] {
  const points: SolePoint[] = [];
  for (const bone of [boneIndex('footL'), boneIndex('footR')]) {
    const corners: Vec3[] = [];
    for (let c = 0; c < mesh.bones.length; c++) {
      if (mesh.bones[c] === bone) {
        corners.push([
          mesh.positions[c * 3] ?? 0,
          mesh.positions[c * 3 + 1] ?? 0,
          mesh.positions[c * 3 + 2] ?? 0,
        ]);
      }
    }
    const lowest = Math.min(...corners.map((p) => p[1]));
    const low = corners.filter((p) => p[1] < lowest + 0.01);
    const extremes = [
      (p: Vec3) => p[2],
      (p: Vec3) => -p[2],
      (p: Vec3) => p[0],
      (p: Vec3) => -p[0],
    ].map((key) => low.reduce((best, p) => (key(p) < key(best) ? p : best), low[0] ?? [0, 0, 0]));
    for (const point of new Set(extremes)) {
      points.push({ bone, point });
    }
  }
  return points;
}

/** Makes the target of a clip from a standing player model, one time for each body (design 4.4). */
export function clipTarget(model: PlayerModel): ClipTarget {
  return {
    skeleton: model.skeleton,
    headHeight: model.body.headHeight,
    soles: solePoints(model.mesh),
    restArms: { L: restArm(model, 'L'), R: restArm(model, 'R') },
    body: clipBody(model),
  };
}

function legLength(joints: readonly (Vector3 | undefined)[]): number {
  const [hip, knee, ankle] = joints;
  return hip && knee && ankle ? hip.distanceTo(knee) + knee.distanceTo(ankle) : 0;
}

const keyA = new Quaternion();
const keyB = new Quaternion();

function sampleTrack(track: SourceTrack, time: number, out: number[]): void {
  const { times, values } = track;
  const size = track.path === 'rotation' ? 4 : 3;
  let hi = 0;
  while (hi < times.length && (times[hi] ?? 0) <= time) {
    hi++;
  }
  const lo = Math.max(0, hi - 1);
  const next = Math.min(hi, times.length - 1);
  const span = (times[next] ?? 0) - (times[lo] ?? 0);
  const t = track.step || span <= 0 ? 0 : (time - (times[lo] ?? 0)) / span;
  if (size === 4) {
    keyA.fromArray(values, lo * 4);
    keyB.fromArray(values, next * 4);
    keyA.slerp(keyB, t).toArray(out);
    return;
  }
  for (let k = 0; k < 3; k++) {
    const a = values[lo * 3 + k] ?? 0;
    out[k] = a + ((values[next * 3 + k] ?? 0) - a) * t;
  }
}

/** The world turns and places of a source skeleton at one time. */
interface SourcePose {
  readonly rotations: readonly Quaternion[];
  readonly positions: readonly Vector3[];
}

function sourcePose(file: SourceFile, clip: SourceClip | null, time: number): SourcePose {
  const { skeleton } = file;
  const n = skeleton.names.length;
  const t = skeleton.translations.map((v) => [...v]);
  const r = skeleton.rotations.map((q) => [...q]);
  for (const track of clip?.tracks ?? []) {
    sampleTrack(track, time, (track.path === 'rotation' ? r : t)[track.bone] ?? []);
  }

  const base = new Matrix4().fromArray(skeleton.base);
  const worlds: Matrix4[] = [];
  const rotations: Quaternion[] = [];
  const positions: Vector3[] = [];
  const scale = new Vector3();
  for (let i = 0; i < n; i++) {
    const [tx = 0, ty = 0, tz = 0] = t[i] ?? [];
    const [qx = 0, qy = 0, qz = 0, qw = 1] = r[i] ?? [];
    const local = new Matrix4().compose(
      new Vector3(tx, ty, tz),
      new Quaternion(qx, qy, qz, qw).normalize(),
      new Vector3(1, 1, 1),
    );
    const parent = worlds[skeleton.parents[i] ?? -1] ?? base;
    const world = parent.clone().multiply(local);
    worlds.push(world);
    const position = new Vector3();
    const rotation = new Quaternion();
    world.decompose(position, rotation, scale);
    rotations.push(rotation);
    positions.push(position);
  }
  return { rotations, positions };
}

interface SourceAxes {
  /** The turn from the axes of the source to the model axes. */
  readonly turn: Quaternion;
  /** The unit up direction of the source, in its own axes. */
  readonly up: Vector3;
}

/**
 * Gives the turn from the axes of a source file to the model axes: the left side of the source
 * goes to -x, its up to +y, and its front to -z (design 4.4).
 */
function sourceAxes(names: readonly string[], rest: SourcePose): SourceAxes {
  const at = (name: string): Vector3 | undefined => rest.positions[names.indexOf(name)];
  const hips = at('Hips');
  const top = at('Head') ?? at('Neck') ?? at('Spine2');
  const left = at('LeftUpLeg') ?? at('LeftArm');
  const right = at('RightUpLeg') ?? at('RightArm');
  if (!hips || !top || !left || !right) {
    throw new Error('The source skeleton has no hips, head, or left and right legs.');
  }

  // The line from the hips to the head leans forward a little (0.9° in the test mannequin), and
  // the floor rule read the forward move of a walk along it as a rise. The axis of the file
  // nearest to the line is the true vertical.
  const lean = top.clone().sub(hips);
  const axis = [Math.abs(lean.x), Math.abs(lean.y), Math.abs(lean.z)];
  const k = axis.indexOf(Math.max(...axis));
  const up = new Vector3().setComponent(k, Math.sign(lean.getComponent(k)));
  const side = left.clone().sub(right);
  side.sub(up.clone().multiplyScalar(side.dot(up))).normalize();
  const front = side.clone().cross(up);
  const from = new Matrix4().makeBasis(side, up, front);
  const to = new Matrix4().makeBasis(
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, 0, -1),
  );
  const turn = new Quaternion().setFromRotationMatrix(to.multiply(from.transpose()));
  return { turn, up };
}

/**
 * Gives the unit direction of a limb bone of the source in its rest pose, in the model axes, or
 * `null` for a bone that keeps its bind form or has no child.
 */
function restDirection(
  bone: BoneName,
  source: number,
  names: readonly string[],
  parents: readonly number[],
  rest: SourcePose,
  axes: Quaternion,
): Vector3 | null {
  const child = LIMB_CHILD.get(bone);
  if (OWN_FORM.has(bone) || !child) {
    return null;
  }

  const mean = new Vector3();
  let count = 0;
  for (const [i, name] of names.entries()) {
    if (parents[i] === source && isMixamoBone(name) && MIXAMO_BONES[name] === child) {
      mean.add(rest.positions[i] ?? new Vector3());
      count++;
    }
  }
  if (count === 0) {
    return null;
  }
  return mean
    .divideScalar(count)
    .sub(rest.positions[source] ?? new Vector3())
    .normalize()
    .applyQuaternion(axes);
}

/**
 * Gives the turn of a limb bone from its bind pose to the rest pose of the source. The hanging arm
 * of the player goes to the T-pose of the source, with the palm down, as in the T-pose.
 */
function restTurn(bone: BoneName, target: ClipTarget, sourceDir: Vector3 | null): Quaternion {
  const child = LIMB_CHILD.get(bone);
  if (!sourceDir || !child) {
    return new Quaternion();
  }
  const positions = target.skeleton.positions;
  const ownDir = new Vector3(...(positions[boneIndex(child)] ?? [0, 0, 0]))
    .sub(new Vector3(...(positions[boneIndex(bone)] ?? [0, 0, 0])))
    .normalize();
  return new Quaternion().setFromUnitVectors(ownDir, sourceDir);
}

const HANG_BONES = [
  { bone: 'upperArmL', side: 'L', part: 'upper' },
  { bone: 'forearmL', side: 'L', part: 'forearm' },
  { bone: 'handL', side: 'L', part: 'hand' },
  { bone: 'upperArmR', side: 'R', part: 'upper' },
  { bone: 'forearmR', side: 'R', part: 'forearm' },
  { bone: 'handR', side: 'R', part: 'hand' },
] as const satisfies readonly {
  readonly bone: BoneName;
  readonly side: 'L' | 'R';
  readonly part: keyof RestArm;
}[];

/**
 * Gives the turn from the bind pose to the rest arm of the body, after the turn back from a
 * straight-down hanging source arm to its rest pose. A source arm that hangs thus gives the rest
 * arm of the body, and a small move of the source arm moves the rest arm.
 */
function hangTurn(rest: Quat, sourceDir: Vector3): Quaternion {
  const toHang = new Quaternion().setFromUnitVectors(sourceDir, new Vector3(0, -1, 0));
  return toHang.invert().multiply(new Quaternion(...rest));
}

/**
 * Gives the unit normal of the palm in the rest pose, from the knuckles (facing down in the
 * T-pose). The index finger lies on the side of the thumb, so the line from the index to the
 * little finger and the line of the hand give the side of the palm.
 */
function palmNormal(side: 'Left' | 'Right', names: readonly string[], rest: SourcePose): Vector3 {
  const at = (name: string): Vector3 | undefined => rest.positions[names.indexOf(`${side}${name}`)];
  const wrist = at('Hand');
  const index = at('HandIndex1');
  const little = at('HandPinky1');
  const middle = at('HandMiddle1');
  if (!wrist || !index || !little || !middle) {
    return new Vector3();
  }
  const along = middle.clone().sub(wrist);
  const across = little.clone().sub(index);
  return side === 'Left' ? across.cross(along).normalize() : along.cross(across).normalize();
}

/** Gives the curl of the fingers toward the palm, in radians. */
function fingerCurl(
  side: 'Left' | 'Right',
  names: readonly string[],
  parents: readonly number[],
  rest: SourcePose,
  pose: SourcePose,
): number {
  const palm = palmNormal(side, names, rest);
  const delta = (i: number): Quaternion =>
    (pose.rotations[i] ?? new Quaternion())
      .clone()
      .multiply((rest.rotations[i] ?? new Quaternion()).clone().invert());
  let total = 0;
  let fingers = 0;
  for (const finger of FINGERS) {
    let bend = 0;
    let joints = 0;
    for (let k = 1; k <= 3; k++) {
      const i = names.indexOf(`${side}Hand${finger}${k}`);
      const end = names.indexOf(`${side}Hand${finger}${k + 1}`);
      const parent = parents[i] ?? -1;
      if (i < 0 || end < 0 || parent < 0) {
        continue;
      }
      const along = (rest.positions[end] ?? new Vector3())
        .clone()
        .sub(rest.positions[i] ?? new Vector3())
        .normalize();
      const turned = along.clone().applyQuaternion(delta(parent).invert().multiply(delta(i)));
      bend += Math.atan2(turned.dot(palm), turned.dot(along));
      joints++;
    }
    if (joints > 0) {
      total += bend;
      fingers++;
    }
  }
  const curl = fingers > 0 ? (total / fingers) * FINGER_CURL_SHARE : 0;
  return MathUtils.clamp(curl, CURL_RANGE[0], CURL_RANGE[1]);
}

/**
 * Retargets a Mixamo clip onto a player skeleton at {@link CLIP_RATE} frames for each second
 * (design 4.4, 5.2). The rolls of the source bones do not matter, because each step reads world
 * turns.
 */
export function retargetClip(file: SourceFile, clip: SourceClip, target: ClipTarget): PlayerClip {
  const { names, parents } = file.skeleton;
  const rest = sourcePose(file, null, 0);
  const { turn: axes, up } = sourceAxes(names, rest);
  const axesInverse = axes.clone().invert();
  const height = (p: Vector3 | undefined): number => (p ? p.dot(up) : Infinity);
  const soleBones = SOLE_BONES.map((name) => names.indexOf(name)).filter((i) => i >= 0);
  const lowest = (pose: SourcePose): number =>
    soleBones.length > 0 ? Math.min(...soleBones.map((i) => height(pose.positions[i]))) : 0;
  const soleRest = lowest(rest);
  const top = Math.max(...rest.positions.map((p) => p.dot(up)));
  const scale = target.headHeight / ((top - soleRest) / HUMAN_HEADS);
  const hips = names.indexOf('Hips');
  const sourceLeg = legLength(
    ['LeftUpLeg', 'LeftLeg', 'LeftFoot'].map((n) => rest.positions[names.indexOf(n)]),
  );
  const ownLeg = legLength(
    (['thighL', 'shinL', 'footL'] as const).map((bone) => {
      const at = target.skeleton.positions[boneIndex(bone)];
      return at ? new Vector3(...at) : undefined;
    }),
  );
  const stride = sourceLeg > 0 && ownLeg > 0 ? ownLeg / sourceLeg : scale;

  const drivers = mixamoDrivers(names);
  const turns = new Map<number, Quaternion>();
  const sourceDirs = new Map<BoneName, Vector3>();
  for (const [bone, source] of drivers) {
    const sourceDir = restDirection(bone, source, names, parents, rest, axes);
    turns.set(boneIndex(bone), restTurn(bone, target, sourceDir));
    if (sourceDir) {
      sourceDirs.set(bone, sourceDir);
    }
  }
  const hangTurns = new Map<number, { readonly side: 'L' | 'R'; readonly turn: Quaternion }>();
  for (const { bone, side, part } of HANG_BONES) {
    const sourceDir = sourceDirs.get(bone);
    if (sourceDir) {
      hangTurns.set(boneIndex(bone), {
        side,
        turn: hangTurn(target.restArms[side][part], sourceDir),
      });
    }
  }
  const sourceArms = {
    L: [drivers.get('upperArmL'), drivers.get('handL')],
    R: [drivers.get('upperArmR'), drivers.get('handR')],
  } as const;
  const shares = { L: 0, R: 0 };
  const sourceChest = drivers.get('chest');
  const headSource = (top - soleRest) / HUMAN_HEADS;
  const meet: PawMeets = {
    L: { share: 0, distance: 0 },
    R: { share: 0, distance: 0 },
  };
  const front = { L: 0, R: 0 };
  const chestTurn = new Quaternion();
  const chestSide = new Vector3();
  const chestFront = new Vector3();
  const fingers = { L: boneIndex('fingersL'), R: boneIndex('fingersR') } as const;

  const count = BONE_NAMES.length;
  const frames = Math.max(1, Math.floor(clip.duration * CLIP_RATE + 1e-6) + 1);
  const rotations = new Float32Array(frames * count * 4);
  const rootOffsets = new Float32Array(frames * 3);
  const floorDepths = new Float32Array(frames);
  const worlds = BONE_NAMES.map(() => new Quaternion());
  const chain = BONE_NAMES.map(() => createFrame());
  const local = new Quaternion();
  const posed = new Vector3();
  const compensation = new Quaternion();
  const clearChain = clearFrames(target.skeleton);
  const bindLow = target.soles.length > 0 ? Math.min(...target.soles.map((s) => s.point[1])) : 0;

  for (let f = 0; f < frames; f++) {
    const time = Math.min(f / CLIP_RATE, clip.duration);
    const pose = sourcePose(file, clip, time);
    const out = rotations.subarray(f * count * 4, (f + 1) * count * 4);
    for (const side of ['L', 'R'] as const) {
      const [shoulder, wrist] = sourceArms[side];
      const from = pose.positions[shoulder ?? -1];
      const to = pose.positions[wrist ?? -1];
      shares[side] =
        from && to
          ? hangShare(from.clone().applyQuaternion(axes), to.clone().applyQuaternion(axes))
          : 0;
    }
    const chestAt = pose.positions[sourceChest ?? -1];
    chestTurn
      .copy(axes)
      .multiply(pose.rotations[sourceChest ?? -1] ?? local.identity())
      .multiply((rest.rotations[sourceChest ?? -1] ?? local.identity()).clone().invert())
      .multiply(axesInverse);
    chestSide.set(1, 0, 0).applyQuaternion(chestTurn);
    chestFront.set(0, 0, -1).applyQuaternion(chestTurn);
    for (const side of ['L', 'R'] as const) {
      const wrist = pose.positions[sourceArms[side][1] ?? -1];
      const offset = wrist && chestAt ? wrist.clone().sub(chestAt).applyQuaternion(axes) : null;
      meet[side].share = offset ? meetShare(offset.dot(chestSide) / headSource) : 0;
      meet[side].distance = offset ? offset.dot(chestSide) * scale : 0;
      front[side] = offset ? frontShare(offset.dot(chestFront) / headSource) : 0;
    }
    for (let i = 0; i < count; i++) {
      const parent = target.skeleton.parents[i] ?? -1;
      const parentWorld = worlds[parent];
      const world = worlds[i] ?? local;
      const source = drivers.get(BONE_NAMES[i] ?? 'root');
      if (source !== undefined) {
        compensation.copy(turns.get(i) ?? local.identity());
        const hang = hangTurns.get(i);
        if (hang && shares[hang.side] > 0) {
          compensation.slerp(hang.turn, shares[hang.side]);
        }
        // The world turn in the model axes: C D C^-1, then the rest compensation.
        world
          .copy(axes)
          .multiply(pose.rotations[source] ?? local)
          .multiply((rest.rotations[source] ?? local).clone().invert())
          .multiply(axesInverse)
          .multiply(compensation);
      } else if (i === fingers.L || i === fingers.R) {
        const side = i === fingers.L ? 'Left' : 'Right';
        const curl = fingerCurl(side, names, parents, rest, pose);
        // A positive curl closes the fingers of each side (`writeCurl()` of `pose/ik.ts`).
        local.setFromAxisAngle(new Vector3(0, 0, 1), side === 'Left' ? curl : -curl);
        world.copy(parentWorld ?? local).multiply(local);
      } else {
        world.copy(parentWorld ?? new Quaternion());
      }
      local
        .copy(parentWorld ?? new Quaternion())
        .invert()
        .multiply(world);
      local.toArray(out, i * 4);
    }
    meetPaws(target.skeleton, out, clearChain, meet);
    clearArms(target.body, target.skeleton, out, clearChain, front);

    // The hips move across the floor in leg lengths; a move in `H` slid the short feet of the
    // animals. The floor rule sets the height.
    const move = (pose.positions[hips] ?? new Vector3())
      .clone()
      .sub(rest.positions[hips] ?? new Vector3())
      .applyQuaternion(axes);
    move.set(move.x * stride, move.y * scale, move.z * stride);
    chainFrames(target.skeleton, out, chain, [move.x, 0, move.z]);
    let low = Infinity;
    for (const sole of target.soles) {
      const frame = chain[sole.bone];
      if (frame) {
        low = Math.min(
          low,
          posePoint(frame, target.skeleton.positions[sole.bone] ?? [0, 0, 0], sole.point, posed).y,
        );
      }
    }
    const lift = Number.isFinite(low)
      ? bindLow + Math.max(0, lowest(pose) - soleRest) * scale - low
      : 0;
    rootOffsets.set([move.x, lift, move.z], f * 3);
    floorDepths[f] = Number.isFinite(low) ? (bindLow - (low + move.y)) / target.headHeight : 0;
  }
  return { name: clip.name, rate: CLIP_RATE, frames, rotations, rootOffsets, floorDepths };
}

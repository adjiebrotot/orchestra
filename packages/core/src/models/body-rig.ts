import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

import type { BodyBoneName } from './biped.ts';
import { BONE_NAMES, boneIndex } from './rig.ts';
import type { Skeleton } from './rig.ts';
import {
  ARM_SEGMENTS,
  DIGITS,
  DIGIT_BONES,
  BODY_ARM_BONES,
  BODY_BONES,
  BODY_LEG_BONES,
  BODY_PARENTS,
  BODY_RAISES,
  BODY_TAIL_BONES,
  unpackBodyMesh,
} from './body-format.ts';
import type {
  Side,
  BodyArmBone,
  Body,
  BodyBone,
  BodyHeads,
  BodyMesh,
  BodyRaise,
  BodyStanding,
} from './body-format.ts';
import { toVec3 } from './tuples.ts';
import type { Quat, Vec3 } from './tuples.ts';
import { clamp01 } from '../math.ts';
import { X_AXIS } from '../pose/axes.ts';

/** The bone of the player that each bone of a body follows (design 4.4, 4.7). */
export const BODY_FOLLOWS = {
  root: 'root',
  hips: 'hips',
  spine: 'spine',
  spine1: 'spine',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  ear_L: 'earL',
  ear_R: 'earR',
  clavicle_L: 'shoulderL',
  upper_arm_L: 'upperArmL',
  forearm_L: 'forearmL',
  forearm_twist_L: 'forearmL',
  hand_L: 'handL',
  fingers_L: 'fingersL',
  clavicle_R: 'shoulderR',
  upper_arm_R: 'upperArmR',
  forearm_R: 'forearmR',
  forearm_twist_R: 'forearmR',
  hand_R: 'handR',
  fingers_R: 'fingersR',
  thigh_L: 'thighL',
  shin_L: 'shinL',
  foot_L: 'footL',
  toes_L: 'footL',
  thigh_R: 'thighR',
  shin_R: 'shinR',
  foot_R: 'footR',
  toes_R: 'footR',
  tail: 'tail1',
  eye_L: 'eyeL',
  eye_R: 'eyeR',
  tail_tip: 'tail2',
  jaw: 'jaw',
  upper_arm_seg0_L: 'upperArmL',
  upper_arm_seg1_L: 'upperArmL',
  upper_arm_seg2_L: 'upperArmL',
  upper_arm_seg3_L: 'upperArmL',
  forearm_seg0_L: 'forearmL',
  forearm_seg1_L: 'forearmL',
  forearm_seg2_L: 'forearmL',
  forearm_seg3_L: 'forearmL',
  elbow_L: 'upperArmL',
  wrist_L: 'forearmL',
  upper_arm_seg0_R: 'upperArmR',
  upper_arm_seg1_R: 'upperArmR',
  upper_arm_seg2_R: 'upperArmR',
  upper_arm_seg3_R: 'upperArmR',
  forearm_seg0_R: 'forearmR',
  forearm_seg1_R: 'forearmR',
  forearm_seg2_R: 'forearmR',
  forearm_seg3_R: 'forearmR',
  elbow_R: 'upperArmR',
  wrist_R: 'forearmR',
  digit1_L: 'fingersL',
  digit2_L: 'fingersL',
  digit3_L: 'fingersL',
  digit4_L: 'fingersL',
  digit5_L: 'fingersL',
  digit1_R: 'fingersR',
  digit2_R: 'fingersR',
  digit3_R: 'fingersR',
  digit4_R: 'fingersR',
  digit5_R: 'fingersR',
} as const satisfies Readonly<Record<BodyBone, BodyBoneName>>;

/**
 * The share of the twist of the paw that the forearm twist bone takes. Thus the skin of the
 * forearm does not twist as a candy wrapper.
 */
export const TWIST_SHARE = 0.5;

/**
 * The turn of a paw in the plane of its palm toward the forearm (design 4.4). The skin of a body
 * bends well up to about 50° at the wrist, so the turn brings the paw toward the forearm while
 * keeping the palm and the curl of the fingers. The right paw turns only toward the baton, because
 * a turn away from it takes the baton out of the paw.
 */
export const PAW_TURN = {
  /** In radians. The baton stays in the paw up to about 70°. */
  max: (70 * Math.PI) / 180,
  /**
   * The length of the part of the unit forearm in the plane of the palm, from 0 to 1, below which
   * the turn fades out: a forearm along the palm normal gives no direction in the plane.
   */
  fade: [0.2, 0.5],
  /**
   * In radians. From this angle, the turn fades out toward π, where the angle jumps from π to -π
   * and would otherwise flip the turn in one frame.
   */
  back: (150 * Math.PI) / 180,
} as const;

/** The arm bones of the player point down in the bind pose. */
const DOWN: Vec3 = [0, -1, 0];

/**
 * The palm of each hand of the player in the bind pose: inward, to the side to which the fingers
 * curl (`writeCurl()` of `pose/ik.ts`). The left side of the animal is -x.
 */
const PALMS: Readonly<Record<Side, Vec3>> = { L: [1, 0, 0], R: [-1, 0, 0] };

interface BodyArm {
  readonly side: Side;
  /** The indices of the arm bones in `BODY_BONES`. */
  readonly bones: Readonly<
    Record<'clavicle' | 'upper' | 'fore' | 'twist' | 'hand' | 'fingers', number>
  >;
  /** The indices of the driver bones in `BONE_NAMES`. */
  readonly drivers: Readonly<Record<'upper' | 'fore' | 'hand' | 'fingers', number>>;
  /** The unit direction from the shoulder to the elbow in the bind pose. */
  readonly upper: Vec3;
  /** The unit direction from the elbow to the wrist in the bind pose. */
  readonly fore: Vec3;
  /** The unit axis of the elbow in the bind pose: {@link Body.hinges}, or upper × fore. */
  readonly hinge: Vec3;
  /** The part of the way from the elbow to the wrist at the head of the twist bone. */
  readonly twistAt: number;
  /**
   * The rotation from the paw of the body in its bind pose to the paw of the player in its bind
   * pose.
   */
  readonly paw: Quat;
  /**
   * The unit axis around which the fingers curl toward the palm in the bind pose: paw axis × palm
   * normal.
   */
  readonly curl: Vec3;
  /** The direction of the upper arm in the axes of the chest in the pose of the sheet. */
  readonly sheet: Vec3;
  readonly segments: BodyArmSegments | null;
  /**
   * The indices in `BODY_BONES` and the bind heads from the thumb side, or `null` (`DIGIT_BONES` of
   * `models/body-format.ts`).
   */
  readonly digits: readonly { readonly index: number; readonly head: Vec3 }[] | null;
}

/**
 * The indices of the arm segments and helpers in `BODY_BONES` (`ARM_SEGMENT_BONES` of
 * `models/body-format.ts`).
 */
interface BodyArmSegments {
  /** From the shoulder out. */
  readonly upper: readonly number[];
  /** From the elbow out. */
  readonly fore: readonly number[];
  readonly elbow: number;
  readonly wrist: number;
}

/** A body ready to pose (design 4.4). */
export interface BodyRig {
  readonly body: Body;
  readonly mesh: BodyMesh;
  /**
   * The bind positions of the body bones of the player. Each arm hangs straight down from the
   * shoulder with the lengths of the body, as the pose code of section 5 needs.
   */
  readonly positions: Readonly<Record<BodyBoneName, Vec3>>;
  /** The index in `BONE_NAMES` that each body bone follows. */
  readonly follows: Uint8Array;
  readonly arms: Readonly<Record<Side, BodyArm>>;
}

export interface BodyPose {
  /**
   * 16 numbers for each bone, column by column, moving a point from the bind pose to the pose in
   * the model axes. The body bones come first, then the bones of `BONE_NAMES`.
   */
  readonly matrices: Float32Array;
  /**
   * The weight of each arm corrective shape, from 0 to 1: left arm down, right arm down, then
   * {@link BODY_RAISES} slots in the order of {@link Body.raises}.
   */
  readonly correctives: Float32Array;
}

/** The offsets and paw overrides of a pose of the player (design 5.1). */
interface BoneOffsets {
  /** In the model axes. */
  readonly root: Vec3;
  /** In the axes of its parent. */
  readonly instrument: Vec3;
  /** In the axes of its parent, the `instrument` bone. */
  readonly slide: Vec3;
  /** In the plane of the palm, in radians, or `null` for {@link PAW_TURN}. */
  readonly pawTurnL: number | null;
  /** In the plane of the palm, in radians, or `null` for {@link PAW_TURN}. */
  readonly pawTurnR: number | null;
  /**
   * The bend of the right paw off the line of its forearm, in the plane of its palm, in radians,
   * after {@link PAW_TURN}. Counting from the forearm keeps the paw in the world across a new bind.
   */
  readonly pawBendR: number;
  /** In radians around the curl axis of each paw, the left paw first, or `null`. */
  readonly digits: Float32Array | null;
}

export const NO_OFFSETS: BoneOffsets = {
  root: [0, 0, 0],
  instrument: [0, 0, 0],
  slide: [0, 0, 0],
  pawTurnL: null,
  pawTurnR: null,
  pawBendR: 0,
  digits: null,
};

/** The offsets of `AnimalPose` (`pose/types.ts`, design 5.1). */
interface PoseOffsets {
  readonly rootOffset: Vec3;
  readonly instrumentOffset?: Vec3;
  readonly slideOffset: Vec3;
  readonly pawTurnL?: number | null;
  readonly pawTurnR?: number | null;
  readonly pawBendR?: number;
  readonly digits?: Float32Array | null;
}

export type WritableBoneOffsets = { -readonly [K in keyof BoneOffsets]: BoneOffsets[K] };

export function bodyOffsets(
  pose: PoseOffsets,
  out: WritableBoneOffsets = { ...NO_OFFSETS },
): BoneOffsets {
  out.root = pose.rootOffset;
  out.instrument = pose.instrumentOffset ?? NO_OFFSETS.instrument;
  out.slide = pose.slideOffset;
  out.pawTurnL = pose.pawTurnL ?? null;
  out.pawTurnR = pose.pawTurnR ?? null;
  out.pawBendR = pose.pawBendR ?? 0;
  out.digits = pose.digits ?? null;
  return out;
}

const INSTRUMENT = boneIndex('instrument');

const SLIDE = boneIndex('slide');

/** The number of matrices in a {@link BodyPose}: the body bones, then the player bones. */
export const BODY_POSE_BONES = BODY_BONES.length + BONE_NAMES.length;

/** The index of the first raised-arm or bent-wrist weight in {@link BodyPose.correctives}. */
const RAISED = 2;

export function createBodyPose(): BodyPose {
  const matrices = new Float32Array(BODY_POSE_BONES * 16);
  for (let b = 0; b < BODY_POSE_BONES; b++) {
    matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], b * 16);
  }
  return { matrices, correctives: new Float32Array(RAISED + BODY_RAISES) };
}

/**
 * Gives the rotation that turns the frame (`aFrom`, `bFrom`) into the frame (`aTo`, `bTo`): `a`
 * goes to `a`, and the plane of `a` and `b` goes to the plane of the other `a` and `b`.
 */
function alignFrames(
  aFrom: Vector3,
  bFrom: Vector3,
  aTo: Vector3,
  bTo: Vector3,
  out: Quaternion,
): Quaternion {
  basisOf(aFrom, bFrom, fromBasis);
  basisOf(aTo, bTo, toBasis);
  return out.setFromRotationMatrix(toBasis.multiply(fromBasis.transpose()));
}

const fromBasis = new Matrix4();
const toBasis = new Matrix4();
const ax = new Vector3();
const bx = new Vector3();
const cx = new Vector3();

/** Writes the orthonormal frame of `a`, `b` made normal to `a`, and `a × b` as columns of `out`. */
function basisOf(a: Vector3, b: Vector3, out: Matrix4): void {
  ax.copy(a).normalize();
  bx.copy(b).addScaledVector(ax, -b.dot(ax)).normalize();
  cx.crossVectors(ax, bx);
  out.makeBasis(ax, bx, cx);
}

/** Gives the twist angle of `q` around the unit `axis`, from -π to π. */
export function twistAngle(q: Quaternion, axis: Vector3): number {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
  return ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
}

/**
 * The arms hang straight down, because the pose code reads a hanging bind arm (design 4.7, 5.2).
 */
function playerPositions(body: Body): Record<BodyBoneName, Vec3> {
  const h = body.heads;
  const below = (from: Vec3, length: number): Vec3 => [from[0], from[1] - length, from[2]];
  const length = (a: Vec3, b: Vec3): number => new Vector3(...a).distanceTo(new Vector3(...b));
  const arm = (side: Side) => {
    const shoulder = h[`upper_arm_${side}`];
    const elbow = below(shoulder, length(shoulder, h[`forearm_${side}`]));
    const wrist = below(elbow, length(h[`forearm_${side}`], h[`hand_${side}`]));
    const knuckle = below(wrist, length(h[`hand_${side}`], h[`fingers_${side}`]));
    return { clavicle: h[`clavicle_${side}`], shoulder, elbow, wrist, knuckle };
  };
  const left = arm('L');
  const right = arm('R');
  return {
    root: [0, 0, 0],
    hips: h.hips,
    spine: h.spine,
    chest: h.chest,
    neck: h.neck,
    head: h.head,
    jaw: h.jaw ?? body.nose,
    eyeL: h.eye_L,
    eyeR: h.eye_R,
    earL: h.ear_L,
    earR: h.ear_R,
    tail1: h.tail,
    tail2: h.tail_tip ?? h.tail,
    trunk1: h.head,
    trunk2: h.head,
    trunk3: h.head,
    shoulderL: left.clavicle,
    upperArmL: left.shoulder,
    forearmL: left.elbow,
    handL: left.wrist,
    fingersL: left.knuckle,
    shoulderR: right.clavicle,
    upperArmR: right.shoulder,
    forearmR: right.elbow,
    handR: right.wrist,
    fingersR: right.knuckle,
    thighL: h.thigh_L,
    shinL: h.shin_L,
    footL: h.foot_L,
    thighR: h.thigh_R,
    shinR: h.shin_R,
    footR: h.foot_R,
  };
}

function standingTurns(standing: BodyStanding): Map<BodyBone, Quat> {
  const turns = new Map<BodyBone, Quat>(
    BODY_LEG_BONES.map((bone) => [bone, standing.turns[bone]] as const),
  );
  const tail = standing.tailTurns;
  if (tail) {
    for (const bone of BODY_TAIL_BONES) {
      turns.set(bone, tail[bone]);
    }
  }
  for (const [bone, turn] of Object.entries(standing.trunkTurns ?? {})) {
    if (turn && isBodyBone(bone)) {
      turns.set(bone, turn);
    }
  }
  return turns;
}

function isBodyBone(name: string): name is BodyBone {
  return BODY_BONES.some((bone) => bone === name);
}

interface PosedBody {
  readonly body: Body;
  readonly mesh: BodyMesh;
  /**
   * The move of each bone from the export bind pose to the stance, 16 numbers for each bone of
   * `BODY_BONES`, column by column. Tools that skin the export mesh apply it before a frame pose
   * (`pnpm pose-preview`).
   */
  readonly stance: Float32Array;
}

function armCorrectives(body: Body): number {
  return RAISED + (body.raises?.length ?? 0);
}

interface ChainPose {
  /** In the order of `BODY_BONES`. */
  readonly matrices: Float32Array;
  readonly heads: Partial<Record<BodyBone, Vec3>>;
  /** The world turn of each turned bone from the bind pose. */
  readonly turns: ReadonlyMap<BodyBone, Quaternion>;
}

/**
 * Poses the bones of a body by world turns from the bind pose. Each bone with a turn in `own`
 * turns around its head, and each other bone turns with its parent from the root out.
 */
function chainPose(body: Body, own: ReadonlyMap<BodyBone, Quat>): ChainPose {
  const pose = createBodyPose();
  const heads: Partial<Record<BodyBone, Vec3>> = { ...body.heads };
  const turns = new Map<BodyBone, Quaternion>();
  for (const bone of BODY_BONES) {
    const parent = BODY_PARENTS[bone];
    const parentTurn = parent ? turns.get(parent) : undefined;
    const quat = own.get(bone);
    const turn = quat ? new Quaternion(...quat) : parentTurn?.clone();
    const place = body.heads[bone];
    if (!turn || !place) {
      continue;
    }
    const from = new Vector3(...place);
    const to =
      parent && parentTurn
        ? from
            .clone()
            .sub(new Vector3(...(body.heads[parent] ?? [0, 0, 0])))
            .applyQuaternion(parentTurn)
            .add(new Vector3(...(heads[parent] ?? [0, 0, 0])))
        : from.clone();
    turns.set(bone, turn);
    heads[bone] = toVec3(to);
    writeMatrix(pose.matrices, BODY_BONES.indexOf(bone), turn, from, to);
  }
  return { matrices: pose.matrices.slice(0, BODY_BONES.length * 16), heads, turns };
}

/**
 * Solves the arm corrective shapes of a standing body again (`BodyStanding.armTurns`) by inverting
 * the bone blend from the standing bind to the sheet pose, as `correctives()` of
 * `tools/rig/blender/rig_mesh.py` does for the seated bind.
 */
function standingArmCorrectives(
  body: Body,
  mesh: BodyMesh,
  own: ReadonlyMap<BodyBone, Quat>,
  stand: ChainPose,
  standing: Float32Array,
  arms: Readonly<Record<BodyArmBone, Quat>>,
): Float32Array[] {
  const sheetTurns = new Map(own);
  for (const bone of BODY_ARM_BONES) {
    sheetTurns.set(bone, arms[bone]);
  }
  const sheet = chainPose(body, sheetTurns);
  const all = new Float32Array(mesh.correctives.length).fill(1);
  all.fill(0, RAISED, armCorrectives(body));
  const target = skinBodyMesh(mesh, { matrices: sheet.matrices, correctives: all });

  const second = BODY_BONES.map((_, b) =>
    new Matrix4()
      .fromArray(sheet.matrices, b * 16)
      .multiply(new Matrix4().fromArray(stand.matrices, b * 16).invert()),
  );
  const first = BODY_BONES.map((_, b) => new Matrix4().fromArray(stand.matrices, b * 16));

  const moves = mesh.correctives.slice(0, armCorrectives(body)).map((part) => part.slice());
  const [left, right, ...raised] = moves;
  if (!left || !right) {
    return moves;
  }
  const blend = new Matrix4();
  const part = new Matrix4();
  const move = new Vector3();
  const total = new Vector3();
  const leftMove = new Vector3();
  const raise = new Vector3();
  for (let v = 0; v < standing.length / 3; v++) {
    const at = v * 3;
    total.set(
      (left[at] ?? 0) + (right[at] ?? 0),
      (left[at + 1] ?? 0) + (right[at + 1] ?? 0),
      (left[at + 2] ?? 0) + (right[at + 2] ?? 0),
    );
    let turn: Matrix3 | null = null;
    for (const extra of raised) {
      raise.fromArray(extra, at);
      if (raise.lengthSq() > 0) {
        turn ??= new Matrix3().setFromMatrix4(blended(mesh, v, first, blend, part));
        raise.applyMatrix3(turn).toArray(extra, at);
      }
    }
    if (total.lengthSq() === 0) {
      continue;
    }
    // d = A⁻¹ (target − b) − p, with the blend A p + b of the moves of the bones of the vertex.
    blended(mesh, v, second, blend, part);
    move
      .fromArray(target, at)
      .sub(new Vector3().setFromMatrixPosition(blend))
      .applyMatrix3(new Matrix3().setFromMatrix4(blend).invert())
      .sub(new Vector3().fromArray(standing, at));
    const share = clamp01(leftMove.fromArray(left, at).dot(total) / total.lengthSq());
    move.clone().multiplyScalar(share).toArray(left, at);
    move.multiplyScalar(1 - share).toArray(right, at);
  }
  return moves;
}

function blended(
  mesh: Pick<BodyMesh, 'joints' | 'weights'>,
  v: number,
  matrices: readonly Matrix4[],
  out: Matrix4,
  part: Matrix4,
): Matrix4 {
  out.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  for (let k = 0; k < 4; k++) {
    const w = mesh.weights[v * 4 + k] ?? 0;
    const m = matrices[mesh.joints[v * 4 + k] ?? 0];
    if (w > 0 && m) {
      part.copy(m).multiplyScalar(w);
      for (let e = 0; e < 16; e++) {
        out.elements[e] = (out.elements[e] ?? 0) + (part.elements[e] ?? 0);
      }
    }
  }
  return out;
}

/**
 * Makes the standing body of a seated body that also stands, such as the violinist rabbit as a
 * soloist (design 4.4). The bind places of the mesh, the bones, and the hold points become the
 * standing places, and the returned mesh keeps only the arm corrective shapes.
 */
export function standingBody(body: Body, mesh: BodyMesh): PosedBody {
  const standing = body.standing;
  if (!standing) {
    throw new Error('The body has no standing pose.');
  }

  const own = standingTurns(standing);
  const stand = chainPose(body, own);
  const weights = new Float32Array(mesh.correctives.length).fill(1, armCorrectives(body));
  const positions = skinBodyMesh(mesh, { matrices: stand.matrices, correctives: weights });
  const correctives = standing.armTurns
    ? standingArmCorrectives(body, mesh, own, stand, positions, standing.armTurns)
    : mesh.correctives.slice(0, armCorrectives(body));

  // The body stands with its lowest point, a sole, on the floor. The straight legs of the sheet
  // can put a heel a little below the seated soles, which the lift of the export puts on the floor.
  let low = Infinity;
  for (let v = 1; v < positions.length; v += 3) {
    low = Math.min(low, positions[v] ?? 0);
  }
  const lift = new Vector3(...standing.lift);
  lift.y = -low;
  moveAll(positions, lift);
  return {
    body: {
      ...body,
      ...stancePlaces(body, stand, lift),
      floor: [0, 0, 0],
      seatHeight: null,
      standing: null,
    },
    mesh: { ...mesh, positions, correctives },
    stance: movedMatrices(stand.matrices, lift),
  };
}

function movedMatrices(matrices: Float32Array, move: Vector3): Float32Array {
  const out = matrices.slice();
  for (let b = 0; b < out.length; b += 16) {
    out[b + 12] = (out[b + 12] ?? 0) + move.x;
    out[b + 13] = (out[b + 13] ?? 0) + move.y;
    out[b + 14] = (out[b + 14] ?? 0) + move.z;
  }
  return out;
}

function moveAll(positions: Float32Array, move: Vector3): void {
  for (let v = 0; v < positions.length; v += 3) {
    positions[v] = (positions[v] ?? 0) + move.x;
    positions[v + 1] = (positions[v + 1] ?? 0) + move.y;
    positions[v + 2] = (positions[v + 2] ?? 0) + move.z;
  }
}

function stancePlaces(
  body: Body,
  pose: ChainPose,
  lift: Vector3,
): Pick<Body, 'heads' | 'palms' | 'fingerTips' | 'headCenter' | 'nose' | 'mouth' | 'eyes'> {
  const lifted = (p: Vec3): Vec3 => toVec3(new Vector3(...p).add(lift));
  const moved = (bone: BodyBone, p: Vec3): Vec3 =>
    lifted(toVec3(new Vector3(...p).applyMatrix4(boneMatrix(pose, bone))));
  const turned = (bone: BodyBone, d: Vec3): Vec3 =>
    toVec3(new Vector3(...d).applyQuaternion(pose.turns.get(bone) ?? new Quaternion()));
  const places = {
    // SAFETY: the entries hold each bone of the body one time: each bone of BODY_BONES with a
    // head.
    heads: Object.fromEntries(
      BODY_BONES.flatMap((bone) => {
        const place = pose.heads[bone];
        return place ? [[bone, lifted(place)]] : [];
      }),
    ) as BodyHeads,
    palms: { L: turned('fingers_L', body.palms.L), R: turned('fingers_R', body.palms.R) },
    fingerTips: {
      L: moved('fingers_L', body.fingerTips.L),
      R: moved('fingers_R', body.fingerTips.R),
    },
    headCenter: moved('head', body.headCenter),
    nose: moved('head', body.nose),
    eyes: body.eyes
      ? {
          ...body.eyes,
          directions: {
            L: turned('eye_L', body.eyes.directions.L),
            R: turned('eye_R', body.eyes.directions.R),
          },
        }
      : null,
  };
  // With the mouth of the bind pose, the mouthpiece of the standing pig hornist was below its chin.
  return body.mouth ? { ...places, mouth: moved('head', body.mouth) } : places;
}

function boneMatrix(pose: ChainPose, bone: BodyBone): Matrix4 {
  return new Matrix4().fromArray(pose.matrices, BODY_BONES.indexOf(bone) * 16);
}

const unpackedMeshes = new WeakMap<Body, BodyMesh>();

/**
 * Unpacks and caches a body mesh. Callers share the returned arrays and must copy them before
 * mutating them, as {@link standingBody} does.
 */
export function unpackedBodyMesh(body: Body): BodyMesh {
  let mesh = unpackedMeshes.get(body);
  if (!mesh) {
    mesh = unpackBodyMesh(body.mesh);
    unpackedMeshes.set(body, mesh);
  }
  return mesh;
}

/**
 * Prepares a body to pose (design 4.4). A seated body with a standing pose switches to
 * {@link standingBody} when `stands` is true.
 */
export function bodyRig(bound: Body, stands = false): BodyRig {
  const unpacked = unpackedBodyMesh(bound);
  const { body, mesh }: Pick<PosedBody, 'body' | 'mesh'> =
    stands && bound.standing
      ? standingBody(bound, unpacked)
      : {
          body: bound,
          mesh: {
            ...unpacked,
            correctives: unpacked.correctives.slice(0, armCorrectives(bound)),
          },
        };
  const h = body.heads;
  const unit = (from: Vec3, to: Vec3): Vector3 =>
    new Vector3(...to).sub(new Vector3(...from)).normalize();
  const arm = (side: Side): BodyArm => {
    const upper = unit(h[`upper_arm_${side}`], h[`forearm_${side}`]);
    const fore = unit(h[`forearm_${side}`], h[`hand_${side}`]);
    const twistAt =
      new Vector3(...h[`forearm_twist_${side}`]).distanceTo(new Vector3(...h[`forearm_${side}`])) /
      new Vector3(...h[`hand_${side}`]).distanceTo(new Vector3(...h[`forearm_${side}`]));
    const paw = alignFrames(
      unit(h[`hand_${side}`], h[`fingers_${side}`]),
      new Vector3(...body.palms[side]),
      new Vector3(...DOWN),
      new Vector3(...PALMS[side]),
      new Quaternion(),
    );
    return {
      side,
      bones: {
        clavicle: BODY_BONES.indexOf(`clavicle_${side}`),
        upper: BODY_BONES.indexOf(`upper_arm_${side}`),
        fore: BODY_BONES.indexOf(`forearm_${side}`),
        twist: BODY_BONES.indexOf(`forearm_twist_${side}`),
        hand: BODY_BONES.indexOf(`hand_${side}`),
        fingers: BODY_BONES.indexOf(`fingers_${side}`),
      },
      drivers: {
        upper: boneIndex(`upperArm${side}`),
        fore: boneIndex(`forearm${side}`),
        hand: boneIndex(`hand${side}`),
        fingers: boneIndex(`fingers${side}`),
      },
      upper: toVec3(upper),
      fore: toVec3(fore),
      hinge: body.hinges?.[side] ?? toVec3(new Vector3().crossVectors(upper, fore).normalize()),
      twistAt,
      paw: [paw.x, paw.y, paw.z, paw.w],
      curl: toVec3(
        new Vector3()
          .crossVectors(
            unit(h[`hand_${side}`], h[`fingers_${side}`]),
            new Vector3(...body.palms[side]),
          )
          .normalize(),
      ),
      sheet: body.sheetArms[side],
      segments: h[`elbow_${side}`]
        ? {
            upper: segmentIndices('upper_arm', side),
            fore: segmentIndices('forearm', side),
            elbow: BODY_BONES.indexOf(`elbow_${side}`),
            wrist: BODY_BONES.indexOf(`wrist_${side}`),
          }
        : null,
      digits: h[`digit1_${side}`]
        ? DIGIT_BONES.filter((bone) => bone.endsWith(side)).map((bone) => ({
            index: BODY_BONES.indexOf(bone),
            head: h[bone] ?? h[`fingers_${side}`],
          }))
        : null,
    };
  };
  return {
    body,
    mesh,
    positions: playerPositions(body),
    follows: skinFollows(),
    arms: { L: arm('L'), R: arm('R') },
  };
}

function segmentIndices(part: 'upper_arm' | 'forearm', side: Side): number[] {
  return Array.from({ length: ARM_SEGMENTS }, (_, k) => {
    const name = `${part}_seg${String(k)}_${side}`;
    return BODY_BONES.findIndex((bone) => bone === name);
  });
}

/**
 * The twist share at the middle of segment `k`, from 0 to 1 (`segment_share()` of
 * `tools/rig/blender/rig_mesh.py`).
 */
function segmentShare(k: number): number {
  return (k + 0.5) / ARM_SEGMENTS;
}

function skinFollows(): Uint8Array {
  const follows = new Uint8Array(BODY_POSE_BONES);
  for (const [k, bone] of BODY_BONES.entries()) {
    follows[k] = boneIndex(BODY_FOLLOWS[bone]);
  }
  return follows;
}

const rotations = BONE_NAMES.map(() => new Quaternion());
const places = BONE_NAMES.map(() => new Vector3());

const local = new Quaternion();
const offset = new Vector3();
const bind = new Vector3();
const shoulder = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const upper = new Vector3();
const fore = new Vector3();
const hinge = new Vector3();
const upperBind = new Vector3();
const foreBind = new Vector3();
const hingeBind = new Vector3();
const upperTurn = new Quaternion();
const foreTurn = new Quaternion();
const handTurn = new Quaternion();
const fingersTurn = new Quaternion();
const palmTurn = new Quaternion();
const curlTurn = new Quaternion();
const curlAxis = new Vector3();
const digitAt = new Vector3();
const twistTurn = new Quaternion();
const segmentTurn = new Quaternion();
const rollFrame = new Quaternion();
const rollAxis = new Vector3();
const rollEnd = new Vector3();
const relative = new Quaternion();
const paw = new Quaternion();
const chestInverse = new Quaternion();
const head = new Vector3();
const matrix = new Matrix4();
const scaleY = new Matrix4();
const lidTurn = new Matrix4();
const lidAxis = new Vector3();
const span = new Vector3();
const current = new Vector3();

const NO_RAISES: readonly BodyRaise[] = [];

const raiseTurn: [number, number, number, number] = [0, 0, 0, 0];

const CHEST = boneIndex('chest');

/**
 * The smallest y scale of a closed eye. A scale of 0 makes the bone matrix singular, so a closed
 * eye keeps a thin line. A lid is closed at this scale (`Body.lids`).
 */
export const CLOSED_EYE_SCALE = 0.05;

const EYE_BONES = [BODY_BONES.indexOf('eye_L'), BODY_BONES.indexOf('eye_R')] as const;

const ARM_HEADS = {
  L: {
    upper: 'upper_arm_L',
    fore: 'forearm_L',
    twist: 'forearm_twist_L',
    hand: 'hand_L',
    fingers: 'fingers_L',
  },
  R: {
    upper: 'upper_arm_R',
    fore: 'forearm_R',
    twist: 'forearm_twist_R',
    hand: 'hand_R',
    fingers: 'fingers_R',
  },
} as const satisfies Record<Side, Record<string, keyof BodyHeads>>;

/** Writes `T(to) R T(-from)`, moving a point from the bind pose to the pose. */
function writeMatrix(
  out: Float32Array,
  index: number,
  turn: Quaternion,
  from: Vector3,
  to: Vector3,
): void {
  matrix.makeRotationFromQuaternion(turn);
  offset.copy(from).applyQuaternion(turn);
  matrix.setPosition(to.x - offset.x, to.y - offset.y, to.z - offset.z);
  matrix.toArray(out, index * 16);
}

/**
 * Gives the roll of an upper arm from the chest around its unit bind axis, in radians, from -π to
 * π.
 */
function upperRoll(armTurn: Quaternion, chestTurn: Quaternion, armBind: Vector3): number {
  rollAxis.copy(armBind).applyQuaternion(chestTurn);
  rollFrame.setFromUnitVectors(rollAxis, rollEnd.copy(armBind).applyQuaternion(armTurn));
  rollFrame.multiply(chestTurn).invert().multiply(armTurn);
  return twistAngle(rollFrame, armBind);
}

/**
 * Retargets a player pose onto the bones of a body (design 4.4, 5.1). `pose` holds four quaternion
 * numbers for each player bone, and `eyeScale` is 1 when open and {@link CLOSED_EYE_SCALE} when
 * shut.
 */
export function poseBodyBones(
  rig: BodyRig,
  skeleton: Skeleton,
  pose: Float32Array,
  offsets: BoneOffsets,
  eyeScale: number,
  out: BodyPose,
): BodyPose {
  const bodyCount = BODY_BONES.length;
  for (let i = 0; i < places.length; i++) {
    const place = places[i] ?? offset;
    const rotation = rotations[i] ?? local;
    local.fromArray(pose, i * 4);
    place.fromArray(skeleton.positions[i] ?? [0, 0, 0]);
    const parentIndex = skeleton.parents[i] ?? -1;
    const parent = rotations[parentIndex];
    const parentPlace = places[parentIndex];
    if (!parent || !parentPlace || parentIndex >= i) {
      rotation.copy(local);
      place.add(offset.fromArray(offsets.root));
    } else {
      place.sub(offset.fromArray(skeleton.positions[parentIndex] ?? [0, 0, 0]));
      if (i === INSTRUMENT || i === SLIDE) {
        place.add(offset.fromArray(i === INSTRUMENT ? offsets.instrument : offsets.slide));
      }
      place.applyQuaternion(parent).add(parentPlace);
      rotation.multiplyQuaternions(parent, local);
    }
    writeMatrix(
      out.matrices,
      bodyCount + i,
      rotation,
      bind.fromArray(skeleton.positions[i] ?? [0, 0, 0]),
      place,
    );
  }

  for (let s = 0; s < bodyCount; s++) {
    out.matrices.copyWithin(
      s * 16,
      (bodyCount + (rig.follows[s] ?? 0)) * 16,
      (bodyCount + (rig.follows[s] ?? 0) + 1) * 16,
    );
  }
  const lids = rig.body.lids;
  for (const s of EYE_BONES) {
    const a = rig.follows[s] ?? 0;
    matrix.makeRotationFromQuaternion(rotations[a] ?? new Quaternion());
    if (lids) {
      const shut = Math.min(1, (1 - eyeScale) / (1 - CLOSED_EYE_SCALE));
      lidAxis.fromArray(s === EYE_BONES[0] ? lids.axes.L : lids.axes.R);
      matrix.multiply(lidTurn.makeRotationAxis(lidAxis, shut * lids.angle));
    } else {
      matrix.multiply(scaleY.makeScale(1, eyeScale, 1));
    }
    bind.fromArray(skeleton.positions[a] ?? [0, 0, 0]).applyMatrix4(matrix);
    const p = places[a] ?? new Vector3();
    matrix.setPosition(p.x - bind.x, p.y - bind.y, p.z - bind.z);
    matrix.toArray(out.matrices, s * 16);
  }

  chestInverse.copy(rotations[CHEST] ?? local).invert();
  const raises = rig.body.raises ?? NO_RAISES;
  out.correctives.fill(0, RAISED);
  for (let side = 0; side < 2; side++) {
    const arm = side === 0 ? rig.arms.L : rig.arms.R;
    poseArm(rig, arm, pose, offsets, out);
    current.copy(upper).applyQuaternion(chestInverse);
    span.fromArray(arm.sheet).sub(upperBind.fromArray(arm.upper));
    const weight = current.sub(upperBind).dot(span) / span.lengthSq();
    out.correctives[arm.side === 'L' ? 0 : 1] = clamp01(weight);
    for (let k = 0; k < raises.length; k++) {
      const raise = raises[k];
      if (!raise || raise.side !== arm.side) {
        continue;
      }
      if (raise.bone === 'hand') {
        relative.copy(foreTurn).invert().multiply(handTurn);
      } else if (raise.bone === 'forearm') {
        relative.copy(upperTurn).invert().multiply(foreTurn);
      } else {
        relative.copy(chestInverse).multiply(upperTurn);
      }
      raiseTurn[0] = relative.x;
      raiseTurn[1] = relative.y;
      raiseTurn[2] = relative.z;
      raiseTurn[3] = relative.w;
      out.correctives[RAISED + k] = raiseWeight(raise, raiseTurn);
    }
  }
  return out;
}

/**
 * Gives the weight of a corrective shape, from 0 to 1, from the world turn of its bone in the
 * parent frame (design 4.4).
 */
export function raiseWeight(raise: BodyRaise, turn: Quat): number {
  const [x, y, z, w] = raise.turn;
  const dot = Math.abs(x * turn[0] + y * turn[1] + z * turn[2] + w * turn[3]);
  const angle = 2 * Math.acos(Math.min(1, dot));
  const [full, none] = raise.fade;
  const t = clamp01((none - angle) / (none - full));
  return t * t * (3 - 2 * t);
}

const palmFore = new Vector3();
const palmHand = new Quaternion();

/**
 * Gives the turn of a paw around the x axis of `hand` (the palm normal) toward the unit `forearm`,
 * in radians ({@link PAW_TURN}, design 4.4). `carryLift()` of `pose/bowed.ts` also uses it.
 */
export function palmTurnAngle(side: Side, hand: Quaternion, forearm: Vector3): number {
  palmFore.copy(forearm).applyQuaternion(palmHand.copy(hand).invert());
  const inPlane = Math.hypot(palmFore.y, palmFore.z);
  const [low, high] = PAW_TURN.fade;
  const fade = clamp01((inPlane - low) / (high - low));
  const planeAngle = Math.atan2(-palmFore.z, -palmFore.y);
  // Near π, the angle jumps to the other side, so the turn fades out there.
  const back = clamp01((Math.PI - Math.abs(planeAngle)) / (Math.PI - PAW_TURN.back));
  const angle = planeAngle * fade * fade * (3 - 2 * fade);
  const limited =
    Math.min(PAW_TURN.max, Math.max(-PAW_TURN.max, angle)) * back * back * (3 - 2 * back);
  return side === 'R' ? Math.max(0, limited) : limited;
}

export type PawBind = Pick<BodyArm, 'fore' | 'hinge' | 'paw'>;

/** Copies the bind of a paw so that a pose rig holds plain values only. */
export function pawBindOf(arm: PawBind): PawBind {
  return { fore: arm.fore, hinge: arm.hinge, paw: arm.paw };
}

const twistUpper = new Vector3();
const twistFore = new Vector3();
const twistHinge = new Vector3();
const twistForeBind = new Vector3();
const twistHingeBind = new Vector3();
const twistFrame = new Quaternion();
const twistHand = new Quaternion();
const twistPaw = new Quaternion();

/**
 * Gives the turn of the forearm bone of a body arm from its bind, matching {@link poseBodyBones}.
 */
export function bodyForearmTurn(
  pawBind: PawBind,
  shoulderAt: Vector3,
  elbowAt: Vector3,
  wristAt: Vector3,
  out: Quaternion,
): Quaternion {
  twistUpper.subVectors(elbowAt, shoulderAt).normalize();
  twistFore.subVectors(wristAt, elbowAt).normalize();
  twistHinge.crossVectors(twistUpper, twistFore);
  if (twistHinge.lengthSq() < 1e-8) {
    twistHinge.set(1, 0, 0);
  }
  return alignFrames(
    twistForeBind.fromArray(pawBind.fore),
    twistHingeBind.fromArray(pawBind.hinge),
    twistFore,
    twistHinge,
    out,
  );
}

/**
 * Gives the twist of a paw on its forearm from the bind of the body, from -π to π (design 4.4,
 * 5.2). Poses with large paw turns read it so that the twist bone does not flip over.
 */
export function bodyPawTwist(
  pawBind: PawBind,
  shoulderAt: Vector3,
  elbowAt: Vector3,
  wristAt: Vector3,
  hand: Quaternion,
  turn: number,
): number {
  bodyForearmTurn(pawBind, shoulderAt, elbowAt, wristAt, twistFrame);
  twistForeBind.fromArray(pawBind.fore);
  twistHand
    .copy(hand)
    .multiply(twistPaw.setFromAxisAngle(X_AXIS, turn))
    .multiply(twistPaw.fromArray(pawBind.paw));
  return twistAngle(twistFrame.invert().multiply(twistHand), twistForeBind);
}

/**
 * Writes one arm of a body and leaves the module vector `upper` at the posed upper arm direction.
 */
function poseArm(
  rig: BodyRig,
  arm: BodyArm,
  pose: Float32Array,
  offsets: BoneOffsets,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  shoulder.copy(places[arm.drivers.upper] ?? shoulder);
  elbow.copy(places[arm.drivers.fore] ?? elbow);
  wrist.copy(places[arm.drivers.hand] ?? wrist);
  upper.subVectors(elbow, shoulder).normalize();
  fore.subVectors(wrist, elbow).normalize();
  hinge.crossVectors(upper, fore);
  if (hinge.lengthSq() < 1e-8) {
    // A straight arm has no plane: the elbow axis of the player, +x in its bind pose, turns
    // with the upper arm of the player.
    hinge.set(1, 0, 0).applyQuaternion(rotations[arm.drivers.upper] ?? local);
  }
  upperBind.fromArray(arm.upper);
  foreBind.fromArray(arm.fore);
  hingeBind.fromArray(arm.hinge);
  alignFrames(upperBind, hingeBind, upper, hinge, upperTurn);
  alignFrames(foreBind, hingeBind, fore, hinge, foreTurn);

  const hand = rotations[arm.drivers.hand] ?? local;
  const ownTurn = arm.side === 'L' ? offsets.pawTurnL : offsets.pawTurnR;
  const bend = arm.side === 'R' ? offsets.pawBendR : 0;
  palmTurn.setFromAxisAngle(X_AXIS, (ownTurn ?? palmTurnAngle(arm.side, hand, fore)) + bend);
  paw.fromArray(arm.paw);
  handTurn.copy(hand).multiply(palmTurn).multiply(paw);

  const curlLocal = relative.fromArray(pose, arm.drivers.fingers * 4);
  const curl = 2 * Math.atan2(curlLocal.z, curlLocal.w) * (arm.side === 'L' ? 1 : -1);
  curlTurn.setFromAxisAngle(curlAxis.fromArray(arm.curl), curl);
  fingersTurn.copy(handTurn).multiply(curlTurn);
  relative.copy(foreTurn).invert().multiply(handTurn);
  const twist = twistAngle(relative, foreBind);
  twistTurn.setFromAxisAngle(foreBind, TWIST_SHARE * twist).premultiply(foreTurn);

  const side = arm.side;
  const keys = ARM_HEADS[side];
  writeMatrix(out.matrices, arm.bones.upper, upperTurn, bind.fromArray(h[keys.upper]), shoulder);
  writeMatrix(out.matrices, arm.bones.fore, foreTurn, bind.fromArray(h[keys.fore]), elbow);
  head.copy(elbow).lerp(wrist, arm.twistAt);
  writeMatrix(out.matrices, arm.bones.twist, twistTurn, bind.fromArray(h[keys.twist]), head);
  writeMatrix(out.matrices, arm.bones.hand, handTurn, bind.fromArray(h[keys.hand]), wrist);
  head
    .fromArray(h[keys.fingers])
    .sub(bind.fromArray(h[keys.hand]))
    .applyQuaternion(handTurn)
    .add(wrist);
  writeMatrix(out.matrices, arm.bones.fingers, fingersTurn, bind.fromArray(h[keys.fingers]), head);
  if (arm.digits) {
    poseDigits(rig, arm, offsets.digits, head, out);
  }
  if (arm.segments) {
    poseSegments(rig, arm.segments, side, twist, out);
  }
}

/**
 * Writes the digit bones of one paw from the `fingersTurn` that {@link poseArm} leaves in module
 * state (design 4.4, 5.3). A positive bend curls the claw down toward the palm.
 */
function poseDigits(
  rig: BodyRig,
  arm: BodyArm,
  bends: Float32Array | null,
  fingersAt: Vector3,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  const fingersBind = h[ARM_HEADS[arm.side].fingers];
  const first = arm.side === 'L' ? 0 : DIGITS;
  curlAxis.fromArray(arm.curl);
  const digits = arm.digits;
  if (!digits) {
    return;
  }
  for (let k = 0; k < digits.length; k++) {
    const digit = digits[k];
    if (!digit) {
      continue;
    }
    const digitBind = digit.head;
    const index = digit.index;
    curlTurn.setFromAxisAngle(curlAxis, bends?.[first + k] ?? 0);
    segmentTurn.copy(fingersTurn).multiply(curlTurn);
    digitAt
      .fromArray(digitBind)
      .sub(bind.fromArray(fingersBind))
      .applyQuaternion(fingersTurn)
      .add(fingersAt);
    writeMatrix(out.matrices, index, segmentTurn, bind.fromArray(digitBind), digitAt);
  }
}

/**
 * Writes the arm segments and helpers from the turns that {@link poseArm} leaves in module state
 * (design 4.4, 4.7), matching `driven_turns()` of `tools/rig/blender/rig_mesh.py`.
 */
function poseSegments(
  rig: BodyRig,
  segments: BodyArmSegments,
  side: Side,
  twist: number,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  const keys = ARM_HEADS[side];
  const roll = upperRoll(upperTurn, rotations[CHEST] ?? local, upperBind);
  for (let k = 0; k < ARM_SEGMENTS; k++) {
    const share = segmentShare(k);
    segmentTurn.setFromAxisAngle(upperBind, (share - 1) * roll).premultiply(upperTurn);
    writeMatrix(
      out.matrices,
      segments.upper[k] ?? 0,
      segmentTurn,
      bind.fromArray(h[keys.upper]),
      shoulder,
    );
    segmentTurn.setFromAxisAngle(foreBind, share * twist).premultiply(foreTurn);
    writeMatrix(
      out.matrices,
      segments.fore[k] ?? 0,
      segmentTurn,
      bind.fromArray(h[keys.fore]),
      elbow,
    );
  }
  segmentTurn.copy(upperTurn).slerp(foreTurn, 0.5);
  writeMatrix(out.matrices, segments.elbow, segmentTurn, bind.fromArray(h[keys.fore]), elbow);
  segmentTurn.setFromAxisAngle(foreBind, twist).premultiply(foreTurn).slerp(handTurn, 0.5);
  writeMatrix(out.matrices, segments.wrist, segmentTurn, bind.fromArray(h[keys.hand]), wrist);
}

/**
 * Skins a body mesh to a pose on the CPU, matching the GPU (design 4.4). The loops use indices and
 * skip zero-weight corrective shapes because an iterator for each vertex dominated multi-camera
 * pose tests.
 */
export function skinBodyMesh(mesh: BodyMesh, pose: BodyPose): Float32Array {
  const out = new Float32Array(mesh.positions.length);
  const m = pose.matrices;
  const active = mesh.correctives.flatMap((moves, c) => {
    const w = pose.correctives[c] ?? 0;
    return w === 0 ? [] : [{ moves, w }];
  });
  const count = mesh.positions.length / 3;
  for (let v = 0; v < count; v++) {
    let x = mesh.positions[v * 3] ?? 0;
    let y = mesh.positions[v * 3 + 1] ?? 0;
    let z = mesh.positions[v * 3 + 2] ?? 0;
    for (let c = 0; c < active.length; c++) {
      const item = active[c];
      if (item) {
        x += item.w * (item.moves[v * 3] ?? 0);
        y += item.w * (item.moves[v * 3 + 1] ?? 0);
        z += item.w * (item.moves[v * 3 + 2] ?? 0);
      }
    }
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let k = 0; k < 4; k++) {
      const w = mesh.weights[v * 4 + k] ?? 0;
      if (w === 0) {
        continue;
      }
      const b = (mesh.joints[v * 4 + k] ?? 0) * 16;
      px += w * ((m[b] ?? 0) * x + (m[b + 4] ?? 0) * y + (m[b + 8] ?? 0) * z + (m[b + 12] ?? 0));
      py +=
        w * ((m[b + 1] ?? 0) * x + (m[b + 5] ?? 0) * y + (m[b + 9] ?? 0) * z + (m[b + 13] ?? 0));
      pz +=
        w * ((m[b + 2] ?? 0) * x + (m[b + 6] ?? 0) * y + (m[b + 10] ?? 0) * z + (m[b + 14] ?? 0));
    }
    out[v * 3] = px;
    out[v * 3 + 1] = py;
    out[v * 3 + 2] = pz;
  }
  return out;
}

/**
 * Checks the arms of the body of each role against one table of limits ({@link ARM_LIMITS},
 * design 4.4), so that a change of a hold, a rig, a pose, an instrument size, or a seat that twists
 * or deforms an arm stops before its merge. A change that meets one measure can move the fault to
 * a joint that no measure reads. So the gate reads the measures of `pnpm fold-probe`, `pnpm
 * arm-shape`, and `pnpm hold-fit` together, for each arm, over the rest, play, and lift samples of
 * `probeFolds()` of `tools/rig/src/fold-probe.ts`:
 *
 * - `folds`: the folded faces of the arm ({@link armFaces}). The value is the 95th percentile of
 *   the count.
 * - `twist`: the largest roll step of the skin from the chest along the upper arm, over the rings
 *   of {@link ARM_RINGS}, as `measureArm()` of `tools/rig/src/arm-shape.ts` gives it. `forearm
 *   twist`: the same step from the elbow ring to the wrist ring.
 * - `flat`: the narrow axis of the flattest ring as a share of its bind value. The value is the 5th
 *   percentile.
 * - `paw twist` and `paw swing`: the turn of the paw on its forearm from the bind pose, split into
 *   the twist around the forearm and the swing, as `pawAngles()` of `tools/rig/src/hold-fit.ts`
 *   gives them for the mean turn.
 * - `paw jumps`: the share of the play and lift samples whose paw twist changes by more than
 *   {@link JUMP_ANGLE} from the sample before, such as a flip of a bow paw.
 * - `stretch`: the largest growth of an edge of the faces of the forearm and the paw from the rest
 *   sample of the same body and demo, as a share of the length of the upper arm. A face that is
 *   long in the rest too does not count.
 * - `grip turn`: the turn of the paw in the play from the accepted grip of its arm
 *   ({@link ACCEPTED_GRIPS}). The grip is the twist of the paw in the frame of the posed forearm
 *   ({@link GripFrames}), which no bind moves. The value is the median. For a role with no entry,
 *   the tool prints a ready entry under the table ({@link gripLines}), and the grip of the role is
 *   `OPEN` with no value.
 * - `palm turn`: in place of the grip turn, for a paw that faces its tube in a shared wind hold
 *   with the elbow rule ({@link sharedPaws}): the angle in the play between the palm of the paw
 *   and the palm of the accepted player of the role, both in the axes of the instrument
 *   ({@link ACCEPTED_PALMS}). The value is the median. The trace (`--trace`) gives the grip turn of
 *   each paw.
 * - `move twist` and `move turn`: the largest paw twist on the forearm, and the largest turn rate of
 *   the wrist in degrees per second, over the lifts and the lowerings of {@link probeMoves} at
 *   steps of 0.01 s (the set `move`). A paw twist past 180° makes the twist bone of the forearm
 *   jump by 180° in one step.
 *
 * The other values are the 95th percentiles of the samples. Each value has a p50, a p95 (a p5 for
 * the flat share), and its worst sample (the demo and the time) in each sample set. The value of
 * the gate comes from the worst sample set.
 *
 * With `--base <ref>`, the commit runs beside the working tree, each role in a child process
 * (`probeBeside()` of `tools/site/src/ref-tree.ts`), with the gate of the working tree in place of
 * its own ({@link GATE_SCRIPTS}), so that both trees have the same measures. The JSON of the commit
 * goes into the cache by tree. Each value then has a verdict ({@link verdictOf}). It is `FAIL` when
 * it is over its limit and the base is not, or when it is worse than the base by more than its
 * margin and past {@link NEAR_LIMIT} of its limit. It is `WORSE` when it is worse than the base by
 * more than its margin and inside that share. It is `OPEN` when it is over its limit and not worse
 * than the base (a known open item). Else it is `PASS`. With no `--base`, each value over its limit
 * fails. The exit code is 1 when a value fails.
 *
 * A body whose bind differs from the bind of the base ({@link bindKey}) is a rebind. Each value of
 * {@link BIND_MEASURES} of a rebind counts from another zero than its base, so it takes only its
 * limit: `FAIL` over the limit, and `REBIND` in place of a `FAIL` of the margin. The run then
 * prints the narrow axes of the elbow ring and the wrist ring in centimeters against the base
 * ({@link rebindLines}).
 *
 * `--glb <file>` gives the working tree the body of another GLB file, such as a file of
 * `pnpm rig-export --out`, in a copy of `src/` (`tools/rig/src/glb-swap.ts`). Each role must have
 * the animal of the file: a role of its species, or a recast role `<role>@<species>` of that
 * species ({@link checkGlbRoles}).
 *
 * The JSON of each role of the working tree goes into a cache by tree ({@link armCacheFile}), so a
 * second run on the same tree reads it and prints `tree: cached`. A change of a file of `src/`,
 * `tools/`, or the demos gives a new key.
 *
 * The tool imports only the modules and the exports that the older trees of a probe have too,
 * because a probe of an older commit copies it into the tree of the commit (`withProbeTree()`).
 *
 * `--views <dir>` renders the worst play sample of each arm that fails, or of each arm with
 * `--views-all`, a strike, and a rest of the player, with `pnpm close-views play --at <species>`,
 * and writes one image of each frame: a 2x crop of each arm in each view, the commit on the left
 * and the working tree on the right (`tools/rig/src/arm-views.ts`).
 *
 * `--trace <demo>:<from>-<to>` prints the paws of one role at each step of a range of song times,
 * or of wall times of the lift with `lift<from>-<to>`, with no sweep ({@link traceLines}). The
 * step is {@link TRACE_STEP} with no `--step`.
 *
 * `--states <ref>,...` runs the gate of the working tree on the code of each commit, in the probe
 * tree of the commit with this script in place of its own ({@link measureStates}), and prints one
 * table with a column for each commit and one for the working tree ({@link stateLines}).
 *
 * `--explain <measure>` explains `stretch` or `flat` of one role in this tree, with no child and
 * no cache ({@link explainLines}). With `--glb <file>`, it explains the body of the file, in a
 * copy of `src/` (`tools/rig/src/glb-swap.ts`).
 *
 * `--json <file>` writes each line of the table of the gate with its values, its verdicts, and
 * its ring widths ({@link GateFile}). `--compare <file>` reads such a file of an earlier run, and
 * prints each value whose verdict or written value changed ({@link compareLines}).
 *
 * `--rings` prints the narrow axes of the elbow ring and the wrist ring of each arm of each run
 * ({@link ringLines}), also with no rebind.
 *
 * `--world --base <ref>` gives the largest move of the posed joints and palms of each arm between
 * the commit and the working tree at the samples of the gate ({@link probeWorld}), with no gate. It
 * takes `--set` and `--glb` for the working tree, and exits with 1 when a joint or a palm moves.
 *
 * `--variant <name>` starts a variant of the holds, and each `--set` after it adds its changes to
 * the variant. Several `--variant` groups give several variants in one run ({@link checkVariants}).
 * Each variant of each role runs as one child, with its own cache by tree, and at most `--jobs`
 * children run at the same time. A variant with no `--set` is the working tree with no change.
 *
 * Usage: pnpm arm-check <role>... | --all [--base <ref>] [--set <changes>]...
 * [--variant <name> [--set <changes>]...]... [--glb <file>] [--views <dir> [--views-all]]
 * [--demo <id>]... [--midi <path>]... [--step <seconds>] [--jobs <n>] [--long] [--json <file>]
 * [--compare <file>], or
 * pnpm arm-check <role> --trace <demo>:[lift]<from>-<to> [--midi <path>] [--step <seconds>]
 * [--set <changes>]..., or pnpm arm-check <role> --explain <stretch | flat> [--demo <id>]...
 * [--midi <path>]... [--step <seconds>] [--set <changes>]... [--glb <file>]
 *
 * Each `--midi <path>` adds a MIDI file outside the repository to the demos as one more `--demo`
 * ({@link userFiles}), also on the commit of `--base` and `--states`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import { Matrix4, Quaternion, Vector3 } from 'three';

import {
  FOLD_ROLES,
  SAMPLE_SETS,
  findRole,
  isRole,
  probeFolds,
  roleAnimal,
  roleBodies,
  roleScene,
} from './fold-probe.ts';
import type { RoleSource, SampleSet } from './fold-probe.ts';
import { runTool, takeGlb, withGlbBody } from './glb-swap.ts';
import { setHolds } from './hold-sets.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { probeDemos } from './probe-demos.ts';
import {
  PROBE_NO_CACHE,
  ROOT,
  probeBeside,
  runChild,
  toolPath,
  withProbeTree,
  withTempFolder,
} from '@pawchestra/site/ref-tree.ts';
import { sideSegmentBones } from './arm-segments.ts';
import { faceEdges, narrowAxis, ringBind } from './arm-shape.ts';
import type { ArmRing, RingBind } from './arm-shape.ts';
import { matrixOf, turnOf, wrap } from './bone-turns.ts';
import { weightOn } from './skin-weight.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { BONE_NAMES } from '@pawchestra/core/models/rig.ts';
import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import type { Side, BodyBone, BodyMesh } from '@pawchestra/core/models/body-format.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import {
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
  bodyOffsets,
  twistAngle,
} from '@pawchestra/core/models/body-rig.ts';
import * as bodyRig from '@pawchestra/core/models/body-rig.ts';
import type { BodyRig } from '@pawchestra/core/models/body-rig.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { LIFT_FIT_SEC, LOWER_MAX_SEC } from '@pawchestra/core/pose/rest.ts';
import { PLAYING, allAudible } from '@pawchestra/core/pose/test-scene.ts';
import type { Transport } from '@pawchestra/core/pose/types.ts';
import { WIND_HOLDS, windHoldOf } from '@pawchestra/core/pose/winds.ts';

const SIDES = ['L', 'R'] as const;

/**
 * The older trees with no supinated bind of the left paws unwind the left forearm twist near 180°.
 * A gate of such a base reads it, so that the base keeps its own measure.
 */
interface UnwindTree {
  readonly skinTwist?: (twist: number, fade: number) => number;
}

interface UnwindPose {
  readonly twistFadeL?: number;
}

// SAFETY: only the module of an older tree has `skinTwist`, so the field can be missing.
const sharedTwist = (bodyRig as UnwindTree).skinTwist ?? ((twist: number) => twist);

export const MEASURES = [
  'folds',
  'twist',
  'foreTwist',
  'flat',
  'pawTwist',
  'pawSwing',
  'pawJump',
  'stretch',
  'grip',
  'palm',
  'moveTwist',
  'moveTurn',
] as const;

export type Measure = (typeof MEASURES)[number];

const MOVE_MEASURES = ['moveTwist', 'moveTurn'] as const satisfies readonly Measure[];

/**
 * A new bind moves their zero with the same pose of the bones, so a rebind judges them only by
 * their limits (design 4.4, "Arm gate").
 */
const BIND_MEASURES = [
  'foreTwist',
  'flat',
  'pawTwist',
  'pawSwing',
  'moveTwist',
] as const satisfies readonly Measure[];

const BIND_BONES = [
  'clavicle',
  'upper_arm',
  'forearm',
  'forearm_twist',
  'hand',
  'fingers',
] as const;

const REBIND_RINGS = ['elbow', 'wrist'] as const;

type RebindRing = (typeof REBIND_RINGS)[number];

const GATE_SETS = [...SAMPLE_SETS, 'move'] as const;

type GateSet = (typeof GATE_SETS)[number];

interface ArmLimit {
  readonly name: string;
  readonly stat: 'share' | 'p50' | 'p95' | 'p5' | 'worst';
  readonly limit: number;
  readonly up: boolean;
  readonly margin: number | null;
  readonly digits: number;
  readonly source: string;
}

/**
 * Each limit comes from arms that look good (the rabbit and the red fox of `pnpm arm-shape`, and
 * the other roles with no open arm item), or from anatomy, with a margin above the good arms.
 */
export const ARM_LIMITS: Readonly<Record<Measure, ArmLimit>> = {
  folds: {
    name: 'folds p95',
    stat: 'p95',
    limit: 8,
    up: true,
    margin: 2,
    digits: 0,
    source: 'good arms: up to 6 faces (red fox) and 8 (tan fox); the hippo shoulder folded 12',
  },
  twist: {
    name: 'twist p95',
    stat: 'p95',
    limit: 55,
    up: true,
    margin: 10,
    digits: 0,
    source: 'good upper arms up to 51° (rabbit bow arm); the twist band of the hippo 60°',
  },
  foreTwist: {
    name: 'forearm twist p95',
    stat: 'p95',
    limit: 80,
    up: true,
    margin: 15,
    digits: 0,
    source: 'good forearms up to 77° (rabbit left arm in the lift)',
  },
  flat: {
    name: 'flat p5',
    stat: 'p5',
    limit: 0.55,
    up: false,
    margin: 0.05,
    digits: 2,
    source: 'good arms 0.56 and more (red fox, polar bear); the hippo band 0.53',
  },
  pawTwist: {
    name: 'paw twist p95',
    stat: 'p95',
    limit: 170,
    up: true,
    margin: 30,
    digits: 0,
    source: 'good paws up to 168° from the bind (red fox); the bind paw is no neutral wrist',
  },
  pawSwing: {
    name: 'paw swing p95',
    stat: 'p95',
    limit: 70,
    up: true,
    margin: 15,
    digits: 0,
    source: 'anatomy: a wrist bends about 70°; good paws up to 64° (bear conductor)',
  },
  pawJump: {
    name: 'paw jumps',
    stat: 'share',
    limit: 0.005,
    up: true,
    margin: 0.005,
    digits: 3,
    source: 'a twist change of more than 90° in one step is a flip; the play of good paws has none',
  },
  stretch: {
    name: 'stretch p95',
    stat: 'p95',
    limit: 0.35,
    up: true,
    margin: 0.05,
    digits: 2,
    source: 'good forearms and paws up to 0.34 of the upper arm from the rest (bear conductor)',
  },
  grip: {
    name: 'grip turn p50',
    stat: 'p50',
    limit: 45,
    up: true,
    margin: 15,
    digits: 0,
    source: 'the paw twist of the accepted grip (ACCEPTED_GRIPS); half the 90° of anatomy',
  },
  palm: {
    name: 'palm turn p50',
    stat: 'p50',
    limit: 30,
    up: true,
    margin: 10,
    digits: 0,
    source:
      'the palm of the accepted player on its instrument (ACCEPTED_PALMS); good recast paws turn up to 20° (red fox flute)',
  },
  moveTwist: {
    name: 'move twist max',
    stat: 'worst',
    limit: 176,
    up: true,
    margin: null,
    digits: 0,
    source:
      'the largest paw twist of the rest and the play of a good arm, 175° (hippo left arm); at 180° the twist bone takes -90° or 90°',
  },
  moveTurn: {
    name: 'move turn max',
    stat: 'worst',
    limit: 3000,
    up: true,
    margin: 500,
    digits: 0,
    source:
      'the play of good wrists turns up to 2,268°/s (elephant mallets); a flip turns 90° or more in one step of 0.01 s',
  },
};

/** In degrees. */
const JUMP_ANGLE = 90;

/**
 * The median grip of the arm in the play of accepted arms ({@link GripFrames}), in degrees, with
 * the sign of the right arm turned, so that a positive grip turns each palm toward pronation. The
 * grip counts from the posed forearm, so a new bind keeps each entry, and the entry of a role
 * holds for each body in the role. The grip of a role with no entry is `OPEN` with no value.
 */
export const ACCEPTED_GRIPS: ReadonlyMap<string, Readonly<Record<Side, number>>> = new Map<
  string,
  Readonly<Record<Side, number>>
>([
  ['conductor', { L: -46, R: 2 }],
  ['pianist', { L: 39, R: 30 }],
  ['harpist', { L: 22, R: -35 }],
  ['violinist', { L: -171, R: -29 }],
  ['fox-violinist', { L: -152, R: -33 }],
  // Accepted 2x paw crops.
  ['violist', { L: -175, R: -17 }],
  ['cellist', { L: -90, R: 72 }],
  ['bassist', { L: -98, R: 57 }],
  // A palm that faces out with the thumb down is the fault.
  ['trombonist', { L: -50, R: -32 }],
  // Each timpani paw turns around the shaft at the strike (strikeRoll), so that the shaft stays in
  // the closed paw.
  ['timpanist', { L: 75, R: 61 }],
  ['bassoonist', { L: -41, R: -2 }],
  ['hornist', { L: -92, R: -84 }],
  ['clarinetist', { L: -14, R: 4 }],
  ['violinist@wolf', { L: -148, R: -55 }],
  // A palm that faces out with the thumb down is the fault.
  ['oboist', { L: -11, R: -18 }],
  // The right grip of -169 had the palm up under the flute.
  ['flutist', { L: -98, R: 4 }],
  ['trumpeter', { L: -43, R: 5 }],
  ['tubist', { L: -80, R: -29 }],
  ['singer', { L: -34, R: -34 }],
  // `hangingHand()` of `pose/hang.ts` turns the bind paw by the shortest arc from straight down, so
  // the straight bind of the freed arm turns the hanging paw from -22 to -44.
  ['bass-drummer', { L: -44, R: 74 }],
  ['snare-drummer', { L: 65, R: 66 }],
  // The mallets lie almost level a few cm over the plate between strikes
  // (SUSPENDED_CYMBAL_HOLD.across), so each paw turns 25° (L) and 36° (R) from the grip of the old
  // high mallets.
  ['cymbalist', { L: 42, R: 31 }],
  ['percussionist', { L: -7, R: 35 }],
  ['xylophonist', { L: 29, R: 46 }],
]);

/**
 * The mean palm of the accepted player of the role in the play of the gate, as a unit vector, in
 * the bind axes of the instrument ({@link palmTurns}). The shared hold copies the hold of that
 * player, and a real player keeps the turn of the hand on the instrument with any build of the arm.
 * For an instrument with no entry, the tool prints a ready entry ({@link palmLines}).
 */
export const ACCEPTED_PALMS: ReadonlyMap<InstrumentId, Readonly<Record<Side, Vec3>>> = new Map<
  InstrumentId,
  Readonly<Record<Side, Vec3>>
>([
  // The accepted players that the shared holds fit (ROUND_ARMS_FIT of pose/winds.ts). The right
  // palm of the monkey faces down onto the valve tops. The shared trumpet hold rolls only the right
  // paw, so the left paw of a recast trumpeter keeps the grip turn.
  ['flute', { L: [0.195, 0.909, 0.369], R: [-0.215, -0.388, -0.896] }],
  ['clarinet', { L: [0.977, -0.09, 0.192], R: [-0.984, -0.076, 0.163] }],
  ['trumpet', { L: [0.959, -0.17, 0.225], R: [-0.184, -0.981, 0.061] }],
]);

interface PalmHold {
  readonly roundArms?: number | null;
  readonly faceTube?: readonly [left: string, right: string];
}

function windHolds(role: RoleSource, shared: boolean): PalmHold[] {
  if (role.kind !== 'player' || !Object.hasOwn(WIND_HOLDS, role.instrument)) {
    return [];
  }
  // SAFETY: the guard above makes the instrument a key of `WIND_HOLDS`.
  const instrument = role.instrument as keyof typeof WIND_HOLDS;
  return shared
    ? [WIND_HOLDS[instrument]]
    : role.species.map((species) => windHoldOf(species, instrument));
}

/**
 * The elbow rule (`WindHold.roundArms`, design 5.3) turns the forearms of a round body, and the
 * hold keeps such a paw on its tube, so the grip of the paw counts from the instrument ({@link
 * palmTurns}) and not from the forearm.
 */
function tubePaws(holds: readonly PalmHold[]): Readonly<Record<Side, boolean>> {
  const shared = holds.length > 0 && holds.every((hold) => (hold.roundArms ?? null) !== null);
  const faces = (k: 0 | 1): boolean =>
    shared && holds.every((hold) => (hold.faceTube?.[k] ?? 'none') !== 'none');
  return { L: faces(0), R: faces(1) };
}

function sharedPaws(role: RoleSource): Readonly<Record<Side, boolean>> {
  return tubePaws(windHolds(role, false));
}

/**
 * The value `palm` of such a paw is the angle in the play between its palm and the accepted palm
 * ({@link ACCEPTED_PALMS}). The instrument moves with the mouth, and the paw stays on its keys, so
 * the angle does not see the turn of the forearm that the elbow rule adds.
 */
export function palmTurns(role: RoleSource): Readonly<Record<Side, Vector3 | null>> | null {
  const accepted = role.kind === 'player' ? ACCEPTED_PALMS.get(role.instrument) : undefined;
  if (!accepted) {
    return null;
  }
  const paws = sharedPaws(role);
  const of = (side: Side): Vector3 | null =>
    paws[side] ? new Vector3(...accepted[side]).normalize() : null;
  return { L: of('L'), R: of('R') };
}

/**
 * The smallest share of the weight of the three corners of a face on the bones of one arm, from the
 * clavicle to the fingers, that makes the face a face of that arm.
 */
const ARM_FACE_SHARE = 0.5;

/**
 * The four rings of `ARM_RINGS` of `tools/rig/src/arm-shape.ts`, and a ring near the wrist, because
 * a forearm can go flat with a round upper arm.
 */
export const ARM_RINGS: readonly ArmRing[] = [
  { name: 'shoulder', bone: 'upper', at: 0.15 },
  { name: 'upper', bone: 'upper', at: 0.5 },
  { name: 'elbow', bone: 'upper', at: 0.85 },
  { name: 'forearm', bone: 'fore', at: 0.5 },
  { name: 'wrist', bone: 'fore', at: 0.85 },
];

const VIEW_FROM_SEC = 5;

interface ArmBind {
  readonly bones: Readonly<Record<'chest' | 'upper' | 'fore' | 'hand', number>>;
  readonly joints: Readonly<Record<'shoulder' | 'elbow' | 'wrist', Vector3>>;
  readonly rings: readonly RingBind[];
  readonly faces: ReadonlySet<number>;
  readonly corners: Uint32Array;
  readonly lower: Uint32Array;
  readonly lowerFaces: readonly number[];
  readonly lengths: Float32Array;
  readonly upper: number;
  readonly grip: GripFrames;
  readonly palm: Vector3;
}

/**
 * The grip is the twist of the paw in the frame of the posed forearm: the axis from the elbow to
 * the wrist, and the elbow axis of the retarget (`poseBodyBones()`). The zero is the hanging arm of
 * the player in its bind pose: the palm inward, along the elbow axis. A positive grip turns the
 * palm of each arm toward pronation.
 */
interface GripFrames {
  readonly fore: Quaternion;
  readonly paw: Quaternion;
}

export type ArmSample = Readonly<Record<Measure, number>> & {
  readonly pawRoll: number;
  readonly gripRoll: number;
  readonly palmOn: Vec3;
};

function armJoints(rig: BodyRig, side: Side, clavicle: boolean): number[] {
  const names: BodyBone[] = [
    ...(clavicle ? [`clavicle_${side}` as const] : []),
    `upper_arm_${side}`,
    `forearm_${side}`,
    `forearm_twist_${side}`,
    `hand_${side}`,
    `fingers_${side}`,
    ...sideSegmentBones(side),
  ];
  const own = names.map((name) => BODY_BONES.indexOf(name));
  const upper = rig.follows[BODY_BONES.indexOf(`upper_arm_${side}`)];
  const extra = [...rig.follows.keys()].filter(
    (j) => j >= BODY_BONES.length && rig.follows[j] === upper,
  );
  return [...own, ...extra];
}

function armFaces(
  mesh: Pick<BodyMesh, 'joints' | 'weights' | 'corners'>,
  joints: readonly number[],
): Set<number> {
  const faces = new Set<number>();
  for (let f = 0; f < mesh.corners.length / 3; f++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      sum += weightOn(mesh, mesh.corners[f * 3 + k] ?? 0, joints);
    }
    if (sum >= 3 * ARM_FACE_SHARE) {
      faces.add(f);
    }
  }
  return faces;
}

function armBind(rig: BodyRig, side: Side): ArmBind {
  const { mesh } = rig;
  const h = rig.body.heads;
  const joints = {
    shoulder: new Vector3(...h[`upper_arm_${side}`]),
    elbow: new Vector3(...h[`forearm_${side}`]),
    wrist: new Vector3(...h[`hand_${side}`]),
  };
  const bones = {
    chest: BODY_BONES.indexOf('chest'),
    upper: BODY_BONES.indexOf(`upper_arm_${side}`),
    fore: BODY_BONES.indexOf(`forearm_${side}`),
    hand: BODY_BONES.indexOf(`hand_${side}`),
  };
  const arm = armJoints(rig, side, false);
  const all = faceEdges(mesh.corners, null);
  const rings = ARM_RINGS.map((ring) =>
    ringBind(
      mesh,
      all,
      ring,
      ring.bone === 'upper' ? joints.shoulder : joints.elbow,
      ring.bone === 'upper' ? joints.elbow : joints.wrist,
      arm,
    ),
  );
  const faces = armFaces(mesh, armJoints(rig, side, true));
  const cornersOf = (set: ReadonlySet<number>): Uint32Array =>
    Uint32Array.from([...set].flatMap((f) => [0, 1, 2].map((k) => mesh.corners[f * 3 + k] ?? 0)));
  const corners = cornersOf(faces);
  const lowerJoints = [
    ...(['forearm', 'forearm_twist', 'hand', 'fingers'] as const).map(
      (bone): BodyBone => `${bone}_${side}`,
    ),
    ...sideSegmentBones(side, 'fore'),
  ].map((bone) => BODY_BONES.indexOf(bone));
  const lowerSet = armFaces(mesh, lowerJoints);
  const lower = cornersOf(lowerSet);
  return {
    bones,
    joints,
    rings,
    faces,
    corners,
    lower,
    lowerFaces: [...lowerSet],
    lengths: edgeLengths(mesh.positions, lower),
    upper: joints.elbow.distanceTo(joints.shoulder),
    grip: gripFrames(rig, side, joints),
    palm: new Vector3(...rig.body.palms[side]).normalize(),
  };
}

const DOWN = new Vector3(0, -1, 0);

const INSTRUMENT_BONE = BODY_BONES.length + BONE_NAMES.indexOf('instrument');

const PLAYER_HINGE = new Vector3(1, 0, 0);

const PLAYER_PALMS: Readonly<Record<Side, Vector3>> = {
  L: new Vector3(1, 0, 0),
  R: new Vector3(-1, 0, 0),
};

interface ArmHinge {
  readonly hinge?: Vec3;
}

function gripFrames(
  rig: BodyRig,
  side: Side,
  joints: Readonly<Record<'shoulder' | 'elbow' | 'wrist', Vector3>>,
): GripFrames {
  const fore = joints.wrist.clone().sub(joints.elbow);
  const given: ArmHinge = rig.arms[side];
  const hinge = given.hinge
    ? new Vector3(...given.hinge)
    : new Vector3().crossVectors(joints.elbow.clone().sub(joints.shoulder), fore);
  const h = rig.body.heads;
  const fingers = new Vector3(...h[`fingers_${side}`]).sub(new Vector3(...h[`hand_${side}`]));
  return {
    fore: frameTurn([DOWN, PLAYER_HINGE], [fore, hinge]),
    paw: frameTurn([DOWN, PLAYER_PALMS[side]], [fingers, new Vector3(...rig.body.palms[side])]),
  };
}

function frameTurn(from: readonly [Vector3, Vector3], to: readonly [Vector3, Vector3]): Quaternion {
  const basis = ([a, b]: readonly [Vector3, Vector3]): Matrix4 => {
    const x = a.clone().normalize();
    const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
    return new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y));
  };
  return new Quaternion().setFromRotationMatrix(basis(to).multiply(basis(from).transpose()));
}

function edgeLengths(positions: ArrayLike<number>, corners: Uint32Array): Float32Array {
  const lengths = new Float32Array(corners.length);
  const a = new Vector3();
  const b = new Vector3();
  for (let f = 0; f < corners.length / 3; f++) {
    for (let k = 0; k < 3; k++) {
      a.fromArray(positions, (corners[f * 3 + k] ?? 0) * 3);
      b.fromArray(positions, (corners[f * 3 + ((k + 1) % 3)] ?? 0) * 3);
      lengths[f * 3 + k] = a.distanceTo(b);
    }
  }
  return lengths;
}

const binds = new WeakMap<BodyRig, Readonly<Record<Side, ArmBind>>>();

export function armBinds(rig: BodyRig): Readonly<Record<Side, ArmBind>> {
  let found = binds.get(rig);
  if (!found) {
    found = { L: armBind(rig, 'L'), R: armBind(rig, 'R') };
    binds.set(rig, found);
  }
  return found;
}

export function armVertices(rig: BodyRig, side: Side): number[] {
  return [...new Set(armBinds(rig)[side].corners)];
}

function lowerLengths(arm: ArmBind, posed: ArrayLike<number>): Float32Array {
  return edgeLengths(posed, arm.lower);
}

interface ArmAxes {
  readonly shoulder: Vector3;
  readonly elbow: Vector3;
  readonly upperAxis: Vector3;
  readonly foreAxis: Vector3;
}

function armAxes(arm: ArmBind, matrices: ArrayLike<number>): ArmAxes {
  const place = (joint: Vector3, bone: number): Vector3 =>
    joint.clone().applyMatrix4(matrixOf(matrices, bone));
  const shoulder = place(arm.joints.shoulder, arm.bones.upper);
  const elbow = place(arm.joints.elbow, arm.bones.fore);
  const wrist = place(arm.joints.wrist, arm.bones.hand);
  return {
    shoulder,
    elbow,
    upperAxis: elbow.clone().sub(shoulder).normalize(),
    foreAxis: wrist.clone().sub(elbow).normalize(),
  };
}

function ringRadials(
  ring: RingBind,
  posed: ArrayLike<number>,
  origin: Vector3,
  axis: Vector3,
): Float64Array {
  const p = new Vector3();
  const q = new Vector3();
  const count = ring.along.length;
  const radials = new Float64Array(count * 3);
  for (let k = 0; k < count; k++) {
    p.fromArray(posed, (ring.edges[k * 2] ?? 0) * 3)
      .lerp(q.fromArray(posed, (ring.edges[k * 2 + 1] ?? 0) * 3), ring.along[k] ?? 0)
      .sub(origin);
    p.addScaledVector(axis, -p.dot(axis)).toArray(radials, k * 3);
  }
  return radials;
}

/**
 * The rolls of the rings of the upper arm are turns around the posed axis against the chest swung
 * onto the upper arm, and the rolls of the rings of the forearm against the upper arm swung onto
 * the forearm. `rest` holds the edge lengths of the faces of the forearm and the paw in the rest
 * sample of the same body ({@link lowerLengths}), or `null` for the bind.
 */
export function measureArm(
  arm: ArmBind,
  matrices: ArrayLike<number>,
  posed: ArrayLike<number>,
  folded: readonly number[],
  rest: Float32Array | null,
): ArmSample {
  const chest = turnOf(matrices, arm.bones.chest);
  const upperTurn = turnOf(matrices, arm.bones.upper);
  const foreTurn = turnOf(matrices, arm.bones.fore);
  const { shoulder, elbow, upperAxis, foreAxis } = armAxes(arm, matrices);
  const upperBind = arm.joints.elbow.clone().sub(arm.joints.shoulder).normalize();
  const foreBind = arm.joints.wrist.clone().sub(arm.joints.elbow).normalize();
  const upperFrame = new Quaternion()
    .setFromUnitVectors(upperBind.clone().applyQuaternion(chest), upperAxis)
    .multiply(chest);
  const foreFrame = new Quaternion()
    .setFromUnitVectors(foreBind.clone().applyQuaternion(upperTurn), foreAxis)
    .multiply(upperTurn);
  const boneRoll =
    (twistAngle(upperFrame.clone().invert().multiply(upperTurn), upperBind) * 180) / Math.PI;

  const rolls: number[] = [];
  let flat = Infinity;
  const r = new Vector3();
  const ref = new Vector3();
  const cross = new Vector3();
  for (const ring of arm.rings) {
    const upper = ring.ring.bone === 'upper';
    const frame = upper ? upperFrame : foreFrame;
    const axis = upper ? upperAxis : foreAxis;
    const radials = ringRadials(ring, posed, upper ? shoulder : elbow, axis);
    const count = ring.along.length;
    let sin = 0;
    let cos = 0;
    for (let k = 0; k < count; k++) {
      r.fromArray(radials, k * 3);
      ref.fromArray(ring.radial, k * 3).applyQuaternion(frame);
      const angle = Math.atan2(cross.crossVectors(ref, r).dot(axis), ref.dot(r));
      sin += ref.length() * Math.sin(angle);
      cos += ref.length() * Math.cos(angle);
    }
    rolls.push(count > 0 ? (Math.atan2(sin, cos) * 180) / Math.PI : 0);
    if (ring.narrow > 0 && count > 2) {
      flat = Math.min(flat, narrowAxis(Float32Array.from(radials), axis) / ring.narrow);
    }
  }
  const [shoulderRoll = 0, upperRoll = 0, elbowRoll = 0, foreRoll = 0, wristRoll = 0] = rolls;
  const step = (from: number, to: number): number => Math.abs(wrap(to - from));
  const twist = Math.max(
    step(0, shoulderRoll),
    step(shoulderRoll, upperRoll),
    step(upperRoll, elbowRoll),
  );
  const foreTwist = Math.max(step(elbowRoll - boneRoll, foreRoll), step(foreRoll, wristRoll));

  const paw = foreTurn.clone().invert().multiply(turnOf(matrices, arm.bones.hand));
  const pawTwist = twistAngle(paw, foreBind);
  const swing = paw.clone().multiply(new Quaternion().setFromAxisAngle(foreBind, -pawTwist));
  const pawSwing = (2 * Math.acos(Math.min(1, Math.abs(swing.w))) * 180) / Math.PI;
  const grip = arm.grip.fore.clone().invert().multiply(paw).multiply(arm.grip.paw);
  const instrument = new Quaternion();
  matrixOf(matrices, INSTRUMENT_BONE).decompose(new Vector3(), instrument, new Vector3());
  const palmOn = arm.palm
    .clone()
    .applyQuaternion(turnOf(matrices, arm.bones.hand))
    .applyQuaternion(instrument.invert());

  const posedLengths = lowerLengths(arm, posed);
  const reference = rest ?? arm.lengths;
  let stretch = 0;
  for (let k = 0; k < arm.lengths.length; k++) {
    stretch = Math.max(stretch, (posedLengths[k] ?? 0) - (reference[k] ?? 0));
  }
  return {
    folds: folded.filter((face) => arm.faces.has(face)).length,
    twist,
    foreTwist,
    flat: Number.isFinite(flat) ? flat : 1,
    pawTwist: Math.abs((pawTwist * 180) / Math.PI),
    pawSwing,
    pawJump: 0,
    grip: 0,
    palm: 0,
    stretch: stretch / arm.upper,
    moveTwist: 0,
    moveTurn: 0,
    pawRoll: (pawTwist * 180) / Math.PI,
    gripRoll: (twistAngle(grip, DOWN) * 180) / Math.PI,
    palmOn: [palmOn.x, palmOn.y, palmOn.z],
  };
}

interface SetStats {
  readonly samples: number;
  readonly p50: number;
  readonly p95: number;
  readonly p5: number;
  readonly share: number;
  readonly worst: number;
  readonly at: string;
  readonly view: string;
}

function quantile(sorted: readonly number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? Number.NaN;
}

/**
 * The angles are in degrees. The median counts from their circular mean, so that a paw near 180°
 * does not split into two ends of the range.
 */
function angleMedian(angles: readonly number[]): number | null {
  if (angles.length === 0) {
    return null;
  }

  let x = 0;
  let y = 0;
  for (const angle of angles) {
    x += Math.cos((angle * Math.PI) / 180);
    y += Math.sin((angle * Math.PI) / 180);
  }
  const mean = (Math.atan2(y, x) * 180) / Math.PI;
  const offsets = angles.map((angle) => wrap(angle - mean)).toSorted((p, q) => p - q);

  return wrap(mean + quantile(offsets, 0.5));
}

export function labelTime(label: string): number | null {
  const found = /^\S+\.mid (-?\d+(?:\.\d+)?) s$/.exec(label);
  return found ? Number(found[1]) : null;
}

export function setStats(
  values: readonly number[],
  labels: readonly string[],
  up: boolean,
): SetStats {
  const sorted = values.toSorted((x, y) => x - y);
  let worstAt = -1;
  let viewAt = -1;
  for (const [i, value] of values.entries()) {
    const better = (k: number): boolean =>
      k < 0 || (up ? value > (values[k] ?? 0) : value < (values[k] ?? 0));
    if (better(worstAt)) {
      worstAt = i;
    }
    const time = labelTime(labels[i] ?? '');
    if (time !== null && time >= VIEW_FROM_SEC && better(viewAt)) {
      viewAt = i;
    }
  }
  return {
    samples: values.length,
    p50: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    p5: quantile(sorted, 0.05),
    share: values.filter((value) => value > 0).length / Math.max(1, values.length),
    worst: values[worstAt] ?? Number.NaN,
    at: labels[worstAt] ?? '',
    view: labels[viewAt] ?? '',
  };
}

type ArmStats = Readonly<Record<Measure, Partial<Record<GateSet, SetStats>>>>;

export interface RoleReport {
  readonly demos: readonly string[];
  readonly arms: Readonly<Record<Side, ArmStats>>;
  /**
   * In whole degrees, with the sign of the right arm turned, as an entry of {@link ACCEPTED_GRIPS}
   * gives it.
   */
  readonly grips?: Readonly<Record<Side, number>>;
  /**
   * In the bind axes of the instrument, rounded to 0.001, as an entry of {@link ACCEPTED_PALMS}
   * gives it.
   */
  readonly palms?: Readonly<Record<Side, Vec3>>;
  readonly bind?: string;
  /** In meters: the 5th percentile of the worst sample set of the rest, the play, and the lift. */
  readonly rings?: Readonly<Record<Side, Readonly<Record<RebindRing, number>>>>;
}

interface ArmJson {
  readonly version: number;
  readonly since: number;
  readonly roles: Readonly<Partial<Record<string, RoleReport>>>;
  readonly missing: readonly string[];
}

const ARM_FORMAT = 6;

const ARM_SINCE = 4;

interface Samples {
  readonly labels: string[];
  readonly values: Readonly<Record<Side, Readonly<Record<Measure, number[]>>>>;
}

function emptySamples(): Samples {
  const lists = (): Readonly<Record<Measure, number[]>> => ({
    folds: [],
    twist: [],
    foreTwist: [],
    flat: [],
    pawTwist: [],
    pawSwing: [],
    pawJump: [],
    grip: [],
    palm: [],
    stretch: [],
    moveTwist: [],
    moveTurn: [],
  });
  return { labels: [], values: { L: lists(), R: lists() } };
}

function planLabels(
  role: RoleSource,
  demo: DemoFile,
  step: number,
): (set: SampleSet, index: number) => string {
  const scene = roleScene(role, demo.bytes);
  const bodies = Math.max(1, roleBodies(role, scene).length);
  const start = -countInAt(scene.plan.beats, 0).lengthSec;
  return (set, index) => {
    const k = Math.floor(index / bodies);
    if (set === 'rest') {
      return `${demo.file} rest`;
    }
    return set === 'play'
      ? `${demo.file} ${(start + k * step).toFixed(2)} s`
      : `${demo.file} wall ${(k * 0.1).toFixed(1)} s`;
  };
}

function isMoveMeasure(measure: Measure): boolean {
  return MOVE_MEASURES.some((m) => m === measure);
}

export const MOVE_STEP = 0.01;

const MOVE_PAUSES = 2;

interface Move {
  readonly kind: 'lift' | 'lower';
  readonly at: number;
}

export function demoMoves(duration: number): Move[] {
  const points = Array.from(
    { length: MOVE_PAUSES },
    (...[, k]) => ((k + 1) * duration) / (MOVE_PAUSES + 1),
  );
  return [
    { kind: 'lift', at: 0 },
    ...points.flatMap((at): Move[] => [
      { kind: 'lower', at },
      { kind: 'lift', at },
    ]),
    { kind: 'lower', at: duration },
  ];
}

/**
 * A lift starts from the rest pose and takes the time of its seeded motion, with no count-in limit,
 * as the set `lift` of `probeFolds()`. A lowering starts from the play pose at its pause point,
 * after the hold. `moveTurn` is the turn rate of the wrist from the sample before, in degrees per
 * second. A shared twist past 180° makes the twist bone, which takes half of it, jump by 180°.
 */
export function probeMoves(role: RoleSource, demos: readonly DemoFile[]): Samples {
  const store = emptySamples();
  const bodyPose = createBodyPose();
  for (const demo of demos) {
    const scene = roleScene(role, demo.bytes);
    const bodies = roleBodies(role, scene);
    if (bodies.length === 0) {
      continue;
    }
    const audible = allAudible(scene.score);
    const buffer = createScenePose(scene.plan);
    for (const move of demoMoves(scene.score.durationSec)) {
      const lead = countInAt(scene.plan.beats, move.at).lengthSec;
      const transport: Transport =
        move.kind === 'lift'
          ? { ...PLAYING, changedAtWall: 10, startSec: move.at }
          : { ...PLAYING, playing: false, changedAtWall: 10, before: PLAYING };
      const span = move.kind === 'lift' ? LIFT_FIT_SEC : transport.holdSec + LOWER_MAX_SEC;
      const from = move.kind === 'lift' ? 0 : transport.holdSec;
      const count = Math.round((span - from) / MOVE_STEP) + 1;
      const last = new Map<string, readonly Quaternion[]>();
      for (let k = 0; k < count; k++) {
        const wall = from + k * MOVE_STEP;
        const song = move.kind === 'lift' ? Math.min(move.at, move.at - lead + wall) : move.at;
        const frame = poseAt(scene.plan, song, 10 + wall, transport, audible, buffer);
        for (const { index, model } of bodies) {
          const pose = index === null ? frame.conductor : frame.players[index];
          if (!pose) {
            continue;
          }
          const rig = model.bodyRig;
          poseBodyBones(rig, model.skeleton, pose.rotations, bodyOffsets(pose), 1, bodyPose);
          const who = bodies.length > 1 ? ` player ${index ?? ''}` : '';
          store.labels.push(
            `${demo.file}${who} ${move.kind} ${move.at.toFixed(2)} s, wall ${(wall - from).toFixed(2)} s`,
          );
          const arms = armBinds(rig);
          for (const side of SIDES) {
            const arm = arms[side];
            const fore = turnOf(bodyPose.matrices, arm.bones.fore);
            const twist = turnOf(bodyPose.matrices, BODY_BONES.indexOf(`forearm_twist_${side}`));
            const hand = turnOf(bodyPose.matrices, arm.bones.hand);
            const foreBind = arm.joints.wrist.clone().sub(arm.joints.elbow).normalize();
            const paw = fore.clone().invert().multiply(hand);
            const turns = [
              fore.clone().invert().multiply(twist),
              twist.clone().invert().multiply(hand),
            ];
            const key = `${index ?? ''} ${side}`;
            const before = last.get(key);
            last.set(key, turns);
            const rate = before
              ? Math.max(...turns.map((turn, j) => turnDegrees(turn, before[j] ?? turn))) /
                MOVE_STEP
              : 0;
            const values = store.values[side];
            // SAFETY: only the pose of an older tree has `twistFadeL`, so the field can be missing.
            const fade = side === 'L' ? ((pose as UnwindPose).twistFadeL ?? 0) : 0;
            const shared = sharedTwist(twistAngle(paw, foreBind), fade);
            values.moveTwist.push(Math.abs((shared * 180) / Math.PI));
            values.moveTurn.push(rate);
          }
        }
      }
    }
  }
  return store;
}

function turnDegrees(a: Quaternion, b: Quaternion): number {
  return (2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180) / Math.PI;
}

const bindKeys = new WeakMap<BodyRig, string>();

function bindKey(rig: BodyRig): string {
  const found = bindKeys.get(rig);
  if (found !== undefined) {
    return found;
  }
  const body = rig.body;
  const round = (value: number): number => Math.round(value * 1e5) / 1e5;
  const arms = SIDES.map((side) => {
    const root = body.heads[`clavicle_${side}`];
    const heads = BIND_BONES.map((bone) =>
      body.heads[`${bone}_${side}`].map((value, i) => round(value - (root[i] ?? 0))),
    );
    const hinge = body.hinges?.[side].map(round) ?? null;
    return { heads, palm: body.palms[side].map(round), hinge };
  });
  const key = createHash('sha256').update(JSON.stringify(arms)).digest('hex').slice(0, 12);
  bindKeys.set(rig, key);
  return key;
}

function isRebind(tree: RoleReport, base: RoleReport | null): boolean {
  return (
    base !== null && tree.bind !== undefined && base.bind !== undefined && tree.bind !== base.bind
  );
}

export function probeRole(
  role: RoleSource,
  demos: readonly DemoFile[],
  step: number,
  grips: Readonly<Record<Side, number>> | null,
): RoleReport {
  const sets: Record<SampleSet, Samples> = {
    rest: emptySamples(),
    play: emptySamples(),
    lift: emptySamples(),
  };
  const found: string[] = [];
  const rolls: Record<Side, number[]> = { L: [], R: [] };
  const palms = palmTurns(role);
  const palmSums: Record<Side, Vector3> = { L: new Vector3(), R: new Vector3() };
  const keys = new Set<string>();
  const ringAt = REBIND_RINGS.map((name) => ARM_RINGS.findIndex((ring) => ring.name === name));
  const widths = (): Record<Side, number[][]> => ({
    L: REBIND_RINGS.map(() => []),
    R: REBIND_RINGS.map(() => []),
  });
  const narrows: Record<SampleSet, Record<Side, number[][]>> = {
    rest: widths(),
    play: widths(),
    lift: widths(),
  };
  for (const demo of demos) {
    const counts: Record<SampleSet, number> = { rest: 0, play: 0, lift: 0 };
    const none = (): Record<Side, number | null> => ({ L: null, R: null });
    const last: Record<SampleSet, Record<Side, number | null>> = {
      rest: none(),
      play: none(),
      lift: none(),
    };
    const rests: Record<Side, Float32Array | null> = { L: null, R: null };
    let plan: ((set: SampleSet, index: number) => string) | null = null;
    const report = probeFolds(role, [demo], step, (...visit) => {
      const [rig, bodyPose, posed, folded, set] = visit;
      const given: string | undefined = visit[5];
      plan ??= given === undefined ? planLabels(role, demo, step) : null;
      const label = given ?? plan?.(set, counts[set]) ?? '';
      counts[set] += 1;
      const arms = armBinds(rig);
      keys.add(bindKey(rig));
      const store = sets[set];
      store.labels.push(label);
      for (const side of SIDES) {
        if (set === 'rest') {
          rests[side] = lowerLengths(arms[side], posed);
        }
        const ringWidths = ringNarrows(arms[side], bodyPose.matrices, posed);
        for (const [k, at] of ringAt.entries()) {
          const width = ringWidths[at] ?? Number.NaN;
          if (Number.isFinite(width)) {
            narrows[set][side][k]?.push(width);
          }
        }
        const sample = measureArm(arms[side], bodyPose.matrices, posed, folded, rests[side]);
        const values = store.values[side];
        for (const measure of MEASURES) {
          if (
            measure !== 'pawJump' &&
            measure !== 'grip' &&
            measure !== 'palm' &&
            !isMoveMeasure(measure)
          ) {
            values[measure].push(sample[measure]);
          }
        }
        const before = set === 'rest' ? null : last[set][side];
        const jump = before === null ? 0 : Math.abs(wrap(sample.pawRoll - before));
        values.pawJump.push(jump > JUMP_ANGLE ? jump : 0);
        last[set][side] = sample.pawRoll;
        const signed = side === 'R' ? -sample.gripRoll : sample.gripRoll;
        if (set === 'play') {
          rolls[side].push(signed);
          palmSums[side].add(new Vector3(...sample.palmOn));
        }
        const palm = palms?.[side];
        const grip = grips?.[side];
        if (set === 'play' && palm) {
          values.palm.push((new Vector3(...sample.palmOn).angleTo(palm) * 180) / Math.PI);
        } else if (set === 'play' && grip !== undefined) {
          values.grip.push(Math.abs(wrap(signed - grip)));
        }
      }
    });
    found.push(...report.demos);
  }
  const all: Record<GateSet, Samples> = { ...sets, move: probeMoves(role, demos) };
  const armStats = (side: Side): ArmStats => {
    const of = (measure: Measure): Partial<Record<GateSet, SetStats>> =>
      Object.fromEntries(
        GATE_SETS.filter((set) => all[set].labels.length > 0).map((set) => [
          set,
          setStats(all[set].values[side][measure], all[set].labels, ARM_LIMITS[measure].up),
        ]),
      );
    return {
      folds: of('folds'),
      twist: of('twist'),
      foreTwist: of('foreTwist'),
      flat: of('flat'),
      pawTwist: of('pawTwist'),
      pawSwing: of('pawSwing'),
      pawJump: of('pawJump'),
      stretch: of('stretch'),
      grip: of('grip'),
      palm: of('palm'),
      moveTwist: of('moveTwist'),
      moveTurn: of('moveTurn'),
    };
  };
  const ringWidth = (side: Side, k: number): number =>
    Math.min(
      ...SAMPLE_SETS.map((set) => {
        const sorted = (narrows[set][side][k] ?? []).toSorted((a, b) => a - b);
        return sorted.length > 0 ? quantile(sorted, 0.05) : Infinity;
      }),
    );
  const ringsOf = (side: Side): Readonly<Record<RebindRing, number>> => ({
    elbow: ringWidth(side, REBIND_RINGS.indexOf('elbow')),
    wrist: ringWidth(side, REBIND_RINGS.indexOf('wrist')),
  });
  const report: RoleReport = {
    demos: found,
    arms: { L: armStats('L'), R: armStats('R') },
    bind: [...keys].toSorted().join(' '),
    rings: { L: ringsOf('L'), R: ringsOf('R') },
  };
  const medians = { L: angleMedian(rolls.L), R: angleMedian(rolls.R) };
  if (medians.L === null || medians.R === null) {
    return report;
  }
  const mean = (side: Side): Vec3 => {
    const { x, y, z } = palmSums[side].clone().normalize();
    const round = (k: number): number => Math.round(k * 1000) / 1000;
    return [round(x), round(y), round(z)];
  };
  return {
    ...report,
    grips: { L: Math.round(medians.L), R: Math.round(medians.R) },
    palms: { L: mean('L'), R: mean('R') },
  };
}

function gripLines(
  reports: readonly { readonly role: string; readonly tree: RoleReport | null }[],
): string[] {
  const lines = reports.flatMap(({ role, tree }) =>
    tree?.grips && !ACCEPTED_GRIPS.has(role)
      ? [`  ['${role}', { L: ${tree.grips.L}, R: ${tree.grips.R} }],`]
      : [],
  );
  if (lines.length === 0) {
    return [];
  }
  return [
    'The roles below have no entry in ACCEPTED_GRIPS. A ready entry from the median grip of each arm in the play, in the frame of the posed forearm:',
    '',
    ...lines,
  ];
}

/**
 * From the role that plays its own hold of an instrument whose shared hold takes the palm turn
 * ({@link sharedPaws}): the mean palm of each paw in the play, as the line of the map.
 */
function palmLines(
  reports: readonly { readonly role: string; readonly tree: RoleReport | null }[],
): string[] {
  const lines = reports.flatMap(({ role, tree }) => {
    const source = findRole(role);
    if (!tree?.palms || source?.kind !== 'player' || ACCEPTED_PALMS.has(source.instrument)) {
      return [];
    }
    const own = sharedPaws(source);
    const shared = tubePaws(windHolds(source, true));
    if (own.L || own.R || !(shared.L || shared.R)) {
      return [];
    }
    const { L, R } = tree.palms;
    return [`  ['${source.instrument}', { L: [${L.join(', ')}], R: [${R.join(', ')}] }],`];
  });
  if (lines.length === 0) {
    return [];
  }
  return [
    'The instruments below have no entry in ACCEPTED_PALMS. A ready entry from the mean palm of each paw of the own player in the play, in the axes of the instrument:',
    '',
    ...lines,
  ];
}

/**
 * The value of {@link ArmLimit.stat} of the worst sample set, with the set. `stats` is `undefined`
 * for a JSON text of a tool before the measure.
 */
function gateValue(
  stats: Partial<Record<GateSet, SetStats>> | undefined,
  limit: ArmLimit,
): { readonly value: number; readonly set: GateSet } | null {
  let found: { readonly value: number; readonly set: GateSet } | null = null;
  for (const set of GATE_SETS) {
    const of = stats?.[set];
    if (!of || of.samples === 0) {
      continue;
    }
    const value = of[limit.stat];
    if (!found || (limit.up ? value > found.value : value < found.value)) {
      found = { value, set };
    }
  }
  return found;
}

export type Verdict = 'PASS' | 'OPEN' | 'WORSE' | 'REBIND' | 'FAIL';

const NEAR_LIMIT = 0.8;

/**
 * A value that is worse than the base by more than the margin fails past {@link NEAR_LIMIT} of its
 * limit, because a goal on one measure can move a twist to a joint that no goal measures. Inside
 * that share, it is `WORSE`, which stops nothing. A value over its limit fails when the base has no
 * value or is within the limit, and else it is open: a known item that the change does not make
 * worse. A value with `rebind` takes only its limit: it fails over the limit, and is `REBIND` when
 * the margin alone would fail it.
 */
export function verdictOf(
  value: number,
  base: number | null,
  limit: ArmLimit,
  rebind = false,
): Verdict {
  const over = (v: number): boolean => (limit.up ? v > limit.limit : v < limit.limit);
  const near = limit.up ? value > NEAR_LIMIT * limit.limit : value < limit.limit / NEAR_LIMIT;
  const worse =
    base !== null &&
    limit.margin !== null &&
    (limit.up ? value - base : base - value) > limit.margin;
  if (rebind) {
    if (over(value)) {
      return 'FAIL';
    }
    return worse ? 'REBIND' : 'PASS';
  }
  if ((worse && near) || (over(value) && (base === null || !over(base)))) {
    return 'FAIL';
  }
  if (over(value)) {
    return 'OPEN';
  }
  return worse ? 'WORSE' : 'PASS';
}

export interface GateRow {
  readonly role: string;
  readonly side: Side;
  readonly measure: Measure;
  readonly set: GateSet;
  readonly stats: SetStats;
  readonly value: number;
  readonly base: number | null;
  readonly verdict: Verdict;
}

const NO_STATS: SetStats = {
  samples: 0,
  p50: Number.NaN,
  p95: Number.NaN,
  p5: Number.NaN,
  share: 0,
  worst: Number.NaN,
  at: '',
  view: '',
};

/**
 * An arm with play samples and no grip value or palm value has no entry in {@link ACCEPTED_GRIPS}:
 * its grip is `OPEN`, with no value, until the entry is accepted from the crops ({@link
 * gripLines}).
 */
export function gateRows(role: string, tree: RoleReport, base: RoleReport | null): GateRow[] {
  const rebind = isRebind(tree, base);
  const fromBind = (measure: Measure): boolean => BIND_MEASURES.some((m) => m === measure);
  return SIDES.flatMap((side) =>
    MEASURES.flatMap((measure): GateRow[] => {
      const limit = ARM_LIMITS[measure];
      const stats = tree.arms[side][measure];
      const found = gateValue(stats, limit);
      const of = found ? stats[found.set] : undefined;
      if (!found || !of) {
        const noEntry =
          measure === 'grip' && tree.grips && !gateValue(tree.arms[side].palm, ARM_LIMITS.palm);
        return noEntry
          ? [
              {
                role,
                side,
                measure,
                set: 'play',
                stats: NO_STATS,
                value: Number.NaN,
                base: null,
                verdict: 'OPEN',
              },
            ]
          : [];
      }
      const baseStats: ArmStats[Measure] | undefined = base?.arms[side][measure];
      const before = baseStats ? gateValue(baseStats, limit) : null;
      const value = found.value;
      const baseValue = before?.value ?? null;
      const verdict = verdictOf(value, baseValue, limit, rebind && fromBind(measure));
      return [{ role, side, measure, set: found.set, stats: of, value, base: baseValue, verdict }];
    }),
  );
}

function show(value: number | null, measure: Measure): string {
  if (value === null || !Number.isFinite(value)) {
    return '-';
  }
  const limit = ARM_LIMITS[measure];
  return limit.stat === 'share' ? `${(100 * value).toFixed(1)}%` : value.toFixed(limit.digits);
}

function summaryLines(rows: readonly GateRow[], base: boolean): string[] {
  const head = MEASURES.map((m) => `${ARM_LIMITS[m].name} (${show(ARM_LIMITS[m].limit, m)})`);
  const lines = [
    `| Role | Arm | ${head.join(' | ')} | Verdict |`,
    `|---|---|${MEASURES.map(() => '---').join('|')}|---|`,
  ];
  const keys = [...new Set(rows.map((row) => `${row.role} ${row.side}`))];
  for (const key of keys) {
    const own = rows.filter((row) => `${row.role} ${row.side}` === key);
    const cells = MEASURES.map((measure) => {
      const row = own.find((r) => r.measure === measure);
      if (!row) {
        return '-';
      }
      const was = base ? ` (${show(row.base, measure)})` : '';
      const mark = row.verdict === 'PASS' ? '' : ` ${row.verdict}`;
      return `${show(row.value, measure)}${was}${mark}`;
    });
    const worst =
      (['FAIL', 'OPEN', 'WORSE', 'REBIND'] as const).find((v) =>
        own.some((r) => r.verdict === v),
      ) ?? 'PASS';
    const [role = '', side = ''] = key.split(' ');
    lines.push(`| ${role} | ${side} | ${cells.join(' | ')} | ${worst} |`);
  }
  return lines;
}

/**
 * The flat share of a rebind counts from another bind ring, so these widths compare the skin in
 * place of it. In centimeters.
 */
function rebindLines(
  reports: readonly {
    readonly role: string;
    readonly tree: RoleReport | null;
    readonly base: RoleReport | null;
  }[],
): string[] {
  const inCm = (value: number | undefined): string =>
    Number.isFinite(value) ? (100 * (value ?? 0)).toFixed(2) : '-';
  const rows = reports.flatMap(({ role, tree, base }) =>
    tree && isRebind(tree, base)
      ? SIDES.map((side) => {
          const cells = REBIND_RINGS.map(
            (ring) => `${inCm(tree.rings?.[side][ring])} (${inCm(base?.rings?.[side][ring])})`,
          );
          return `| ${role} | ${side} | ${tree.bind ?? '-'} (${base?.bind ?? '-'}) | ${cells.join(' | ')} |`;
        })
      : [],
  );
  if (rows.length === 0) {
    return [];
  }
  return [
    `The bodies of the roles below bind their arms in another pose than the base. Each value of ${BIND_MEASURES.map((m) => ARM_LIMITS[m].name).join(', ')} takes only its limit, and REBIND marks a value that the margin alone fails. The narrow axis p5 of the elbow ring and the wrist ring, in cm with the base in parentheses, compares the skin in place of the flat share:`,
    '',
    `| Role | Arm | Bind (base) | ${REBIND_RINGS.map((ring) => `${ring} cm`).join(' | ')} |`,
    `|---|---|---|${REBIND_RINGS.map(() => '---:').join('|')}|`,
    ...rows,
  ];
}

interface GateValue {
  readonly measure: Measure;
  readonly set: GateSet;
  readonly value: number;
  readonly base: number | null;
  readonly verdict: Verdict;
}

interface GateLine {
  readonly role: string;
  readonly side: Side;
  readonly verdict: Verdict;
  readonly values: readonly GateValue[];
  readonly rings: Readonly<Record<RebindRing, number | null>> | null;
}

interface GateFile {
  readonly version: number;
  readonly base: string | null;
  readonly lines: readonly GateLine[];
}

const GATE_FILE_FORMAT = 1;

const VERDICT_ORDER: readonly Verdict[] = ['FAIL', 'OPEN', 'WORSE', 'REBIND', 'PASS'];

function gateFile(
  rows: readonly GateRow[],
  reports: readonly { readonly role: string; readonly tree: RoleReport | null }[],
  base: string | null,
): GateFile {
  const keys = [...new Set(rows.map((row) => `${row.role} ${row.side}`))];
  const lines = keys.map((key): GateLine => {
    const own = rows.filter((row) => `${row.role} ${row.side}` === key);
    const first = own[0];
    const role = first?.role ?? '';
    const side = first?.side ?? 'L';
    const rings = reports.find((report) => report.role === role)?.tree?.rings?.[side];
    const width = (value: number | undefined): number | null =>
      value !== undefined && Number.isFinite(value) ? value : null;
    return {
      role,
      side,
      verdict: VERDICT_ORDER.find((v) => own.some((row) => row.verdict === v)) ?? 'PASS',
      values: own.map(({ measure, set, value, base: was, verdict }) => ({
        measure,
        set,
        value,
        base: was,
        verdict,
      })),
      rings: rings ? { elbow: width(rings.elbow), wrist: width(rings.wrist) } : null,
    };
  });
  return { version: GATE_FILE_FORMAT, base, lines };
}

export function compareLines(before: GateFile, now: GateFile, name: string): string[] {
  const rows: string[] = [];
  const key = (line: GateLine): string => `${line.role} ${line.side}`;
  const lines = [...before.lines, ...now.lines];
  const keys = [...new Set(lines.map(key))];
  for (const k of keys) {
    const was = before.lines.find((line) => key(line) === k);
    const is = now.lines.find((line) => key(line) === k);
    const [role = '', side = ''] = k.split(' ');
    if (!was || !is) {
      rows.push(
        `| ${role} | ${side} | line | ${was ? was.verdict : '-'} | ${is ? is.verdict : '-'} |`,
      );
      continue;
    }
    for (const measure of MEASURES) {
      const old = was.values.find((v) => v.measure === measure);
      const value = is.values.find((v) => v.measure === measure);
      const text = (v: GateValue | undefined): string =>
        v ? `${show(v.value, measure)} ${v.verdict}` : '-';
      if (text(old) !== text(value)) {
        rows.push(
          `| ${role} | ${side} | ${ARM_LIMITS[measure].name} | ${text(old)} | ${text(value)} |`,
        );
      }
    }
    for (const ring of REBIND_RINGS) {
      const old = cm(was.rings?.[ring] ?? undefined);
      const width = cm(is.rings?.[ring] ?? undefined);
      if (old !== width) {
        rows.push(`| ${role} | ${side} | ${ring} ring cm | ${old} | ${width} |`);
      }
    }
  }
  if (rows.length === 0) {
    return [`No value of the gate changed against ${name}.`];
  }
  return [
    `The values of the gate that changed against ${name} (base ${before.base ?? 'none'}), with the value and the verdict:`,
    '',
    `| Role | Arm | Measure | ${name} | This run |`,
    '|---|---|---|---|---|',
    ...rows,
  ];
}

async function readGateFile(path: string): Promise<GateFile> {
  // SAFETY: the file comes from --json of this tool, and the check below reads its version.
  const file = JSON.parse(await readFile(path, 'utf8')) as Partial<GateFile>;
  if (file.version !== GATE_FILE_FORMAT || !Array.isArray(file.lines)) {
    throw new Error(`The file ${path} has no lines of the gate of format ${GATE_FILE_FORMAT}.`);
  }
  return { version: file.version, base: file.base ?? null, lines: file.lines };
}

function ringLines(
  reports: readonly {
    readonly role: string;
    readonly tree: RoleReport | null;
    readonly base: RoleReport | null;
  }[],
  base: boolean,
): string[] {
  const rows = reports.flatMap(({ role, tree, base: before }) =>
    tree
      ? SIDES.map((side) => {
          const cells = REBIND_RINGS.map((ring) => {
            const was = base ? ` (${cm(before?.rings?.[side][ring] ?? undefined)})` : '';
            return `${cm(tree.rings?.[side][ring] ?? undefined)}${was}`;
          });
          return `| ${role} | ${side} | ${cells.join(' | ')} |`;
        })
      : [],
  );
  return [
    `The narrow axis p5 of the elbow ring and the wrist ring of each arm, in cm${base ? ', with the base in parentheses' : ''}:`,
    '',
    `| Role | Arm | ${REBIND_RINGS.map((ring) => `${ring} cm`).join(' | ')} |`,
    `|---|---|${REBIND_RINGS.map(() => '---:').join('|')}|`,
    ...rows,
  ];
}

export function variantLines(
  blocks: readonly { readonly name: string; readonly rows: readonly GateRow[] }[],
  base: boolean,
): string[] {
  const [head = '', rule = ''] = summaryLines([], base);
  return [
    `| Variant ${head}`,
    `|---${rule}`,
    ...blocks.flatMap(({ name, rows }) =>
      summaryLines(rows, base)
        .slice(2)
        .map((line) => `| ${name} ${line}`),
    ),
  ];
}

function detailLines(rows: readonly GateRow[]): string[] {
  const lines = [
    '| Role | Arm | Measure | Set | Samples | p50 | p95 or p5 | Share > 0 | Worst (demo, time) | Value | Limit | Base | Verdict |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    const limit = ARM_LIMITS[row.measure];
    const raw = (value: number): string =>
      Number.isFinite(value) ? value.toFixed(limit.stat === 'share' ? 0 : limit.digits) : '-';
    const tail = limit.up ? row.stats.p95 : row.stats.p5;
    lines.push(
      `| ${row.role} | ${row.side} | ${limit.name} | ${row.set} | ${row.stats.samples} | ${raw(row.stats.p50)} | ${raw(tail)} | ${(100 * row.stats.share).toFixed(1)}% | ${raw(row.stats.worst)} at ${row.stats.at || '-'} | ${show(row.value, row.measure)} | ${show(limit.limit, row.measure)} | ${show(row.base, row.measure)} | ${row.verdict} |`,
    );
  }
  return lines;
}

export interface CheckArgs {
  readonly roles: readonly string[];
  readonly base: string | null;
  readonly shared: readonly string[];
  readonly midi: readonly string[];
  readonly own: readonly string[];
  readonly variants: readonly ArmVariant[];
  readonly views: string | null;
  readonly viewsAll: boolean;
  readonly jobs: number;
  readonly long: boolean;
  readonly trace: TraceRange | null;
  readonly step: number | null;
  readonly states: readonly string[];
  readonly explain: Explained | null;
  readonly json: string | null;
  readonly world: boolean;
  readonly rings: boolean;
  readonly compare: string | null;
}

const USAGE =
  'Usage: pnpm arm-check <role>... | --all [--base <ref>] [--set <changes>]... [--variant <name> [--set <changes>]...]... [--glb <file>] [--views <dir> [--views-all]] [--demo <id>]... [--midi <path>]... [--step <seconds>] [--jobs <n>] [--long] [--states <ref>,...] [--json <file>] [--compare <file>] [--rings], or pnpm arm-check <role>... | --all --world --base <ref> [--set <changes>]... [--glb <file>], or pnpm arm-check <role> --trace <demo>:[lift]<from>-<to> [--midi <path>] [--step <seconds>] [--set <changes>]..., or pnpm arm-check <role> --explain <stretch | flat> [--demo <id>]... [--midi <path>]... [--step <seconds>] [--set <changes>]... [--glb <file>]';

interface ArmVariant {
  readonly name: string;
  readonly sets: readonly string[];
}

function variantGroups(args: readonly string[]): ArmVariant[] {
  if (!args.includes('--variant')) {
    return [];
  }
  const variants: { readonly name: string; readonly sets: string[] }[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = args[i + 1];
    if (arg !== '--variant' && arg !== '--set') {
      continue;
    }
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`The option ${arg} takes a value.\n${USAGE}`);
    }
    i++;
    if (arg === '--variant') {
      if (variants.some((variant) => variant.name === value)) {
        throw new Error(`The variant ${value} comes more than one time.`);
      }
      variants.push({ name: value, sets: [] });
      continue;
    }
    const current = variants.at(-1);
    if (!current) {
      throw new Error(
        `With --variant, each --set goes after a --variant, and "--set ${value}" comes before the first one.\n${USAGE}`,
      );
    }
    current.sets.push(value);
  }
  return variants;
}

/**
 * Each role takes the body of the file in a child of its own ({@link childMain}), so each role must
 * have the animal of the file: a role of the species of the file, such as `clarinetist` for a file
 * of the wolf, or a recast role of that species, such as `violinist@wolf`.
 */
function checkGlbRoles(roles: readonly string[]): void {
  const animals = roles.map((role) => {
    const source = findRole(role);
    try {
      return { role, animal: source ? roleAnimal(source) : null };
    } catch {
      return { role, animal: null };
    }
  });
  const kinds = new Set(animals.map(({ animal }) => animal));
  if (kinds.size !== 1 || kinds.has(null)) {
    const list = animals.map(({ role, animal }) => `${role} (${animal ?? 'no body'})`);
    throw new Error(
      `The option --glb takes the roles of one animal, the animal of the file, and the recast roles <role>@<species> of its species. The roles and their animals are: ${list.join(', ')}.`,
    );
  }
}

function checkArgs(args: readonly string[]): CheckArgs {
  const valued = new Set([
    '--base',
    '--set',
    '--variant',
    '--glb',
    '--views',
    '--demo',
    '--midi',
    '--step',
    '--jobs',
    '--trace',
    '--states',
    '--explain',
    '--json',
    '--compare',
  ]);
  const flags = new Set(['--all', '--views-all', '--long', '--world', '--rings']);
  const roles: string[] = [];
  const values = new Map<string, string[]>();
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (valued.has(arg)) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`The option ${arg} takes a value.\n${USAGE}`);
      }
      values.set(arg, [...(values.get(arg) ?? []), value]);
      i++;
    } else if (flags.has(arg)) {
      seen.add(arg);
    } else if (arg.startsWith('--')) {
      throw new Error(`The option ${arg} is not known.\n${USAGE}`);
    } else {
      roles.push(arg);
    }
  }
  const all = seen.has('--all');
  if (all === roles.length > 0) {
    throw new Error(`Give roles or --all, not both and not none.\n${USAGE}`);
  }
  const unknown = roles.filter((role) => !isRole(role));
  if (unknown.length > 0) {
    throw new Error(
      `No role has the name ${unknown.join(', ')}. The roles are: ${[...FOLD_ROLES.keys()].join(', ')}, and the recast roles <role>@<species>.`,
    );
  }
  const glb = values.get('--glb')?.[0] ?? null;
  const chosen = all ? [...FOLD_ROLES.keys()] : roles;
  if (glb !== null) {
    checkGlbRoles(chosen);
  }
  const jobs = Number(values.get('--jobs')?.[0] ?? 4);
  if (!Number.isInteger(jobs) || jobs < 1) {
    throw new Error('The option --jobs takes a whole number above 0.');
  }
  const views = values.get('--views')?.[0] ?? null;
  if (views !== null && (glb !== null || values.has('--set'))) {
    throw new Error('The option --views renders the working tree, so --set and --glb do not go.');
  }
  if (views !== null && values.has('--midi')) {
    throw new Error('The option --views renders the demos of the app, so --midi does not go.');
  }
  const midi = (values.get('--midi') ?? []).map((path) => resolve(path));
  const lost = midi.filter((path) => !existsSync(path));
  if (lost.length > 0) {
    throw new Error(`The MIDI file ${lost.join(', ')} of --midi does not exist.`);
  }
  const stepText = values.get('--step')?.[0] ?? null;
  const step = stepText === null ? null : Number(stepText);
  if (step !== null && !(step > 0)) {
    throw new Error('The step must be a number of seconds above 0.');
  }
  const traceText = values.get('--trace')?.[0] ?? null;
  const trace = traceText === null ? null : traceRange(traceText);
  const gateOnly = ['--base', '--glb', '--views', '--demo', '--jobs'].filter((o) => values.has(o));
  if (trace && (chosen.length !== 1 || all || gateOnly.length > 0 || seen.has('--long'))) {
    throw new Error(
      `The option --trace takes one role, --step, and --set, and no --all, --long, or ${gateOnly.join(', ') || 'option of the gate'}.\n${USAGE}`,
    );
  }
  const states = (values.get('--states')?.[0] ?? '').split(',').filter((ref) => ref !== '');
  const stateless = ['--base', '--glb', '--views', '--set', '--trace'].filter((o) => values.has(o));
  if (values.has('--states') && (states.length === 0 || stateless.length > 0)) {
    throw new Error(
      `The option --states takes commits separated by commas, and no ${stateless.join(', ') || 'empty list'}.\n${USAGE}`,
    );
  }
  const explainText = values.get('--explain')?.[0] ?? null;
  const explain = EXPLAINED.find((measure) => measure === explainText) ?? null;
  if (explainText !== null && explain === null) {
    throw new Error(`The option --explain takes ${EXPLAINED.join(' or ')}.\n${USAGE}`);
  }
  const unexplained = ['--base', '--views', '--jobs', '--trace', '--states'].filter((o) =>
    values.has(o),
  );
  if (explain && (chosen.length !== 1 || all || unexplained.length > 0 || seen.has('--long'))) {
    throw new Error(
      `The option --explain takes one role, --demo, --step, --set, and --glb, and no --all, --long, or ${unexplained.join(', ') || 'option of the gate'}.\n${USAGE}`,
    );
  }
  const lineless = ['--trace', '--explain', '--states', '--variant'].filter((o) => values.has(o));
  if ((values.has('--json') || values.has('--compare')) && lineless.length > 0) {
    throw new Error(
      `The options --json and --compare take the lines of the gate, and no ${lineless.join(', ')}.\n${USAGE}`,
    );
  }
  const worldless = ['--trace', '--explain', '--states', '--variant', '--views', '--json'];
  const notWorld = worldless.filter((o) => values.has(o));
  if (seen.has('--world') && (!values.has('--base') || notWorld.length > 0)) {
    throw new Error(
      `The option --world takes --base, and no ${notWorld.join(', ') || 'option of another mode'}.\n${USAGE}`,
    );
  }
  const variants = variantGroups(args);
  const single = ['--trace', '--explain', '--states', '--views'].filter((o) => values.has(o));
  if (variants.length > 0 && single.length > 0) {
    throw new Error(`The option --variant goes with none of ${single.join(', ')}.\n${USAGE}`);
  }
  for (const variant of variants) {
    setHolds(variant.sets.join(';')).undo();
  }
  const pairs = (name: string): string[] => (values.get(name) ?? []).flatMap((v) => [name, v]);
  return {
    roles: chosen,
    base: values.get('--base')?.[0] ?? null,
    shared: [...pairs('--demo'), ...midi.flatMap((path) => ['--midi', path]), ...pairs('--step')],
    midi,
    own: [
      ...(variants.length > 0 ? [] : pairs('--set')),
      ...(glb === null ? [] : ['--glb', resolve(glb)]),
    ],
    variants,
    views,
    viewsAll: seen.has('--views-all'),
    jobs,
    long: seen.has('--long'),
    trace,
    step,
    states,
    explain,
    json: values.has('--json') ? resolve(values.get('--json')?.[0] ?? '') : null,
    world: seen.has('--world'),
    rings: seen.has('--rings'),
    compare: values.has('--compare') ? resolve(values.get('--compare')?.[0] ?? '') : null,
  };
}

export interface TraceRange {
  readonly demo: string;
  /** True for wall times from the press of play, as the sample set `lift` takes them. */
  readonly lift: boolean;
  readonly from: number;
  readonly to: number;
}

export function traceRange(text: string): TraceRange {
  const found = /^([^:]+):(lift)?(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/.exec(text);
  const [, name = '', lift, from = '', to = ''] = found ?? [];
  if (!found || !(Number(to) > Number(from)) || (lift !== undefined && Number(from) < 0)) {
    throw new Error(
      `The option --trace takes <demo>:<from>-<to> in song seconds or <demo>:lift<from>-<to> in wall seconds of the lift from 0, with the end after the start, such as beethoven-1:12-13 or beethoven-1:lift0-0.4, and not "${text}".`,
    );
  }
  return {
    demo: name.endsWith('.mid') ? name : `${name}.mid`,
    lift: lift !== undefined,
    from: Number(from),
    to: Number(to),
  };
}

function wholeDegrees(angle: number): string {
  return String(Math.round(angle) + 0);
}

export const TRACE_STEP = 0.01;

const TRACE_LINES = 5000;

/**
 * The gate keeps its own reader, because it runs in the probe tree of an older commit too ({@link
 * GATE_SCRIPTS}), whose `probeDemos()` does not read these files.
 */
function userFiles(paths: readonly string[]): DemoFile[] {
  return paths.map((path) => {
    const bytes = new Uint8Array(readFileSync(path));
    const id = basename(path).replace(/(\.midi?)+$/i, '');
    return { file: `${id}.mid`, id, bytes, source: bytes };
  });
}

async function gateDemos(
  asked: readonly string[],
  midi: readonly string[],
  strict: boolean,
): Promise<DemoFile[]> {
  const users = userFiles(midi);
  const all = [...(await probeDemos()), ...users];
  const chosen = [
    ...asked.map((id) => (id.endsWith('.mid') ? id : `${id}.mid`)),
    ...users.map((user) => user.file),
  ];
  const unknown = chosen.filter((file) => !all.some((demo) => demo.file === file));
  if (strict && unknown.length > 0) {
    throw new Error(`No demo has the name ${unknown.join(', ')}.`);
  }
  return chosen.length > 0 ? all.filter((demo) => chosen.includes(demo.file)) : all;
}

/**
 * A play sample poses the song time as `probeFolds()` does, and a lift sample the wall time from
 * the press of play. The modules of the pose load only here, so the gate imports no more exports of
 * an old tree.
 */
export async function traceLines(
  role: string,
  range: TraceRange,
  step: number,
  midi: readonly string[] = [],
): Promise<string[]> {
  const source = findRole(role);
  const all = [...(await probeDemos()), ...userFiles(midi)];
  const demo = all.find((d) => d.file === range.demo);
  const scene = demo && source ? roleScene(source, demo.bytes) : null;
  const [body] = source && scene ? roleBodies(source, scene) : [];
  if (!source || !scene || !body) {
    const withRole = source
      ? all
          .filter((d) => roleBodies(source, roleScene(source, d.bytes)).length > 0)
          .map((d) => d.file)
      : [];
    throw new Error(
      `The demo ${range.demo} has no body of the ${role}. The demos with the role are: ${withRole.join(', ') || 'none'}.`,
    );
  }
  const rig = body.model.bodyRig;
  const count = Math.floor((range.to - range.from) / step + 1e-6) + 1;
  if (count > TRACE_LINES) {
    throw new Error(
      `The trace has ${count} steps, above ${TRACE_LINES}. Give a shorter range or a larger --step.`,
    );
  }
  const start = -countInAt(scene.plan.beats, 0).lengthSec;
  const audible = allAudible(scene.score);
  const buffer = createScenePose(scene.plan);
  const lift = { ...PLAYING, changedAtWall: 10 };
  const grips = ACCEPTED_GRIPS.get(role) ?? null;
  const arms = armBinds(rig);
  const player = body.index === null ? 'the conductor' : `the player ${body.index}`;
  const kind = range.lift ? 'wall times of the lift' : 'song times';
  const lines = [
    `Paw trace of the ${role} (${player}) in ${range.demo}, ${kind} ${range.from} s to ${range.to} s at steps of ${step} s. In degrees: the signed paw twist on the forearm from the bind, its change from the line before (JUMP above ${JUMP_ANGLE}°), the paw swing, the signed turn of the grip in the frame of the posed forearm from the accepted grip (the right arm with its sign turned), and the forearm twist.`,
    '',
    `| ${range.lift ? 'Wall' : 'Song'} s | ${SIDES.map((s) => `${s} twist | ${s} change | ${s} swing | ${s} grip | ${s} forearm`).join(' | ')} |`,
    `|---|${SIDES.map(() => '---|---|---|---|---').join('|')}|`,
  ];
  const last: Record<Side, number | null> = { L: null, R: null };
  for (let k = 0; k < count; k++) {
    const time = range.from + k * step;
    const song = range.lift ? Math.min(0, start + time) : time;
    const wall = range.lift ? 10 + time : 10 + time - start;
    const frame = poseAt(scene.plan, song, wall, range.lift ? lift : PLAYING, audible, buffer);
    const pose = body.index === null ? frame.conductor : frame.players[body.index];
    if (!pose) {
      continue;
    }
    const bodyPose = poseBodyBones(
      rig,
      body.model.skeleton,
      pose.rotations,
      bodyOffsets(pose),
      1,
      createBodyPose(),
    );
    const posed = skinBodyMesh(rig.mesh, bodyPose);
    const cells = SIDES.map((side) => {
      const sample = measureArm(arms[side], bodyPose.matrices, posed, [], null);
      const before = last[side];
      const change = before === null ? 0 : wrap(sample.pawRoll - before);
      last[side] = sample.pawRoll;
      const signed = side === 'R' ? -sample.gripRoll : sample.gripRoll;
      const grip = grips ? wholeDegrees(wrap(signed - grips[side])) : '-';
      const jump = Math.abs(change) > JUMP_ANGLE ? ' JUMP' : '';
      return `${wholeDegrees(sample.pawRoll)} | ${wholeDegrees(change)}${jump} | ${wholeDegrees(sample.pawSwing)} | ${grip} | ${wholeDegrees(sample.foreTwist)}`;
    });
    lines.push(`| ${time.toFixed(2)} | ${cells.join(' | ')} |`);
  }
  return lines;
}

export const GATE_STEP = 0.25;

const EXPLAINED = ['stretch', 'flat'] as const;

type Explained = (typeof EXPLAINED)[number];

const EXPLAIN_EDGES = 8;

interface ArmParts {
  readonly lengths: Float32Array;
  readonly narrows: readonly number[];
}

interface ExplainSample {
  readonly label: string;
  readonly set: SampleSet;
  readonly rest: number;
  readonly bind: number;
}

interface PartSample {
  readonly sample: ExplainSample;
  readonly parts: ArmParts;
  readonly rest: ArmParts | null;
  readonly arm: ArmBind;
  readonly mesh: Pick<BodyMesh, 'joints' | 'weights'>;
}

function ringNarrows(
  arm: ArmBind,
  matrices: ArrayLike<number>,
  posed: ArrayLike<number>,
): number[] {
  const { shoulder, elbow, upperAxis, foreAxis } = armAxes(arm, matrices);
  return arm.rings.map((ring) => {
    if (!(ring.narrow > 0) || ring.along.length <= 2) {
      return Number.NaN;
    }
    const upper = ring.ring.bone === 'upper';
    const axis = upper ? upperAxis : foreAxis;
    const radials = ringRadials(ring, posed, upper ? shoulder : elbow, axis);
    return narrowAxis(Float32Array.from(radials), axis);
  });
}

function partValue(
  measure: Explained,
  arm: ArmBind,
  parts: ArmParts,
  reference: ArmParts | null,
): number {
  if (measure === 'stretch') {
    const from = reference?.lengths ?? arm.lengths;
    let most = 0;
    for (let k = 0; k < arm.lengths.length; k++) {
      most = Math.max(most, (parts.lengths[k] ?? 0) - (from[k] ?? 0));
    }
    return most / arm.upper;
  }
  let least = Infinity;
  for (const [i, ring] of arm.rings.entries()) {
    const from = reference ? (reference.narrows[i] ?? Number.NaN) : ring.narrow;
    const share = (parts.narrows[i] ?? Number.NaN) / from;
    if (Number.isFinite(share)) {
      least = Math.min(least, share);
    }
  }
  return Number.isFinite(least) ? least : 1;
}

function edgeBone(mesh: Pick<BodyMesh, 'joints' | 'weights'>, a: number, b: number): string {
  const sums = new Map<number, number>();
  for (const v of [a, b]) {
    for (let k = 0; k < 4; k++) {
      const joint = mesh.joints[v * 4 + k] ?? -1;
      sums.set(joint, (sums.get(joint) ?? 0) + (mesh.weights[v * 4 + k] ?? 0));
    }
  }
  const [joint = -1] = [...sums].toSorted((x, y) => y[1] - x[1])[0] ?? [];
  return BODY_BONES[joint] ?? `joint ${joint}`;
}

function edgeEnds(arm: ArmBind, k: number): [number, number] {
  const face = Math.floor(k / 3);
  return [arm.lower[k] ?? 0, arm.lower[face * 3 + ((k + 1) % 3)] ?? 0];
}

function cm(meters: number | undefined): string {
  return meters === undefined || !Number.isFinite(meters) ? '-' : (meters * 100).toFixed(2);
}

function stretchRows(worst: PartSample): string[] {
  const { arm, parts, rest, mesh } = worst;
  const from = rest?.lengths ?? arm.lengths;
  const share = (meters: number): string => (meters / arm.upper).toFixed(3);
  const order = Array.from(arm.lengths, (...[, k]) => k).toSorted(
    (x, y) => (parts.lengths[y] ?? 0) - (from[y] ?? 0) - ((parts.lengths[x] ?? 0) - (from[x] ?? 0)),
  );
  const edges = new Map<string, { readonly k: number; readonly faces: number[] }>();
  for (const k of order) {
    const [a, b] = edgeEnds(arm, k);
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    const face = arm.lowerFaces[Math.floor(k / 3)] ?? -1;
    const found = edges.get(key);
    if (found) {
      found.faces.push(face);
    } else if (edges.size < EXPLAIN_EDGES) {
      edges.set(key, { k, faces: [face] });
    }
  }
  const lines = [
    '| Faces | Edge | Bone | Sample cm | Rest cm | Bind cm | From the rest | From the bind | Rest from the bind |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|',
  ];
  for (const [key, { k, faces }] of edges) {
    const [a, b] = edgeEnds(arm, k);
    const sample = parts.lengths[k] ?? 0;
    const bind = arm.lengths[k] ?? 0;
    const restLength = rest?.lengths[k];
    const cells = [
      faces.join(', '),
      key,
      edgeBone(mesh, a, b),
      cm(sample),
      cm(restLength),
      cm(bind),
      restLength === undefined ? '-' : share(sample - restLength),
      share(sample - bind),
      restLength === undefined ? '-' : share(restLength - bind),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

function flatRows(worst: PartSample, side: Side): string[] {
  const { arm, parts, rest } = worst;
  const ratio = (value: number | undefined, from: number | undefined): string => {
    const share = (value ?? Number.NaN) / (from ?? Number.NaN);
    return Number.isFinite(share) ? share.toFixed(3) : '-';
  };
  const rings = [...arm.rings.entries()].toSorted(
    ([x, a], [y, b]) =>
      ((parts.narrows[x] ?? Number.NaN) / a.narrow || Infinity) -
      ((parts.narrows[y] ?? Number.NaN) / b.narrow || Infinity),
  );
  const lines = [
    '| Ring | Bone | Sample cm | Rest cm | Bind cm | From the rest | From the bind | Rest from the bind |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
  ];
  for (const [i, ring] of rings) {
    const cells = [
      ring.ring.name,
      ring.ring.bone === 'upper' ? `upper_arm_${side}` : `forearm_${side}`,
      cm(parts.narrows[i]),
      cm(rest?.narrows[i]),
      cm(ring.narrow),
      ratio(parts.narrows[i], rest?.narrows[i]),
      ratio(parts.narrows[i], ring.narrow),
      ratio(rest?.narrows[i], ring.narrow),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

interface RestShrink {
  readonly part: string;
  readonly value: number;
  readonly shrink: number;
}

/**
 * A short edge in the rest makes each stretch from the rest larger, and a narrow ring makes each
 * flat share from the rest larger.
 */
function restShrink(measure: Explained, entry: PartSample, side: Side): RestShrink {
  const { arm, parts, mesh } = entry;
  if (measure === 'stretch') {
    let best = 0;
    for (let k = 1; k < arm.lengths.length; k++) {
      const change = (parts.lengths[k] ?? 0) - (arm.lengths[k] ?? 0);
      if (change < (parts.lengths[best] ?? 0) - (arm.lengths[best] ?? 0)) {
        best = k;
      }
    }
    const [a, b] = edgeEnds(arm, best);
    const value = ((parts.lengths[best] ?? 0) - (arm.lengths[best] ?? 0)) / arm.upper;
    return {
      part: `face ${arm.lowerFaces[Math.floor(best / 3)] ?? '-'}, edge ${Math.min(a, b)}-${Math.max(a, b)}, ${edgeBone(mesh, a, b)}`,
      value,
      shrink: Math.max(0, -value),
    };
  }
  let best: RestShrink = { part: '-', value: 1, shrink: 0 };
  for (const [i, ring] of arm.rings.entries()) {
    const value = (parts.narrows[i] ?? Number.NaN) / ring.narrow;
    if (Number.isFinite(value) && 1 - value > best.shrink) {
      const bone = ring.ring.bone === 'upper' ? `upper_arm_${side}` : `forearm_${side}`;
      best = { part: `ring ${ring.ring.name}, ${bone}`, value, shrink: 1 - value };
    }
  }
  return best;
}

function explainLines(
  role: string,
  source: RoleSource,
  demos: readonly DemoFile[],
  step: number,
  measure: Explained,
): string[] {
  const limit = ARM_LIMITS[measure];
  const fromRest = measure === 'stretch';
  const gate = (sample: ExplainSample): number => (fromRest ? sample.rest : sample.bind);
  const samples: Record<Side, ExplainSample[]> = { L: [], R: [] };
  const rests: Record<Side, PartSample[]> = { L: [], R: [] };
  const narrows = (): Record<SampleSet, number[][]> => ({ rest: [], play: [], lift: [] });
  const widths: Record<Side, Record<SampleSet, number[][]>> = { L: narrows(), R: narrows() };
  const bindWidths: Record<Side, number[]> = { L: [], R: [] };
  const worst: Record<Side, PartSample | null> = { L: null, R: null };
  const found: string[] = [];
  for (const demo of demos) {
    const restOf: Record<Side, ArmParts | null> = { L: null, R: null };
    const report = probeFolds(source, [demo], step, (...[rig, bodyPose, posed, , set, label]) => {
      const arms = armBinds(rig);
      for (const side of SIDES) {
        const arm = arms[side];
        const parts: ArmParts = {
          lengths: lowerLengths(arm, posed),
          narrows: ringNarrows(arm, bodyPose.matrices, posed),
        };
        if (set === 'rest') {
          restOf[side] = parts;
        }
        for (const [k, width] of parts.narrows.entries()) {
          if (Number.isFinite(width)) {
            (widths[side][set][k] ??= []).push(width);
          }
        }
        bindWidths[side] = arm.rings.map((ring) => ring.narrow);
        const rest = restOf[side];
        const sample: ExplainSample = {
          label,
          set,
          rest: partValue(measure, arm, parts, rest),
          bind: partValue(measure, arm, parts, null),
        };
        samples[side].push(sample);
        const entry: PartSample = { sample, parts, rest, arm, mesh: rig.mesh };
        if (set === 'rest') {
          rests[side].push(entry);
        }
        const before = worst[side];
        const value = gate(sample);
        if (!before || (limit.up ? value > gate(before.sample) : value < gate(before.sample))) {
          worst[side] = entry;
        }
      }
    });
    found.push(...report.demos);
  }

  const digits = limit.digits + 1;
  const uppers = SIDES.map((side) => {
    const upper = worst[side]?.arm.upper;
    return `${side} ${upper === undefined ? '-' : upper.toFixed(3)} m`;
  });
  const table = [
    `| Arm | Set | Samples | ${limit.stat} from the rest${fromRest ? ' (gate)' : ''} | ${limit.stat} from the bind${fromRest ? '' : ' (gate)'} | Worst from the rest | Worst from the bind |${fromRest ? ' Mark |' : ''}`,
    `|---|---|---:|---:|---:|---|---|${fromRest ? '---|' : ''}`,
  ];
  const moved: string[] = [];
  for (const side of SIDES) {
    for (const set of SAMPLE_SETS) {
      const own = samples[side].filter((s) => s.set === set);
      if (own.length === 0) {
        continue;
      }
      const labels = own.map((s) => s.label);
      const rest = setStats(
        own.map((s) => s.rest),
        labels,
        limit.up,
      );
      const bind = setStats(
        own.map((s) => s.bind),
        labels,
        limit.up,
      );
      const value = (stats: SetStats): number => (limit.stat === 'p5' ? stats.p5 : stats.p95);
      const moves = fromRest && value(rest) > value(bind);
      if (moves) {
        moved.push(`${side} ${set}`);
      }
      table.push(
        `| ${side} | ${set} | ${own.length} | ${value(rest).toFixed(digits)} | ${value(bind).toFixed(digits)} | ${rest.worst.toFixed(digits)}, ${rest.at} | ${bind.worst.toFixed(digits)}, ${bind.at} |${fromRest ? ` ${moves ? 'MOVES' : ''} |` : ''}`,
      );
    }
  }

  const lines = [
    `Explain of ${limit.name} of the ${role} over ${found.length} demos at a step of ${step} s: ${found.join(', ') || 'none'}.`,
    fromRest
      ? `The stretch is the largest growth of an edge of the faces of the forearm and the paw, as a share of the upper arm (${uppers.join(', ')}). The gate counts it from the rest sample of the same demo, and "from the bind" counts it from the bind pose.`
      : 'The flat share is the narrow axis of the flattest ring as a share of its narrow axis in the bind pose, as the gate counts it. "From the rest" divides by the narrow axis of the ring in the rest sample of the same demo.',
  ];
  if (fromRest) {
    lines.push(
      moved.length > 0
        ? `MOVES: ${moved.join(', ')}. The stretch from the rest is larger than from the bind, because the rest sample shrinks the edges that these samples stretch. The gate counts that move of the rest as stretch.`
        : 'No set has the mark MOVES: in each set, the stretch from the rest is not larger than from the bind.',
    );
  }
  lines.push('', ...table);
  if (!fromRest) {
    const p5 = (values: readonly number[] | undefined): string =>
      cm(
        quantile(
          (values ?? []).toSorted((a, b) => a - b),
          0.05,
        ),
      );
    lines.push(
      '',
      'The narrow axis p5 of each ring in each sample set, and the narrow axis of the bind ring, in cm:',
      '',
      `| Arm | Set | ${ARM_RINGS.map((ring) => ring.name).join(' | ')} |`,
      `|---|---|${ARM_RINGS.map(() => '---:').join('|')}|`,
    );
    for (const side of SIDES) {
      lines.push(
        `| ${side} | bind | ${ARM_RINGS.map((...[, k]) => cm(bindWidths[side][k])).join(' | ')} |`,
      );
      for (const set of SAMPLE_SETS) {
        if (samples[side].some((sample) => sample.set === set)) {
          const cells = ARM_RINGS.map((...[, k]) => p5(widths[side][set][k]));
          lines.push(`| ${side} | ${set} | ${cells.join(' | ')} |`);
        }
      }
    }
  }
  lines.push(
    '',
    `The part of the rest sample of each demo that shrinks most from the bind. ${fromRest ? 'A short edge in the rest makes each stretch from the rest larger.' : 'The gate reads the bind, so a rest that moves changes only the values "from the rest".'}`,
    '',
    '| Arm | Rest sample | Part | Rest from the bind |',
    '|---|---|---|---:|',
  );
  for (const side of SIDES) {
    for (const entry of rests[side]) {
      const change = restShrink(measure, entry, side);
      lines.push(
        `| ${side} | ${entry.sample.label} | ${change.part} | ${change.value.toFixed(3)} |`,
      );
    }
  }

  for (const side of SIDES) {
    const own = worst[side];
    if (!own) {
      continue;
    }
    const { sample } = own;
    lines.push(
      '',
      `The worst sample of the ${side} arm for the gate: ${sample.label} (${sample.set}), ${sample.rest.toFixed(3)} from the rest, ${sample.bind.toFixed(3)} from the bind.`,
      '',
      ...(fromRest ? stretchRows(own) : flatRows(own, side)),
    );
  }
  return lines;
}

async function explainRole(
  role: string,
  measure: Explained,
  options: CheckArgs,
): Promise<string[]> {
  const source = findRole(role);
  if (!source) {
    throw new Error(`No role has the name ${role}.`);
  }
  const asked = options.shared.filter((...[, i]) => options.shared[i - 1] === '--demo');
  const demos = await gateDemos(asked, options.midi, true);
  return explainLines(role, source, demos, options.step ?? GATE_STEP, measure);
}

const WORLD_FORMAT = 1;

const WORLD_STRIDE = BIND_BONES.length * 3 + 3;

interface WorldSamples {
  readonly labels: readonly string[];
  readonly arms: Readonly<Record<Side, readonly number[]>>;
}

interface WorldJson {
  readonly version: number;
  readonly roles: Readonly<Partial<Record<string, WorldSamples>>>;
}

const WORLD_MOVE = 1e-4;

const WORLD_TURN = 0.1;

/** A body with another bind in the same pose of the bones gives the same places and palms. */
function probeWorld(role: RoleSource, demos: readonly DemoFile[], step: number): WorldSamples {
  const labels: string[] = [];
  const arms: Record<Side, number[]> = { L: [], R: [] };
  const round = (value: number): number => Math.round(value * 1e6) / 1e6;
  const point = new Vector3();
  for (const demo of demos) {
    probeFolds(role, [demo], step, (...[rig, bodyPose, , , , label]) => {
      labels.push(label);
      for (const side of SIDES) {
        for (const bone of BIND_BONES) {
          const name: BodyBone = `${bone}_${side}`;
          const matrix = matrixOf(bodyPose.matrices, BODY_BONES.indexOf(name));
          point.fromArray(rig.body.heads[name]).applyMatrix4(matrix);
          arms[side].push(round(point.x), round(point.y), round(point.z));
        }
        const hand = matrixOf(bodyPose.matrices, BODY_BONES.indexOf(`hand_${side}`));
        point.fromArray(rig.body.palms[side]).transformDirection(hand);
        arms[side].push(round(point.x), round(point.y), round(point.z));
      }
    });
  }
  return { labels, arms };
}

interface WorldMove {
  readonly role: string;
  readonly side: Side;
  readonly samples: number;
  readonly move: number;
  readonly moveAt: string;
  readonly turn: number;
  readonly turnAt: string;
}

function worldMoves(role: string, base: WorldSamples, tree: WorldSamples): WorldMove[] {
  const index = new Map(base.labels.map((label, k) => [label, k]));
  return SIDES.map((side) => {
    let found: WorldMove = { role, side, samples: 0, move: 0, moveAt: '-', turn: 0, turnAt: '-' };
    for (const [k, label] of tree.labels.entries()) {
      const b = index.get(label);
      if (b === undefined) {
        continue;
      }
      const at = (list: readonly number[], sample: number, i: number): number =>
        list[sample * WORLD_STRIDE + i] ?? Number.NaN;
      let { move, moveAt, turn, turnAt } = found;
      for (const [j, bone] of BIND_BONES.entries()) {
        const d = Math.hypot(
          ...[0, 1, 2].map(
            (c) => at(tree.arms[side], k, j * 3 + c) - at(base.arms[side], b, j * 3 + c),
          ),
        );
        if (d > move) {
          move = d;
          moveAt = `${bone}_${side}, ${label}`;
        }
      }
      const palm = BIND_BONES.length * 3;
      const [tx = 0, ty = 0, tz = 0] = [0, 1, 2].map((c) => at(tree.arms[side], k, palm + c));
      const [bx = 0, by = 0, bz = 0] = [0, 1, 2].map((c) => at(base.arms[side], b, palm + c));
      const cross = Math.hypot(ty * bz - tz * by, tz * bx - tx * bz, tx * by - ty * bx);
      const angle = (Math.atan2(cross, tx * bx + ty * by + tz * bz) * 180) / Math.PI;
      if (angle > turn) {
        turn = angle;
        turnAt = label;
      }
      found = { role, side, samples: found.samples + 1, move, moveAt, turn, turnAt };
    }
    return found;
  });
}

function worldLines(moves: readonly WorldMove[], ref: string): string[] {
  return [
    `The posed joints (${BIND_BONES.join(', ')}) and palms of the working tree against ${ref}, at each sample of the rest, the play, and the lift that both trees have. SAME: no joint moves more than ${(WORLD_MOVE * 100).toFixed(2)} cm, and no palm turns more than ${WORLD_TURN}°.`,
    '',
    '| Role | Arm | Samples | Joint move cm | Bone, sample | Palm turn ° | Sample | Verdict |',
    '|---|---|---:|---:|---|---:|---|---|',
    ...moves.map(
      (m) =>
        `| ${m.role} | ${m.side} | ${m.samples} | ${(100 * m.move).toFixed(3)} | ${m.moveAt} | ${m.turn.toFixed(2)} | ${m.turnAt} | ${m.samples > 0 && m.move <= WORLD_MOVE && m.turn <= WORLD_TURN ? 'SAME' : 'MOVED'} |`,
    ),
  ];
}

async function checkWorld(options: CheckArgs): Promise<number> {
  const base = options.base ?? '';
  const started = performance.now();
  const moves = await eachLimited(options.roles, options.jobs, async (role) => {
    const texts = await probeBeside(
      base,
      'arm-check.ts',
      {
        base: [role, '--world', ...options.shared, CHILD],
        tree: [role, '--world', ...options.shared, ...options.own, CHILD],
      },
      { prefix: 'arm-world-', cache: true, scripts: GATE_SCRIPTS },
    );
    // SAFETY: the texts come from childMain() of this tool with --world.
    const read = (text: string): WorldSamples | undefined =>
      (JSON.parse(text) as WorldJson).roles[role];
    const before = read(texts.base);
    const after = read(texts.tree);
    return before && after ? worldMoves(role, before, after) : [];
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(0);
  const lines = worldLines(moves.flat(), base);
  console.log(
    [`World pose of ${options.roles.length} roles in ${seconds} s.`, ...lines].join('\n'),
  );
  return moves.flat().some((m) => !(m.samples > 0 && m.move <= WORLD_MOVE && m.turn <= WORLD_TURN))
    ? 1
    : 0;
}

/**
 * A child writes {@link ArmJson} into the file of `--json`, and a run with no mark writes the lines
 * of the gate there ({@link GateFile}). A child of `--base` and `--states` runs the gate of the
 * working tree, so each child has the mark.
 */
const CHILD = '--child';

async function childMain(args: readonly string[]): Promise<number> {
  const { glb, rest } = takeGlb(args);
  const roles = rest.filter((arg, i) => !arg.startsWith('--') && !rest[i - 1]?.startsWith('--'));
  if (glb) {
    const source = findRole(roles[0] ?? '');
    if (!source) {
      throw new Error(`The option --glb needs a role of this tree, and not ${roles.join(', ')}.`);
    }
    return withGlbBody(roleAnimal(source), glb, (dir) => runTool(dir, 'arm-check.ts', rest));
  }
  const option = (name: string): string[] =>
    rest.flatMap((arg, i) => (rest[i - 1] === name ? [arg] : []));
  const step = Number(option('--step')[0] ?? GATE_STEP);
  if (!(step > 0)) {
    throw new Error('The step must be a number of seconds above 0.');
  }
  const demos = await gateDemos(option('--demo'), option('--midi'), false);
  const changes = await setRunHolds(roles, option('--set').join(';'));
  if (rest.includes('--world')) {
    const worlds: Record<string, WorldSamples> = {};
    try {
      for (const role of roles) {
        const source = isRole(role) ? findRole(role) : undefined;
        if (source) {
          worlds[role] = probeWorld(source, demos, step);
        }
      }
    } finally {
      changes?.undo();
    }
    const json: WorldJson = { version: WORLD_FORMAT, roles: worlds };
    await writeFile(option('--json')[0] ?? '', `${JSON.stringify(json)}\n`);
    return 0;
  }
  const reports: Record<string, RoleReport> = {};
  try {
    for (const role of roles) {
      const source = isRole(role) ? findRole(role) : undefined;
      if (source) {
        reports[role] = probeRole(source, demos, step, ACCEPTED_GRIPS.get(role) ?? null);
      }
    }
  } finally {
    changes?.undo();
  }
  const json: ArmJson = {
    version: ARM_FORMAT,
    since: ARM_SINCE,
    roles: reports,
    missing: roles.filter((role) => !isRole(role)),
  };
  await writeFile(option('--json')[0] ?? '', `${JSON.stringify(json)}\n`);
  return 0;
}

/**
 * The module of the size rule loads only for a recast role, because the probe tree of an older
 * commit can lack it.
 */
async function setRunHolds(
  roles: readonly string[],
  holds: string,
): Promise<ReturnType<typeof setHolds> | null> {
  if (!roles.some((role) => role.includes('@'))) {
    return holds ? setHolds(holds) : null;
  }
  const { setRecastHolds } = await import('./recast-scale.ts');
  return setRecastHolds(roles, holds);
}

function readArmJson(text: string): ArmJson {
  // SAFETY: the text comes from childMain() of this tool, and probeFormat() checked its version.
  return JSON.parse(text) as ArmJson;
}

/**
 * A run with `--glb`, whose file is outside the tree, or with `PROBE_NO_CACHE=1` has no cache. The
 * function of the key loads only here, because an older tree does not export it, and a probe of
 * such a commit copies the gate into its tree.
 */
async function armCacheFile(args: readonly string[]): Promise<string | null> {
  if (args.includes('--glb') || process.env[PROBE_NO_CACHE] === '1') {
    return null;
  }
  const { treeCacheFile } = await import('@pawchestra/site/ref-tree.ts');
  return treeCacheFile('arm-check.ts', [`format ${ARM_FORMAT}`, ...args]);
}

async function measureRole(
  role: string,
  options: CheckArgs,
): Promise<{ readonly tree: RoleReport | null; readonly base: RoleReport | null }> {
  const tree = [role, ...options.shared, ...options.own];
  const treeCache = await armCacheFile(tree);
  if (options.base !== null) {
    const texts = await probeBeside(
      options.base,
      'arm-check.ts',
      { base: [role, ...options.shared, CHILD], tree: [...tree, CHILD] },
      { prefix: 'arm-check-', cache: true, treeCache, scripts: GATE_SCRIPTS },
    );
    return {
      tree: readArmJson(texts.tree).roles[role] ?? null,
      base: readArmJson(texts.base).roles[role] ?? null,
    };
  }
  if (treeCache && existsSync(treeCache)) {
    console.log(`tree: cached (${role}, ${basename(treeCache, '.json').slice(5, 17)})`);
    return { tree: readArmJson(await readFile(treeCache, 'utf8')).roles[role] ?? null, base: null };
  }
  const text = await withTempFolder(
    async (dir) => {
      const file = join(dir, 'tree.json');
      await runChild(
        process.execPath,
        [import.meta.filename, ...tree, CHILD, '--json', file],
        ROOT,
      );
      return readFile(file, 'utf8');
    },
    { prefix: 'arm-check-' },
  );
  if (treeCache) {
    const { storeBase } = await import('@pawchestra/site/ref-tree.ts');
    storeBase(treeCache, text);
  }
  return { tree: readArmJson(text).roles[role] ?? null, base: null };
}

export async function eachLimited<T, R>(
  items: readonly T[],
  jobs: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (item !== undefined) {
        results[index] = await work(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, lane));
  return results;
}

/**
 * The size rule of a recast role ({@link setRunHolds}) goes with the gate, so that both trees
 * measure the recast pair at the size of their own rule.
 */
const GATE_SCRIPTS: readonly string[] = ['arm-check.ts', 'recast-scale.ts'];

function withStateTrees<T>(
  refs: readonly string[],
  use: (dirs: readonly string[]) => Promise<T>,
  dirs: readonly string[] = [],
): Promise<T> {
  const [ref, ...rest] = refs;
  if (ref === undefined) {
    return use(dirs);
  }
  return withProbeTree(ref, (dir) => withStateTrees(rest, use, [...dirs, dir]), {
    prefix: 'arm-state-',
    scripts: GATE_SCRIPTS,
  });
}

interface StateRun {
  readonly name: string;
  readonly reports: ReadonlyMap<string, RoleReport | null>;
}

async function measureStates(options: CheckArgs): Promise<StateRun[]> {
  return withStateTrees(options.states, async (dirs) => {
    const work = [
      ...dirs.flatMap((dir) => options.roles.map((role) => ({ dir, role }))),
      ...options.roles.map((role) => ({ dir: null, role })),
    ];
    const found = await eachLimited(work, options.jobs, async ({ dir, role }) => {
      if (dir === null) {
        return (await measureRole(role, { ...options, base: null })).tree;
      }
      const file = join(dir, `${role}.json`);
      await runChild(
        process.execPath,
        [toolPath(dir, 'arm-check.ts'), role, ...options.shared, CHILD, '--json', file],
        dir,
      );
      return readArmJson(await readFile(file, 'utf8')).roles[role] ?? null;
    });
    return [...options.states, 'tree'].map((name, k) => ({
      name,
      reports: new Map(
        options.roles.map((role, i) => [role, found[k * options.roles.length + i] ?? null]),
      ),
    }));
  });
}

function stateLines(roles: readonly string[], runs: readonly StateRun[]): string[] {
  const lines = [
    `| Role | Arm | Measure (limit) | ${runs.map((run) => run.name).join(' | ')} |`,
    `|---|---|---|${runs.map(() => '---').join('|')}|`,
  ];
  for (const role of roles) {
    for (const side of SIDES) {
      for (const measure of MEASURES) {
        const limit = ARM_LIMITS[measure];
        const cells = runs.map((run) => {
          const report = run.reports.get(role);
          const found = report ? gateValue(report.arms[side][measure], limit) : null;
          if (!report || !found) {
            return report ? '-' : 'no role';
          }
          const mark = verdictOf(found.value, null, limit) === 'FAIL' ? ' FAIL' : '';
          return `${show(found.value, measure)}${mark}`;
        });
        lines.push(
          `| ${role} | ${side} | ${limit.name} (${show(limit.limit, measure)}) | ${cells.join(' | ')} |`,
        );
      }
    }
  }
  return lines;
}

/**
 * With `--base`, the first variant of each role runs first, so that the other variants read the
 * base from its cache.
 */
async function checkVariants(options: CheckArgs): Promise<number> {
  const started = performance.now();
  const runs = options.roles.flatMap((role) =>
    options.variants.map((variant) => ({ role, variant })),
  );
  const measure = (run: (typeof runs)[number]): ReturnType<typeof measureRole> =>
    measureRole(run.role, {
      ...options,
      own: [...run.variant.sets.flatMap((set) => ['--set', set]), ...options.own],
    });
  const first =
    options.base === null ? [] : runs.filter((run) => run.variant === options.variants[0]);
  const later = runs.filter((run) => !first.includes(run));
  const done = new Map<(typeof runs)[number], Awaited<ReturnType<typeof measureRole>>>();
  for (const phase of [first, later]) {
    const results = await eachLimited(phase, options.jobs, measure);
    phase.forEach((run, i) => {
      const result = results[i];
      if (result) {
        done.set(run, result);
      }
    });
  }
  const blocks = options.variants.map((variant) => {
    const reports = runs
      .filter((run) => run.variant === variant)
      .map((run) => {
        const result = done.get(run);
        return { role: run.role, tree: result?.tree ?? null, base: result?.base ?? null };
      });
    const rows = reports.flatMap(({ role, tree, base }) =>
      tree ? gateRows(role, tree, base) : [],
    );
    return { variant, reports, rows };
  });
  const seconds = (performance.now() - started) / 1000;
  console.log(
    `Arm gate of ${options.roles.length} roles in ${options.variants.length} variants${options.base === null ? '' : ` against ${options.base}`}: ${runs.length} children, at most ${options.jobs} at the same time, in ${seconds.toFixed(0)} s. A cell gives the value${options.base === null ? '' : ', the base in parentheses,'} and the verdict of a value that does not pass.`,
  );
  console.log(
    ['', ...options.variants.map((v) => `- ${v.name}: ${v.sets.join(';') || 'no change'}`)].join(
      '\n',
    ),
  );
  console.log(
    [
      '',
      ...variantLines(
        blocks.map(({ variant, rows }) => ({ name: variant.name, rows })),
        options.base !== null,
      ),
    ].join('\n'),
  );
  for (const { variant, reports, rows } of blocks) {
    const grips = [...gripLines(reports), ...palmLines(reports)];
    const rebinds = options.rings
      ? ringLines(reports, options.base !== null)
      : rebindLines(reports);
    const shown = options.long ? rows : rows.filter((row) => row.verdict !== 'PASS');
    if (grips.length > 0 || shown.length > 0 || rebinds.length > 0) {
      console.log(`\nVariant ${variant.name}:`);
    }
    if (rebinds.length > 0) {
      console.log(['', ...rebinds].join('\n'));
    }
    if (grips.length > 0) {
      console.log(['', ...grips].join('\n'));
    }
    if (shown.length > 0) {
      console.log(['', ...detailLines(shown)].join('\n'));
    }
  }
  return blocks.some(({ rows }) => rows.some((row) => row.verdict === 'FAIL')) ? 1 : 0;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.includes(CHILD)) {
    return childMain(args);
  }
  const options = checkArgs(args);
  const { glb, rest } = takeGlb(args);
  if (options.explain && glb) {
    const source = findRole(options.roles[0] ?? '');
    if (!source) {
      throw new Error(`No role has the name ${options.roles.join(', ')}.`);
    }
    return withGlbBody(roleAnimal(source), glb, (dir) => runTool(dir, 'arm-check.ts', rest));
  }
  if (options.trace || options.explain) {
    const holds = options.own.filter((...[, i]) => options.own[i - 1] === '--set').join(';');
    const changes = await setRunHolds(options.roles, holds);
    try {
      if (changes?.text) {
        console.log(`The working tree takes the hold changes ${changes.text}.`);
      }
      const role = options.roles[0] ?? '';
      if (options.trace) {
        const step = options.step ?? TRACE_STEP;
        console.log((await traceLines(role, options.trace, step, options.midi)).join('\n'));
      } else if (options.explain) {
        console.log((await explainRole(role, options.explain, options)).join('\n'));
      }
    } finally {
      changes?.undo();
    }
    return 0;
  }
  if (options.states.length > 0) {
    const from = performance.now();
    const runs = await measureStates(options);
    const seconds = ((performance.now() - from) / 1000).toFixed(0);
    console.log(
      `Arm gate of the working tree on ${options.states.join(', ')} and on the working tree, ${options.roles.length} roles in ${seconds} s. A cell gives the value of the gate, and FAIL for a value over its limit.`,
    );
    console.log(['', ...stateLines(options.roles, runs)].join('\n'));
    const tree = runs.at(-1)?.reports;
    const fails = options.roles.some((role) => {
      const report = tree?.get(role);
      return report ? gateRows(role, report, null).some((row) => row.verdict === 'FAIL') : false;
    });
    return fails ? 1 : 0;
  }
  if (options.variants.length > 0) {
    return checkVariants(options);
  }
  if (options.world) {
    return checkWorld(options);
  }
  const started = performance.now();
  const reports = await eachLimited(options.roles, options.jobs, async (role) => ({
    role,
    ...(await measureRole(role, options)),
  }));
  const rows = reports.flatMap(({ role, tree, base }) => (tree ? gateRows(role, tree, base) : []));
  const empty = reports.filter(({ tree }) => !tree || tree.demos.length === 0);
  const noBase = options.base === null ? [] : reports.filter(({ tree, base }) => tree && !base);
  const seconds = (performance.now() - started) / 1000;
  console.log(
    `Arm gate of ${options.roles.length} roles${options.base === null ? '' : ` against ${options.base}`} in ${seconds.toFixed(0)} s. A cell gives the value${options.base === null ? '' : ', the base in parentheses,'} and the verdict of a value that does not pass.`,
  );
  if (empty.length > 0) {
    console.log(`No demo has the roles: ${empty.map(({ role }) => role).join(', ')}.`);
  }
  if (noBase.length > 0) {
    console.log(
      `The base has no role ${noBase.map(({ role }) => role).join(', ')}, so each value over its limit fails.`,
    );
  }
  console.log(['', ...summaryLines(rows, options.base !== null)].join('\n'));
  const lines = gateFile(rows, reports, options.base);
  if (options.compare !== null) {
    const before = await readGateFile(options.compare);
    console.log(['', ...compareLines(before, lines, basename(options.compare))].join('\n'));
  }
  if (options.json !== null) {
    await writeFile(options.json, `${JSON.stringify(lines, null, 1)}\n`);
    console.log(`\nLines of the gate: ${options.json}`);
  }
  const rebinds = options.rings ? [] : rebindLines(reports);
  if (rebinds.length > 0) {
    console.log(['', ...rebinds].join('\n'));
  }
  if (options.rings) {
    console.log(['', ...ringLines(reports, options.base !== null)].join('\n'));
  }
  const grips = [...gripLines(reports), ...palmLines(reports)];
  if (grips.length > 0) {
    console.log(['', ...grips].join('\n'));
  }
  const shown =
    options.long || options.roles.length === 1 ? rows : rows.filter((r) => r.verdict !== 'PASS');
  if (shown.length > 0) {
    console.log(['', ...detailLines(shown)].join('\n'));
  }
  if (options.views !== null) {
    const { renderViews } = await import('./arm-views.ts');
    await renderViews(reports, rows, options, { limits: ARM_LIMITS, armVertices, labelTime });
  }
  return rows.some((row) => row.verdict === 'FAIL') ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }
}

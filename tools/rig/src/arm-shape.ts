/**
 * Measures the form of the arm skin of the body of a role (design 4.4): the twist, the
 * collapse, and the spikes, which the fold count of `pnpm fold-probe` does not see. It poses the
 * body as the app does, over each demo of the role, in the sample sets of `pnpm fold-probe`.
 *
 * For each arm, the tool takes four rings of bind vertices around the bone axis
 * ({@link ARM_RINGS}): at the shoulder, the middle of the upper arm, and the elbow of the upper
 * arm, and the middle of the forearm.
 *
 * - The roll of a ring is the mean turn of its vertices around the posed bone axis, against a
 *   frame with no roll: the chest for the upper arm, and the upper arm for the forearm. The twist
 *   of a sample is the largest change of the roll from the chest to the shoulder ring, and from
 *   one ring of the upper arm to the next. A skin that twists like a wrung cloth gives a large
 *   twist.
 * - The collapse of a ring is the mean distance of its vertices from the posed bone axis, as a share
 *   of the bind value: 1 is a round arm, and 0.5 an arm squeezed to half. The flat share is the
 *   same share of the narrowest axis of the ring. A sample gives the smallest share of its rings.
 * - A spike is a face of the shoulder or the armpit whose longest edge grows by more than
 *   {@link SPIKE_GROWTH} from the bind pose.
 *
 * Each sample set prints the median and the worst 5% of each value for each side, and the folds of
 * `pnpm fold-probe`. `--rings` adds the median roll and collapse of each ring. Each `--set`
 * changes the holds in memory, as `pnpm fold-probe --set` does, and `--glb <file>` gives the role
 * the body of the file. `--json <file>` writes the values of the table.
 *
 * Usage: pnpm arm-shape <role> [--demo <id>]... [--step <seconds>] [--set <changes>]...
 * [--rings] [--glb <file>] [--json <file>]
 */
import { writeFile } from 'node:fs/promises';

import { Quaternion, Vector3 } from 'three';

import { FOLD_ROLES, SAMPLE_SETS, probeFolds, roleAnimal } from './fold-probe.ts';
import type { FoldReport, SampleSet } from './fold-probe.ts';
import { runTool, takeGlb, withGlbBody } from './glb-swap.ts';
import { setHolds } from './hold-sets.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import { sideSegmentBones } from './arm-segments.ts';
import { matrixOf, turnOf, wrap } from './bone-turns.ts';
import type { Side, BodyBone, BodyMesh } from '@pawchestra/core/models/body-format.ts';
import { twistAngle } from '@pawchestra/core/models/body-rig.ts';
import type { BodyRig } from '@pawchestra/core/models/body-rig.ts';
import { weightOn } from './skin-weight.ts';

export interface ArmRing {
  /** The name of the ring. Only `pnpm arm-check` measures the wrist ring. */
  readonly name: 'shoulder' | 'upper' | 'elbow' | 'forearm' | 'wrist';
  readonly bone: 'upper' | 'fore';
  readonly at: number;
}

export const ARM_RINGS: readonly ArmRing[] = [
  { name: 'shoulder', bone: 'upper', at: 0.15 },
  { name: 'upper', bone: 'upper', at: 0.5 },
  { name: 'elbow', bone: 'upper', at: 0.85 },
  { name: 'forearm', bone: 'fore', at: 0.5 },
];

/** A vertex of the trunk near the shoulder has less. */
const RING_WEIGHT = 0.25;

const RING_REACH = 2;

const SPIKE_GROWTH = 1.8;

const SPIKE_REACH = 0.6;

const SPIKE_WEIGHT = 0.05;

export interface RingBind {
  readonly ring: ArmRing;
  readonly edges: Uint32Array;
  readonly along: Float32Array;
  readonly radial: Float32Array;
  readonly mean: number;
  readonly narrow: number;
}

interface ArmBind {
  readonly side: Side;
  readonly bones: Readonly<Record<'chest' | 'upper' | 'fore' | 'hand', number>>;
  readonly joints: Readonly<Record<'shoulder' | 'elbow' | 'wrist', Vector3>>;
  readonly rings: readonly RingBind[];
  readonly corners: Uint32Array;
  readonly edges: Float32Array;
}

export interface ArmSample {
  readonly boneRoll: number;
  readonly rolls: readonly number[];
  readonly twist: number;
  readonly collapses: readonly number[];
  readonly flats: readonly number[];
  readonly spikes: number;
}

function boneAt(bone: BodyBone): number {
  return BODY_BONES.indexOf(bone);
}

export function narrowAxis(vectors: ArrayLike<number>, axis: Vector3): number {
  const e1 = new Vector3(1, 0, 0);
  if (Math.abs(axis.x) > 0.9) {
    e1.set(0, 1, 0);
  }
  e1.addScaledVector(axis, -e1.dot(axis)).normalize();
  const e2 = new Vector3().crossVectors(axis, e1);
  const count = vectors.length / 3;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  let mx = 0;
  let my = 0;
  const p = new Vector3();
  for (let i = 0; i < count; i++) {
    p.fromArray(vectors, i * 3);
    mx += p.dot(e1) / count;
    my += p.dot(e2) / count;
  }
  for (let i = 0; i < count; i++) {
    p.fromArray(vectors, i * 3);
    const a = p.dot(e1) - mx;
    const b = p.dot(e2) - my;
    xx += (a * a) / count;
    yy += (b * b) / count;
    xy += (a * b) / count;
  }
  const half = (xx + yy) / 2;
  const root = Math.sqrt(Math.max(0, half * half - (xx * yy - xy * xy)));
  return Math.sqrt(Math.max(0, half - root));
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
    chest: boneAt('chest'),
    upper: boneAt(`upper_arm_${side}`),
    fore: boneAt(`forearm_${side}`),
    hand: boneAt(`hand_${side}`),
  };
  const armBones = [
    bones.upper,
    bones.fore,
    boneAt(`forearm_twist_${side}`),
    bones.hand,
    boneAt(`fingers_${side}`),
    ...sideSegmentBones(side).map((bone) => boneAt(bone)),
  ];
  const edgeList = faceEdges(mesh.corners, null);
  const rings = ARM_RINGS.map((ring) =>
    ringBind(
      mesh,
      edgeList,
      ring,
      ring.bone === 'upper' ? joints.shoulder : joints.elbow,
      ring.bone === 'upper' ? joints.elbow : joints.wrist,
      armBones,
    ),
  );

  const upperLength = joints.elbow.distanceTo(joints.shoulder);
  const faces: number[] = [];
  const edges: number[] = [];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (let f = 0; f < mesh.corners.length / 3; f++) {
    let onUpper = false;
    const middle = new Vector3();
    for (const [k, corner] of corners.entries()) {
      const v = mesh.corners[f * 3 + k] ?? 0;
      corner.fromArray(mesh.positions, v * 3);
      middle.addScaledVector(corner, 1 / 3);
      onUpper ||= weightOn(mesh, v, [bones.upper, boneAt(`clavicle_${side}`)]) >= SPIKE_WEIGHT;
    }
    if (onUpper && middle.distanceTo(joints.shoulder) <= SPIKE_REACH * upperLength) {
      faces.push(...mesh.corners.subarray(f * 3, f * 3 + 3));
      edges.push(longestEdge(corners[0], corners[1], corners[2]));
    }
  }
  return {
    side,
    bones,
    joints,
    rings,
    corners: Uint32Array.from(faces),
    edges: Float32Array.from(edges),
  };
}

export function faceEdges(corners: Uint32Array, faces: ReadonlySet<number> | null): Uint32Array {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let f = 0; f < corners.length / 3; f++) {
    if (faces && !faces.has(f)) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const a = corners[f * 3 + k] ?? 0;
      const b = corners[f * 3 + ((k + 1) % 3)] ?? 0;
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      const key = low * 0x10000 + high;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(low, high);
      }
    }
  }
  return Uint32Array.from(out);
}

export function ringBind(
  mesh: Pick<BodyMesh, 'positions' | 'joints' | 'weights'>,
  edges: Uint32Array,
  ring: ArmRing,
  head: Vector3,
  tail: Vector3,
  armBones: readonly number[],
): RingBind {
  const axis = tail.clone().sub(head);
  const length = axis.length();
  axis.normalize();
  const center = head.clone().addScaledVector(axis, ring.at * length);
  const a = new Vector3();
  const b = new Vector3();
  const found: { i: number; j: number; t: number; r: Vector3; arm: number }[] = [];
  for (let e = 0; e < edges.length; e += 2) {
    const i = edges[e] ?? 0;
    const j = edges[e + 1] ?? 0;
    const si = a
      .fromArray(mesh.positions, i * 3)
      .sub(center)
      .dot(axis);
    const sj = b
      .fromArray(mesh.positions, j * 3)
      .sub(center)
      .dot(axis);
    if (si * sj >= 0) {
      continue;
    }
    const t = si / (si - sj);
    const q = a.lerp(b, t);
    const arm = (1 - t) * weightOn(mesh, i, armBones) + t * weightOn(mesh, j, armBones);
    if (arm >= RING_WEIGHT) {
      found.push({ i, j, t, r: q.clone().addScaledVector(axis, -q.dot(axis)), arm });
    }
  }
  const core = found.filter((f) => f.arm >= 0.5);
  const sorted = (core.length > 0 ? core : found)
    .map((f) => f.r.length())
    .toSorted((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const kept = found.filter((f) => f.r.length() <= RING_REACH * median);
  const radial = new Float32Array(kept.length * 3);
  for (const [k, f] of kept.entries()) {
    f.r.toArray(radial, k * 3);
  }
  return {
    ring,
    edges: Uint32Array.from(kept.flatMap((f) => [f.i, f.j])),
    along: Float32Array.from(kept.map((f) => f.t)),
    radial,
    mean: kept.reduce((sum, f) => sum + f.r.length(), 0) / Math.max(1, kept.length),
    narrow: narrowAxis(radial, axis),
  };
}

function longestEdge(a: Vector3, b: Vector3, c: Vector3): number {
  return Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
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

export function measureArm(
  arm: ArmBind,
  matrices: ArrayLike<number>,
  posed: ArrayLike<number>,
): ArmSample {
  const chest = turnOf(matrices, arm.bones.chest);
  const upperTurn = turnOf(matrices, arm.bones.upper);
  const place = (joint: Vector3, bone: number): Vector3 =>
    joint.clone().applyMatrix4(matrixOf(matrices, bone));
  const shoulder = place(arm.joints.shoulder, arm.bones.upper);
  const elbow = place(arm.joints.elbow, arm.bones.fore);
  const wrist = place(arm.joints.wrist, arm.bones.hand);
  const upperBind = arm.joints.elbow.clone().sub(arm.joints.shoulder).normalize();
  const foreBind = arm.joints.wrist.clone().sub(arm.joints.elbow).normalize();
  const upperAxis = elbow.clone().sub(shoulder).normalize();
  const foreAxis = wrist.clone().sub(elbow).normalize();

  const upperFrame = new Quaternion()
    .setFromUnitVectors(upperBind.clone().applyQuaternion(chest), upperAxis)
    .multiply(chest);
  const foreFrame = new Quaternion()
    .setFromUnitVectors(foreBind.clone().applyQuaternion(upperTurn), foreAxis)
    .multiply(upperTurn);
  const boneRoll =
    (twistAngle(upperFrame.clone().invert().multiply(upperTurn), upperBind) * 180) / Math.PI;

  const rolls: number[] = [];
  const collapses: number[] = [];
  const flats: number[] = [];
  const p = new Vector3();
  const q = new Vector3();
  const r = new Vector3();
  const ref = new Vector3();
  for (const ring of arm.rings) {
    const upper = ring.ring.bone === 'upper';
    const frame = upper ? upperFrame : foreFrame;
    const axis = upper ? upperAxis : foreAxis;
    const origin = upper ? shoulder : elbow;
    const count = ring.along.length;
    const moved = new Float32Array(count * 3);
    let sin = 0;
    let cos = 0;
    let total = 0;
    for (let k = 0; k < count; k++) {
      const t = ring.along[k] ?? 0;
      p.fromArray(posed, (ring.edges[k * 2] ?? 0) * 3)
        .lerp(q.fromArray(posed, (ring.edges[k * 2 + 1] ?? 0) * 3), t)
        .sub(origin);
      r.copy(p).addScaledVector(axis, -p.dot(axis));
      r.toArray(moved, k * 3);
      total += r.length();
      ref.fromArray(ring.radial, k * 3).applyQuaternion(frame);
      const weight = ref.length();
      const angle = Math.atan2(new Vector3().crossVectors(ref, r).dot(axis), ref.dot(r));
      sin += weight * Math.sin(angle);
      cos += weight * Math.cos(angle);
    }
    rolls.push(count > 0 ? (Math.atan2(sin, cos) * 180) / Math.PI : 0);
    collapses.push(count > 0 && ring.mean > 0 ? total / count / ring.mean : 1);
    flats.push(ring.narrow > 0 ? narrowAxis(moved, axis) / ring.narrow : 1);
  }

  const stations = [0, ...rolls.slice(0, 3)];
  let twist = 0;
  for (let i = 1; i < stations.length; i++) {
    twist = Math.max(twist, Math.abs(wrap((stations[i] ?? 0) - (stations[i - 1] ?? 0))));
  }

  let spikes = 0;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < arm.edges.length; i++) {
    a.fromArray(posed, (arm.corners[i * 3] ?? 0) * 3);
    b.fromArray(posed, (arm.corners[i * 3 + 1] ?? 0) * 3);
    c.fromArray(posed, (arm.corners[i * 3 + 2] ?? 0) * 3);
    if (longestEdge(a, b, c) > SPIKE_GROWTH * (arm.edges[i] ?? Infinity)) {
      spikes += 1;
    }
  }
  return { boneRoll, rolls, twist, collapses, flats, spikes };
}

interface SideSamples {
  readonly samples: ArmSample[];
}

type ArmSamples = Readonly<Record<SampleSet, Readonly<Record<Side, SideSamples>>>>;

function emptySamples(): ArmSamples {
  const sides = (): Readonly<Record<Side, SideSamples>> => ({
    L: { samples: [] },
    R: { samples: [] },
  });
  return { rest: sides(), play: sides(), lift: sides() };
}

export function quantile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? Number.NaN;
}

interface ArmSummary {
  readonly samples: number;
  readonly boneRoll: number;
  readonly twist: readonly [number, number];
  readonly collapse: readonly [number, number];
  readonly flat: readonly [number, number];
  readonly spikes: readonly [number, number];
  readonly rings: readonly { roll: number; collapse: number; flat: number }[];
}

export function summarize(samples: readonly ArmSample[]): ArmSummary {
  const twists = samples.map((s) => s.twist);
  const collapses = samples.map((s) => Math.min(...s.collapses));
  const flats = samples.map((s) => Math.min(...s.flats));
  const spikes = samples.map((s) => s.spikes);
  return {
    samples: samples.length,
    boneRoll: quantile(
      samples.map((s) => s.boneRoll),
      0.5,
    ),
    twist: [quantile(twists, 0.5), quantile(twists, 0.95)],
    collapse: [quantile(collapses, 0.5), quantile(collapses, 0.05)],
    flat: [quantile(flats, 0.5), quantile(flats, 0.05)],
    spikes: [
      spikes.reduce((sum, n) => sum + n, 0) / Math.max(1, spikes.length),
      Math.max(0, ...spikes),
    ],
    rings: ARM_RINGS.map((_, i) => ({
      roll: quantile(
        samples.map((s) => s.rolls[i] ?? 0),
        0.5,
      ),
      collapse: quantile(
        samples.map((s) => s.collapses[i] ?? 1),
        0.5,
      ),
      flat: quantile(
        samples.map((s) => s.flats[i] ?? 1),
        0.5,
      ),
    })),
  };
}

interface ArmReport {
  readonly samples: ArmSamples;
  readonly folds: FoldReport;
}

async function probeArms(
  role: string,
  demos: Awaited<ReturnType<typeof patchedDemos>>,
  step: number,
): Promise<ArmReport> {
  const source = FOLD_ROLES.get(role);
  if (!source) {
    throw new Error(`No role has the name ${role}.`);
  }
  const samples = emptySamples();
  const folds = probeFolds(source, demos, step, (rig, bodyPose, posed, _folded, set) => {
    const arms = armBinds(rig);
    for (const side of ['L', 'R'] as const) {
      samples[set][side].samples.push(measureArm(arms[side], bodyPose.matrices, posed));
    }
  });
  return { samples, folds };
}

function fixed(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '-';
}

function armLines(role: string, report: ArmReport, rings: boolean): string[] {
  const lines = [
    `Arm skin of ${role} over ${report.folds.demos.length} demos: twist and roll in degrees, collapse and flat as shares of the bind, spikes of the shoulder and the armpit (edge growth > ${SPIKE_GROWTH}).`,
    '',
    '| Set | Side | Samples | Bone roll | Twist p50 / p95 | Collapse p50 / p5 | Flat p50 / p5 | Spikes mean / max | Folds |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const set of SAMPLE_SETS) {
    const count = report.folds.sets[set];
    const folds = count.samples > 0 ? `${fixed((100 * count.withFold) / count.samples, 1)}%` : '-';
    for (const side of ['L', 'R'] as const) {
      const s = summarize(report.samples[set][side].samples);
      lines.push(
        `| ${set} | ${side} | ${s.samples} | ${fixed(s.boneRoll, 0)} | ${fixed(s.twist[0], 0)} / ${fixed(s.twist[1], 0)} | ${fixed(s.collapse[0], 2)} / ${fixed(s.collapse[1], 2)} | ${fixed(s.flat[0], 2)} / ${fixed(s.flat[1], 2)} | ${fixed(s.spikes[0], 1)} / ${s.spikes[1]} | ${folds} |`,
      );
    }
  }
  if (rings) {
    lines.push(
      '',
      `Median of each ring (roll / collapse / flat): ${ARM_RINGS.map((r) => r.name).join(', ')}.`,
      '',
      `| Set | Side | ${ARM_RINGS.map((r) => r.name).join(' | ')} |`,
      `|---|---|${ARM_RINGS.map(() => '---').join('|')}|`,
    );
    for (const set of SAMPLE_SETS) {
      for (const side of ['L', 'R'] as const) {
        const s = summarize(report.samples[set][side].samples);
        const cells = s.rings.map(
          (r) => `${fixed(r.roll, 0)} / ${fixed(r.collapse, 2)} / ${fixed(r.flat, 2)}`,
        );
        lines.push(`| ${set} | ${side} | ${cells.join(' | ')} |`);
      }
    }
  }
  return lines;
}

function armJson(report: ArmReport): string {
  const sets = Object.fromEntries(
    SAMPLE_SETS.map((set) => {
      const count = report.folds.sets[set];
      return [
        set,
        {
          folds: count.samples > 0 ? count.withFold / count.samples : null,
          L: summarize(report.samples[set].L.samples),
          R: summarize(report.samples[set].R.samples),
        },
      ];
    }),
  );
  return `${JSON.stringify({ demos: report.folds.demos, sets }, null, 1)}\n`;
}

async function main(): Promise<void> {
  const { glb, rest: args } = takeGlb(process.argv.slice(2));
  const role = args[0] ?? '';
  const source = FOLD_ROLES.get(role);
  if (!source) {
    throw new Error(
      `Usage: pnpm arm-shape <role> [--demo <id>]... [--step <seconds>] [--set <changes>]... [--rings] [--glb <file>] [--json <file>], with a role of: ${[...FOLD_ROLES.keys()].join(', ')}.`,
    );
  }
  if (glb) {
    process.exitCode = await withGlbBody(roleAnimal(source), glb, (dir) =>
      runTool(dir, 'arm-shape.ts', args),
    );
    return;
  }
  const chosen = args.flatMap((arg, i) =>
    args[i - 1] === '--demo' ? [arg.endsWith('.mid') ? arg : `${arg}.mid`] : [],
  );
  const stepAt = args.indexOf('--step');
  const step = stepAt >= 0 ? Number(args[stepAt + 1]) : 0.25;
  if (!(step > 0)) {
    throw new Error('The step must be a number of seconds above 0.');
  }
  const jsonAt = args.indexOf('--json');
  const json = jsonAt >= 0 ? args[jsonAt + 1] : undefined;
  if (jsonAt >= 0 && (!json || json.startsWith('--'))) {
    throw new Error('The option --json takes a file.');
  }

  const all = await patchedDemos();
  const unknown = chosen.filter((file) => !all.some((demo) => demo.file === file));
  if (unknown.length > 0) {
    throw new Error(`No demo has the name ${unknown.join(', ')}.`);
  }
  const demos = chosen.length > 0 ? all.filter((demo) => chosen.includes(demo.file)) : all;
  const holds = args.flatMap((arg, i) => (args[i - 1] === '--set' ? [arg] : [])).join(';');
  const changes = holds ? setHolds(holds) : null;
  let report: ArmReport;
  try {
    report = await probeArms(role, demos, step);
  } finally {
    changes?.undo();
  }
  if (changes) {
    console.log(`Hold changes: ${changes.text}`);
  }
  console.log(armLines(role, report, args.includes('--rings')).join('\n'));
  if (json) {
    await writeFile(json, armJson(report));
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

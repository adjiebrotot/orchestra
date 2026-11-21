/**
 * Measures how the digits and the palm of each paw of a percussion player close on the shaft of
 * its mallet (design 5.3), on the skin of the body as the GPU poses it. `pnpm wind-grip` reads
 * the paw as one closed fist. This tool reads each digit, because a digit of a hand rig with
 * digit bones is a closed shell of its own (design 4.4, "Hand rig").
 *
 * For each paw and each sample of the sweep of the role, it measures each shell of the paw
 * against the shaft, from the butt end to the head:
 *
 * - `gap`: the smallest distance from the skin of the shell to the surface of the shaft, in mm. A
 *   negative gap is the depth of the surface of the shaft in the shell.
 * - `at`: the place of that point along the shaft from the grip, in cm, toward the head.
 * - `side`: the direction from the axis of the shaft to the middle of the shell at that place, in
 *   the axes of the paw: toward the palm side (`palm`), along the fingers (`fingers`). The digits
 *   of a closed fist stand on different sides of the shaft, so the shaft cannot leave the fist.
 *
 * The table gives the median over the samples and the worst gaps. A paw holds its shaft when each
 * digit touches it (a gap within {@link TOUCH}) and the palm is within {@link PALM_PLAY} of it,
 * because the butt end of a real mallet has some play in the palm
 * (`docs/reference/percussion-technique.md` 1).
 *
 * Usage: pnpm digit-grip <role> [--demo <id>]... [--every <n>] [--set <changes>]
 */
import { Triangle, Vector3 } from 'three';

import { setHolds } from './hold-sets.ts';
import { probeDemos } from './probe-demos.ts';
import { TIMPANI, malletButt } from '../src/models/instruments/percussion.ts';
import type { InstrumentId } from '../src/models/instruments/types.ts';
import type { BoneName } from '../src/models/rig.ts';
import { closeSurface, closedDepth, openLoops, posedPart } from '../src/pose/test-clearance.ts';
import { posedPiecePoint, posedPoint, poseSkeleton } from '../src/pose/test-kinematics.ts';
import type { PosedSkeleton } from '../src/pose/test-kinematics.ts';
import { createScenePose, poseAt } from '../src/pose/pose-at.ts';
import { allAudible, sceneOf } from '../src/pose/test-scene.ts';
import { SWEEP_ROLES } from '../src/pose/test-sweep-roles.ts';
import { scoreOf } from '../src/score/test-score.ts';

/** The largest gap of a shell that touches the shaft, and the largest depth, in meters. */
const TOUCH = 0.003;

/** The largest gap of the palm to the shaft, in meters. The skin of the palm moves with the wrist. */
const PALM_PLAY = 0.01;

/** The step of the points on the axis of the shaft, in meters. */
const STEP = 0.002;

/** The instrument of each role that the tool measures, and the radius of its shafts, in meters. */
const SHAFTS = {
  timpanist: { instrument: 'timpani', radius: TIMPANI.shaft },
} as const satisfies Partial<
  Record<keyof typeof SWEEP_ROLES, { instrument: InstrumentId; radius: number }>
>;

/** One shell of a paw against the shaft in one sample. */
interface ShellGap {
  /** The number of triangles of the shell. */
  readonly triangles: number;
  /** The gap, in meters: negative for a shaft in the shell. */
  readonly gap: number;
  /** The place of the nearest point of the axis from the grip, in meters. */
  readonly at: number;
  /** The direction from the axis to the middle of the shell: the palm side and the fingers. */
  readonly side: readonly [palm: number, fingers: number];
}

/**
 * Splits triangles into the parts that share corners.
 *
 * @param triangles The triangles.
 * @returns The parts, the part with the most triangles first.
 */
function shellsOf(triangles: readonly Triangle[]): Triangle[][] {
  const parent = triangles.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) {
      root = parent[root] ?? root;
    }
    parent[i] = root;
    return root;
  };
  const seen = new Map<string, number>();
  for (const [i, t] of triangles.entries()) {
    for (const p of [t.a, t.b, t.c]) {
      const key = `${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, i);
      } else {
        parent[find(i)] = find(other);
      }
    }
  }
  const groups = new Map<number, Triangle[]>();
  for (const [i, t] of triangles.entries()) {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), t]);
  }
  return [...groups.values()].toSorted((a, b) => b.length - a.length);
}

const nearest = new Vector3();

/**
 * Measures one shell against the shaft.
 *
 * @param shell The triangles of the shell.
 * @param points The points on the axis of the shaft.
 * @param grip The index of the point at the grip.
 * @param radius The radius of the shaft.
 * @param palm The unit direction of the palm side of the paw.
 * @param fingers The unit direction of the fingers of the paw.
 * @returns The gap.
 */
function shellGap(
  shell: readonly Triangle[],
  points: readonly Vector3[],
  grip: number,
  radius: number,
  palm: Vector3,
  fingers: Vector3,
): ShellGap {
  let best = Infinity;
  let index = 0;
  for (const [i, p] of points.entries()) {
    for (const t of shell) {
      const d = t.closestPointToPoint(p, nearest).distanceTo(p);
      if (d < best) {
        best = d;
        index = i;
      }
    }
  }
  const inside = closedDepth(points, closeSurface(shell, openLoops(shell)));
  const middle = new Vector3();
  for (const t of shell) {
    middle.add(t.a).add(t.b).add(t.c);
  }
  middle.divideScalar(shell.length * 3).sub(points[index] ?? middle);
  return {
    triangles: shell.length,
    gap: inside.index >= 0 ? -(inside.depth + radius) : best - radius,
    at: ((inside.index >= 0 ? inside.index : index) - grip) * STEP,
    side: [middle.dot(palm), middle.dot(fingers)],
  };
}

/**
 * Measures the shells of one paw against the shaft of its mallet.
 *
 * @param posed The posed skeleton.
 * @param side The side of the paw.
 * @param radius The radius of the shaft.
 * @returns The gap of each shell: the palm first, then the digits from the head of the mallet.
 * @throws Error if the mallet of the paw has no head target.
 */
function pawGaps(posed: PosedSkeleton, side: 'L' | 'R', radius: number): ShellGap[] {
  const bone: BoneName = side === 'L' ? 'malletL' : 'malletR';
  const head = posed.model.instrument.targets.find(
    (t) => t.kind === 'mallet-head' && t.bone === bone,
  );
  if (!head) {
    throw new Error(`The ${posed.model.instrument.id} has no mallet head on ${bone}.`);
  }
  const butt = malletButt(posed.model.instrument.id);
  const start = new Vector3(...posedPiecePoint(posed, { bone, at: [-butt, 0, 0] }));
  const end = new Vector3(...posedPiecePoint(posed, { bone, at: head.from }));
  const length = end.distanceTo(start);
  const axis = end.clone().sub(start).normalize();
  const points: Vector3[] = [];
  for (let s = 0; s <= length; s += STEP) {
    points.push(start.clone().addScaledVector(axis, s));
  }
  // The axes of the paw: in the bind pose of the player, the fingers hang down, and the palm of
  // each hand faces the body.
  const hand: BoneName = `hand${side}`;
  const origin = new Vector3(...posedPoint(posed, hand, [0, 0, 0]));
  const direction = (d: readonly [number, number, number]): Vector3 =>
    new Vector3(...posedPoint(posed, hand, d)).sub(origin).normalize();
  const palm = direction([side === 'L' ? 1 : -1, 0, 0]);
  const fingers = direction([0, -1, 0]);
  const part = posedPart(posed, [hand, `fingers${side}`]);
  const [body, ...digits] = shellsOf(part.triangles);
  const grip = Math.round(butt / STEP);
  const gaps = digits.map((shell) => shellGap(shell, points, grip, radius, palm, fingers));
  return [
    shellGap(body ?? [], points, grip, radius, palm, fingers),
    ...gaps.toSorted((a, b) => b.at - a.at),
  ];
}

/**
 * Gives the median of some numbers.
 *
 * @param values The numbers.
 * @returns The median, or NaN for no number.
 */
function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

/**
 * Runs the tool.
 *
 * @param args The arguments after the script.
 * @throws Error if the role is not known, or if no demo has the role.
 */
async function main(args: readonly string[]): Promise<void> {
  const value = (name: string): string[] =>
    args.flatMap((a, i) => (a === name && args[i + 1] !== undefined ? [args[i + 1] ?? ''] : []));
  const name = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const isRole = (r: string): r is keyof typeof SHAFTS => r in SHAFTS;
  if (name === undefined || !isRole(name)) {
    throw new Error(
      `Usage: pnpm digit-grip <${Object.keys(SHAFTS).join(' | ')}> [--demo <id>]... [--every <n>] [--set <changes>]`,
    );
  }
  const { instrument: held, radius } = SHAFTS[name];
  const every = Number(value('--every')[0] ?? 8);
  const asked = value('--demo');
  const changes = value('--set')[0];
  const undo = changes ? setHolds(changes).undo : (): void => {};
  const sweep = SWEEP_ROLES[name];
  try {
    for (const demo of await probeDemos()) {
      const wanted = asked.length === 0 || asked.some((a) => demo.file.startsWith(a));
      if (!wanted || !sweep.hasRole(scoreOf(demo.bytes))) {
        continue;
      }
      const scene = sceneOf(demo.bytes);
      const index = scene.layout.players.findIndex((p) => p.cast.instrument === held);
      const place = scene.layout.players[index];
      if (!place) {
        continue;
      }
      const { species, instrument, kettles, support } = place.cast;
      const model = scene.models.get(species, instrument, kettles, support);
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      console.log(`\n${demo.file}: ${name} (${species}), the gaps in mm, the places in cm`);
      console.log(
        '| Set | Paw | Shell | Triangles | Gap median | Gap min | Gap max | At | Side (palm, fingers) | Holds |',
      );
      console.log('|---|---|---|---:|---:|---:|---:|---:|---|---|');
      let fails = 0;
      for (const set of sweep.sampleSets(scene)) {
        const kept = [...set.samples].filter((_, i) => set.name !== 'play' || i % every === 0);
        for (const side of ['L', 'R'] as const) {
          const rows = kept.map(([song, wall, transport]) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pawGaps(poseSkeleton(model, pose), side, radius);
          });
          for (const [k, first] of (rows[0] ?? []).entries()) {
            const gaps = rows.map((row) => row[k]?.gap ?? Number.NaN);
            const holds =
              Math.min(...gaps) >= -TOUCH && Math.max(...gaps) <= (k === 0 ? PALM_PLAY : TOUCH);
            fails += holds ? 0 : 1;
            const mm = (v: number): string => (v * 1000).toFixed(1);
            const cm = (v: number): string => (v * 100).toFixed(1);
            console.log(
              `| ${set.name} | ${side} | ${k === 0 ? 'palm' : `digit ${k}`} | ${first.triangles} | ${mm(median(gaps))} | ${mm(Math.min(...gaps))} | ${mm(Math.max(...gaps))} | ${cm(median(rows.map((row) => row[k]?.at ?? 0)))} | ${cm(first.side[0])}, ${cm(first.side[1])} | ${holds ? 'yes' : 'NO'} |`,
            );
          }
        }
      }
      console.log(fails === 0 ? 'Each shell holds the shaft.' : `${fails} rows do not hold.`);
      process.exitCode = fails === 0 ? 0 : 1;
      return;
    }
    throw new Error(`No demo has the role ${name}.`);
  } finally {
    undo();
  }
}

await main(process.argv.slice(2));

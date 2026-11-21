/**
 * Measures which joint makes the strokes and the rolls of a percussion player with mallets (design
 * 5.3). A real timpanist makes a stroke with the wrist, and the arm moves little
 * (`docs/reference/percussion-technique.md` 4). This tool measures the app pose.
 *
 * For each hand, it samples the pose at {@link RATE} samples each second, and adds up:
 *
 * - `shaft`: the turn of the shaft of the mallet, in degrees.
 * - `forearm` and `upper arm`: the turn of the forearm and of the upper arm, in degrees, and as a
 *   share of the turn of the shaft.
 * - `wrist path` and `head path`: the path of the wrist joint and of the mallet head, in meters,
 *   and the first as a share of the second.
 *
 * It gives two rows for each hand: all the play, with the moves between the kettles and to the
 * muffles, and the rolls alone. A roll is a run of at least {@link ROLL.strikes} strikes of one
 * hand on one target, each within {@link ROLL.gapSec} of the strike before it. The rolls are
 * wrist strokes when the forearm turns at most {@link LIMITS.forearm} of the turn of the shaft and
 * the wrist moves at most {@link LIMITS.wrist} of the path of the head.
 *
 * Usage: pnpm stroke-joints timpanist [--demo <id>]... [--set <changes>]
 */
import { Vector3 } from 'three';

import { setHolds } from './hold-sets.ts';
import { probeDemos } from './probe-demos.ts';
import { boneIndex } from '../src/models/rig.ts';
import type { BoneName } from '../src/models/rig.ts';
import { createScenePose, poseAt } from '../src/pose/pose-at.ts';
import type { StrikeTrack } from '../src/pose/strikes.ts';
import { posedPiecePoint, posedPoint, poseSkeleton } from '../src/pose/test-kinematics.ts';
import type { PosedSkeleton } from '../src/pose/test-kinematics.ts';
import { allAudible, sceneOf } from '../src/pose/test-scene.ts';
import { SWEEP_ROLES, playSample } from '../src/pose/test-sweep-roles.ts';
import { scoreOf } from '../src/score/test-score.ts';

/** The samples of the pose for each second of the song. */
const RATE = 240;

/** A roll: the least number of strikes of one hand, and the largest time between two of them. */
const ROLL = { strikes: 6, gapSec: 0.22 };

/** The largest shares of a roll that is a wrist stroke. */
const LIMITS = { forearm: 0.1, wrist: 0.05 };

/** The sums of one hand over some time ranges. */
interface Sums {
  seconds: number;
  shaft: number;
  forearm: number;
  upper: number;
  wristPath: number;
  headPath: number;
}

/**
 * Finds the rolls of one hand.
 *
 * @param track The strikes of the hand.
 * @returns The start and the end of each roll, in song seconds.
 */
function rollsOf(track: StrikeTrack): [from: number, to: number][] {
  const rolls: [number, number][] = [];
  const same = (a: number, b: number): boolean =>
    [0, 1, 2].every(
      (k) => Math.abs((track.points[a * 3 + k] ?? 0) - (track.points[b * 3 + k] ?? 0)) < 1e-6,
    );
  let first = 0;
  for (let i = 1; i <= track.starts.length; i++) {
    const gap = (track.starts[i] ?? Infinity) - (track.starts[i - 1] ?? 0);
    if (i < track.starts.length && gap <= ROLL.gapSec && same(i, i - 1)) {
      continue;
    }
    if (i - first >= ROLL.strikes) {
      rolls.push([track.starts[first] ?? 0, track.starts[i - 1] ?? 0]);
    }
    first = i;
  }
  return rolls;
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
  if (name !== 'timpanist') {
    throw new Error('Usage: pnpm stroke-joints timpanist [--demo <id>]... [--set <changes>]');
  }
  const asked = value('--demo');
  const changes = value('--set')[0];
  const undo = changes ? setHolds(changes).undo : (): void => {};
  const sweep = SWEEP_ROLES[name];
  let fails = 0;
  let found = 0;
  try {
    for (const demo of await probeDemos()) {
      const wanted = asked.length === 0 || asked.some((a) => demo.file.startsWith(a));
      if (!wanted || !sweep.hasRole(scoreOf(demo.bytes))) {
        continue;
      }
      const scene = sceneOf(demo.bytes);
      const index = scene.layout.players.findIndex((p) => p.cast.instrument === 'timpani');
      const plan = scene.plan.players[index];
      const place = scene.layout.players[index];
      if (!plan || !place || plan.note.family !== 'percussion') {
        continue;
      }
      found += 1;
      const { species, instrument, kettles, support } = place.cast;
      const model = scene.models.get(species, instrument, kettles, support);
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const binds = model.skeleton.positions;
      const tracks = { L: plan.note.left, R: plan.note.right };
      console.log(`\n${demo.file}: ${name} (${species})`);
      console.log(
        '| Hand | Range | Seconds | Shaft ° | Forearm ° (share) | Upper arm ° (share) | Head path m | Wrist path m (share) | Wrist stroke |',
      );
      console.log('|---|---|---:|---:|---|---|---:|---|---|');
      for (const side of ['L', 'R'] as const) {
        const track = tracks[side];
        if (!track) {
          continue;
        }
        const rolls = rollsOf(track);
        const all: Sums = { seconds: 0, shaft: 0, forearm: 0, upper: 0, wristPath: 0, headPath: 0 };
        const inRolls: Sums = { ...all };
        const bone = side === 'L' ? 'malletL' : 'malletR';
        const joint = (posed: PosedSkeleton, b: BoneName): Vector3 =>
          new Vector3(...posedPoint(posed, b, binds[boneIndex(b)] ?? [0, 0, 0]));
        let before: {
          fore: Vector3;
          upper: Vector3;
          shaft: Vector3;
          wrist: Vector3;
          head: Vector3;
        } | null = null;
        let roll = 0;
        for (let step = 0; step / RATE < scene.score.durationSec; step++) {
          const time = step / RATE;
          const pose = poseAt(
            scene.plan,
            ...playSample(scene, time + plan.timeOffset),
            audible,
            buffer,
          ).players[index];
          if (!pose) {
            throw new Error(`The pose has no player ${index}.`);
          }
          const posed = poseSkeleton(model, pose);
          const shoulder = joint(posed, `upperArm${side}`);
          const elbow = joint(posed, `forearm${side}`);
          const wrist = joint(posed, `hand${side}`);
          const grip = new Vector3(...posedPiecePoint(posed, { bone, at: [0, 0, 0] }));
          const head = new Vector3(...posedPiecePoint(posed, { bone, at: [0.3, 0, 0] }));
          const now = {
            fore: wrist.clone().sub(elbow).normalize(),
            upper: elbow.clone().sub(shoulder).normalize(),
            shaft: head.clone().sub(grip).normalize(),
            wrist,
            head,
          };
          while (roll < rolls.length && time > (rolls[roll]?.[1] ?? 0)) {
            roll += 1;
          }
          const rolling = roll < rolls.length && time >= (rolls[roll]?.[0] ?? Infinity);
          if (before) {
            for (const sums of rolling ? [all, inRolls] : [all]) {
              sums.seconds += 1 / RATE;
              sums.shaft += now.shaft.angleTo(before.shaft);
              sums.forearm += now.fore.angleTo(before.fore);
              sums.upper += now.upper.angleTo(before.upper);
              sums.wristPath += now.wrist.distanceTo(before.wrist);
              sums.headPath += now.head.distanceTo(before.head);
            }
          }
          before = now;
        }
        const degrees = (r: number): string => ((r * 180) / Math.PI).toFixed(0);
        const share = (part: number, whole: number): string =>
          whole > 0 ? `${((100 * part) / whole).toFixed(1)} %` : '-';
        for (const [label, sums] of [
          ['all the play', all],
          [`${rolls.length} rolls`, inRolls],
        ] as const) {
          const isRolls = sums === inRolls;
          const ok =
            sums.shaft > 0 &&
            sums.forearm <= LIMITS.forearm * sums.shaft &&
            sums.wristPath <= LIMITS.wrist * sums.headPath;
          if (isRolls && rolls.length > 0 && !ok) {
            fails += 1;
          }
          console.log(
            `| ${side} | ${label} | ${sums.seconds.toFixed(1)} | ${degrees(sums.shaft)} | ${degrees(sums.forearm)} (${share(sums.forearm, sums.shaft)}) | ${degrees(sums.upper)} (${share(sums.upper, sums.shaft)}) | ${sums.headPath.toFixed(2)} | ${sums.wristPath.toFixed(2)} (${share(sums.wristPath, sums.headPath)}) | ${isRolls ? (rolls.length === 0 ? '-' : ok ? 'yes' : 'NO') : ''} |`,
          );
        }
      }
    }
  } finally {
    undo();
  }
  if (found === 0) {
    throw new Error(`No demo has the role ${name}.`);
  }
  console.log(
    fails === 0
      ? '\nEach roll is a wrist stroke.'
      : `\n${fails} rows of rolls are no wrist strokes.`,
  );
  process.exitCode = fails === 0 ? 0 : 1;
}

await main(process.argv.slice(2));

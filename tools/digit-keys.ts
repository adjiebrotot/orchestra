/**
 * Measures how the digits of a pianist with digit bones lie on the keys (design 5.3), on the skin
 * of the body as the GPU poses it. The note targets of the sweep check only the palm, so a palm
 * on its target can hold each digit beside its key. This tool reads the digits.
 *
 * For each key of each sampled note, 0.02 s after the note start, it finds the lowest point of
 * the digit of the fingering (the skin on the bone of the digit, with its claw), and measures it
 * against the place where a finger plays the key (`pianoKeyPosition()`):
 *
 * - `side`: the distance along the keys, in cm, toward the high keys. The digit is on its key
 *   when this is less than half of the width of a white key.
 * - `depth`: the distance into the keys, in cm, toward the fallboard.
 * - `height`: the height above the top of the pressed key, in cm. A negative height is the depth
 *   of the digit in the key.
 *
 * The table gives the median, the 5th, and the 95th percentile of each measure for each paw and
 * each digit, and the share of the keys with the digit on its key: within {@link LIMITS}.
 *
 * Usage: pnpm digit-keys [--demo <id>]... [--every <n>] [--set <changes>]
 */
import { Vector3 } from 'three';

import { setHolds } from './hold-sets.ts';
import { probeDemos } from './probe-demos.ts';
import { BODY_BONES, DIGIT_BONES } from '../src/models/body-format.ts';
import {
  bodyOffsets,
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
} from '../src/models/body-rig.ts';
import { PIANO, PIANO_SCALE, pianoKeyPosition } from '../src/models/instruments/piano.ts';
import { createScenePose, poseAt } from '../src/pose/pose-at.ts';
import { posedPiecePoint, poseSkeleton } from '../src/pose/test-kinematics.ts';
import { allAudible, sceneOf } from '../src/pose/test-scene.ts';
import { PIANIST_SWEEP, playSample } from '../src/pose/test-sweep-roles.ts';
import { scoreOf } from '../src/score/test-score.ts';

/**
 * The limits of a digit on its key, in meters: the largest distance along the keys, the smallest
 * and the largest distance into the keys from the place of the finger, and the largest height
 * above and depth in the pressed key.
 */
const LIMITS = { side: 0.011, near: -0.045, far: 0.065, above: 0.008, in: 0.006 };

/** The measures of one digit on one key. */
interface KeyContact {
  readonly side: number;
  readonly depth: number;
  readonly height: number;
}

/**
 * Gives a percentile of some numbers.
 *
 * @param values The numbers.
 * @param share The share, from 0 to 1.
 * @returns The value, or NaN for no number.
 */
function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? Number.NaN;
}

/**
 * Runs the tool.
 *
 * @param args The arguments after the script.
 * @throws Error if no demo has a pianist with digit bones.
 */
async function main(args: readonly string[]): Promise<void> {
  const value = (name: string): string[] =>
    args.flatMap((a, i) => (a === name && args[i + 1] !== undefined ? [args[i + 1] ?? ''] : []));
  const every = Number(value('--every')[0] ?? 4);
  const asked = value('--demo');
  const changes = value('--set')[0];
  const undo = changes ? setHolds(changes).undo : (): void => {};
  try {
    for (const demo of await probeDemos()) {
      const wanted = asked.length === 0 || asked.some((a) => demo.file.startsWith(a));
      if (!wanted || !PIANIST_SWEEP.hasRole(scoreOf(demo.bytes))) {
        continue;
      }
      const scene = sceneOf(demo.bytes);
      const index = scene.plan.players.findIndex(
        (p) => p.note.family === 'keyboard' && p.note.fingerings !== null,
      );
      const plan = scene.plan.players[index];
      const place = scene.layout.players[index];
      if (!plan || !place || plan.note.family !== 'keyboard' || !plan.note.fingerings) {
        continue;
      }
      const { species, instrument, kettles, support } = place.cast;
      const model = scene.models.get(species, instrument, kettles, support);
      const rig = model.bodyRig;
      if (!rig?.body.digits) {
        continue;
      }
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const perVertex = rig.mesh.joints.length / (rig.mesh.positions.length / 3);
      const found = new Map<string, KeyContact[]>();
      for (const side of ['L', 'R'] as const) {
        const track = side === 'L' ? plan.note.left : plan.note.right;
        const fingering = plan.note.fingerings[side === 'L' ? 'left' : 'right'];
        const bones = DIGIT_BONES.filter((b) => b.endsWith(side)).map((b) => BODY_BONES.indexOf(b));
        for (let i = 0; i < track.starts.length; i += every) {
          const from = fingering.first[i] ?? 0;
          const to = fingering.first[i + 1] ?? from;
          if (to <= from) {
            continue;
          }
          const sample = playSample(scene, (track.starts[i] ?? 0) + plan.timeOffset + 0.02);
          const pose = poseAt(scene.plan, ...sample, audible, buffer).players[index];
          if (!pose) {
            throw new Error(`The pose has no player ${index}.`);
          }
          const posed = poseSkeleton(model, pose);
          const bodyPose = poseBodyBones(
            rig,
            model.skeleton,
            pose.rotations,
            bodyOffsets(pose),
            1,
            createBodyPose(),
          );
          const skin = skinBodyMesh(rig.mesh, bodyPose);
          // The axes of the keys in the model: along the keys, up, and into the keys.
          const at = (p: readonly [number, number, number]): Vector3 =>
            new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: [p[0], p[1], p[2]] }));
          const origin = at([0, 0, 0]);
          const along = at([1, 0, 0]).sub(origin).normalize();
          const up = at([0, 1, 0]).sub(origin).normalize();
          const into = at([0, 0, -1]).sub(origin).normalize();
          for (let j = from; j < to; j++) {
            const key = fingering.keys[j] ?? 60;
            const finger = fingering.fingers[j] ?? 3;
            const bone = bones[finger - 1] ?? -1;
            const target = at(pianoKeyPosition(key));
            const level = pose.keys?.[key - PIANO.keys[0]] ?? 0;
            let lowest: Vector3 | null = null;
            for (let v = 0; v < rig.mesh.positions.length / 3; v++) {
              if (rig.mesh.joints[v * perVertex] !== bone) {
                continue;
              }
              const p = new Vector3(skin[v * 3], skin[v * 3 + 1], skin[v * 3 + 2]);
              if (!lowest || p.dot(up) < lowest.dot(up)) {
                lowest = p;
              }
            }
            if (!lowest) {
              continue;
            }
            const d = lowest.sub(target);
            if (process.env['DIGIT_KEYS_LINES']) {
              console.log(
                `${side}${finger} t ${(track.starts[i] ?? 0).toFixed(2)} key ${key} side ${(d.dot(along) * 100).toFixed(1)} depth ${(d.dot(into) * 100).toFixed(1)} height ${((d.dot(up) + level * PIANO.keyDip * PIANO_SCALE) * 100).toFixed(1)} level ${level.toFixed(2)} keys ${to - from}`,
              );
            }
            const name = `${side} | ${finger}`;
            found.set(name, [
              ...(found.get(name) ?? []),
              {
                side: d.dot(along),
                depth: d.dot(into),
                height: d.dot(up) + level * PIANO.keyDip * PIANO_SCALE,
              },
            ]);
          }
        }
      }
      console.log(`\n${demo.file}: pianist (${species}), cm: median (5 % to 95 %)`);
      console.log('| Paw | Digit | Keys | Side | Depth | Height | On its key |');
      console.log('|---|---|---:|---|---|---|---:|');
      const cm = (values: readonly number[]): string =>
        `${(percentile(values, 0.5) * 100).toFixed(1)} (${(percentile(values, 0.05) * 100).toFixed(1)} to ${(percentile(values, 0.95) * 100).toFixed(1)})`;
      let all = 0;
      let good = 0;
      for (const [name, contacts] of [...found].toSorted(([a], [b]) => a.localeCompare(b))) {
        const on = contacts.filter(
          (c) =>
            Math.abs(c.side) <= LIMITS.side &&
            c.depth >= LIMITS.near &&
            c.depth <= LIMITS.far &&
            c.height <= LIMITS.above &&
            c.height >= -LIMITS.in,
        ).length;
        all += contacts.length;
        good += on;
        console.log(
          `| ${name} | ${contacts.length} | ${cm(contacts.map((c) => c.side))} | ${cm(contacts.map((c) => c.depth))} | ${cm(contacts.map((c) => c.height))} | ${((100 * on) / contacts.length).toFixed(0)} % |`,
        );
      }
      console.log(
        `${((100 * good) / Math.max(all, 1)).toFixed(1)} % of ${all} keys have their digit on them.`,
      );
      return;
    }
    throw new Error('No demo has a pianist with digit bones.');
  } finally {
    undo();
  }
}

await main(process.argv.slice(2));

/**
 * Measures how the digits of a pianist with digit bones lie on the keys (design 5.3), on the skin
 * of the body as the GPU poses it. The note targets of the sweep check only the palm, so a palm
 * on its target can hold each digit beside its key. This tool reads the digits.
 *
 * For each key of each sampled note, 0.02 s after the note start (`--at`), it finds the lowest point of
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
 * It also measures each digit of the paw that plays no key of the note: the height of its lowest
 * point above the key under it (a black key where the point lies over one, with the level of
 * each key in the pose). A digit more than {@link LIMITS.in} in a key presses a key that does not
 * sound. And it gives the share of the white keys whose digit lies in front of the black keys:
 * a digit is wider than the gap between two black keys.
 *
 * The last lines give the share by the class of the note (`KeyContact.note`). A chord that is
 * wider than the paw and a palm that is late are limits of the paw and of its speed, so the
 * share of the other notes shows the digits alone.
 *
 * Usage: pnpm digit-keys [--demo <id>]... [--all] [--every <n>] [--at <seconds>] [--set <changes>]
 *
 * With no `--demo`, the tool measures the first demo with a pianist, and with `--all` each one.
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
import { KICK_PIVOT } from '../src/pose/hands.ts';
import { POLAR_BEAR_PAW, WHITE_KEY, clawOffset } from '../src/pose/piano-fingering.ts';
import { posedPoint } from '../src/pose/test-kinematics.ts';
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

/** The size of a black key, in meters: its width, its height over the white keys, and its front. */
const BLACK = {
  halfWidth: (0.012 * PIANO_SCALE) / 2,
  height: 0.012 * PIANO_SCALE,
  front: (PIANO.whiteKeyLength - PIANO.blackKeyLength) * PIANO_SCALE,
};

/** The half width of a toe on the keys, in meters: the lowest point is at its middle. */
const TOE_HALF_WIDTH = 0.016;

/** The measures of one digit on one key. */
interface KeyContact {
  readonly side: number;
  readonly depth: number;
  readonly height: number;
  /**
   * The class of the note of the key. `wide`: a chord that is wider than the paw, so no place of
   * the palm puts each digit in the reach of its key. `late`: the claw place of the note (the
   * point around which the paw turns, `pianistTargets()` of `pose/test-sweep-roles.ts`) is more
   * than {@link PALM_LATE} off its place: the paw is on its way, or it stays up over the other
   * paw. `plain`: each other note.
   */
  readonly note: 'plain' | 'wide' | 'late';
}

/** The largest distance of the claw place of a paw from its place for a note that the paw reaches, in meters. */
const PALM_LATE = 0.005;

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
  const after = Number(value('--at')[0] ?? 0.02);
  const asked = value('--demo');
  const each = args.includes('--all') || asked.length > 1;
  let measured = 0;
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
      const idle: number[] = [];
      let whites = 0;
      let inFront = 0;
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
          const sample = playSample(scene, (track.starts[i] ?? 0) + plan.timeOffset + after);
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
          // The class of the note: a chord that is wider than the paw, or a palm that is late.
          const places: number[] = [];
          for (let j = from; j < to; j++) {
            places.push(
              pianoKeyPosition(fingering.keys[j] ?? 60)[0] -
                clawOffset(fingering.fingers[j] ?? 3, side, POLAR_BEAR_PAW),
            );
          }
          const reach = POLAR_BEAR_PAW.spreadReach * WHITE_KEY;
          const palmBind = side === 'L' ? model.body.palmL : model.body.palmR;
          const hand = side === 'L' ? plan.note.rig.left : plan.note.rig.right;
          const face = new Vector3(...hand.face);
          const aim = new Vector3(...(hand.aim ?? [0, 0, -1]));
          const tip = aim.addScaledVector(face, -aim.dot(face)).normalize();
          const row = new Vector3().crossVectors(face, tip).normalize();
          const pivot = track.turns?.pivots[i] ?? 0;
          const palmAt = new Vector3(
            ...posedPoint(posed, `hand${side}`, [
              palmBind[0],
              palmBind[1] - KICK_PIVOT,
              palmBind[2] + (side === 'L' ? -pivot : pivot),
            ]),
          );
          const palmOff = palmAt.distanceTo(
            new Vector3()
              .fromArray(track.points, i * 3)
              .addScaledVector(tip, KICK_PIVOT)
              .addScaledVector(row, pivot),
          );
          const noteClass: KeyContact['note'] =
            Math.max(...places) - Math.min(...places) > 2 * reach + 1e-9
              ? 'wide'
              : palmOff > PALM_LATE
                ? 'late'
                : 'plain';
          const lowestOf = (bone: number): Vector3 | null => {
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
            return lowest;
          };
          // The front edge of the white keys: the place of a finger on a white key lies behind it.
          const whiteTop = PIANO.keyTop * PIANO_SCALE;
          const front = at([0, whiteTop, 0]);
          const isBlackKey = (key: number): boolean => pianoKeyPosition(key)[1] > whiteTop + 1e-6;
          // The digits that play no key of the note: the height over the key under each.
          const playing = new Set<number>();
          for (let j = from; j < to; j++) {
            playing.add((fingering.fingers[j] ?? 3) - 1);
          }
          for (const [k, bone] of bones.entries()) {
            const low = playing.has(k) ? null : lowestOf(bone);
            if (!low) {
              continue;
            }
            const x = low.clone().sub(origin).dot(along);
            const deep = low.clone().sub(front).dot(into);
            let surface = whiteTop;
            let level = 0;
            let best = Infinity;
            for (let key = PIANO.keys[0]; key <= PIANO.keys[1]; key++) {
              const kx = pianoKeyPosition(key)[0];
              const black = isBlackKey(key);
              if (black && (deep < BLACK.front || Math.abs(x - kx) > BLACK.halfWidth)) {
                continue;
              }
              // A black key over the point wins over the white key under it.
              const off = black ? -1 : Math.abs(x - kx);
              if (off < best) {
                best = off;
                surface = whiteTop + (black ? BLACK.height : 0);
                level = pose.keys?.[key - PIANO.keys[0]] ?? 0;
              }
            }
            const gap =
              low.clone().sub(front).dot(up) +
              whiteTop -
              surface +
              level * PIANO.keyDip * PIANO_SCALE;
            idle.push(gap);
            if (process.env['DIGIT_KEYS_LINES']) {
              console.log(
                `idle ${side}${k + 1} t ${(track.starts[i] ?? 0).toFixed(2)} gap ${(gap * 100).toFixed(1)} deep ${(deep * 100).toFixed(1)} over ${surface > whiteTop ? 'black' : 'white'} level ${level.toFixed(2)} bend ${(((pose.digits?.[(side === 'L' ? 0 : 5) + k] ?? 0) * 180) / Math.PI).toFixed(0)}`,
              );
            }
          }
          for (let j = from; j < to; j++) {
            const key = fingering.keys[j] ?? 60;
            const finger = fingering.fingers[j] ?? 3;
            const bone = bones[finger - 1] ?? -1;
            const target = at(pianoKeyPosition(key));
            const level = pose.keys?.[key - PIANO.keys[0]] ?? 0;
            const lowest = lowestOf(bone);
            if (!lowest) {
              continue;
            }
            if (!isBlackKey(key)) {
              whites += 1;
              inFront +=
                lowest.clone().sub(front).dot(into) + TOE_HALF_WIDTH <= BLACK.front ? 1 : 0;
            }
            const d = lowest.sub(target);
            if (process.env['DIGIT_KEYS_LINES']) {
              console.log(
                `${side}${finger} t ${(track.starts[i] ?? 0).toFixed(2)} key ${key} side ${(d.dot(along) * 100).toFixed(1)} depth ${(d.dot(into) * 100).toFixed(1)} height ${((d.dot(up) + level * PIANO.keyDip * PIANO_SCALE) * 100).toFixed(1)} level ${level.toFixed(2)} keys ${to - from} ${noteClass}`,
              );
            }
            const name = `${side} | ${finger}`;
            found.set(name, [
              ...(found.get(name) ?? []),
              {
                side: d.dot(along),
                depth: d.dot(into),
                height: d.dot(up) + level * PIANO.keyDip * PIANO_SCALE,
                note: noteClass,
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
      const onKey = (c: KeyContact): boolean =>
        Math.abs(c.side) <= LIMITS.side &&
        c.depth >= LIMITS.near &&
        c.depth <= LIMITS.far &&
        c.height <= LIMITS.above &&
        c.height >= -LIMITS.in;
      const classes = { plain: [0, 0], wide: [0, 0], late: [0, 0] };
      for (const [name, contacts] of [...found].toSorted(([a], [b]) => a.localeCompare(b))) {
        const on = contacts.filter(onKey).length;
        all += contacts.length;
        good += on;
        for (const c of contacts) {
          const sums = classes[c.note];
          sums[0] = (sums[0] ?? 0) + 1;
          sums[1] = (sums[1] ?? 0) + (onKey(c) ? 1 : 0);
        }
        console.log(
          `| ${name} | ${contacts.length} | ${cm(contacts.map((c) => c.side))} | ${cm(contacts.map((c) => c.depth))} | ${cm(contacts.map((c) => c.height))} | ${((100 * on) / contacts.length).toFixed(0)} % |`,
        );
      }
      console.log(
        `${((100 * good) / Math.max(all, 1)).toFixed(1)} % of ${all} keys have their digit on them.`,
      );
      const classLine = (label: string, [count, on]: readonly number[]): string =>
        `${label}: ${count ?? 0} keys, ${(count ?? 0) > 0 ? ((100 * (on ?? 0)) / (count ?? 1)).toFixed(1) : '-'} % with their digit on them`;
      console.log(classLine('  Notes that the paw spans and reaches in time', classes.plain));
      console.log(classLine('  Chords wider than the paw', classes.wide));
      console.log(classLine('  Notes at which the paw is off its place', classes.late));
      console.log(
        `${((100 * inFront) / Math.max(whites, 1)).toFixed(1)} % of ${whites} white keys have their digit in front of the black keys.`,
      );
      const pressed = idle.filter((gap) => gap < -LIMITS.in).length;
      console.log(
        `Digits that play no key: ${idle.length}, height over the key under them ${cm(idle)} cm, ${((100 * pressed) / Math.max(idle.length, 1)).toFixed(1)} % more than ${(LIMITS.in * 100).toFixed(1)} cm in a key.`,
      );
      measured += 1;
      if (!each) {
        return;
      }
    }
    if (measured > 0) {
      return;
    }
    throw new Error('No demo has a pianist with digit bones.');
  } finally {
    undo();
  }
}

await main(process.argv.slice(2));

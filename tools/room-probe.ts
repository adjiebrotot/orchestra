/**
 * Probes if the camera of Cinematic mode stands inside the concert hall (design 5.6). For each
 * demo, after the changes of `demos/patches.json`, and for each section size, the probe builds the
 * score, the layout, and the shot plan as the app does. Then it samples `cameraAt()` each
 * {@link STEP} from 0 to the end of the song, with the view of Cinematic mode in the hall, and it
 * tests each camera against the space inside the fronts of the boxes and the balconies, with a
 * margin of {@link HALL_CAMERA_MARGIN}.
 *
 * The tool prints, for each kind of shot, the samples, the shots, and the songs with a camera
 * outside the room. With the room, it also prints how far the room moved the cameras: the swing
 * around the target, the change of the distance, the largest step of the camera between two
 * samples, and the cameras of a close shot that were clear before and are not clear now (the
 * line of sight or the distance to a box, as the planner tests them). It counts the cuts that
 * break the 30° rule (5.6) with no room and with the room.
 *
 * `--no-room` gives the camera no room, so it shows the cameras of the plan as they were before
 * the room. `--worst <n>` sets the number of printed samples, and `--kind <kind>` keeps one kind
 * of shot in that list. `--json <file>` writes the worst sample of each shot of the list, with its
 * song time, for the choice of frames to render. `--verbose` prints each close shot that is not
 * clear now.
 *
 * Usage: pnpm room-probe [--no-room] [--worst <n>] [--kind <kind>] [--json <file>] [--verbose]
 */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { layoutScene } from '@pawchestra/core/models/layout-scene.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import type { Transport } from '@pawchestra/core/pose/types.ts';
import { HALL_CAMERA_MARGIN, hallCameraRoom } from '@pawchestra/render/hall-interior.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import type { Score, SectionSize } from '@pawchestra/core/score/types.ts';
import { cameraAt, createCameraPose } from '@pawchestra/core/shots/camera-at.ts';
import { bodyBoxes, cameraClear, prepareClearance } from '@pawchestra/core/shots/clearance.ts';
import { SHOT_SEED, prepareShots } from '@pawchestra/core/shots/prepare.ts';
import { roomExcess } from '@pawchestra/core/shots/room.ts';
import type { ShotRoom } from '@pawchestra/core/shots/room.ts';
import type { CameraView, ShotPlan } from '@pawchestra/core/shots/types.ts';
import { CINEMA_ASPECT } from '@pawchestra/core/shots/view.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';

/** The step of the song time between two samples, in seconds. */
const STEP = 0.1;

/** The section sizes of the setting (design 3.8). */
const SIZES: readonly SectionSize[] = ['auto', 'one-per-part', 'full'];

/** The 30° rule of design 5.6, in radians, and the ratio of the frame sizes that also passes it. */
const JUMP = { angle: (30 * Math.PI) / 180, size: 1.5 } as const;

/** The transport of a play from the song start. */
const PLAYING: Transport = {
  playing: true,
  changedAtWall: 0,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 3,
  leadSec: Infinity,
};

/** The names of the planes of {@link hallCameraRoom}, in its order. */
const WALLS = [
  'floor',
  'ceiling',
  'stage wall',
  'audience wall',
  'left wall',
  'right wall',
  'left slat wall',
  'right slat wall',
  'organ',
];

/** The counts of one kind of shot, or of all kinds. */
interface Count {
  samples: number;
  outside: number;
  shots: Set<string>;
  shotsOutside: Set<string>;
  /** The sum and the largest of the distances out of the room, in meters. */
  excessSum: number;
  excessMax: number;
  /** The samples that the room moved, and the sum and the largest swing in degrees. */
  moved: number;
  swingSum: number;
  swingMax: number;
  /** The largest change of the distance to the target, in meters. */
  pulled: number;
  /** The largest step of the camera between two samples of one shot, in meters. */
  step: number;
  /** The moved samples of a close shot that was clear before and is not clear now. */
  blocked: number;
  blockedShots: Set<string>;
}

/** One camera outside the room. */
interface Outside {
  readonly song: string;
  readonly size: SectionSize;
  readonly time: number;
  readonly shot: number;
  readonly kind: string;
  readonly position: readonly number[];
  readonly excess: number;
  readonly wall: string;
}

/** The totals of the run. */
interface Totals {
  readonly byKind: Map<string, Count>;
  readonly total: Count;
  readonly byWall: Map<string, number>;
  readonly songs: Set<string>;
  readonly songsOutside: Set<string>;
  readonly outside: Outside[];
  /** The cuts, and the cuts that break the 30° rule with no room and with the room. */
  readonly cuts: { all: number; weakPlain: number; weakRoom: number };
}

/** The options of the run. */
interface Options {
  readonly useRoom: boolean;
  readonly verbose: boolean;
}

/**
 * Makes an empty count.
 *
 * @returns The count.
 */
function newCount(): Count {
  return {
    samples: 0,
    outside: 0,
    shots: new Set(),
    shotsOutside: new Set(),
    excessSum: 0,
    excessMax: 0,
    moved: 0,
    swingSum: 0,
    swingMax: 0,
    pulled: 0,
    step: 0,
    blocked: 0,
    blockedShots: new Set(),
  };
}

/**
 * Gives the plane of a room that a point is farthest out of.
 *
 * @param room The room.
 * @param position The position.
 * @returns The name of the wall.
 */
function worstWall(room: ShotRoom, position: readonly number[]): string {
  let best = 0;
  let worst = -Infinity;
  room.planes.forEach(([nx, ny, nz, d], i) => {
    const excess = nx * (position[0] ?? 0) + ny * (position[1] ?? 0) + nz * (position[2] ?? 0) - d;
    if (excess > worst) {
      worst = excess;
      best = i;
    }
  });
  return WALLS[best] ?? `plane ${best}`;
}

/**
 * Gives the vector from a target to a position.
 *
 * @param position The position.
 * @param target The target.
 * @returns The vector.
 */
function fromTarget(
  position: readonly number[],
  target: readonly number[],
): [number, number, number] {
  return [
    (position[0] ?? 0) - (target[0] ?? 0),
    (position[1] ?? 0) - (target[1] ?? 0),
    (position[2] ?? 0) - (target[2] ?? 0),
  ];
}

/**
 * Gives the swing of a camera around its target on the stage plane, between two positions.
 *
 * @param a A position.
 * @param b Another position.
 * @param target The target.
 * @returns The swing, in degrees.
 */
function swingDegrees(
  a: readonly number[],
  b: readonly number[],
  target: readonly number[],
): number {
  const [ax, , az] = fromTarget(a, target);
  const [bx, , bz] = fromTarget(b, target);
  const turn = Math.atan2(ax, az) - Math.atan2(bx, bz);
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * (180 / Math.PI);
}

/**
 * Counts the cuts of a plan that break the 30° rule, with no room and with the room.
 *
 * @param plan The plan.
 * @param durationSec The duration of the song, in seconds.
 * @param room The room.
 * @param totals The totals to write.
 */
function countCuts(plan: ShotPlan, durationSec: number, room: ShotRoom, totals: Totals): void {
  const a = createCameraPose();
  const b = createCameraPose();
  for (let i = 1; i < plan.shots.length; i++) {
    const shot = plan.shots[i];
    const before = plan.shots[i - 1];
    if (!shot || !before || shot.startSec <= 0 || shot.startSec >= durationSec) {
      continue;
    }
    totals.cuts.all++;
    for (const withRoom of [false, true]) {
      const view: CameraView = {
        aspect: CINEMA_ASPECT,
        still: false,
        room: withRoom ? room : null,
      };
      cameraAt(plan, shot.startSec - 1e-3, PLAYING, view, a);
      cameraAt(plan, shot.startSec + 1e-3, PLAYING, view, b);
      const from = fromTarget(a.position, before.target);
      const to = fromTarget(b.position, shot.target);
      const lengths = Math.hypot(...from) * Math.hypot(...to);
      const cos = (from[0] * to[0] + from[1] * to[1] + from[2] * to[2]) / lengths;
      const angle = Math.acos(Math.min(1, Math.max(-1, cos)));
      const frame =
        (Math.hypot(...from) * Math.tan((a.fov * Math.PI) / 360)) /
        (Math.hypot(...to) * Math.tan((b.fov * Math.PI) / 360));
      if (angle < JUMP.angle && Math.max(frame, 1 / frame) < JUMP.size) {
        totals.cuts[withRoom ? 'weakRoom' : 'weakPlain']++;
      }
    }
  }
}

/**
 * Probes the cameras of one song.
 *
 * @param demo The id of the demo.
 * @param size The section size.
 * @param score The score.
 * @param options The options of the run.
 * @param totals The totals to write.
 */
function probeSong(
  demo: string,
  size: SectionSize,
  score: Score,
  options: Options,
  totals: Totals,
): void {
  const models = new ModelCache();
  const layout = layoutScene(score, models);
  const plan = prepareShots(score, layout, SHOT_SEED, models);
  const clearance = prepareClearance(layout, models);
  const room = hallCameraRoom(layout.stageSide);
  const view: CameraView = {
    aspect: CINEMA_ASPECT,
    still: false,
    room: options.useRoom ? room : null,
  };
  const plainView: CameraView = { aspect: CINEMA_ASPECT, still: false, room: null };
  const song = `${demo} ${size}`;
  totals.songs.add(song);
  countCuts(plan, score.durationSec, room, totals);
  const camera = createCameraPose();
  const plain = createCameraPose();
  let last: readonly number[] | null = null;
  let lastShot = -1;
  const count = Math.floor(score.durationSec / STEP) + 1;
  for (let i = 0; i < count; i++) {
    const time = i * STEP;
    cameraAt(plan, time, PLAYING, view, camera);
    const shot = Math.max(
      0,
      plan.starts.findLastIndex((start) => start <= time),
    );
    const planned = plan.shots[shot];
    const kind = planned?.kind ?? 'wide';
    const target = planned?.target ?? [0, 0, 0];
    const key = `${song} ${shot}`;
    let group = totals.byKind.get(kind);
    if (!group) {
      group = newCount();
      totals.byKind.set(kind, group);
    }
    const counts = [group, totals.total];
    for (const c of counts) {
      c.samples++;
      c.shots.add(key);
      if (last && shot === lastShot) {
        c.step = Math.max(c.step, Math.hypot(...fromTarget(camera.position, last)));
      }
    }
    last = [...camera.position];
    lastShot = shot;
    if (options.useRoom) {
      cameraAt(plan, time, PLAYING, plainView, plain);
      if (Math.hypot(...fromTarget(camera.position, plain.position)) > 1e-9) {
        const swing = swingDegrees(camera.position, plain.position, target);
        const pull = Math.abs(
          Math.hypot(...fromTarget(camera.position, target)) -
            Math.hypot(...fromTarget(plain.position, target)),
        );
        for (const c of counts) {
          c.moved++;
          c.swingSum += swing;
          c.swingMax = Math.max(c.swingMax, swing);
          c.pulled = Math.max(c.pulled, pull);
        }
        if (kind !== 'wide' && kind !== 'high') {
          const skip = bodyBoxes(clearance, target);
          const was = cameraClear(clearance, target, plain.position, plain.position, skip);
          const now = cameraClear(clearance, target, camera.position, camera.position, skip);
          if (was && !now) {
            if (options.verbose && !group.blockedShots.has(key)) {
              const f = (v: readonly number[]): string => v.map((x) => x.toFixed(1)).join(', ');
              console.log(
                `blocked: ${key} ${kind} t=${time.toFixed(1)} target (${f(target)}) was (${f(plain.position)}) now (${f(camera.position)})`,
              );
            }
            for (const c of counts) {
              c.blocked++;
              c.blockedShots.add(key);
            }
          }
        }
      }
    }
    const excess = roomExcess(room, camera.position);
    if (excess > 0) {
      const wall = worstWall(room, camera.position);
      for (const c of counts) {
        c.outside++;
        c.shotsOutside.add(key);
        c.excessSum += excess;
        c.excessMax = Math.max(c.excessMax, excess);
      }
      totals.songsOutside.add(song);
      totals.byWall.set(wall, (totals.byWall.get(wall) ?? 0) + 1);
      totals.outside.push({
        song: demo,
        size,
        time,
        shot,
        kind,
        position: [...camera.position],
        excess,
        wall,
      });
    }
  }
}

/**
 * Formats the counts of one kind of shot.
 *
 * @param name The name of the kind.
 * @param c The counts.
 * @param useRoom True if the run used the room.
 * @returns The text, as one line or two.
 */
function describe(name: string, c: Count, useRoom: boolean): string {
  const out = c.excessSum / Math.max(1, c.outside);
  const head =
    `  ${name.padEnd(10)} outside: ${c.outside} of ${c.samples} samples, ` +
    `${c.shotsOutside.size} of ${c.shots.size} shots, ${out.toFixed(1)} m on average and ` +
    `${c.excessMax.toFixed(1)} m at most`;
  if (!useRoom) {
    return head;
  }
  const swing = c.swingSum / Math.max(1, c.moved);
  return (
    `${head}\n             moved: ${c.moved} samples, swing ${swing.toFixed(1)} deg on average and ` +
    `${c.swingMax.toFixed(1)} at most, distance change ${c.pulled.toFixed(2)} m, largest step ` +
    `${c.step.toFixed(2)} m, new blocks ${c.blocked} samples in ${c.blockedShots.size} shots`
  );
}

const { values } = parseArgs({
  options: {
    'no-room': { type: 'boolean', default: false },
    worst: { type: 'string', default: '12' },
    json: { type: 'string' },
    kind: { type: 'string' },
    verbose: { type: 'boolean', default: false },
  },
});
const options: Options = { useRoom: !values['no-room'], verbose: values.verbose };
const totals: Totals = {
  byKind: new Map(),
  total: newCount(),
  byWall: new Map(),
  songs: new Set(),
  songsOutside: new Set(),
  outside: [],
  cuts: { all: 0, weakPlain: 0, weakRoom: 0 },
};
for (const demo of await patchedDemos()) {
  for (const size of SIZES) {
    const result = buildScore(demo.bytes, size);
    if (!result.ok) {
      throw new Error(`buildScore() refused ${demo.id}: ${result.error}.`);
    }
    probeSong(demo.id, size, result.score, options, totals);
  }
}

const mode = options.useRoom ? 'with the room' : 'with no room';
console.log(`Room probe ${mode}, margin ${HALL_CAMERA_MARGIN} m, step ${STEP} s.`);
console.log(
  `Songs with a camera outside the room: ${totals.songsOutside.size} of ${totals.songs.size}.`,
);
console.log(describe('all', totals.total, options.useRoom));
const kinds = [...totals.byKind].toSorted((a, b) => b[1].outside - a[1].outside);
for (const [kind, c] of kinds) {
  console.log(describe(kind, c, options.useRoom));
}
console.log(
  `Worst wall of each sample outside: ${JSON.stringify(Object.fromEntries(totals.byWall))}`,
);
const { cuts } = totals;
console.log(
  `Cuts: ${cuts.all}. Cuts that break the 30 degree rule: ${cuts.weakPlain} with no room, ${cuts.weakRoom} with the room.`,
);
const listed = totals.outside
  .filter((o) => values.kind === undefined || o.kind === values.kind)
  .toSorted((a, b) => b.excess - a.excess);
for (const o of listed.slice(0, Number(values.worst))) {
  const p = o.position.map((v) => v.toFixed(1)).join(', ');
  console.log(
    `  ${o.song} ${o.size} t=${o.time.toFixed(1)} shot ${o.shot} ${o.kind} at (${p}) is ${o.excess.toFixed(1)} m out of the ${o.wall}`,
  );
}
if (values.json) {
  const shots = new Map<string, Outside>();
  for (const o of listed) {
    const key = `${o.song} ${o.size} ${o.shot}`;
    if (!shots.has(key)) {
      shots.set(key, o);
    }
  }
  await writeFile(values.json, JSON.stringify([...shots.values()], null, 1));
}

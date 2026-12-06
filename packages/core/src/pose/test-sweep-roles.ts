import { Triangle, Vector3 } from 'three';

import { BODIES } from '../models/bodies.ts';
import { CONDUCTOR, castScore } from '../models/cast.ts';
import { layoutScene } from '../models/layout-scene.ts';
import { ModelCache } from '../models/model-cache.ts';
import { violinPianoDuoFile } from '../models/test-chamber.ts';
import { PIANO } from '../models/instruments/piano.ts';
import { STRING_SCALES, VIOLIN } from '../models/instruments/strings.ts';
import type { InstrumentId } from '../models/instruments/types.ts';
import { INSTRUMENT_SUPPORTS } from '../models/player.ts';
import { buildSupport } from '../models/props.ts';
import type { PlayerModel } from '../models/player.ts';
import type { BoneName } from '../models/rig.ts';
import { SPECIES, instrumentScale } from '../models/species.ts';
import type { SpeciesId, SpeciesParams } from '../models/species.ts';
import { scoreOf } from '../score/test-score.ts';
import { countInAt } from './count-in.ts';
import { END_BOW_SEC } from './end-bow.ts';
import { preparePoses } from './plan.ts';
import type { PosePlan } from './plan.ts';
import { createScenePose, poseAt } from './pose-at.ts';
import { LOWER_MAX_SEC } from './rest.ts';
import { closeSurface, closedPart, openLoops, posedPart } from './test-clearance.ts';
import type { ClosedSurface, PosedPart } from './test-clearance.ts';
import { posedPiecePoint, posedPoint } from './test-kinematics.ts';
import type { PosedSkeleton } from './test-kinematics.ts';
import { NOT_STARTED, PLAYING, allAudible, ofConductor, seatSpecies } from './test-scene.ts';
import type { Recast, TestScene } from './test-scene.ts';
import { BODY_OBSTACLE } from './test-sweep.ts';
import type {
  AcceptedDepth,
  NoteTarget,
  RoleSweep,
  SweepObstacle,
  SweepPart,
  SweepSample,
} from './test-sweep.ts';
import type { Transport } from './types.ts';

/**
 * The triangles of these bones are one surface with an open loop at each cut to an upper arm. The
 * triangles of the shoulder bones join the two cuts across the back, so with no shoulders, the two
 * cuts are one loop.
 */
const SWEEP_BODY_BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  'eyeL',
  'eyeR',
  'earL',
  'earR',
  'tail1',
  'tail2',
  'shoulderL',
  'shoulderR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
] as const satisfies readonly BoneName[];

/** The open loops of {@link SWEEP_BODY_BONES}: the cuts to the two upper arms. */
const BODY_LOOPS = 2;

/**
 * The open loops of {@link SWEEP_BODY_BONES} of each Tripo hand rig, by its body name (the
 * `README.md` of each model folder). The key is the name and not the GLB file, so that a body of
 * another GLB file of the animal (`--glb`, `tools/rig/src/glb-swap.ts`) also finds its loops:
 *
 * - The polar bear: 16 open loops, the cuts to the two upper arms and the open loops of the source
 *   mesh and of its lids.
 * - The badger: 7 open loops, the cuts to the two upper arms, the 3 open loops of the Tripo badger
 *   (the socket and the open rim of the loose right eyeball, and a hole of 4 edges at the root of
 *   the left ear), and the edges of the 2 lids.
 * - The beaver: 23 open loops, the cuts to the two upper arms, the 19 open loops of the Tripo
 *   beaver (the 2 eye sockets, the top of the teeth, and the 16 whisker strips), and the edges of
 *   the 2 lids.
 * - The bear: 8 open loops, the cuts to the two upper arms, the 2 open loops of the Tripo bear (a
 *   hole of 5 edges at the front of the mouth, and the root of the tail ball), the open backs of
 *   the 2 eyeballs, and the edges of the 2 lids.
 * - The cat: 20 open loops, the cuts to the two upper arms and 18 open loops of the fourth Tripo
 *   cat and of its eyes and lids.
 * - The deer: 6 open loops, the cuts to the two upper arms, the open backs of the 2 eyeballs of
 *   the Tripo fawn, and the edges of the 2 lids.
 * - The dog: 7 open loops, the cuts to the two upper arms and 5 open loops of the Tripo beagle.
 * - The elephant: 4 open loops, the cuts to the two upper arms and the edges of the 2 lids. The
 *   Tripo elephant has no open edge.
 * - The fox: 7 open loops, the cuts to the two upper arms, the open rims of the 2 eye domes of the
 *   Tripo fox, a slit of 3 edges at its crotch, and the edges of the 2 lids.
 * - The hippo: 10 open loops, the cuts to the two upper arms, the rims of the 2 eyeballs, the 2
 *   holes of the head under them, the 2 teeth, and the edges of the 2 lids.
 * - The monkey: 6 open loops, the cuts to the two upper arms and 4 open loops of the Tripo monkey.
 * - The mouse: 22 open loops, the cuts to the two upper arms, 18 open loops of the Tripo mouse (the
 *   8 whisker strips, the rims and the inner edges of the 2 eye sockets, 4 small holes beside the
 *   eyes, a hole at the root of the left ear, and an edge pair at the lower belly), and the edges
 *   of the 2 lids.
 * - The panda: 6 open loops, the cuts to the two upper arms, the open rims of the 2 eyeballs of the
 *   Tripo panda, and the edges of the 2 lids.
 * - The penguin: 22 open loops, the cuts to the two upper arms, 18 open loops of the Tripo penguin
 *   (the 2 eye sockets, the open backs of the 2 eyeballs, 12 small holes of the feet, and 2 of the
 *   tail), and the edges of the 2 lids.
 * - The pig: 7 open loops, the cuts to the two upper arms, 3 small open loops of the Tripo pig at
 *   the roots of the ears, and the edges of the 2 lids.
 * - The rhino: 6 open loops, the cuts to the two upper arms, the open rims of the 2 eyeballs of the
 *   Tripo rhino, and the edges of the 2 lids.
 * - The rabbit: 17 open loops, the cuts to the two upper arms, 13 open loops of the fifth Tripo
 *   rabbit (the 8 whisker strips, the 2 eye sockets, the open backs of the 2 eyeballs, and a hole
 *   of 8 edges under the chin), and the edges of the 2 lids.
 * - The wolf: 5 open loops, the cuts to the two upper arms and 3 open loops of the Tripo wolf.
 */
const TRIPO_BODY_LOOPS: ReadonlyMap<string, number> = new Map([
  ['badger', 7],
  ['polar-bear', 16],
  ['bear', 8],
  ['beaver', 23],
  ['cat', 20],
  ['deer', 6],
  ['dog', 7],
  ['elephant', 4],
  ['fox', 7],
  ['hippo', 10],
  ['monkey', 6],
  ['mouse', 22],
  ['penguin', 22],
  ['pig', 7],
  ['panda', 6],
  ['rabbit', 17],
  ['rhino', 6],
  ['wolf', 5],
]);

/**
 * A standing body is a new object with the GLB file of its seated body, so the file finds its key
 * in `BODIES`. Gives the loops of {@link TRIPO_BODY_LOOPS}, or `loops` when none is listed.
 */
function bodyLoops(posed: PosedSkeleton, loops: number): number {
  const { source } = posed.model.bodyRig.body;
  const name = Object.entries(BODIES).find(([, body]) => body?.source === source)?.[0];
  return (name === undefined ? undefined : TRIPO_BODY_LOOPS.get(name)) ?? loops;
}

const ARM_PARTS: readonly SweepPart[] = [
  { name: 'paws', bones: ['handL', 'handR'] },
  { name: 'claws', bones: ['fingersL', 'fingersR'] },
  { name: 'forearms', bones: ['forearmL', 'forearmR'] },
  { name: 'upper arms', bones: ['upperArmL', 'upperArmR'] },
];

/**
 * The largest depth of a held instrument in the body, in meters: the instrument presses the fur
 * where a real player touches it, as the contrabass on the lower belly, and goes no further in.
 */
const INSTRUMENT_CONTACT = 0.02;

/**
 * The sweep measures a held instrument in the body only, with {@link INSTRUMENT_CONTACT}, because
 * a real player touches the instrument with the body: the chin rest of a violin under the jaw, the
 * back of a cello or a contrabass on the chest, and the lip plate of a flute on the chin.
 */
export const INSTRUMENT_PART: SweepPart = {
  name: 'instrument',
  bones: ['instrument', 'slide'],
  into: [BODY_OBSTACLE],
  limit: INSTRUMENT_CONTACT,
};

/**
 * The contact depth of a paw in a body, in meters: 0.01 of the height of the conductor bear, with
 * a margin. A paw that rests on the belly or a knee presses the fur a little.
 */
const CONTACT = 0.015;

/** In seconds. */
const PLAY_STEP = 0.25;

/** In seconds. */
const LOWER_STEP = { hold: 0.5, move: 0.1 } as const;

const STOPPED: Transport = { ...PLAYING, playing: false, changedAtWall: 10, before: PLAYING };

/**
 * Gives the sample of a song time, in seconds, in a play that started at the wall time 10 s, with
 * the count-in first.
 */
export function playSample(scene: TestScene, song: number): SweepSample {
  return [song, 10 + song + countInAt(scene.plan.beats, 0).lengthSec, PLAYING];
}

function* playSamples(scene: TestScene): Generator<SweepSample> {
  const start = -countInAt(scene.plan.beats, 0).lengthSec;
  for (let song = start; song <= scene.score.durationSec; song += PLAY_STEP) {
    yield playSample(scene, song);
  }
}

function bodySurface(posed: PosedSkeleton): ClosedSurface {
  return closedPart(posed, SWEEP_BODY_BONES, bodyLoops(posed, BODY_LOOPS));
}

const SEATS = new WeakMap<PlayerModel, ClosedSurface>();

/**
 * Gives the seat of a player in the axes of the player model. The seat stands on the floor and
 * does not move, so the seat of one pose serves all poses.
 */
function seatSurface(posed: PosedSkeleton): ClosedSurface {
  const known = SEATS.get(posed.model);
  if (known) {
    return known;
  }
  const mesh = buildSupport(posed.model.support, posed.model.seat);
  const p = mesh?.positions ?? new Float32Array();
  const corner = (k: number): Vector3 => new Vector3(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
  const triangles: Triangle[] = [];
  for (let k = 0; k + 2 < p.length / 3; k += 3) {
    triangles.push(new Triangle(corner(k), corner(k + 1), corner(k + 2)));
  }
  const seat = closeSurface(triangles, 0);
  SEATS.set(posed.model, seat);
  return seat;
}

/** A seat that fits the legs must not cut the knees, the shins, or the feet. */
const SEATED_PARTS: readonly SweepPart[] = [
  {
    name: 'legs',
    bones: ['thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'],
    into: ['stool'],
  },
  { name: 'haunch', bones: ['hips', 'tail1', 'tail2'], into: ['stool'] },
];

/**
 * The largest ratio of the area of a closed shell to the diagonal of its box, in meters, for a
 * string of the harp: a thin box of 4 mm at the scale 1 has the ratio 0.016, and each bar of the
 * frame has 0.1 or more.
 */
const HARP_STRING_RATIO = 0.05;

const HARP_FRAMES = new WeakMap<PlayerModel, ClosedSurface>();

/**
 * The strings are thin prisms with open ends that a palm plucks, so the frame leaves out each open
 * shell and each shell with a small ratio of its area to its size ({@link HARP_STRING_RATIO}),
 * such as a pedal. The harp stands on the floor and does not move, so the frame of one pose serves
 * all poses.
 */
function harpFrame(posed: PosedSkeleton): ClosedSurface {
  const known = HARP_FRAMES.get(posed.model);
  if (known) {
    return known;
  }
  const part = posedPart(posed, ['instrument']);
  const shells = (part.closed?.() ?? [part]).filter((shell) => {
    const area = shell.triangles.reduce((sum, triangle) => sum + triangle.getArea(), 0);
    const size = shell.box.getSize(new Vector3()).length();
    return openLoops(shell.triangles) === 0 && area / size > HARP_STRING_RATIO;
  });
  const frame = closeSurface(
    shells.flatMap((shell) => shell.triangles),
    0,
  );
  HARP_FRAMES.set(posed.model, frame);
  return frame;
}

/** Each palm rests on the string of its note just before the note start (design 5.3). */
function harpistTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'harp') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    const track = side === 'L' ? layer.left : layer.right;
    const palm = side === 'L' ? model.body.palmL : model.body.palmR;
    return Array.from(track.starts, (start: number, i): NoteTarget => {
      const point = new Vector3().fromArray(track.points, i * 3);
      return {
        side,
        sample: playSample(scene, start + timeOffset - 0.001),
        error: (posed) => new Vector3(...posedPoint(posed, `hand${side}`, palm)).distanceTo(point),
      };
    });
  });
}

/**
 * Tells if `p`, in the piano axes, is on the keys or the key bed under them: a claw may press a
 * key down, and the key bed is 0.08 m under the top of the keys.
 */
function onKeyboard(p: Vector3): boolean {
  return (
    Math.abs(p.x) <= PIANO.keyboardWidth / 2 + 0.005 &&
    p.z <= 0.005 &&
    p.z >= -PIANO.whiteKeyLength - 0.005 &&
    p.y >= PIANO.keyTop - 0.085
  );
}

const CASES = new WeakMap<PlayerModel, PianoCase>();

interface PianoCase {
  /** The closed shells, each with its own box, for a fast gap. */
  readonly shells: readonly PosedPart[];
  /** The shells as one closed surface, for the depth of a point. */
  readonly surface: ClosedSurface;
}

/**
 * The strings are flat strips with an open edge under the lid, so the case leaves out each shell
 * with an open loop. The piano stands on the floor and does not move, so the case of one pose
 * serves all poses.
 */
export function pianoCase(posed: PosedSkeleton): PianoCase {
  const known = CASES.get(posed.model);
  if (known) {
    return known;
  }

  const piano = posed.model.pieces.find((p) => p.piece.bone === 'instrument');
  const origin = new Vector3(...(piano?.at.position ?? [0, 0, 0]));
  const middle = new Vector3();
  const part = posedPart(posed, ['instrument'], (corners) => {
    middle.set(0, 0, 0);
    for (const corner of corners) {
      middle.add(corner);
    }
    return !onKeyboard(middle.divideScalar(corners.length).sub(origin));
  });
  const shells = (part.closed?.() ?? [part]).filter((shell) => openLoops(shell.triangles) === 0);
  const found = {
    shells,
    surface: closeSurface(
      shells.flatMap((shell) => shell.triangles),
      0,
    ),
  };
  CASES.set(posed.model, found);
  return found;
}

/** Each palm is on its keys 0.02 s after the note start (design 5.3). */
function pianistTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'keyboard') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    const track = side === 'L' ? layer.left : layer.right;
    const palm = side === 'L' ? model.body.palmL : model.body.palmR;
    return Array.from(track.starts, (start: number, i): NoteTarget => {
      const point = new Vector3().fromArray(track.points, i * 3);
      return {
        side,
        sample: playSample(scene, start + timeOffset + 0.02),
        error: (posed) => new Vector3(...posedPoint(posed, `hand${side}`, palm)).distanceTo(point),
      };
    });
  });
}

/** The sweep of the pianist (design 5.3). */
export const PIANIST_SWEEP: RoleSweep = {
  role: 'pianist',
  parts: ARM_PARTS,
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'case', surface: (posed) => pianoCase(posed).surface },
  ],
  contact: CONTACT,
  accepted: [
    // The lowering starts at the playing pose, so it has the accepted depths of a play.
    ...(['play', 'lower'] as const).map((samples) => ({
      part: 'forearms',
      into: 'body',
      samples,
      depth: 0.09,
      reason:
        'The forearms of the round polar bear go into its trunk under the shoulders. No cheap change of the hold removes it.',
    })),
    ...(['play', 'lower'] as const).map((samples) => ({
      part: 'upper arms',
      into: 'body',
      samples,
      depth: 0.04,
      reason:
        'The skin of the upper arm of the round polar bear runs inside the side of its belly to the elbow.',
    })),
    ...(['rest', 'lift'] as const).flatMap((samples) =>
      (['forearms', 'upper arms'] as const).map((part) => ({
        part,
        into: 'body',
        samples,
        depth: 0.03,
        reason:
          'The arms of the round polar bear are short. With the paws in the lap and the elbows by the sides, the arms lie on its belly.',
      })),
    ),
  ],
  targetError: 1e-4,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'piano'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (place.cast.instrument !== 'piano') {
        return [];
      }
      const { species, instrument, kettles } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles);
      return [
        {
          name: `pianist ${index}`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => pianistTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => {
    const start = -countInAt(scene.plan.beats, 0).lengthSec;
    const play: Transport = { ...PLAYING, changedAtWall: 10 };
    const lift: SweepSample[] = [];
    for (let wall = 10; wall < 13; wall += 0.1) {
      lift.push([Math.min(0, start + wall - 10), wall, play]);
    }
    return [
      { name: 'play', samples: playSamples(scene) },
      { name: 'lift', samples: lift },
      { name: 'rest', samples: [[start, 10, NOT_STARTED]] },
      { name: 'lower', samples: lowerSamples(scene) },
    ];
  },
};

/**
 * Gives the lowering samples after a stop (design 5.2): at the outermost note of each paw, where a
 * paw lowers past the end of the case or of the strings, and at the song end.
 */
function lowerSamples(scene: TestScene, family: 'keyboard' | 'harp' = 'keyboard'): SweepSample[] {
  const plan = scene.plan.players.find((p) => p.note.family === family);
  const stops = [scene.score.durationSec];
  if (plan?.note.family === 'keyboard' || plan?.note.family === 'harp') {
    for (const [track, sign] of [
      [plan.note.left, -1],
      [plan.note.right, 1],
    ] as const) {
      let best = 0;
      for (let i = 1; i < track.starts.length; i++) {
        if (sign * ((track.points[i * 3] ?? 0) - (track.points[best * 3] ?? 0)) > 0) {
          best = i;
        }
      }
      // The paw is on its keys 0.02 s after the note start (design 5.3).
      stops.push((track.starts[best] ?? 0) + plan.timeOffset + 0.02);
    }
  }

  const samples: SweepSample[] = [];
  const end = STOPPED.holdSec + LOWER_MAX_SEC;
  for (const song of stops) {
    for (let t = 0; t < end; t += t < STOPPED.holdSec ? LOWER_STEP.hold : LOWER_STEP.move) {
      samples.push([song, 10 + t, STOPPED]);
    }
  }
  return samples;
}

/** The sweep of the harp player (design 5.3). */
const HARPIST_SWEEP: RoleSweep = {
  role: 'harpist',
  parts: [...ARM_PARTS, ...SEATED_PARTS],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'harp', surface: harpFrame },
    { name: 'stool', surface: seatSurface },
  ],
  contact: CONTACT,
  accepted: [
    ...['play', 'lift', 'rest', 'lower'].map((samples) => ({
      part: 'forearms',
      into: 'harp',
      samples,
      depth: 0.04,
      reason:
        'The right forearm of the deer lies on the side of the soundbox near the elbow, so the harp leans on the right arm (design 5.3).',
    })),
    ...['play', 'lift', 'rest', 'lower'].map((samples) => ({
      part: 'upper arms',
      into: 'body',
      samples,
      depth: 0.035,
      reason:
        'The short upper arm of the deer mesh lies on the side of the body above the elbow, so the arm touches the side (design 5.2).',
    })),
    ...['play', 'lower'].map((samples) => ({
      part: 'forearms',
      into: 'body',
      samples,
      depth: 0.025,
      reason:
        'The left forearm of the deer touches the side of the chest near the elbow at the far bass strings (design 5.3).',
    })),
  ],
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'harp'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (place.cast.instrument !== 'harp') {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `harpist ${index}`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => harpistTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => {
    const start = -countInAt(scene.plan.beats, 0).lengthSec;
    const play: Transport = { ...PLAYING, changedAtWall: 10 };
    const lift: SweepSample[] = [];
    for (let wall = 10; wall < 13; wall += 0.1) {
      lift.push([Math.min(0, start + wall - 10), wall, play]);
    }
    return [
      { name: 'play', samples: playSamples(scene) },
      { name: 'lift', samples: lift },
      { name: 'rest', samples: [[start, 10, NOT_STARTED]] },
      { name: 'lower', samples: lowerSamples(scene, 'harp') },
    ];
  },
};

/** The sweep of the conductor (design 5.4). `pnpm body-shape` reads the `rest` sample set. */
export const CONDUCTOR_SWEEP: RoleSweep = {
  role: 'conductor',
  parts: [...ARM_PARTS, { name: 'baton', bones: ['baton'] }],
  obstacles: [{ name: 'body', surface: bodySurface }],
  contact: CONTACT,
  accepted: [
    ...['forearms', 'upper arms'].flatMap((part) =>
      ['arms', 'rest'].map((samples) => ({
        part,
        into: 'body',
        samples,
        depth: 0.04,
        reason: 'The hanging arm of the rest pose touches the side of the round body (design 5.2).',
      })),
    ),
    {
      part: 'forearms',
      into: 'body',
      samples: 'play',
      depth: 0.03,
      reason:
        'The paws of the bear keep the size of its source, 0.79 H long (design 4.4). In the largest loud beats of a fast tempo, the right arm folds, and the end of the right forearm presses into the right shoulder, in 4 of 23,780 play samples of the demos.',
    },
    ...['paws', 'claws'].flatMap((part) =>
      ['arms', 'play'].map((samples) => ({
        part,
        into: 'body',
        samples,
        depth: 0.045,
        reason:
          'The paws and claws brush the round belly during the count-in lift in fast tempos (design 5.4).',
      })),
    ),
  ],
  targetError: 0,
  hasRole: () => true,
  players: (scene) => {
    if (!scene.plan.conductor) {
      return [];
    }
    const plan: PosePlan = { ...scene.plan, players: [] };
    const buffer = createScenePose(plan);
    const audible = allAudible(scene.score);
    return [
      {
        name: 'conductor',
        model: scene.models.get(CONDUCTOR.species, CONDUCTOR.instrument, 4),
        poseAt: ([song, wall, transport]: SweepSample) =>
          ofConductor(poseAt(plan, song, wall, transport, audible, buffer).conductor),
        targets: () => [],
      },
    ];
  },
  sampleSets: (scene) => {
    const start = -countInAt(scene.plan.beats, 0).lengthSec;
    const play: Transport = { ...PLAYING, changedAtWall: 10 };
    const ended: Transport = {
      ...PLAYING,
      playing: false,
      changedAtWall: 10,
      before: PLAYING,
      endedAtSong: true,
    };
    const arms: SweepSample[] = [];
    for (let wall = 10; wall < 14; wall += 0.05) {
      arms.push([Math.min(0, start + wall - 10), wall, play]);
    }
    // The whole bow, and 1 s of the rest pose after it.
    for (let wall = 10; wall < 10 + END_BOW_SEC + 1; wall += 0.05) {
      arms.push([scene.score.durationSec, wall, ended]);
    }
    return [
      { name: 'play', samples: playSamples(scene) },
      { name: 'arms', samples: arms },
      { name: 'rest', samples: [[start, 10, NOT_STARTED]] },
    ];
  },
};

function instrumentSurface(posed: PosedSkeleton): ClosedSurface {
  const part = posedPart(posed, ['instrument']);
  const shells = (part.closed?.() ?? [part]).filter((shell) => openLoops(shell.triangles) === 0);
  return closeSurface(
    shells.flatMap((shell) => shell.triangles),
    0,
  );
}

/**
 * Gives the distance of the bow hair from the strings, in meters: 0 when the hair touches one of
 * the four strings. The sounding point moves the bow along the strings with the loudness (design
 * 5.3), so the measure takes the line of the strings through the bow contact point along the
 * fingerboard, less `halfWidth`, half the width of the four strings at the bridge.
 */
function hairOffStrings(posed: PosedSkeleton, halfWidth: number): number {
  const { targets } = posed.model.instrument;
  const contact = targets.find((t) => t.kind === 'bow-contact');
  const hair = targets.find((t) => t.kind === 'bow-hair');
  const board = targets.find((t) => t.kind === 'fingerboard');
  if (!contact || !hair || !board) {
    throw new Error('The violin has no bow contact, no bow hair, or no fingerboard.');
  }
  const point = new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: contact.from }));
  const along = new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: board.to }))
    .sub(new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: board.from })))
    .normalize();
  const from = new Vector3(...posedPiecePoint(posed, { bone: 'bow', at: hair.from }));
  const to = new Vector3(...posedPiecePoint(posed, { bone: 'bow', at: hair.to }));
  const axis = to.clone().sub(from).normalize();
  const normal = new Vector3().crossVectors(axis, along);
  const off = point.clone().sub(from);
  const distance =
    normal.lengthSq() > 1e-12
      ? Math.abs(off.dot(normal.normalize()))
      : off.addScaledVector(axis, -off.dot(axis)).length();
  return Math.max(0, distance - halfWidth);
}

type SweptBowed = 'violin' | 'viola' | 'cello' | 'contrabass';

/** The bow hair is on the strings in the middle of each bowed stroke (design 5.3). */
function bowedTargets(scene: TestScene, index: number): NoteTarget[] {
  const plan = scene.plan.players[index];
  const cast = scene.layout.players[index]?.cast;
  if (
    plan?.note.family !== 'bowed' ||
    (cast?.instrument !== 'violin' &&
      cast?.instrument !== 'viola' &&
      cast?.instrument !== 'cello' &&
      cast?.instrument !== 'contrabass')
  ) {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  const params: SpeciesParams = SPECIES[cast.species];
  const scale = instrumentScale(params, cast.instrument);
  const halfWidth = (VIOLIN.stringsWidth / 2) * STRING_SCALES[cast.instrument] * scale;
  return layer.strokes.flatMap((stroke): NoteTarget[] =>
    stroke.plucked
      ? []
      : [
          {
            side: 'R',
            sample: playSample(scene, (stroke.start + stroke.end) / 2 + timeOffset),
            error: (posed) => hairOffStrings(posed, halfWidth),
          },
        ],
  );
}

/**
 * Takes the first player of each species on the section support, and each soloist, which stands
 * where the section sits. The violin seats alternate the rabbit and the red fox
 * (`models/cast.ts`), so a demo has many violinists of each species with one model.
 */
function sweptBowed(
  scene: TestScene,
  index: number,
  instrument: SweptBowed,
  species: ReadonlySet<SpeciesId>,
): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  const seat = seatSpecies(scene, index);
  if (!cast || !seat || !species.has(seat) || cast.instrument !== instrument) {
    return false;
  }
  // The contrabass player stands in each seat.
  const support = INSTRUMENT_SUPPORTS[instrument];
  if (cast.support !== support) {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p) =>
      p.cast.species === cast.species &&
      p.cast.instrument === instrument &&
      p.cast.support === support,
  );
  return first === index;
}

const VIOLINISTS: ReadonlySet<SpeciesId> = new Set(['rabbit', 'fox-red']);

const VIOLISTS: ReadonlySet<SpeciesId> = new Set(['cat']);

const CELLISTS: ReadonlySet<SpeciesId> = new Set(['dog']);

const BASSISTS: ReadonlySet<SpeciesId> = new Set(['hippo']);

const BOWED_LABELS = {
  violin: 'violinist',
  viola: 'violist',
  cello: 'cellist',
  contrabass: 'bassist',
} as const;

function bowedPlayers(
  scene: TestScene,
  instrument: SweptBowed,
  species: ReadonlySet<SpeciesId>,
): ReturnType<RoleSweep['players']> {
  const label = BOWED_LABELS[instrument];
  return scene.layout.players.flatMap((place, index) => {
    if (!sweptBowed(scene, index, instrument, species)) {
      return [];
    }
    const { kettles, support } = place.cast;
    const buffer = createScenePose(scene.plan);
    const audible = allAudible(scene.score);
    return [
      {
        name: `${label} ${index} (${support})`,
        model: scene.models.get(place.cast.species, instrument, kettles, support),
        poseAt: ([song, wall, transport]: SweepSample) => {
          const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
          if (!pose) {
            throw new Error(`The pose has no player ${index}.`);
          }
          return pose;
        },
        targets: () => bowedTargets(scene, index),
      },
    ];
  });
}

/** The sweep of the violinist (design 5.3). */
export const VIOLINIST_SWEEP: RoleSweep = {
  role: 'violinist',
  parts: [...ARM_PARTS, { name: 'bow', bones: ['bow'] }, INSTRUMENT_PART],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'violin', surface: instrumentSurface },
  ],
  contact: CONTACT,
  accepted: [],
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'violin'),
  players: (scene) => bowedPlayers(scene, 'violin', VIOLINISTS),
  sampleSets: (scene) => {
    const start = -countInAt(scene.plan.beats, 0).lengthSec;
    const play: Transport = { ...PLAYING, changedAtWall: 10 };
    const lift: SweepSample[] = [];
    for (let wall = 10; wall < 13; wall += 0.1) {
      lift.push([Math.min(0, start + wall - 10), wall, play]);
    }
    const lower: SweepSample[] = [];
    const end = STOPPED.holdSec + LOWER_MAX_SEC;
    for (let t = 0; t < end; t += t < STOPPED.holdSec ? LOWER_STEP.hold : LOWER_STEP.move) {
      lower.push([scene.score.durationSec, 10 + t, STOPPED]);
    }
    return [
      { name: 'play', samples: playSamples(scene) },
      { name: 'lift', samples: lift },
      { name: 'rest', samples: [[start, 10, NOT_STARTED]] },
      { name: 'lower', samples: lower },
    ];
  },
};

/** Each palm is on the grip of its rig at the start of each phrase (design 5.3). */
function flutistTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'woodwind') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    // The grip of the rig, with the move of the hold around the tube (`WindHold.gripShiftL`).
    const grip = side === 'L' ? layer.rig.left.grip : layer.rig.right.grip;
    const palm = side === 'L' ? model.body.palmL : model.body.palmR;
    return Array.from(layer.track.phraseStarts, (start: number): NoteTarget => ({
      side,
      sample: playSample(scene, start + timeOffset + 0.1),
      error: (posed) =>
        new Vector3(...posedPoint(posed, `hand${side}`, palm)).distanceTo(
          new Vector3(...posedPoint(posed, 'instrument', grip)),
        ),
    }));
  });
}

/**
 * Takes the first seated tan fox with a flute, and each tan fox soloist, which stands (design
 * 4.2).
 */
function sweptFlutist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'fox-tan' || cast?.instrument !== 'flute') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'fox-tan' &&
      p.cast.instrument === 'flute' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/** The sweep of the flutist (design 5.3). */
export const FLUTIST_SWEEP: RoleSweep = {
  role: 'flutist',
  parts: [...ARM_PARTS, INSTRUMENT_PART],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'flute', surface: instrumentSurface },
  ],
  contact: CONTACT,
  accepted: [],
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'flute'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptFlutist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `flutist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => flutistTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => VIOLINIST_SWEEP.sampleSets(scene),
};

/**
 * The left palm is on its grip at the start of each phrase, and the right palm is on its grip just
 * after the start of each note, when the slide has reached the position of the note (design 5.3).
 */
function trombonistTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'brass') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    const piece = side === 'L' ? model.instrument.grips.palmL : model.instrument.grips.palmR;
    const palm = side === 'L' ? model.body.palmL : model.body.palmR;
    if (!piece) {
      return [];
    }
    // The grip of the rig, with the move of the hold along and around the tube
    // (`WindHold.gripShiftL`), on the bone of the grip of the instrument: the right grip moves
    // with the slide.
    const grip = side === 'L' ? layer.rig.left.grip : layer.rig.right.grip;
    const starts = side === 'L' ? layer.track.phraseStarts : layer.track.starts;
    return Array.from(starts, (start: number): NoteTarget => ({
      side,
      sample: playSample(scene, start + timeOffset + 0.05),
      error: (posed) =>
        new Vector3(...posedPoint(posed, `hand${side}`, palm)).distanceTo(
          new Vector3(...posedPoint(posed, piece.bone, grip)),
        ),
    }));
  });
}

/**
 * Takes the first seated panda with a trombone, and each panda soloist, which stands (design 4.2).
 */
function sweptTrombonist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'panda' || cast?.instrument !== 'trombone') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'panda' &&
      p.cast.instrument === 'trombone' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/** The sweep of the trombonist (design 5.3). */
const TROMBONIST_SWEEP: RoleSweep = {
  role: 'trombonist',
  parts: [...ARM_PARTS, INSTRUMENT_PART],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'trombone', surface: instrumentSurface },
  ],
  contact: CONTACT,
  accepted: [],
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'trombone'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptTrombonist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `trombonist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => trombonistTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => VIOLINIST_SWEEP.sampleSets(scene),
};

/** The sweep of the violist (design 5.3). */
const VIOLIST_SWEEP: RoleSweep = {
  ...VIOLINIST_SWEEP,
  role: 'violist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'viola', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'viola'),
  players: (scene) => bowedPlayers(scene, 'viola', VIOLISTS),
};

/** The sweep of the cellist (design 5.3). A cellist does not stand as a soloist (4.2). */
const CELLIST_SWEEP: RoleSweep = {
  ...VIOLINIST_SWEEP,
  role: 'cellist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'cello', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'cello'),
  players: (scene) => bowedPlayers(scene, 'cello', CELLISTS),
};

/** The sweep of the bassist (design 5.3). */
const BASSIST_SWEEP: RoleSweep = {
  ...VIOLINIST_SWEEP,
  role: 'bassist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'contrabass', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'contrabass'),
  players: (scene) => bowedPlayers(scene, 'contrabass', BASSISTS),
};

const TIMPANISTS: ReadonlySet<SpeciesId> = new Set(['elephant']);

/**
 * The head of each mallet, stick, or beater, or the plane of the rim of each cymbal, is on its
 * strike point at the start of each strike (design 5.3).
 */
function strikeTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'percussion') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    const track = side === 'L' ? layer.left : layer.right;
    const bone = side === 'L' ? 'malletL' : 'malletR';
    const head = model.instrument.targets.find(
      (t) => (t.kind === 'mallet-head' || t.kind === 'plate') && t.bone === bone,
    );
    if (!track || !head) {
      return [];
    }
    return Array.from(track.starts, (start, i): NoteTarget => {
      const point = new Vector3(
        track.points[3 * i] ?? 0,
        track.points[3 * i + 1] ?? 0,
        track.points[3 * i + 2] ?? 0,
      );
      return {
        side,
        sample: playSample(scene, start + timeOffset),
        error: (posed) =>
          new Vector3(...posedPiecePoint(posed, { bone, at: head.from })).distanceTo(point),
      };
    });
  });
}

/** The sweep of the timpanist (design 5.3). */
const TIMPANIST_SWEEP: RoleSweep = {
  role: 'timpanist',
  parts: [
    ...ARM_PARTS,
    { name: 'mallets', bones: ['malletL', 'malletR'] },
    { name: 'head', bones: ['head'] },
  ],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'kettles', surface: instrumentSurface },
  ],
  contact: CONTACT,
  accepted: ['play', 'lift', 'lower'].map((samples) => ({
    part: 'mallets',
    into: 'kettles',
    samples,
    depth: 0.03,
    reason:
      'The middle of the ball of a mallet lies on the head of the kettle at the note start (design 5.3).',
  })),
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'timpani'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      const { species, instrument, kettles, support } = place.cast;
      const seat = seatSpecies(scene, index);
      if (!seat || !TIMPANISTS.has(seat) || instrument !== 'timpani') {
        return [];
      }
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `timpanist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => strikeTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => VIOLINIST_SWEEP.sampleSets(scene),
};

const PERCUSSIONISTS: ReadonlySet<SpeciesId> = new Set(['badger']);

/** Builds the sweep of a role of the percussion section (design 5.3). */
function percussionSweep(
  role: string,
  instrument: InstrumentId,
  accepted: readonly AcceptedDepth[],
): RoleSweep {
  return {
    role,
    parts: [
      ...ARM_PARTS,
      { name: 'held', bones: ['malletL', 'malletR'] },
      { name: 'head', bones: ['head'] },
    ],
    obstacles: [
      { name: 'body', surface: bodySurface },
      { name: 'instrument', surface: instrumentSurface },
    ],
    contact: CONTACT,
    accepted,
    targetError: 1e-3,
    hasRole: (score) =>
      castScore(score).some(
        (cast) => cast.instrument === instrument && PERCUSSIONISTS.has(cast.species),
      ),
    players: (scene) =>
      scene.layout.players.flatMap((place, index) => {
        const { species, kettles, support } = place.cast;
        const seat = seatSpecies(scene, index);
        if (!seat || !PERCUSSIONISTS.has(seat) || place.cast.instrument !== instrument) {
          return [];
        }
        const buffer = createScenePose(scene.plan);
        const audible = allAudible(scene.score);
        const model = scene.models.get(species, instrument, kettles, support);
        return [
          {
            name: `${role} ${index} (${support})`,
            model,
            poseAt: ([song, wall, transport]: SweepSample) => {
              const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[
                index
              ];
              if (!pose) {
                throw new Error(`The pose has no player ${index}.`);
              }
              return pose;
            },
            targets: () => strikeTargets(scene, index, model),
          },
        ];
      }),
    sampleSets: (scene) => VIOLINIST_SWEEP.sampleSets(scene),
  };
}

const BADGER_UPPER_ARMS: readonly AcceptedDepth[] = ['play', 'lift', 'rest', 'lower'].map(
  (samples) => ({
    part: 'upper arms',
    into: 'body',
    samples,
    depth: 0.025,
    reason:
      'The upper arm of the badger mesh lies on the side of the body below the shoulder, so the arm touches the side (design 5.2).',
  }),
);

const BASS_DRUMMER_SWEEP: RoleSweep = percussionSweep(
  'bass-drummer',
  'bass-drum',
  BADGER_UPPER_ARMS,
);

const SNARE_DRUMMER_SWEEP: RoleSweep = percussionSweep(
  'snare-drummer',
  'snare-drum',
  BADGER_UPPER_ARMS,
);

const CYMBALIST_SWEEP: RoleSweep = percussionSweep('cymbalist', 'cymbals', BADGER_UPPER_ARMS);

const PERCUSSIONIST_SWEEP: RoleSweep = percussionSweep(
  'percussionist',
  'small-percussion',
  BADGER_UPPER_ARMS,
);

/** The short arms of the badger mesh do not reach the outer bars of the xylophone of the app. */
const XYLOPHONIST_SWEEP: RoleSweep = percussionSweep('xylophonist', 'xylophone', BADGER_UPPER_ARMS);

/**
 * The bowed roles for {@link soloistScene}: no demo has a standing violin soloist, so the sweep of
 * a demo never poses one.
 */
export const SOLOIST_ROLES = {
  violinist: { instrument: 'violin', species: VIOLINISTS },
  violist: { instrument: 'viola', species: VIOLISTS },
} as const;

export type SoloistRole = keyof typeof SOLOIST_ROLES;

/** The name of the violin and piano duo in the chamber test files of the shot tests. */
export const SOLOIST_FILE = 'violin-piano';

/**
 * Builds the recital duo scene (design 4.2, `chamberShotScenes()` of `shots/test-shots.ts`), with
 * `species` as the standing soloist in the place of the violinist. The place keeps the footprint of
 * the rabbit.
 */
export function soloistScene(role: SoloistRole, species: SpeciesId, seed = 1): TestScene {
  const { instrument, species: allowed } = SOLOIST_ROLES[role];
  if (!allowed.has(species)) {
    throw new Error(
      `The species ${species} is not a species of the ${role}: ${[...allowed].join(', ')}.`,
    );
  }

  const score = scoreOf(violinPianoDuoFile());
  const models = new ModelCache();
  const duo = layoutScene(score, models);
  const index = duo.players.findIndex((place) => place.cast.instrument === 'violin');
  const violinist = duo.players[index];
  if (!violinist) {
    throw new Error('The violin and piano duo has no violinist.');
  }
  const players = [...duo.players];
  players[index] = { ...violinist, cast: { ...violinist.cast, species, instrument } };
  const layout = { ...duo, players };
  return { score, layout, plan: preparePoses(score, layout, seed, models), models };
}

/**
 * The obstacle of the body of each test species (design 4.4, "Test mannequin"), which has no role
 * of its own. A recast role with the species takes it (`homeBody()` of
 * `tools/rig/src/fold-probe.ts`). The body of the mannequin has only the two cuts to the upper arms
 * ({@link BODY_LOOPS}), because its mesh has no other open edge.
 */
export const TEST_BODY_OBSTACLES: Readonly<Partial<Record<SpeciesId, SweepObstacle>>> = {
  mannequin: { name: BODY_OBSTACLE, surface: bodySurface },
};

/**
 * Gives the sweep of a recast role (`recastScene()` of `pose/test-scene.ts`). `body` comes from
 * the own role of the species or {@link TEST_BODY_OBSTACLES}, because the open loops of each mesh
 * differ.
 */
export function recastSweep(sweep: RoleSweep, recast: Recast, body: SweepObstacle): RoleSweep {
  const { species } = recast;
  return {
    ...sweep,
    role: `${sweep.role}@${species}`,
    recast,
    obstacles: sweep.obstacles.map((obstacle) =>
      obstacle.name === BODY_OBSTACLE ? body : obstacle,
    ),
    players: (scene) => {
      const models = new Set(
        scene.layout.players
          .filter((place) => place.cast.species === species)
          .map(({ cast }) =>
            scene.models.get(cast.species, cast.instrument, cast.kettles, cast.support),
          ),
      );
      return sweep.players(scene).filter((player) => models.has(player.model));
    },
  };
}

/** Takes the first seated mouse with an oboe, and each mouse soloist, which stands (design 4.2). */
function sweptOboist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'mouse' || cast?.instrument !== 'oboe') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'mouse' &&
      p.cast.instrument === 'oboe' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/** The sweep of the oboist (design 5.3). */
const OBOIST_SWEEP: RoleSweep = {
  ...FLUTIST_SWEEP,
  role: 'oboist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'oboe', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'oboe'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptOboist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `oboist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => flutistTargets(scene, index, model),
        },
      ];
    }),
};

/**
 * Takes the first seated beaver with a bassoon, and each beaver soloist, which stands (design
 * 4.2).
 */
function sweptBassoonist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'beaver' || cast?.instrument !== 'bassoon') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'beaver' &&
      p.cast.instrument === 'bassoon' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/** The sweep of the bassoonist (design 5.3). */
const BASSOONIST_SWEEP: RoleSweep = {
  ...FLUTIST_SWEEP,
  role: 'bassoonist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'bassoon', surface: instrumentSurface },
  ],
  accepted: ['lift', 'lower'].map((samples) => ({
    part: 'paws',
    into: 'bassoon',
    samples,
    depth: 0.016,
    reason:
      'The left paw closes on the wing joint of the smaller bassoon, and in the middle of the lift and the lowering it goes up to 1.6 cm into the tube in one sample of about 30 (design 5.3).',
  })),
  hasRole: (score) => score.seats.some((seat) => seat.section === 'bassoon'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptBassoonist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `bassoonist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => flutistTargets(scene, index, model),
        },
      ];
    }),
};

/** Takes the first seated pig with a horn, and each pig soloist, which stands (design 4.2). */
function sweptHornist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'pig' || cast?.instrument !== 'horn') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'pig' && p.cast.instrument === 'horn' && p.cast.support !== 'stand',
  );
  return first === index;
}

/**
 * The sweep of the hornist (design 5.3). It uses {@link trombonistTargets}, and the horn has no
 * slide.
 */
const HORNIST_SWEEP: RoleSweep = {
  ...TROMBONIST_SWEEP,
  role: 'hornist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'horn', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'horn'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptHornist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `hornist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => trombonistTargets(scene, index, model),
        },
      ];
    }),
};

/**
 * Takes the first seated wolf with a clarinet, and each wolf soloist, which stands (design 4.2).
 */
function sweptClarinetist(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'wolf' || cast?.instrument !== 'clarinet') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'wolf' &&
      p.cast.instrument === 'clarinet' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/** The sweep of the clarinetist (design 5.3). */
const CLARINETIST_SWEEP: RoleSweep = {
  ...FLUTIST_SWEEP,
  role: 'clarinetist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'clarinet', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'clarinet'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptClarinetist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `clarinetist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => flutistTargets(scene, index, model),
        },
      ];
    }),
};

/**
 * Takes the first monkey with a trumpet that has no stand support, and each monkey soloist, which
 * stands (design 4.2).
 */
function sweptTrumpeter(scene: TestScene, index: number): boolean {
  const { cast } = scene.layout.players[index] ?? {};
  if (seatSpecies(scene, index) !== 'monkey' || cast?.instrument !== 'trumpet') {
    return false;
  }
  if (cast.support === 'stand') {
    return true;
  }
  const first = scene.layout.players.findIndex(
    (p, i) =>
      seatSpecies(scene, i) === 'monkey' &&
      p.cast.instrument === 'trumpet' &&
      p.cast.support !== 'stand',
  );
  return first === index;
}

/**
 * The sweep of the trumpeter (design 5.3). It uses {@link trombonistTargets}, and the trumpet has
 * no slide.
 */
const TRUMPETER_SWEEP: RoleSweep = {
  ...TROMBONIST_SWEEP,
  role: 'trumpeter',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'trumpet', surface: instrumentSurface },
  ],
  hasRole: (score) => score.seats.some((seat) => seat.section === 'trumpet'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptTrumpeter(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `trumpeter ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => trombonistTargets(scene, index, model),
        },
      ];
    }),
};

/** Takes the first rhino with a tuba. Each rhino stands to play the tuba (design 4.6). */
function sweptTubist(scene: TestScene, index: number): boolean {
  const first = scene.layout.players.findIndex(
    (p, i) => seatSpecies(scene, i) === 'rhino' && p.cast.instrument === 'tuba',
  );
  return first === index;
}

/**
 * The sweep of the tubist (design 5.3). It uses {@link trombonistTargets}, and the tuba has no
 * slide.
 */
const TUBIST_SWEEP: RoleSweep = {
  ...TROMBONIST_SWEEP,
  role: 'tubist',
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'tuba', surface: instrumentSurface },
  ],
  accepted: ['play', 'lift', 'rest', 'lower'].map((samples) => ({
    part: 'paws',
    into: 'tuba',
    samples,
    depth: 0.022,
    reason:
      'The thick left paw of the rhino closes on the main branch of the tuba, and its fingers go up to 2.1 cm into the tube (design 5.3).',
  })),
  hasRole: (score) => score.seats.some((seat) => seat.section === 'tuba'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptTubist(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `tubist ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => trombonistTargets(scene, index, model),
        },
      ];
    }),
};

/** Each palm is on its grip of the folder at the start of each sung note (design 5.3). */
function singerTargets(scene: TestScene, index: number, model: PlayerModel): NoteTarget[] {
  const plan = scene.plan.players[index];
  if (plan?.note.family !== 'choir') {
    return [];
  }
  const { note: layer, timeOffset } = plan;
  return (['L', 'R'] as const).flatMap((side) => {
    const grip = side === 'L' ? model.instrument.grips.palmL : model.instrument.grips.palmR;
    const palm = side === 'L' ? model.body.palmL : model.body.palmR;
    if (!grip) {
      return [];
    }
    return Array.from(layer.track.starts, (start: number): NoteTarget => ({
      side,
      sample: playSample(scene, start + timeOffset),
      error: (posed) =>
        new Vector3(...posedPoint(posed, `hand${side}`, palm)).distanceTo(
          new Vector3(...posedPiecePoint(posed, grip)),
        ),
    }));
  });
}

/** Takes the first penguin of the choir with a folder (design 4.2). */
function sweptSinger(scene: TestScene, index: number): boolean {
  const first = scene.layout.players.findIndex(
    (p, i) => seatSpecies(scene, i) === 'penguin' && p.cast.instrument === 'choir-folder',
  );
  return first === index;
}

/** The sweep of the singer (design 5.3). The folder stays in the flippers in each set. */
const SINGER_SWEEP: RoleSweep = {
  role: 'singer',
  parts: [...ARM_PARTS, INSTRUMENT_PART],
  obstacles: [
    { name: 'body', surface: bodySurface },
    { name: 'folder', surface: instrumentSurface },
  ],
  contact: CONTACT,
  accepted: [],
  targetError: 1e-3,
  hasRole: (score) => score.seats.some((seat) => seat.section === 'choir'),
  players: (scene) =>
    scene.layout.players.flatMap((place, index) => {
      if (!sweptSinger(scene, index)) {
        return [];
      }
      const { species, instrument, kettles, support } = place.cast;
      const buffer = createScenePose(scene.plan);
      const audible = allAudible(scene.score);
      const model = scene.models.get(species, instrument, kettles, support);
      return [
        {
          name: `singer ${index} (${support})`,
          model,
          poseAt: ([song, wall, transport]: SweepSample) => {
            const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
            if (!pose) {
              throw new Error(`The pose has no player ${index}.`);
            }
            return pose;
          },
          targets: () => singerTargets(scene, index, model),
        },
      ];
    }),
  sampleSets: (scene) => VIOLINIST_SWEEP.sampleSets(scene),
};

export const SWEEP_ROLES = {
  conductor: CONDUCTOR_SWEEP,
  pianist: PIANIST_SWEEP,
  harpist: HARPIST_SWEEP,
  violinist: VIOLINIST_SWEEP,
  violist: VIOLIST_SWEEP,
  cellist: CELLIST_SWEEP,
  bassist: BASSIST_SWEEP,
  flutist: FLUTIST_SWEEP,
  trombonist: TROMBONIST_SWEEP,
  oboist: OBOIST_SWEEP,
  timpanist: TIMPANIST_SWEEP,
  hornist: HORNIST_SWEEP,
  bassoonist: BASSOONIST_SWEEP,
  clarinetist: CLARINETIST_SWEEP,
  trumpeter: TRUMPETER_SWEEP,
  tubist: TUBIST_SWEEP,
  singer: SINGER_SWEEP,
  'bass-drummer': BASS_DRUMMER_SWEEP,
  'snare-drummer': SNARE_DRUMMER_SWEEP,
  cymbalist: CYMBALIST_SWEEP,
  percussionist: PERCUSSIONIST_SWEEP,
  xylophonist: XYLOPHONIST_SWEEP,
} as const;

/**
 * Measures the contact of each paw of a woodwind player with its instrument over the sample sets
 * of the sweep of its role (design 5.3): the play, the lift, the rest, and the lowering. A gate of
 * the arms or of the depths can pass while the paws float beside the tube, so this tool measures
 * the grip itself, on the skin of the body as the GPU poses it.
 *
 * For each paw and each sample, it measures:
 *
 * - `gap`: the smallest distance from the skin of the paw (the bones `hand` and `fingers`) to the
 *   instrument, in cm. 0 when they touch or cross.
 * - `axis`: the distance from the middle of the closed paw to the axis of the tube, in cm.
 * - `in`: the depth of the axis of the tube in the closed paw, in cm. Above 0, the tube goes
 *   through the paw, as a stick goes through a fist.
 * - `tips`: the distance from the finger tips (the corners of the paw farthest from the wrist in
 *   the bind pose) to the instrument, in cm.
 * - `drift`: the distance from the middle of the closed paw to the palm point of the hand of the
 *   player, which the IK puts on the grip, in cm. The retarget turns the paw of the body
 *   (`PAW_TURN` of `models/body-rig.ts`), so the paw can leave the grip.
 * - `along`: the place of the middle of the paw along the tube from the mouthpiece, in cm.
 * - `side`: the direction from the axis to the middle of the paw, in the axes of the chest
 *   (right, up, forward), in cm.
 * - `palm`: the angle between the normal of the palm and the direction from the middle of the paw
 *   to the axis, square to the axis, in degrees. 0 when the palm faces the tube.
 * - `place`: the angle between the direction from the axis to the middle of the paw and the side
 *   of the tube that the technique of the role names for the paw ({@link RoleGrip.places}), both
 *   square to the axis, in degrees.
 * - `top`: the height of the highest corner of the paw above the mouthpiece, in the axes of the
 *   chest, in cm. A paw far above it covers the face in the front view.
 * - For a mallet, a stick, or a beater (`ShaftContact`): `butt`, `held`, `exit`, and `fingers`.
 *
 * A paw holds ({@link holds}) as a fist, with the tube through the middle of the paw, or as a
 * wrap, with its skin and its finger tips on the instrument. A paw grasps ({@link grasps}) as a
 * person sees a hand that holds a tube: its finger tips are on the instrument, its palm faces the
 * tube, and it is on the side of the tube that the technique names. The tool skips the palm and
 * the place when the middle of the paw is within {@link CENTERED} of the axis. The table gives, for
 * each set and paw, the share of the samples in which the paw holds and grasps, the median of each
 * measure, and the worst sample. A paw that leaves its grip on purpose at rest, as the left paw of
 * the tan fox, still gets its row.
 *
 * The tube of a paw is the tube that the instrument names for its palm (`InstrumentGrips.tubeL`),
 * else the tube of the woodwind from its mouthpiece. The tube of a mallet is its shaft, from its
 * butt end to the middle of its head (`docs/reference/percussion-technique.md` 1). `violinist`
 * (rabbit) and `fox-bow` (red fox) measure the left paw on the neck and the right paw on the bow
 * stick. `conductor` measures the right paw of the bear on the baton, in the sets `play`, `arms`,
 * and `rest`.
 *
 * Usage: pnpm wind-grip <role>... [--demo <id>]... [--every <n>] [--set <changes>] [--lines]
 *
 * `--every <n>` takes each n-th play sample (8 by default), `--set` changes the holds in memory
 * (`tools/rig/src/hold-sets.ts`), and `--lines` prints each sample. With several `--set` options,
 * the tool prints a scan: one row for the working tree and one row for each variant (about 3 s
 * each).
 */
import { MathUtils, Matrix3, Matrix4, Quaternion, Triangle, Vector3 } from 'three';

import { GRIP_GAP, volumeMiddle } from './bow-grip.ts';
import { setHolds } from './hold-sets.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { probeDemos } from './probe-demos.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import { BATON_BUTT, BATON_TIP } from '@pawchestra/core/models/instruments/baton.ts';
import { TRIANGLE_CLIP, malletButt } from '@pawchestra/core/models/instruments/percussion.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { WOODWINDS } from '@pawchestra/core/models/instruments/woodwinds.ts';
import type { WoodwindId } from '@pawchestra/core/models/instruments/woodwinds.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import { toVec3 } from '@pawchestra/core/models/tuples.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { scoreOf } from '@pawchestra/core/score/test-score.ts';
import {
  closeSurface,
  closedDepth,
  openLoops,
  partDistance,
  posedPart,
} from '@pawchestra/core/pose/test-clearance.ts';
import type { ClosedSurface, PosedPart } from '@pawchestra/core/pose/test-clearance.ts';
import {
  posedPiecePoint,
  posedPoint,
  poseSkeleton,
} from '@pawchestra/core/pose/test-kinematics.ts';
import type { PosedSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { allAudible, sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import { SWEEP_ROLES } from '@pawchestra/core/pose/test-sweep-roles.ts';
import type { SweepPlayer, SweepSample } from '@pawchestra/core/pose/test-sweep.ts';

type Side = 'L' | 'R';

type PlaceDirection = readonly [x: number, y: number, z: number];

interface RoleGrip {
  readonly sweep: keyof typeof SWEEP_ROLES;
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
  readonly tube: (posed: PosedSkeleton, side: Side) => Tube;
  readonly paws: readonly Side[];
  readonly places: Readonly<Partial<Record<Side, PlaceDirection>>>;
  readonly placeAxes: 'chest' | 'slide';
  readonly parts: Readonly<Record<Side, readonly BoneName[]>>;
  readonly shafts: readonly Side[];
}

const OWN_MALLETS: RoleGrip['parts'] = { L: ['malletL'], R: ['malletR'] };

/**
 * The places come from `docs/reference/wind-technique.md` and
 * `docs/reference/percussion-technique.md`. A woodwind hand has its thumb behind the tube and its
 * fingers over the front, so the middle of the paw is at the side of the tube of its own arm, and
 * the palm faces the tube from that side. A brass hand holds the valves or the slide from its own
 * side.
 */
const ROLES = {
  clarinetist: wind('clarinetist', 'wolf', 'clarinet', { L: [-1, 0, 0], R: [1, 0, 0] }),
  oboist: wind('oboist', 'mouse', 'oboe', { L: [-1, 0, 0], R: [1, 0, 0] }),
  // A flutist holds the flute on the base of the left index finger, with the back of the left hand
  // to the audience, so the middle of the left paw is in front of the flute and a little below. The
  // right fingers curve over the keys on its top in a C (wind-technique 2.4). So the middle of the
  // right paw is behind the flute and a little below.
  flutist: wind('flutist', 'fox-tan', 'flute', { L: [0, -0.5, 1], R: [0, -0.5, -1] }),
  bassoonist: wind('bassoonist', 'beaver', 'bassoon', { L: [-1, 0, 0], R: [1, 0, 0] }),
  trombonist: wind('trombonist', 'panda', 'trombone', { L: [0, 0, -1], R: [0, 0, 1] }, 'slide'),
  trumpeter: wind('trumpeter', 'monkey', 'trumpet', { L: [-1, 0, 0], R: [0, 1, 0] }),
  tubist: wind('tubist', 'rhino', 'tuba', { R: [1, 0, 0] }),
  // A hoof has no fingers to close, so the gap, the tips, and the axis tell more than the share of
  // the grasps.
  hornist: {
    sweep: 'hornist',
    species: 'pig',
    instrument: 'horn',
    tube: (posed, side) => (side === 'L' ? hornLevers(posed) : bellAxisOf(posed)),
    paws: ['L', 'R'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['instrument'] },
    shafts: [],
  },
  percussionist: {
    sweep: 'percussionist',
    species: 'badger',
    instrument: 'small-percussion',
    tube: (posed, side) => (side === 'L' ? clipOf(posed) : shaftOf(posed, side)),
    paws: ['L', 'R'],
    places: {},
    placeAxes: 'chest',
    parts: OWN_MALLETS,
    shafts: ['R'],
  },
  'bass-drummer': percussion('bass-drummer', 'badger', 'bass-drum', ['R']),
  'snare-drummer': percussion('snare-drummer', 'badger', 'snare-drum', ['L', 'R']),
  cymbalist: percussion('cymbalist', 'badger', 'cymbals', ['L', 'R']),
  xylophonist: percussion('xylophonist', 'badger', 'xylophone', ['L', 'R']),
  timpanist: percussion('timpanist', 'elephant', 'timpani', ['L', 'R']),
  'fox-violinist': {
    sweep: 'violinist',
    species: 'fox-red',
    instrument: 'violin',
    tube: neckOf,
    paws: ['L'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['instrument'] },
    shafts: [],
  },
  // A violinist holds the stick in the fingers, with the frog at the side of the little finger
  // (string-technique 2.1).
  violinist: bowedGrip('rabbit', 'violin'),
  'fox-bow': bowedGrip('fox-red', 'violin'),
  violist: {
    sweep: 'violist',
    species: 'cat',
    instrument: 'viola',
    tube: neckOf,
    paws: ['L'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['instrument'] },
    shafts: [],
  },
  bassist: {
    sweep: 'bassist',
    species: 'hippo',
    instrument: 'contrabass',
    tube: stickOf,
    paws: ['R'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['bow'] },
    shafts: [],
  },
  cellist: {
    sweep: 'cellist',
    species: 'dog',
    instrument: 'cello',
    tube: stickOf,
    paws: ['R'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['bow'] },
    shafts: ['R'],
  },
  conductor: {
    sweep: 'conductor',
    species: CONDUCTOR.species,
    instrument: CONDUCTOR.instrument,
    tube: batonOf,
    paws: ['R'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['baton'], R: ['baton'] },
    shafts: ['R'],
  },
} as const satisfies Readonly<Record<string, RoleGrip>>;

type GripRole = keyof typeof ROLES;

function wind(
  sweep: keyof typeof SWEEP_ROLES,
  species: SpeciesId,
  id: InstrumentId,
  places: RoleGrip['places'],
  placeAxes: RoleGrip['placeAxes'] = 'chest',
): RoleGrip {
  return {
    sweep,
    species,
    instrument: id,
    tube: (posed, side) => ownTube(posed, side) ?? tubeOf(posed, id),
    paws: ['L', 'R'],
    places,
    placeAxes,
    parts: { L: ['instrument', 'slide'], R: ['instrument', 'slide'] },
    shafts: [],
  };
}

function bowedGrip(species: SpeciesId, id: InstrumentId): RoleGrip {
  return {
    sweep: 'violinist',
    species,
    instrument: id,
    tube: (posed, side) => (side === 'L' ? neckOf(posed) : stickOf(posed)),
    paws: ['L', 'R'],
    places: {},
    placeAxes: 'chest',
    parts: { L: ['instrument'], R: ['bow'] },
    shafts: ['R'],
  };
}

function percussion(
  sweep: keyof typeof SWEEP_ROLES,
  species: SpeciesId,
  id: InstrumentId,
  paws: readonly Side[],
): RoleGrip {
  return {
    sweep,
    species,
    instrument: id,
    tube: shaftOf,
    paws,
    places: {},
    placeAxes: 'chest',
    parts: OWN_MALLETS,
    shafts: paws,
  };
}

const SETS = ['play', 'lift', 'arms', 'rest', 'lower'] as const;

const TOUCH = 0.003;

const TIPS = 0.006;

const TIP_SHARE = 0.15;

const FAR = 0.3;

const AXIS_STEP = 0.0025;

interface PawContact {
  readonly gap: number;
  readonly axis: number;
  readonly inside: number;
  readonly tips: number;
  readonly drift: number;
  readonly along: number;
  readonly side: readonly [number, number, number];
  readonly palm: number | null;
  readonly place: number | null;
  readonly top: number;
  readonly shaft: ShaftContact | null;
}

interface ShaftContact {
  readonly butt: number | null;
  readonly held: number;
  readonly exit: number;
  readonly fingers: number;
}

/**
 * A fist: the axis of the tube passes within {@link GRIP_GAP} of the middle of the closed paw and
 * goes into it, the rule of the bow grip (`tools/rig/src/bow-grip.ts`). A wrap: the skin touches
 * the instrument, and the finger tips touch it too, so that the fingers close around it. The left
 * paw of the red fox on the violin neck, an accepted grip, has its finger tips 0.1 cm from the neck
 * in the play. A paw whose skin only touches the tube can point away from it, with the tube in the
 * back of the paw.
 */
export function holds(c: PawContact): boolean {
  const fist = c.axis <= GRIP_GAP && c.inside > 0;
  return fist || (c.gap <= TOUCH && c.tips <= TIPS);
}

const CENTERED = 0.01;

const PALM_LIMIT = 60;

const PLACE_LIMIT = 60;

/**
 * A paw with a shaft also has the shaft in the closed paw, and the head leaves the paw at the thumb
 * side ({@link EXIT_LIMIT}). An open paw with the tube through its middle holds as a fist ({@link
 * holds}), but it does not grasp, because its finger tips stand off the tube.
 */
export function grasps(c: PawContact): boolean {
  const palm = c.palm === null || c.palm <= PALM_LIMIT;
  const place = c.place === null || c.place <= PLACE_LIMIT;
  const shaft = c.shaft === null || (c.inside > 0 && c.shaft.exit <= EXIT_LIMIT);
  return c.tips <= TIPS && palm && place && shaft;
}

const EXIT_LIMIT = 60;

interface Tube {
  readonly start: Vector3;
  readonly axis: Vector3;
  readonly length: number;
}

function tubeOf(posed: PosedSkeleton, id: InstrumentId): Tube {
  const grip = posed.model.instrument.grips.palmR;
  if (!grip || !isWoodwind(id)) {
    throw new Error(`The ${id} has no tube of a woodwind for the palms.`);
  }
  const w = WOODWINDS[id];
  const length = (grip.at[0] / w.palmR) * w.length;
  const start = new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: [0, 0, 0] }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: 'instrument', at: [length, 0, 0] }));
  return { start, axis: end.sub(start).normalize(), length };
}

function isWoodwind(id: InstrumentId): id is WoodwindId {
  return id in WOODWINDS;
}

function ownTube(posed: PosedSkeleton, side: Side): Tube | null {
  const { grips } = posed.model.instrument;
  const own = side === 'L' ? grips.tubeL : grips.tubeR;
  if (!own) {
    return null;
  }
  const start = new Vector3(...posedPiecePoint(posed, { bone: own.bone, at: own.from }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: own.bone, at: own.to }));
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

function clipOf(posed: PosedSkeleton): Tube {
  const { clip, clipEnd } = TRIANGLE_CLIP;
  const start = new Vector3(...posedPiecePoint(posed, { bone: 'malletL', at: clip }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: 'malletL', at: clipEnd }));
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

function shaftOf(posed: PosedSkeleton, side: Side): Tube {
  const bone = side === 'L' ? 'malletL' : 'malletR';
  const head = posed.model.instrument.targets.find(
    (t) => t.kind === 'mallet-head' && t.bone === bone,
  );
  if (!head) {
    throw new Error(`The ${posed.model.instrument.id} has no mallet head on ${bone}.`);
  }
  const start = new Vector3(
    ...posedPiecePoint(posed, { bone, at: [-malletButt(posed.model.instrument.id), 0, 0] }),
  );
  const end = new Vector3(...posedPiecePoint(posed, { bone, at: head.from }));
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

function batonOf(posed: PosedSkeleton): Tube {
  const start = new Vector3(...posedPiecePoint(posed, { bone: 'baton', at: [-BATON_BUTT, 0, 0] }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: 'baton', at: [BATON_TIP, 0, 0] }));
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

function neckOf(posed: PosedSkeleton): Tube {
  const board = posed.model.instrument.targets.find((t) => t.kind === 'fingerboard');
  if (!board) {
    throw new Error(`The ${posed.model.instrument.id} has no target "fingerboard".`);
  }
  const start = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.from }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.to }));
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

function hornLevers(posed: PosedSkeleton): Tube {
  const levers = ownTube(posed, 'L');
  if (!levers) {
    throw new Error(`The ${posed.model.instrument.id} has no tube of the left palm.`);
  }
  return levers;
}

const BELL_AXIS = 0.12;

function bellAxisOf(posed: PosedSkeleton): Tube {
  const bell = posed.model.instrument.targets.find((t) => t.kind === 'bell');
  if (!bell) {
    throw new Error(`The ${posed.model.instrument.id} has no target "bell".`);
  }
  const inside = new Vector3(...bell.from).addScaledVector(new Vector3(...bell.normal), -BELL_AXIS);
  const start = new Vector3(...posedPiecePoint(posed, { bone: bell.bone, at: bell.from }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: bell.bone, at: toVec3(inside) }));
  return { start, axis: end.sub(start).normalize(), length: BELL_AXIS };
}

function stickOf(posed: PosedSkeleton): Tube {
  const hair = posed.model.instrument.targets.find((t) => t.kind === 'bow-hair');
  if (!hair) {
    throw new Error(`The ${posed.model.instrument.id} has no target "bow-hair".`);
  }
  const onStick = (p: Vec3): Vector3 =>
    new Vector3(...posedPiecePoint(posed, { bone: hair.bone, at: [p[0], 0, p[2]] }));
  const start = onStick(hair.from);
  const end = onStick(hair.to);
  const length = end.distanceTo(start);
  return { start, axis: end.sub(start).normalize(), length };
}

interface PosedPaw {
  readonly part: PosedPart;
  readonly closed: ClosedSurface;
}

function pawOf(posed: PosedSkeleton, side: 'L' | 'R'): PosedPaw {
  const bones: BoneName[] = [`hand${side}`, `fingers${side}`];
  const part = posedPart(posed, bones);
  return { part, closed: closeSurface(part.triangles, openLoops(part.triangles)) };
}

const nearest = new Vector3();

function pointsDistance(points: readonly Vector3[], part: PosedPart): number {
  let best = Infinity;
  for (const p of points) {
    for (const t of part.triangles) {
      best = Math.min(best, t.closestPointToPoint(p, nearest).distanceTo(p));
    }
  }
  return best;
}

const TIP_ORDERS = new WeakMap<PosedSkeleton['model'], Partial<Record<Side, readonly number[]>>>();

/**
 * The skin of a body gives most corners of the fingers the bone `hand`, so the tool reads the whole
 * paw. A paw that closes its fingers has the knuckles as its farthest corners in the pose, so the
 * tool picks the corners in the bind pose.
 */
function tipsOf(posed: PosedSkeleton, paw: PosedPart, side: Side): Vector3[] {
  const corners = paw.triangles.flatMap((t: Triangle) => [t.a, t.b, t.c]);
  const orders = TIP_ORDERS.get(posed.model) ?? {};
  let order = orders[side];
  if (!order) {
    const bind = bindSkeleton(posed);
    const wrist = new Vector3(
      ...(posed.model.skeleton.positions[boneIndex(`hand${side}`)] ?? [0, 0, 0]),
    );
    const bindCorners = pawOf(bind, side).part.triangles.flatMap((t: Triangle) => [t.a, t.b, t.c]);
    order = bindCorners
      .map((c, i) => [c.distanceTo(wrist), i] as const)
      .toSorted((x, y) => y[0] - x[0])
      .map(([, i]) => i);
    orders[side] = order;
    TIP_ORDERS.set(posed.model, orders);
  }
  const count = Math.max(1, Math.round(order.length * TIP_SHARE));
  return order.slice(0, count).flatMap((i) => (corners[i] ? [corners[i]] : []));
}

function placeDirection(
  posed: PosedSkeleton,
  place: PlaceDirection,
  axes: RoleGrip['placeAxes'],
): Vector3 {
  if (axes === 'chest') {
    const chest = posed.frames[boneIndex('chest')]?.rotation ?? new Quaternion();
    return new Vector3(place[0], place[1], -place[2]).applyQuaternion(chest).normalize();
  }
  const slide = posed.model.instrument.targets.find((t) => t.kind === 'slide');
  const brace = ownTube(posed, 'R');
  if (!slide || !brace) {
    throw new Error(`The ${posed.model.instrument.id} has no slide and no brace for the places.`);
  }
  const from = new Vector3(...posedPiecePoint(posed, { bone: slide.bone, at: slide.from }));
  const out = new Vector3(...posedPiecePoint(posed, { bone: slide.bone, at: slide.to }))
    .sub(from)
    .normalize();
  const up = brace.axis.clone().negate().projectOnPlane(out).normalize();
  const right = new Vector3().crossVectors(out, up);
  return out
    .multiplyScalar(place[0])
    .addScaledVector(up, place[1])
    .addScaledVector(right, place[2])
    .normalize();
}

function pawContact(
  posed: PosedSkeleton,
  tube: Tube,
  side: Side,
  instrument: PosedPart,
  shaft: boolean,
  place?: Vector3,
): PawContact {
  const paw = pawOf(posed, side);
  const middle = volumeMiddle(paw.closed);
  const along = Math.min(tube.length, Math.max(0, middle.clone().sub(tube.start).dot(tube.axis)));
  const onAxis = tube.start.clone().addScaledVector(tube.axis, along);
  const points: Vector3[] = [];
  for (let s = 0; s <= tube.length; s += AXIS_STEP) {
    points.push(tube.start.clone().addScaledVector(tube.axis, s));
  }
  const palm = side === 'L' ? posed.model.body.palmL : posed.model.body.palmR;
  const chest = posed.frames[boneIndex('chest')]?.rotation ?? new Quaternion();
  const toChest = chest.clone().invert();
  const out = middle.clone().sub(onAxis);
  const offset = out.clone().applyQuaternion(toChest);
  const centered = out.length() < CENTERED;
  const square = out.clone().projectOnPlane(tube.axis);

  const hand = posed.frames[boneIndex(`hand${side}`)]?.rotation ?? new Quaternion();
  const normal = new Vector3(side === 'L' ? 1 : -1, 0, 0)
    .applyQuaternion(hand)
    .projectOnPlane(tube.axis);
  const palmAngle = centered ? null : angleOf(normal, square.clone().negate());
  let placeAngle: number | null = null;
  if (place && !centered) {
    const wanted = place.clone().projectOnPlane(tube.axis);
    placeAngle = angleOf(wanted, square);
  }

  const mouth = posed.model.instrument.grips.mouth;
  const top = mouth
    ? new Vector3(...posedPiecePoint(posed, mouth))
    : (posed.frames[boneIndex('head')]?.position.clone() ?? new Vector3());
  const up = new Vector3(0, 1, 0).applyQuaternion(chest);
  const highest = Math.max(
    ...paw.part.triangles.flatMap((t) => [t.a, t.b, t.c]).map((p) => p.clone().sub(top).dot(up)),
  );
  return {
    gap: partDistance(paw.part, instrument, FAR),
    axis: middle.distanceTo(onAxis),
    inside: closedDepth(points, paw.closed).depth,
    tips: pointsDistance(tipsOf(posed, paw.part, side), instrument),
    drift: middle.distanceTo(new Vector3(...posedPoint(posed, `hand${side}`, palm))),
    along,
    side: [offset.x, offset.y, -offset.z],
    palm: palmAngle,
    place: placeAngle,
    top: highest,
    shaft: shaft ? shaftContact(posed, tube, side, paw) : null,
  };
}

function shaftContact(posed: PosedSkeleton, tube: Tube, side: Side, paw: PosedPaw): ShaftContact {
  let butt: number | null = null;
  let held = 0;
  for (let s = 0; s <= tube.length; s += AXIS_STEP) {
    const point = tube.start.clone().addScaledVector(tube.axis, s);
    if (closedDepth([point], paw.closed).depth > 0) {
      butt ??= s;
      held += AXIS_STEP;
    }
  }
  const turn = pawTurn(posed, side);
  const fingers = new Vector3(0, -1, 0).applyQuaternion(turn);
  const thumb = new Vector3(0, 0, -1).applyQuaternion(turn);
  return {
    butt,
    held,
    exit: angleOf(tube.axis, thumb),
    fingers: angleOf(tube.axis, fingers),
  };
}

const BIND_HANDS = new WeakMap<PosedSkeleton['model'], Partial<Record<Side, readonly Vector3[]>>>();

function pawTurn(posed: PosedSkeleton, side: Side): Quaternion {
  const bones: BoneName[] = [`hand${side}`];
  const hands = BIND_HANDS.get(posed.model) ?? {};
  let bindCorners = hands[side];
  if (!bindCorners) {
    bindCorners = posedPart(bindSkeleton(posed), bones).triangles.flatMap((t: Triangle) => [
      t.a,
      t.b,
      t.c,
    ]);
    hands[side] = bindCorners;
    BIND_HANDS.set(posed.model, hands);
  }
  const corners = posedPart(posed, bones).triangles.flatMap((t: Triangle) => [t.a, t.b, t.c]);
  const bindMiddle = new Vector3();
  const middle = new Vector3();
  for (const [i, c] of corners.entries()) {
    bindMiddle.add(bindCorners[i] ?? c);
    middle.add(c);
  }
  bindMiddle.divideScalar(Math.max(1, corners.length));
  middle.divideScalar(Math.max(1, corners.length));
  const sums = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const a = new Vector3();
  const b = new Vector3();
  for (const [i, c] of corners.entries()) {
    a.copy(bindCorners[i] ?? c).sub(bindMiddle);
    b.copy(c).sub(middle);
    const bind = a.toArray();
    const pose = b.toArray();
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 3; k++) {
        sums[r * 3 + k] = (sums[r * 3 + k] ?? 0) + (pose[r] ?? 0) * (bind[k] ?? 0);
      }
    }
  }
  let rotation = new Matrix3().fromArray(sums).transpose();
  for (let step = 0; step < 60; step++) {
    const inverse = rotation.clone().invert().transpose();
    rotation = new Matrix3().fromArray(
      rotation.elements.map((x, k) => 0.5 * (x + (inverse.elements[k] ?? 0))),
    );
  }
  return new Quaternion().setFromRotationMatrix(new Matrix4().setFromMatrix3(rotation));
}

function bindSkeleton(posed: PosedSkeleton): PosedSkeleton {
  const rotations = new Float32Array(posed.pose.rotations.length);
  for (let i = 3; i < rotations.length; i += 4) {
    rotations[i] = 1;
  }
  return poseSkeleton(posed.model, { ...posed.pose, rotations });
}

function angleOf(a: Vector3, b: Vector3): number {
  if (a.lengthSq() < 1e-12 || b.lengthSq() < 1e-12) {
    return 180;
  }
  return a.angleTo(b) * MathUtils.RAD2DEG;
}

interface SampleContact {
  readonly set: string;
  readonly song: number;
  readonly wall: number;
  readonly paws: Readonly<Partial<Record<'L' | 'R', PawContact>>>;
  readonly between: number;
  readonly body: number;
  readonly end: number;
}

const BODY_BONES: readonly BoneName[] = [
  'hips',
  'spine',
  'chest',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
];

function playerOf(grip: RoleGrip, scene: TestScene): number {
  return scene.layout.players.findIndex(
    (p) => p.cast.species === grip.species && p.cast.instrument === grip.instrument,
  );
}

function subjectOf(grip: RoleGrip, scene: TestScene): Pick<SweepPlayer, 'model' | 'poseAt'> | null {
  if (grip.sweep === 'conductor') {
    return SWEEP_ROLES.conductor.players(scene)[0] ?? null;
  }
  const index = playerOf(grip, scene);
  const place = scene.layout.players[index];
  if (!place) {
    return null;
  }
  const { species, instrument, kettles, support } = place.cast;
  const model = scene.models.get(species, instrument, kettles, support);
  const buffer = createScenePose(scene.plan);
  const audible = allAudible(scene.score);
  return {
    model,
    poseAt: ([song, wall, transport]) => {
      const pose = poseAt(scene.plan, song, wall, transport, audible, buffer).players[index];
      if (!pose) {
        throw new Error(`The pose has no player ${index}.`);
      }
      return pose;
    },
  };
}

function measureScene(grip: RoleGrip, scene: TestScene, every: number): SampleContact[] {
  const subject = subjectOf(grip, scene);
  if (!subject) {
    return [];
  }
  const { model } = subject;
  const out: SampleContact[] = [];
  for (const set of SWEEP_ROLES[grip.sweep].sampleSets(scene)) {
    const samples: SweepSample[] = [...set.samples];
    const kept = set.name === 'play' ? samples.filter((_, i) => i % every === 0) : samples;
    for (const sample of kept) {
      const [song, wall] = sample;
      const posed = poseSkeleton(model, subject.poseAt(sample));
      const instrumentPart = posedPart(posed, [...new Set([...grip.parts.L, ...grip.parts.R])]);
      const tube = grip.tube(posed, grip.paws[0] ?? 'L');
      const paws: Partial<Record<Side, PawContact>> = {};
      for (const side of grip.paws) {
        const own = grip.tube(posed, side);
        const wanted = grip.places[side];
        const toward = wanted ? placeDirection(posed, wanted, grip.placeAxes) : undefined;
        const part = posedPart(posed, grip.parts[side]);
        paws[side] = pawContact(posed, own, side, part, grip.shafts.includes(side), toward);
      }
      const between = partDistance(
        posedPart(posed, ['handL', 'fingersL']),
        posedPart(posed, ['handR', 'fingersR']),
        FAR,
      );
      const body = posedPart(posed, BODY_BONES);
      const end = tube.start.clone().addScaledVector(tube.axis, tube.length);
      out.push({
        set: set.name,
        song,
        wall,
        paws,
        between,
        body: partDistance(instrumentPart, body, FAR),
        end: pointsDistance([end], body),
      });
    }
  }
  return out;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) {
    return Number.NaN;
  }
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? Number.NaN)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function degrees(values: readonly (number | null)[]): string {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) {
    return '-';
  }
  const centered = values.length - known.length;
  return `${median(known).toFixed(0)}${centered > 0 ? ` (${centered} centered)` : ''}`;
}

function shaftCells(paws: readonly PawContact[]): string {
  const shafts = paws.flatMap((p) => (p.shaft ? [p.shaft] : []));
  if (shafts.length === 0) {
    return '- | - | - | -';
  }
  const butts = shafts.flatMap((s) => (s.butt === null ? [] : [s.butt]));
  const out = shafts.length - butts.length;
  const butt = butts.length > 0 ? cm(median(butts)) : '-';
  return [
    `${butt}${out > 0 ? ` (${out} out)` : ''}`,
    cm(median(shafts.map((s) => s.held))),
    median(shafts.map((s) => s.exit)).toFixed(0),
    median(shafts.map((s) => s.fingers)).toFixed(0),
  ].join(' | ');
}

function cm(meters: number): string {
  return (meters * 100).toFixed(1);
}

function tableLines(
  name: GripRole,
  grip: RoleGrip,
  samples: readonly SampleContact[],
  lines: boolean,
): string[] {
  const out = [
    `${name} (${grip.species}, ${grip.instrument}): the gaps and the distances in cm, the median of each set; "worst" names the sample with the largest axis distance`,
    '| Set | Paw | Samples | Holds | Grasps | Gap | Axis | In | Tips | Palm ° | Place ° | Butt | Held | Exit ° | Fingers ° | Top | Drift | Along | Side (right, up, fwd) | Worst axis | Paws gap min | Body gap | End gap |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---:|---:|',
  ];
  for (const set of SETS) {
    const of = samples.filter((s) => s.set === set);
    if (of.length === 0) {
      continue;
    }
    for (const side of grip.paws) {
      const measured = of.flatMap((s) => {
        const c = s.paws[side];
        return c ? [{ s, c }] : [];
      });
      const paws = measured.map((m) => m.c);
      const held = paws.filter(holds).length;
      const grasped = paws.filter(grasps).length;
      const worst = measured.reduce((a, b) => (b.c.axis > a.c.axis ? b : a));
      const at = (f: (c: PawContact) => number): string => cm(median(paws.map(f)));
      const sideMedian = [0, 1, 2].map((k) => at((p) => p.side[k] ?? 0));
      const share = (n: number): string => `${((100 * n) / of.length).toFixed(0)}%`;
      out.push(
        `| ${set} | ${side} | ${of.length} | ${share(held)} | ${share(grasped)} | ${at((p) => p.gap)} | ${at((p) => p.axis)} | ${at((p) => p.inside)} | ${at((p) => p.tips)} | ${degrees(paws.map((p) => p.palm))} | ${degrees(paws.map((p) => p.place))} | ${shaftCells(paws)} | ${at((p) => p.top)} | ${at((p) => p.drift)} | ${at((p) => p.along)} | ${sideMedian.join(', ')} | ${cm(worst.c.axis)} at ${worst.s.song.toFixed(2)} s, wall ${worst.s.wall.toFixed(2)} s | ${cm(Math.min(...of.map((s) => s.between)))} | ${cm(median(of.map((s) => s.body)))} | ${cm(median(of.map((s) => s.end)))} |`,
      );
    }
  }
  if (lines) {
    out.push('', 'set song wall | paw gap axis in tips drift along | ... | paws gap');
    for (const s of samples) {
      const p = (side: 'L' | 'R'): string => {
        const c = s.paws[side];
        return c
          ? `${side} ${[c.gap, c.axis, c.inside, c.tips, c.drift, c.along].map(cm).join(' ')}`
          : `${side} -`;
      };
      out.push(
        `${s.set} ${s.song.toFixed(2)} ${s.wall.toFixed(2)} | ${grip.paws.map(p).join(' | ')} | ${cm(s.between)}`,
      );
    }
  }
  return out;
}

function scanRow(label: string, grip: RoleGrip, samples: readonly SampleContact[]): string {
  const cells = SETS.flatMap((set) =>
    grip.paws.map((side) => {
      const paws = samples.flatMap((s) => (s.set === set && s.paws[side] ? [s.paws[side]] : []));
      if (paws.length === 0) {
        return '-';
      }
      const held = (100 * paws.filter(holds).length) / paws.length;
      const grasped = (100 * paws.filter(grasps).length) / paws.length;
      const at = (f: (c: PawContact) => number): string => cm(median(paws.map(f)));
      return `${held.toFixed(0)}% ${grasped.toFixed(0)}% ${at((p) => p.axis)} ${at((p) => p.tips)} ${at((p) => p.gap)} ${degrees(paws.map((p) => p.palm))}`;
    }),
  );
  const between = cm(Math.min(...samples.map((s) => s.between)));
  const rest = samples.filter((s) => s.set === 'rest');
  const body = `${cm(median(rest.map((s) => s.body)))} ${cm(median(rest.map((s) => s.end)))}`;
  return `| ${label} | ${cells.join(' | ')} | ${between} | ${body} |`;
}

function measureFirst(
  grip: RoleGrip,
  demos: readonly DemoFile[],
  asked: readonly string[],
  every: number,
): { file: string; samples: SampleContact[] } | null {
  const sweep = SWEEP_ROLES[grip.sweep];
  for (const demo of demos) {
    const wanted = asked.length === 0 || asked.some((a) => demo.file.startsWith(a));
    if (!wanted || !sweep.hasRole(scoreOf(demo.bytes))) {
      continue;
    }
    const samples = measureScene(grip, sceneOf(demo.bytes), every);
    if (samples.length > 0) {
      return { file: demo.file, samples };
    }
  }
  return null;
}

async function main(args: readonly string[]): Promise<void> {
  const roles = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const value = (name: string): string[] =>
    args.flatMap((a, i) => (a === name && args[i + 1] !== undefined ? [args[i + 1] ?? ''] : []));
  const isRole = (r: string): r is GripRole => r in ROLES;
  if (roles.length === 0 || !roles.every(isRole)) {
    throw new Error(
      `Usage: pnpm wind-grip <${Object.keys(ROLES).join(' | ')}>... [--demo <id>]... [--every <n>] [--set <changes>]... [--lines]`,
    );
  }
  const every = Number(value('--every')[0] ?? 8);
  const asked = value('--demo');
  const variants = value('--set');
  const demos = await probeDemos();
  for (const name of roles.filter(isRole)) {
    const grip: RoleGrip = ROLES[name];
    if (variants.length > 1) {
      const heads = SETS.flatMap((set) => grip.paws.map((side) => `${set} ${side}`));
      console.log(
        `\n${name}: each cell gives the share of the samples that hold and that grasp, then the median axis distance, tip gap, and skin gap in cm, and the median palm angle in degrees`,
      );
      console.log(`| Variant | ${heads.join(' | ')} | Paws gap min | Rest body, end gap |`);
      console.log(`|---|${heads.map(() => '---').join('|')}|---:|---|`);
      for (const variant of ['', ...variants]) {
        const { undo } = setHolds(variant);
        try {
          const measured = measureFirst(grip, demos, asked, every);
          console.log(scanRow(variant || 'tree', grip, measured?.samples ?? []));
        } finally {
          undo();
        }
      }
      continue;
    }
    const changes = variants[0];
    const undo = changes ? setHolds(changes).undo : (): void => {};
    if (changes) {
      console.log(`set: ${changes}`);
    }
    const measured = measureFirst(grip, demos, asked, every);
    undo();
    if (!measured) {
      throw new Error(`No demo has the role ${name}.`);
    }
    console.log(`\n${measured.file}`);
    console.log(tableLines(name, grip, measured.samples, args.includes('--lines')).join('\n'));
  }
}

await main(process.argv.slice(2));

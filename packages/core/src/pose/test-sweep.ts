import { Triangle, Vector3 } from 'three';

import { VIOLIN } from '../models/instruments/strings.ts';
import type { PlayerModel } from '../models/player.ts';
import { BONE_NAMES, boneIndex } from '../models/rig.ts';
import type { BoneName } from '../models/rig.ts';
import type { Score } from '../score/types.ts';
import { HEAD_BONES, closedDepth, surfaceGap, surfaceNearest } from './test-clearance.ts';
import type { ClosedSurface } from './test-clearance.ts';
import { cornerShown, poseSkeleton, posedPiecePoint } from './test-kinematics.ts';
import type { PosedSkeleton } from './test-kinematics.ts';
import type { Recast, TestScene } from './test-scene.ts';
import { posedCorner } from './test-skin.ts';
import type { AnimalPose, Transport } from './types.ts';

export type SweepSample = readonly [song: number, wall: number, transport: Transport];

export interface SampleSet {
  readonly name: string;
  readonly samples: Iterable<SweepSample>;
}

export interface SweepPart {
  readonly name: string;
  /** Each point belongs to the main bone of its corner (design 4.4). */
  readonly bones: readonly BoneName[];
  /** The names of the obstacles that the sweep measures the part in, or each obstacle with none. */
  readonly into?: readonly string[];
  /**
   * The largest depth of the part in each obstacle, in meters, in place of the contact depth of
   * the role ({@link depthLimit}): a real player presses a held instrument on the body. None keeps
   * the contact depth.
   */
  readonly limit?: number;
}

export interface SweepObstacle {
  readonly name: string;
  readonly surface: (posed: PosedSkeleton) => ClosedSurface;
}

/**
 * A depth that a decision accepts for one pair of parts in one set of samples. It is a contract
 * of contact: a depth that the look accepts, with a margin over the measure.
 */
export interface AcceptedDepth {
  readonly part: string;
  readonly into: string;
  readonly samples: string;
  /** In meters. */
  readonly depth: number;
  readonly reason: string;
}

/** A place where a hand, or the part that it holds, must be at a time. */
export interface NoteTarget {
  readonly side: 'L' | 'R';
  readonly sample: SweepSample;
  /** In meters. */
  readonly error: (posed: PosedSkeleton) => number;
}

export interface SweepPlayer {
  readonly name: string;
  readonly model: PlayerModel;
  readonly poseAt: (sample: SweepSample) => AnimalPose;
  readonly targets: () => readonly NoteTarget[];
}

export interface RoleSweep {
  readonly role: string;
  readonly parts: readonly SweepPart[];
  readonly obstacles: readonly SweepObstacle[];
  /** The largest depth of a moving part in an obstacle, in meters. */
  readonly contact: number;
  readonly accepted: readonly AcceptedDepth[];
  /** In meters. */
  readonly targetError: number;
  readonly hasRole: (score: Score) => boolean;
  readonly players: (scene: TestScene) => readonly SweepPlayer[];
  readonly sampleSets: (scene: TestScene) => readonly SampleSet[];
  /**
   * The recast of the seats of a recast role (`recastSweep()`). None for a role of the cast of the
   * app.
   */
  readonly recast?: Recast;
}

export interface PairDepth {
  readonly part: string;
  readonly into: string;
  /** The depth, in meters: 0 when no point entered. */
  readonly depth: number;
  /** In seconds. */
  readonly song: number;
  /** In seconds. */
  readonly wall: number;
  readonly bone: BoneName | null;
  /**
   * The place of the deepest point along its bone: 0 at the joint of the bone, 1 at the joint of
   * its first child. `NaN` for a bone with no child.
   */
  readonly along: number;
  /**
   * The part of a bowed string at the deepest point of the instrument ({@link bowedPlace}), such
   * as `neck`, or none for another point.
   */
  readonly partPlace?: string;
  /**
   * The region of the obstacle at its nearest point to the deepest point: a region of the body
   * ({@link BODY_REGIONS}), or a part of a bowed string ({@link bowedPlace}), or none.
   */
  readonly intoPlace?: string;
  /** The number of samples of the sweep, when the sweep has a goal ({@link PairGoal}). */
  readonly samples?: number;
  /** The number of samples with a depth over the goal, when the sweep has a goal. */
  readonly over?: number;
}

/**
 * Gives the goal of a pair: the depth in meters over which a sample counts, such as the limit of
 * the pair or `--goal` of `pnpm pose-depth`. `Infinity` counts no sample. A deepest point that goes
 * fully through an obstacle keeps one depth, so the count shows a change that the depth hides.
 */
type PairGoal = (pair: Pick<PairDepth, 'part' | 'into'>) => number;

export interface TargetError {
  readonly side: 'L' | 'R';
  /** In meters. */
  readonly error: number;
  /** In seconds. */
  readonly song: number;
}

interface PartPoints {
  readonly corners: readonly number[];
}

const PART_POINTS = new WeakMap<PlayerModel['mesh'], Map<string, PartPoints>>();

/** Gives one corner for each place in the bind pose: the corners of a vertex share a place. */
function partPoints(mesh: PlayerModel['mesh'], bones: readonly BoneName[]): PartPoints {
  let parts = PART_POINTS.get(mesh);
  if (!parts) {
    parts = new Map();
    PART_POINTS.set(mesh, parts);
  }
  const key = bones.join(' ');
  const known = parts.get(key);
  if (known) {
    return known;
  }

  const wanted = new Set(bones.map(boneIndex));
  const places = new Map<string, number>();
  const p = mesh.positions;
  for (let c = 0; c < mesh.bones.length; c++) {
    const place = `${p[c * 3]} ${p[c * 3 + 1]} ${p[c * 3 + 2]}`;
    if (wanted.has(mesh.bones[c] ?? -1) && !places.has(place)) {
      places.set(place, c);
    }
  }
  const found = { corners: [...places.values()] };
  parts.set(key, found);
  return found;
}

const BODY_REGIONS: Readonly<Partial<Record<BoneName, string>>> = {
  hips: 'belly',
  spine: 'belly',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  jaw: 'jaw',
  eyeL: 'head',
  eyeR: 'head',
  earL: 'head',
  earR: 'head',
  tail1: 'tail',
  tail2: 'tail',
  trunk1: 'trunk',
  trunk2: 'trunk',
  trunk3: 'trunk',
  shoulderL: 'shoulder L',
  shoulderR: 'shoulder R',
  thighL: 'thigh L',
  thighR: 'thigh R',
  shinL: 'shin L',
  shinR: 'shin R',
  footL: 'foot L',
  footR: 'foot R',
};

/** The distance below the tail end of a bowed string from which a point is on the end pin. */
const END_PIN_FROM = 0.005;

/**
 * Gives the part of a bowed string at `point`, in the violin axes (`VIOLIN`), or `null` for an
 * instrument with no fingerboard.
 */
export function bowedPlace(posed: PosedSkeleton, point: Vector3): string | null {
  const board = posed.model.instrument.targets.find((target) => target.kind === 'fingerboard');
  if (!board) {
    return null;
  }
  const nut = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.from }));
  const end = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.to }));
  const span = nut.distanceTo(end);
  if (!(span > 0)) {
    return null;
  }
  const axis = nut.clone().sub(end).divideScalar(span);
  const x =
    VIOLIN.nut + (point.clone().sub(nut).dot(axis) * (VIOLIN.nut - VIOLIN.fingerboardEnd)) / span;
  if (x < -END_PIN_FROM) {
    return 'end pin';
  }
  if (x <= VIOLIN.bodyLength) {
    return 'body';
  }
  return x <= VIOLIN.nut ? 'neck' : 'scroll';
}

interface ClipPlaces {
  partPlace?: string;
  intoPlace?: string;
}

function clipPlaces(
  posed: PosedSkeleton,
  obstacle: string,
  surface: ClosedSurface,
  point: Vector3,
  bone: number,
): ClipPlaces {
  const places: ClipPlaces = {};
  const part = BONE_NAMES[bone] === 'instrument' ? bowedPlace(posed, point) : null;
  if (part !== null) {
    places.partPlace = part;
  }
  const near = surfaceNearest(surface, point);
  const bones = surface.bones;
  let into: string | null = null;
  if (bones && near.triangle >= 0) {
    const main = bones[near.triangle];
    const name = main === undefined ? undefined : BONE_NAMES[main];
    into = main === undefined ? 'arm root' : name ? (BODY_REGIONS[name] ?? name) : null;
  } else if (obstacle === posed.model.instrument.id) {
    into = bowedPlace(posed, near.point);
  }
  if (into !== null) {
    places.intoPlace = into;
  }
  return places;
}

function alongBone(posed: PosedSkeleton, bone: number, point: Vector3): number {
  const child = posed.model.skeleton.parents.indexOf(bone);
  const from = posed.frames[bone]?.position;
  const to = posed.frames[child]?.position;
  if (child < 0 || !from || !to) {
    return Number.NaN;
  }
  const axis = new Vector3().subVectors(to, from);
  return new Vector3().subVectors(point, from).dot(axis) / axis.lengthSq();
}

/** Gets each posed sample of a sweep, with the closed surface of each obstacle by its name. */
export type SweepVisit = (
  posed: PosedSkeleton,
  sample: SweepSample,
  surfaces: ReadonlyMap<string, ClosedSurface>,
) => void;

/**
 * Sweeps one player over `samples` and gives the deepest point of each moving part in each
 * obstacle. With `goal`, each pair also gives its sample counts.
 */
export function sweepDepths(
  role: RoleSweep,
  player: SweepPlayer,
  samples: Iterable<SweepSample>,
  visit?: SweepVisit,
  goal?: PairGoal,
): PairDepth[] {
  const { mesh } = player.model;
  const parts = role.parts.map((part) => ({ part, points: partPoints(mesh, part.bones) }));
  const deepest = new Map<string, PairDepth>();
  const enters = (part: SweepPart, obstacle: string): boolean =>
    !part.into || part.into.includes(obstacle);
  for (const { part } of parts) {
    for (const { name } of role.obstacles.filter((o) => enters(part, o.name))) {
      deepest.set(`${part.name} ${name}`, {
        part: part.name,
        into: name,
        depth: 0,
        song: 0,
        wall: 0,
        bone: null,
        along: Number.NaN,
      });
    }
  }

  const goals = new Map(
    [...deepest].map(([key, pair]) => [key, goal ? goal(pair) : Infinity] as const),
  );
  const counts = new Map([...deepest.keys()].map((key) => [key, { samples: 0, over: 0 }]));
  for (const sample of samples) {
    const posed = poseSkeleton(player.model, player.poseAt(sample));
    const surfaces = role.obstacles.map((obstacle) => ({
      name: obstacle.name,
      surface: obstacle.surface(posed),
    }));
    visit?.(posed, sample, new Map(surfaces.map(({ name, surface }) => [name, surface])));
    for (const { part, points: all } of parts) {
      // A hidden copy of a switched piece is not a part of the pose (`cornerShown()`).
      const points = player.model.copies
        ? { corners: all.corners.filter((c) => cornerShown(posed, c)) }
        : all;
      const placed = points.corners.map((c) => new Vector3(...posedCorner(posed, c)));
      for (const { name, surface } of surfaces.filter((s) => enters(part, s.name))) {
        const key = `${part.name} ${name}`;
        const { depth, index } = closedDepth(placed, surface);
        const count = counts.get(key);
        if (count) {
          count.samples += 1;
          count.over += depth > (goals.get(key) ?? Infinity) ? 1 : 0;
        }
        const best = deepest.get(key);
        const corner = points.corners[index];
        const point = placed[index];
        if (!best || depth <= best.depth || corner === undefined || !point) {
          continue;
        }
        const bone = mesh.bones[corner] ?? 0;
        deepest.set(key, {
          part: best.part,
          into: best.into,
          depth,
          song: sample[0],
          wall: sample[1],
          bone: BONE_NAMES[bone] ?? null,
          along: alongBone(posed, bone, point),
          ...clipPlaces(posed, name, surface, point, bone),
        });
      }
    }
  }
  if (!goal) {
    return [...deepest.values()];
  }
  const counted: PairDepth[] = [];
  for (const [key, pair] of deepest) {
    const count = counts.get(key);
    counted.push({ ...pair, samples: count?.samples ?? 0, over: count?.over ?? 0 });
  }
  return counted;
}

export function targetErrors(player: SweepPlayer): TargetError[] {
  const worst = new Map<'L' | 'R', TargetError>();
  for (const { side, sample, error: errorOf } of player.targets()) {
    const error = errorOf(poseSkeleton(player.model, player.poseAt(sample)));
    if (error >= (worst.get(side)?.error ?? -1)) {
      worst.set(side, { side, error, song: sample[0] });
    }
  }
  return [...worst.values()];
}

interface DepthLimit {
  /** In meters. */
  readonly depth: number;
  /** The accepted depth that sets the limit, or `null` for the limit of the part or the contact. */
  readonly accepted: AcceptedDepth | null;
}

/**
 * Gives the largest depth of a pair in `samples`: the accepted depth of the pair, the limit of the
 * part ({@link SweepPart.limit}), or the contact depth of the role.
 */
export function depthLimit(
  role: RoleSweep,
  pair: Pick<PairDepth, 'part' | 'into'>,
  samples: string,
): DepthLimit {
  const accepted = role.accepted.find(
    (a) => a.part === pair.part && a.into === pair.into && a.samples === samples,
  );
  if (accepted) {
    return { depth: accepted.depth, accepted };
  }
  const part = role.parts.find((p) => p.name === pair.part);
  return { depth: part?.limit ?? role.contact, accepted: null };
}

export function pairText(pair: PairDepth): string {
  const along = Number.isNaN(pair.along) ? '' : ` ${pair.along.toFixed(2)}`;
  const place = pair.bone ? ` (${pair.bone}${along})` : '';
  const from = pair.partPlace ? `, the ${pair.partPlace}` : '';
  const into = pair.intoPlace ? `${from ? '' : ','} into the ${pair.intoPlace}` : '';
  return `${pair.part} in ${pair.into}: ${(pair.depth * 100).toFixed(1)} cm at song ${pair.song.toFixed(2)} s, wall ${pair.wall.toFixed(2)} s${place}${from}${into}`;
}

export const BODY_OBSTACLE = 'body';

export const HEAD_PART: SweepPart = { name: 'head', bones: HEAD_BONES };

export const PAW_PARTS: readonly SweepPart[] = [
  { name: 'paw L', bones: ['handL', 'fingersL'] },
  { name: 'paw R', bones: ['handR', 'fingersR'] },
];

export interface GapPair {
  readonly part: SweepPart;
  readonly into: string;
}

export interface PairGap {
  readonly part: string;
  readonly into: string;
  /** The gap, in meters: 0 when the parts touch, and infinite with no sample. */
  readonly gap: number;
  /** In seconds. */
  readonly song: number;
  /** In seconds. */
  readonly wall: number;
  readonly bone: BoneName | null;
}

interface GapSweep {
  readonly visit: SweepVisit;
  readonly gaps: () => PairGap[];
}

/**
 * Pairs the head with each obstacle that is not the body, and each paw with the body. The head is
 * a part of the body, so it has no gap to it.
 */
export function gapPairs(role: Pick<RoleSweep, 'obstacles'>): GapPair[] {
  const names = role.obstacles.map((obstacle) => obstacle.name);
  const head = names
    .filter((name) => name !== BODY_OBSTACLE)
    .map((into): GapPair => ({ part: HEAD_PART, into }));
  const paws = names.includes(BODY_OBSTACLE)
    ? PAW_PARTS.map((part): GapPair => ({ part, into: BODY_OBSTACLE }))
    : [];
  return [...head, ...paws];
}

interface PartTriangles {
  /** The first corner of each triangle, in the order of the mesh. */
  readonly firsts: readonly number[];
  /** One triangle of each piece of the triangles that share corners, by its index in `firsts`. */
  readonly probes: readonly number[];
}

const PART_TRIANGLES = new WeakMap<PlayerModel['mesh'], Map<string, PartTriangles>>();

function partTriangles(mesh: PlayerModel['mesh'], bones: readonly BoneName[]): PartTriangles {
  let parts = PART_TRIANGLES.get(mesh);
  if (!parts) {
    parts = new Map();
    PART_TRIANGLES.set(mesh, parts);
  }
  const key = bones.join(' ');
  const known = parts.get(key);
  if (known) {
    return known;
  }

  const wanted = new Set(bones.map(boneIndex));
  const firsts: number[] = [];
  for (let c = 0; c < mesh.bones.length; c += 3) {
    if (wanted.has(mesh.bones[c] ?? -1)) {
      firsts.push(c);
    }
  }

  const parent = firsts.map((_, i) => i);
  const rootOf = (i: number): number => {
    let r = i;
    while (parent[r] !== r) {
      r = parent[r] ?? r;
    }
    parent[i] = r;
    return r;
  };
  const owner = new Map<string, number>();
  const p = mesh.positions;
  for (const [t, first] of firsts.entries()) {
    for (let c = first; c < first + 3; c++) {
      const place = `${p[c * 3]} ${p[c * 3 + 1]} ${p[c * 3 + 2]}`;
      const other = owner.get(place);
      if (other === undefined) {
        owner.set(place, t);
      } else {
        parent[rootOf(t)] = rootOf(other);
      }
    }
  }
  const probes = [...new Set(firsts.map((_, t) => rootOf(t)))];
  const found = { firsts, probes };
  parts.set(key, found);
  return found;
}

/**
 * Sweeps the smallest gaps of `pairs`. The smallest gap so far is the limit of the next sample, so
 * that a far sample costs little.
 */
export function gapSweep(pairs: readonly GapPair[]): GapSweep {
  const smallest = pairs.map(({ part, into }): PairGap => ({
    part: part.name,
    into,
    gap: Infinity,
    song: 0,
    wall: 0,
    bone: null,
  }));
  const visit: SweepVisit = (posed, [song, wall], surfaces) => {
    const { mesh } = posed.model;
    for (const [i, { part, into }] of pairs.entries()) {
      const best = smallest[i];
      const surface = surfaces.get(into);
      if (!best || best.gap === 0 || !surface) {
        continue;
      }
      const { firsts, probes } = partTriangles(mesh, part.bones);
      const triangles = firsts.map(
        (c) =>
          new Triangle(
            new Vector3(...posedCorner(posed, c)),
            new Vector3(...posedCorner(posed, c + 1)),
            new Vector3(...posedCorner(posed, c + 2)),
          ),
      );
      const { gap, index } = surfaceGap(triangles, surface, best.gap, probes);
      const corner = firsts[index];
      if (corner !== undefined && gap < best.gap) {
        const bone = BONE_NAMES[mesh.bones[corner] ?? 0] ?? null;
        smallest[i] = { ...best, gap, song, wall, bone };
      }
    }
  };
  return { visit, gaps: () => [...smallest] };
}

export function gapText(pair: PairGap): string {
  if (!pair.bone) {
    return `${pair.part} to ${pair.into}: no sample`;
  }
  return `${pair.part} to ${pair.into}: ${(pair.gap * 100).toFixed(1)} cm at song ${pair.song.toFixed(2)} s, wall ${pair.wall.toFixed(2)} s (${pair.bone})`;
}

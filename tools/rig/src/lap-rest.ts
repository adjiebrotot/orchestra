import { MathUtils, Ray, Triangle, Vector3 } from 'three';

import { foldedFaces, mainBone, roleBodies, sideSplit } from './fold-probe.ts';
import type { RoleSource, SideSplit } from './fold-probe.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { BONE_NAMES, boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import {
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
  bodyOffsets,
} from '@pawchestra/core/models/body-rig.ts';
import { bowedRig, holdOf } from '@pawchestra/core/pose/bowed-rig.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { isInFamily } from '@pawchestra/core/pose/family.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePoseBuffer } from '@pawchestra/core/pose/pose-at.ts';
import type { NoteLayer, PosePlan } from '@pawchestra/core/pose/plan.ts';
import {
  closeSurface,
  closedDepth,
  openLoops,
  posedPart,
} from '@pawchestra/core/pose/test-clearance.ts';
import type { ClosedSurface } from '@pawchestra/core/pose/test-clearance.ts';
import {
  poseSkeleton,
  posedPiecePoint,
  posedPoint,
} from '@pawchestra/core/pose/test-kinematics.ts';
import type { PosedSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import { NOT_STARTED, allAudible, sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import { posedCorner } from '@pawchestra/core/pose/test-skin.ts';
import type { SweepObstacle } from '@pawchestra/core/pose/test-sweep.ts';
import { INSTRUMENT_PART } from '@pawchestra/core/pose/test-sweep-roles.ts';
import type { AnimalPose, SeatAudibility } from '@pawchestra/core/pose/types.ts';
import { windHoldOf, windRig } from '@pawchestra/core/pose/winds.ts';

/** The idle motion moves the bow tip of the rabbit by up to 0.8 cm between them. */
const REST_WALLS: readonly number[] = [10, 13.7, 21.1, 29.3];

const LAP_BONES: readonly BoneName[] = ['thighL', 'thighR', 'hips'];

/**
 * The bones of `lapPoint()` of `pose/lap.ts`. The skin blends the thighs into the hips, and the
 * round belly of the rabbit covers the top of its thighs with triangles of the spine: the triangles
 * of the thighs over the middle of its thighs are their underside.
 */
const TOP_BONES: readonly BoneName[] = ['thighL', 'thighR', 'shinL', 'shinR', 'hips', 'spine'];

const ARM_BONES: readonly BoneName[] = ['upperArmL', 'forearmL', 'upperArmR', 'forearmR'];

const TRUNK_BONES: readonly BoneName[] = ['hips', 'spine', 'chest'];

const END_HEIGHT = 0.02;

const BOW_STEP = 0.01;

interface BowRest {
  readonly tilt: number;
  readonly frogGap: number;
  readonly frogDepth: number;
  readonly bodyDepth: number;
  readonly armDepth: number;
}

/**
 * In the axes of the model (the player faces -z, and its right is +x). The joints are the posed
 * heads of the `upperArmR` bone (the shoulder joint) and of the `forearmR` bone (the elbow joint).
 */
interface ArmRest {
  readonly rise: number;
  readonly back: number;
  readonly out: number;
  readonly upperArm: number;
}

interface LapRest {
  readonly endGap: number;
  readonly endDepth: number;
  readonly heldDepth: number;
  readonly tilt: number | null;
  readonly pawPlace: number | null;
  readonly bow: BowRest | null;
  readonly arm: ArmRest | null;
}

function fromVertical(direction: Vector3): number {
  return MathUtils.radToDeg(direction.angleTo(new Vector3(0, 1, 0)));
}

function bowEnds(
  bow: readonly Vector3[],
  paw: Vector3,
): { readonly frog: Vector3; readonly tip: Vector3 } | null {
  const [first] = bow;
  if (!first) {
    return null;
  }
  let frog = first;
  let tip = first;
  let far = 0;
  for (const a of bow) {
    for (const b of bow) {
      const d = a.distanceToSquared(b);
      if (d > far) {
        far = d;
        frog = a;
        tip = b;
      }
    }
  }
  return tip.distanceTo(paw) < frog.distanceTo(paw) ? { frog: tip, tip: frog } : { frog, tip };
}

export function edgePoints(corners: readonly Vector3[]): Vector3[] {
  const seen = new Set<string>();
  const key = (p: Vector3): string => `${p.x.toFixed(5)} ${p.y.toFixed(5)} ${p.z.toFixed(5)}`;
  const points: Vector3[] = [];
  for (let t = 0; t + 2 < corners.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = corners[t + k];
      const b = corners[t + ((k + 1) % 3)];
      if (!a || !b) {
        continue;
      }
      const [ka, kb] = [key(a), key(b)].toSorted();
      const edge = `${ka}|${kb}`;
      if (seen.has(edge)) {
        continue;
      }
      seen.add(edge);
      const steps = Math.max(1, Math.ceil(a.distanceTo(b) / BOW_STEP));
      for (let s = 0; s < steps; s++) {
        points.push(new Vector3().lerpVectors(a, b, s / steps));
      }
    }
  }
  return points;
}

function skinGap(points: readonly Vector3[], skin: readonly Triangle[]): number {
  const near = new Vector3();
  let gap = Infinity;
  for (const p of points) {
    for (const t of skin) {
      gap = Math.min(gap, t.closestPointToPoint(p, near).distanceTo(p));
    }
  }
  return gap;
}

export function bowPoints(posed: PosedSkeleton): Vector3[] {
  const { bones } = posed.model.mesh;
  const bow = boneIndex('bow');
  const corners: Vector3[] = [];
  for (let c = 0; c + 2 < bones.length; c += 3) {
    if (bones[c] === bow) {
      for (let k = 0; k < 3; k++) {
        corners.push(new Vector3(...posedCorner(posed, c + k)));
      }
    }
  }
  return edgePoints(corners);
}

function heightAbove(points: readonly Vector3[], skin: readonly Triangle[]): number {
  const down = new Ray();
  const hit = new Vector3();
  let gap = Infinity;
  for (const p of points) {
    down.set(p, new Vector3(0, -1, 0));
    for (const t of skin) {
      if (down.intersectTriangle(t.a, t.b, t.c, false, hit)) {
        gap = Math.min(gap, p.y - hit.y);
      }
    }
  }
  return gap;
}

export function armSurface(posed: PosedSkeleton): ClosedSurface {
  const { triangles } = posedPart(posed, ARM_BONES);
  return closeSurface(triangles, openLoops(triangles));
}

function bowRest(
  posed: PosedSkeleton,
  corners: readonly Vector3[],
  body: ClosedSurface,
  frogSkin: readonly Triangle[],
): BowRest | null {
  const paw = posed.frames[boneIndex('handR')]?.position ?? new Vector3();
  const ends = bowEnds(corners, paw);
  if (!ends) {
    return null;
  }
  const axis = new Vector3().subVectors(ends.tip, ends.frog).normalize();
  const frogEnd = corners.filter((p) => p.clone().sub(ends.frog).dot(axis) < END_HEIGHT);
  const frogDepth = closedDepth(frogEnd, body).depth;
  const points = edgePoints(corners);
  return {
    tilt: fromVertical(axis),
    frogGap: frogDepth > 0 ? 0 : heightAbove(frogEnd, frogSkin),
    frogDepth,
    bodyDepth: closedDepth(points, body).depth,
    armDepth: closedDepth(points, armSurface(posed)).depth,
  };
}

function sectionPoints(triangles: readonly Triangle[], height: number): Vector3[] {
  const points: Vector3[] = [];
  for (const t of triangles) {
    const corners = [t.a, t.b, t.c];
    for (let k = 0; k < 3; k++) {
      const a = corners[k];
      const b = corners[(k + 1) % 3];
      if (!a || !b || a.y === b.y || (a.y - height) * (b.y - height) > 0) {
        continue;
      }
      points.push(new Vector3().lerpVectors(a, b, (height - a.y) / (b.y - a.y)));
    }
  }
  return points;
}

/**
 * The skin of a body gives the side of the trunk under the armpit a part of the weight of the upper
 * arm, so a raised arm drags that skin out. In a rest of the rabbit, the posed skin of the trunk
 * can reach 26 cm out from the middle at the height of the right elbow, and the trunk moved by its
 * main bones alone reaches 14 cm.
 */
function trunkTriangles(posed: PosedSkeleton): Triangle[] {
  const { positions, bones } = posed.model.mesh;
  const trunk = new Set(TRUNK_BONES.map(boneIndex));
  const triangles: Triangle[] = [];
  for (let c = 0; c + 2 < bones.length; c += 3) {
    const bone = BONE_NAMES[bones[c] ?? -1];
    if (!bone || !trunk.has(bones[c] ?? -1)) {
      continue;
    }
    const [a, b, d] = [0, 1, 2].map(
      (k) =>
        new Vector3(
          ...posedPoint(posed, bone, [
            positions[(c + k) * 3] ?? 0,
            positions[(c + k) * 3 + 1] ?? 0,
            positions[(c + k) * 3 + 2] ?? 0,
          ]),
        ),
    );
    if (a && b && d) {
      triangles.push(new Triangle(a, b, d));
    }
  }
  return triangles;
}

function armRest(posed: PosedSkeleton): ArmRest {
  const at = (bone: BoneName): Vector3 => {
    const frame = posed.frames[boneIndex(bone)];
    if (!frame) {
      throw new Error(`The bone "${bone}" has no frame.`);
    }
    return frame.position;
  };
  const shoulder = at('upperArmR');
  const elbow = at('forearmR');
  const cut = sectionPoints(trunkTriangles(posed), elbow.y);
  const back = cut.length > 0 ? elbow.z - Math.max(...cut.map((p) => p.z)) : Infinity;
  const out = cut.length > 0 ? elbow.x - Math.max(...cut.map((p) => p.x)) : Infinity;
  const upper = elbow.clone().sub(shoulder);
  return {
    rise: upper.y,
    back,
    out,
    upperArm: MathUtils.radToDeg(upper.angleTo(new Vector3(0, -1, 0))),
  };
}

/**
 * In the axes of the model (the player faces -z). A corner in the body gives the gap 0. The frog
 * end is each corner of the bow less than {@link END_HEIGHT} from the frog along the bow. With a
 * bow, the gap of the lower end is its height above the left side (-x) of the top of the lap
 * ({@link TOP_BONES}), and the gap of the frog end is its height above the right side (+x). With no
 * bow, the gap of the lower end is its distance to the nearest triangle of the skin of {@link
 * LAP_BONES}.
 */
function lapRest(posed: PosedSkeleton, body: ClosedSurface): LapRest | null {
  const { bones } = posed.model.mesh;
  const instrument = boneIndex('instrument');
  const bowBone = boneIndex('bow');
  const corner = (c: number): Vector3 => new Vector3(...posedCorner(posed, c));
  const held: Vector3[] = [];
  const bow: Vector3[] = [];
  for (let c = 0; c + 2 < bones.length; c += 3) {
    const bone = bones[c] ?? -1;
    if (bone === instrument) {
      held.push(corner(c), corner(c + 1), corner(c + 2));
    } else if (bone === bowBone) {
      bow.push(corner(c), corner(c + 1), corner(c + 2));
    }
  }
  if (held.length === 0) {
    return null;
  }
  const skinOf = (names: readonly BoneName[]): Triangle[] => {
    const wanted = new Set(names.map(boneIndex));
    const skin: Triangle[] = [];
    for (let c = 0; c + 2 < bones.length; c += 3) {
      if (wanted.has(bones[c] ?? -1)) {
        skin.push(new Triangle(corner(c), corner(c + 1), corner(c + 2)));
      }
    }
    return skin;
  };
  const top = bow.length > 0 ? skinOf(TOP_BONES) : [];
  const middle = new Vector3();
  const left = top.filter((t) => t.getMidpoint(middle).x < 0);
  const right = top.filter((t) => t.getMidpoint(middle).x > 0);

  const low = Math.min(...held.map((p) => p.y));
  const end = held.filter((p) => p.y < low + END_HEIGHT);
  const endDepth = closedDepth(end, body).depth;
  let endGap = 0;
  if (endDepth === 0) {
    endGap = bow.length > 0 ? heightAbove(end, left) : skinGap(end, skinOf(LAP_BONES));
  }

  const board = posed.model.instrument.targets.find((t) => t.kind === 'fingerboard');
  let tilt: number | null = null;
  let pawPlace: number | null = null;
  if (board) {
    const nut = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.from }));
    const boardEnd = new Vector3(...posedPiecePoint(posed, { bone: board.bone, at: board.to }));
    const axis = nut.sub(boardEnd).normalize();
    tilt = fromVertical(axis);
    const along = held.map((p) => p.dot(axis));
    const [lower, upper] = [Math.min(...along), Math.max(...along)];
    const palm = new Vector3(...posedPoint(posed, 'handL', posed.model.body.palmL));
    pawPlace = (palm.dot(axis) - lower) / (upper - lower);
  }

  return {
    endGap,
    endDepth,
    heldDepth: closedDepth(held, body).depth,
    tilt,
    pawPlace,
    bow: bowRest(posed, bow, body, right),
    arm: bow.length > 0 ? armRest(posed) : null,
  };
}

export interface LapWorst {
  readonly value: number;
  readonly sample: string;
}

export interface LapWorsts {
  readonly endGap: LapWorst;
  readonly endDepth: LapWorst;
  readonly heldDepth: LapWorst;
  readonly tilt: LapWorst | null;
  readonly pawPlace: LapWorst | null;
  readonly bowTilt: LapWorst | null;
  readonly frogGap: LapWorst | null;
  readonly frogDepth: LapWorst | null;
  readonly bowBody: LapWorst | null;
  readonly bowArms: LapWorst | null;
  readonly elbowRise: LapWorst | null;
  readonly elbowBack: LapWorst | null;
  readonly elbowOut: LapWorst | null;
  readonly upperArm: LapWorst | null;
}

/**
 * The body of the violin model ends at 0.6 of its length, and the hand place on the neck of the
 * model is at 0.675 (`VIOLIN` of `models/instruments/strings.ts`).
 */
export const PAW_PLACES = [0.45, 0.7] as const;

interface LapSample {
  readonly sample: string;
  readonly rest: LapRest;
}

export function lapWorsts(samples: readonly LapSample[]): LapWorsts | null {
  const largest = (
    value: (rest: LapRest) => number | null | undefined,
    score: (v: number) => number = (v) => v,
  ): LapWorst | null => {
    let worst: LapWorst | null = null;
    for (const { sample, rest } of samples) {
      const v = value(rest);
      if (v !== undefined && v !== null && (!worst || score(v) > score(worst.value))) {
        worst = { value: v, sample };
      }
    }
    return worst;
  };
  const endGap = largest((rest) => rest.endGap);
  const endDepth = largest((rest) => rest.endDepth);
  const heldDepth = largest((rest) => rest.heldDepth);
  if (!endGap || !endDepth || !heldDepth) {
    return null;
  }
  const middle = (PAW_PLACES[0] + PAW_PLACES[1]) / 2;
  return {
    endGap,
    endDepth,
    heldDepth,
    tilt: largest((rest) => rest.tilt),
    pawPlace: largest(
      (rest) => rest.pawPlace,
      (v) => Math.abs(v - middle),
    ),
    bowTilt: largest((rest) => rest.bow?.tilt),
    frogGap: largest((rest) => rest.bow?.frogGap),
    frogDepth: largest((rest) => rest.bow?.frogDepth),
    bowBody: largest((rest) => rest.bow?.bodyDepth),
    bowArms: largest((rest) => rest.bow?.armDepth),
    elbowRise: largest((rest) => rest.arm?.rise),
    elbowBack: largest((rest) => rest.arm?.back),
    elbowOut: largest((rest) => rest.arm?.out),
    upperArm: largest((rest) => rest.arm?.upperArm),
  };
}

export function probeLaps(
  role: RoleSource,
  demos: readonly DemoFile[],
  body: SweepObstacle,
): LapWorsts | null {
  const samples: LapSample[] = [];
  for (const demo of demos) {
    const scene = sceneOf(demo.bytes);
    const audible = allAudible(scene.score);
    const buffer = createScenePose(scene.plan);
    const start = -countInAt(scene.plan.beats, 0).lengthSec;
    const id = demo.id;
    for (const { index, model } of roleBodies(role, scene)) {
      const cast = index === null ? null : scene.layout.players[index]?.cast;
      if (index === null || !cast || cast.support === 'stand') {
        continue;
      }
      for (const wall of REST_WALLS) {
        const pose = poseAt(scene.plan, start, wall, NOT_STARTED, audible, buffer).players[index];
        if (!pose) {
          continue;
        }
        const posed = poseSkeleton(model, pose);
        const rest = lapRest(posed, body.surface(posed));
        if (rest) {
          samples.push({
            sample: `${id} player ${index} (${cast.species}, ${cast.support}) wall ${wall} s`,
            rest,
          });
        }
      }
    }
  }
  return lapWorsts(samples);
}

export const SCAN_WALL = 21.1;

export interface ScanSample {
  readonly sample: string;
  readonly scene: TestScene;
  readonly index: number;
  readonly model: PlayerModel;
  readonly species: SpeciesId;
  readonly wall: number;
  readonly audible: readonly SeatAudibility[];
  readonly buffer: ScenePoseBuffer;
}

export function scanSamples(
  role: RoleSource,
  demos: readonly DemoFile[],
  walls: readonly number[],
): ScanSample[] {
  const samples: ScanSample[] = [];
  for (const demo of demos) {
    const scene = sceneOf(demo.bytes);
    const seated = roleBodies(role, scene).find(
      (body) => body.index !== null && scene.layout.players[body.index]?.cast.support !== 'stand',
    );
    if (!seated || seated.index === null) {
      continue;
    }
    const cast = scene.layout.players[seated.index]?.cast;
    if (!cast) {
      continue;
    }
    const id = demo.id;
    const audible = allAudible(scene.score);
    const buffer = createScenePose(scene.plan);
    for (const wall of walls) {
      samples.push({
        sample: `${id} player ${seated.index} (${cast.species}, ${cast.support}) wall ${wall} s`,
        scene,
        index: seated.index,
        model: seated.model,
        species: cast.species,
        wall,
        audible,
        buffer,
      });
    }
  }
  return samples;
}

/**
 * Only the rig changes: the strokes of a bowed player and the track of a wind player keep the rig
 * of the old layer, and the rest pose before the first play does not read them.
 */
function rebuiltNote(
  note: NoteLayer,
  model: PlayerModel,
  species: SpeciesId,
  instrument: InstrumentId,
): NoteLayer {
  if (note.family === 'bowed' && isInFamily(instrument, ['bowed'])) {
    return { ...note, rig: bowedRig(model, instrument, holdOf(species, instrument)) };
  }
  if (
    (note.family === 'woodwind' || note.family === 'brass') &&
    isInFamily(instrument, ['woodwind', 'brass'])
  ) {
    return { ...note, rig: windRig(model, instrument, windHoldOf(species, instrument)) };
  }
  throw new Error(
    `The scan builds the rig of a bowed string or a wind instrument again, and the ${instrument} has the motion family ${note.family}.`,
  );
}

/** The scene keeps its layout, because no layout rule reads a hold. */
function rebuiltRig(
  plan: PosePlan,
  index: number,
  model: PlayerModel,
  species: SpeciesId,
): PosePlan {
  const player = plan.players[index];
  if (!player) {
    throw new Error(`The plan has no player ${index}.`);
  }
  const note = rebuiltNote(player.note, model, species, player.instrument);
  return {
    ...plan,
    players: plan.players.map((other, i) => (i === index ? { ...other, note } : other)),
  };
}

function bodyFolds(model: PlayerModel, pose: AnimalPose): SideSplit {
  const rig = model.bodyRig;
  const bodyPose = poseBodyBones(
    rig,
    model.skeleton,
    pose.rotations,
    bodyOffsets(pose),
    1,
    createBodyPose(),
  );
  const posed = skinBodyMesh(rig.mesh, bodyPose);
  return sideSplit(
    foldedFaces(rig.mesh, bodyPose.matrices, posed).map((f) => mainBone(rig.mesh, f)),
  );
}

interface ScanRest {
  readonly sample: string;
  readonly lap: LapRest | null;
  readonly folds: SideSplit;
  readonly held: number;
}

function instrumentDepth(posed: PosedSkeleton, body: ClosedSurface): number {
  const wanted = new Set(INSTRUMENT_PART.bones.map(boneIndex));
  const { bones } = posed.model.mesh;
  const corners: Vector3[] = [];
  for (let c = 0; c < bones.length; c++) {
    if (wanted.has(bones[c] ?? -1)) {
      corners.push(new Vector3(...posedCorner(posed, c)));
    }
  }
  return corners.length > 0 ? closedDepth(corners, body).depth : 0;
}

export function scanRest(sample: ScanSample, body: SweepObstacle): ScanRest {
  const { scene, index, model, species, wall } = sample;
  const plan = rebuiltRig(scene.plan, index, model, species);
  const start = -countInAt(plan.beats, 0).lengthSec;
  const pose = poseAt(plan, start, wall, NOT_STARTED, sample.audible, sample.buffer).players[index];
  if (!pose) {
    throw new Error(`The pose has no player ${index}.`);
  }
  const posed = poseSkeleton(model, pose);
  const surface = body.surface(posed);
  return {
    sample: sample.sample,
    lap: lapRest(posed, surface),
    folds: bodyFolds(model, pose),
    held: instrumentDepth(posed, surface),
  };
}

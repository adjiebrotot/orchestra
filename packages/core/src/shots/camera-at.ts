import { MathUtils } from 'three';

import type { Vec3 } from '../models/tuples.ts';
import { lastAtOrBefore } from '../pose/blend.ts';
import { smoothstep } from '../math.ts';
import type { Transport } from '../pose/types.ts';
import { SHOT_BEAM_OPACITY } from './beam-opacity.ts';
import { keyDistance, writeKeyPosition } from './camera-keys.ts';
import { CAMERA_DRIFT, turnTarget, writeDrift } from './drift.ts';
import { writeLookPoint } from './grammar.ts';
import { fitKeyToRoom, roomExcess, roomTop } from './room.ts';
import type { RoomKey, ShotRoom } from './room.ts';
import { writeShadowFit } from './shadow-fit.ts';
import { SHOT_LIGHT, SHOT_SPOT } from './shot-light.ts';
import { isCloseShot } from './types.ts';
import type { CameraPose, CameraPoseBuffer, CameraView, Shot, ShotKey, ShotPlan } from './types.ts';
import { FIELD_OF_VIEW, MATTE_GROW, defaultView, thirdShareOf, wideView } from './view.ts';

export function createCameraPose(): CameraPoseBuffer {
  return {
    position: [0, 0, 0],
    target: [0, 0, 0],
    fov: FIELD_OF_VIEW,
    beam: 1,
    close: false,
    light: 0,
    spot: 0,
    focusPull: 1,
    hero: null,
    heroFrom: null,
    heroShare: 1,
    detail: false,
    shadowFit: [0, 0, 0, 0],
    matteGrow: Number.POSITIVE_INFINITY,
  };
}

/**
 * The focus pull after a hard cut into a close shot (design 5.6): the focus starts behind the
 * subject and pulls onto it, as the focus puller of a film camera finds the subject after a cut.
 */
export const FOCUS_PULL = {
  /**
   * The focus distance at the cut, as a factor of the distance to the subject. The blur in front
   * of the focus has a limit (`LENS.maxNearBlur`), so the subject is only a little soft.
   */
  start: 1.3,
  /** In song seconds. */
  seconds: 0.7,
} as const;

/**
 * The establishing move of the opening shot (design 5.6). The film starts from black (2.5), so the
 * first camera can stand higher and farther than the default view of the first screen. The end key
 * of the opening does not change, so the shots after it do not change.
 */
export const ESTABLISH_MOVE = {
  /** The rise of the first camera above the elevation of the default view, in degrees. */
  riseDeg: 8,
  /** The distance of the first camera, as a factor of the distance of the default view. */
  pullBack: 1.2,
} as const;

const ESTABLISH_ITERATIONS = 20;

interface ScratchKey {
  azimuth: number;
  elevation: number;
  zoom: number;
  fov: number;
}

const scratchKey: ScratchKey = { azimuth: 0, elevation: 0, zoom: 1, fov: FIELD_OF_VIEW };

const establishKey: ScratchKey = { azimuth: 0, elevation: 0, zoom: 1, fov: FIELD_OF_VIEW };

const establishPoint: [number, number, number] = [0, 0, 0];

const establishLook: [number, number, number] = [0, 0, 0];

const blendStart: [number, number, number] = [0, 0, 0];

const blendLook: [number, number, number] = [0, 0, 0];

const driftTurn: [number, number] = [0, 0];

const roomKey: RoomKey = { azimuth: 0, elevation: 0, distance: 0 };

const TOP_SAMPLES = 32;

const topKey: ScratchKey = { azimuth: 0, elevation: 0, zoom: 1, fov: FIELD_OF_VIEW };

/**
 * Writes the key of a shot at the eased part `u` (from 0 to 1) of its move, and gives its distance
 * from the target, in meters (design 5.6).
 */
function writeMoveKey(
  plan: ShotPlan,
  shot: Shot,
  u: number,
  aspect: number,
  from: ShotKey,
  key: ScratchKey,
): number {
  const a: ShotKey = from;
  const b: ShotKey = shot.to;
  key.azimuth = a.azimuth + (b.azimuth - a.azimuth) * u;
  key.elevation = a.elevation + (b.elevation - a.elevation) * u;
  key.zoom = a.zoom + (b.zoom - a.zoom) * u;
  key.fov = a.fov + (b.fov - a.fov) * u;
  if (shot.kind === 'wide') {
    // The landscape and portrait rules (design 4.5). The larger zoom of the two keys is the zoom
    // of the variant.
    const variant = Math.max(shot.from.zoom, b.zoom);
    const wide = wideView(key.azimuth, key.elevation, key.zoom, variant, aspect);
    key.azimuth = wide.azimuth;
    key.elevation = wide.elevation;
    key.zoom = wide.zoom;
  }
  return keyDistance(plan.stageSide, shot.halfHeight, key, aspect);
}

/**
 * Gives the factor of the distance, from 0 to 1, that keeps the whole move of a shot under the top
 * of a room (design 5.6), such as under the chandeliers of the hall. The factor holds for the whole
 * move, so the path never bends at the top or turns back. A part between two samples can stand a
 * little higher, and the fit of the room takes it under the top along its line of sight.
 */
function topFactor(
  plan: ShotPlan,
  shot: Shot,
  aspect: number,
  from: ShotKey,
  room: ShotRoom,
): number {
  const rise = roomTop(room) - shot.target[1];
  if (!Number.isFinite(rise) || rise <= 0) {
    return 1;
  }

  let highest = 0;
  for (let i = 0; i <= TOP_SAMPLES; i++) {
    const distance = writeMoveKey(plan, shot, i / TOP_SAMPLES, aspect, from, topKey);
    highest = Math.max(highest, distance * Math.sin(topKey.elevation));
  }
  return highest > rise ? rise / highest : 1;
}

/**
 * Writes the camera position (`out`) and the point that it looks at (`look`) at the eased part `u`
 * (from 0 to 1) of a shot, and returns the vertical field of view, in degrees (design 5.6).
 * `thirdShare` is the share of the third line of the subject (`thirdShareOf()`): 0 puts it in the
 * middle of the width of a vertical frame.
 */
function writeShotCamera(
  plan: ShotPlan,
  shot: Shot,
  u: number,
  aspect: number,
  out: [number, number, number],
  look: [number, number, number],
  from: ShotKey = shot.from,
  room: ShotRoom | null = null,
  thirdShare = 1,
): number {
  const key = scratchKey;
  const distance = writeMoveKey(plan, shot, u, aspect, from, key);
  if (room) {
    const reach = distance * topFactor(plan, shot, aspect, from, room);
    fitKeyToRoom(room, shot.target, key.azimuth, key.elevation, reach, roomKey);
    writeKeyPosition(shot.target, roomKey.azimuth, key.elevation, roomKey.distance, out);
  } else {
    writeKeyPosition(shot.target, key.azimuth, key.elevation, distance, out);
  }
  writeLookPoint(out, shot.target, shot.composition, key.fov, aspect, look, thirdShare);
  return key.fov;
}

function writeEstablishKey(from: ShotKey, share: number): void {
  const key = establishKey;
  key.azimuth = from.azimuth;
  key.elevation = from.elevation + share * ESTABLISH_MOVE.riseDeg * MathUtils.DEG2RAD;
  key.zoom = from.zoom * (1 + share * (ESTABLISH_MOVE.pullBack - 1));
  key.fov = from.fov;
}

function establishInside(plan: ShotPlan, shot: Shot, aspect: number, room: ShotRoom): boolean {
  writeShotCamera(plan, shot, 0, aspect, establishPoint, establishLook, establishKey);
  return roomExcess(room, establishPoint) <= 0;
}

/**
 * Finds the largest share of {@link ESTABLISH_MOVE} at which the first camera stands inside
 * `room`, so the fit of the room does not bend the move or turn it back. The default view stands
 * inside the room, so a share of 0 fits.
 */
function establishFrom(plan: ShotPlan, shot: Shot, aspect: number, room: ShotRoom | null): ShotKey {
  writeEstablishKey(shot.from, 1);
  if (!room || establishInside(plan, shot, aspect, room)) {
    return establishKey;
  }

  let inside = 0;
  let outside = 1;
  for (let k = 0; k < ESTABLISH_ITERATIONS; k++) {
    const middle = (inside + outside) / 2;
    writeEstablishKey(shot.from, middle);
    if (establishInside(plan, shot, aspect, room)) {
      inside = middle;
    } else {
      outside = middle;
    }
  }
  writeEstablishKey(shot.from, inside);
  return establishKey;
}

function copyPoint(from: Vec3, out: [number, number, number]): void {
  out[0] = from[0];
  out[1] = from[1];
  out[2] = from[2];
}

function pullAt(sinceCut: number): number {
  if (sinceCut >= FOCUS_PULL.seconds) {
    return 1;
  }
  const pulled = smoothstep(Math.max(0, sinceCut) / FOCUS_PULL.seconds);
  return FOCUS_PULL.start + (1 - FOCUS_PULL.start) * pulled;
}

/**
 * Writes the camera of a detail insert (design 5.6). The main shot moves on under the insert, so
 * the cut back shows the main shot at its time, with no focus pull, as the camera of the main shot
 * kept its focus.
 */
function writeInsert(
  plan: ShotPlan,
  insert: Shot,
  time: number,
  view: CameraView,
  out: CameraPoseBuffer,
): CameraPose {
  const { aspect, still } = view;
  const span = insert.moveEndSec - insert.startSec;
  const sinceCut = time - insert.startSec;
  const u = still || span <= 0 ? 0 : smoothstep(sinceCut / span);
  const third = thirdShareOf(view.frameAspect ?? aspect);
  out.fov = writeShotCamera(
    plan,
    insert,
    u,
    aspect,
    out.position,
    out.target,
    insert.from,
    view.room,
    third,
  );
  out.beam = SHOT_BEAM_OPACITY.insert;
  out.light = SHOT_LIGHT.insert;
  out.spot = SHOT_SPOT.insert;
  out.close = true;
  out.focusPull = still ? 1 : pullAt(sinceCut);
  out.hero = insert.hero;
  out.heroFrom = insert.hero;
  out.heroShare = 1;
  out.detail = true;
  out.matteGrow = MATTE_GROW.insert;
  writeShadowFit(insert, null, out.shadowFit);
  if (!still) {
    writeDrift(time, CAMERA_DRIFT.shares.insert, driftTurn);
    turnTarget(out.position, out.target, driftTurn);
  }
  return out;
}

/**
 * Blends two growths of the open matte (`MATTE_GROW`) by their tangent shares. A full width is
 * infinite, so the blend works on the inverse: the share of the width that the frame can lose.
 *
 * @param from The growth at the weight 0.
 * @param to The growth at the weight 1.
 * @param w The weight, from 0 to 1.
 * @returns The growth between them.
 */
function blendGrow(from: number, to: number, w: number): number {
  const inverse = 1 / from + (1 / to - 1 / from) * w;
  return inverse <= 0 ? Number.POSITIVE_INFINITY : 1 / inverse;
}

/**
 * Calculates the camera of one frame from `songTime`, in seconds, and writes it into `out` (design
 * 5.6). Pure: the same plan, song time, transport, and view give the same camera, so a seek, a
 * pause, and a speed change are always correct. A vertical frame (`view.frameAspect`) puts the
 * subject of a close shot in the middle of its width, and the growth of the open matte comes from
 * the kind of the shot (`MATTE_GROW`), blended as the beam. The establishing move runs only when
 * the first shot is a wide shot, as a directed plan can start with a close shot.
 */
export function cameraAt(
  plan: ShotPlan,
  songTime: number,
  transport: Transport,
  view: CameraView,
  out: CameraPoseBuffer = createCameraPose(),
): CameraPose {
  const { aspect, still } = view;
  const time = transport.playing ? Math.max(songTime, transport.startSec) : songTime;
  const i = Math.max(0, lastAtOrBefore(plan.starts, time));
  const current = plan.shots[i];
  if (transport.changedAtWall === null || !current) {
    const first = defaultView(plan.stageSide, aspect, 1);
    copyPoint(first.position, out.position);
    copyPoint(first.target, out.target);
    out.fov = FIELD_OF_VIEW;
    out.beam = 1;
    out.close = false;
    out.light = 0;
    out.spot = 0;
    out.focusPull = 1;
    out.hero = null;
    out.heroFrom = null;
    out.heroShare = 1;
    out.detail = false;
    out.shadowFit[3] = 0;
    out.matteGrow = Number.POSITIVE_INFINITY;
    return out;
  }
  const insert = plan.inserts[lastAtOrBefore(plan.insertStarts, time)];
  if (insert && time < insert.endSec) {
    return writeInsert(plan, insert, time, view, out);
  }
  // The move of the first shot starts at the downbeat: its count-in holds the first camera.
  const moveStart = Math.max(current.startSec, 0);
  const span = current.moveEndSec - moveStart;
  const u = still || span <= 0 ? 0 : smoothstep((time - moveStart) / span);
  // The opening shot is the first shot, from `-Infinity` (design 5.6).
  const from =
    i === 0 && !still && current.kind === 'wide'
      ? establishFrom(plan, current, aspect, view.room ?? null)
      : current.from;
  const third = thirdShareOf(view.frameAspect ?? aspect);
  out.fov = writeShotCamera(
    plan,
    current,
    u,
    aspect,
    out.position,
    out.target,
    from,
    view.room,
    third,
  );
  out.beam = SHOT_BEAM_OPACITY[current.kind];
  out.light = SHOT_LIGHT[current.kind];
  out.spot = SHOT_SPOT[current.kind];
  // A blend joins two close shots, so the kind of the current shot holds for the blend.
  out.close = isCloseShot(current.kind);
  out.focusPull = 1;
  out.hero = current.hero;
  out.heroFrom = current.hero;
  out.heroShare = 1;
  out.detail = false;
  out.matteGrow = MATTE_GROW[current.kind];
  const previous = plan.shots[i - 1];
  const sinceCut = time - current.startSec;
  const share = CAMERA_DRIFT.shares[current.kind];
  if (still || !previous || current.blendSec <= 0 || sinceCut >= current.blendSec) {
    writeShadowFit(current, null, out.shadowFit);
    if (!still && previous && current.blendSec <= 0 && out.close) {
      out.focusPull = pullAt(sinceCut);
    }
    if (!still) {
      writeDrift(time, share, driftTurn);
      turnTarget(out.position, out.target, driftTurn);
    }
    return out;
  }
  writeShadowFit(current, previous, out.shadowFit);
  const w = smoothstep(sinceCut / current.blendSec);
  out.heroFrom = previous.hero;
  out.heroShare = w;
  const fov = writeShotCamera(
    plan,
    previous,
    1,
    aspect,
    blendStart,
    blendLook,
    previous.from,
    view.room,
    third,
  );
  for (let k = 0; k < 3; k++) {
    const p = blendStart[k] ?? 0;
    const t = blendLook[k] ?? 0;
    out.position[k] = p + ((out.position[k] ?? 0) - p) * w;
    out.target[k] = t + ((out.target[k] ?? 0) - t) * w;
  }
  out.fov = fov + (out.fov - fov) * w;
  const beam = SHOT_BEAM_OPACITY[previous.kind];
  out.beam = beam + (out.beam - beam) * w;
  const light = SHOT_LIGHT[previous.kind];
  out.light = light + (out.light - light) * w;
  const spot = SHOT_SPOT[previous.kind];
  out.spot = spot + (out.spot - spot) * w;
  out.matteGrow = blendGrow(MATTE_GROW[previous.kind], out.matteGrow, w);
  const before = CAMERA_DRIFT.shares[previous.kind];
  writeDrift(time, before + (share - before) * w, driftTurn);
  turnTarget(out.position, out.target, driftTurn);
  return out;
}

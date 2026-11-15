import type { SceneLayout } from '../models/layout.ts';
import type { Vec3 } from '../models/tuples.ts';
import type { PosePlan } from '../pose/plan.ts';
import { freeBeamOpacity } from '../shots/beam-opacity.ts';
import { freeShotLight } from '../shots/shot-light.ts';
import type { CameraPoseBuffer } from '../shots/types.ts';
import { FIELD_OF_VIEW, defaultView } from '../shots/view.ts';

/** The height of the point that the camera looks at above the feet of a seat, in meters. */
const SEAT_EYE_HEIGHT = 0.7;

/**
 * The camera of the play (design 2.9): behind and above the conductor, as over its shoulder, and
 * looking at the orchestra. The values are in meters from the podium center. The z axis points
 * from the orchestra to the audience.
 */
export const PLAY_CAMERA = {
  /** The camera on a wide screen. */
  wide: { height: 3.7, back: 5.1, lookHeight: -0.35, lookAhead: 2.4, fov: 44 },
  /** The camera on a phone in portrait: higher and wider, so that the lanes fit. */
  tall: { height: 3.8, back: 4.5, lookHeight: -0.7, lookAhead: 1.6, fov: 62 },
} as const;

/** The view of the game camera in one frame (design 2.9). */
export interface GameCameraView {
  /** `menu` shows the stage from the audience, `play` from behind the conductor. */
  readonly mode: 'menu' | 'play';
  readonly stageSide: number;
  /** The podium center of the layout. */
  readonly podium: Vec3;
  /** The width of the canvas, in CSS pixels. */
  readonly width: number;
  /** The height of the canvas, in CSS pixels. */
  readonly height: number;
  /** True for a narrow screen in portrait. */
  readonly tall: boolean;
  /** The middle of the players of the seat of the user, or `null` with no seat. */
  readonly seat: Vec3 | null;
  /** The share of the way from the middle of the view to the seat, from 0 to 1. */
  readonly focus: number;
  /** A factor of the distance to the point that the camera looks at. Less than 1 is closer. */
  readonly zoom: number;
  /** The angle of the sway around the point that the camera looks at, in radians. */
  readonly sway: number;
  /** The weight of the follow-spot on the point that the camera looks at, from 0 to 1. */
  readonly spot: number;
}

/**
 * Gives the middle of the players of a seat at the height of their eyes (design 2.9).
 *
 * @param layout The layout of the score.
 * @param plan The pose plan, which gives the seat of each player.
 * @param seatIndex The seat.
 * @returns The point, or `null` for a seat with no player.
 */
export function seatCenter(layout: SceneLayout, plan: PosePlan, seatIndex: number): Vec3 | null {
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const [i, player] of plan.players.entries()) {
    const place = layout.players[i];
    if (player.seatIndex !== seatIndex || !place) {
      continue;
    }
    x += place.position[0];
    y += place.position[1];
    z += place.position[2];
    count++;
  }
  if (count === 0) {
    return null;
  }
  return [x / count, y / count + SEAT_EYE_HEIGHT, z / count];
}

/**
 * Writes the camera of the game (design 2.9). The menu shows the default view of the stage, near
 * to the seat of the user. The play stands behind and above the conductor (`PLAY_CAMERA`). The
 * sway turns the camera around the point that it looks at, the zoom moves it closer, and the
 * focus moves that point toward the seat. The beam and the light follow the rules of Free mode
 * for the position.
 *
 * @param view The view of the frame.
 * @param out The camera, which the function writes.
 * @returns `out`.
 */
export function gameCamera(view: GameCameraView, out: CameraPoseBuffer): CameraPoseBuffer {
  let position: Vec3;
  let middle: Vec3;
  let fov: number;
  if (view.mode === 'menu') {
    const base = defaultView(view.stageSide, view.width, view.height);
    position = base.position;
    middle = base.target;
    fov = FIELD_OF_VIEW;
  } else {
    const [x, y, z] = view.podium;
    const camera = view.tall ? PLAY_CAMERA.tall : PLAY_CAMERA.wide;
    position = [x, y + camera.height, z + camera.back];
    middle = [x, y + camera.lookHeight, z - camera.lookAhead];
    fov = camera.fov;
  }
  const seat = view.seat ?? middle;
  const target: Vec3 = [
    middle[0] + (seat[0] - middle[0]) * view.focus,
    middle[1] + (seat[1] - middle[1]) * view.focus,
    middle[2] + (seat[2] - middle[2]) * view.focus,
  ];
  const dx = position[0] - middle[0];
  const dy = position[1] - middle[1];
  const dz = position[2] - middle[2];
  const cos = Math.cos(view.sway);
  const sin = Math.sin(view.sway);
  const scale = view.zoom;
  out.position[0] = target[0] + (dx * cos + dz * sin) * scale;
  out.position[1] = target[1] + dy * scale;
  out.position[2] = target[2] + (dz * cos - dx * sin) * scale;
  out.target[0] = target[0];
  out.target[1] = target[1];
  out.target[2] = target[2];
  out.fov = fov;
  const aspect = view.width / Math.max(1, view.height);
  out.beam = freeBeamOpacity(view.stageSide, aspect, out.position);
  out.light = freeShotLight(view.stageSide, aspect, out.position);
  out.spot = view.spot;
  out.close = false;
  out.hero = null;
  out.heroFrom = null;
  out.heroShare = 1;
  out.focusPull = 1;
  out.detail = false;
  out.shadowFit[3] = 0;
  return out;
}

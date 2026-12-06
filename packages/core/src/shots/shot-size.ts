import type { Vec3 } from '../models/tuples.ts';
import { FILM_GRAMMAR } from './grammar.ts';
import type { Subject } from './subjects.ts';
import { CINEMA_ASPECT } from './view.ts';

/** The size of the frame of one kind of close shot (design 5.6). */
export interface ShotSize {
  /**
   * The part of the width of the frame that the outline of the subject fills at the end of the
   * push-in, the closest moment of the move.
   */
  readonly share: number;
  /**
   * True if the outline stays inside the side edges of the frame, with its look room. False for a
   * sphere that the frame can cut, as the deep part of a side of the stage.
   */
  readonly inside: boolean;
  /**
   * The least distance from the camera to the target at the end of the push-in, in meters, or 0
   * for no floor. The frame then grows until the camera stands this far away, and the field of
   * view does not change.
   */
  readonly distance: number;
}

/**
 * The least distance from the camera of a solo shot, of the close conductor shot, or of the view
 * over the shoulder of the conductor to its target at the end of the push-in, in meters (design
 * 5.6). A concert film frames a player in its group. From this distance, a lens of 24° to 30°
 * shows the full body of the subject with its chair or its podium, its stand, and the players
 * around it. A fit to the subject alone put one animal across most of the frame height, and the
 * shot looked cramped.
 */
export const GROUP_DISTANCE = 6;

/**
 * The shot sizes of the close shots (design 5.6, `docs/reference/camera-technique.md`). The frame
 * of a close shot has the aspect 21:9, so it fits the width of its subject. A frame that fits the
 * height of the subject shows about 2.3 times its width, and a solo shot then showed about eight
 * players. A close shot of one animal shows too little of the orchestra and looks cramped, so the
 * closest frames stay wide: a solo, the close conductor shot, and the view over the shoulder are
 * long shots from at least {@link GROUP_DISTANCE}, and a section shot shows the stage around its
 * group. No close shot shows only a face, a paw, or an instrument.
 */
export const SHOT_SIZES = {
  /**
   * A long shot of one player with its neighbors, from the top of the head to about the feet. A
   * knee shot at 0.36 showed the head at a median of 0.45 of the frame height.
   * {@link GROUP_DISTANCE} then grows the frame further.
   */
  solo: { share: 0.22, inside: true, distance: GROUP_DISTANCE },
  /**
   * A group shot of the players of a section, or a two-shot of a small group. The section fills
   * less than half of the width, so the stage around it shows and its faces stay small.
   */
  section: { share: 0.42, inside: true, distance: 0 },
  /**
   * A group shot of the front half of one side of the stage (views 03 and 04 of `scene.png`). The
   * frame holds the sphere of the side across its width, and it cuts the deep part of the side.
   */
  side: { share: 1, inside: false, distance: 0 },
  /**
   * A shot of the conductor from behind (view 05 of `scene.png`). In view 05, the bear fills about
   * 0.35 of a 21:9 frame, and this frame is about 1.75 times larger to include the podium and the
   * players around it.
   */
  conductor: { share: 0.2, inside: true, distance: GROUP_DISTANCE },
  /**
   * The view over the shoulder of the conductor (view 02 of `scene.png`). The frame of the sphere
   * alone cut a player of the front row at the bottom edge, so `conductorBackSubject()` adds the
   * bear and the players, putting the camera about 9 to 14 m from the target.
   */
  conductorBack: { share: 0.6, inside: false, distance: GROUP_DISTANCE },
} as const satisfies Readonly<Record<string, ShotSize>>;

/** The margins of the frame of a close shot, as parts of half the width or half the height. */
export const FRAME_MARGINS = {
  side: 0.1,
  /**
   * The top of each head stays this far below the top edge, so the head is not cut. Long ears can
   * leave the frame (`HEAD_BONES` of `subjects.ts`).
   * The fit reads the head of the bind pose, and a playing pose can lift the head above it.
   */
  top: 0.1,
  /** The hands and the instrument stay this far above the bottom edge. */
  bottom: 0.1,
  /**
   * The depth of a point toward the camera counts up to this part of the distance of the camera,
   * so that a point near the camera does not make the frame infinite.
   */
  near: 0.7,
} as const;

/** The passes of the fit: one with no perspective, then each with the distance of the last pass. */
const FIT_PASSES = 3;

/**
 * The view offsets `[right, up, depth]` for each point, reused by {@link frameHalfHeight} to avoid
 * new objects. Each call writes the offsets that it reads, so the buffer holds no state.
 */
let offsets = new Float64Array(3 * 64);

/** The cosine and the sine of the azimuth, and the cosine and the sine of the elevation. */
type CameraTurn = readonly [cos: number, sin: number, ce: number, se: number];

/**
 * Writes the view offsets into {@link offsets} starting at the point index `at`. The depth is less
 * than 0 nearer to the camera.
 */
function writeOffsets(points: readonly Vec3[], target: Vec3, turn: CameraTurn, at: number): void {
  const [cos, sin, ce, se] = turn;
  for (const [i, p] of points.entries()) {
    const dx = p[0] - target[0];
    const dy = p[1] - target[1];
    const dz = p[2] - target[2];
    const toward = dx * sin + dz * cos;
    const k = 3 * (at + i);
    offsets[k] = dx * cos - dz * sin;
    offsets[k + 1] = dy * ce - toward * se;
    offsets[k + 2] = -(toward * ce + dy * se);
  }
}

function depthScale(depth: number, distance: number): number {
  if (!Number.isFinite(distance)) {
    return 1;
  }
  return distance / Math.max((1 - FRAME_MARGINS.near) * distance, distance + depth);
}

/**
 * Calculates half the height of the frame at the target, in meters, at the zoom 1 (design 5.6).
 * Each rule holds at `zoom`, the closest zoom of the move. `azimuth` and `elevation` are in
 * radians, `third` is -1, 0, or 1, and `fov` is in degrees.
 */
export function frameHalfHeight(
  subject: Subject,
  size: ShotSize,
  azimuth: number,
  elevation: number,
  third: number,
  fov: number,
  zoom: number,
): number {
  const margins = FRAME_MARGINS;
  const line = FILM_GRAMMAR.thirdLine;
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const { target, reach, eyes, outline, tops, lows } = subject;
  const turn: CameraTurn = [
    Math.cos(azimuth),
    Math.sin(azimuth),
    Math.cos(elevation),
    Math.sin(elevation),
  ];
  const eyeAt = outline.length;
  const topsEnd = eyeAt + 1 + tops.length;
  const lowsEnd = topsEnd + lows.length;
  if (offsets.length < 3 * lowsEnd) {
    offsets = new Float64Array(6 * lowsEnd);
  }
  writeOffsets(outline, target, turn, 0);
  if (eyes) {
    writeOffsets([eyes], target, turn, eyeAt);
  }
  writeOffsets(tops, target, turn, eyeAt + 1);
  writeOffsets(lows, target, turn, topsEnd);
  const up = (i: number): number => offsets[3 * i + 1] ?? 0;
  const depth = (i: number): number => offsets[3 * i + 2] ?? 0;
  // A subject with no eyes has its target in the middle of the frame. Then the rule of each top
  // and low point is linear: a point `u` above or below the target and `d` deeper than it stays
  // inside the margin `m` when `half × zoom ≥ u / (1 - m) - d × tanV`. The passes below come short
  // for a point far in front of the target, so the fit solves this rule at once.
  let centered = 0;
  if (!eyes) {
    for (let i = eyeAt + 1; i < topsEnd; i++) {
      centered = Math.max(centered, (up(i) / (1 - margins.top) - depth(i) * tanV) / zoom);
    }
    for (let i = topsEnd; i < lowsEnd; i++) {
      centered = Math.max(centered, (-up(i) / (1 - margins.bottom) - depth(i) * tanV) / zoom);
    }
  }
  const x0 = third * line;
  const room = 1 - margins.side;
  let half = 0;
  let distance = Infinity;
  for (let pass = 0; pass < FIT_PASSES; pass++) {
    const near = distance * zoom;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < eyeAt; i++) {
      const right = offsets[3 * i] ?? 0;
      const close = depthScale(depth(i), near);
      low = Math.min(low, (right - reach) * close);
      high = Math.max(high, (right + reach) * close);
    }
    // At the closest zoom, half the width of the frame at the target is `width × zoom`.
    let width = (high - low) / (2 * size.share * zoom);
    if (size.inside) {
      width = Math.max(width, high / ((room - x0) * zoom), -low / ((room + x0) * zoom));
    }

    let tall = centered;
    if (eyes) {
      const eyeUp = up(eyeAt) * depthScale(depth(eyeAt), near);
      for (let i = eyeAt + 1; i < topsEnd; i++) {
        const above = up(i) * depthScale(depth(i), near) - eyeUp;
        tall = Math.max(tall, above / ((1 - line - margins.top) * zoom));
      }
      for (let i = topsEnd; i < lowsEnd; i++) {
        const below = eyeUp - up(i) * depthScale(depth(i), near);
        tall = Math.max(tall, below / ((1 + line - margins.bottom) * zoom));
      }
    }
    // At the closest zoom, the camera stands `half × zoom / tanV` from the target.
    half = Math.max(tall, width / CINEMA_ASPECT, (size.distance * tanV) / zoom);
    distance = half / tanV;
  }
  return half;
}

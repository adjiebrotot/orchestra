import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { LENS, apertureAt, blurScale } from '@pawchestra/core/lens/focus.ts';
import { cameraAxes } from './camera-keys.ts';
import type { CameraAxes } from './camera-keys.ts';
import type { StageClearance } from './clearance.ts';

/** The head of a player or of the conductor on the stage, for the foreground test. */
export interface StageHead {
  /** The index of the player in `SceneLayout.players`, or `CONDUCTOR_OWNER`. */
  readonly owner: number;
  readonly center: Vec3;
  /** The radius of a sphere around the head, in meters. */
  readonly radius: number;
}

/** A part of a body: a group of near points, with a sphere that holds them. */
export interface BodyPart {
  /** The middle of the sphere. */
  readonly center: Vec3;
  /** The radius of the sphere, in meters. */
  readonly radius: number;
  /** The index of the first point of the part in {@link StageBody}.local, a third of its offset. */
  readonly start: number;
  /** The index of the point after the last point of the part. */
  readonly end: number;
}

/**
 * The body of an animal on the stage in the bind pose, for the distance floor and the foreground
 * body of a close shot.
 */
export interface StageBody {
  /** The index of the player in `SceneLayout.players`, or `CONDUCTOR_OWNER`. */
  readonly owner: number;
  /**
   * The points of the body with no instrument and no repeats, as x, y, z in the axes of the model,
   * in the order of the parts.
   */
  readonly local: Float64Array;
  /**
   * The points of {@link StageBody.local} in the stage axes. A part gets its points at its first
   * test ({@link placePart}), because each camera is far from most parts.
   */
  readonly points: Float64Array;
  /** 1 at the index of the first point of each part whose points are in `points`, else 0. */
  readonly placed: Uint8Array;
  /** The position of the model on the stage. */
  readonly position: Vec3;
  /** The cosine of the turn of the model around y (`facing`). */
  readonly cos: number;
  /** The sine of the turn of the model around y. */
  readonly sin: number;
  /** The middle of a sphere that holds the points. */
  readonly center: Vec3;
  /** The radius of the sphere, in meters. */
  readonly radius: number;
  /**
   * The parts of the body. A camera near a body is far from most of its parts, so most points
   * need no test.
   */
  readonly parts: readonly BodyPart[];
  /**
   * The 8 corners of a box under the animal that the foreground test counts with its body: the
   * podium of the conductor, or none. The bear stands on it, so the eye reads the two as one form.
   */
  readonly base: readonly Vec3[];
}

/**
 * The smallest distance from a close camera to each point of an animal body in its frame, in
 * meters (design 5.6). A close shot of one animal shows too little of the orchestra and looks
 * cramped. The floor holds for each animal in the frame: the subject, a neighbor, and a blurred head
 * or body of a dirty frame. At the floor, the head of a seated player fills less than half of the
 * height of a solo frame. A floor of 1.2 m gave solo and section frames in which a head filled
 * 0.7 of the frame height.
 */
export const ANIMAL_FLOOR = 2.2;

/**
 * The foreground rule of a close shot (design 5.6). Close shots showed large heads of other players
 * at the bottom edge and over the subject, and the piano case or a head of another player over a
 * large part of the frame (N1 to N3).
 */
const FOREGROUND = {
  /**
   * A head of another player is in the foreground when it is nearer to the camera than this part
   * of the distance of the focus of the subject. Then it shows at least 1.3 times larger.
   */
  nearShare: 0.75,
  /**
   * A head of another player that is nearer than this part of the distance of the focus must
   * also stay out of the middle of the frame, where the subject is.
   */
  coverShare: 0.95,
  /**
   * The middle of the subject in the frame, in the units of the view: half its width and half its
   * height around the target. The body and the instrument fill this part. A shot with a distance
   * floor shows the subject smaller, so the part becomes smaller by the same factor
   * (`MoveCameras.scale`).
   */
  middle: [0.4, 0.6],
  /**
   * A head nearer than `coverShare` with a larger radius on the screen must stay out of the frame,
   * also in a dirty frame. The unit is half the height of a landscape frame, and the geometric
   * mean of the half sides of a portrait frame, because the area of the frame sets how large a
   * head looks. A solo from `GROUP_DISTANCE` shows the head of its player with a median radius
   * of about 0.17.
   */
  edgeRadius: 0.24,
  /**
   * A head of another player at the depth of the subject or behind it (`coverShare`) with a
   * larger radius on the screen must also stay out of the frame. A neighbor at the depth of a
   * solo player shows its head about as large as the head of the subject, so it passes. The head
   * of an elephant beside the trombones of Beethoven 5 filled the frame height of a solo.
   */
  besideRadius: 0.3,
  /**
   * Such a head is out of the frame when its middle is more than this part of its radius outside
   * the frame edge. Then only a thin cap of it shows.
   */
  edgeOutside: 0.5,
  /**
   * The boxes of another object count as foreground when they are nearer to the camera than this
   * part of the depth of the focus. A neighbor of the subject stands at about the same depth, and
   * it does not count.
   */
  objectNear: 0.9,
  /**
   * The largest part of the frame that the foreground boxes of one other object cover: a player
   * with its instrument, the conductor with the podium, or a stand. The piano case covered 30% to
   * 45% of the shots of the first violins.
   */
  objectShare: 0.15,
  /** The cells on each side of the grid of the frame that measures the cover of an object. */
  cells: 20,
  /**
   * The largest part of the frame that the whole body of one other animal in front of the subject
   * covers ({@link foregroundBody}), on the grid of {@link FOREGROUND}.bodyGrid. A solo subject
   * covers a median of 0.040 of its frame, and one solo in four 0.048 or more. Thus no animal in
   * front looks larger than a usual subject, so the eye goes to the subject. The bear with its
   * podium covered 0.13 to 0.16 of the solos of the front row, and a fox at the edge in front of a
   * horn 0.073. The rule also holds in a dirty frame, because the lens leaves a near body almost
   * sharp.
   */
  bodyShare: 0.05,
  /**
   * The largest part of the outline of the subject that the body of one other animal in front of
   * it covers, on the grid of {@link FOREGROUND}.bodyGrid. The outlines come from the bodies in the
   * bind pose, and their row spans fill the gaps between the limbs. Thus a small part stays, for
   * the error of the outlines. A mouse in front of the legs of a monkey covered 0.25 of it.
   */
  subjectCover: 0.03,
  /**
   * The columns and the rows of the grid of the frame that measures the cover of a body. The cells
   * are square in the 21:9 frame of Cinematic mode, and a solo subject fills about 200 of them.
   */
  bodyGrid: [105, 45],
  /**
   * The dirty frame (`docs/reference/camera-technique.md`): a near head, or a near box of another
   * object, that the depth of field blurs can stand at one side edge of the frame, as the shoulder
   * of an over-the-shoulder shot. Its inner edge stays this far from its side edge, as a part of
   * the frame width: one fifth. The lens blurs a near point by at most `LENS.maxNearBlur`, so the
   * head stays almost sharp. With one third, the limit of a soft shoulder in a film, a sharp head
   * of another player took the eye from the subject.
   */
  dirtyShare: 0.2,
  /**
   * A point counts as blurred when the lens of design 4.5 gives it a blur disc in front of the
   * focus of at least this part of the image height: the near limit of the lens.
   */
  dirtyBlur: LENS.maxNearBlur,
} as const;

/**
 * Calculates the blur scale of the lens of a close frame (design 4.5): the blur disc at a depth
 * `d` in front of the focus is `scale × (focus / d - 1)`, as a part of the image height.
 *
 * @param camera The camera.
 * @param look The point that the camera looks at, which is in focus.
 * @param fov The vertical field of view, in degrees.
 * @param stageSide The stage side `S`, in meters.
 * @returns The scale.
 */
export function lensScale(camera: Vec3, look: Vec3, fov: number, stageSide: number): number {
  const focus = Math.hypot(look[0] - camera[0], look[1] - camera[1], look[2] - camera[2]);
  return blurScale(focus, fov, apertureAt(focus, stageSide));
}

/**
 * Tells if the depth of field blurs a point in front of the focus enough for a dirty frame.
 *
 * @param depth The view depth of the point, in meters.
 * @param focus The view depth of the focus, in meters.
 * @param lens The blur scale of {@link lensScale}, or 0 for no blur.
 * @returns True if the blur disc reaches {@link FOREGROUND}.dirtyBlur.
 */
function blurred(depth: number, focus: number, lens: number): boolean {
  return depth > 0 && lens * (focus / depth - 1) >= FOREGROUND.dirtyBlur;
}

/**
 * Tells if a head of another player stands in the foreground of a close camera (design 5.6):
 *
 * - a head nearer to the camera than 0.75 times the distance of the focus of the subject, with
 *   more than a thin cap of it in the frame,
 * - a head nearer than 0.95 times that distance, with a part of it over the subject, around the
 *   place of the target in the frame,
 * - a head nearer than 0.95 times that distance, with a radius on the screen larger than 0.24 of
 *   half the height of the frame (of the geometric mean of the half sides of a portrait frame),
 *   with more than a thin cap of it in the frame,
 * - a head farther than 0.95 times that distance, with a radius on the screen larger than 0.3 of
 *   half the height of the frame, with more than a thin cap of it in the frame.
 *
 * A head under the singers of a choir shot stands in front of the choir, and it covers no face
 * and no music folder: only the third rule applies to it. Its top on the screen is lower than
 * the chest of each singer of the subject (design 5.6).
 *
 * A near head that the depth of field blurs makes a dirty frame, as the shoulder of an
 * over-the-shoulder shot, and it does not count. It stays at one side edge, with its inner edge
 * in the outer fifth of the width, and all such heads stay at the same side. A head over the
 * subject and a large head always count, because the lens leaves a near head almost sharp.
 *
 * @param heads The heads of the players and of the conductor.
 * @param members The owners of the heads of the subject. Their heads do not count.
 * @param focus The point of the subject that sets the distance: the middle of the head of a
 *   solo player or of the conductor, or the target of a section.
 * @param camera The camera.
 * @param target The point that the camera looks at.
 * @param fov The vertical field of view, in degrees.
 * @param aspect The width of the frame divided by its height.
 * @param chests The chests of the singers of a choir shot, or none for the other subjects.
 * @param middle The place of the target of the subject in the frame, in the units of the view:
 *   the middle of the frame, or a third line of a composition (design 5.6).
 * @param lens The blur scale of the frame ({@link lensScale}), or 0 for a frame with no blur.
 * @param scale The factor of the part of the frame over the subject ({@link FOREGROUND}.middle):
 *   1, or less when a distance floor makes the frame larger than the fit of the subject. The
 *   subject then fills a smaller part of the frame.
 * @returns True if a head stands in the foreground.
 */
export function foregroundHead(
  heads: readonly StageHead[],
  members: readonly number[],
  focus: Vec3,
  camera: Vec3,
  target: Vec3,
  fov: number,
  aspect: number,
  chests: readonly Vec3[] = [],
  middle: readonly [number, number] = [0, 0],
  lens = 0,
  scale = 1,
): boolean {
  const a = cameraAxes(camera, target);
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  const floor = chests.length > 0 ? lowestOnScreen(chests, camera, a, tanV) : -Infinity;

  // The unit of the size of a head on the screen, at a depth of 1 m.
  const sizeTan = tanV * Math.min(1, Math.sqrt(aspect));
  const fx = focus[0] - camera[0];
  const fy = focus[1] - camera[1];
  const fz = focus[2] - camera[2];
  const subjectDistance2 = fx * fx + fy * fy + fz * fz;
  // The squares of the distances, so that a head behind the limit costs no square root.
  const cover2 = FOREGROUND.coverShare * FOREGROUND.coverShare * subjectDistance2;
  const near2 = FOREGROUND.nearShare * FOREGROUND.nearShare * subjectDistance2;
  const middleX = FOREGROUND.middle[0] * scale;
  const middleY = FOREGROUND.middle[1] * scale;
  const outside = FOREGROUND.edgeOutside;
  const focusDepth = Math.hypot(
    target[0] - camera[0],
    target[1] - camera[1],
    target[2] - camera[2],
  );
  const edge = 1 - 2 * FOREGROUND.dirtyShare;
  let dirtySide = 0;
  for (const head of heads) {
    const dx = head.center[0] - camera[0];
    const dy = head.center[1] - camera[1];
    const dz = head.center[2] - camera[2];
    const distance2 = dx * dx + dy * dy + dz * dz;
    const depth = dx * a.fx + dy * a.fy + dz * a.fz;
    if (depth <= 0 || members.includes(head.owner)) {
      continue;
    }
    // A head at the depth of the subject or behind it counts only when it is very large.
    if (distance2 >= cover2 && head.radius / (depth * sizeTan) <= FOREGROUND.besideRadius) {
      continue;
    }
    // The middle of the head in the units of the view, and the radius of the head.
    const right = (dx * a.rx + dz * a.rz) / (depth * tanH);
    const x = Math.abs(right);
    const up = (dx * a.ux + dy * a.uy + dz * a.uz) / (depth * tanV);
    const y = Math.abs(up);
    const radiusX = head.radius / (depth * tanH);
    const radiusY = head.radius / (depth * tanV);
    const under = up + radiusY < floor;
    const overX = Math.abs(right - middle[0]) - radiusX < middleX;
    if (!under && overX && Math.abs(up - middle[1]) - radiusY < middleY) {
      return true;
    }
    const near = !under && distance2 < near2;
    const large = head.radius / (depth * sizeTan) > FOREGROUND.edgeRadius;
    if ((!near && !large) || x - outside * radiusX >= 1 || y - outside * radiusY >= 1) {
      continue;
    }
    // A blurred head that is not large, in the outer fifth of one side edge, makes a dirty frame.
    const side = Math.sign(right);
    if (!large && blurred(depth, focusDepth, lens) && x - radiusX >= edge && dirtySide !== -side) {
      dirtySide = side;
      continue;
    }
    return true;
  }
  return false;
}

/**
 * Finds the lowest point on the screen of a camera.
 *
 * @param points The points, in front of the camera.
 * @param camera The camera.
 * @param a The axes of the camera.
 * @param tanV Half the height of the frame at a depth of 1 m.
 * @returns The lowest y of the points, in the units of the view.
 */
function lowestOnScreen(
  points: readonly Vec3[],
  camera: Vec3,
  a: CameraAxes,
  tanV: number,
): number {
  let lowest = Infinity;
  for (const [px, py, pz] of points) {
    const dx = px - camera[0];
    const dy = py - camera[1];
    const dz = pz - camera[2];
    const depth = Math.max(dx * a.fx + dy * a.fy + dz * a.fz, 1e-6);
    lowest = Math.min(lowest, (dx * a.ux + dy * a.uy + dz * a.uz) / (depth * tanV));
  }

  return lowest;
}

/** The cells of the grid of the frame: the number of the last object that covers each one. */
const cellStamps = new Int32Array(FOREGROUND.cells * FOREGROUND.cells);

/**
 * The number of the object of the last cover test. Each test of an object takes a new number, so a
 * cell with an older number is free. The grid starts again before the number passes the range of
 * the grid, so a result never depends on the earlier tests.
 */
let stamp = 0;

/** The x and the y of the 8 corners of a box on the screen. */
const corners = new Float64Array(16);

/** The depth of the near plane of the cover test, in meters. */
const NEAR_DEPTH = 0.1;

/**
 * Tells if one other object covers more than 15% of the frame of a close camera with its
 * foreground boxes (design 5.6). The objects are the players
 * with their instruments, the conductor with the podium, and the stands. The subject players and
 * the risers do not count. A box counts when its middle is nearer to the camera than 0.9 of the
 * depth of the focus. The test marks the cells of a grid of 20 × 20 over the frame that the
 * screen rectangle of each box covers, and counts the cells of each object. A box that the depth
 * of field blurs, with its screen rectangle in the outer fifth of one side edge, makes a dirty
 * frame and does not count, as a head of {@link foregroundHead}.
 *
 * @param clearance The obstacles of the stage.
 * @param members The owners of the subject players. Their boxes do not count.
 * @param focus The point of the subject that sets the depth.
 * @param camera The camera.
 * @param target The point that the camera looks at.
 * @param fov The vertical field of view, in degrees.
 * @param aspect The width of the frame divided by its height.
 * @param lens The blur scale of the frame ({@link lensScale}), or 0 for a frame with no blur.
 * @returns True if an object covers too much of the frame.
 */
export function foregroundObject(
  clearance: StageClearance,
  members: readonly number[],
  focus: Vec3,
  camera: Vec3,
  target: Vec3,
  fov: number,
  aspect: number,
  lens = 0,
): boolean {
  const a = cameraAxes(camera, target);
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  const [cx, cy, cz] = camera;
  const limit =
    FOREGROUND.objectNear *
    ((focus[0] - cx) * a.fx + (focus[1] - cy) * a.fy + (focus[2] - cz) * a.fz);
  const n = FOREGROUND.cells;
  const most = FOREGROUND.objectShare * n * n;
  const focusDepth = Math.hypot(target[0] - cx, target[1] - cy, target[2] - cz);
  const edge = 1 - 2 * FOREGROUND.dirtyShare;
  for (const obstacle of clearance.obstacles) {
    if (obstacle.kind === 'risers' || members.includes(obstacle.owner)) {
      continue;
    }
    // The sphere around the obstacle: a part of it must be in front of the depth limit and in
    // the frame.
    const midY = (obstacle.minY + obstacle.maxY) / 2;
    const reach = Math.hypot(obstacle.radius, (obstacle.maxY - obstacle.minY) / 2);
    const ox = obstacle.x - cx;
    const oy = midY - cy;
    const oz = obstacle.z - cz;
    const depth = ox * a.fx + oy * a.fy + oz * a.fz;
    if (depth - reach > limit || depth + reach <= 0) {
      continue;
    }
    const side = Math.abs(ox * a.rx + oz * a.rz);
    const up = Math.abs(ox * a.ux + oy * a.uy + oz * a.uz);
    const far = Math.max(depth, 0) + reach;
    if (side - reach > far * tanH || up - reach > far * tanV) {
      continue;
    }
    if (stamp === 2 ** 31 - 1) {
      cellStamps.fill(0);
      stamp = 0;
    }
    stamp++;
    let covered = 0;
    for (const box of obstacle.boxes) {
      const bx = box.x - cx;
      const by = (box.minY + box.maxY) / 2 - cy;
      const bz = box.z - cz;
      const boxDepth = bx * a.fx + by * a.fy + bz * a.fz;
      if (boxDepth > limit) {
        continue;
      }
      let ahead = false;
      for (let c = 0; c < 8; c++) {
        const lx = c & 1 ? box.halfX : -box.halfX;
        const lz = c & 2 ? box.halfZ : -box.halfZ;
        const px = bx + lx * box.cos + lz * box.sin;
        const py = (c & 4 ? box.maxY : box.minY) - cy;
        const pz = bz - lx * box.sin + lz * box.cos;
        const d = px * a.fx + py * a.fy + pz * a.fz;
        ahead ||= d > 0;
        // A corner behind the camera counts at the near plane, so the box covers more.
        const dd = Math.max(d, NEAR_DEPTH);
        corners[2 * c] = (px * a.rx + pz * a.rz) / (dd * tanH);
        corners[2 * c + 1] = (px * a.ux + py * a.uy + pz * a.uz) / (dd * tanV);
      }
      if (!ahead) {
        continue;
      }
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let c = 0; c < 16; c += 2) {
        const x = corners[c] ?? 0;
        const y = corners[c + 1] ?? 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      if ((x1 <= -edge || x0 >= edge) && blurred(boxDepth, focusDepth, lens)) {
        continue;
      }
      // The cells with the middle in the rectangle: the middle of cell i is -1 + (2i + 1) / n.
      const i0 = Math.max(0, Math.ceil(((x0 + 1) * n) / 2 - 0.5));
      const i1 = Math.min(n - 1, Math.floor(((x1 + 1) * n) / 2 - 0.5));
      const j0 = Math.max(0, Math.ceil(((y0 + 1) * n) / 2 - 0.5));
      const j1 = Math.min(n - 1, Math.floor(((y1 + 1) * n) / 2 - 0.5));
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const cell = i * n + j;
          if (cellStamps[cell] !== stamp) {
            cellStamps[cell] = stamp;
            covered++;
          }
        }
      }
      if (covered > most) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Writes the points of a part of a body in the stage axes, at the first test of the part: a turn
 * around y, then the position of the model.
 *
 * @param body The body.
 * @param part The part.
 */
function placePart(body: StageBody, part: BodyPart): void {
  if (body.placed[part.start] === 1) {
    return;
  }
  const { local, points, cos, sin } = body;
  const [px, py, pz] = body.position;
  for (let i = part.start * 3; i < part.end * 3; i += 3) {
    const x = local[i] ?? 0;
    const z = local[i + 2] ?? 0;
    points[i] = px + x * cos + z * sin;
    points[i + 1] = py + (local[i + 1] ?? 0);
    points[i + 2] = pz - x * sin + z * cos;
  }
  body.placed[part.start] = 1;
}

/** The first column of the points of a body in each row of the grid of the frame. */
const rowStarts = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The last column of the points of a body in each row of the grid of the frame, or -1. */
const rowEnds = new Int32Array(FOREGROUND.bodyGrid[1]);

/**
 * The points of a body outside each side edge of the frame in each row: bit 1 for the left edge,
 * bit 2 for the right edge.
 */
const rowEdges = new Uint8Array(FOREGROUND.bodyGrid[1]);

/** The first column of the outline of the subject in each row of the grid of the frame. */
const subjectStarts = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The last column of the outline of the subject in each row of the grid of the frame, or -1. */
const subjectEnds = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The first column of the bound of a body ({@link addBounds}) in each row of the grid. */
const boundStarts = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The last column of the bound of a body in each row of the grid, or -1. */
const boundEnds = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The first column of the bound of the subject bodies in each row of the grid. */
const subjectBoundStarts = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The last column of the bound of the subject bodies in each row of the grid, or -1. */
const subjectBoundEnds = new Int32Array(FOREGROUND.bodyGrid[1]);

/** The frame of a camera for the row spans of a body. */
interface SpanView {
  /** The camera. */
  readonly camera: Vec3;
  /** The axes of the camera. */
  readonly axes: CameraAxes;
  /** Half the width of the frame at a depth of 1 m. */
  readonly tanH: number;
  /** Half the height of the frame at a depth of 1 m. */
  readonly tanV: number;
}

/**
 * Tells if a sphere has a part in front of a camera and inside its frame.
 *
 * @param view The frame.
 * @param center The middle of the sphere.
 * @param radius The radius of the sphere.
 * @returns True if a part of the sphere can be in the frame.
 */
function sphereInView(view: SpanView, center: Vec3, radius: number): boolean {
  const { axes: a, camera } = view;
  const dx = center[0] - camera[0];
  const dy = center[1] - camera[1];
  const dz = center[2] - camera[2];
  const depth = dx * a.fx + dy * a.fy + dz * a.fz;
  if (depth + radius <= 0) {
    return false;
  }
  const far = Math.max(depth, 0) + radius;
  return (
    Math.abs(dx * a.rx + dz * a.rz) - radius <= far * view.tanH &&
    Math.abs(dx * a.ux + dy * a.uy + dz * a.uz) - radius <= far * view.tanV
  );
}

/**
 * Adds the points of a body in a frame to row spans on the grid of {@link FOREGROUND}.bodyGrid:
 * the first and the last column of the points in each row. A row with points beyond a side edge
 * of the frame reaches that edge. The box under the body ({@link StageBody}.base) adds the screen
 * rectangle of its corners.
 *
 * @param body The body.
 * @param view The frame.
 * @param starts The first column of each row, or the column count for an empty row.
 * @param ends The last column of each row, or -1 for an empty row.
 */
function addSpans(body: StageBody, view: SpanView, starts: Int32Array, ends: Int32Array): void {
  const [columns, rows] = FOREGROUND.bodyGrid;
  const { axes: a, camera, tanH, tanV } = view;
  const [cx, cy, cz] = camera;
  rowEdges.fill(0);
  const p = body.points;
  for (const part of body.parts) {
    if (!sphereInView(view, part.center, part.radius)) {
      continue;
    }
    placePart(body, part);
    for (let i = part.start * 3; i < part.end * 3; i += 3) {
      const dx = (p[i] ?? 0) - cx;
      const dy = (p[i + 1] ?? 0) - cy;
      const dz = (p[i + 2] ?? 0) - cz;
      const depth = dx * a.fx + dy * a.fy + dz * a.fz;
      if (depth <= NEAR_DEPTH) {
        continue;
      }
      const y = (dx * a.ux + dy * a.uy + dz * a.uz) / (depth * tanV);
      if (Math.abs(y) >= 1) {
        continue;
      }
      const x = (dx * a.rx + dz * a.rz) / (depth * tanH);
      const row = Math.floor(((y + 1) * rows) / 2);
      if (Math.abs(x) >= 1) {
        rowEdges[row] = (rowEdges[row] ?? 0) | (x < 0 ? 1 : 2);
        continue;
      }
      const column = Math.floor(((x + 1) * columns) / 2);
      starts[row] = Math.min(starts[row] ?? columns, column);
      ends[row] = Math.max(ends[row] ?? -1, column);
    }
  }
  for (let row = 0; row < rows; row++) {
    const edges = rowEdges[row] ?? 0;
    if ((ends[row] ?? -1) < 0 && edges !== 3) {
      continue;
    }
    if (edges & 1) {
      starts[row] = 0;
    }
    if (edges & 2) {
      ends[row] = columns - 1;
    }
  }
  if (body.base.length > 0) {
    addBox(body.base, view, starts, ends);
  }
}

/**
 * Adds the screen rectangle of the corners of a box to row spans on the grid of
 * {@link FOREGROUND}.bodyGrid. A corner behind the camera counts at the near plane, so the box
 * covers more.
 *
 * @param box The corners of the box.
 * @param view The frame.
 * @param starts The first column of each row, or the column count for an empty row.
 * @param ends The last column of each row, or -1 for an empty row.
 */
function addBox(box: readonly Vec3[], view: SpanView, starts: Int32Array, ends: Int32Array): void {
  const [columns, rows] = FOREGROUND.bodyGrid;
  const { axes: a, camera, tanH, tanV } = view;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let ahead = false;
  for (const corner of box) {
    const dx = corner[0] - camera[0];
    const dy = corner[1] - camera[1];
    const dz = corner[2] - camera[2];
    const depth = dx * a.fx + dy * a.fy + dz * a.fz;
    ahead ||= depth > 0;
    const d = Math.max(depth, NEAR_DEPTH);
    const x = (dx * a.rx + dz * a.rz) / (d * tanH);
    const y = (dx * a.ux + dy * a.uy + dz * a.uz) / (d * tanV);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  if (!ahead || x1 <= -1 || x0 >= 1 || y1 <= -1 || y0 >= 1) {
    return;
  }
  const first = Math.max(0, Math.floor(((x0 + 1) * columns) / 2));
  const last = Math.min(columns - 1, Math.floor(((x1 + 1) * columns) / 2));
  const low = Math.max(0, Math.floor(((y0 + 1) * rows) / 2));
  const high = Math.min(rows - 1, Math.floor(((y1 + 1) * rows) / 2));
  for (let row = low; row <= high; row++) {
    starts[row] = Math.min(starts[row] ?? columns, first);
    ends[row] = Math.max(ends[row] ?? -1, last);
  }
}

/**
 * Adds a bound of the row spans of a body ({@link addSpans}) to row spans: the screen rectangle of
 * the sphere of each part in the frame, and the rectangle of the base. A part beyond a side edge
 * adds the edge column. The bound holds each cell of the spans, so a body whose bound passes the
 * tests of {@link foregroundBody} passes them with its points too, and needs no test of its points.
 *
 * @param body The body.
 * @param view The frame.
 * @param starts The first column of each row, or the column count for an empty row.
 * @param ends The last column of each row, or -1 for an empty row.
 * @returns False if a part or a corner of the base is too near to the camera for a bound.
 */
function addBounds(body: StageBody, view: SpanView, starts: Int32Array, ends: Int32Array): boolean {
  const [columns, rows] = FOREGROUND.bodyGrid;
  const { axes: a, camera, tanH, tanV } = view;
  for (const { center, radius: r } of body.parts) {
    if (!sphereInView(view, center, r)) {
      continue;
    }
    const dx = center[0] - camera[0];
    const dy = center[1] - camera[1];
    const dz = center[2] - camera[2];
    const depth = dx * a.fx + dy * a.fy + dz * a.fz;
    const near = depth - r;
    if (near <= NEAR_DEPTH) {
      return false;
    }
    const far = depth + r;
    const across = dx * a.rx + dz * a.rz;
    const up = dx * a.ux + dy * a.uy + dz * a.uz;
    // A ratio has its extremes over a box of its two terms at the corners of the box.
    const y0 = Math.min((up - r) / near, (up - r) / far) / tanV;
    const y1 = Math.max((up + r) / near, (up + r) / far) / tanV;
    if (y1 <= -1 || y0 >= 1) {
      continue;
    }
    const x0 = Math.min((across - r) / near, (across - r) / far) / tanH;
    const x1 = Math.max((across + r) / near, (across + r) / far) / tanH;
    const first = Math.min(columns - 1, Math.max(0, Math.floor(((x0 + 1) * columns) / 2)));
    const last = Math.min(columns - 1, Math.max(0, Math.floor(((x1 + 1) * columns) / 2)));
    const low = Math.max(0, Math.floor(((y0 + 1) * rows) / 2));
    const high = Math.min(rows - 1, Math.floor(((y1 + 1) * rows) / 2));
    for (let row = low; row <= high; row++) {
      starts[row] = Math.min(starts[row] ?? columns, first);
      ends[row] = Math.max(ends[row] ?? -1, last);
    }
  }
  for (const corner of body.base) {
    const depth =
      (corner[0] - camera[0]) * a.fx +
      (corner[1] - camera[1]) * a.fy +
      (corner[2] - camera[2]) * a.fz;
    if (depth <= NEAR_DEPTH) {
      return false;
    }
  }
  if (body.base.length > 0) {
    addBox(body.base, view, starts, ends);
  }
  return true;
}

/**
 * Counts the cells of row spans.
 *
 * @param starts The first column of each row.
 * @param ends The last column of each row, or -1 for an empty row.
 * @returns The number of cells.
 */
function spanCells(starts: Int32Array, ends: Int32Array): number {
  let cells = 0;
  for (const [row, end] of ends.entries()) {
    if (end >= 0) {
      cells += end - (starts[row] ?? 0) + 1;
    }
  }
  return cells;
}

/**
 * Counts the cells that two sets of row spans share.
 *
 * @param starts The first column of each row of the first spans.
 * @param ends The last column of each row of the first spans, or -1 for an empty row.
 * @param otherStarts The first column of each row of the other spans.
 * @param otherEnds The last column of each row of the other spans, or -1 for an empty row.
 * @returns The number of cells.
 */
function spanOverlap(
  starts: Int32Array,
  ends: Int32Array,
  otherStarts: Int32Array,
  otherEnds: Int32Array,
): number {
  let cells = 0;
  for (const [row, end] of ends.entries()) {
    const otherEnd = otherEnds[row] ?? -1;
    if (end < 0 || otherEnd < 0) {
      continue;
    }
    const first = Math.max(starts[row] ?? 0, otherStarts[row] ?? 0);
    const last = Math.min(end, otherEnd);
    cells += Math.max(0, last - first + 1);
  }
  return cells;
}

/**
 * Tells if the body of another animal in front of the subject is too large in the frame of a
 * close camera, or covers the subject (design 5.6). An animal is in front when the middle of its
 * body is nearer to the camera than the focus. Then its whole body counts, with its base, such as
 * the podium under the bear, because the eye reads a large near animal as the subject. A neighbor
 * at about the depth of the subject covers about as much of the frame as the subject, so it
 * passes when it does not cover the subject.
 *
 * Each row of the grid of {@link FOREGROUND}.bodyGrid counts the cells from the first to the last
 * column of the points of the body, and a row with points beyond a side edge reaches that edge.
 * The body fails when it covers more than {@link FOREGROUND}.bodyShare of the frame, or more than
 * {@link FOREGROUND}.subjectCover of the outline of the subject bodies. The rule also holds in a
 * dirty frame, because the lens leaves a near body almost sharp.
 *
 * @param bodies The bodies of the players and of the conductor.
 * @param members The owners of the subject players. Their bodies make the outline of the subject.
 * @param focus The point of the subject that sets the depth.
 * @param camera The camera.
 * @param target The point that the camera looks at.
 * @param fov The vertical field of view, in degrees.
 * @param aspect The width of the frame divided by its height.
 * @returns True if a body in front of the subject is too large or covers it.
 */
export function foregroundBody(
  bodies: readonly StageBody[],
  members: readonly number[],
  focus: Vec3,
  camera: Vec3,
  target: Vec3,
  fov: number,
  aspect: number,
): boolean {
  const a = cameraAxes(camera, target);
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const view: SpanView = { camera, axes: a, tanH: tanV * aspect, tanV };
  const [cx, cy, cz] = camera;
  const focusDepth = (focus[0] - cx) * a.fx + (focus[1] - cy) * a.fy + (focus[2] - cz) * a.fz;
  const [columns, rows] = FOREGROUND.bodyGrid;
  const most = FOREGROUND.bodyShare * columns * rows;
  // The bound of the subject comes at the first body in front of it, and its outline at the first
  // body that needs it. A subject with no bound gets no shortcut.
  let subjectBound: boolean | null = null;
  let subjectCells = -1;
  for (const body of bodies) {
    if (members.includes(body.owner)) {
      continue;
    }
    const [bx, by, bz] = body.center;
    const middle = (bx - cx) * a.fx + (by - cy) * a.fy + (bz - cz) * a.fz;
    if (
      middle >= focusDepth ||
      (body.base.length === 0 && !sphereInView(view, body.center, body.radius))
    ) {
      continue;
    }
    if (subjectBound === null) {
      subjectBoundStarts.fill(columns);
      subjectBoundEnds.fill(-1);
      subjectBound = true;
      for (const member of bodies) {
        if (members.includes(member.owner)) {
          subjectBound &&= addBounds(member, view, subjectBoundStarts, subjectBoundEnds);
        }
      }
    }
    // Most bodies in front are small and stand beside the subject: their bound passes.
    boundStarts.fill(columns);
    boundEnds.fill(-1);
    if (
      subjectBound &&
      addBounds(body, view, boundStarts, boundEnds) &&
      spanCells(boundStarts, boundEnds) <= most &&
      spanOverlap(boundStarts, boundEnds, subjectBoundStarts, subjectBoundEnds) === 0
    ) {
      continue;
    }
    rowStarts.fill(columns);
    rowEnds.fill(-1);
    addSpans(body, view, rowStarts, rowEnds);
    const covered = spanCells(rowStarts, rowEnds);
    if (covered === 0) {
      continue;
    }
    if (covered > most) {
      return true;
    }
    if (
      subjectBound &&
      spanOverlap(rowStarts, rowEnds, subjectBoundStarts, subjectBoundEnds) === 0
    ) {
      continue;
    }
    if (subjectCells < 0) {
      subjectStarts.fill(columns);
      subjectEnds.fill(-1);
      for (const member of bodies) {
        if (members.includes(member.owner)) {
          addSpans(member, view, subjectStarts, subjectEnds);
        }
      }
      subjectCells = spanCells(subjectStarts, subjectEnds);
    }
    const overlap = spanOverlap(rowStarts, rowEnds, subjectStarts, subjectEnds);
    if (subjectCells > 0 && overlap > FOREGROUND.subjectCover * subjectCells) {
      return true;
    }
  }
  return false;
}

/**
 * Tells if a point of an animal body in the frame of a camera is nearer to the camera than
 * {@link ANIMAL_FLOOR} (design 5.6). A body or a part whose sphere is farther than the floor needs
 * no test of its points.
 *
 * @param bodies The bodies of the players and of the conductor.
 * @param camera The camera.
 * @param target The point that the camera looks at.
 * @param fov The vertical field of view, in degrees.
 * @param aspect The width of the frame divided by its height.
 * @returns True if an animal in the frame is too near.
 */
export function animalTooNear(
  bodies: readonly StageBody[],
  camera: Vec3,
  target: Vec3,
  fov: number,
  aspect: number,
): boolean {
  const [cx, cy, cz] = camera;
  const floor = ANIMAL_FLOOR;
  const floor2 = floor * floor;
  let a: CameraAxes | null = null;
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  for (const body of bodies) {
    const reach = floor + body.radius;
    const bx = body.center[0] - cx;
    const by = body.center[1] - cy;
    const bz = body.center[2] - cz;
    if (bx * bx + by * by + bz * bz >= reach * reach) {
      continue;
    }
    const p = body.points;
    for (const part of body.parts) {
      const r = part.radius;
      const px = part.center[0] - cx;
      const py = part.center[1] - cy;
      const pz = part.center[2] - cz;
      if (px * px + py * py + pz * pz >= (floor + r) ** 2) {
        continue;
      }
      a ??= cameraAxes(camera, target);
      // The sphere of the part is behind the camera, or outside a side plane of the frame: the
      // distance to the plane through the camera is (offset - depth × tan) / √(1 + tan²).
      const partDepth = px * a.fx + py * a.fy + pz * a.fz;
      const side = Math.abs(px * a.rx + pz * a.rz) - partDepth * tanH;
      const up = Math.abs(px * a.ux + py * a.uy + pz * a.uz) - partDepth * tanV;
      if (
        partDepth <= -r ||
        side > r * Math.sqrt(1 + tanH * tanH) ||
        up > r * Math.sqrt(1 + tanV * tanV)
      ) {
        continue;
      }
      placePart(body, part);
      for (let i = part.start * 3; i < part.end * 3; i += 3) {
        const dx = (p[i] ?? 0) - cx;
        const dy = (p[i + 1] ?? 0) - cy;
        const dz = (p[i + 2] ?? 0) - cz;
        if (dx * dx + dy * dy + dz * dz >= floor2) {
          continue;
        }
        const depth = dx * a.fx + dy * a.fy + dz * a.fz;
        if (
          depth > 0 &&
          Math.abs(dx * a.rx + dz * a.rz) <= depth * tanH &&
          Math.abs(dx * a.ux + dy * a.uy + dz * a.uz) <= depth * tanV
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Tells if a point is in the frame of a camera.
 *
 * @param point The point.
 * @param camera The camera.
 * @param target The point that the camera looks at.
 * @param fov The vertical field of view, in degrees.
 * @param aspect The width of the frame divided by its height.
 * @returns True if the point is in front of the camera and inside the frame.
 */
export function inFrame(
  point: Vec3,
  camera: Vec3,
  target: Vec3,
  fov: number,
  aspect: number,
): boolean {
  const a = cameraAxes(camera, target);
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  const dx = point[0] - camera[0];
  const dy = point[1] - camera[1];
  const dz = point[2] - camera[2];
  const depth = dx * a.fx + dy * a.fy + dz * a.fz;
  if (depth <= 0) {
    return false;
  }
  const x = Math.abs(dx * a.rx + dz * a.rz) / (depth * tanH);
  const y = Math.abs(dx * a.ux + dy * a.uy + dz * a.uz) / (depth * tanV);
  return x <= 1 && y <= 1;
}

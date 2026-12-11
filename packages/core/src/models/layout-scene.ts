import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';
import type { Score } from '../score/types.ts';
import { ROW_GEOMETRY, SOLOIST } from '../seating/geometry.ts';
import { AUDIENCE_FACING, planSeating } from '../seating/plan.ts';
import { DEFAULT_SEATING_ROWS } from '../seating/rows.ts';
import type { SeatingRows } from '../seating/rows.ts';
import type { SeatArea, SeatingForm } from '../seating/types.ts';
import { castScore, CONDUCTOR } from './cast.ts';
import type { PlayerCast, PlayingSection } from './cast.ts';
import { centeredBox } from './bounds.ts';
import {
  boxCorners,
  footprintOf,
  obstacleOf,
  obstaclesTouch,
  placeFootprint,
  playerFootprint,
  reachOn,
  standFootprint,
} from './footprint.ts';
import type { Footprint, Obstacle, PlacedBox } from './footprint.ts';
import { FIRST_ROW_RADIUS, SEATED_ARC, STAND_DISTANCE, seatAt } from './layout.ts';
import type { ConductorPlace, PlayerPlace, RiserLevel, SceneLayout, StandPlace } from './layout.ts';
import { orchestraOf } from './orchestra.ts';
import type { Vec3 } from './tuples.ts';
import { ModelCache } from './model-cache.ts';
import type { PlayerModel } from './player.ts';
import { RISER, riserStair, standDeskHeight } from './props.ts';
import { boneIndex } from './rig.ts';
import { CONDUCTOR_STAND, PODIUM_FROM_FRONT, PODIUM_SIZE, keepsStageMargin } from './stage.ts';
import { pieceBounds } from './instruments/piece.ts';
import {
  CONDUCTOR_SIGHT,
  attachSightMesh,
  audienceShare,
  eyesOf,
  hidersOf,
  sightCost,
  sightNear,
  sightOf,
  sightTargets,
} from './sight.ts';
import type { SightBlockers, SightResult, SightTargets } from './sight.ts';

export { DEFAULT_SEATING_ROWS, MAX_SEATING_ROWS, ROW_SECTIONS } from '../seating/rows.ts';
export type { RowSection, SeatingRows } from '../seating/rows.ts';

/** In meters (design 4.5). */
const SINGER_ARC = 0.6;

/** In meters (design 3.8, 4.5). */
const VOCAL_SOLOIST_ARC = 1.2;

/** Design 4.5. */
export const ROW_STEP = ROW_GEOMETRY.rowStep;

/** Design 4.5. */
const HALF_SPAN = ROW_GEOMETRY.halfSpan;

/** The smallest gap between two footprints, in meters. */
export const FOOTPRINT_GAP = 0.05;

/**
 * The gap between a piano case and a player behind it, in meters (design 4.5). A footprint is the
 * bind pose, and a player behind the case reaches toward it in play.
 */
const PIANO_REACH_GAP = 0.15;

/**
 * The reserved band for back string desks so they can slide along the arc after the spread (design
 * 4.5).
 */
const BACK_DESK_BAND = {
  /** In meters above the stage top. */
  height: 1.2,
  /** In meters. */
  lip: 0.05,
} as const;

/** In meters. */
const CLEAR_STEP = 0.02;

/** In meters (design 4.5). */
const CHAIR_ROOM = 0.5;
const EDGE_MARGIN = 0.3;

/** In meters (design 4.5). */
export const SMALLEST_STAGE = 5;

/** Relative to the podium center, in meters (design 4.5). */
const PIANO_CENTER = [-2.0, 0.8] as const;

/** Faces +x toward the conductor (design 4.5). */
const PIANIST_FACING = -Math.PI / 2;

/**
 * Turns a keyboard in a row a quarter turn left so the case lies along the row (design 4.5). A
 * case facing the podium would push its row far back.
 */
const KEYBOARD_TURN = Math.PI / 2;

/** Relative to the podium center (design 4.5). */
export const SOLOIST_PLACE = SOLOIST.place;

export const SOLOIST_FACING = SOLOIST.facing;

/** Design 4.2, 4.5, in meters and radians. */
export const CHAMBER = {
  radius: FIRST_ROW_RADIUS,
  halfSpan: ROW_GEOMETRY.chamberHalfSpan,
  /** Distance from the middle of the piano case toward its tail for a recital partner. */
  crook: 0.45,
  /** Turn of a recital partner from the audience toward the pianist. */
  turn: (25 * Math.PI) / 180,
} as const;

const RISER_BOX_ANGLE = (5 * Math.PI) / 180;

type StandUse = 'shared' | 'own' | 'none';

/** Design 4.5. */
const STAND_USE = {
  violin: 'shared',
  viola: 'shared',
  cello: 'shared',
  contrabass: 'shared',
  harp: 'none',
  piano: 'none',
  flute: 'own',
  oboe: 'own',
  clarinet: 'own',
  bassoon: 'own',
  horn: 'own',
  trumpet: 'own',
  trombone: 'own',
  tuba: 'own',
  timpani: 'none',
  percussion: 'none',
  choir: 'none',
} as const satisfies Readonly<Record<PlayingSection, StandUse>>;

interface Member {
  readonly index: number;
  readonly cast: PlayerCast;
  readonly model: PlayerModel;
  /** Already rotated by {@link turn}. */
  readonly footprint: Footprint;
  /** In radians from the row facing. */
  readonly turn: number;
  /** In meters. */
  readonly arc: number;
  readonly stand: StandUse;
  /** The lower eye height above the floor, in meters. */
  readonly eye: number;
  /** The midpoint of the two eyes in model axes, in the bind pose (design 4.5). */
  readonly sight: Vec3;
  /** In meters. */
  readonly standDistance: number;
  readonly violin: boolean;
  /** Keeps the continuo harpsichord fixed at 0° in its row (design 4.2). */
  readonly centered: boolean;
}

interface Placed<T> {
  readonly place: T;
  readonly obstacle: Obstacle;
}

type PlacedPlayer = Placed<PlayerPlace> & { readonly index: number };

/** `owner` is the player index for an own stand, or -1 for a shared stand. */
type PlacedStand = Placed<StandPlace> & { readonly owner: number };

interface RowPlacement {
  readonly players: readonly PlacedPlayer[];
  readonly stands: readonly PlacedStand[];
}

const CENTER: Vec3 = [0, 0, 0];

function playerObstacle(
  cast: PlayerCast,
  footprint: Footprint,
  position: Vec3,
  facing: number,
): Obstacle {
  const { species, instrument, seatIndex, player } = cast;
  return obstacleOf(
    `${species} ${instrument} (seat ${seatIndex}, player ${player})`,
    placeFootprint(footprint, position, facing),
  );
}

function placeAt(member: Member, position: Vec3, facing: number, boxFacing = facing): PlacedPlayer {
  const obstacle = playerObstacle(member.cast, member.footprint, position, boxFacing);
  attachSightMesh(obstacle, member.model, position, facing);
  return {
    index: member.index,
    place: { position, facing, cast: member.cast },
    obstacle,
  };
}

function placePlayer(member: Member, angle: number, radius: number, height = 0): PlacedPlayer {
  const spot = seatAt(CENTER, angle, radius);
  const position: Vec3 = [spot.position[0], height, spot.position[2]];
  return placeAt(member, position, spot.facing + member.turn, spot.facing);
}

function placeStand(
  angle: number,
  distance: number,
  owner: number,
  readers: readonly Member[],
  height = 0,
): PlacedStand {
  const spot = seatAt(CENTER, angle, distance);
  const position: Vec3 = [spot.position[0], height, spot.position[2]];
  const deskHeight = standDeskHeight(readers.map((reader) => reader.eye));
  return {
    owner,
    place: {
      position,
      facing: spot.facing,
      deskHeight,
      readers: readers.map((reader) => reader.index),
    },
    obstacle: obstacleOf(
      `stand at ${((angle * 180) / Math.PI).toFixed(1)}°`,
      placeFootprint(standFootprint(deskHeight), position, spot.facing),
    ),
  };
}

function ownStandDistance(footprint: Footprint, deskHeight: number): number {
  const player = obstacleOf('player', placeFootprint(footprint, CENTER, 0));
  const desk = standFootprint(deskHeight);
  let distance = STAND_DISTANCE;
  for (;;) {
    const stand = obstacleOf('stand', placeFootprint(desk, [0, 0, -distance], 0));
    if (!obstaclesTouch(player, stand, FOOTPRINT_GAP)) {
      return distance;
    }
    distance += CLEAR_STEP;
  }
}

function sharesWith(member: Member, next: Member | undefined): boolean {
  return (
    member.stand === 'shared' &&
    member.cast.player % 2 === 0 &&
    next?.cast.seatIndex === member.cast.seatIndex
  );
}

function standsAlone(member: Member, next: Member | undefined): boolean {
  return member.stand === 'shared' && member.cast.player % 2 === 0 && !sharesWith(member, next);
}

/** Gives the smallest clear arc between two adjacent players in a row, in meters (design 4.5). */
function* spacingSteps(left: Member, right: Member, radius: number): Steps<number> {
  // Players face the podium, so the left neighbor is on the +x side of a player.
  let arc = Math.max(
    (left.arc + right.arc) / 2,
    -left.footprint.bounds.min[0] + right.footprint.bounds.max[0] + FOOTPRINT_GAP,
  );
  for (;;) {
    const angle = arc / radius;
    const a = placePlayer(left, 0, radius);
    const b = placePlayer(right, angle, radius);
    const stands: PlacedStand[] = [];
    if (left.stand === 'own') {
      stands.push(placeStand(0, radius - left.standDistance, left.index, [left]));
    }
    if (right.stand === 'own') {
      stands.push(placeStand(angle, radius - right.standDistance, right.index, [right]));
    }
    if (sharesWith(left, right)) {
      stands.push(placeStand(angle / 2, radius - STAND_DISTANCE, -1, [left, right]));
    } else if (standsAlone(left, right)) {
      const alone = (yield* aloneStandArcSteps(left, radius)) / radius;
      stands.push(placeStand(alone, radius - STAND_DISTANCE, left.index, [left]));
    }
    // Without the next desk stand here, the second violin and viola stands in a string quartet
    // collide.
    const next =
      right.stand === 'shared' && right.cast.player % 2 === 0 && !sharesWith(left, right)
        ? [
            placeStand(
              angle + (yield* aloneStandArcSteps(right, radius)) / radius,
              radius - STAND_DISTANCE,
              -1,
              [right],
            ),
          ]
        : [];
    const clear =
      !obstaclesTouch(a.obstacle, b.obstacle, FOOTPRINT_GAP) &&
      stands.every(
        (stand) =>
          (stand.owner === left.index ||
            !obstaclesTouch(stand.obstacle, a.obstacle, FOOTPRINT_GAP)) &&
          (stand.owner === right.index ||
            !obstaclesTouch(stand.obstacle, b.obstacle, FOOTPRINT_GAP)),
      ) &&
      stands.every((stand, i) =>
        [...stands.slice(i + 1), ...next].every(
          (other) => !obstaclesTouch(stand.obstacle, other.obstacle, FOOTPRINT_GAP),
        ),
      );
    if (clear) {
      return arc;
    }
    arc += CLEAR_STEP;
    yield;
  }
}

const aloneStandArcs = new WeakMap<Member, Map<number, number>>();

/** Gives the arc from an unpaired string player to its stand, in meters (design 7.2). */
function* aloneStandArcSteps(member: Member, radius: number): Steps<number> {
  const known = aloneStandArcs.get(member)?.get(radius);
  if (known !== undefined) {
    return known;
  }
  const partner: Member = {
    ...member,
    cast: { ...member.cast, player: member.cast.player + 1 },
  };
  const arc = (yield* spacingSteps(member, partner, radius)) / 2;
  const arcs = aloneStandArcs.get(member) ?? new Map<number, number>();
  arcs.set(radius, arc);
  aloneStandArcs.set(member, arcs);
  return arc;
}

function leftEnd(member: Member): number {
  return Math.max(member.arc / 2, member.footprint.bounds.max[0] + FOOTPRINT_GAP / 2);
}

function rightEnd(member: Member): number {
  return Math.max(member.arc / 2, -member.footprint.bounds.min[0] + FOOTPRINT_GAP / 2);
}

interface Arrangement {
  readonly at: readonly number[];
  /** The arc position of 0°. */
  readonly zero: number;
  /** The smallest radius that keeps the row within its span. */
  readonly radius: number;
}

/**
 * Places a row on its arc (design 4.5, 7.2). Split rows put 0° between violins and other strings.
 */
function* arrangeSteps(
  members: readonly Member[],
  split: boolean,
  radius: number,
  halfSpan = HALF_SPAN,
): Steps<Arrangement> {
  const at: number[] = [];
  for (const [i, member] of members.entries()) {
    const previous = members[i - 1];
    at.push(previous ? (at[i - 1] ?? 0) + (yield* spacingSteps(previous, member, radius)) : 0);
  }
  const first = members[0];
  const last = members.at(-1);
  const from = first ? -leftEnd(first) : 0;
  const to = last ? (at.at(-1) ?? 0) + rightEnd(last) : 0;
  const centered = members.findIndex((m) => m.centered);
  if (!split && centered >= 0) {
    const zero = at[centered] ?? 0;
    return { at, zero, radius: Math.max(zero - from, to - zero) / halfSpan };
  }
  if (!split) {
    return { at, zero: (from + to) / 2, radius: (to - from) / (2 * halfSpan) };
  }
  const lastViolin = members.findLastIndex((m) => m.violin);
  let zero = from;
  if (lastViolin === members.length - 1) {
    zero = to;
  } else if (lastViolin >= 0) {
    zero = ((at[lastViolin] ?? 0) + (at[lastViolin + 1] ?? 0)) / 2;
  }
  return { at, zero, radius: Math.max(zero - from, to - zero) / halfSpan };
}

function rowAngles(arrangement: Arrangement, radius: number): number[] {
  return arrangement.at.map((s) => (s - arrangement.zero) / radius);
}

function placeRow(
  members: readonly Member[],
  angles: readonly number[],
  radius: number,
  heights: readonly number[] = [],
): RowPlacement {
  const players = members.map((member, i) =>
    placePlayer(member, angles[i] ?? 0, radius, heights[i] ?? 0),
  );
  const stands: PlacedStand[] = [];
  members.forEach((member, i) => {
    const angle = angles[i] ?? 0;
    const next = members[i + 1];
    const height = heights[i] ?? 0;
    if (member.stand === 'own') {
      stands.push(placeStand(angle, radius - member.standDistance, member.index, [member], height));
    } else if (next && sharesWith(member, next)) {
      const middle = (angle + (angles[i + 1] ?? angle)) / 2;
      stands.push(placeStand(middle, radius - STAND_DISTANCE, -1, [member, next], height));
    } else if (standsAlone(member, next)) {
      const arc = runAll(aloneStandArcSteps(member, radius));
      stands.push(
        placeStand(angle + arc / radius, radius - STAND_DISTANCE, member.index, [member], height),
      );
    }
  });
  return { players, stands };
}

interface FittedRow {
  readonly members: readonly Member[];
  readonly row: number;
  /** The string desk row index from 0, or `null` for a row behind the strings. */
  readonly desk: number | null;
  readonly split: boolean;
  readonly radius: number;
  readonly angles: readonly number[];
  readonly placement: RowPlacement;
  /** Reserved arc band for back string desks ({@link backDeskBand}), or `null`. */
  readonly band: ArcBlock | null;
}

function obstaclesOfRow(row: RowPlacement): Obstacle[] {
  return [...row.players, ...row.stands].map((p) => p.obstacle);
}

function touchesAny(fresh: readonly Obstacle[], placed: readonly Obstacle[]): boolean {
  return fresh.some((a) => placed.some((b) => obstaclesTouch(a, b, FOOTPRINT_GAP)));
}

interface RowClearance {
  readonly placed: readonly Obstacle[];
  readonly pianosInFront: readonly Obstacle[];
  readonly playersBehind: readonly Obstacle[];
}

function pianosOfRow(row: RowPlacement): Obstacle[] {
  return row.players.filter((p) => p.place.cast.instrument === 'piano').map((p) => p.obstacle);
}

function rowClear(row: RowPlacement, clearance: RowClearance): boolean {
  const players = row.players.map((p) => p.obstacle);
  return (
    !touchesAny(obstaclesOfRow(row), clearance.placed) &&
    !players.some((a) =>
      clearance.pianosInFront.some((b) => obstaclesTouch(a, b, PIANO_REACH_GAP)),
    ) &&
    !pianosOfRow(row).some((a) =>
      clearance.playersBehind.some((b) => obstaclesTouch(a, b, PIANO_REACH_GAP)),
    )
  );
}

/**
 * Places a row at the smallest radius that stays within its span and clear of items in front
 * (design 4.5).
 */
function* fitRowSteps(
  members: readonly Member[],
  row: number,
  desk: number | null,
  smallest: number,
  clearance: RowClearance,
): Steps<FittedRow> {
  const split = desk !== null;
  let radius = smallest;
  for (;;) {
    yield;
    const arrangement = yield* arrangeSteps(members, split, radius);
    if (arrangement.radius > radius) {
      radius = Math.max(arrangement.radius, radius + CLEAR_STEP);
      continue;
    }
    const angles = rowAngles(arrangement, radius);
    const placement = placeRow(members, angles, radius);
    const band = desk !== null && desk > 0 ? backDeskBand(placement) : null;
    if (
      rowClear(placement, clearance) &&
      (!band || !touchesAny([arcBlockObstacle(band, CENTER)], clearance.placed))
    ) {
      return { members, row, desk, split, radius, angles, placement, band };
    }
    radius += CLEAR_STEP;
  }
}

interface RowExtent {
  readonly inner: number;
  readonly outer: number;
  readonly from: number;
  readonly to: number;
}

function rowExtent(row: RowPlacement): RowExtent {
  let inner = Infinity;
  let outer = 0;
  let from = Infinity;
  let to = -Infinity;
  for (const b of obstaclesOfRow(row).flatMap((o) => o.boxes)) {
    for (const [x, z] of boxCorners(b)) {
      const r = Math.hypot(x, z);
      const angle = Math.atan2(x, -z);
      inner = Math.min(inner, r);
      outer = Math.max(outer, r);
      from = Math.min(from, angle);
      to = Math.max(to, angle);
    }
  }
  return { inner, outer, from, to };
}

/**
 * Gives the reserved arc band of a back string desk row so it can move along its arc after the
 * spread (design 4.5).
 */
function backDeskBand(row: RowPlacement): ArcBlock {
  const { inner, outer } = rowExtent(row);
  const end = SPREAD_LIMITS.maxAngle + (CHAIR_ROOM + BACK_DESK_BAND.lip) / inner;
  return {
    inner: inner - BACK_DESK_BAND.lip,
    outer,
    height: BACK_DESK_BAND.height,
    from: -end,
    to: end,
  };
}

/** Divides singers evenly across riser levels, giving extra singers to the lower levels. */
export function divideSingers(count: number, levels: number): number[] {
  return Array.from(
    { length: levels },
    (_, k) => Math.floor(count / levels) + (k < count % levels ? 1 : 0),
  );
}

function riserObstacle(level: RiserLevel, podium: Vec3): Obstacle {
  const parts = Math.max(1, Math.ceil((2 * level.halfAngle) / RISER_BOX_ANGLE));
  const step = (2 * level.halfAngle) / parts;
  const outer = level.radius + RISER.depth / 2;
  const size: Vec3 = [
    2 * outer * Math.sin(step / 2),
    level.height,
    RISER.depth + outer * (1 - Math.cos(step / 2)),
  ];
  const box = footprintOf([centeredBox([0, level.height / 2, 0], size)]);
  const boxes = Array.from({ length: parts }, (_, i) => {
    const spot = seatAt(podium, -level.halfAngle + (i + 0.5) * step, level.radius);
    return placeFootprint(box, spot.position, spot.facing);
  }).flat();
  const name = `riser level ${level.level}`;
  if (level.level > 0) {
    return obstacleOf(name, boxes);
  }

  const stair = riserStair(level);
  const band = { inner: stair.inner, outer: stair.outer };
  const stairs = stair.steps
    .flatMap(({ from, to, top }): ArcBlock[] => [
      { ...band, height: top, from, to },
      { ...band, height: top, from: -to, to: -from },
    ])
    .flatMap((block) => arcBlockObstacle(block, podium).boxes);
  return obstacleOf(name, [...boxes, ...stairs]);
}

interface ArcBlock {
  readonly inner: number;
  readonly outer: number;
  readonly height: number;
  /** In radians; 0 points to the back and negative is left. */
  readonly from: number;
  readonly to: number;
}

function arcBlockObstacle(block: ArcBlock, podium: Vec3): Obstacle {
  const parts = Math.max(1, Math.ceil((block.to - block.from) / RISER_BOX_ANGLE));
  const step = (block.to - block.from) / parts;
  const front = block.inner * Math.cos(step / 2);
  const size: Vec3 = [2 * block.outer * Math.sin(step / 2), block.height, block.outer - front];
  const box = footprintOf([centeredBox([0, block.height / 2, 0], size)]);
  const boxes = Array.from({ length: parts }, (_, i) => {
    const spot = seatAt(podium, block.from + (i + 0.5) * step, (front + block.outer) / 2);
    return placeFootprint(box, spot.position, spot.facing);
  }).flat();
  return obstacleOf('arc block', boxes);
}

interface ChoirPlacement {
  readonly singers: readonly PlacedPlayer[];
  readonly risers: readonly RiserLevel[];
  readonly obstacles: readonly Obstacle[];
}

/** Places the choir and any vocal soloists on risers behind the orchestra (design 3.8, 4.5). */
function fitChoir(
  members: readonly Member[],
  levels: number,
  smallest: number,
  placed: readonly Obstacle[],
  soloists: readonly Member[],
): ChoirPlacement {
  const groups: Member[][] = soloists.length > 0 ? [[...soloists]] : [];
  let next = 0;
  for (const count of divideSingers(members.length, levels)) {
    groups.push(members.slice(next, next + count));
    next += count;
  }
  let radius = smallest;
  for (;;) {
    const levelRadius = (k: number): number => radius + RISER.depth * k;
    const arrangements = groups.map((group, k) =>
      runAll(arrangeSteps(group, false, levelRadius(k))),
    );
    if (arrangements.some((a, k) => a.radius > levelRadius(k))) {
      radius += CLEAR_STEP;
      continue;
    }
    const halfAngle = Math.max(
      ...arrangements.map((a, k) => (a.radius * HALF_SPAN) / levelRadius(k)),
    );
    const risers = groups.map((_, k): RiserLevel => ({
      level: k,
      radius: levelRadius(k),
      height: RISER.base + RISER.rise * k,
      halfAngle,
    }));
    const singers = groups.flatMap(
      (group, k) =>
        placeRow(
          group,
          rowAngles(arrangements[k] ?? runAll(arrangeSteps(group, false, 1)), levelRadius(k)),
          levelRadius(k),
          group.map(() => RISER.base + RISER.rise * k),
        ).players,
    );
    const obstacles = [
      ...risers.map((level) => riserObstacle(level, CENTER)),
      ...singers.map((s) => s.obstacle),
    ];
    if (!touchesAny(obstacles, placed)) {
      return { singers, risers, obstacles };
    }
    radius += CLEAR_STEP;
  }
}

const WING_STEP = 0.02;

/**
 * Extends the risers past the outermost singers up to `RISER.wing` without changing the stage size
 * (design 4.5).
 */
export function widenRisers(
  risers: readonly RiserLevel[],
  others: readonly Obstacle[],
  stage: StageSize,
): RiserLevel[] {
  const [first] = risers;
  if (!first) {
    return [];
  }
  for (let wing = RISER.wing; wing > 1e-9; wing -= WING_STEP) {
    const wide = risers.map((level) => ({
      ...level,
      halfAngle: level.halfAngle + wing / first.radius,
    }));
    const obstacles = wide.map((level) => riserObstacle(level, CENTER));
    const inside = obstacles.every((o) => o.boxes.every((b) => boxOnStage(b, stage)));
    if (inside && !touchesAny(obstacles, others)) {
      return wide;
    }
  }
  return [...risers];
}

/** Design 4.5. */
export function conductorOn(podium: Vec3): ConductorPlace {
  return {
    position: [podium[0], podium[1] + PODIUM_SIZE[1], podium[2]],
    facing: 0,
  };
}

export const CONDUCTOR_OBSTACLE = 'podium and conductor';

function conductorObstacle(podium: Vec3, models: ModelCache): Obstacle {
  const [width, height, depth] = PODIUM_SIZE;
  const stand = CONDUCTOR_STAND;
  const deskZ = -stand.forward;
  const boxes = footprintOf([
    centeredBox([0, height / 2, 0], [width, height, depth]),
    centeredBox(
      [0, (height + stand.deskHeight) / 2, deskZ],
      [2 * stand.baseRadius, height + stand.deskHeight, 2 * stand.baseRadius],
    ),
    centeredBox(
      [0, height + stand.deskHeight, deskZ],
      [
        stand.deskWidth,
        stand.deskDepth * Math.cos(stand.tilt) + 0.03,
        stand.deskDepth * Math.sin(stand.tilt) + 0.03,
      ],
    ),
  ]);
  const bear = playerFootprint(models.get(CONDUCTOR.species, CONDUCTOR.instrument));
  const conductor = conductorOn(podium);
  return obstacleOf(CONDUCTOR_OBSTACLE, [
    ...placeFootprint(boxes, podium, 0),
    ...placeFootprint(bear, conductor.position, conductor.facing),
  ]);
}

/** Builds the stage-space obstacles of a layout using the same footprints as the layout pass. */
export function layoutObstacles(layout: SceneLayout, models = new ModelCache()): Obstacle[] {
  const players = layout.players.map((place) => {
    const { species, instrument, kettles, support } = place.cast;
    const footprint = playerFootprint(models.get(species, instrument, kettles, support));
    return playerObstacle(place.cast, footprint, place.position, place.facing);
  });
  const stands = layout.stands.map((stand, i) =>
    obstacleOf(
      `stand ${i}`,
      placeFootprint(standFootprint(stand.deskHeight), stand.position, stand.facing),
    ),
  );
  const risers = layout.risers.map((level) => riserObstacle(level, layout.podium));
  // Riser levels touch each other, so they form one obstacle.
  const riserBlock =
    risers.length > 0
      ? [
          obstacleOf(
            'risers',
            risers.flatMap((r) => r.boxes),
          ),
        ]
      : [];
  const conductor = layout.conductor ? [conductorObstacle(layout.podium, models)] : [];
  return [...conductor, ...players, ...stands, ...riserBlock];
}

/** Turns a footprint +π/2 around y, mapping `(x, z)` to `(z, -x)`. */
function quarterTurn(footprint: Footprint): Footprint {
  return footprintOf(
    footprint.boxes.map((b) => ({
      min: [b.min[2], b.min[1], -b.max[0]],
      max: [b.max[2], b.max[1], -b.min[0]],
    })),
  );
}

function memberOf(
  cast: PlayerCast,
  index: number,
  section: PlayingSection,
  models: ModelCache,
  area: SeatArea,
  turned: boolean,
  centered: boolean,
): Member {
  const model = models.get(cast.species, cast.instrument, cast.kettles, cast.support);
  const footprint = turned ? quarterTurn(playerFootprint(model)) : playerFootprint(model);
  const stand = STAND_USE[section];
  const eye = Math.min(
    ...(['eyeL', 'eyeR'] as const).map(
      (bone) => model.skeleton.positions[boneIndex(bone)]?.[1] ?? Infinity,
    ),
  );
  const sight = eyesOf(model);
  return {
    index,
    cast,
    model,
    footprint,
    turn: turned ? KEYBOARD_TURN : 0,
    arc:
      area === 'vocal-soloist' ? VOCAL_SOLOIST_ARC : section === 'choir' ? SINGER_ARC : SEATED_ARC,
    stand,
    eye,
    sight,
    standDistance:
      stand === 'own' ? ownStandDistance(footprint, standDeskHeight([eye])) : STAND_DISTANCE,
    violin: section === 'violin',
    centered,
  };
}

interface Draft {
  readonly players: readonly (PlayerPlace | undefined)[];
  readonly risers: readonly RiserLevel[];
  readonly obstacles: readonly Obstacle[];
  readonly soloistFront: number;
}

/** In meters (design 4.5). */
interface StageSize {
  readonly side: number;
  readonly front: number;
}

/** Design 4.5. */
function stageOf(draft: Draft): StageSize {
  const seats = draft.players.filter((p): p is PlayerPlace => p !== undefined);
  const boxes = draft.obstacles.flatMap((o) => o.boxes);
  const halfWidth = Math.max(
    ...seats.map((p) => Math.abs(p.position[0]) + CHAIR_ROOM + EDGE_MARGIN),
    ...boxes.map((b) => Math.abs(b.x) + reachOn(b, 1, 0) + EDGE_MARGIN),
  );
  const front = Math.max(PODIUM_FROM_FRONT, draft.soloistFront + EDGE_MARGIN);
  const behind = Math.max(
    0,
    ...seats.map((p) => -p.position[2] + CHAIR_ROOM + EDGE_MARGIN),
    ...boxes.map((b) => -b.z + reachOn(b, 0, 1) + EDGE_MARGIN),
  );
  return {
    side: Math.max(SMALLEST_STAGE, 2 * halfWidth, front + behind),
    front,
  };
}

/**
 * Places a pianist facing +x with the case centered at `center` relative to the podium (design
 * 4.5).
 */
function placePiano(
  member: Member,
  center: readonly [x: number, z: number] = PIANO_CENTER,
): PlacedPlayer & { readonly front: number } {
  const piano = member.model.pieces.find((p) => p.piece.bone === 'instrument');
  const bounds = piano ? pieceBounds(piano.piece) : { min: CENTER, max: CENTER };
  const offset = piano?.at.position ?? CENTER;
  const cx = offset[0] + (bounds.min[0] + bounds.max[0]) / 2;
  const cz = offset[2] + (bounds.min[2] + bounds.max[2]) / 2;
  // Facing +x moves `(x, z)` of the model to `(-z, x)`.
  const position: Vec3 = [center[0] + cz, 0, center[1] - cx];
  return {
    index: member.index,
    place: {
      position,
      facing: PIANIST_FACING,
      cast: member.cast,
    },
    obstacle: obstacleOf(
      `${member.cast.species} piano`,
      placeFootprint(member.footprint, position, PIANIST_FACING),
    ),
    front: position[2] + offset[0] + bounds.max[0],
  };
}

/** Places the soloist at the front left of the conductor with no music stand (design 4.2, 4.5). */
function placeSoloist(member: Member): PlacedPlayer & { readonly front: number } {
  if (member.cast.instrument === 'piano') {
    return placePiano(member);
  }
  const soloist = placeAt(member, [SOLOIST_PLACE[0], 0, SOLOIST_PLACE[1]], SOLOIST_FACING);
  const front = Math.max(...soloist.obstacle.boxes.map((b) => b.z + reachOn(b, 0, 1)));
  return { ...soloist, front };
}

function fitArc(members: readonly Member[]): RowPlacement {
  let radius: number = CHAMBER.radius;
  for (;;) {
    const arrangement = runAll(arrangeSteps(members, false, radius, CHAMBER.halfSpan));
    if (arrangement.radius <= radius) {
      return placeRow(members, rowAngles(arrangement, radius), radius);
    }
    radius = Math.max(arrangement.radius, radius + CLEAR_STEP);
  }
}

function placeInCrook(
  member: Member,
  middle: readonly [x: number, z: number],
  piano: PlacedPlayer,
): PlacedPlayer {
  const facing = AUDIENCE_FACING - CHAMBER.turn;
  for (let z = middle[1]; ; z += CLEAR_STEP) {
    const partner = placeAt(member, [middle[0] + CHAMBER.crook, 0, z], facing);
    if (!obstaclesTouch(partner.obstacle, piano.obstacle, FOOTPRINT_GAP)) {
      return partner;
    }
  }
}

function placeAlone(member: Member, middle: readonly [x: number, z: number]): PlacedPlayer {
  if (member.cast.instrument === 'piano') {
    return placePiano(member, middle);
  }
  return placeAt(member, [middle[0], 0, middle[1]], AUDIENCE_FACING);
}

interface ChamberStage {
  readonly side: number;
  readonly shift: Vec3;
}

function chamberStage(
  players: readonly PlacedPlayer[],
  stands: readonly PlacedStand[],
): ChamberStage {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  const add = (x: number, z: number, rx: number, rz: number): void => {
    x0 = Math.min(x0, x - rx);
    z0 = Math.min(z0, z - rz);
    x1 = Math.max(x1, x + rx);
    z1 = Math.max(z1, z + rz);
  };
  const seat = CHAIR_ROOM + EDGE_MARGIN;
  for (const p of players) {
    add(p.place.position[0], p.place.position[2], seat, seat);
  }
  for (const b of [...players, ...stands].flatMap((p) => p.obstacle.boxes)) {
    add(b.x, b.z, reachOn(b, 1, 0) + EDGE_MARGIN, reachOn(b, 0, 1) + EDGE_MARGIN);
  }
  return {
    side: Math.max(SMALLEST_STAGE, x1 - x0, z1 - z0),
    shift: [-(x0 + x1) / 2, 0, -(z0 + z1) / 2],
  };
}

/** Lays out a chamber group of at most 5 players with no conductor or podium (design 4.2, 4.5). */
function layoutChamber(
  form: Exclude<SeatingForm, 'orchestra'>,
  members: readonly Member[],
  cast: readonly PlayerCast[],
  order: readonly Member[],
): SceneLayout {
  const middle = [0, -CHAMBER.radius] as const;
  let placed: PlacedPlayer[] = [];
  let stands: readonly PlacedStand[] = [];
  if (form === 'chamber') {
    const arc = fitArc(order);
    placed = [...arc.players];
    stands = arc.stands;
  } else {
    const piano = members.find((m) => m.cast.instrument === 'piano');
    const pianist = piano ? placeAlone(piano, middle) : null;
    placed = members.map((m) => {
      if (pianist && m === piano) {
        return pianist;
      }
      return pianist ? placeInCrook(m, middle, pianist) : placeAlone(m, middle);
    });
  }
  const stage = chamberStage(placed, stands);
  const [dx, , dz] = stage.shift;
  const move = (p: Vec3): Vec3 => [p[0] + dx, p[1], p[2] + dz];
  const places: (PlayerPlace | undefined)[] = members.map(() => undefined);
  for (const p of placed) {
    places[p.index] = p.place;
  }
  return {
    stageSide: stage.side,
    podium: move(CENTER),
    conductor: null,
    ...onStage(places, cast, stands, move),
    risers: [],
  };
}

interface SpreadLimits {
  /** In radians. */
  readonly maxAngle: number;
  /** In meters. */
  readonly maxArc: number;
}

/**
 * Design 4.5 (`docs/reference/orchestra-seating.md`, section 3). A limit of 1.2 m blocks more
 * players from the conductor.
 */
export const SPREAD_LIMITS: SpreadLimits = {
  maxAngle: (90 * Math.PI) / 180,
  maxArc: 1.3,
};

const SPREAD_STEP = 0.02;

/**
 * Tests whether every corner of `b` (relative to the podium) keeps `EDGE_MARGIN` on `stage` (design
 * 4.5).
 */
export function boxOnStage(b: PlacedBox, stage: StageSize): boolean {
  const center = stage.front - stage.side / 2;
  return boxCorners(b).every(([x, z]) => keepsStageMargin(x, z - center, stage.side, EDGE_MARGIN));
}

function withinSpread(angles: readonly number[]): boolean {
  return !angles.some((a) => Math.abs(a) > SPREAD_LIMITS.maxAngle + 1e-9);
}

function rowFits(row: RowPlacement, clearance: RowClearance, stage: StageSize): boolean {
  return (
    obstaclesOfRow(row).every((obstacle) => obstacle.boxes.every((b) => boxOnStage(b, stage))) &&
    rowClear(row, clearance)
  );
}

function* firstFitSteps(
  row: FittedRow,
  tries: readonly (readonly number[])[],
  clearance: RowClearance,
  stage: StageSize,
): Steps<FittedRow> {
  for (const angles of tries) {
    yield;
    if (!withinSpread(angles)) {
      continue;
    }
    const placement = placeRow(row.members, angles, row.radius);
    if (rowFits(placement, clearance, stage)) {
      return { ...row, angles, placement };
    }
  }
  return row;
}

function spreadAngles(row: FittedRow, side: -1 | 1, factor: number): number[] {
  const { radius, angles } = row;
  const { maxArc } = SPREAD_LIMITS;
  const order = angles
    .map((angle, i) => ({ arc: angle * side * radius, i }))
    .filter((p) => p.arc > 1e-9)
    .toSorted((a, b) => a.arc - b.arc);
  const middle = angles.some((a) => Math.abs(a) <= 1e-9);
  let innerLimit = maxArc / 2;
  if (middle) {
    innerLimit = maxArc;
  } else if (row.split) {
    innerLimit = Infinity;
  }
  const grow = (arc: number, limit: number): number =>
    arc >= limit ? arc : Math.min(limit, arc * factor);
  const next = [...angles];
  let previous = 0;
  let at = 0;
  order.forEach((p, k) => {
    at += grow(p.arc - previous, k === 0 ? innerLimit : maxArc);
    previous = p.arc;
    next[p.i] = (side * at) / radius;
  });
  return next;
}

/** Design 4.5. */
function spreadSideSteps(
  row: FittedRow,
  side: -1 | 1,
  clearance: RowClearance,
  stage: StageSize,
): Steps<FittedRow> {
  const tries: number[][] = [];
  for (let k = SPREAD_LIMITS.maxArc / SEATED_ARC; k > 1 + 1e-9; k -= SPREAD_STEP) {
    tries.push(spreadAngles(row, side, k));
  }
  return firstFitSteps(row, tries, clearance, stage);
}

function isBackDesk(row: FittedRow): boolean {
  return row.desk !== null && row.desk > 0;
}

function deskInFront(rows: readonly FittedRow[], row: FittedRow): FittedRow | undefined {
  return isBackDesk(row) ? rows.find((r) => r.desk === (row.desk ?? 0) - 1) : undefined;
}

const WEDGE_STEP = 0.1;

function wedgeAngles(packed: FittedRow, front: FittedRow, side: -1 | 1): number[] {
  const middle = (angles: readonly number[], at: (i: number) => boolean, seat: number): number => {
    const own = angles.filter((_, i) => at(i) && packed.members[i]?.cast.seatIndex === seat);
    return own.reduce((sum, a) => sum + a, 0) / own.length;
  };
  const frontDesk = (seat: number): number => {
    const own = front.angles.filter((_, i) => front.members[i]?.cast.seatIndex === seat);
    return own.reduce((sum, a) => sum + a, 0) / own.length;
  };
  const onSide = (i: number): boolean => side * (packed.angles[i] ?? 0) > 0;
  const next = packed.angles.map((angle, i) => {
    if (!onSide(i)) {
      return angle;
    }
    const seat = packed.members[i]?.cast.seatIndex ?? -1;
    const target = frontDesk(seat);
    return Number.isFinite(target) ? target + angle - middle(packed.angles, onSide, seat) : angle;
  });
  const order = packed.angles
    .map((angle, i) => ({ out: side * angle, i }))
    .filter((p) => p.out > 0)
    .toSorted((a, b) => a.out - b.out);
  let inner = 0;
  let innerPacked = 0;
  for (const { out, i } of order) {
    const at = Math.max(side * (next[i] ?? 0), inner + out - innerPacked);
    next[i] = side * at;
    inner = at;
    innerPacked = out;
  }
  return next;
}

/** Moves back string desks toward their seat wedge in the front desk row (design 4.5). */
function wedgeSideSteps(
  spread: FittedRow,
  packed: FittedRow,
  front: FittedRow,
  side: -1 | 1,
  clearance: RowClearance,
  stage: StageSize,
): Steps<FittedRow> {
  const target = wedgeAngles(packed, front, side);
  const steps = Math.round(1 / WEDGE_STEP);
  const tries = Array.from({ length: steps }, (_, j) => {
    const blend = (steps - j) / steps;
    return spread.angles.map((angle, i) =>
      side * (packed.angles[i] ?? 0) > 0 ? angle + blend * ((target[i] ?? angle) - angle) : angle,
    );
  });
  return firstFitSteps(spread, tries, clearance, stage);
}

/**
 * The conductor sight gaps in desk row 0, in radians (design 4.5). Rows behind the strings stand
 * on the stage floor and see the conductor through this gap.
 */
const CONDUCTOR_GAPS = [(28 * Math.PI) / 180, (40 * Math.PI) / 180] as const;

function gapAngles(row: FittedRow, side: -1 | 1, gap: number): number[] {
  const arcs = packedArcs(row);
  const order = row.angles
    .map((angle, i) => ({ out: side * angle, i }))
    .filter((p) => p.out > 0)
    .toSorted((a, b) => a.out - b.out);
  const next = [...row.angles];
  let inner = -1;
  for (const { out, i } of order) {
    const from = side * (next[inner] ?? 0);
    const at =
      inner < 0 ? Math.max(out, gap) : Math.max(out, from + (arcs[side > 0 ? inner : i] ?? 0));
    next[i] = side * at;
    inner = i;
  }
  return next;
}

function widenGapSteps(
  row: FittedRow,
  side: -1 | 1,
  widest: number,
  clearance: RowClearance,
  stage: StageSize,
): Steps<FittedRow> {
  const inner = Math.min(...row.angles.filter((a) => side * a > 0).map((a) => side * a));
  const tries: number[][] = [];
  for (let gap = widest; gap > inner + 1e-9; gap -= CONDUCTOR_SIGHT.nudgeStep) {
    tries.push(gapAngles(row, side, gap));
  }
  return firstFitSteps(row, tries, clearance, stage);
}

/**
 * Spreads each row inside the fixed stage, widens the desk row 0 gap, and aligns back wedges
 * (design 4.5).
 */
function* spreadRowsSteps(
  rows: readonly FittedRow[],
  fixed: readonly Obstacle[],
  soloPianos: readonly Obstacle[],
  stage: StageSize,
  gap: number,
): Steps<FittedRow[]> {
  const done: FittedRow[] = [];
  for (const [n, row] of rows.entries()) {
    const clearance = clearanceOf(fixed, soloPianos, done, rows.slice(n + 1));
    const left = yield* spreadSideSteps(row, -1, clearance, stage);
    let next = yield* spreadSideSteps(left, 1, clearance, stage);
    const front = deskInFront(done, row);
    if (row.desk === 0) {
      next = yield* widenGapSteps(next, -1, gap, clearance, stage);
      next = yield* widenGapSteps(next, 1, gap, clearance, stage);
    }
    if (front) {
      next = yield* wedgeSideSteps(next, row, front, -1, clearance, stage);
      next = yield* wedgeSideSteps(next, row, front, 1, clearance, stage);
    }
    done.push(next);
  }
  return done;
}

function rowObstacles(row: FittedRow): Obstacle[] {
  const own = obstaclesOfRow(row.placement);
  return row.band ? [...own, arcBlockObstacle(row.band, CENTER)] : own;
}

function clearanceOf(
  fixed: readonly Obstacle[],
  soloPianos: readonly Obstacle[],
  front: readonly FittedRow[],
  behind: readonly FittedRow[],
): RowClearance {
  return {
    placed: [...fixed, ...front.flatMap(rowObstacles), ...behind.flatMap(rowObstacles)],
    pianosInFront: [...soloPianos, ...front.flatMap((r) => pianosOfRow(r.placement))],
    playersBehind: behind.flatMap((r) => r.placement.players.map((p) => p.obstacle)),
  };
}

interface SightMemo {
  readonly get: (i: number, angle: number) => SightResult | undefined;
  readonly set: (i: number, angle: number, result: SightResult) => void;
}

/**
 * Nudges players along a row to minimize blocked conductor sight while keeping arcs and bonds
 * (design 4.5).
 */
function* sightSweepSteps(search: RowSearch, fit = false): Steps<number[]> {
  const { row, arcs, bonds, blockers, view, inner: innerLimit, memo } = search;
  const { targets } = search.pass;
  const { members, radius, angles } = row;
  const next = [...angles];
  const sight = (i: number, angle: number): SightResult => {
    const known = memo?.get(i, angle);
    if (known) {
      return known;
    }
    const member = members[i];
    if (!member) {
      return { sight: 0, hidden: 0 };
    }
    const result = sightAt(member, angle, radius, targets, blockers, view);
    memo?.set(i, angle, result);
    return result;
  };
  const steps = Math.round(CONDUCTOR_SIGHT.nudge / CONDUCTOR_SIGHT.nudgeStep);
  const right = angles.flatMap((a, i) => (a >= 0 ? [i] : []));
  const left = angles.flatMap((a, i) => (a < 0 ? [i] : [])).toReversed();
  const between = left[0] !== undefined ? (arcs[left[0]] ?? 0) : 0;
  const bond = left[0] !== undefined ? (bonds[left[0]] ?? Infinity) : Infinity;
  // The right side goes first. Centered rows keep their inner arc and bond across 0°.
  for (const side of [1, -1] as const) {
    const order = side > 0 ? right : left;
    const other = (side > 0 ? left : right)[0];
    let limit = angles[order[0] ?? 0] ?? 0;
    let farthest = side * Infinity;
    if (row.split && innerLimit !== null) {
      limit = side * Math.min(side * limit, innerLimit);
    } else if (!row.split && other !== undefined) {
      limit = (next[other] ?? 0) + side * between;
      farthest = (next[other] ?? 0) + side * bond;
    }
    const options: SweepOption[][] = [];
    for (const [k, i] of order.entries()) {
      yield;
      const base = angles[i] ?? 0;
      const own: SweepOption[] = [];
      for (let n = -steps; n <= steps; n++) {
        const angle = base + side * n * CONDUCTOR_SIGHT.nudgeStep;
        const out = side * angle;
        if (
          (members[i]?.centered === true && n !== 0) ||
          out < side * limit - 1e-12 ||
          (k === 0 && out > side * farthest + 1e-9) ||
          Math.abs(angle) > SPREAD_LIMITS.maxAngle + 1e-9 ||
          (k === order.length - 1 && out > side * base + 1e-12) ||
          (fit && !fitsAt(members[i], angle, search))
        ) {
          continue;
        }
        own.push({ angle, cost: sightCost(sight(i, angle)) + Math.abs(n) });
      }
      options.push(own);
    }
    const pair = (k: number): number | undefined => {
      const inner = order[k - 1];
      return inner === undefined ? undefined : side > 0 ? inner : order[k];
    };
    const gaps = order.map((_, k) => arcs[pair(k) ?? -1] ?? 0);
    const widest = order.map((_, k) => bonds[pair(k) ?? -1] ?? Infinity);
    cheapestPath(options, gaps, widest, side).forEach((at, k) => {
      const i = order[k];
      const option = options[k]?.[at];
      if (i !== undefined && option) {
        next[i] = option.angle;
      }
    });
  }
  return next;
}

/**
 * Tests whether one player and its own stand fit at `angle`. Shared stands still need {@link
 * rowFits}.
 */
function fitsAt(member: Member | undefined, angle: number, search: RowSearch): boolean {
  if (!member) {
    return false;
  }
  const { clearance } = search;
  const { radius } = search.row;
  const player = placePlayer(member, angle, radius).obstacle;
  const items = [player];
  if (member.stand === 'own') {
    items.push(placeStand(angle, radius - member.standDistance, member.index, [member]).obstacle);
  }
  const piano = member.cast.instrument === 'piano';
  return (
    items.every((o) => o.boxes.every((b) => boxOnStage(b, search.pass.stage))) &&
    !touchesAny(items, clearance.placed) &&
    !clearance.pianosInFront.some((b) => obstaclesTouch(player, b, PIANO_REACH_GAP)) &&
    !(piano && clearance.playersBehind.some((b) => obstaclesTouch(player, b, PIANO_REACH_GAP)))
  );
}

interface SweepOption {
  readonly angle: number;
  readonly cost: number;
}

function cheapestPath(
  options: readonly (readonly SweepOption[])[],
  gaps: readonly number[],
  widest: readonly number[],
  side: 1 | -1,
): number[] {
  const totals: number[][] = [];
  const links: number[][] = [];
  for (const [k, own] of options.entries()) {
    const before = options[k - 1];
    const arc = gaps[k] ?? 0;
    const most = widest[k] ?? Infinity;
    totals.push([]);
    links.push([]);
    for (const option of own) {
      let best = before ? Infinity : 0;
      let link = -1;
      before?.forEach((previous, j) => {
        const total = totals[k - 1]?.[j] ?? Infinity;
        const apart = side * (option.angle - previous.angle);
        if (apart >= arc - 1e-9 && apart <= most + 1e-9 && total < best) {
          best = total;
          link = j;
        }
      });
      totals[k]?.push(best + option.cost);
      links[k]?.push(link);
    }
  }
  const path = options.map(() => -1);
  const last = totals.at(-1) ?? [];
  const lowest = Math.min(...last);
  let at = Number.isFinite(lowest) ? last.indexOf(lowest) : -1;
  for (let k = options.length - 1; k >= 0 && at >= 0; k--) {
    path[k] = at;
    at = links[k]?.[at] ?? -1;
  }
  return path;
}

function sightAt(
  member: Member,
  angle: number,
  radius: number,
  targets: SightTargets,
  blockers: SightBlockers,
  view: number | null,
): SightResult {
  const own =
    member.stand === 'own'
      ? [placeStand(angle, radius - member.standDistance, member.index, [member]).obstacle]
      : [];
  const place = placePlayer(member, angle, radius).place;
  const seen = sightOf(member.sight, place, targets, {
    ...blockers,
    stands: [...blockers.stands, ...own],
  });
  return view === null
    ? seen
    : { ...seen, hidden: seen.hidden + audienceShare(member.sight, place, blockers.solid, view) };
}

function blockersOf(soloists: readonly Obstacle[], rows: readonly FittedRow[]): SightBlockers {
  return {
    solid: [...soloists, ...rows.flatMap((r) => r.placement.players.map((p) => p.obstacle))],
    stands: rows.flatMap((r) => r.placement.stands.map((p) => p.obstacle)),
  };
}

interface RowSight extends Pick<SightTry, 'cost' | 'blind' | 'worst'> {
  readonly seen: FittedRow;
}

const FRONT_MOVES = {
  rounds: 4,
  /** In steps of 1°. */
  shift: 6,
  /** The largest angle at which a front player can hide a back target, in radians. */
  reach: 0.45,
} as const;

/** Minimum hidden share before a back desk row tries entering the conductor gap. */
const OPEN_GAP_HIDDEN = 0.5;

interface SightTry {
  readonly cost: number;
  readonly blind: readonly number[];
  readonly worst: number;
  readonly angles: readonly number[];
  readonly placement: RowPlacement;
}

/** In radians, with 0 for the rightmost player. */
function packedArcs(row: FittedRow): number[] {
  return row.members.map((m, i) => {
    const right = row.members[i + 1];
    return right ? runAll(spacingSteps(m, right, row.radius)) / row.radius : 0;
  });
}

/**
 * Gives the largest arc between adjacent players of the same seat, in radians (design 4.5).
 * Without this limit, the sight pass moved one of two horns 2.9 m from its partner.
 */
function seatBonds(row: FittedRow, arcs: readonly number[]): number[] {
  return row.members.map((member, i) => {
    const right = row.members[i + 1];
    if (right?.cast.seatIndex !== member.cast.seatIndex) {
      return Infinity;
    }
    const arc = (row.angles[i + 1] ?? 0) - (row.angles[i] ?? 0);
    return Math.max(SPREAD_LIMITS.maxArc / row.radius, arcs[i] ?? 0, arc);
  });
}

interface SightPass {
  readonly rows: readonly FittedRow[];
  readonly packed: readonly FittedRow[];
  readonly fixed: readonly Obstacle[];
  readonly soloists: readonly Obstacle[];
  readonly soloPianos: readonly Obstacle[];
  readonly stage: StageSize;
  readonly targets: SightTargets;
}

interface RowSearch {
  readonly pass: SightPass;
  readonly row: FittedRow;
  readonly clearance: RowClearance;
  readonly blockers: SightBlockers;
  readonly arcs: readonly number[];
  readonly bonds: readonly number[];
  /** The stage side when audience view counts, or `null`. */
  readonly view: number | null;
  /** The inner angle bound for back desks, or `null`. */
  readonly inner: number | null;
  readonly memo: SightMemo | null;
}

function rowSearchOf(
  pass: SightPass,
  row: FittedRow,
  n: number,
  done: readonly FittedRow[],
  memo: SightMemo | null,
): RowSearch {
  const front = done.find((d) => d.desk === 0);
  const arcs = packedArcs(row);
  return {
    pass,
    row,
    clearance: clearanceOf(pass.fixed, pass.soloPianos, done, pass.rows.slice(n + 1)),
    blockers: blockersOf(pass.soloists, done),
    arcs,
    bonds: seatBonds(row, arcs),
    view: row.desk === null ? pass.stage.side : null,
    inner: isBackDesk(row) && front ? Math.min(...front.angles.map((a) => Math.abs(a))) : null,
    memo,
  };
}

function rowSightOf(
  search: RowSearch,
  placement: RowPlacement,
): Pick<SightTry, 'cost' | 'worst'> & { readonly blind: readonly boolean[] } {
  const { row, blockers } = search;
  const bodies = placement.players.map((p) => p.obstacle);
  const stands = [...blockers.stands, ...placement.stands.map((p) => p.obstacle)];
  let cost = 0;
  let worst = 0;
  const blind = row.members.map((member, i) => {
    const place = placement.players[i]?.place;
    if (place === undefined) {
      return false;
    }
    const others = {
      solid: [...blockers.solid, ...bodies.filter((_, j) => j !== i)],
      stands,
    };
    const seen = sightOf(member.sight, place, search.pass.targets, others);
    cost += sightCost(seen);
    worst = Math.max(worst, seen.hidden);
    return seen.sight === 2;
  });
  return { cost, worst, blind };
}

function* trySteps(search: RowSearch, gap = false): Steps<SightTry> {
  const { row } = search;
  const { stage } = search.pass;
  const sweep = gap
    ? { ...search, row: { ...row, split: false }, view: stage.side, inner: null, memo: null }
    : search;
  const fits = (a: readonly number[], p: RowPlacement): boolean =>
    withinSpread(a) && rowFits(p, search.clearance, stage);
  let angles = yield* sightSweepSteps(sweep);
  let placement = placeRow(row.members, angles, row.radius);
  // Only a sweep that does not fit checks the fit of each player, because the check is slow.
  if (!fits(angles, placement)) {
    angles = yield* sightSweepSteps(sweep, true);
    placement = placeRow(row.members, angles, row.radius);
  }
  if (!fits(angles, placement)) {
    angles = [...row.angles];
    placement = placeRow(row.members, angles, row.radius);
  }
  const { cost, worst, blind } = rowSightOf(search, placement);
  return {
    cost,
    blind: blind.flatMap((b, i) => (b ? [i] : [])),
    worst,
    angles,
    placement,
  };
}

function* seeRowSteps(
  pass: SightPass,
  row: FittedRow,
  n: number,
  done: readonly FittedRow[],
  memo: SightMemo | null,
  open = false,
): Steps<RowSight> {
  const search = rowSearchOf(pass, row, n, done, memo);
  let pick = yield* trySteps(search);
  if (open && pick.blind.length > 0) {
    const wide = yield* trySteps(search, true);
    if (wide.blind.length < pick.blind.length) {
      pick = wide;
    }
  }
  return {
    seen: { ...row, angles: pick.angles, placement: pick.placement },
    cost: pick.cost,
    blind: pick.blind,
    worst: pick.worst,
  };
}

function frontBlind(pass: SightPass, front: FittedRow, placement: RowPlacement): number {
  const bodies = placement.players.map((p) => p.obstacle);
  const stands = placement.stands.map((p) => p.obstacle);
  return front.members.filter((member, i) => {
    const place = placement.players[i]?.place;
    const solid = [...pass.soloists, ...bodies.filter((_, j) => j !== i)];
    return (
      place !== undefined &&
      sightOf(member.sight, place, pass.targets, { solid, stands }).sight === 2
    );
  }).length;
}

function frontRuns(blind: readonly number[], angles: readonly number[]): number[][] {
  const runs: number[][] = [];
  const span = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, q) => from + q);
  for (const a of blind) {
    const nearest = angles
      .map((b, j) => ({ d: Math.abs(b - a), j }))
      .toSorted((x, y) => x.d - y.d)
      .slice(0, 2);
    for (const { j } of nearest) {
      const same = (k: number): boolean => Math.sign(angles[k] ?? 0) === Math.sign(angles[j] ?? 0);
      let inside = j;
      let outside = j;
      while (inside > 0 && same(inside - 1)) {
        inside--;
      }
      while (outside < angles.length - 1 && same(outside + 1)) {
        outside++;
      }
      runs.push([j], span(inside, j), span(j, outside));
      if (j > inside) {
        runs.push([j - 1, j]);
      }
      if (j < outside) {
        runs.push([j, j + 1]);
      }
    }
  }
  return runs;
}

/** Keys each cached back-desk sight only by nearby front-row shifts within `FRONT_MOVES.reach`. */
function frontMemo(
  known: Map<string, SightResult>,
  next: readonly number[],
  steps: readonly number[],
): SightMemo {
  const key = (i: number, angle: number): string => {
    let text = `${i}:${Math.round(angle * 1e4)}`;
    next.forEach((b, j) => {
      if (Math.abs(b - angle) < FRONT_MOVES.reach) {
        text += `:${j}=${steps[j]}`;
      }
    });
    return text;
  };
  return {
    get: (i, angle) => known.get(key(i, angle)),
    set: (i, angle, result) => {
      known.set(key(i, angle), result);
    },
  };
}

/** Shifts runs of the front desk row to open sight gaps for blocked back desks (design 4.5). */
function* moveFrontSteps(
  pass: SightPass,
  front: FittedRow,
  at: number,
  back: FittedRow,
  n: number,
  first: RowSight,
): Steps<{ front: FittedRow; back: RowSight }> {
  const packedFront = pass.packed.find((r) => r.row === front.row);
  const arcs = packedArcs(front);
  const bonds = seatBonds(front, arcs);
  const clearance = clearanceOf(pass.fixed, pass.soloPianos, [], pass.rows.slice(at + 1));
  const blindBefore = frontBlind(pass, front, front.placement);
  const gapOf = (side: -1 | 1): number =>
    Math.min(...front.angles.filter((b) => side * b > 0).map((b) => side * b));
  const gaps = { left: gapOf(-1), right: gapOf(1) };
  const known = new Map<string, SightResult>();
  let best = first;
  let angles = [...front.angles];
  for (let round = 0; round < FRONT_MOVES.rounds && best.blind.length > 0; round++) {
    const runs = frontRuns(
      best.blind.map((i) => best.seen.angles[i] ?? 0),
      angles,
    );
    let chosen: { angles: number[]; back: RowSight } | null = null;
    for (const run of runs) {
      for (let k = -FRONT_MOVES.shift; k <= FRONT_MOVES.shift; k++) {
        if (k === 0) {
          continue;
        }
        yield;
        const next = angles.map((b, i) =>
          run.includes(i) ? b + k * CONDUCTOR_SIGHT.nudgeStep : b,
        );
        const valid = next.every(
          (a, i) =>
            Math.abs(a) <= SPREAD_LIMITS.maxAngle + 1e-9 &&
            Math.sign(a) === Math.sign(angles[i] ?? 0) &&
            Math.abs(a) >= Math.abs(packedFront?.angles[i] ?? 0) - 1e-9 &&
            Math.abs(a) >= (a < 0 ? gaps.left : gaps.right) - 1e-9 &&
            (i === next.length - 1 ||
              ((next[i + 1] ?? 0) - a >= (arcs[i] ?? 0) - 1e-9 &&
                (next[i + 1] ?? 0) - a <= (bonds[i] ?? Infinity) + 1e-9)),
        );
        if (!valid) {
          continue;
        }
        const placement = placeRow(front.members, next, front.radius);
        if (
          !rowFits(placement, clearance, pass.stage) ||
          frontBlind(pass, front, placement) > blindBefore
        ) {
          continue;
        }
        const steps = next.map((b, i) =>
          Math.round((b - (front.angles[i] ?? 0)) / CONDUCTOR_SIGHT.nudgeStep),
        );
        const moved: FittedRow = { ...front, angles: next, placement };
        const result = yield* seeRowSteps(pass, back, n, [moved], frontMemo(known, next, steps));
        if (result.cost < (chosen?.back.cost ?? best.cost) - 1e-6) {
          chosen = { angles: next, back: result };
        }
      }
    }
    if (!chosen) {
      break;
    }
    angles = chosen.angles;
    best = chosen.back;
  }
  const placement = placeRow(front.members, angles, front.radius);
  return { front: { ...front, angles, placement }, back: best };
}

/**
 * Nudges each row from front to back for conductor sight (design 4.5). Adds no instrument risers,
 * opens no empty center, and keeps the stage size and podium height fixed.
 */
function* sightRowsSteps(pass: SightPass): Steps<{ rows: FittedRow[]; blind: number }> {
  const done: FittedRow[] = [];
  const blind: number[] = [];
  for (const [n, row] of pass.rows.entries()) {
    let result = yield* seeRowSteps(pass, row, n, done, null);
    const front = deskInFront(done, row);
    const at = front ? done.indexOf(front) : -1;
    if (result.blind.length > 0 && front) {
      const moved = yield* moveFrontSteps(pass, front, at, row, n, result);
      done[at] = moved.front;
      result = moved.back;
      if (result.worst >= OPEN_GAP_HIDDEN) {
        result = yield* seeRowSteps(pass, row, n, done, null, true);
      }
    }
    done.push(result.seen);
    blind.push(result.blind.length);
  }
  return { rows: done, blind: blind.reduce((a, b) => a + b, 0) };
}

const LANES = {
  passes: 2,
  /** In steps of 1°. */
  reach: 20,
} as const;

interface LaneSight {
  readonly blind: boolean;
  readonly cost: number;
}

/**
 * Skips the audience view when the sight cost already reaches `bound`, because the view only adds
 * cost.
 */
function laneSightOf(
  pass: SightPass,
  rows: readonly FittedRow[],
  n: number,
  k: number,
  start: readonly (readonly number[])[],
  bound = Infinity,
): LaneSight {
  const row = rows[n];
  const member = row?.members[k];
  const place = row?.placement.players[k]?.place;
  if (!row || !member || !place) {
    return { blind: false, cost: 0 };
  }
  const front = rows.slice(0, n);
  const solidFront = [
    ...pass.soloists,
    ...front.flatMap((r) => r.placement.players.map((p) => p.obstacle)),
  ];
  const solid = [
    ...solidFront,
    ...row.placement.players.filter((_, j) => j !== k).map((p) => p.obstacle),
  ];
  const stands = [...front, row].flatMap((r) => r.placement.stands.map((s) => s.obstacle));
  const seen = sightOf(member.sight, place, pass.targets, { solid, stands });
  const moved = Math.abs((row.angles[k] ?? 0) - (start[n]?.[k] ?? 0)) / CONDUCTOR_SIGHT.nudgeStep;
  const least = sightCost(seen) + moved;
  if (row.desk !== null || least >= bound) {
    return { blind: seen.sight === 2, cost: least };
  }
  const view = audienceShare(member.sight, place, solidFront, pass.stage.side);
  return {
    blind: seen.sight === 2,
    cost: sightCost({ sight: seen.sight, hidden: seen.hidden + view }) + moved,
  };
}

/** In radians. */
interface LaneLimits {
  readonly arcs: readonly number[];
  readonly widest: readonly number[];
  readonly least: readonly number[];
  readonly most: readonly number[];
}

/** Design 4.5. */
function laneLimitsOf(
  row: FittedRow,
  spread: readonly number[],
  packed: readonly number[],
  gap: number,
  back: (side: number) => number,
): LaneLimits {
  const arcs = packedArcs(row);
  const { angles } = row;
  const lastLeft = angles.findLastIndex((a) => a < 0);
  const ends = new Set([angles.findIndex((a) => a < 0), angles.length - 1]);
  const widest = angles.map((a, i) => {
    const next = angles[i + 1];
    if (next === undefined || (row.split && i === lastLeft)) {
      return Infinity;
    }
    return Math.max(SPREAD_LIMITS.maxArc / row.radius, next - a);
  });
  const sideGap = (side: number): number =>
    Math.min(...angles.filter((a) => side * a > 0).map((a) => side * a));
  const least = angles.map((a, i) => {
    if (row.desk === 0) {
      return Math.max(Math.abs(packed[i] ?? 0), sideGap(Math.sign(a)));
    }
    return isBackDesk(row) && Math.abs(a) >= gap - 1e-9 ? gap : 0;
  });
  const most = angles.map((a, i) => {
    if (row.members[i]?.centered) {
      return 0;
    }
    const edge = ends.has(i) ? Math.abs(spread[i] ?? a) : SPREAD_LIMITS.maxAngle;
    const inner = row.desk === 0 && Math.abs(a) <= sideGap(Math.sign(a)) + 1e-9;
    return inner ? Math.min(edge, back(Math.sign(a))) : edge;
  });
  return { arcs, widest, least, most };
}

function keepsLaneLimits(row: FittedRow, angles: readonly number[], limits: LaneLimits): boolean {
  return angles.every((a, i) => {
    const before = row.angles[i] ?? 0;
    const next = angles[i + 1];
    const arc = next === undefined ? 0 : next - a;
    return (
      (!row.split || Math.sign(a) === Math.sign(before) || a === before) &&
      Math.abs(a) >= (limits.least[i] ?? 0) - 1e-9 &&
      Math.abs(a) <= (limits.most[i] ?? 0) + 1e-9 &&
      (next === undefined ||
        (arc >= (limits.arcs[i] ?? 0) - 1e-9 && arc <= (limits.widest[i] ?? 0) + 1e-9))
    );
  });
}

function laneRuns(
  rows: readonly FittedRow[],
  movers: readonly (readonly [n: number, k: number])[],
): (readonly [n: number, run: readonly number[]])[] {
  const runs: (readonly [n: number, run: readonly number[]])[] = [];
  const seen = new Set<string>();
  for (const [n, k] of movers) {
    const size = rows[n]?.members.length ?? 0;
    const row = rows[n];
    const side = (j: number): number => (row?.split ? Math.sign(row.angles[j] ?? 0) : 1);
    let inside = k;
    let outside = k;
    while (inside > 0 && side(inside - 1) === side(k)) {
      inside--;
    }
    while (outside < size - 1 && side(outside + 1) === side(k)) {
      outside++;
    }
    const span = (from: number, to: number): number[] =>
      Array.from({ length: to - from + 1 }, (_, q) => from + q);
    for (const run of [[k], [k - 1, k], [k, k + 1], span(inside, k), span(k, outside)]) {
      const key = `${n}:${run.join(',')}`;
      if (run.every((j) => j >= 0 && j < size) && !seen.has(key)) {
        seen.add(key);
        runs.push([n, run]);
      }
    }
  }
  return runs;
}

function laneOwners(rows: readonly FittedRow[]): Map<Obstacle, readonly [n: number, k: number]> {
  const owners = new Map<Obstacle, readonly [n: number, k: number]>();
  rows.forEach((row, n) => {
    row.placement.players.forEach((p, k) => owners.set(p.obstacle, [n, k]));
    for (const stand of row.placement.stands) {
      const own = row.members.findIndex((m) => m.index === stand.owner);
      const [x, , z] = stand.place.position;
      const angle = Math.atan2(x, -z);
      const nearest = row.angles.reduce(
        (best, a, k) =>
          Math.abs(a - angle) < Math.abs((row.angles[best] ?? 0) - angle) ? k : best,
        0,
      );
      owners.set(stand.obstacle, [n, own >= 0 ? own : nearest]);
    }
  });
  return owners;
}

/**
 * Shifts runs across all rows to open sight lanes for players still blocked after the row pass
 * (design 4.5).
 */
function* laneSearchSteps(
  pass: SightPass,
  seen: readonly FittedRow[],
): Steps<{ rows: FittedRow[]; blind: number }> {
  const rows = [...seen];
  const start = rows.map((r) => [...r.angles]);
  const front = rows.find((r) => r.desk === 0);
  const gap = front ? Math.min(...front.angles.map((a) => Math.abs(a))) : 0;
  const backDesks = rows.filter(isBackDesk).flatMap((r) => r.angles);
  const back = (side: number): number =>
    Math.min(
      SPREAD_LIMITS.maxAngle,
      ...backDesks.filter((a) => side * a >= gap - 1e-9).map((a) => side * a),
    );
  const limits = rows.map((row, n) =>
    laneLimitsOf(
      row,
      pass.rows[n]?.angles ?? row.angles,
      pass.packed.find((r) => r.row === row.row)?.angles ?? row.angles,
      gap,
      back,
    ),
  );
  const sights = rows.map((row, n) =>
    row.members.map((_, k) => laneSightOf(pass, rows, n, k, start)),
  );
  const blindCount = (): number => sights.flat().filter((s) => s.blind).length;
  for (let p = 0; p < LANES.passes; p++) {
    let moved = false;
    for (const [n, row] of rows.entries()) {
      if (row.desk === 0) {
        continue;
      }
      for (const k of row.members.keys()) {
        if (!sights[n]?.[k]?.blind) {
          continue;
        }
        yield;
        const member = row.members[k];
        const place = rows[n]?.placement.players[k]?.place;
        if (!member || !place) {
          continue;
        }
        const ahead = rows.slice(0, n);
        const own = rows[n];
        const blockers: SightBlockers = {
          solid: [
            ...ahead.flatMap((r) => r.placement.players.map((q) => q.obstacle)),
            ...(own?.placement.players.filter((_, j) => j !== k).map((q) => q.obstacle) ?? []),
          ],
          stands: [...ahead, ...(own ? [own] : [])].flatMap((r) =>
            r.placement.stands.map((s) => s.obstacle),
          ),
        };
        const owners = laneOwners(rows);
        const movers = hidersOf(member.sight, place, pass.targets, blockers).flatMap((o) => {
          const owner = owners.get(o);
          return owner ? [owner] : [];
        });
        const best = yield* bestLaneMoveSteps(pass, rows, limits, sights, start, n, k, [
          ...movers,
          [n, k],
        ]);
        if (best) {
          rows[best.n] = best.row;
          for (const [m, j, s] of best.sights) {
            const known = sights[m];
            if (known) {
              known[j] = s;
            }
          }
          moved = true;
        }
      }
    }
    if (!moved) {
      break;
    }
  }
  return { rows, blind: blindCount() };
}

interface LaneMove {
  readonly n: number;
  readonly row: FittedRow;
  readonly sights: readonly (readonly [m: number, j: number, sight: LaneSight])[];
}

function* bestLaneMoveSteps(
  pass: SightPass,
  rows: readonly FittedRow[],
  limits: readonly LaneLimits[],
  sights: readonly (readonly LaneSight[])[],
  start: readonly (readonly number[])[],
  n: number,
  k: number,
  movers: readonly (readonly [n: number, k: number])[],
): Steps<LaneMove | null> {
  const target = sights[n]?.[k]?.cost ?? 0;
  let best: LaneMove | null = null;
  let bestDelta = -1e-6;
  for (const [m, run] of laneRuns(rows, movers)) {
    const row = rows[m];
    const limit = limits[m];
    if (!row || !limit) {
      continue;
    }
    const clearance = clearanceOf(pass.fixed, pass.soloPianos, rows.slice(0, m), rows.slice(m + 1));
    for (let s = -LANES.reach; s <= LANES.reach; s++) {
      if (s === 0) {
        continue;
      }
      yield;
      const angles = row.angles.map((a, i) =>
        run.includes(i) ? a + s * CONDUCTOR_SIGHT.nudgeStep : a,
      );
      if (!keepsLaneLimits(row, angles, limit)) {
        continue;
      }
      const placement = placeRow(row.members, angles, row.radius);
      const next: FittedRow = { ...row, angles, placement };
      const tried = rows.map((r, i) => (i === m ? next : r));
      const own = laneSightOf(pass, tried, n, k, start, target - 1e-6);
      if (own.cost >= target - 1e-6 || !rowFits(placement, clearance, pass.stage)) {
        continue;
      }
      const changed = [
        ...run.flatMap((i) => [row.placement.players[i], placement.players[i]]),
        ...placement.stands.flatMap((stand, i) => {
          const old = row.placement.stands[i];
          const same =
            old?.place.position[0] === stand.place.position[0] &&
            old.place.position[2] === stand.place.position[2];
          return same ? [] : [old, stand];
        }),
      ].flatMap((p) => (p ? [p.obstacle] : []));
      let delta = 0;
      const fresh: [number, number, LaneSight][] = [];
      tried.forEach((r, q) => {
        if (q < m) {
          return;
        }
        const view = r.desk === null ? pass.stage.side : null;
        r.members.forEach((member, j) => {
          const at = r.placement.players[j]?.place;
          if (!at) {
            return;
          }
          const near =
            (q === m && run.includes(j)) ||
            changed.some((o) => sightNear(member.sight, at, o, view));
          if (!near) {
            return;
          }
          const sight = q === n && j === k ? own : laneSightOf(pass, tried, q, j, start);
          delta += sight.cost - (sights[q]?.[j]?.cost ?? 0);
          fresh.push([q, j, sight]);
        });
      });
      if (delta < bestDelta) {
        bestDelta = delta;
        best = { n: m, row: next, sights: fresh };
      }
    }
  }
  return best;
}

/** In meters (design 4.5). */
const CHOIR_LIFT = {
  highest: 1.0,
  step: 0.1,
} as const;

/** Finds the lowest riser lift in meters for choir sight over the orchestra (design 4.5). */
function choirLift(
  choir: ChoirPlacement,
  members: readonly Member[],
  rows: readonly FittedRow[],
  soloists: readonly Obstacle[],
  targets: SightTargets,
): number {
  const blockers = blockersOf(soloists, rows);
  let best = { lift: 0, blocked: Infinity };
  for (let k = 0; k * CHOIR_LIFT.step <= CHOIR_LIFT.highest + 1e-9; k++) {
    const lift = Math.round(k * CHOIR_LIFT.step * 1000) / 1000;
    const blocked = choir.singers.filter((singer) => {
      const member = members[singer.index];
      const [x, y, z] = singer.place.position;
      const place = { ...singer.place, position: [x, y + lift, z] as const };
      return member !== undefined && sightOf(member.sight, place, targets, blockers).sight === 2;
    }).length;
    if (blocked < best.blocked) {
      best = { lift, blocked };
    }
    if (blocked === 0) {
      break;
    }
  }
  return best.lift;
}

/**
 * Verifies every player in `cast` was placed so `SceneLayout.players` stays in cast order (design
 * 5.1).
 */
export function placesOfCast(
  places: readonly (PlayerPlace | undefined)[],
  cast: readonly PlayerCast[],
): PlayerPlace[] {
  return places.map((place, i) => {
    if (!place) {
      const c = cast[i];
      throw new Error(
        `The layout has no place for player ${i} (${c?.species} ${c?.instrument}, seat ${c?.seatIndex}).`,
      );
    }
    return place;
  });
}

function onStage(
  places: readonly (PlayerPlace | undefined)[],
  cast: readonly PlayerCast[],
  stands: readonly PlacedStand[],
  move: (p: Vec3) => Vec3,
): Pick<SceneLayout, 'players' | 'stands'> {
  return {
    players: placesOfCast(places, cast).map((p): PlayerPlace => ({
      position: move(p.position),
      facing: p.facing,
      cast: p.cast,
    })),
    stands: stands.map((stand): StandPlace => ({
      position: move(stand.place.position),
      facing: stand.place.facing,
      deskHeight: stand.place.deskHeight,
      readers: stand.place.readers,
    })),
  };
}

/**
 * Places the stage, players, music stands, and choir risers in `castScore()` order (design 4.5,
 * 5.1).
 */
export function layoutScene(score: Score, models = new ModelCache()): SceneLayout {
  return runAll(layoutSceneSteps(score, models));
}

/**
 * Calculates the layout as {@link layoutScene} does, in steps (design 7.2). `noPig` is the setting
 * "No pig" (design 2.8): no player is a pig. `seating` gives the rows of the orchestra of the panel
 * "Orchestra" (design 4.5).
 */
export function* layoutSceneSteps(
  score: Score,
  models: ModelCache,
  noPig = false,
  seating: SeatingRows = DEFAULT_SEATING_ROWS,
): Steps<SceneLayout> {
  const cast = castScore(score, noPig);
  const orchestra = orchestraOf(score);
  const plan = planSeating(orchestra, seating);
  const members: Member[] = [];
  for (const [index, c] of cast.entries()) {
    yield* models.getSteps(c.species, c.instrument, c.kettles, c.support);
    yield;
    const seat = score.seats[c.seatIndex];
    const planned = plan.seats[index];
    const part = planned ? orchestra.parts[planned.partIndex] : undefined;
    const area = planned?.area ?? 'choir';
    const turned =
      area === 'row' &&
      part?.instrument === 'piano' &&
      (plan.form === 'chamber' || part.role !== 'continuo');
    const section = !seat || seat.section === 'sound-only' ? 'choir' : seat.section;
    const centered = plan.rows.some((row) => row.centerSeat === index);
    members.push(memberOf(c, index, section, models, area, turned, centered));
  }
  yield* models.getSteps(CONDUCTOR.species, CONDUCTOR.instrument);
  yield;
  const membersAt = (indexes: readonly number[]): Member[] =>
    indexes.flatMap((i) => {
      const member = members[i];
      return member ? [member] : [];
    });
  if (plan.form !== 'orchestra') {
    return layoutChamber(plan.form, members, cast, membersAt(plan.rows[0]?.seats ?? []));
  }
  const inArea = (area: SeatArea): Member[] =>
    members.filter((m) => plan.seats[m.index]?.area === area);
  const players: (PlayerPlace | undefined)[] = members.map(() => undefined);
  const fixed: Obstacle[] = [conductorObstacle(CENTER, models)];

  let soloistFront = -Infinity;
  const soloPianos: Obstacle[] = [];
  const soloists: Obstacle[] = [];
  for (const member of inArea('soloist')) {
    const soloist = placeSoloist(member);
    players[member.index] = soloist.place;
    fixed.push(soloist.obstacle);
    soloists.push(soloist.obstacle);
    if (member.cast.instrument === 'piano') {
      soloPianos.push(soloist.obstacle);
    }
    soloistFront = Math.max(soloistFront, soloist.front);
  }

  const rows: FittedRow[] = [];
  let radius = FIRST_ROW_RADIUS - ROW_STEP;
  for (const row of plan.rows) {
    const fit = yield* fitRowSteps(
      membersAt(row.seats),
      rows.length,
      row.desk,
      radius + ROW_STEP,
      clearanceOf(fixed, soloPianos, rows, []),
    );
    radius = fit.radius;
    rows.push(fit);
  }
  const withRows = (fitted: readonly FittedRow[]): (PlayerPlace | undefined)[] => {
    const places = [...players];
    for (const p of fitted.flatMap((r) => r.placement.players)) {
      places[p.index] = p.place;
    }
    return places;
  };
  const obstacles = [...fixed, ...rows.flatMap((r) => obstaclesOfRow(r.placement))];
  const bands = rows.flatMap((r) => (r.band ? [arcBlockObstacle(r.band, CENTER)] : []));

  const empty: ChoirPlacement = { singers: [], risers: [], obstacles: [] };
  let choir = empty;
  let draft: Draft = {
    players: withRows(rows),
    risers: [],
    obstacles,
    soloistFront,
  };
  const singers = inArea('choir');
  const soloSingers = inArea('vocal-soloist');
  const choirLevels = RISER.levels - (soloSingers.length > 0 ? 1 : 0);
  let best = Infinity;
  for (let levels = 1; levels <= Math.min(choirLevels, singers.length); levels++) {
    yield;
    const candidateChoir = fitChoir(
      singers,
      levels,
      radius + ROW_STEP,
      [...obstacles, ...bands],
      soloSingers,
    );
    const withChoir = withRows(rows);
    for (const s of candidateChoir.singers) {
      withChoir[s.index] = s.place;
    }
    const candidate: Draft = {
      players: withChoir,
      risers: candidateChoir.risers,
      obstacles: [...obstacles, ...candidateChoir.obstacles],
      soloistFront,
    };
    const { side } = stageOf(candidate);
    if (side < best - 1e-9) {
      best = side;
      draft = candidate;
      choir = candidateChoir;
    }
  }

  const stage = stageOf(draft);
  const still = [...fixed, ...choir.obstacles];
  const targets = sightTargets();
  let seen: { pass: SightPass; rows: FittedRow[]; blind: number } | null = null;
  for (const gap of CONDUCTOR_GAPS) {
    const spread = yield* spreadRowsSteps(rows, still, soloPianos, stage, gap);
    yield;
    const pass: SightPass = {
      rows: spread,
      packed: rows,
      fixed: still,
      soloists,
      soloPianos,
      stage,
      targets,
    };
    const next = yield* sightRowsSteps(pass);
    if (!seen || next.blind < seen.blind) {
      seen = { ...next, pass };
    }
    if (seen.blind === 0) {
      break;
    }
  }
  const lanes = seen && seen.blind > 0 ? yield* laneSearchSteps(seen.pass, seen.rows) : seen;
  const final = lanes?.rows ?? [];
  const lift = choirLift(choir, members, final, soloists, targets);
  const places = withRows(final);
  for (const s of choir.singers) {
    const [x, y, z] = s.place.position;
    places[s.index] = { ...s.place, position: [x, y + lift, z] };
  }
  const others = [...fixed, ...final.flatMap((r) => obstaclesOfRow(r.placement))];
  const lifted = draft.risers.map((level): RiserLevel => ({
    level: level.level,
    radius: level.radius,
    height: level.height + lift,
    halfAngle: level.halfAngle,
  }));
  const risers = widenRisers(lifted, others, stage);
  const podium: Vec3 = [0, 0, stage.side / 2 - stage.front];
  const move = (p: Vec3): Vec3 => [p[0] + podium[0], p[1] + podium[1], p[2] + podium[2]];
  return {
    stageSide: stage.side,
    podium,
    conductor: conductorOn(podium),
    ...onStage(
      places,
      cast,
      final.flatMap((r) => r.placement.stands),
      move,
    ),
    risers,
  };
}

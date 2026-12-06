import { MathUtils, Quaternion, Vector3 } from 'three';

import { palmTurnAngle, bodyForearmTurn, twistAngle } from '../models/body-rig.ts';
import type { PawBind } from '../models/body-rig.ts';
import { boneIndex } from '../models/rig.ts';
import type { Vec3 } from '../models/tuples.ts';
import type { PlayerNote } from '../score/types.ts';
import { NO_TURN, X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import { lastAtOrBefore, mixPole, mixRotation } from './blend.ts';
import { createFrame, setBoneRotation, setFromBasis } from './frames.ts';
import type { Frame, TorsoFrames } from './frames.ts';
import { hangingHand, hangingWrist } from './hang.ts';
import {
  createArmTask,
  limitReach,
  poseShoulder,
  solveTwoBone,
  writeArm,
  writeCurl,
} from './ik.ts';
import type { ArmRig } from './ik.ts';
import { groupChords } from './note-groups.ts';
import type { NoteGroup } from './note-groups.ts';
import {
  CRASH_MOTION,
  SUSPENDED_CYMBAL_HOLD,
  TAMBOURINE_HOLD,
  TRIANGLE_ROLL,
  acrossAxes,
  frontKettles,
  offsetTarget,
  targetKeyOf,
  xylophoneShift,
} from './percussion-rig.ts';
import type {
  DampHand,
  DampRule,
  MalletSet,
  PawPlace,
  PercussionRig,
  PercussionSide,
} from './percussion-rig.ts';
import {
  buildSwitchTrack,
  instrumentRuns,
  onlyTambourine,
  switchStateAt,
} from './percussion-switch.ts';
import type { InstrumentRun, SwitchState, SwitchTrack } from './percussion-switch.ts';
import { DAMP_MOTION, dampTrack } from './damps.ts';
import type { DampState, DampTrack, DampWish } from './damps.ts';
import { buildSideTrack, sideMoveAt } from './side-move.ts';
import type { SideTrack } from './side-move.ts';
import { smoothstep } from '../math.ts';
import {
  STRIKE_MOTION,
  alternateHands,
  beatSecAt,
  buildStrikeTrack,
  sideHands,
  thinRolls,
} from './strikes.ts';
import type { Strike, StrikeGroup, StrikeState, StrikeTarget, StrikeTrack } from './strikes.ts';

interface PercussionTracks {
  readonly left: StrikeTrack | null;
  readonly right: StrikeTrack | null;
  readonly side: SideTrack | null;
  /**
   * The long rests in which the sticks go to their set position, or the hand cymbals go down
   * ({@link setRests}).
   */
  readonly rests: Float64Array | null;
  readonly damp: DampTrack | null;
  /** The follow move of the hand cymbals after a crash ({@link CRASH_MOTION}). */
  readonly ring: DampTrack | null;
  readonly small: SmallTracks | null;
  /** The strikes that swing the plate of a suspended cymbal ({@link cymbalSwingAt}). */
  readonly swing: Float64Array | null;
}

/** The motion of the small percussion player with the held tambourine (design 5.3). */
export interface SmallTracks {
  readonly switches: SwitchTrack;
  /**
   * The rolls of the held tambourine, three numbers for each, sorted: the start, the end, and 1
   * for a shake roll or 0 for a thumb roll (`TAMBOURINE_HOLD.shakeLoud`).
   */
  readonly rolls: Float64Array;
  /** The loudness of each strike of the right paw, in the order of its strikes. */
  readonly loudness: Float64Array;
  /** 1 for each strike of the right paw on the held tambourine, in the order of its strikes. */
  readonly held: Uint8Array;
}

/**
 * The timing of the set position in a long rest of the music (design 5.3), in beats. A drumline
 * goes back to the set position one beat after the end of a passage, and to the playing position
 * two beats before an entrance (`docs/reference/percussion-technique.md` 6).
 */
const SET_MOTION = {
  /** A rest of at least this length takes the set position. */
  restBeats: 6,
  lowerBeats: 1,
  /** The sticks lift from the set position from this time before the next strike. */
  liftStartBeats: 2,
  /** The lift from the set position ends this time before the next strike. */
  liftEndBeats: 1,
  /** The length of a beat with no conducted beats, in seconds. */
  beatSec: 0.5,
} as const;

/**
 * Finds the long rests in which the sticks go to their set position (design 5.3). A rest counts
 * from the end of the move of the hands after its first strike (`after`), because the lowering
 * starts there. A rest that counted from the strike could end its lowering after its lift, and the
 * sticks then jumped back to the playing position in one frame. `starts` and `beats` are sorted.
 * Returns four times for each rest: the start and the end of the lowering, and the start and the
 * end of the lift. A rest with no lowering or no lift has infinite times there.
 */
function setRests(
  starts: readonly number[],
  beats: Float64Array,
  after: readonly number[],
): Float64Array {
  const m = SET_MOTION;
  const beat = (time: number): number => beatSecAt(beats, time) || m.beatSec;
  const rests: number[] = [];
  const lift = (start: number): [number, number] => [
    start - m.liftStartBeats * beat(start),
    start - m.liftEndBeats * beat(start),
  ];
  const lower = (end: number): [number, number] => [end, end + m.lowerBeats * beat(end)];
  const first = starts[0];
  const last = starts.at(-1);
  if (first === undefined || last === undefined) {
    return new Float64Array();
  }
  rests.push(-Infinity, -Infinity, ...lift(first));
  for (let i = 1; i < starts.length; i++) {
    const end = after[i - 1] ?? starts[i - 1] ?? 0;
    const start = starts[i] ?? 0;
    const [lowerStart, lowerEnd] = lower(end);
    const [liftStart, liftEnd] = lift(start);
    if (start - end >= m.restBeats * beat(end) && lowerEnd <= liftStart) {
      rests.push(lowerStart, lowerEnd, liftStart, liftEnd);
    }
  }
  rests.push(...lower(after[starts.length - 1] ?? last), Infinity, Infinity);
  return Float64Array.from(rests);
}

/** The swing of the plate of a suspended cymbal after a strike (design 5.3). */
const CYMBAL_SWING = {
  angle: 3 * MathUtils.DEG2RAD,
  hz: 1.4,
  decaySec: 0.9,
  maxAngle: 4 * MathUtils.DEG2RAD,
} as const;

/**
 * Gives the tilt of the plate of a suspended cymbal around x, in radians (design 5.3): a positive
 * tilt lowers the near edge. The sum of the swings of a linear rocker makes no jump at a strike,
 * and the pose keeps no state. `swings` holds two numbers for each strike, sorted: the start and
 * the size of the strike.
 */
export function cymbalSwingAt(swings: Float64Array, time: number): number {
  const s = CYMBAL_SWING;
  const horizon = 5 * s.decaySec;
  let tilt = 0;
  for (let k = swings.length - 2; k >= 0; k -= 2) {
    const dt = time - (swings[k] ?? 0);
    if (dt < 0) {
      continue;
    }
    if (dt > horizon) {
      break;
    }
    tilt += (swings[k + 1] ?? 0) * Math.exp(-dt / s.decaySec) * Math.sin(2 * Math.PI * s.hz * dt);
  }
  return MathUtils.clamp(s.angle * tilt, -s.maxAngle, s.maxAngle);
}

/**
 * Gives the weight of the playing position against the set position, from 0 in the set position of
 * a long rest to 1 in a passage (design 5.3).
 */
export function setWeightAt(rests: Float64Array, time: number): number {
  for (let k = 0; k + 3 < rests.length; k += 4) {
    const lowerStart = rests[k] ?? 0;
    const lowerEnd = rests[k + 1] ?? 0;
    const liftStart = rests[k + 2] ?? 0;
    const liftEnd = rests[k + 3] ?? 0;
    if (time < lowerStart) {
      return 1;
    }
    if (time < liftEnd) {
      if (time < lowerEnd) {
        return 1 - smoothstep((time - lowerStart) / (lowerEnd - lowerStart));
      }
      if (time < liftStart) {
        return 0;
      }
      return smoothstep((time - liftStart) / (liftEnd - liftStart));
    }
  }
  return 1;
}

/**
 * Calculates the strike data of the two hands of a percussion player (design 5.3). `notes` and
 * `beats` are sorted, and `loudness` is in the order of `notes`.
 */
export function percussionTracks(
  rig: PercussionRig,
  notes: readonly PlayerNote[],
  loudness: readonly number[],
  amplitude: number,
  beats: Float64Array,
): PercussionTracks {
  const { hold, instrument } = rig;
  const noteGroups = groupChords(notes, loudness);
  const runs = rig.switch ? instrumentRuns(noteGroups) : null;
  const chords = chordStrikes(rig, notes, noteGroups, runs);
  const kept = thinRolls(
    chords,
    hold.hands === 'alternate' || hold.hands === 'sides'
      ? STRIKE_MOTION.rollSec
      : STRIKE_MOTION.handRollSec,
  );
  const rolled = instrument === 'small-percussion' ? triangleRolls(rig, chords, kept) : kept;
  const held = runs ? tambourineRolls(chords, rolled, runs) : null;
  const groups = held ? held.groups : rolled;
  const side = hold.side
    ? buildSideTrack(
        hold.side,
        groups.flatMap((g) =>
          g.targets.length > 0
            ? [
                {
                  start: g.start,
                  place: g.targets.reduce((sum, t) => sum + t.point[0], 0) / g.targets.length,
                },
              ]
            : [],
        ),
      )
    : null;
  const [left, right] = handTracks(rig, groups, side, amplitude, beats);
  const moveOf = (hand: DampHand | null): number => (hand?.kind === 'grip' ? hand.moveSec : 0);
  const damp =
    hold.damp && right
      ? dampTrackOf(hold.damp, noteGroups, left, right, [
          moveOf(rig.dampHands[0]),
          moveOf(rig.dampHands[1]),
        ])
      : null;
  const ring =
    hold.hands === 'pair' && right
      ? ringTrack(
          right,
          groups.flatMap((g) => (g.targets.length > 0 ? [g.loudness] : [])),
          damp,
        )
      : null;
  const rests =
    (hold.set || hold.hands === 'pair') && !hold.ready
      ? setRests(
          groups.map((g) => g.start),
          beats,
          afterEnds(groups, [damp, ring]),
        )
      : null;
  const small =
    runs && held
      ? {
          switches: buildSwitchTrack(runs),
          rolls: held.rolls,
          loudness: Float64Array.from(
            groups.flatMap((g) => (g.targets.length > 0 ? [g.loudness] : [])),
          ),
          held: Uint8Array.from(
            groups.flatMap((g) => (g.targets.length > 0 ? [inHeldRun(runs, g) ? 1 : 0] : [])),
          ),
        }
      : null;
  const plateSwings =
    hold === SUSPENDED_CYMBAL_HOLD
      ? Float64Array.from(groups.flatMap((g) => [g.start, g.loudness * amplitude]))
      : null;
  return { left, right, side, rests, damp, ring, small, swing: plateSwings };
}

function inHeldRun(runs: readonly InstrumentRun[], group: StrikeGroup | NoteGroup): boolean {
  return runs.some(
    (run) => run.held && group.start >= run.start - 1e-9 && group.start <= run.end + 1e-9,
  );
}

interface TambourineRolls {
  readonly groups: StrikeGroup[];
  readonly rolls: Float64Array;
}

/**
 * Finds the rolls of the held tambourine (design 5.3). A loud roll is a shake roll of the left
 * forearm, and a soft roll is a thumb roll along the rim, as a real player plays a long note
 * (`docs/reference/percussion-technique.md` 8). `chords` and `groups` are sorted by start.
 */
function tambourineRolls(
  chords: readonly StrikeGroup[],
  groups: readonly StrikeGroup[],
  runs: readonly InstrumentRun[],
): TambourineRolls {
  const spans: [number, number, number][] = [];
  for (const [i, g] of chords.entries()) {
    const before = chords[i - 1];
    if (
      !before ||
      !inHeldRun(runs, g) ||
      !inHeldRun(runs, before) ||
      g.start - before.start >= TRIANGLE_ROLL.rollSec
    ) {
      continue;
    }
    const last = spans.at(-1);
    if (last && last[1] === before.start) {
      last[1] = g.start;
      last[2] = Math.max(last[2], g.loudness);
    } else {
      spans.push([before.start, g.start, Math.max(before.loudness, g.loudness)]);
    }
  }
  const inRoll = (g: StrikeGroup): boolean =>
    spans.some(([from, to]) => g.start >= from - 1e-9 && g.start <= to + 1e-9);
  return {
    groups: groups.map((g) => (inRoll(g) ? { ...g, targets: [] } : g)),
    rolls: Float64Array.from(
      spans.flatMap(([from, to, loud]) => [
        from,
        to + STRIKE_MOTION.reboundSec,
        loud >= TAMBOURINE_HOLD.shakeLoud ? 1 : 0,
      ]),
    ),
  };
}

/**
 * Gives the targets of each note group (design 5.3). A drum player strikes its own instrument for
 * each of its notes, also for the notes of another key group (design 3.8).
 */
function chordStrikes(
  rig: PercussionRig,
  notes: readonly PlayerNote[],
  noteGroups: readonly NoteGroup[],
  runs: readonly InstrumentRun[] | null,
): StrikeGroup[] {
  const { hold, instrument } = rig;
  const kettles = instrument === 'timpani' ? rig.targets.size : 4;
  const pair = hold.pair;
  const [frontL, frontR] = frontKettles(kettles);
  let lowest = Infinity;
  let highest = -Infinity;
  for (const note of notes) {
    lowest = Math.min(lowest, note.pitch);
    highest = Math.max(highest, note.pitch);
  }
  const middle = (lowest + highest) / 2;
  const shift = instrument === 'xylophone' ? xylophoneShift(lowest, highest) : 0;
  const keyOf = (pitch: number): number =>
    pair ? (pitch < middle ? frontL : frontR) : targetKeyOf(instrument, pitch, kettles, shift);
  return noteGroups.map((group): StrikeGroup => {
    if (rig.switch && runs && onlyTambourine(group) && inHeldRun(runs, group)) {
      const { head, toRight } = rig.switch;
      const t = TAMBOURINE_HOLD;
      const point = new Vector3(...head.point).addScaledVector(
        new Vector3(...toRight),
        group.loudness < t.soft ? t.rimSpot : t.middleSpot,
      );
      return {
        start: group.start,
        loudness: group.loudness,
        targets: [{ point: [point.x, point.y, point.z], normal: head.normal }],
      };
    }
    const keys = new Set<number>();
    for (const note of notes.slice(group.first, group.first + group.count)) {
      keys.add(keyOf(note.pitch));
    }
    // The triangle (key 0) sounds over the tambourine (key 1).
    const chosen = instrument === 'small-percussion' ? [Math.min(...keys)] : [...keys];
    const targets: StrikeTarget[] = [];
    for (const key of chosen) {
      const target = rig.targets.get(key) ?? nearestTarget(rig, key);
      if (target) {
        targets.push(target);
      }
    }
    return { start: group.start, loudness: group.loudness, targets };
  });
}

function handTracks(
  rig: PercussionRig,
  groups: readonly StrikeGroup[],
  side: SideTrack | null,
  amplitude: number,
  beats: Float64Array,
): readonly [left: StrikeTrack | null, right: StrikeTrack | null] {
  const { hold } = rig;
  // With a gap, a hand waits at its rest target before its first strike, and the other hand keeps
  // the gap from that place.
  const waits = hold.gap > 0;
  const lifted = (s: Strike, offset: Vec3): Vec3 => {
    const [nx, ny, nz] = s.normal;
    const lift = hold.ballLift;
    return [offset[0] + nx * lift, offset[1] + ny * lift, offset[2] + nz * lift];
  };
  const track = (strikes: readonly Strike[], offset: Vec3, rest: StrikeTarget): StrikeTrack =>
    buildStrikeTrack(
      strikes.map((s) => ({ ...s, point: offsetTarget(s, lifted(s, offset)).point })),
      strikes[0] && !waits ? offsetTarget(strikes[0], offset) : rest,
      hold.sizes,
      amplitude,
      beats,
    );
  if (hold.hands === 'sides') {
    const [frontL, frontR] = frontKettles(rig.targets.size);
    const [strikesL, strikesR] = sideHands(
      groups,
      hold.pair ? [rig.targets.get(frontL), rig.targets.get(frontR)] : [undefined, undefined],
    );
    return [track(strikesL, hold.offsetL, rig.restL), track(strikesR, hold.offsetR, rig.restR)];
  }
  if (hold.hands === 'alternate') {
    const [strikesL, strikesR] = alternateHands(groups, {
      alternateSec: STRIKE_MOTION.alternateSec,
      gap: hold.gap,
      pass: hold.pass,
      places: waits ? [rig.restL.point[0], rig.restR.point[0]] : [-Infinity, Infinity],
      reach: hold.reach * rig.headHeight,
      shoulders: [
        [rig.left.arm.bind.shoulder[0], rig.left.arm.bind.shoulder[2]],
        [rig.right.arm.bind.shoulder[0], rig.right.arm.bind.shoulder[2]],
      ],
      // The hips and the lean of the spine move the shoulders toward the notes.
      shift: (start) =>
        side && hold.side
          ? sideMoveAt(side, start) * (hold.side.hips + Math.sin(hold.side.spine) * rig.lever)
          : 0,
    });
    return [track(strikesL, hold.offsetL, rig.restL), track(strikesR, hold.offsetR, rig.restR)];
  }
  const strikes = groups.flatMap((g): Strike[] => {
    const target = g.targets[0];
    if (!target) {
      return [];
    }
    const raise = hold.hands === 'pair' ? CRASH_MOTION.raise * rig.headHeight * g.loudness : 0;
    return [{ ...offsetTarget(target, [0, raise, 0]), start: g.start, loudness: g.loudness }];
  });
  const right = track(strikes, hold.offsetR, rig.restR);
  return [hold.hands === 'pair' ? right : null, right];
}

/**
 * Moves the strikes of a triangle roll into the closed corner ({@link TRIANGLE_ROLL}). Its kept
 * strikes strike the two sides of the corner in turn, from inside, from the bottom side.
 */
function triangleRolls(
  rig: PercussionRig,
  chords: readonly StrikeGroup[],
  groups: readonly StrikeGroup[],
): StrikeGroup[] {
  const bar = rig.targets.get(0);
  const corner = TRIANGLE_ROLL.keys.map((key) => rig.targets.get(key));
  const onBar = (g: StrikeGroup | undefined): boolean => !!g && g.targets[0] === bar;
  const spans: [number, number][] = [];
  for (const [i, g] of chords.entries()) {
    const before = chords[i - 1];
    if (!onBar(g) || !before || !onBar(before) || g.start - before.start >= TRIANGLE_ROLL.rollSec) {
      continue;
    }
    const last = spans.at(-1);
    if (last && last[1] === before.start) {
      last[1] = g.start;
    } else {
      spans.push([before.start, g.start]);
    }
  }
  let turn = 0;
  return groups.map((g) => {
    const rolls = onBar(g) && spans.some(([from, to]) => g.start >= from && g.start <= to);
    if (!rolls) {
      turn = 0;
      return g;
    }
    const target = corner[turn % corner.length];
    turn++;
    return target ? { ...g, targets: [target] } : g;
  });
}

/**
 * Gives the times at which the moves after each strike end their stay at the place: the start of
 * the move back of the last window that starts before the next strike, or the strike itself.
 */
function afterEnds(
  groups: readonly StrikeGroup[],
  tracks: readonly (DampTrack | null)[],
): number[] {
  return groups.map((g, i) => {
    const next = groups[i + 1]?.start ?? Infinity;
    let end = g.start;
    for (const t of tracks) {
      if (!t) {
        continue;
      }
      for (let k = 0; k < t.starts.length; k++) {
        const start = t.starts[k] ?? 0;
        if (start >= g.start && start < next) {
          end = Math.max(end, t.releases[k] ?? 0);
        }
      }
    }
    return end;
  });
}

/**
 * Finds the damps of a player (`PercussionHold.damp`, design 5.3). The key of each window is the
 * hand: 0 for the left hand, and 1 for the right hand.
 */
function dampTrackOf(
  rule: DampRule,
  groups: readonly NoteGroup[],
  left: StrikeTrack | null,
  right: StrikeTrack,
  moves: readonly [left: number, right: number],
): DampTrack {
  const m = DAMP_MOTION;
  const wishes: DampWish[] = [];
  const lastOf = (track: StrikeTrack | null, time: number): number =>
    track ? lastAtOrBefore(track.starts, time + 1e-6) : -1;
  for (const [k, g] of groups.entries()) {
    const next = groups[k + 1];
    const i = lastOf(right, g.start);
    if ((next && next.start - g.end < rule.restSec) || (i < 0 && lastOf(left, g.start) < 0)) {
      continue;
    }
    const after = {
      contact: g.end,
      hold: rule.hold,
      inSec: m.inSec,
      outSec: m.outSec,
      minInSec: m.minInSec,
    };
    if (rule.kind === 'chest') {
      wishes.push({
        ...after,
        earliest: right.starts[i] ?? g.start,
        latest: right.upStarts[i + 1] ?? Infinity,
        key: 0,
      });
      continue;
    }
    // The paw of the damp: the free left paw of the bass drum, the paw whose last strike is older
    // at the suspended cymbal, or the paw that struck the note at the timpani.
    const j = lastOf(left, g.start);
    const rightLater = (right.starts[i] ?? -Infinity) > (left?.starts[j] ?? -Infinity);
    const free =
      rule.kind === 'palm' || (rule.kind === 'edge' ? rightLater : !rightLater) ? left : right;
    const liftOf = (track: StrikeTrack | null): number =>
      track ? (track.upStarts[lastOf(track, g.start) + 1] ?? Infinity) : Infinity;
    // A paw of the timpani muffles its own kettle, so only its own next lift ends the muffle.
    const lift =
      rule.kind === 'palm'
        ? Infinity
        : rule.kind === 'fingers'
          ? liftOf(free)
          : Math.min(liftOf(left), liftOf(right));
    // A long move of a paw takes the time that keeps it at the speed of a real player
    // (`DampHand.moveSec`).
    const move = moves[free === right ? 1 : 0];
    wishes.push({
      ...after,
      inSec: Math.max(m.inSec, move),
      outSec: Math.max(m.outSec, move),
      minInSec: Math.max(m.minInSec, move),
      earliest: g.start + STRIKE_MOTION.reboundSec,
      latest: Math.min(next?.start ?? Infinity, lift),
      key: free === right ? 1 : 0,
    });
  }
  return dampTrack(wishes);
}

/**
 * Finds the follow moves of the hand cymbals after each crash ({@link CRASH_MOTION}). A crash with
 * too little time has no follow move, so a short note goes to the chest at once. The key of each
 * move is the loudness of its crash.
 */
function ringTrack(
  crashes: StrikeTrack,
  loudness: readonly number[],
  damps: DampTrack | null,
): DampTrack {
  const c = CRASH_MOTION;
  const wishes: DampWish[] = [];
  for (let i = 0; i < crashes.starts.length; i++) {
    const start = crashes.starts[i] ?? 0;
    let latest = crashes.upStarts[i + 1] ?? Infinity;
    if (damps) {
      const k = lastAtOrBefore(damps.starts, latest);
      const damp = damps.starts[k];
      if (damp !== undefined && damp >= start) {
        latest = Math.min(latest, damps.contacts[k] ?? latest);
      }
    }
    wishes.push({
      contact: start + c.ringInSec,
      earliest: start,
      latest,
      hold: Infinity,
      key: loudness[i] ?? 0,
      inSec: c.ringInSec,
      outSec: c.ringOutSec,
      minInSec: DAMP_MOTION.minInSec,
    });
  }
  return dampTrack(wishes);
}

function nearestTarget(rig: PercussionRig, key: number): StrikeTarget | undefined {
  let best: StrikeTarget | undefined;
  let distance = Infinity;
  for (const [k, target] of rig.targets) {
    if (Math.abs(k - key) < distance) {
      best = target;
      distance = Math.abs(k - key);
    }
  }
  return best;
}

export interface PercussionState {
  readonly left: StrikeState;
  readonly right: StrikeState;
  readonly damp: DampState;
  /** The follow move of the hand cymbals after a crash ({@link CRASH_MOTION}). */
  readonly ring: DampState;
  readonly swap: SwitchState;
  readonly small: SmallState;
}

/** The roll and the strike of the small percussion player at one time (design 5.3). */
interface SmallState {
  /** The roll of the held tambourine: -1 for no roll, 0 for a thumb roll, 1 for a shake roll. */
  roll: number;
  rollShare: number;
  rollSec: number;
  /** The loudness of the last or the next strike of the right paw, from 0 to 1. */
  loudness: number;
  /** True when the last or the next strike of the right paw is on the held tambourine. */
  onHead: boolean;
  /** True when the strike before it is on the held tambourine too. */
  fromHead: boolean;
  /** The target of the last or the next strike of the right paw. */
  readonly point: [number, number, number];
}

export function createSmallState(): SmallState {
  return {
    roll: -1,
    rollShare: 0,
    rollSec: 0,
    loudness: 0,
    onHead: false,
    fromHead: false,
    point: [0, 0, 0],
  };
}

/**
 * Calculates the switch, the roll, and the loudness of the strike of the right paw of the small
 * percussion player at a song time (design 5.3).
 */
export function smallStateAt(
  small: SmallTracks | null,
  right: StrikeTrack | null,
  time: number,
  swap: SwitchState,
  out: SmallState,
): void {
  out.roll = -1;
  out.rollShare = 0;
  out.rollSec = 0;
  out.loudness = 0;
  out.onHead = false;
  out.fromHead = false;
  if (!small) {
    return;
  }
  switchStateAt(small.switches, time, swap);
  const { rolls } = small;
  for (let k = 0; k + 2 < rolls.length; k += 3) {
    const start = rolls[k] ?? 0;
    const end = rolls[k + 1] ?? 0;
    if (time >= start && time < end) {
      out.roll = rolls[k + 2] ?? 0;
      out.rollShare = (time - start) / (end - start || 1);
      out.rollSec = time - start;
    }
  }
  const i = right ? lastAtOrBefore(right.upStarts, time) : -1;
  if (right && i >= 0) {
    out.loudness = small.loudness[i] ?? 0;
    out.onHead = small.held[i] === 1;
    out.fromHead = small.held[i - 1] === 1;
    out.point[0] = right.points[3 * i] ?? 0;
    out.point[1] = right.points[3 * i + 1] ?? 0;
    out.point[2] = right.points[3 * i + 2] ?? 0;
  }
}

const shoulder = createFrame();
const wrist = new Vector3();
const turn = new Quaternion();
/** The arm task of {@link poseHand}. Each call writes each field before it reads it. */
const armTask = createArmTask();
const hanging = new Vector3();
const restHand = new Quaternion();
const head = new Vector3();
const along = new Vector3();
const top = new Vector3();
const offset = new Vector3();
const wristBind = new Vector3();
const grip = new Vector3();
const homeShift = new Vector3();
const steadyChest = createFrame();
const steadyShoulder = createFrame();
const steadyPole = new Vector3();
const steadyHead = new Vector3();
const dampHead = new Vector3();
/** Nothing writes it. */
const NO_SHIFT = new Vector3();
const tablePole = new Vector3();
const playPole = new Vector3();
const nowPole = new Vector3();
const corner = new Vector3();
const level = new Vector3();
const swing = new Quaternion();
const inverse = new Quaternion();
const piece = new Quaternion();
const pieceTurn = new Quaternion();

/** The index of the bone of the piece in the left paw: the triangle or the tambourine. */
const MALLET_L = boneIndex('malletL');
const strikeAlong = new Vector3();
const forearm = new Vector3();
const upperArm = new Vector3();
const acrossUp = new Vector3();
const acrossOut = new Vector3();
const turnedPole = new Vector3();
const joints = { elbow: new Vector3(), wrist: new Vector3() };

const thumbAxis = new Vector3();
const rollSide = new Vector3();
const rollUp = new Vector3();
const shaftInHand = new Vector3();
const strikeTurn = new Quaternion();
const strikeHand = new Quaternion();
const rollTurn = new Quaternion();
const strikeDirection = new Vector3();
const inward = new Vector3();

/**
 * Writes the world rotation of a paw from the bind pose (`out`) and the unit direction of its
 * mallet (`direction`) across `armForearm` with no bend. `angle` is around the forearm from the
 * direction of no twist toward the out side of the hand, in radians. The module vectors `acrossUp`
 * and `acrossOut` hold the axes of `armForearm` ({@link acrossAxes}).
 */
function crossTurn(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  armForearm: Vector3,
  angle: number,
  out: Quaternion,
  direction: Vector3,
): void {
  direction
    .copy(acrossUp)
    .multiplyScalar(Math.cos(angle))
    .addScaledVector(acrossOut, Math.sin(angle))
    .multiplyScalar(Math.cos(side.tilt))
    .addScaledVector(armForearm, Math.sin(side.tilt));
  top.copy(armForearm).negate();
  top.addScaledVector(direction, -top.dot(direction)).normalize();
  setFromBasis(out, direction, top).multiply(inverse.fromArray(side.inverse));
}

/**
 * Writes the world rotation (`out`) and the unit direction of the mallet (`direction`) for a hand
 * with a mallet across the forearm, at `share` from 0 at a strike to 1 at rest (above 1 lifts the
 * head higher with a pitch, `MalletAcross.peak`). The roll of the paw around the mallet comes from
 * the rest direction, and the swings carry it to the strike. The module vectors `acrossUp`,
 * `acrossOut`, and `strikeAlong` hold the axes of `armForearm` ({@link acrossAxes}) and the strike
 * direction.
 */
function holdTurn(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  armForearm: Vector3,
  share: number,
  out: Quaternion,
  direction: Vector3,
): void {
  const { across } = side;
  if (!across) {
    return;
  }
  crossTurn(side, armForearm, across.rest, out, direction);
  // The wrist lifts the head around the level axis normal to the forearm, with no twist on the
  // forearm.
  level.crossVectors(armForearm, Y_AXIS);
  if (across.lift !== 0 && level.lengthSq() > 1e-8) {
    swing.setFromAxisAngle(level.normalize(), across.lift);
    out.premultiply(swing);
    direction.applyQuaternion(swing);
  }
  swing
    .setFromUnitVectors(direction, strikeAlong)
    .slerp(NO_TURN, across.pitch === null ? share : 0);
  out.premultiply(swing);
  direction.applyQuaternion(swing);
  level.crossVectors(armForearm, Y_AXIS);
  if (across.pitch !== null && level.lengthSq() > 1e-8) {
    swing.setFromAxisAngle(level.normalize(), across.pitch * share);
    out.premultiply(swing);
    direction.applyQuaternion(swing);
  }
}

/**
 * Gives the roll of a mallet in its paw that removes the side bend of the paw on the forearm at
 * a strike (design 5.3). The retarget turns each body paw in the plane of its palm toward the
 * forearm (`PAW_TURN` of `models/body-rig.ts`), but the mallet follows the hand of the player;
 * with a side bend, the shaft moves in the visible paw and leaves it along the fingers. The hand
 * turns around the shaft until its thumb axis is normal to the forearm, so the retarget turns no
 * paw. The paw keeps the roll through the stroke, because a roll for each moment of the stroke
 * turns the paws up to 79° in 0.01 s. A small move of the forearm can change the roll by 20°
 * where the two turns meet, so a mallet across the forearm takes the roll of the body that only
 * leans ({@link steadyRoll}). `out` enters as the world rotation of the hand at the strike and
 * gets the roll in the axes of the hand.
 */
function gripRoll(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  direction: Vector3,
  armForearm: Vector3,
  out: Quaternion,
): Quaternion {
  // The roll r around the shaft that puts the thumb axis (z of the hand) normal to the forearm:
  // c + a cos(r) + b sin(r) = 0.
  thumbAxis.copy(Z_AXIS).applyQuaternion(out);
  const c = thumbAxis.dot(direction) * armForearm.dot(direction);
  rollSide.copy(thumbAxis).addScaledVector(direction, -thumbAxis.dot(direction));
  rollUp.crossVectors(direction, rollSide);
  const a = armForearm.dot(rollSide);
  const b = armForearm.dot(rollUp);
  const radius = Math.hypot(a, b);
  shaftOf(side, shaftInHand);
  if (radius < 1e-8) {
    return out.identity();
  }
  const base = Math.atan2(b, a);
  const spread = Math.acos(MathUtils.clamp(-c / radius, -1, 1));
  const wrap = (r: number): number => Math.atan2(Math.sin(r), Math.cos(r));
  const first = wrap(base + spread);
  const second = wrap(base - spread);
  const roll = Math.abs(first) <= Math.abs(second) ? first : second;
  const fromFingers = Math.PI / 2 - side.tilt;
  const fade = MathUtils.smoothstep(
    armForearm.angleTo(direction),
    fromFingers - GRIP_FADE[0],
    fromFingers - GRIP_FADE[1],
  );
  return out.setFromAxisAngle(shaftInHand, roll * fade);
}

const GRIP_FADE = [30 * MathUtils.DEG2RAD, 10 * MathUtils.DEG2RAD] as const;

/** Gives the unit axis of a mallet in the axes of its hand, from the grip to the head. */
function shaftOf(side: Extract<PercussionSide, { kind: 'mallet' }>, out: Vector3): Vector3 {
  return out.set(1, 0, 0).applyQuaternion(inverse.fromArray(side.inverse).invert());
}

/**
 * Turns `direction` up so that the grip is at most `PercussionHold.gripRise` over its target,
 * keeping its heading on the floor plane (design 5.3).
 */
function limitRise(direction: Vector3, side: Extract<PercussionSide, { kind: 'mallet' }>): void {
  if (side.gripRise === null) {
    return;
  }
  const most = MathUtils.clamp(side.gripRise / side.length, 0, 1);
  const flat = Math.hypot(direction.x, direction.z);
  if (-direction.y <= most || flat < 1e-6) {
    return;
  }
  const scale = Math.sqrt(1 - most * most) / flat;
  direction.set(direction.x * scale, -most, direction.z * scale);
}

/**
 * Writes the module values `wrist` and `turn` for a hand with a mallet across the forearm
 * (`PercussionHold.across`, design 5.3), and writes the head into `point`. The forearm comes from
 * the two-bone solution to the wrist, two times, because the wrist follows the turn of the paw.
 * `pole` is in the model axes, and `held` is the roll of the mallet in the paw, in radians, or
 * `null` for {@link gripRoll}. Returns the roll in radians.
 */
function acrossHand(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  point: Vector3,
  share: number,
  joint: Vector3,
  pole: Vector3,
  shift: Vector3,
  held: number | null,
): number {
  const { across, arm } = side;
  let roll = 0;
  if (!across) {
    return roll;
  }
  strikeAlong.copy(point).sub(offset.fromArray(side.home).add(shift)).normalize();
  limitRise(strikeAlong, side);
  grip.copy(point).addScaledVector(strikeAlong, -side.length);
  const upper = arm.bind.upperLength;
  const lower = arm.bind.lowerLength;
  wrist.copy(grip);
  for (let pass = 0; pass < 2; pass++) {
    solveTwoBone(joint, wrist, upper, lower, pole, joints);
    forearm.subVectors(joints.wrist, joints.elbow).normalize();
    acrossAxes(forearm, upperArm.subVectors(joints.elbow, joint), arm.side, acrossUp, acrossOut);
    holdTurn(side, forearm, share, turn, along);
    if (side.strikeRoll && held === null) {
      holdTurn(side, forearm, 0, strikeTurn, strikeDirection);
      gripRoll(side, strikeDirection, forearm, rollTurn.copy(strikeTurn));
      roll =
        2 *
        Math.atan2(
          rollTurn.x * shaftInHand.x + rollTurn.y * shaftInHand.y + rollTurn.z * shaftInHand.z,
          rollTurn.w,
        );
      turn.multiply(rollTurn);
    } else if (side.strikeRoll && held !== null) {
      roll = held;
      turn.multiply(rollTurn.setFromAxisAngle(shaftOf(side, shaftInHand), held));
    }
    point.copy(grip).addScaledVector(along, side.length);
    offset.fromArray(side.head).sub(wristBind.fromArray(arm.bind.wrist)).applyQuaternion(turn);
    wrist.copy(point).sub(offset);
  }
  return roll;
}

/**
 * Gives the roll of a mallet across the forearm in its paw, in radians (design 5.3), solved on
 * `PercussionRig.steadyChest` so that the sway, the breath, and the damp of the body do not turn
 * the paw around the shaft. The roll of the posed arm changed by up to 20° in one frame, because
 * the forearm of the elephant stands where the two turns of {@link gripRoll} meet. `pole` is in
 * the axes of the chest. The function writes the module vectors of {@link acrossHand}.
 */
function steadyRoll(
  rig: PercussionRig,
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  target: Vector3,
  pole: Vec3,
): number {
  steadyChest.position.fromArray(rig.steadyChest.position);
  steadyChest.rotation.fromArray(rig.steadyChest.rotation);
  poseShoulder(side.arm, steadyChest, rig.chestBind, NO_TURN, steadyShoulder);
  steadyPole.fromArray(pole).applyQuaternion(steadyChest.rotation);
  return acrossHand(
    side,
    steadyHead.copy(target),
    0,
    steadyShoulder.position,
    steadyPole,
    NO_SHIFT,
    null,
  );
}

/**
 * Moves `wristOut` from the hanging arm and writes `handOut` for the set position of the sticks
 * (`PercussionHold.set`, design 5.2). `h` is the head height of the body, in meters, and `pole` is
 * in the axes of the chest.
 */
function setHand(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  set: MalletSet,
  h: number,
  pole: Vec3,
  joint: Vector3,
  chest: Frame,
  wristOut: Vector3,
  handOut: Quaternion,
): void {
  const { arm } = side;
  wristOut.y += set.raise * h;
  const upper = arm.bind.upperLength;
  const lower = arm.bind.lowerLength;
  turnedPole.fromArray(pole).applyQuaternion(chest.rotation);
  solveTwoBone(joint, wristOut, upper, lower, turnedPole, joints);
  forearm.subVectors(joints.wrist, joints.elbow).normalize();
  acrossAxes(forearm, upperArm.subVectors(joints.elbow, joint), arm.side, acrossUp, acrossOut);
  // The level direction in across the body, as an angle around the forearm from no twist.
  inward.set(arm.side === 'L' ? 1 : -1, 0, 0).applyQuaternion(chest.rotation);
  const across = Math.atan2(inward.dot(acrossOut), inward.dot(acrossUp));
  const rise = set.rise[arm.side === 'L' ? 0 : 1];
  // A turn toward the direction of no twist lifts the tip.
  crossTurn(side, forearm, across - Math.sign(across) * rise, handOut, along);
}

/**
 * Writes the world rotation of a hand from the bind pose whose mallet points along `direction`,
 * with the top up or toward the shoulder joint (`PercussionHold.top`).
 */
function topTurn(
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  direction: Vector3,
  at: Vector3,
  joint: Vector3,
  out: Quaternion,
): Quaternion {
  if (side.top === 'shoulder') {
    top.subVectors(joint, at).normalize();
  } else {
    top.set(0, 1, 0);
  }
  top.addScaledVector(direction, -top.dot(direction));
  if (top.length() > 1e-6) {
    top.normalize();
  } else {
    top.set(0, 0, 1);
  }
  return setFromBasis(out, direction, top).multiply(inverse.fromArray(side.inverse));
}

/**
 * Writes the module values `wrist` and `turn` for a hand with a mallet (design 5.3), and writes
 * the head into `point`. With `PercussionHold.strikeRoll`, the forearm of the strike comes from
 * the two-bone solution on `PercussionRig.steadyChest`, two times, because the wrist follows the
 * roll. With the posed arm, the right paw of the bass drummer turned 54° in one frame where the
 * two rolls of {@link gripRoll} met. `pole` is in the axes of the chest.
 */
function malletHand(
  rig: PercussionRig,
  side: Extract<PercussionSide, { kind: 'mallet' }>,
  point: Vector3,
  hand: StrikeState,
  joint: Vector3,
  pole: Vec3,
): void {
  const { arm } = side;
  wristBind.fromArray(arm.bind.wrist);
  rollTurn.identity();
  if (side.strikeRoll) {
    steadyChest.position.fromArray(rig.steadyChest.position);
    steadyChest.rotation.fromArray(rig.steadyChest.rotation);
    poseShoulder(arm, steadyChest, rig.chestBind, NO_TURN, steadyShoulder);
    steadyPole.fromArray(pole).applyQuaternion(steadyChest.rotation);
    strikeDirection.copy(point).sub(offset.fromArray(side.home)).normalize();
    topTurn(side, strikeDirection, point, joint, strikeTurn);
    const upper = arm.bind.upperLength;
    const lower = arm.bind.lowerLength;
    for (let pass = 0; pass < 2; pass++) {
      strikeHand.copy(strikeTurn).multiply(rollTurn);
      offset.fromArray(side.head).sub(wristBind).applyQuaternion(strikeHand);
      wrist.copy(point).sub(offset);
      solveTwoBone(steadyShoulder.position, wrist, upper, lower, steadyPole, joints);
      forearm.subVectors(joints.wrist, joints.elbow).normalize();
      gripRoll(side, strikeDirection, forearm, rollTurn.copy(strikeTurn));
    }
  }
  point.addScaledVector(offset.fromArray(hand.normal), hand.height);
  along.copy(point).sub(offset.fromArray(side.home)).normalize();
  topTurn(side, along, point, joint, turn).multiply(rollTurn);
  offset.fromArray(side.head).sub(wristBind).applyQuaternion(turn);
  wrist.copy(point).sub(offset);
}

/**
 * Writes the module values `wrist` and `turn` for a hand with a cymbal (design 5.3,
 * {@link CRASH_MOTION}).
 */
function plateHand(
  rig: PercussionRig,
  side: Extract<PercussionSide, { kind: 'plate' }>,
  hand: StrikeState,
  damp: DampState,
  ring: DampState,
): void {
  const c = CRASH_MOTION;
  const h = rig.headHeight;
  const closed = rig.dampPlace ? damp.weight : 0;
  const follow = ring.weight * (c.ringSoft + (1 - c.ringSoft) * Math.max(ring.key, 0));
  const normal = offset.fromArray(hand.normal);
  head.fromArray(hand.point);
  if (rig.dampPlace) {
    head.lerp(along.fromArray(rig.dampPlace), closed);
  }
  // The slide runs down along the faces: the down direction with no part along the normal.
  along.set(0, -1, 0).addScaledVector(normal, normal.y).normalize();
  const slide = c.slide * h * hand.slide * (1 - closed) * (side.sign > 0 ? 1 : -c.leftShare);
  const turnOut = c.ringTurn * follow;
  head
    .addScaledVector(normal, side.sign * (hand.height * (1 - closed) + c.ringOpen * h * follow))
    .addScaledVector(along, slide);
  // Each plate turns around its middle and moves out by the swing of its back rim, so that the
  // back rims do not meet and the plates do not come back to the body.
  head.addScaledVector(normal, side.sign * side.radius * Math.sin(turnOut));
  head.y += c.ringLift * h * follow;
  // The right plate leads with its top rim at the angle of the flam, and moves out by the swing
  // of that rim, so that the top rims meet first.
  const flam = side.sign > 0 ? c.flam * (1 - closed) : 0;
  head.addScaledVector(normal, side.radius * Math.sin(flam));
  // The turn out around the vertical, after the turn up around the forward axis, after the flam
  // and the tilt.
  swing.setFromAxisAngle(Y_AXIS, -side.sign * turnOut);
  turn
    .setFromAxisAngle(Z_AXIS, -side.sign * c.ringUp * follow + flam)
    .premultiply(swing)
    .multiply(strikeTurn.fromArray(side.turn));
  offset.fromArray(side.face).sub(wristBind.fromArray(side.arm.bind.wrist)).applyQuaternion(turn);
  wrist.subVectors(head, offset);
}

/**
 * Gives the height of the lowest corner of a posed paw, in meters. `paw` holds the corners in the
 * bind pose, from the bind wrist.
 */
function lowestPoint(paw: Float32Array, at: Vector3, hand: Quaternion): number {
  let low = Infinity;
  for (let i = 0; i + 2 < paw.length; i += 3) {
    corner.set(paw[i] ?? 0, paw[i + 1] ?? 0, paw[i + 2] ?? 0).applyQuaternion(hand);
    low = Math.min(low, corner.y);
  }
  return Number.isFinite(low) ? at.y + low : at.y;
}

/**
 * Writes one arm and its fingers. Returns the turn of the paw in the plane of its palm
 * (`pawTurnL`, `pawTurnR` of `AnimalPose`): 0 for a paw kept by `keepPaw`, the mixed turn at a
 * switch, or `null` for the turn of the body.
 */
function poseHand(
  rig: PercussionRig,
  which: 'L' | 'R',
  state: PercussionState,
  chest: Frame,
  weight: number,
  rotations: Float32Array,
): number | null {
  const left = which === 'L';
  const side = left ? rig.left : rig.right;
  const hang = left ? rig.hangL : rig.hangR;
  const hand = left ? state.left : state.right;
  // With no beater in the right paw, the fingers strike the held tambourine.
  const fingers = !left && rig.switch !== null && state.swap.held[2] === 0;
  // The right elbow points further out at the held tambourine, so that the forearm stays out of
  // the belly.
  const pole = left ? rig.hold.poleL : fingers ? TAMBOURINE_HOLD.poleR : rig.hold.poleR;
  const { arm } = side;
  poseShoulder(arm, chest, rig.chestBind, NO_TURN, shoulder);
  hangingWrist(hang, shoulder, hanging);
  hangingHand(hang, shoulder, restHand);
  if (side.kind === 'mallet' && rig.hold.set) {
    setHand(
      side,
      rig.hold.set,
      rig.headHeight,
      hang.pole,
      shoulder.position,
      chest,
      hanging,
      restHand,
    );
  }
  const index = left ? 0 : 1;
  const damped = rig.dampHands[index];
  // The muffle of the timpani does not follow the lift and the lowering: the paws of the ready
  // hold stay at the kettles, and a muffle that grew with the lift turned a paw 540° each second.
  const steady = rig.hold.damp?.kind === 'fingers' ? 1 : weight;
  const muffle = damped && state.damp.key === index ? state.damp.weight * steady : 0;
  // The free paw on the instrument goes there in the lift, also in a ready hold, and hangs at rest.
  let play = rig.hold.ready ? 1 : weight;
  if (side.kind === 'free') {
    play = side.steady ? weight : muffle;
  }

  head.fromArray(hand.point);
  turnedPole.fromArray(pole).applyQuaternion(chest.rotation);
  if (side.kind === 'mallet' && side.across && !fingers) {
    const rest = rig.hold.sizes.rest;
    let share = MathUtils.clamp(rest > 0 ? hand.height / rest : 0, 0, side.across.peak);
    if (rig.hold.ready) {
      share *= rig.hold.restPitch + (1 - rig.hold.restPitch) * weight;
    }
    homeShift.set(0, 0, 0);
    // The paw keeps the roll of the mallet of its target on the steady arm, also at a muffle of
    // the timpani. The roll of the posed forearm turned a paw 22° in 1/30 s on the way to the
    // muffle, and up to 20° in one frame of a stroke.
    let held = side.strikeRoll ? steadyRoll(rig, side, head, pole) : null;
    if (damped?.kind === 'grip' && muffle > 0) {
      grip.fromArray(damped.grip);
      if (damped.keep) {
        along.copy(head).sub(offset.fromArray(side.home)).normalize();
        homeShift.copy(grip).addScaledVector(along, side.length).sub(head).multiplyScalar(muffle);
        head.add(homeShift);
      } else {
        along.copy(grip).sub(offset.fromArray(side.home)).normalize();
        dampHead.copy(grip).addScaledVector(along, side.length);
        if (held !== null) {
          const change = steadyRoll(rig, side, dampHead, pole) - held;
          held += Math.atan2(Math.sin(change), Math.cos(change)) * muffle;
        }
        head.lerp(dampHead, muffle);
      }
      share += (damped.share - share) * muffle;
    }
    acrossHand(side, head, share, shoulder.position, turnedPole, homeShift, held);
    // At a muffle of the timpani, the lowest point of the paw goes to the head. On the way, a paw
    // under the head goes up to it at once, so that it does not go into the kettle.
    if (damped?.kind === 'grip' && damped.touch !== null && muffle > 0) {
      const rise = damped.touch - lowestPoint(damped.paw, wrist, turn);
      wrist.y += rise > 0 ? rise : rise * muffle;
      // On the way to the muffle and back, the paw passes over the hoop (`FingersDamp.arc`).
      wrist.y += damped.arc * Math.sin(Math.PI * muffle);
    }
  } else if (side.kind === 'mallet' && fingers) {
    fingerHand(rig, hand, state.small);
  } else if (side.kind === 'mallet') {
    malletHand(rig, side, head, hand, shoulder.position, pole);
  } else if (side.kind === 'plate') {
    plateHand(rig, side, hand, state.damp, state.ring);
  } else if (side.kind === 'hold' && rig.switch && state.swap.held[0] === 1) {
    wrist.fromArray(rig.switch.tambourine.wrist);
    turn.fromArray(rig.switch.tambourine.hand);
    if (state.small.roll === 1) {
      const t = TAMBOURINE_HOLD;
      along.copy(wrist).sub(shoulder.position).normalize();
      swing.setFromAxisAngle(
        along,
        t.shake * Math.sin(2 * Math.PI * t.shakeRate * state.small.rollSec),
      );
      turn.premultiply(swing);
    }
  } else if (side.kind === 'hold') {
    wrist.fromArray(side.wrist);
    turn.fromArray(side.hand);
  } else if (side.kind === 'free' && side.steady) {
    wrist.fromArray(side.steady.wrist);
    turn.fromArray(side.steady.hand);
    if (damped?.kind === 'palm' && muffle > 0) {
      wrist.lerp(offset.fromArray(damped.wrist), muffle);
      turn.slerp(swing.fromArray(damped.hand), muffle);
    }
  } else if (damped?.kind === 'palm') {
    wrist.fromArray(damped.wrist);
    turn.fromArray(damped.hand);
  } else {
    wrist.copy(hanging);
    turn.copy(restHand);
  }
  // The triangle in the paw turns back around the pinch of the clip, so that it keeps its hang
  // while the paw stays in line with its forearm. At the trap table, the turn fades out, because
  // the places of the table hold the triangle as the bind pose does.
  if (side.kind === 'hold' && state.swap.held[0] === 0) {
    pieceTurn.slerpQuaternions(NO_TURN, piece.fromArray(side.piece), 1 - state.swap.table);
    setBoneRotation(rotations, MALLET_L, pieceTurn);
  }
  // A hold with keepPaw keeps each paw that holds a piece on the hand of the player, so that the
  // piece stays where the bind pose holds it in the closed paw.
  const keep = rig.hold.keepPaw && side.kind !== 'free' && side.kind !== 'plate';
  const swap = state.swap;
  let pawTurn: number | null = keep ? 0 : null;
  if (rig.switch && swap.table > 0) {
    const s = rig.switch;
    // The elbow points as on the hanging arm at the table (`writeArm()` below).
    playPole.fromArray(mixPole(hang.pole, pole, 1)).applyQuaternion(chest.rotation);
    tablePole.fromArray(mixPole(hang.pole, pole, 0)).applyQuaternion(chest.rotation);
    nowPole.fromArray(mixPole(hang.pole, pole, 1 - swap.table)).applyQuaternion(chest.rotation);
    const from = !left ? s.tableBeater : swap.toTambourine ? s.tableTriangle : s.tableTambourine;
    const to = !left ? s.tableBeater : swap.toTambourine ? s.tableTambourine : s.tableTriangle;
    const palm = tablePaw(
      s.pawBinds[which],
      arm,
      shoulder.position,
      from,
      to,
      swap.across,
      swap.table,
      left ? 0 : TAMBOURINE_HOLD.beaterArc * rig.headHeight,
      keep,
    );
    pawTurn = left || keep ? palm : null;
  }
  limitReach(arm, shoulder.position, wrist);

  armTask.arm = arm;
  armTask.shoulder = shoulder;
  armTask.wrist = wrist.lerpVectors(hanging, wrist, play);
  armTask.hand = mixRotation(restHand, turn, play, turn);
  armTask.pole = mixPole(hang.pole, pole, rig.switch ? play * (1 - state.swap.table) : play);
  writeArm(armTask, chest.rotation, rotations);
  // A paw with a mallet holds it also at rest and in the lift. The free paw keeps its fingers
  // open, also with the palm on a drum head.
  const curl =
    side.kind === 'free' ? 0 : fingers ? fingerCurl(state.small) : rig.hold.curl[left ? 0 : 1];
  writeCurl(arm, side.kind === 'mallet' ? curl : curl * play, rotations);
  return pawTurn;
}

/** The turn of a body paw at one place of a switch (design 5.3). */
interface PawKey {
  /** The turn of the body paw on its forearm from its bind (`bodyForearmTurn()`). */
  readonly paw: Quaternion;
  /** The turn of the paw in the plane of its palm, in radians (`palmTurnAngle()`). */
  palm: number;
}

const keyPlay: PawKey = { paw: new Quaternion(), palm: 0 };
const keyFrom: PawKey = { paw: new Quaternion(), palm: 0 };
const keyTo: PawKey = { paw: new Quaternion(), palm: 0 };
const keyTable: PawKey = { paw: new Quaternion(), palm: 0 };
const keyNow: PawKey = { paw: new Quaternion(), palm: 0 };
const keyTurn = new Quaternion();
const swingA = new Quaternion();
const swingB = new Quaternion();
const twistAxis = new Vector3();

/**
 * Writes the wrist and the hand of a paw at a switch (design 5.3) into the module values `wrist`
 * and `turn`, which enter with the play place, using `playPole`, `tablePole`, and `nowPole`. The
 * turn of the paw mixes in the frame of the body forearm ({@link mixPawKeys}), as the arm gate
 * measures it, so that the twist of the paw changes on a straight line between its places and the
 * twist bones do not turn over. `arc` is in meters. Returns the turn in the plane of the palm, in
 * radians.
 */
function tablePaw(
  bind: PawBind,
  arm: ArmRig,
  joint: Vector3,
  from: PawPlace,
  to: PawPlace,
  across: number,
  table: number,
  arc: number,
  keep: boolean,
): number {
  twistAxis.fromArray(bind.fore).normalize();
  pawKey(bind, arm, joint, wrist, playPole, turn, keyPlay, keep);
  grip.fromArray(from.wrist);
  pawKey(bind, arm, joint, grip, tablePole, strikeHand.fromArray(from.hand), keyFrom);
  grip.fromArray(to.wrist);
  pawKey(bind, arm, joint, grip, tablePole, strikeHand.fromArray(to.hand), keyTo);
  mixPawKeys(keyFrom, keyTo, across, keyTable);
  mixPawKeys(keyPlay, keyTable, table, keyNow);
  grip.fromArray(from.wrist).lerp(offset.fromArray(to.wrist), across);
  wrist.lerp(grip, table);
  wrist.z -= arc * Math.sin(Math.PI * table);
  limitReach(arm, joint, wrist);
  armJoints(arm, joint, wrist, nowPole);
  // The hand of the player that gives the mixed body paw: the body paw is the hand times the
  // turn in the plane of the palm times the bind of the paw (`poseBodyBones()`).
  bodyForearmTurn(bind, joint, joints.elbow, joints.wrist, turn)
    .multiply(keyNow.paw)
    .multiply(keyTurn.fromArray(bind.paw).invert())
    .multiply(keyTurn.setFromAxisAngle(X_AXIS, -keyNow.palm));
  return keyNow.palm;
}

/** Solves the joints of an arm into the module value `joints`. `pole` is in the model axes. */
function armJoints(arm: ArmRig, joint: Vector3, at: Vector3, pole: Vector3): void {
  const upper = arm.bind.upperLength;
  const lower = arm.bind.lowerLength;
  solveTwoBone(joint, corner.copy(at), upper, lower, pole, joints);
}

/**
 * Finds the turn of a body paw on its forearm (`out`). `pole` is in the model axes, and `hand` is
 * the world rotation of the hand of the player.
 */
function pawKey(
  bind: PawBind,
  arm: ArmRig,
  joint: Vector3,
  at: Vector3,
  pole: Vector3,
  hand: Quaternion,
  out: PawKey,
  keep = false,
): void {
  armJoints(arm, joint, limitReach(arm, joint, along.copy(at)), pole);
  forearm.subVectors(joints.wrist, joints.elbow).normalize();
  out.palm = keep ? 0 : palmTurnAngle(arm.side, hand, forearm);
  bodyForearmTurn(bind, joint, joints.elbow, joints.wrist, out.paw)
    .invert()
    .multiply(hand)
    .multiply(keyTurn.setFromAxisAngle(X_AXIS, out.palm))
    .multiply(keyTurn.fromArray(bind.paw));
}

/**
 * Mixes two turns of the body paw: the twist around the bind forearm goes on a straight line
 * between -π and π, and the bend of the wrist mixes on its own, because a mix of two bends has no
 * twist. `share` is the weight of `b`, from 0 to 1, and `out` must not be `a` or `b`.
 */
function mixPawKeys(a: PawKey, b: PawKey, share: number, out: PawKey): void {
  const twistA = twistAngle(a.paw, twistAxis);
  const twistB = twistAngle(b.paw, twistAxis);
  swingA.copy(a.paw).multiply(keyTurn.setFromAxisAngle(twistAxis, -twistA));
  swingB.copy(b.paw).multiply(keyTurn.setFromAxisAngle(twistAxis, -twistB));
  out.paw
    .slerpQuaternions(swingA, swingB, share)
    .multiply(keyTurn.setFromAxisAngle(twistAxis, twistA + (twistB - twistA) * share));
  out.palm = a.palm + (b.palm - a.palm) * share;
}

/**
 * Gives the curl of the right fingers on the held tambourine, in radians
 * (`TAMBOURINE_HOLD.curls`): open fingertips for a soft note, bunched fingers for a middle note,
 * and a loose fist for a loud note.
 */
function fingerCurl(small: SmallState): number {
  const t = TAMBOURINE_HOLD;
  if (small.roll === 0 || small.loudness < t.soft) {
    return t.curls[0];
  }
  return small.loudness < t.loud ? t.curls[1] : t.curls[2];
}

/**
 * Writes the module values `wrist` and `turn` for the right paw that strikes the held tambourine
 * (design 5.3).
 */
function fingerHand(rig: PercussionRig, hand: StrikeState, small: SmallState): void {
  const s = rig.switch;
  if (!s) {
    return;
  }
  const t = TAMBOURINE_HOLD;
  turn.fromArray(s.fingerHand);
  level.fromArray(s.head.normal);
  let height = hand.height;
  if (small.roll === 0) {
    swing.setFromAxisAngle(level, t.thumbAt + (small.rollShare - 0.5) * t.thumbArc);
    head
      .fromArray(s.toRight)
      .applyQuaternion(swing)
      .multiplyScalar(t.thumbRadius)
      .add(top.fromArray(s.head.point));
    height = 0;
  } else if (small.roll === 1 || !small.onHead) {
    head.fromArray(s.toRight).multiplyScalar(t.rimSpot).add(top.fromArray(s.head.point));
    height = rig.hold.sizes.rest;
  } else {
    // The first strike on the head comes from its own spot. The target of the beater before it
    // does not change it.
    head.fromArray(small.fromHead ? hand.point : small.point);
  }
  head.addScaledVector(level, height);
  wrist.copy(head).sub(offset.fromArray(s.tip).applyQuaternion(turn));
}

/**
 * Writes the arms and the fingers of a percussion player (design 5.3, 4.7). `weight` is the eased
 * weight of the playing pose, with 0 as the rest pose (design 5.2, 5.5).
 */
export function posePercussion(
  rig: PercussionRig,
  frames: TorsoFrames,
  state: PercussionState,
  weight: number,
  rotations: Float32Array,
  turns: PawTurns,
): void {
  turns.pawTurnL = poseHand(rig, 'L', state, frames.chest, weight, rotations);
  turns.pawTurnR = poseHand(rig, 'R', state, frames.chest, weight, rotations);
}

/**
 * The turns of the paws in the planes of their palms (`AnimalPose`), or `null` for the turn of the
 * body.
 */
interface PawTurns {
  pawTurnL: number | null;
  pawTurnR: number | null;
}

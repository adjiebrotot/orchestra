import type { Vec3 } from '../models/tuples.ts';
import { CONDUCTOR_OWNER } from './clearance.ts';
import type { WindowMusic } from './music.ts';
import type { StageSubjects, Subject } from './subjects.ts';

interface HeroSeat {
  readonly seat: number;
  /** The number of the player in its seat: 0 is the principal player. */
  readonly player: number;
  readonly head: Vec3;
}

const heroSeats = new WeakMap<StageSubjects, ReadonlyMap<number, HeroSeat>>();

function seatsOf(subjects: StageSubjects): ReadonlyMap<number, HeroSeat> {
  const known = heroSeats.get(subjects);
  if (known) {
    return known;
  }

  const seats = new Map<number, HeroSeat>();
  for (const [seat, players] of subjects.seats.entries()) {
    for (const p of players?.players ?? []) {
      seats.set(p.sights.owner, { seat, player: p.player, head: p.sights.head });
    }
  }
  heroSeats.set(subjects, seats);
  return seats;
}

/**
 * Chooses the hero among `owners`, by their index in `SceneLayout.players` (design 5.6). In one
 * seat, the principal player wins, as the first chair leads its section.
 */
function bestOf(
  subjects: StageSubjects,
  window: WindowMusic,
  owners: Iterable<number>,
  point: Vec3,
): number | null {
  const seats = seatsOf(subjects);
  let best: number | null = null;
  let bestScore = -Infinity;
  for (const owner of owners) {
    const at = seats.get(owner);
    if (!at) {
      continue;
    }
    const lead = window.lead[at.seat] ? 1 : 0;
    const activity = window.activity[at.seat] ?? 0;
    const near = Math.hypot(at.head[0] - point[0], at.head[2] - point[2]);
    // The lead first, then the activity, then the principal, then the nearest head.
    const score = lead * 1e6 + Math.round(activity * 1e3) * 1e2 - at.player * 10 - near;
    if (score > bestScore) {
      bestScore = score;
      best = owner;
    }
  }
  return best;
}

/**
 * Chooses the hero of a close shot (design 5.6): the player whose nearer eye takes the focus, as
 * its index in `SceneLayout.players`, `CONDUCTOR_OWNER`, or `null`.
 */
export function subjectHero(
  subjects: StageSubjects,
  window: WindowMusic,
  subject: Subject,
): number | null {
  const { members, reach, target, tops, eyes } = subject;
  if (members.length === 1 && members[0] === CONDUCTOR_OWNER) {
    return CONDUCTOR_OWNER;
  }
  // A subject with eyes frames the heads of its tops. The view over the shoulder has no eyes: it
  // frames the players in a sphere around the target.
  const seats = seatsOf(subjects);
  const framed = (head: Vec3): boolean =>
    eyes
      ? tops.some((top) => Math.hypot(top[0] - head[0], top[2] - head[2]) < 0.01)
      : reach <= 0 || Math.hypot(head[0] - target[0], head[2] - target[2]) <= reach;
  const inFrame = members.filter((owner) => {
    const head = seats.get(owner)?.head;
    return !!head && framed(head);
  });
  return bestOf(subjects, window, inFrame.length > 0 ? inFrame : members, target);
}

/**
 * Chooses the hero of a wide or a high shot (design 5.6). The aperture of a wide view is closed,
 * so the full stage stays sharp, and the hero only names the player that the music follows.
 */
export function leadHero(
  subjects: StageSubjects,
  window: WindowMusic,
  target: Vec3,
): number | null {
  return bestOf(subjects, window, seatsOf(subjects).keys(), target);
}

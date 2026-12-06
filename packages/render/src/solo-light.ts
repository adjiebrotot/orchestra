import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { defaultAim } from './light-pool.ts';
import type { LightAim, StagePair } from './light-pool.ts';

/**
 * The light of a solo (design 2.4, 4.5). Derived only from the solo flags and the layout, so a
 * seek, a pause, or a mute keeps it.
 */
export const SOLO_LIGHT = {
  /** The room around a player, in meters, for the body, the chair, and the instrument. */
  margin: 0.8,
  /**
   * The radius of the pool as a multiple of the half size plus the margin. With 1.6, a player at
   * the edge of the box keeps 0.8 or more of the light of the pool center.
   */
  cover: 1.6,
  /** In meters: the pool of one player. */
  minRadius: 1.6,
  /**
   * The part of the light kept far from the pool during a solo. In Boulanger, a cello solo lowers
   * the conductor from 85 to 39 and the first violins from 80 to 27; with 0.4, they kept 50 and
   * 38.
   */
  floor: 0.25,
  /** The extra light of the key light at the center of the solo pool, as a part of its light. */
  boost: 0.85,
  /**
   * The time constant of the ease, in seconds (95% in 3 time constants). With reduced motion, the
   * lights move at once.
   */
  easeSec: 0.25,
} as const;

/**
 * Gives the aim of the stage lights for the soloed seats of `Score.seats` (design 2.4, 4.5), or
 * the default aim when no soloed seat has players. The pool loses its long reach toward the back,
 * so the back rows outside the pool step back too.
 */
export function soloAim(layout: SceneLayout, soloed: readonly boolean[]): LightAim {
  const podium = layout.conductor ? layout.podium : null;
  const free = defaultAim(layout.stageSide, podium);
  const places = layout.players
    .filter((player) => soloed[player.cast.seatIndex] === true)
    .map((player) => player.position);
  if (places.length === 0) {
    return free;
  }

  const xs = places.map(([x]) => x);
  const zs = places.map(([, , z]) => z);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minZ, maxZ] = [Math.min(...zs), Math.max(...zs)];
  const center: StagePair = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const radius: StagePair = [
    coverRadius((maxX - minX) / 2, free.radius[0]),
    coverRadius((maxZ - minZ) / 2, free.radius[1]),
  ];

  return {
    center,
    radius,
    reachBack: radius[1],
    spot: center,
    spotRadius: radius,
    boost: SOLO_LIGHT.boost,
    floor: SOLO_LIGHT.floor,
    beam: center,
  };
}

function coverRadius(half: number, most: number): number {
  const { margin, cover, minRadius } = SOLO_LIGHT;
  return Math.min(most, Math.max(minRadius, (half + margin) * cover));
}

/**
 * Gives the exponential ease share from 0 to 1 for `dtSec` in seconds, or 1 with reduced motion
 * (design 2.4).
 */
export function easeShare(dtSec: number, reducedMotion: boolean): number {
  if (reducedMotion) {
    return 1;
  }

  return 1 - Math.exp(-Math.max(0, dtSec) / SOLO_LIGHT.easeSec);
}

/** Moves an aim of the stage lights linearly toward `to` by `share`, from 0 to 1. */
export function easeAim(from: LightAim, to: LightAim, share: number): LightAim {
  const mix = (a: number, b: number): number => a + (b - a) * share;
  const pair = (a: StagePair, b: StagePair): StagePair => [mix(a[0], b[0]), mix(a[1], b[1])];

  return {
    center: pair(from.center, to.center),
    radius: pair(from.radius, to.radius),
    reachBack: mix(from.reachBack, to.reachBack),
    spot: pair(from.spot, to.spot),
    spotRadius: pair(from.spotRadius, to.spotRadius),
    boost: mix(from.boost, to.boost),
    floor: mix(from.floor, to.floor),
    beam: pair(from.beam, to.beam),
  };
}

/** Gives the largest absolute difference between two aims, used to stop the ease when small. */
export function aimGap(a: LightAim, b: LightAim): number {
  const pairs = [
    [a.center, b.center],
    [a.radius, b.radius],
    [a.spot, b.spot],
    [a.spotRadius, b.spotRadius],
    [a.beam, b.beam],
  ] as const;

  let gap = Math.max(
    Math.abs(a.boost - b.boost),
    Math.abs(a.floor - b.floor),
    Math.abs(a.reachBack - b.reachBack),
  );
  for (const [p, q] of pairs) {
    gap = Math.max(gap, Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]));
  }
  return gap;
}

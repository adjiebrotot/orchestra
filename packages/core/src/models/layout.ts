import { ROW_GEOMETRY } from '../seating/geometry.ts';
import type { PlayerCast } from './cast.ts';
import type { Vec3 } from './tuples.ts';

/** Design 5.1. */
export interface PlayerPlace {
  readonly position: Vec3;
  /** In radians around y; 0 faces -z (the back). */
  readonly facing: number;
  readonly cast: PlayerCast;
}

export interface StandPlace {
  readonly position: Vec3;
  /** In radians around y. */
  readonly facing: number;
  /** In meters above the floor (`standDeskHeight()` of `models/props.ts`). */
  readonly deskHeight: number;
  /**
   * The indices in `SceneLayout.players` of the players who read from it. Its sheet prints their
   * part (design 4.5, sheet music).
   */
  readonly readers: readonly number[];
}

/** Design 4.5. */
export interface RiserLevel {
  /** 0 is the lowest level, at the front. */
  readonly level: number;
  /** In meters. */
  readonly radius: number;
  /** In meters above the stage top. */
  readonly height: number;
  /** Half the angle of the arc centered on 0°, in radians. */
  readonly halfAngle: number;
}

/** Design 4.5. */
export interface ConductorPlace {
  /** On the podium top under the middle of the bear. */
  readonly position: Vec3;
  /** In radians around y; 0 faces -z. */
  readonly facing: number;
}

/** The positions of the scene for one `Score` (design 5.1). */
export interface SceneLayout {
  /** In meters (design 4.5). */
  readonly stageSide: number;
  /**
   * The center of the seat arcs. The podium stands here only when {@link conductor} is present
   * (design 4.5).
   */
  readonly podium: Vec3;
  /**
   * `null` for a chamber group, which has no conductor or podium (design 4.2). Not in {@link
   * players}.
   */
  readonly conductor: ConductorPlace | null;
  readonly players: readonly PlayerPlace[];
  readonly stands: readonly StandPlace[];
  readonly risers: readonly RiserLevel[];
}

/** Design 4.5. */
export const SEATED_ARC = ROW_GEOMETRY.seatArc;

/** Design 4.5. */
export const FIRST_ROW_RADIUS = ROW_GEOMETRY.firstRowRadius;

/**
 * In meters. It keeps 0.1 m from the chair back of the row in front at a 1.2 m row step (design
 * 4.5).
 */
export const STAND_DISTANCE = 0.65;

/**
 * Places a player on an arc around `podium` (design 4.5); `angle` 0 points to -z and negative is
 * left.
 */
export function seatAt(
  podium: Vec3,
  angle: number,
  radius: number,
): Pick<PlayerPlace, 'position' | 'facing'> {
  return {
    position: [
      podium[0] + radius * Math.sin(angle),
      podium[1],
      podium[2] - radius * Math.cos(angle),
    ],
    facing: Math.PI - angle,
  };
}

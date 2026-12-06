/** The pose of one animal for one frame (design 5.1). */
export interface AnimalPose {
  /**
   * One quaternion (x, y, z, w) for each bone, in the order of `BONE_NAMES` (4.7). Each rotation
   * is relative to the parent bone, and the bind pose has no rotation.
   */
  readonly rotations: Float32Array;
  readonly rootOffset: readonly [number, number, number];
  /**
   * The move of the `slide` bone from its bind place, in meters, in the axes of its parent bone
   * `instrument`: the trombone slide or the piano damper pedal (4.6, 5.3).
   */
  readonly slideOffset: readonly [number, number, number];
  /**
   * The move of the `instrument` bone from its bind place, in meters, in the axes of its parent
   * bone (5.2).
   */
  readonly instrumentOffset?: readonly [number, number, number];
  /**
   * The turn of the left paw in the plane of its palm, in radians, in place of `PAW_TURN` of
   * `models/body-rig.ts` (4.4, 5.2, 5.3), or `null` for that turn.
   */
  readonly pawTurnL?: number | null;
  /**
   * The turn of the right paw in the plane of its palm, in radians, in place of `PAW_TURN` of
   * `models/body-rig.ts` (4.4, 5.3), or `null` for that turn.
   */
  readonly pawTurnR?: number | null;
  /**
   * The bend of the right paw off the line of its forearm, in radians, after the turn of the
   * retarget toward the forearm (4.4, 5.3, 5.4). A pose with no value takes 0.
   */
  readonly pawBendR?: number;
  /**
   * The bend of each digit in radians, the five digits of the left paw first, from the thumb side
   * (4.4, 5.3). A positive bend turns the claw down toward the palm.
   */
  readonly digits?: Float32Array | null;
  /** 0 is open eyes, and 1 is closed eyes. */
  readonly blink: number;
  /**
   * The press level of each piano key from A0 to C8: 0 is up, and 1 is at the key bottom
   * (4.6, 5.3).
   */
  readonly keys?: Float32Array | null;
  /**
   * Two values for each harp string from the bass string: the swing as a share of a loudest pluck,
   * and the round share of its form (4.6, 5.3).
   */
  readonly strings?: Float32Array | null;
  /**
   * The notch of each harp pedal in the order of `HARP_PEDALS.order`: -1 is flat, 0 is natural,
   * and 1 is sharp (4.6, 5.3).
   */
  readonly pedals?: Float32Array | null;
  /**
   * The place of each switched piece in the order of `SWITCHED_PIECES`: 1 is in the paw, and 0 is
   * on the trap table (4.6, 5.3).
   */
  readonly held?: Float32Array | null;
}

/** The poses of the scene for one frame (design 5.1). */
export interface ScenePose {
  /** One entry for each player, in the order of `SceneLayout.players`. */
  readonly players: readonly AnimalPose[];
  /** The pose of the conductor, or `null` for a chamber group with no conductor (design 4.2). */
  readonly conductor: AnimalPose | null;
}

/** The play state. It changes on play, pause, stop, and a seek during play (design 5.1, 5.2). */
export interface Transport {
  readonly playing: boolean;
  /** Wall clock seconds of the last play, pause, or stop. `null` before the first play. */
  readonly changedAtWall: number | null;
  /**
   * The transport before the last change, or `null` for the rest pose, so that a lift or a
   * lowering starts from where the instruments were at the change (design 5.2).
   */
  readonly before: Transport | null;
  /**
   * The song time in seconds of the first sound of the last play (design 5.2, 6.5). The count-in
   * runs before it.
   */
  readonly startSec: number;
  /**
   * True when a seek during play set `startSec`, so the pose gives no count-in (design 5.4, 6.5).
   * A pause keeps the value of its play.
   */
  readonly seekStart: boolean;
  /** True for the pause at the song end, after which the conductor bows (design 5.4, 6.5). */
  readonly endedAtSong: boolean;
  /**
   * The time in seconds that the instruments stay up after a pause: `REST_TIMES.hold`, or 0 after
   * a pause in the count-in (5.2).
   */
  readonly holdSec: number;
  /**
   * For a play, the wall clock seconds from the play to its first sound (5.2), or `Infinity` for
   * no limit. A pause keeps the value of its play.
   */
  readonly leadSec: number;
}

/** The mute and solo result of one seat (design 5.5, 6.6). */
export interface SeatAudibility {
  readonly audible: boolean;
  /** Wall clock seconds of the last change. */
  readonly changedAtWall: number;
  /**
   * The audibility before the last change, or `null` for a seat that sounded, so that a lift or a
   * lowering starts from where the instruments were at the change (design 5.5).
   */
  readonly before: SeatAudibility | null;
}

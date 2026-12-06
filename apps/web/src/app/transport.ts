import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { REST_TIMES, seatSettled, transportSettled } from '@pawchestra/core/pose/rest.ts';
import type { SeatAudibility, Transport } from '@pawchestra/core/pose/types.ts';

/** The transport before the first play (design 5.2). */
export const NOT_STARTED: Transport = {
  playing: false,
  changedAtWall: null,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: REST_TIMES.hold,
  leadSec: Number.POSITIVE_INFINITY,
};

export function startPoint(songTime: number, durationSec: number): number {
  return songTime >= durationSec ? 0 : Math.max(0, songTime);
}

/**
 * Changes the transport on play or pause (design 5.1, 5.2). It keeps the prior transport while
 * the players still move, so that the instruments do not jump, and it trims the settled chains. A
 * pause during the count-in drops `holdSec` to 0. `wallTime` and `leadSec` are in wall seconds.
 */
export function changeTransport(
  transport: Transport,
  playing: boolean,
  wallTime: number,
  songTime: number,
  leadSec = Number.POSITIVE_INFINITY,
): Transport {
  if (transport.playing === playing) {
    return transport;
  }
  const before =
    transport.before && transportSettled(transport, wallTime)
      ? { ...transport, before: null }
      : transport;
  if (playing) {
    return {
      playing,
      changedAtWall: wallTime,
      before,
      startSec: songTime,
      seekStart: false,
      endedAtSong: false,
      holdSec: REST_TIMES.hold,
      leadSec,
    };
  }
  return {
    playing,
    changedAtWall: wallTime,
    before,
    startSec: transport.startSec,
    seekStart: transport.seekStart,
    endedAtSong: false,
    holdSec: songTime <= transport.startSec ? 0 : REST_TIMES.hold,
    leadSec: transport.leadSec,
  };
}

/**
 * Changes the audibility of the seats at `wallTime` in wall seconds, and trims the settled chains
 * (design 5.5, 6.6).
 */
export function changeAudibility(
  audibility: SeatAudibility | undefined,
  audible: boolean,
  wallTime: number,
): SeatAudibility | undefined {
  const wasAudible = audibility ? audibility.audible : true;
  if (wasAudible === audible) {
    return audibility;
  }
  let before = audibility ?? null;
  if (before?.before && seatSettled(before, wallTime)) {
    before = { ...before, before: null };
  }
  return { audible, changedAtWall: wallTime, before };
}

export interface PlayState {
  readonly transport: Transport;
  /**
   * True after a play until `Player.now()` drops below `durationSec`: on a replay from the end,
   * the old audio anchor still reports the end time for a few frames (design 6.5, 6.8).
   */
  readonly endPending: boolean;
}

export const STOPPED: PlayState = { transport: NOT_STARTED, endPending: false };

export function setPlaying(
  state: PlayState,
  playing: boolean,
  wallTime: number,
  songTime: number,
  leadSec = Number.POSITIVE_INFINITY,
): PlayState {
  const transport = changeTransport(state.transport, playing, wallTime, songTime, leadSec);
  if (transport === state.transport) {
    return state;
  }
  return { transport, endPending: playing };
}

/** Pauses the transport when `songTime` reaches `durationSec` (design 6.5). */
export function followSongTime(
  state: PlayState,
  songTime: number,
  durationSec: number,
  wallTime: number,
): PlayState {
  if (!state.transport.playing) {
    return state;
  }
  if (songTime < durationSec) {
    return state.endPending ? { transport: state.transport, endPending: false } : state;
  }
  if (state.endPending) {
    return state;
  }
  // The transport records the stop at the song end, so the conductor bows (design 5.4).
  const stopped = changeTransport(state.transport, false, wallTime, songTime);
  return { transport: { ...stopped, endedAtSong: true }, endPending: false };
}

interface PlayStart {
  readonly state: PlayState;
  /** In song seconds (design 6.5). */
  readonly countInSec: number;
}

/** Starts play with one shared count-in for the poses and the `Player` (design 5.2, 5.4, 6.5). */
export function startPlay(
  state: PlayState,
  songTime: number,
  durationSec: number,
  beats: Float64Array,
  wallTime: number,
  speed: number,
): PlayStart {
  const start = startPoint(songTime, durationSec);
  const countInSec = countInAt(beats, start).lengthSec;
  return {
    state: setPlaying(state, true, wallTime, start, countInSec / speed),
    countInSec,
  };
}

/**
 * Updates `startSec` during play and sets `seekStart`, so that the pose skips the nod of the
 * count-in and the lift of the baton (design 5.2, 5.4, 6.5).
 */
export function seekPlayState(state: PlayState, songSec: number): PlayState {
  if (!state.transport.playing) {
    return state;
  }
  return {
    transport: { ...state.transport, startSec: songSec, seekStart: true },
    endPending: state.endPending,
  };
}

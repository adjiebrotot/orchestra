/**
 * A clock anchor: the song time at the start of a block. The processor sends one when a transport
 * change takes effect, and one each second.
 */
export interface ClockAnchor {
  /** AudioContext seconds at the block start. */
  readonly contextTime: number;
  /** Song seconds at that block start. */
  readonly songTime: number;
  /** 0 while paused. */
  readonly rate: number;
  /**
   * The number of the score in the engine, from 1. The `Player` ignores the anchors of an older
   * score (design 6.7).
   */
  readonly load: number;
}

/** The fields of `AudioTimestamp` that the clock reads. */
interface OutputTimestamp {
  readonly contextTime: number;
  readonly performanceTime: number;
}

/**
 * The time window of the anchor list, in context seconds (design 6.7). It is longer than the
 * largest output latency.
 */
const ANCHOR_WINDOW_SEC = 1;

/**
 * Calculates the context time that the listener hears now, in seconds, from `getOutputTimestamp()`
 * (design 6.7). The `performance.now()` difference makes the value smooth between updates.
 */
export function heardTimeFromTimestamp(timestamp: OutputTimestamp, performanceNow: number): number {
  return timestamp.contextTime + (performanceNow - timestamp.performanceTime) / 1000;
}

/**
 * Calculates the context time that the listener hears now, in seconds, from the latency values
 * (design 6.7).
 */
export function heardTimeFromLatency(
  currentTime: number,
  outputLatency: number,
  baseLatency: number,
): number {
  return currentTime - (outputLatency > 0 ? outputLatency : baseLatency);
}

/**
 * Chooses the heard context time from the two methods of design 6.7. Firefox calculates its
 * timestamp from `currentTime - outputLatency`, and it moves `performanceTime` back by the same
 * latency. Thus the timestamp method gives `currentTime` and loses the latency. A timestamp
 * method that is later than the latency method by more than half of the output latency does not
 * include the latency, so the function uses the latency method.
 */
export function chooseHeardTime(
  fromTimestamp: number,
  fromLatency: number,
  outputLatency: number,
): number {
  if (outputLatency > 0 && fromTimestamp - fromLatency > outputLatency / 2) {
    return fromLatency;
  }
  return fromTimestamp;
}

/**
 * Calculates the song time in seconds at `heardTime` from `anchors` in the order of arrival. The
 * old anchor stays in effect until the listener hears the block of the new one. In the count-in
 * of a play, the song time is below 0 (design 6.5).
 */
export function songTimeAt(
  anchors: readonly ClockAnchor[],
  heardTime: number,
  durationSec: number,
): number {
  const anchor = anchors.findLast((item) => item.contextTime <= heardTime) ?? anchors[0];
  if (!anchor) {
    return 0;
  }
  const songTime = anchor.songTime + Math.max(0, heardTime - anchor.contextTime) * anchor.rate;
  return Math.min(songTime, durationSec);
}

/** Adds an anchor, and removes the anchors that can no longer be in effect. */
export function addAnchor(anchors: readonly ClockAnchor[], anchor: ClockAnchor): ClockAnchor[] {
  const list = [...anchors, anchor];
  const cutoff = anchor.contextTime - ANCHOR_WINDOW_SEC;
  const first = list.findLastIndex((item) => item.contextTime <= cutoff);
  return first > 0 ? list.slice(first) : list;
}

/**
 * Adds an anchor of the current score `load`, and ignores an anchor of an older score that arrived
 * after the `Player` cleared its list (design 6.7).
 */
export function addScoreAnchor(
  anchors: readonly ClockAnchor[],
  anchor: ClockAnchor,
  load: number,
): readonly ClockAnchor[] {
  return anchor.load === load ? addAnchor(anchors, anchor) : anchors;
}

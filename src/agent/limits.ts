/** The limits of the agent tools (design 12.5). */
export const AGENT_LIMITS = {
  /** The calls of all tools in one minute: a stop for a loop of an agent. */
  callsPerMinute: 60,
  /** The new pieces in one minute, because a new piece builds a scene (design 7.2). */
  loadsPerMinute: 6,
  /** The saves, the visibility changes, and the downloads in one minute. */
  writesPerMinute: 4,
  /** The largest result, in characters of JSON: the budget of Chrome (design 12.2). */
  outputChars: 1500,
  /** The rows of one page of a list. */
  listRows: 10,
  /** The problems of a score text in one result. */
  problems: 10,
  /** The longest URL of a MIDI file, in characters. */
  urlChars: 2000,
  /** The longest load of a MIDI file from a URL, in seconds. */
  fetchSeconds: 20,
  /** The longest wait for an answer in a dialog, in seconds. */
  confirmSeconds: 120,
  /** The time that the agent chip shows after a call, in seconds. */
  chipSeconds: 6,
  /** The wait for the audio context after a resume, in milliseconds. */
  resumeWaitMs: 300,
} as const;

/** The kind of a call for the limits: each call, a new piece, or a write. */
export type CallKind = 'call' | 'load' | 'write';

/** The counts of the calls in the current window of one minute. */
export interface CallWindow {
  /** The start of the window, in milliseconds. */
  readonly startMs: number;
  /** The calls of each kind in the window. */
  readonly counts: Readonly<Record<CallKind, number>>;
}

/** The length of the window of the limits, in milliseconds. */
const WINDOW_MS = 60_000;

/** The largest number of calls of each kind in one window. */
const PER_WINDOW: Readonly<Record<CallKind, number>> = {
  call: AGENT_LIMITS.callsPerMinute,
  load: AGENT_LIMITS.loadsPerMinute,
  write: AGENT_LIMITS.writesPerMinute,
};

/** The window before the first call. */
export const NO_CALLS: CallWindow = { startMs: 0, counts: { call: 0, load: 0, write: 0 } };

/** The result of {@link allowCall}. */
export interface CallCount {
  /** The window with the call, or the old window when the call goes over a limit. */
  readonly window: CallWindow;
  /** The wait until the next window in whole seconds, or `null` when the call can run. */
  readonly retryAfterSec: number | null;
}

/**
 * Counts a call in a fixed window of one minute (design 12.5). Each call counts as `call`, and a
 * new piece or a write also counts as its kind. It reads no clock.
 *
 * @param window The window of the earlier calls.
 * @param nowMs The time of the call, in milliseconds.
 * @param kind `load` or `write` for such a call, or `call` for each other call.
 * @returns The new window, and the wait when the call goes over a limit.
 */
export function allowCall(window: CallWindow, nowMs: number, kind: CallKind): CallCount {
  const current = nowMs - window.startMs >= WINDOW_MS ? { ...NO_CALLS, startMs: nowMs } : window;
  const counts = { ...current.counts, call: current.counts.call + 1 };
  if (kind !== 'call') {
    counts[kind] += 1;
  }
  if (counts.call > PER_WINDOW.call || counts[kind] > PER_WINDOW[kind]) {
    const retryAfterSec = Math.max(1, Math.ceil((current.startMs + WINDOW_MS - nowMs) / 1000));
    return { window: current, retryAfterSec };
  }
  return { window: { startMs: current.startMs, counts }, retryAfterSec: null };
}

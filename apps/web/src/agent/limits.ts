/** The limits of the agent tools (design 12.5). */
export const AGENT_LIMITS = {
  callsPerMinute: 60,
  loadsPerMinute: 6,
  writesPerMinute: 4,
  /** In characters of JSON: the budget of Chrome (design 12.2). */
  outputChars: 1500,
  listRows: 10,
  problems: 10,
  urlChars: 2000,
  fetchSeconds: 20,
  confirmSeconds: 120,
  chipSeconds: 6,
  resumeWaitMs: 300,
} as const;

export type CallKind = 'call' | 'load' | 'write';

export interface CallWindow {
  /** In milliseconds. */
  readonly startMs: number;
  readonly counts: Readonly<Record<CallKind, number>>;
}

const WINDOW_MS = 60_000;

const PER_WINDOW: Readonly<Record<CallKind, number>> = {
  call: AGENT_LIMITS.callsPerMinute,
  load: AGENT_LIMITS.loadsPerMinute,
  write: AGENT_LIMITS.writesPerMinute,
};

export const NO_CALLS: CallWindow = { startMs: 0, counts: { call: 0, load: 0, write: 0 } };

interface CallCount {
  readonly window: CallWindow;
  /** In whole seconds, or `null` when the call can run. */
  readonly retryAfterSec: number | null;
}

/** Counts a call in a fixed window of one minute, with `nowMs` in milliseconds (design 12.5). */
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

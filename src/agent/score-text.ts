import type { AgentTools } from '../app/agent-controls.ts';
import type { Problem } from '@pawchestra/core/contract/api.ts';
import { normalizeScore, scoreLines, sliceBars } from '@pawchestra/core/notation/bars.ts';
import { readScore } from '@pawchestra/core/notation/engine.ts';
import { transcribeSteps } from '@pawchestra/core/notation/from-midi.ts';
import { SCORE_LIMITS, readHeader } from '@pawchestra/core/notation/profile.ts';
import { scoreMidi } from '@pawchestra/core/notation/to-midi.ts';
import type { ScoreSystem } from '@pawchestra/core/notation/types.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';

// The score code of the agent tools: the checks of a score text and the text of MIDI bytes
// (design 12.4). It loads at the first use of `play_abc` or `get_score_text`, and it shares the
// modules of `notation/` and abcjs with the chunk `sheet` (design 10.10).

/** The result of {@link checkText}: the text that plays with its bytes, or the problems. */
export type TextCheck =
  | {
      readonly ok: true;
      /** The text in the layout of the profile, which plays. */
      readonly text: string;
      readonly title: string;
      readonly bytes: Uint8Array;
    }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/**
 * Runs the checks of `checkScore()` (design 11.4) up to the MIDI bytes: the size, the profile,
 * the syntax, and the bars. The file rules of the last step run when the page shows the bytes, as
 * for each file (`openFile()`), so that the chunk imports no module of the first download.
 *
 * @param text The score text.
 * @returns The bytes, or the problems.
 */
function checkUpToBytes(text: string): TextCheck {
  if (text.length > SCORE_LIMITS.chars) {
    const message = `The score text has ${text.length} characters. The limit is ${SCORE_LIMITS.chars}.`;
    return { ok: false, problems: [{ line: 1, column: 1, code: 'size', message }] };
  }
  const header = readHeader(text);
  const lines = scoreLines(text);
  const profile = [...header.problems, ...lines.problems];
  if (profile.length > 0) {
    return { ok: false, problems: profile };
  }
  const read = readScore(text);
  if (!read.tune) {
    return { ok: false, problems: read.problems };
  }
  const { bytes } = scoreMidi(read.tune);
  return { ok: true, text, title: read.tune.header.title, bytes };
}

/**
 * Checks a score text of an agent and makes its MIDI bytes (design 12.4). The text runs through
 * the checks as it is, so that each problem names a line of the text of the agent. A text whose
 * only problems are of the layout runs again after `normalizeScore()`, as on the server (11.8).
 *
 * @param text The score text.
 * @returns The text that plays with its bytes, or the problems.
 */
export function checkText(text: string): TextCheck {
  const first = checkUpToBytes(text);
  if (first.ok || !first.problems.every((problem) => problem.code === 'layout')) {
    return first;
  }
  return checkUpToBytes(normalizeScore(text));
}

/**
 * Writes the score text of MIDI bytes with `transcribe()` (design 11.3), in slices of the main
 * thread.
 *
 * @param bytes The MIDI bytes.
 * @param names The name of each seat, as in the seat list (2.8).
 * @param tools The functions of the first download.
 * @returns The steps, which give the text, or `null` for a file above `SCORE_LIMITS` or bytes
 *   that the file rules refuse.
 */
export function* transcribeBytes(
  bytes: Uint8Array,
  names: readonly string[],
  tools: AgentTools,
): Steps<string | null> {
  const built = yield* tools.timelineSteps(bytes);
  if (!built.ok) {
    return null;
  }
  const seating = yield* tools.seatSteps(built.timeline);
  const transcript = yield* transcribeSteps(built.timeline, seating, names);
  return transcript?.text ?? null;
}

/** A range of bars of a score text that fits one result (design 12.4). */
interface BarPage {
  /** The header and the systems of the range: a valid score text. */
  readonly text: string;
  /** The first bar of the range, from 1. */
  readonly fromBar: number;
  /** The last bar of the range. */
  readonly toBar: number;
  /** The number of bars of the piece. */
  readonly barCount: number;
  /** The first bar that did not fit, or `null`. */
  readonly nextBar: number | null;
}

/**
 * Gives the header and the whole systems of a score text that hold a bar range, as
 * `sliceBars()` does, and stops at the last system that fits a number of characters. The page
 * has at least one system.
 *
 * @param text The score text.
 * @param fromBar The first bar, from 1.
 * @param toBar The last bar.
 * @param maxChars The largest text.
 * @returns The page, or `null` for a bar after the end.
 */
export function barPage(
  text: string,
  fromBar: number,
  toBar: number,
  maxChars: number,
): BarPage | null {
  const { systems } = scoreLines(text);
  const last = systems.at(-1);
  const barCount = last ? last.firstBar + (last.lines[0]?.bars.length ?? 0) : 0;
  if (fromBar > barCount) {
    return null;
  }

  const wanted = Math.min(toBar, barCount);
  const start = systems.findLastIndex((system) => system.firstBar < fromBar);
  let page = sliceBars(text, fromBar, fromBar);
  let end = Math.max(0, start);
  let pageTo = barsTo(systems, end);
  while (pageTo < wanted) {
    const next = sliceBars(text, fromBar, barsTo(systems, end + 1));
    if (next.length > maxChars) {
      break;
    }
    page = next;
    end++;
    pageTo = barsTo(systems, end);
  }
  const first = (systems[Math.max(0, start)]?.firstBar ?? 0) + 1;
  return {
    text: page,
    fromBar: first,
    toBar: pageTo,
    barCount,
    nextBar: pageTo < wanted ? pageTo + 1 : null,
  };
}

/**
 * Gives the last bar of a system, from 1.
 *
 * @param systems The systems.
 * @param index The index of the system.
 * @returns The bar.
 */
function barsTo(systems: readonly ScoreSystem[], index: number): number {
  const system = systems[Math.min(index, systems.length - 1)];
  return system ? system.firstBar + (system.lines[0]?.bars.length ?? 0) : 0;
}

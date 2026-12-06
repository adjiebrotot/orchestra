import type { AgentTools } from '../app/agent-controls.ts';
import type { Problem } from '@pawchestra/core/contract/api.ts';
import { normalizeScore, scoreLines, sliceBars } from '@pawchestra/core/notation/bars.ts';
import { transcribeSteps } from '@pawchestra/core/notation/from-midi.ts';
import { checkScoreWith } from '@pawchestra/core/notation/score-check.ts';
import type { ScoreSystem } from '@pawchestra/core/notation/types.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';

// Lazy score code for `play_abc` and `get_score_text` (design 12.4, 10.10).

export type TextCheck =
  | {
      readonly ok: true;
      readonly text: string;
      readonly title: string;
      readonly bytes: Uint8Array;
    }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/**
 * Runs the checks of `checkScore()` up to the MIDI bytes (design 11.4). The file rules run when
 * the page shows the bytes, so that this chunk imports no module of the first download.
 */
function checkUpToBytes(text: string): TextCheck {
  const checked = checkScoreWith(text, () => null);
  return checked.ok
    ? { ok: true, text, title: checked.tune.header.title, bytes: checked.midi.bytes }
    : { ok: false, problems: checked.problems };
}

/**
 * Checks a score text of an agent as it is so each problem names a line of the text of the
 * agent, and runs again after `normalizeScore()` when only layout problems remain (design 12.4,
 * 11.8).
 */
export function checkText(text: string): TextCheck {
  const first = checkUpToBytes(text);
  if (first.ok || !first.problems.every((problem) => problem.code === 'layout')) {
    return first;
  }
  return checkUpToBytes(normalizeScore(text));
}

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

interface BarPage {
  readonly text: string;
  /** From 1. */
  readonly fromBar: number;
  readonly toBar: number;
  readonly barCount: number;
  readonly nextBar: number | null;
}

/**
 * Slices whole systems for `fromBar` to `toBar` (from 1) up to `maxChars` (design 12.4). A page
 * has at least one system.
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

/** Gives the last bar of a system, from 1. */
function barsTo(systems: readonly ScoreSystem[], index: number): number {
  const system = systems[Math.min(index, systems.length - 1)];
  return system ? system.firstBar + (system.lines[0]?.bars.length ?? 0) : 0;
}

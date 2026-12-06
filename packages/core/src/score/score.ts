import { buildBeats } from './beats.ts';
import { assignPlayersSteps } from './players.ts';
import { assignSeatsSteps } from './seats.ts';
import { titleSequenceName } from './sequence-name.ts';
import { runAll } from './steps.ts';
import type { Steps } from './steps.ts';
import { buildSynthEvents, listPresets } from './synth.ts';
import { buildTimelineSteps } from './timeline.ts';
import type { ScoreResult, SectionSize } from './types.ts';

/**
 * Builds the single score for both sound and visuals (design 3.1 to 3.3). A file with more than
 * 100,000 beats is refused as `not-midi`.
 */
export function buildScore(bytes: Uint8Array, sectionSize: SectionSize): ScoreResult {
  return runAll(buildScoreSteps(bytes, sectionSize));
}

/** Like {@link buildScore}, in steps (design 7.2). */
export function* buildScoreSteps(bytes: Uint8Array, sectionSize: SectionSize): Steps<ScoreResult> {
  const result = yield* buildTimelineSteps(bytes);
  if (!result.ok) {
    return result;
  }
  const timeline = result.timeline;
  const beats = buildBeats(timeline);
  if (!beats) {
    return { ok: false, error: 'not-midi' };
  }
  yield;
  const seating = yield* assignSeatsSteps(timeline);
  yield;
  const cast = yield* assignPlayersSteps(timeline, seating, sectionSize);
  yield;
  return {
    ok: true,
    score: {
      durationSec: timeline.durationSec,
      sequenceName: titleSequenceName(timeline.sequenceName),
      orchestral: cast.orchestral,
      soloist: cast.soloist,
      vocalSoloists: cast.vocalSoloists,
      seats: cast.seats,
      notes: cast.notes,
      beats,
      synthEvents: buildSynthEvents(timeline, seating.noteSeats),
      presets: listPresets(timeline.notes),
    },
  };
}

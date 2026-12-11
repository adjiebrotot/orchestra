import { writeSmf } from '../midi/smf.ts';
import type { SmfFile } from '../midi/smf.ts';
import { buildScore } from './score.ts';
import { buildTimeline } from './timeline.ts';
import type { Timeline } from './timeline.ts';
import type { Score, SectionSize } from './types.ts';

export function scoreOf(file: SmfFile | Uint8Array, sectionSize: SectionSize = 'auto'): Score {
  const result = buildScore(file instanceof Uint8Array ? file : writeSmf(file), sectionSize);
  if (!result.ok) {
    throw new Error(`The test file was refused: ${result.error}.`);
  }
  return result.score;
}

export function timelineOf(file: SmfFile | Uint8Array): Timeline {
  const result = buildTimeline(file instanceof Uint8Array ? file : writeSmf(file));
  if (!result.ok) {
    throw new Error(`The test file was refused: ${result.error}.`);
  }
  return result.timeline;
}

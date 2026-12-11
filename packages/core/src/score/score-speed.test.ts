import { describe, expect, it } from 'vitest';

import { patchedDemo } from '../test-demos.ts';
import { chord, programChange } from '../midi/smf.ts';
import { timeRatio } from '../test-speed.ts';
import { assignPlayersSteps } from './players.ts';
import { buildScore } from './score.ts';
import { assignSeats } from './seats.ts';
import { runAll } from './steps.ts';
import { timelineOf } from './test-score.ts';

/**
 * The limit of `buildScore()` as a multiple of the reference work of {@link timeRatio} (design
 * 9.7): 6.1 to 6.6 on the development Mac (about 34 ms at the limit of 13, below the 100 ms
 * target).
 */
const BUILD_LIMIT = 13;

/** With 16 busy processes, 20 rounds gave ratios up to 8.9, and 40 rounds up to 6.3. */
const BUILD_ROUNDS = 40;

/** As a multiple of the reference work of {@link timeRatio}: 3.0 (about 8 ms) on the Mac. */
const CHORD_LIMIT = 6;

const CHORD_ROUNDS = 20;

describe('the time of the score (design 9.7)', () => {
  it('builds the score of the largest demo in at most 2 times the time on the development Mac', async () => {
    const demo = await patchedDemo('boulanger-matin.mid');
    const ratio = timeRatio(() => {
      buildScore(demo.source, 'auto');
    }, BUILD_ROUNDS);
    expect(ratio).toBeLessThan(BUILD_LIMIT);
  });

  it('gives the players of a flute chord of 16,000 notes in at most 2 times the time on the development Mac', () => {
    const keys = Array.from({ length: 16_000 }, (...[, i]) => 40 + (i % 60));
    const timeline = timelineOf({
      tracks: [
        [programChange(0, 0, 73), ...chord(0, 0, keys)],
        [programChange(0, 1, 73), ...chord(0, 1, [72])],
      ],
    });
    const seating = assignSeats(timeline);
    const ratio = timeRatio(() => {
      runAll(assignPlayersSteps(timeline, seating, 'auto'));
    }, CHORD_ROUNDS);
    expect(ratio).toBeLessThan(CHORD_LIMIT);
  });
});

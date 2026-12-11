import { chord, port, programChange, track } from '../midi/smf.ts';
import type { SmfFile } from '../midi/smf.ts';

/**
 * Program (-1 for rhythm) and chord keys for the 60-player `perf-60.mid` benchmark (design 9.5).
 */
const PERF_60_SEATS: readonly (readonly [program: number, keys: readonly number[]])[] = [
  [40, [67, 69, 71, 72, 74, 76]],
  [40, [60, 62, 64, 65, 67, 69]],
  [41, [55, 57, 59, 60]],
  [42, [43, 45, 47, 48]],
  [43, [31, 33, 35]],
  [73, [76, 79, 84]],
  [68, [69, 72, 76]],
  [71, [60, 64, 67]],
  [70, [43, 48, 52]],
  [60, [53, 57, 60, 65]],
  [56, [67, 72, 76]],
  [57, [48, 52, 55]],
  [58, [36]],
  [47, [45]],
  [-1, [36, 38, 49, 81]],
  [46, [48, 55, 64, 72]],
  [0, [48, 60, 64, 67]],
  [52, [55, 59, 62, 64, 67, 71, 74]],
];

/**
 * Builds `perf-60.mid` across ports 0 and 1, one chord per second
 * (`tools/site/src/write-perf-60.ts`, design 9.5).
 */
export function perf60File(chords = 2): SmfFile {
  const ticks = Array.from({ length: chords }, (_, i) => i * 960);
  let next = 0;
  const tracks = PERF_60_SEATS.map(([program, keys]) => {
    if (program < 0) {
      return track([port(0)], ...ticks.map((tick) => chord(tick, 9, keys)));
    }
    const slot = next < 9 ? next : next + 1;
    next += 1;
    const portIndex = slot < 16 ? 0 : 1;
    const channel = slot % 16;
    return track(
      [port(portIndex), programChange(0, channel, program)],
      ...ticks.map((tick) => chord(tick, channel, keys)),
    );
  });
  return { tracks };
}

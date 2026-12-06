/**
 * Does a fixed amount of float math on new small arrays, as the pose code does. It takes about
 * 2.6 ms on the development Mac.
 */
function referenceWork(): number {
  let sum = 0;
  for (let i = 0; i < 100_000; i++) {
    const v: [number, number, number] = [Math.sin(i), Math.cos(i), i * 1e-4];
    sum += Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  }
  return sum;
}

/**
 * Measures the least time of `work` divided by the least time of {@link referenceWork} over
 * `rounds` rounds. Load on the machine only adds time, and a slower machine also does the
 * reference work more slowly, so the ratio stays almost the same.
 */
export function timeRatio(work: () => void, rounds: number): number {
  let least = Infinity;
  let reference = Infinity;
  let sum = 0;
  for (let round = 0; round < rounds; round++) {
    let start = performance.now();
    sum += referenceWork();
    reference = Math.min(reference, performance.now() - start);
    start = performance.now();
    work();
    least = Math.min(least, performance.now() - start);
  }
  if (sum <= 0) {
    throw new Error('The reference work gave no result.');
  }
  return least / reference;
}

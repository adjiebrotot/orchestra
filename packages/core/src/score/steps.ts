/**
 * `undefined` between steps, `wait` before a GPU fence or parallel compile, or a load promise
 * (design 7.2). Pure modules yield only `undefined`.
 */
type StepYield = undefined | 'wait' | Promise<void>;

/** Cooperative generator for long calculations so the main thread stays responsive (design 7.2). */
export type Steps<T> = Generator<StepYield, T, undefined>;

/**
 * Runs all steps synchronously. Cannot run a step that yields `wait` (WebGL updates fences and
 * parallel compiles only between tasks, design 7.2) or a load promise.
 */
export function runAll<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

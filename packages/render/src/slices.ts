import type { Steps } from '@pawchestra/core/score/steps.ts';

/**
 * The time after which a slice of the main thread ends, in ms (design 7.2). Lighthouse multiplies
 * each task by 4 for a phone, and a task above 50 ms blocks.
 */
const SLICE_MS = 3;

const waiting: (() => void)[] = [];

let channel: MessagePort | null = null;

/** A message of a `MessageChannel` comes in a new task, with no minimum delay of a timer. */
function yieldPort(): MessagePort {
  if (!channel) {
    const pair = new MessageChannel();
    pair.port1.addEventListener('message', () => {
      waiting.shift()?.();
    });
    pair.port1.start();
    channel = pair.port2;
  }
  return channel;
}

/**
 * Gives the main thread back for one turn. It uses `scheduler.yield()` where it exists, because
 * the rest of the work then keeps its place before the other tasks of the page.
 */
export function yieldToMain(): Promise<void> {
  if ('scheduler' in globalThis && 'yield' in scheduler) {
    return scheduler.yield();
  }
  return new Promise((resolve) => {
    waiting.push(resolve);
    yieldPort().postMessage(null, []);
  });
}

/**
 * Waits for the GPU in a new task with no minimum delay of a timer, while the other tasks of the
 * page keep their place before it.
 */
function waitForGpu(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    yieldPort().postMessage(null, []);
  });
}

/**
 * Runs `steps` in slices of {@link SLICE_MS} (design 7.2), starting in a later task. A `'wait'`
 * step yields for the GPU and a promise step waits for its load. When `live()` turns false, the
 * steps end so their `finally` blocks free resources.
 */
export async function runSliced<T>(steps: Steps<T>, live: () => boolean): Promise<T | null> {
  await yieldToMain();
  let start = performance.now();
  for (;;) {
    if (!live()) {
      const stopped: Generator<unknown, T | null, undefined> = steps;
      stopped.return(null);
      return null;
    }
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    // The slices run one after the other: each await gives the main thread back.
    if (step.value === 'wait') {
      // oxlint-disable-next-line eslint/no-await-in-loop -- see the comment above.
      await waitForGpu();
      start = performance.now();
    } else if (step.value !== undefined) {
      // A failed load ends the steps, so that their `finally` blocks run, and the run fails.
      const stopped: Generator<unknown, T | null, undefined> = steps;
      try {
        // oxlint-disable-next-line eslint/no-await-in-loop -- see the comment above.
        await step.value;
      } catch (error) {
        stopped.return(null);
        throw error;
      }
      start = performance.now();
    } else if (performance.now() - start >= SLICE_MS) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- see the comment above.
      await yieldToMain();
      start = performance.now();
    }
  }
}

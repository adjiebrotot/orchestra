import type { LanguageModel, ModelMessage } from 'ai';
import { streamText } from 'ai';

import type { AiEvent, Problem } from '../../../../src/library/api.ts';
import { AI_LIMITS } from '../../../../src/library/api.ts';
import { answerText, repairMessage, SCORE_PROMPT } from './prompts.ts';

/** The result of the check of one answer: the final text, or the problems. */
export type TextCheck =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The code of a failure of the AI service. */
export type ServiceFailure = 'bad-key' | 'rate' | 'service';

/** The end of an AI task. */
export type TaskOutcome =
  | {
      /** A valid score. */
      readonly kind: 'ok';
      /** The checked text. */
      readonly text: string;
    }
  | {
      /** The last answer still had problems. */
      readonly kind: 'invalid';
      /** The last text of the model. */
      readonly text: string;
      /** The problems of the last text. */
      readonly problems: readonly Problem[];
    }
  | {
      /** The service failed. */
      readonly kind: 'error';
      /** The reason. */
      readonly code: ServiceFailure;
    }
  | {
      /** The page closed the stream. */
      readonly kind: 'stopped';
    };

/** The tokens and the calls of an AI task, for its row of `ai_usage`. */
export interface TaskUsage {
  /** The input tokens of all calls. */
  inputTokens: number;
  /** The output tokens of all calls. */
  outputTokens: number;
  /** The number of calls of the model. */
  calls: number;
}

/** The inputs of an AI task. */
export interface ScoreTask {
  /** The model. */
  readonly model: LanguageModel;
  /** The first user message: a new score or a change. */
  readonly message: string;
  /** Checks the text of one answer. */
  readonly check: (text: string) => TextCheck;
  /** Sends one event to the page. */
  readonly emit: (event: AiEvent) => Promise<void>;
  /** Fires when the page closes the stream. */
  readonly signal: AbortSignal;
}

/** The number of retries of the AI SDK for a call that fails before its stream starts. */
const CALL_RETRIES = 1;

/**
 * Counts the bars of the first voice in a text that the model writes: the bar lines of each line
 * of that voice.
 *
 * @param text The text so far.
 * @returns The number of bars.
 */
export function writtenBars(text: string): number {
  const id = /^V:(\w+)/mu.exec(text)?.[1];
  if (!id) {
    return 0;
  }
  let bars = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith(`[V:${id}]`)) {
      bars += (line.match(/\|\]|\|\||\|/gu) ?? []).length;
    }
  }
  return bars;
}

/**
 * Gives the code of a failure of a call: `bad-key` for the HTTP status 401 or 403, `rate` for
 * 429, and `service` for each other failure. The AI SDK keeps the error of the service in
 * `lastError` of a retry error, or in `cause`.
 *
 * @param error The error of the call.
 * @returns The code.
 */
export function failureCode(error: Error): ServiceFailure {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const status = 'statusCode' in current ? Number(current.statusCode) : Number.NaN;
    if (status === 401 || status === 403) {
      return 'bad-key';
    }
    if (status === 429) {
      return 'rate';
    }
    current = 'lastError' in current ? current.lastError : current.cause;
  }
  return 'service';
}

/**
 * Runs one call of the model and streams its progress: a `write` event each time the number of
 * bars of the first voice grows.
 *
 * @param task The task.
 * @param messages The messages of the call.
 * @param call The number of the call, from 1.
 * @param usage The usage, which gets the tokens of the call.
 * @param deadline The end of the whole task (`AI_LIMITS.taskSeconds`).
 * @returns The text of the answer.
 * @throws Error of the AI SDK when the call fails or stops.
 */
async function callModel(
  task: ScoreTask,
  messages: readonly ModelMessage[],
  call: number,
  usage: TaskUsage,
  deadline: AbortSignal,
): Promise<string> {
  const signal = AbortSignal.any([
    task.signal,
    deadline,
    AbortSignal.timeout(AI_LIMITS.callSeconds * 1000),
  ]);
  const result = streamText({
    model: task.model,
    instructions: SCORE_PROMPT,
    messages: [...messages],
    maxOutputTokens: AI_LIMITS.outputTokens,
    maxRetries: CALL_RETRIES,
    abortSignal: signal,
  });
  usage.calls++;

  let text = '';
  let bars = 0;
  for await (const part of result.stream) {
    if (part.type === 'text-delta') {
      text += part.text;
      const now = writtenBars(text);
      if (now !== bars) {
        bars = now;
        await task.emit({ type: 'status', phase: 'write', call, bars, problems: 0 });
      }
    } else if (part.type === 'finish') {
      usage.inputTokens += part.totalUsage.inputTokens ?? 0;
      usage.outputTokens += part.totalUsage.outputTokens ?? 0;
    } else if (part.type === 'error') {
      throw part.error instanceof Error ? part.error : new Error('The AI service failed.');
    } else if (part.type === 'abort') {
      throw new Error('The call of the model stopped.');
    }
  }
  return text;
}

/**
 * Runs one call of an AI task and checks its answer. With problems, it calls the model again
 * with its answer and the first `AI_LIMITS.problems` problems, until `AI_LIMITS.calls` calls.
 *
 * @param task The task.
 * @param messages The messages of the call, which get the answer and the repair message.
 * @param call The number of the call, from 1.
 * @param usage The usage, which gets the tokens and the calls.
 * @param deadline The end of the whole task.
 * @returns The outcome.
 */
async function attempt(
  task: ScoreTask,
  messages: ModelMessage[],
  call: number,
  usage: TaskUsage,
  deadline: AbortSignal,
): Promise<TaskOutcome> {
  let answer: string;
  try {
    answer = await callModel(task, messages, call, usage, deadline);
  } catch (error) {
    if (task.signal.aborted) {
      return { kind: 'stopped' };
    }
    if (deadline.aborted) {
      return { kind: 'error', code: 'service' };
    }
    return { kind: 'error', code: error instanceof Error ? failureCode(error) : 'service' };
  }

  await task.emit({ type: 'status', phase: 'check', call, bars: 0, problems: 0 });
  const text = answerText(answer);
  const checked = task.check(text);
  if (checked.ok) {
    return { kind: 'ok', text: checked.text };
  }
  if (call >= AI_LIMITS.calls) {
    return { kind: 'invalid', text, problems: checked.problems };
  }

  const problems = checked.problems.slice(0, AI_LIMITS.problems);
  await task.emit({
    type: 'status',
    phase: 'repair',
    call: call + 1,
    bars: 0,
    problems: problems.length,
  });
  messages.push(
    { role: 'assistant', content: answer },
    { role: 'user', content: repairMessage(problems) },
  );
  return attempt(task, messages, call + 1, usage, deadline);
}

/**
 * Runs an AI task with its checks and repairs (design 11.8). Each call streams its progress. The
 * server takes the code block of each answer and checks it, and a text with problems goes back
 * to the model, at most `AI_LIMITS.calls` calls in all. One deadline of `AI_LIMITS.taskSeconds`
 * ends the whole task with `service`, before the function limit of Vercel stops it with no event.
 *
 * @param task The task.
 * @param usage The usage, which gets the tokens and the calls.
 * @returns The outcome.
 */
export async function runScoreTask(task: ScoreTask, usage: TaskUsage): Promise<TaskOutcome> {
  await task.emit({ type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 });
  const deadline = AbortSignal.timeout(AI_LIMITS.taskSeconds * 1000);
  return attempt(task, [{ role: 'user', content: task.message }], 1, usage, deadline);
}

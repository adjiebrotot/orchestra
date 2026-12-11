import type { LanguageModel, ModelMessage } from 'ai';
import { streamText } from 'ai';

import type { AiEvent, Problem } from '@pawchestra/core/contract/api.ts';
import { AI_LIMITS } from '@pawchestra/core/contract/api.ts';
import { answerText, repairMessage, SCORE_PROMPT } from './prompts.ts';

export type TextCheck =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly problems: readonly Problem[] };

type ServiceFailure = 'bad-key' | 'rate' | 'service';

export type TaskOutcome =
  | {
      readonly kind: 'ok';
      readonly text: string;
    }
  | {
      readonly kind: 'invalid';
      readonly text: string;
      readonly problems: readonly Problem[];
    }
  | {
      readonly kind: 'error';
      readonly code: ServiceFailure;
    }
  | {
      readonly kind: 'stopped';
    };

export interface TaskUsage {
  inputTokens: number;
  outputTokens: number;
  calls: number;
}

interface ScoreTask {
  readonly model: LanguageModel;
  readonly message: string;
  readonly check: (text: string) => TextCheck;
  readonly emit: (event: AiEvent) => Promise<void>;
  readonly signal: AbortSignal;
}

const CALL_RETRIES = 1;

function writtenBars(text: string): number {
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

/** The AI SDK keeps the error of the service in `lastError` of a retry error, or in `cause`. */
function failureCode(error: Error): ServiceFailure {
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
 * Runs an AI task with its checks and repairs (design 11.8). One deadline of
 * `AI_LIMITS.taskSeconds` ends the whole task with `service`, before the function limit of Vercel
 * stops it with no event.
 */
export async function runScoreTask(task: ScoreTask, usage: TaskUsage): Promise<TaskOutcome> {
  await task.emit({ type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 });
  const deadline = AbortSignal.timeout(AI_LIMITS.taskSeconds * 1000);
  return attempt(task, [{ role: 'user', content: task.message }], 1, usage, deadline);
}

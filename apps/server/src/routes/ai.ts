import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';

import type { AiEvent, Problem } from '@pawchestra/core/contract/api.ts';
import { AI_BAR_COUNTS, AI_LIMITS, AI_PROVIDERS, LIMITS } from '@pawchestra/core/contract/api.ts';
import {
  normalizeScore,
  scoreLines,
  sliceBars,
  spliceBars,
} from '@pawchestra/core/notation/bars.ts';
import { checkScore } from '@pawchestra/core/notation/check.ts';
import { problem, readHeader } from '@pawchestra/core/notation/profile.ts';
import { ownedPiece } from '../access.ts';
import { openedKeys } from '../ai/key-store.ts';
import { accountKey, freeLeftOf, usageCounts } from '../ai/limits.ts';
import { isModelId } from '../ai/models.ts';
import { editMessage, generateMessage } from '../ai/prompts.ts';
import type { KeyChoice, ModelRequest } from '../ai/providers.ts';
import { chooseKey, modelFor } from '../ai/providers.ts';
import type { TaskOutcome, TaskUsage, TextCheck } from '../ai/run.ts';
import { runScoreTask } from '../ai/run.ts';
import type { AppEnv, SessionUser } from '../app-env.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import type { AiResult, AiTask } from '../db/schema.ts';
import { aiUsage } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';
import { errorAnswer } from '../errors.ts';
import { pieceCount, userBytes } from '../limits.ts';
import { cleanText } from '../text.ts';
import { insertPiece, pieceDetail } from './pieces.ts';
import { checkedText } from './revisions.ts';

const USER_TEXT = z.string().trim().min(1).max(AI_LIMITS.promptChars);

const MODEL_FIELDS = {
  provider: z.enum(AI_PROVIDERS).optional(),
  model: z.string().refine(isModelId, 'The model is not in the list.').optional(),
};

/** The schema of `GenerateRequest` (design 11.8). */
const GENERATE_REQUEST = z.strictObject({
  prompt: USER_TEXT,
  bars: z.union(AI_BAR_COUNTS.map((bars) => z.literal(bars))),
  ...MODEL_FIELDS,
});

const EDIT_SCOPE = z.union([
  z.strictObject({ kind: z.literal('all') }),
  z.strictObject({ kind: z.literal('bars'), from: z.int().min(1), to: z.int().min(1) }),
]);

/** The schema of `EditRequest` (design 11.8). */
const EDIT_REQUEST = z.strictObject({
  pieceId: z.string(),
  text: z.string().max(LIMITS.scoreChars),
  instruction: USER_TEXT,
  scope: EDIT_SCOPE,
  ...MODEL_FIELDS,
});

const UNTITLED = 'Music of the AI';

interface RouteTask {
  readonly task: AiTask;
  readonly message: string;
  readonly check: (text: string) => TextCheck;
  readonly finish: (text: string) => Promise<AiEvent>;
}

async function sendEvent(
  stream: Parameters<Parameters<typeof streamSSE>[1]>[0],
  event: AiEvent,
): Promise<void> {
  await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
}

function errorEvent(outcome: TaskOutcome): AiEvent | null {
  switch (outcome.kind) {
    case 'invalid':
      return {
        type: 'error',
        code: 'invalid',
        problems: [...outcome.problems],
        text: outcome.text,
      };
    case 'error':
      return { type: 'error', code: outcome.code };
    case 'ok':
    case 'stopped':
      return null;
  }
}

const USAGE_LOCK = 4_177_011;

interface Reservation {
  readonly choice: KeyChoice;
  readonly usageId: number;
}

/**
 * Selects the key and adds a `running` row of `ai_usage` under one advisory lock, so parallel
 * requests count each other (design 11.8).
 */
async function reserveRequest(
  env: ServerEnv,
  db: Db,
  user: SessionUser,
  request: ModelRequest,
  task: AiTask,
): Promise<Reservation | AiEvent> {
  const keys = await openedKeys(db, env.keySecret, user.id);
  const account = accountKey(env, user.email);

  return db.transaction(async (tx) => {
    // In READ COMMITTED, each count after the lock sees the rows of the requests before it.
    await tx.execute(sql`select pg_advisory_xact_lock(${USAGE_LOCK})`);
    const counts = await usageCounts(tx, account, new Date());
    if (counts.minute >= AI_LIMITS.perMinute) {
      return { type: 'error', code: 'rate' } satisfies AiEvent;
    }
    if (counts.day >= AI_LIMITS.perDay) {
      return { type: 'error', code: 'limit' } satisfies AiEvent;
    }

    const choice = chooseKey(env, keys, request, freeLeftOf(env, counts));
    if (choice === null) {
      return { type: 'error', code: 'no-key' } satisfies AiEvent;
    }
    if (choice === 'limit') {
      return { type: 'error', code: 'limit' } satisfies AiEvent;
    }

    const rows = await tx
      .insert(aiUsage)
      .values({
        userId: user.id,
        accountKey: account,
        provider: choice.provider,
        model: choice.modelId,
        keySource: choice.source,
        task,
        result: 'running',
      })
      .returning({ id: aiUsage.id });
    return { choice, usageId: rows[0]?.id ?? 0 };
  });
}

/**
 * Answers an AI request with its event stream (design 11.8). A refusal before the call of the
 * model also gets a stream with one `error` event, so the page reads each result in one way.
 */
function aiAnswer(
  c: Context<AppEnv>,
  env: ServerEnv,
  db: Db,
  user: SessionUser,
  request: ModelRequest,
  work: RouteTask,
): Response {
  c.header('Cache-Control', 'private, no-store');
  return streamSSE(
    c,
    async (stream) => {
      const stop = new AbortController();
      stream.onAbort(() => stop.abort());
      const reserved = await reserveRequest(env, db, user, request, work.task);
      if ('type' in reserved) {
        await sendEvent(stream, reserved);
        return;
      }

      const { choice, usageId } = reserved;
      const usage: TaskUsage = { inputTokens: 0, outputTokens: 0, calls: 0 };
      let result: AiResult = 'error';
      try {
        const outcome = await runScoreTask(
          {
            model: await modelFor(env, choice),
            message: work.message,
            check: work.check,
            emit: (event) => sendEvent(stream, event),
            signal: stop.signal,
          },
          usage,
        );
        result = outcome.kind;
        const event = outcome.kind === 'ok' ? await work.finish(outcome.text) : errorEvent(outcome);
        if (event) {
          await sendEvent(stream, event);
        }
      } finally {
        await db
          .update(aiUsage)
          .set({ ...usage, result })
          .where(eq(aiUsage.id, usageId));
      }
    },
    async (error, stream) => {
      // The log gets the kind of the failure only: a message can hold a text of a user.
      console.error(`${c.req.method} ${c.req.path} failed: ${error.name}`);
      await sendEvent(stream, { type: 'error', code: 'service' });
    },
  );
}

function barCount(text: string): number {
  return scoreLines(text).systems.reduce(
    (sum, system) => sum + (system.lines[0]?.bars.length ?? 0),
    0,
  );
}

/** `from` and `to` start at 1 (design 11.8). */
function rangeCheck(
  text: string,
  from: number,
  to: number,
  excerpt: string,
): (answer: string) => TextCheck {
  const voices = readHeader(excerpt).header?.voices.map((voice) => voice.id) ?? [];
  const bars = barCount(normalizeScore(excerpt));
  return (answer) => {
    const normal = normalizeScore(answer);
    const check = checkScore(normal);
    if (!check.ok) {
      return { ok: false, problems: check.problems };
    }
    const ids = check.tune.header.voices.map((voice) => voice.id);
    const faults: Problem[] = [];
    if (ids.join(' ') !== voices.join(' ')) {
      faults.push(problem(1, 1, 'layout', `The voices must be ${voices.join(', ')}.`));
    }
    if (check.tune.bars.length !== bars) {
      const message = `The text has ${check.tune.bars.length} bars. It must have ${bars} bars.`;
      faults.push(problem(1, 1, 'bar-count', message));
    }
    if (faults.length > 0) {
      return { ok: false, problems: faults };
    }
    const whole = checkedText(spliceBars(text, from, to, normal));
    return whole.ok ? { ok: true, text: whole.checked.text } : whole;
  };
}

function wholeCheck(answer: string): TextCheck {
  const result = checkedText(answer);
  return result.ok ? { ok: true, text: result.checked.text } : result;
}

/**
 * Handles `POST /api/ai/generate` (design 11.8). The server saves a valid result at once so a
 * result that cost tokens is never lost. The library limits count again in `insertPiece()`,
 * because the library can change during the stream.
 */
async function generate(c: Context<AppEnv>, env: ServerEnv, db: Db): Promise<Response> {
  const user = c.var.user;
  if (!user) {
    return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
  }
  const body = await readBody(c, GENERATE_REQUEST);
  if (!body.ok) {
    return body.answer;
  }
  if ((await pieceCount(db, user.id)) >= LIMITS.pieces) {
    return errorAnswer(c, 409, 'limit', 'The library has LIMITS.pieces pieces.');
  }
  if ((await userBytes(db, user.id)) >= LIMITS.userBytes) {
    return errorAnswer(c, 409, 'limit', 'The library has LIMITS.userBytes bytes.');
  }

  const request = body.value;
  return aiAnswer(c, env, db, user, request, {
    task: 'generate',
    message: generateMessage(request.prompt, request.bars),
    check: wholeCheck,
    finish: async (text) => {
      const checked = checkedText(text);
      if (!checked.ok) {
        return { type: 'error', code: 'invalid', problems: [...checked.problems], text };
      }
      const header = readHeader(text).header;
      const inserted = await insertPiece(
        db,
        {
          ownerId: user.id,
          title: cleanText(header?.title ?? '', LIMITS.titleChars) || UNTITLED,
          composer: cleanText(header?.composer ?? '', LIMITS.titleChars),
          visibility: 'private',
          headNumber: 1,
          kind: 'score',
          durationSec: checked.checked.durationSec,
        },
        {
          kind: 'score',
          origin: 'ai-generate',
          note: cleanText(request.prompt, LIMITS.noteChars),
          midi: checked.checked.midi,
          scoreText: checked.checked.text,
        },
      );
      if (!inserted.ok) {
        return { type: 'error', code: 'full' };
      }
      return { type: 'done', piece: pieceDetail(inserted.row, user.id, user.publicName ?? null) };
    },
  });
}

/** Handles `POST /api/ai/edit` (design 11.8). The server saves nothing. */
async function edit(c: Context<AppEnv>, env: ServerEnv, db: Db): Promise<Response> {
  const user = c.var.user;
  if (!user) {
    return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
  }
  const body = await readBody(c, EDIT_REQUEST);
  if (!body.ok) {
    return body.answer;
  }
  const request = body.value;
  if (!(await ownedPiece(db, request.pieceId, user.id))) {
    return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
  }

  const scope = request.scope;
  if (scope.kind === 'all') {
    if (request.text.length > AI_LIMITS.editChars) {
      return errorAnswer(c, 400, 'invalid', 'A text above AI_LIMITS.editChars needs a bar range.');
    }
    return aiAnswer(c, env, db, user, request, {
      task: 'edit',
      message: editMessage(request.instruction, scope, request.text),
      check: wholeCheck,
      finish: async (text) => ({ type: 'done', text }),
    });
  }

  if (scope.to < scope.from || scope.to - scope.from + 1 > AI_LIMITS.editBars) {
    return errorAnswer(c, 400, 'invalid', 'The bar range must have 1 to AI_LIMITS.editBars bars.');
  }
  if (scope.to > barCount(request.text)) {
    return errorAnswer(c, 400, 'invalid', 'The bar range must end at or before the last bar.');
  }
  const excerpt = sliceBars(request.text, scope.from, scope.to);
  return aiAnswer(c, env, db, user, request, {
    task: 'edit',
    message: editMessage(request.instruction, scope, excerpt),
    check: rangeCheck(request.text, scope.from, scope.to, excerpt),
    finish: async (text) => ({ type: 'done', text }),
  });
}

/** Makes the AI routes (design 11.8). */
export function aiRoutes(env: ServerEnv, db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .post('/ai/generate', (c) => generate(c, env, db))
    .post('/ai/edit', (c) => edit(c, env, db));
}

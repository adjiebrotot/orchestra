import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';

import type { AiEvent, Problem } from '../../../../src/library/api.ts';
import { AI_BAR_COUNTS, AI_LIMITS, AI_PROVIDERS, LIMITS } from '../../../../src/library/api.ts';
import {
  normalizeScore,
  scoreLines,
  sliceBars,
  spliceBars,
} from '../../../../src/notation/bars.ts';
import { checkScore } from '../../../../src/notation/check.ts';
import { problem, readHeader } from '../../../../src/notation/profile.ts';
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

/** The schema of a text of the user: a description or an instruction. */
const USER_TEXT = z.string().trim().min(1).max(AI_LIMITS.promptChars);

/** The schema of the service and the model of a request. */
const MODEL_FIELDS = {
  provider: z.enum(AI_PROVIDERS).optional(),
  model: z.string().refine(isModelId, 'The model is not in the list.').optional(),
};

/** The schema of the body of `POST /api/ai/generate` (`GenerateRequest`, design 11.8). */
const GENERATE_REQUEST = z.strictObject({
  prompt: USER_TEXT,
  bars: z.union(AI_BAR_COUNTS.map((bars) => z.literal(bars))),
  ...MODEL_FIELDS,
});

/** The schema of the scope of a change. */
const EDIT_SCOPE = z.union([
  z.strictObject({ kind: z.literal('all') }),
  z.strictObject({ kind: z.literal('bars'), from: z.int().min(1), to: z.int().min(1) }),
]);

/** The schema of the body of `POST /api/ai/edit` (`EditRequest`, design 11.8). */
const EDIT_REQUEST = z.strictObject({
  pieceId: z.string(),
  text: z.string().max(LIMITS.scoreChars),
  instruction: USER_TEXT,
  scope: EDIT_SCOPE,
  ...MODEL_FIELDS,
});

/** The title of a new piece of the AI whose text has no title. */
const UNTITLED = 'Music of the AI';

/** The work of an AI route after the checks of the request: the task and its end. */
interface RouteTask {
  /** The task of the row of `ai_usage`. */
  readonly task: AiTask;
  /** The first user message. */
  readonly message: string;
  /** Checks the text of one answer. */
  readonly check: (text: string) => TextCheck;
  /** Makes the `done` event of a valid text, and stores what the route stores. */
  readonly finish: (text: string) => Promise<AiEvent>;
}

/**
 * Sends one event of an AI route. The name of the event is its type, and its data is its JSON.
 *
 * @param stream The event stream.
 * @param event The event.
 */
async function sendEvent(
  stream: Parameters<Parameters<typeof streamSSE>[1]>[0],
  event: AiEvent,
): Promise<void> {
  await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
}

/**
 * Gives the event of a refused or failed task.
 *
 * @param outcome The end of the task.
 * @returns The `error` event, or `null` for a valid text or a stop.
 */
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

/** The id of the advisory lock that makes the check of the AI limits and the new usage row one step. */
const USAGE_LOCK = 4_177_011;

/** A reserved AI request: its key and the id of its row of `ai_usage`. */
interface Reservation {
  /** The key of the request. */
  readonly choice: KeyChoice;
  /** The id of the row of `ai_usage`. */
  readonly usageId: number;
}

/**
 * Selects the key of a request after the limits of the user, and adds its row of `ai_usage` with
 * the result `running` (design 11.8). One transaction holds an advisory lock of the whole
 * database, counts the rows, and adds the row. Thus parallel requests count each other, also on
 * several instances. A request of the last minute above `AI_LIMITS.perMinute` gives `rate`, and a
 * day above `AI_LIMITS.perDay` or above the free limit gives `limit`.
 *
 * @param env The settings of the server.
 * @param db The database.
 * @param user The user of the session.
 * @param request The service and the model of the request.
 * @param task The task of the request.
 * @returns The reservation, or the `error` event of the refusal.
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
 * model also gets a stream with one `error` event, so the page reads each result in one way. The
 * route adds one row to `ai_usage` before the first call, and writes the tokens, the calls, and
 * the result at the end. A closed stream stops the call.
 *
 * @param c The context of the request.
 * @param env The settings of the server.
 * @param db The database.
 * @param user The user of the session.
 * @param request The service and the model of the request.
 * @param work The task of the route.
 * @returns The event stream.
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

/**
 * Counts the bars of a score text: the bars of the first voice of each system.
 *
 * @param text The score text.
 * @returns The number of bars.
 */
function barCount(text: string): number {
  return scoreLines(text).systems.reduce(
    (sum, system) => sum + (system.lines[0]?.bars.length ?? 0),
    0,
  );
}

/**
 * Checks the answer of a change of a bar range (design 11.8). The answer must keep the voices
 * and the number of bars of the excerpt. `spliceBars()` puts it back, and the whole text gets
 * the checks of a save.
 *
 * @param text The draft of the editor.
 * @param from The first bar, from 1.
 * @param to The last bar, from 1.
 * @param excerpt The excerpt of `sliceBars()` that the model got.
 * @returns The check of one answer.
 */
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

/**
 * Checks a whole score text as a save does.
 *
 * @param answer The text of one answer.
 * @returns The check.
 */
function wholeCheck(answer: string): TextCheck {
  const result = checkedText(answer);
  return result.ok ? { ok: true, text: result.checked.text } : result;
}

/**
 * Handles `POST /api/ai/generate` (design 11.8): a new score from a description. The server
 * saves a valid result at once as a new private piece with the origin `ai-generate` and the
 * description as its note, so a result that cost tokens is never lost. The session, the body,
 * and the limits of the library give a JSON error before the stream. The limits of the library
 * count again before the save, because the library can change during the stream: a full library
 * then gives the `error` event `full`.
 *
 * @param c The context of the request.
 * @param env The settings of the server.
 * @param db The database.
 * @returns The event stream, or a JSON error.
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
      const added = checked.checked.midi.length + Buffer.byteLength(checked.checked.text);
      if (
        (await pieceCount(db, user.id)) >= LIMITS.pieces ||
        (await userBytes(db, user.id)) + added > LIMITS.userBytes
      ) {
        return { type: 'error', code: 'full' };
      }
      const header = readHeader(text).header;
      const row = await insertPiece(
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
      return { type: 'done', piece: pieceDetail(row, user.id, user.publicName ?? null) };
    },
  });
}

/**
 * Handles `POST /api/ai/edit` (design 11.8): a change of the draft of the editor. For the scope
 * `bars`, the model gets the header and the systems of the range, and the server puts its answer
 * back. `done` gives the new text of the draft, and the server saves nothing.
 *
 * @param c The context of the request.
 * @param env The settings of the server.
 * @param db The database.
 * @returns The event stream, or a JSON error.
 */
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

/**
 * Makes the AI routes (design 11.8): a new score, and a change of the draft of the editor. Both
 * answer with an event stream.
 *
 * @param env The settings of the server.
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function aiRoutes(env: ServerEnv, db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .post('/ai/generate', (c) => generate(c, env, db))
    .post('/ai/edit', (c) => edit(c, env, db));
}

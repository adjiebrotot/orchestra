import type { FileError } from '../score/types.ts';
import { AGENT_LIMITS } from './limits.ts';

/** The code of a failed tool call (design 12.3). */
export type ToolErrorCode =
  | 'invalid'
  | 'score'
  | 'file'
  | 'fetch'
  | 'no-piece'
  | 'not-ready'
  | 'no-score'
  | 'busy'
  | 'declined'
  | 'rate'
  | 'signed-out'
  | 'not-found'
  | 'limit'
  | 'too-large'
  | 'server';

/** One fault of a score text in a result: its place and its message (design 11.4). */
export interface ResultProblem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** The error of a failed tool call (design 12.3). */
export interface ToolError {
  readonly code: ToolErrorCode;
  /** One full sentence for the agent, with the next step. */
  readonly message: string;
  readonly problems?: readonly ResultProblem[];
  readonly fileError?: FileError;
  readonly retryAfterSec?: number;
}

/** A failed tool call. A tool never rejects, because a rejection hides its message (12.2). */
export interface ToolFailure {
  readonly ok: false;
  readonly error: ToolError;
}

/** The result of each tool: the data and a hint when the agent must act, or the error. */
export type ToolResult<T> = ({ readonly ok: true; readonly hint?: string } & T) | ToolFailure;

/**
 * Makes a failed result.
 *
 * @param code The code.
 * @param message The sentence for the agent.
 * @returns The result.
 */
export function failure(code: ToolErrorCode, message: string): ToolFailure {
  return { ok: false, error: { code, message } };
}

/** One page of a list in a result (design 12.3). */
export interface ListPage<T> {
  readonly rows: readonly T[];
  /** The index of the first row of the next page, or `null` after the last page. */
  readonly nextOffset: number | null;
}

/**
 * Gives the rows of a list that fit one result (design 12.3): at most `AGENT_LIMITS.listRows`
 * rows, and at most `AGENT_LIMITS.outputChars` characters with the rest of the result. A page has
 * at least one row.
 *
 * @param rows All rows.
 * @param offset The index of the first row of the page.
 * @param overhead The characters of the result without its rows.
 * @returns The rows of the page, and the index of the next page, or `null` after the last page.
 */
export function pageOf<T>(rows: readonly T[], offset: number, overhead: number): ListPage<T> {
  const page: T[] = [];
  let size = overhead;
  for (const row of rows.slice(offset, offset + AGENT_LIMITS.listRows)) {
    size += JSON.stringify(row).length + 1;
    if (page.length > 0 && size > AGENT_LIMITS.outputChars) {
      break;
    }
    page.push(row);
  }
  const next = offset + page.length;
  return { rows: page, nextOffset: next < rows.length ? next : null };
}

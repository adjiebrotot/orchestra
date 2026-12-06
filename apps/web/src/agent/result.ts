import type { FileError } from '@pawchestra/core/score/types.ts';
import { AGENT_LIMITS } from './limits.ts';

/** The code of a failed tool call (design 12.3). */
type ToolErrorCode =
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

export interface ResultProblem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

interface ToolError {
  readonly code: ToolErrorCode;
  readonly message: string;
  readonly problems?: readonly ResultProblem[];
  readonly fileError?: FileError;
  readonly retryAfterSec?: number;
}

/** A tool never rejects, because a rejection hides its message (design 12.2). */
export interface ToolFailure {
  readonly ok: false;
  readonly error: ToolError;
}

export type ToolResult<T> = ({ readonly ok: true; readonly hint?: string } & T) | ToolFailure;

export function failure(code: ToolErrorCode, message: string): ToolFailure {
  return { ok: false, error: { code, message } };
}

interface ListPage<T> {
  readonly rows: readonly T[];
  readonly nextOffset: number | null;
}

/**
 * Gives the rows of a list that fit `AGENT_LIMITS.outputChars` (design 12.3). `overhead` is the
 * characters of the result without its rows. A page has at least one row.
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

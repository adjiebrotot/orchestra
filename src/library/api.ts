import type { FileError } from '@pawchestra/core/score/types.ts';

/** Who can open a piece (design 10.5). */
export type Visibility = 'private' | 'public';

/** What a revision holds: the bytes of a MIDI file, or a score text with its MIDI bytes (11.5). */
export type RevisionKind = 'midi' | 'score';

/** How a revision came (design 10.5). */
export type RevisionOrigin = 'upload' | 'manual' | 'ai-generate' | 'ai-edit' | 'restore';

/** The two AI services: the Vercel AI Gateway and OpenRouter (design 11.8). */
export type AiProvider = 'gateway' | 'openrouter';

/** Each AI service, in the order of the dialog "AI keys" (design 11.8). */
export const AI_PROVIDERS: readonly AiProvider[] = ['gateway', 'openrouter'];

/** The sign-in providers of the server (design 10.7). */
export type AuthProvider = 'google' | 'github';

/** The two fixed users of the dev sign-in (design 10.7). */
export type DevUser = 'fox' | 'bear';

/**
 * One fault of a score text, at a place of the text (design 11.4). The API types hold it, because
 * the error body of a route gives it, and both the server and the page read it.
 */
export interface Problem {
  /** The line of the text, from 1. */
  line: number;
  /** The column of the line, from 1. */
  column: number;
  /** The kind of the fault. */
  code: 'size' | 'header' | 'layout' | 'refused' | 'syntax' | 'bar-length' | 'bar-count' | 'file';
  /** A full sentence, such as "Bar 5 of the voice flute1 has 5 eighth notes of 6." */
  message: string;
}

/** One piece in the list of the library (design 10.6). */
export interface PieceSummary {
  /** The id of the link (design 10.3). */
  id: string;
  /** The title. */
  title: string;
  /** The composer, or an empty text. */
  composer: string;
  /** Who can open the piece. */
  visibility: Visibility;
  /** The kind of the head. */
  kind: RevisionKind;
  /** The number of the head. */
  revision: number;
  /** The length of the head in seconds. */
  durationSec: number;
  /** True if the piece has a share image (design 10.4). */
  hasShareImage: boolean;
  /** True if the list "Discover" shows the piece. Only a public piece can be listed. */
  listed: boolean;
  /** The time of the last change, in ISO 8601. */
  updatedAt: string;
}

/** One piece with the facts for its reader (design 10.6). */
export interface PieceDetail extends PieceSummary {
  /** True if the caller owns the piece. */
  owner: boolean;
  /** The public name of the owner, or `null`. */
  sharedBy: string | null;
}

/** One revision of a piece in the versions list (design 11.7). */
export interface RevisionInfo {
  /** The number, from 1. */
  number: number;
  /** What the revision holds. */
  kind: RevisionKind;
  /** How the revision came. */
  origin: RevisionOrigin;
  /** The number of the revision that the change started from, or `null`. */
  parent: number | null;
  /** The note of the revision, such as the prompt of an AI request. */
  note: string;
  /** The time of the save, in ISO 8601. */
  createdAt: string;
}

/** One stored AI key of a user: the service and the last four characters (design 11.8). */
export interface AiKeyInfo {
  /** The AI service of the key. */
  provider: AiProvider;
  /** The last four characters of the key. No route gives more of a key. */
  last4: string;
}

/** The answer of `GET /api/ai/keys` (design 11.8). */
export interface AiKeyList {
  /** The stored keys of the user, in the order of {@link AI_PROVIDERS}. */
  keys: AiKeyInfo[];
}

/** The body of `PUT /api/ai/keys/:provider` (design 11.8). */
export interface AiKeySave {
  /** The API key of the service. */
  key: string;
}

/** The signed-in user of `Me`. */
export interface MeUser {
  /** The id of better-auth. */
  id: string;
  /** The name from Google or GitHub. Only the user sees it. */
  name: string;
  /** The email address. Only the user sees it. */
  email: string;
  /** The name that shows with the public pieces of the user, or `null`. */
  publicName: string | null;
}

/** The answer of `GET /api/me` (design 10.6). */
export interface Me {
  /** The user of the session, or `null` with no session. */
  user: MeUser | null;
  /** The AI keys of the user, with the last four characters only (11.8). */
  keys: AiKeyInfo[];
  /** The free AI requests that remain today, or 0 with no server key (11.8). */
  freeLeft: number;
}

/** One AI model that the page offers (design 11.8). */
export interface AiModelInfo {
  /** The model id of both AI services, such as `anthropic/claude-sonnet-5.5`. */
  id: string;
  /** The name that the page shows. */
  label: string;
}

/**
 * The path of the launch flag (design 10.11). The server answers it for each visitor, also when
 * the flag is off, and refuses each other route of `/api/` while the flag is off.
 */
export const FLAGS_PATH = '/api/flags';

/** The key in `localStorage` that holds the last {@link FeatureFlags} of the browser. */
export const FLAGS_KEY = 'pawchestra-flags';

/** The answer of `GET /api/flags` (design 10.11). */
export interface FeatureFlags {
  /**
   * True when this visitor gets the features that need the server: the top nav, Sign in,
   * Discover, Create, the library, the AI, and the pages of the links.
   */
  readonly serverFeatures: boolean;
}

/** The answer of `GET /api/config` (design 10.6). */
export interface ServerConfig {
  /** The sign-in providers that the server has. */
  providers: AuthProvider[];
  /** True if the server has the dev sign-in (design 10.7). */
  devSignIn: boolean;
  /** The AI facts of the server (design 11.8). */
  ai: {
    /** True if the server has an AI key of its own. */
    serverKey: boolean;
    /** The models that the page offers. */
    models: AiModelInfo[];
    /** The id of the default model. */
    defaultModel: string;
  };
}

/** The body of `POST /api/dev/sign-in` (design 10.7). */
export interface DevSignInRequest {
  /** The dev user to sign in. */
  user: DevUser;
}

/** The body of `PATCH /api/me` (design 10.6). */
export interface MeUpdate {
  /** The new public name, or `null` to remove it. */
  publicName: string | null;
}

/** The answer of `GET /api/pieces` (design 10.6). */
export interface PieceList {
  /** The pieces of the user, the newest change first. */
  pieces: PieceSummary[];
}

/** The body of `POST /api/pieces` (design 10.6). */
export interface PieceUpload {
  /** The name of the file, such as `bolero.mid`. The title comes from it with no sequence name. */
  fileName: string;
  /** The bytes of the MIDI file as base64 text. */
  midi: string;
}

/** The body of `PATCH /api/pieces/:id` (design 10.6). Each field is optional. */
export interface PieceUpdate {
  /** The new title. It must not be empty. */
  title?: string;
  /** The new composer, or an empty text. */
  composer?: string;
  /** The new visibility. A change to `private` also removes the piece from "Discover". */
  visibility?: Visibility;
  /** True to show the piece in the list "Discover". The server keeps it only for a public piece. */
  listed?: boolean;
}

/** One piece of the list "Discover": a public piece that its owner listed (design 10.6). */
export interface DiscoverPiece {
  /** The id of the link (design 10.3). */
  id: string;
  /** The title. */
  title: string;
  /** The composer, or an empty text. */
  composer: string;
  /** The length of the head in seconds. */
  durationSec: number;
  /** The public name of the owner, or `null`. */
  sharedBy: string | null;
  /** The time when the owner listed the piece, in ISO 8601. */
  listedAt: string;
}

/** The answer of `GET /api/discover` (design 10.6). */
export interface DiscoverList {
  /** One page of the listed pieces, the newest first. */
  pieces: DiscoverPiece[];
  /** The value of the query `before` for the next page, or `null` at the end of the list. */
  next: string | null;
}

/** The reasons of a report of a public piece (design 10.8). */
export const REPORT_REASONS = ['rights', 'offensive', 'spam', 'other'] as const;

/** One reason of a report. */
export type ReportReason = (typeof REPORT_REASONS)[number];

/** The body of `POST /api/pieces/:id/report` (design 10.6). */
export interface PieceReport {
  /** Why the user reports the piece. */
  reason: ReportReason;
}

/** The values of the list "Discover" (design 10.6, 10.8). */
export const DISCOVER = {
  /** The number of pieces of one page. */
  pageSize: 30,
  /** The longest search text, in characters. */
  queryChars: 60,
  /** The number of reports of different users that hides a piece from the list. */
  hideReports: 3,
} as const;

/** The answer of `GET /api/pieces/:id/score` and of the score route of a revision (design 10.6). */
export interface ScoreAnswer {
  /** The number of the revision. */
  revision: number;
  /** What the revision holds. */
  kind: RevisionKind;
  /** The score text, or `null` for the kind `midi`. The page then makes the text (11.3). */
  text: string | null;
}

/** The answer of `GET /api/pieces/:id/revisions` (design 10.6). */
export interface RevisionList {
  /** The revisions of the piece, the newest first. */
  revisions: RevisionInfo[];
}

/** A save of a score text as a new revision (design 11.7). */
export interface ScoreSave {
  /** The number of the head that the editor loaded. A different head gives 409 `conflict`. */
  parent: number;
  /** The score text. The server runs `normalizeScore()` and `checkScore()` on it. */
  text: string;
  /** `ai-edit` when the draft holds a change of the AI, else `manual`. */
  origin: 'manual' | 'ai-edit';
  /** The last instruction of the AI, or an empty text. */
  note: string;
}

/** A restore of a revision as a new head (design 11.7). */
interface RevisionRestore {
  /** The number of the head that the editor loaded. A different head gives 409 `conflict`. */
  parent: number;
  /** The number of the revision whose content becomes the new head. */
  restore: number;
}

/** The body of `POST /api/pieces/:id/revisions` (design 11.7). The answer is 201 `PieceDetail`. */
export type SaveRequest = ScoreSave | RevisionRestore;

/** The lengths of a new score of the AI, in bars (design 11.8). */
export const AI_BAR_COUNTS = [8, 16, 32, 64] as const;

/** One length of a new score of the AI, in bars. */
export type AiBarCount = (typeof AI_BAR_COUNTS)[number];

/** The body of `POST /api/ai/generate` (design 11.8). */
export interface GenerateRequest {
  /** The text of the user, at most `AI_LIMITS.promptChars`. */
  prompt: string;
  /** The number of bars of the new score. */
  bars: AiBarCount;
  /** The AI service of a key of the user. With no value, the server selects the service. */
  provider?: AiProvider;
  /** A model id of `ServerConfig.ai.models`. The key of the server uses its own model. */
  model?: string;
}

/** The part of a score that the AI changes: the whole score, or the systems of a bar range. */
export type EditScope =
  | {
      /** The whole score. */
      kind: 'all';
    }
  | {
      /** The systems that hold the bars `from` to `to`. */
      kind: 'bars';
      /** The first bar, from 1. */
      from: number;
      /** The last bar, from 1. */
      to: number;
    };

/** The body of `POST /api/ai/edit` (design 11.8). */
export interface EditRequest {
  /** The id of a piece that the user owns. */
  pieceId: string;
  /** The draft of the editor. The scope `all` needs at most `AI_LIMITS.editChars` characters. */
  text: string;
  /** The instruction of the user, at most `AI_LIMITS.promptChars`. */
  instruction: string;
  /** The whole score, or the bars `from` to `to` (from 1), at most `AI_LIMITS.editBars`. */
  scope: EditScope;
  /** The AI service of a key of the user. With no value, the server selects the service. */
  provider?: AiProvider;
  /** A model id of `ServerConfig.ai.models`. The key of the server uses its own model. */
  model?: string;
}

/** The step of an AI request: the model writes, the server checks, or the model repairs. */
type AiPhase = 'write' | 'check' | 'repair';

/** The code of an `error` event of an AI request (design 11.8). */
export type AiErrorCode = 'no-key' | 'bad-key' | 'limit' | 'rate' | 'invalid' | 'service' | 'full';

/**
 * One event of the event stream of an AI route (design 11.8). The name of each event is its
 * `type`, and its data is the JSON of the event.
 */
export type AiEvent =
  | {
      /** The kind of the event, and the name of the event in the stream. */
      type: 'status';
      /** The step. */
      phase: AiPhase;
      /** The call of the model, from 1 to `AI_LIMITS.calls`. */
      call: number;
      /** The number of bars of the first voice in the text that the model wrote so far. */
      bars: number;
      /** The number of problems that the repair corrects, or 0 in the other steps. */
      problems: number;
    }
  | {
      /** The kind of the event, and the name of the event in the stream. */
      type: 'done';
      /** The new piece of `POST /api/ai/generate`. */
      piece?: PieceDetail;
      /** The new text of the draft of `POST /api/ai/edit`. */
      text?: string;
    }
  | {
      /** The kind of the event, and the name of the event in the stream. */
      type: 'error';
      /** The reason. */
      code: AiErrorCode;
      /** The problems of the last text, for the code `invalid`. */
      problems?: Problem[];
      /** The last text of the model, for the code `invalid`. */
      text?: string;
    };

/**
 * The limits of the AI (design 11.8). The server refuses a request above a limit, and the page
 * checks the same limit first. The rows of the table `ai_usage` give the counts of the requests.
 */
export const AI_LIMITS = {
  /** The longest description or instruction, in characters. A description of music is short. */
  promptChars: 2000,
  /** The largest answer of one call, in tokens: several times the text of 64 bars of 12 voices. */
  outputTokens: 32_000,
  /** The largest number of calls of one request: one call and two repairs. */
  calls: 3,
  /** The largest number of problems that a repair call gives the model. */
  problems: 20,
  /** The longest call, in seconds. A call that hangs must end. */
  callSeconds: 120,
  /**
   * The longest AI task with all its calls, in seconds. It stays below the 300 s limit of the
   * function (`MAX_DURATION_SEC` of `tools/vercel-output.ts`), so the stream always ends with
   * `done` or `error`.
   */
  taskSeconds: 270,
  /** The largest number of requests of one user in one minute, with each key. */
  perMinute: 4,
  /** The largest number of requests of one user in one day, with each key. */
  perDay: 100,
  /** The free requests of one user in one day, with the key of the server. */
  freePerDay: 5,
  /** The free requests of all users in one day, with the key of the server. */
  freeTotalPerDay: 100,
  /** The largest score text of a change of the whole score, in characters. */
  editChars: 24_000,
  /** The largest bar range of a change. */
  editBars: 32,
} as const;

/**
 * The characters of a piece id: the lower-case Crockford base 32 alphabet, with no `i`, `l`,
 * `o`, and `u` (design 10.3).
 */
export const PIECE_ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** The number of characters of a piece id: 60 bits (design 10.3). */
export const PIECE_ID_LENGTH = 12;

/** The pattern of a piece id. The server and the page refuse each other id before a request. */
export const PIECE_ID_PATTERN = /^[0-9a-hjkmnp-tv-z]{12}$/u;

/**
 * The name of the event on `document` that the library panel dispatches at each change of the
 * session: the load of the user, a sign-out, an ended session, and a deleted account (design
 * 12.6). Its `detail` is a {@link SessionChange}. The agent tools follow it.
 */
export const SESSION_EVENT = 'pawchestra-session';

/** The `detail` of a {@link SESSION_EVENT}. */
export interface SessionChange {
  /** True while a user is signed in. */
  readonly signedIn: boolean;
}

/**
 * The name of the event on `document` that the agent tools dispatch after they add a piece or
 * change its visibility (design 12.6). Its `detail` is the new `PieceSummary`, and the library
 * panel shows it in its list at once.
 */
export const PIECE_EVENT = 'pawchestra-piece';

/** The size of the share image of a piece, in pixels: a large card of Open Graph (design 10.4). */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** The code of an error answer (design 10.6). */
export type ErrorCode =
  | 'invalid'
  | 'signed-out'
  | 'not-found'
  | 'conflict'
  | 'limit'
  | 'too-large'
  | 'file'
  | 'score'
  | 'rate'
  | 'server';

/** The body of each error answer (design 10.6). */
export interface ApiError {
  /** The error. */
  error: {
    /** The code. The page shows its own text for each code. */
    code: ErrorCode;
    /** A text for a developer, with no detail of the server. */
    message: string;
    /** The reason of the file rules of design 3.3, for the code `file`. */
    fileError?: FileError;
    /** The problems of a score text, for the code `score` (11.4). */
    problems?: Problem[];
  };
}

/**
 * The limits of the library (design 10.5). The server refuses a request above a limit, and the
 * page checks the same limit first.
 */
export const LIMITS = {
  /** The largest uploaded MIDI file, in bytes: about four times the largest demo. */
  uploadBytes: 1_000_000,
  /** The largest number of pieces of one user. The list has no paging. */
  pieces: 100,
  /** The largest number of revisions of one piece. The versions list has no paging. */
  revisions: 50,
  /** The largest sum of the MIDI bytes and the score texts of one user. */
  userBytes: 50_000_000,
  /** The largest score text, in characters. A symphony movement has about 160,000 (11.3). */
  scoreChars: 400_000,
  /** The longest title or composer, in characters. */
  titleChars: 120,
  /** The longest note of a revision, in characters. */
  noteChars: 500,
  /** The longest public name, in characters. */
  nameChars: 40,
  /** The largest share image, in bytes: a JPEG of 1200 × 630 at a good quality. */
  shareImageBytes: 400_000,
  /** The largest request body, in bytes: an upload as base64 text. */
  bodyBytes: 1_500_000,
} as const;

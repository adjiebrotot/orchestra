import type { FileError } from '../score/types.ts';

/** Design 10.5. */
export type Visibility = 'private' | 'public';

/** What a revision holds: MIDI bytes, or a score text with its MIDI bytes (design 11.5). */
export type RevisionKind = 'midi' | 'score';

/** Design 10.5. */
export type RevisionOrigin = 'upload' | 'manual' | 'ai-generate' | 'ai-edit' | 'restore';

/** The Vercel AI Gateway and OpenRouter (design 11.8). */
export type AiProvider = 'gateway' | 'openrouter';

/** In the order of the dialog "AI keys" (design 11.8). */
export const AI_PROVIDERS: readonly AiProvider[] = ['gateway', 'openrouter'];

/** Design 10.7. */
export type AuthProvider = 'google' | 'github';

/** Design 10.7. */
export type DevUser = 'fox' | 'bear';

/** One fault of a score text (design 11.4). */
export interface Problem {
  /** From 1. */
  line: number;
  /** From 1. */
  column: number;
  code: 'size' | 'header' | 'layout' | 'refused' | 'syntax' | 'bar-length' | 'bar-count' | 'file';
  message: string;
}

/** One piece in the list of the library (design 10.6). */
export interface PieceSummary {
  /** The id of the link (design 10.3). */
  id: string;
  title: string;
  composer: string;
  visibility: Visibility;
  kind: RevisionKind;
  revision: number;
  durationSec: number;
  /** Design 10.4. */
  hasShareImage: boolean;
  /** True if the list "Discover" shows the piece. Only a public piece can be listed. */
  listed: boolean;
  /** In ISO 8601. */
  updatedAt: string;
}

/** One piece with the facts for its reader (design 10.6). */
export interface PieceDetail extends PieceSummary {
  owner: boolean;
  sharedBy: string | null;
}

/** One revision of a piece in the versions list (design 11.7). */
export interface RevisionInfo {
  /** From 1. */
  number: number;
  kind: RevisionKind;
  origin: RevisionOrigin;
  parent: number | null;
  note: string;
  /** In ISO 8601. */
  createdAt: string;
}

/** One stored AI key of a user (design 11.8). */
export interface AiKeyInfo {
  provider: AiProvider;
  /** The last four characters of the key. No route gives more of a key. */
  last4: string;
}

/** The answer of `GET /api/ai/keys` (design 11.8). */
export interface AiKeyList {
  /** In the order of {@link AI_PROVIDERS}. */
  keys: AiKeyInfo[];
}

/** The body of `PUT /api/ai/keys/:provider` (design 11.8). */
export interface AiKeySave {
  key: string;
}

export interface MeUser {
  /** The id of better-auth. */
  id: string;
  /** From Google or GitHub. Only the user sees it. */
  name: string;
  /** Only the user sees it. */
  email: string;
  publicName: string | null;
}

/** The answer of `GET /api/me` (design 10.6). */
export interface Me {
  user: MeUser | null;
  keys: AiKeyInfo[];
  /** The free AI requests that remain today, or 0 with no server key (design 11.8). */
  freeLeft: number;
}

/** One AI model that the page offers (design 11.8). */
export interface AiModelInfo {
  /** The model id of both AI services, such as `anthropic/claude-sonnet-5.5`. */
  id: string;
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
  providers: AuthProvider[];
  /** Design 10.7. */
  devSignIn: boolean;
  /** Design 11.8. */
  ai: {
    serverKey: boolean;
    models: AiModelInfo[];
    defaultModel: string;
  };
}

/** The body of `POST /api/dev/sign-in` (design 10.7). */
export interface DevSignInRequest {
  user: DevUser;
}

/** The body of `PATCH /api/me` (design 10.6). */
export interface MeUpdate {
  /** The new public name, or `null` to remove it. */
  publicName: string | null;
}

/** The answer of `GET /api/pieces` (design 10.6). */
export interface PieceList {
  /** The newest change first. */
  pieces: PieceSummary[];
}

/** The body of `POST /api/pieces` (design 10.6). */
export interface PieceUpload {
  /** The title comes from it with no sequence name. */
  fileName: string;
  /** As base64 text. */
  midi: string;
}

/** The body of `PATCH /api/pieces/:id` (design 10.6). */
export interface PieceUpdate {
  /** It must not be empty. */
  title?: string;
  composer?: string;
  /** A change to `private` also removes the piece from "Discover". */
  visibility?: Visibility;
  /** The server keeps it only for a public piece. */
  listed?: boolean;
}

/** One piece of the list "Discover" (design 10.6). */
export interface DiscoverPiece {
  id: string;
  title: string;
  composer: string;
  durationSec: number;
  sharedBy: string | null;
  /** In ISO 8601. */
  listedAt: string;
}

/** The answer of `GET /api/discover` (design 10.6). */
export interface DiscoverList {
  /** The newest first. */
  pieces: DiscoverPiece[];
  /** The value of the query `before` for the next page, or `null` at the end. */
  next: string | null;
}

/** The reasons of a report of a public piece (design 10.8). */
export const REPORT_REASONS = ['rights', 'offensive', 'spam', 'other'] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** The body of `POST /api/pieces/:id/report` (design 10.6). */
export interface PieceReport {
  reason: ReportReason;
}

/** The values of the list "Discover" (design 10.6, 10.8). */
export const DISCOVER = {
  pageSize: 30,
  /** In characters. */
  queryChars: 60,
  /** The number of reports of different users that hides a piece from the list. */
  hideReports: 3,
} as const;

/** The answer of `GET /api/pieces/:id/score` and of the score route of a revision (design 10.6). */
export interface ScoreAnswer {
  revision: number;
  kind: RevisionKind;
  /** The score text, or `null` for the kind `midi`; the page then makes the text (design 11.3). */
  text: string | null;
}

/** The answer of `GET /api/pieces/:id/revisions` (design 10.6). */
export interface RevisionList {
  /** The newest first. */
  revisions: RevisionInfo[];
}

/** A save of a score text as a new revision (design 11.7). */
export interface ScoreSave {
  /** The head that the editor loaded. A different head gives 409 `conflict`. */
  parent: number;
  /** The server runs `normalizeScore()` and `checkScore()` on it. */
  text: string;
  /** `ai-edit` when the draft holds a change of the AI, else `manual`. */
  origin: 'manual' | 'ai-edit';
  note: string;
}

/** A restore of a revision as a new head (design 11.7). */
interface RevisionRestore {
  /** The head that the editor loaded. A different head gives 409 `conflict`. */
  parent: number;
  restore: number;
}

/** The body of `POST /api/pieces/:id/revisions` (design 11.7). The answer is 201 `PieceDetail`. */
export type SaveRequest = ScoreSave | RevisionRestore;

/** The lengths of a new score of the AI, in bars (design 11.8). */
export const AI_BAR_COUNTS = [8, 16, 32, 64] as const;

export type AiBarCount = (typeof AI_BAR_COUNTS)[number];

/** The body of `POST /api/ai/generate` (design 11.8). */
export interface GenerateRequest {
  /** At most `AI_LIMITS.promptChars`. */
  prompt: string;
  bars: AiBarCount;
  /** With no value, the server selects the service. */
  provider?: AiProvider;
  /** The key of the server uses its own model. */
  model?: string;
}

export type EditScope =
  | {
      kind: 'all';
    }
  | {
      /** The systems that hold the bars `from` to `to` (from 1). */
      kind: 'bars';
      from: number;
      to: number;
    };

/** The body of `POST /api/ai/edit` (design 11.8). */
export interface EditRequest {
  pieceId: string;
  /** The scope `all` needs at most `AI_LIMITS.editChars` characters. */
  text: string;
  /** At most `AI_LIMITS.promptChars`. */
  instruction: string;
  /** At most `AI_LIMITS.editBars` for a bar range. */
  scope: EditScope;
  /** With no value, the server selects the service. */
  provider?: AiProvider;
  /** The key of the server uses its own model. */
  model?: string;
}

type AiPhase = 'write' | 'check' | 'repair';

/** Design 11.8. */
export type AiErrorCode = 'no-key' | 'bad-key' | 'limit' | 'rate' | 'invalid' | 'service' | 'full';

/**
 * One event of the event stream of an AI route (design 11.8). The name of each event is its
 * `type`, and its data is the JSON of the event.
 */
export type AiEvent =
  | {
      type: 'status';
      phase: AiPhase;
      /** From 1 to `AI_LIMITS.calls`. */
      call: number;
      /** The number of bars of the first voice in the text that the model wrote so far. */
      bars: number;
      /** The number of problems that the repair corrects, or 0 in the other steps. */
      problems: number;
    }
  | {
      type: 'done';
      /** The new piece of `POST /api/ai/generate`. */
      piece?: PieceDetail;
      /** The new text of `POST /api/ai/edit`. */
      text?: string;
    }
  | {
      type: 'error';
      code: AiErrorCode;
      /** The problems of the last text, for the code `invalid`. */
      problems?: Problem[];
      /** The last text of the model, for the code `invalid`. */
      text?: string;
    };

/**
 * The limits of the AI (design 11.8). The server refuses a request above a limit, and the page
 * checks the same limit first.
 */
export const AI_LIMITS = {
  /** In characters. */
  promptChars: 2000,
  /** In tokens: several times the text of 64 bars of 12 voices. */
  outputTokens: 32_000,
  /** One call and two repairs. */
  calls: 3,
  /** The largest number of problems that a repair call gives the model. */
  problems: 20,
  /** In seconds. */
  callSeconds: 120,
  /**
   * The longest AI task with all its calls, in seconds. It stays below the 300 s limit of the
   * function (`MAX_DURATION_SEC` of `tools/site/src/vercel-output.ts`), so the stream always ends with
   * `done` or `error`.
   */
  taskSeconds: 270,
  /** The limit of one user in one minute, with each key. */
  perMinute: 4,
  /** The limit of one user in one day, with each key. */
  perDay: 100,
  /** The free requests of one user in one day, with the key of the server. */
  freePerDay: 5,
  /** The free requests of all users in one day, with the key of the server. */
  freeTotalPerDay: 100,
  /** The largest score text of a change of the whole score, in characters. */
  editChars: 24_000,
  editBars: 32,
} as const;

/** The lower-case Crockford base 32 alphabet, with no `i`, `l`, `o`, and `u` (design 10.3). */
export const PIECE_ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** 60 bits (design 10.3). */
export const PIECE_ID_LENGTH = 12;

export const PIECE_ID_PATTERN = /^[0-9a-hjkmnp-tv-z]{12}$/u;

/** The URL prefix of a shared piece link (design 10.3). */
export const PIECE_PATH = '/m/';

/** Builds the path `/m/<id>` for a shared piece (design 10.3). */
export function piecePath(id: string): string {
  return `${PIECE_PATH}${id}`;
}

/** Builds the second title line "{composer} · Shared by {name}" of a piece (design 10.2, 10.4). */
export function sharedLine(composer: string, sharedBy: string | null): string {
  const shared = sharedBy ? `Shared by ${sharedBy}` : '';
  return composer && shared ? `${composer} · ${shared}` : composer || shared;
}

/** Allowed character length bounds for a user AI API key (design 11.8). */
export const AI_KEY_LENGTH = { min: 8, max: 500 } as const;

/** Printable ASCII characters with no whitespace for a user AI API key (design 11.8). */
export const AI_KEY_PATTERN = /^[\x21-\x7e]+$/u;

/**
 * The event on `document` at each change of the session (design 12.6). Its `detail` is a
 * {@link SessionChange}.
 */
export const SESSION_EVENT = 'pawchestra-session';

export interface SessionChange {
  readonly signedIn: boolean;
}

/**
 * The event on `document` after the agent tools add a piece or change its visibility (design
 * 12.6). Its `detail` is the new `PieceSummary`.
 */
export const PIECE_EVENT = 'pawchestra-piece';

/** In pixels: a large card of Open Graph (design 10.4). */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** Design 10.6. */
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
  error: {
    code: ErrorCode;
    /** A text for a developer, with no detail of the server. */
    message: string;
    /** For the code `file` (design 3.3). */
    fileError?: FileError;
    /** For the code `score` (design 11.4). */
    problems?: Problem[];
  };
}

/**
 * The limits of the library (design 10.5). The server refuses a request above a limit, and the
 * page checks the same limit first.
 */
export const LIMITS = {
  /** About four times the largest demo. */
  uploadBytes: 1_000_000,
  /** The list has no paging. */
  pieces: 100,
  /** The versions list has no paging. */
  revisions: 50,
  /** The sum of the MIDI bytes and the score texts of one user. */
  userBytes: 50_000_000,
  /** A symphony movement has about 160,000 characters (design 11.3). */
  scoreChars: 400_000,
  titleChars: 120,
  noteChars: 500,
  nameChars: 40,
  shareImageBytes: 400_000,
  /** An upload as base64 text. */
  bodyBytes: 1_500_000,
} as const;

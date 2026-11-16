import type { FileError } from '../score/types.ts';

/** Who can open a piece (design 10.5). */
export type Visibility = 'private' | 'public';

/** What a revision holds: the bytes of a MIDI file, or a score text with its MIDI bytes (11.5). */
export type RevisionKind = 'midi' | 'score';

/** How a revision came (design 10.5). */
export type RevisionOrigin = 'upload' | 'manual' | 'ai-generate' | 'ai-edit' | 'restore';

/** The two AI services: the Vercel AI Gateway and OpenRouter (design 11.8). */
export type AiProvider = 'gateway' | 'openrouter';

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
  keys: { provider: AiProvider; last4: string }[];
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
  /** The new visibility. */
  visibility?: Visibility;
}

/**
 * The characters of a piece id: the lower-case Crockford base 32 alphabet, with no `i`, `l`,
 * `o`, and `u` (design 10.3).
 */
export const PIECE_ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** The number of characters of a piece id: 60 bits (design 10.3). */
export const PIECE_ID_LENGTH = 12;

/** The pattern of a piece id. The server and the page refuse each other id before a request. */
export const PIECE_ID_PATTERN = /^[0-9a-hjkmnp-tv-z]{12}$/u;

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

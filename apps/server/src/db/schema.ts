import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import type {
  AiProvider,
  ReportReason,
  RevisionKind,
  RevisionOrigin,
  Visibility,
} from '@pawchestra/core/contract/api.ts';

/**
 * The key of an AI request (design 11.8): a key of the user, the key of the server, or the offline
 * model. The free limit counts the kinds `server` and `fake`.
 */
export type AiKeySource = 'user' | 'server' | 'fake';

/** The task of an AI request: a new score, or a change of a score. */
export type AiTask = 'generate' | 'edit';

/**
 * The result of an AI request: `running` until it ends, then a valid score, the problems of the
 * last text, a failure of the service, or a stop of the page.
 */
export type AiResult = 'running' | 'ok' | 'invalid' | 'error' | 'stopped';

/**
 * Makes a column of a time with its time zone (design 10.5).
 *
 * @param name The name of the column.
 * @returns The column builder.
 */
function time(name: string) {
  return timestamp(name, { withTimezone: true });
}

/**
 * The users (design 10.5, 10.7): the fields of better-auth and the public name. The column `image`
 * is a field of better-auth, and the hooks of `createAuth()` keep it empty, because the server
 * stores no photo URL.
 */
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
  publicName: text('public_name'),
});

/**
 * The sessions of better-auth (design 10.7). The hooks of `createAuth()` keep `ip_address` and
 * `user_agent` empty.
 */
export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: time('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

/**
 * The accounts of better-auth: one row for each provider of a user (design 10.7). The hooks of
 * `createAuth()` keep the token columns empty. Only the dev sign-in writes `password`.
 */
export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

/** The verification values of better-auth, such as the state of an OAuth sign-in. */
export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

/**
 * The rate limit of better-auth (design 10.7): one row for each client IP address and path of
 * `/api/auth/`. The database store serves each function instance of Vercel, where a store in
 * memory holds the requests of one instance only. `last_request` is a time in milliseconds.
 */
export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

/**
 * A column of bytes (`bytea`): the MIDI bytes of a revision and the share image of a piece
 * (design 10.5). PGlite gives a `Uint8Array`, and `pg` gives a `Buffer`, which is one too.
 */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

/**
 * The pieces of the libraries (design 10.5). `kind` and `duration_sec` copy the head revision, so
 * the list needs no join. The list of a user reads the index on the owner and the time of the
 * last change. `listed_at` is the time when the owner put a public piece into the list "Discover",
 * or null for a piece that the list does not show.
 */
export const piece = pgTable(
  'piece',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    composer: text('composer').notNull().default(''),
    visibility: text('visibility').$type<Visibility>().notNull().default('private'),
    headNumber: integer('head_number').notNull(),
    kind: text('kind').$type<RevisionKind>().notNull(),
    durationSec: integer('duration_sec').notNull(),
    shareImage: bytea('share_image'),
    shareImageAt: time('share_image_at'),
    listedAt: time('listed_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('piece_owner_updated_idx').on(table.ownerId, table.updatedAt),
    index('piece_listed_idx').on(table.listedAt),
  ],
);

/**
 * The reports of the public pieces (design 10.5, 10.8): one row for each piece and user. The list
 * "Discover" hides a piece with `DISCOVER.hideReports` rows, and the admin tool reads the rows.
 */
export const report = pgTable(
  'report',
  {
    pieceId: text('piece_id')
      .notNull()
      .references(() => piece.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason').$type<ReportReason>().notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.pieceId, table.reporterId] })],
);

/**
 * The revisions of the pieces (design 10.5, 11.5). A save adds a revision and never changes one.
 * The key is (`piece_id`, `number`), and the numbers start at 1. `score_text` is set for the
 * kind `score`, and `midi` holds the bytes of each kind.
 */
export const revision = pgTable(
  'revision',
  {
    pieceId: text('piece_id')
      .notNull()
      .references(() => piece.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    kind: text('kind').$type<RevisionKind>().notNull(),
    origin: text('origin').$type<RevisionOrigin>().notNull(),
    parent: integer('parent'),
    note: text('note').notNull().default(''),
    midi: bytea('midi').notNull(),
    scoreText: text('score_text'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.pieceId, table.number] })],
);

/**
 * The fixed window counters of the write limits (design 10.8). The key names the limit and the
 * user, such as `upload:<user id>`. A count in the database also holds on a host that starts many
 * function instances.
 */
export const rateBucket = pgTable('rate_bucket', {
  key: text('key').primaryKey(),
  windowStart: time('window_start').notNull(),
  count: integer('count').notNull(),
});

/**
 * The AI keys of the users (design 10.5, 11.8): one row for each user and AI service. `secret`
 * holds the key encrypted with AES-256-GCM and its tag, and `nonce` the random nonce of
 * `sealKey()` of `ai/keys.ts`. `last4` is the only part of a key that a route gives.
 */
export const aiKey = pgTable(
  'ai_key',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<AiProvider>().notNull(),
    nonce: bytea('nonce').notNull(),
    secret: bytea('secret').notNull(),
    last4: text('last4').notNull(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.provider] })],
);

/**
 * The AI requests (design 10.5, 11.8): one row for each request that calls the model. The limits
 * of `ai/limits.ts` count the rows of an account key and the free rows of all users since the
 * start of the day. The two indexes serve these counts. A delete of the user keeps the rows with
 * no user id, so a new account with the same email address gets the same counts.
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** The HMAC of the email address of the user (`accountKey()` of `ai/limits.ts`). */
    accountKey: text('account_key').notNull(),
    provider: text('provider').$type<AiProvider>().notNull(),
    model: text('model').notNull(),
    keySource: text('key_source').$type<AiKeySource>().notNull(),
    task: text('task').$type<AiTask>().notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    calls: integer('calls').notNull().default(0),
    result: text('result').$type<AiResult>().notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ai_usage_account_created_idx').on(table.accountKey, table.createdAt),
    index('ai_usage_source_created_idx').on(table.keySource, table.createdAt),
  ],
);

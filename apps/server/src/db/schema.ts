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

/** The free limit counts the kinds `server` and `fake` (design 11.8). */
export type AiKeySource = 'user' | 'server' | 'fake';

export type AiTask = 'generate' | 'edit';

export type AiResult = 'running' | 'ok' | 'invalid' | 'error' | 'stopped';

function time(name: string) {
  return timestamp(name, { withTimezone: true });
}

/**
 * The users (design 10.5, 10.7). The hooks of `createAuth()` keep `image` empty, because the
 * server stores no photo URL.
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
 * The accounts of better-auth (design 10.7). The hooks of `createAuth()` keep the token columns
 * empty. Only the dev sign-in writes `password`.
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
 * The rate limit of better-auth (design 10.7). `last_request` is in milliseconds.
 */
export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

/** PGlite gives a `Uint8Array`, and `pg` gives a `Buffer`, which is one too (design 10.5). */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

/**
 * The pieces of the libraries (design 10.5). `kind` and `duration_sec` copy the head revision, so
 * the list needs no join.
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

/** The reports of the public pieces (design 10.5, 10.8). */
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

/** The fixed window counters of the write limits (design 10.8). */
export const rateBucket = pgTable('rate_bucket', {
  key: text('key').primaryKey(),
  windowStart: time('window_start').notNull(),
  count: integer('count').notNull(),
});

/**
 * The AI keys of the users (design 10.5, 11.8). `secret` holds the key encrypted with
 * AES-256-GCM and its tag.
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
 * The AI requests (design 10.5, 11.8). A delete of the user keeps the rows with no user id, so a
 * new account with the same email address gets the same counts.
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

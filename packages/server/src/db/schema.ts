import {
  boolean,
  customType,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import type { RevisionKind, RevisionOrigin, Visibility } from '../../../../src/library/api.ts';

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
 * A column of bytes (`bytea`): the MIDI bytes of a revision and the share image of a piece
 * (design 10.5). PGlite gives a `Uint8Array`, and `pg` gives a `Buffer`, which is one too.
 */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

/**
 * The pieces of the libraries (design 10.5). `kind` and `duration_sec` copy the head revision, so
 * the list needs no join. The list of a user reads the index on the owner and the time of the
 * last change.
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
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [index('piece_owner_updated_idx').on(table.ownerId, table.updatedAt)],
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

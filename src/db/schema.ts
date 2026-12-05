import { boolean, customType, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { AlbumSpec, Project, ProofSnapshot, ProofStatus } from '@/lib/album/types';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

/** Lab profiles (§5). The project keeps a SNAPSHOT; this table is the current version. */
export const labProfiles = pgTable('lab_profiles', {
  id: text('id').primaryKey(),
  spec: jsonb('spec').$type<AlbumSpec>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Project document (the ".album" file of the desktop app). Never contains image bytes (I6). */
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  labSpecId: text('lab_spec_id').notNull(),
  doc: jsonb('doc').$type<Project>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Spike stand-in for the on-disk preview cache (§8.1), keyed by fingerprint + level. */
export const imagePreviews = pgTable(
  'image_previews',
  {
    fingerprint: text('fingerprint').notNull(),
    level: integer('level').notNull(),
    mime: text('mime').notNull(),
    bytes: bytea('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.fingerprint, t.level] })],
);

/** Proofing session (§6). Only the SHA-256 of the access token is stored (v2). */
export const proofingSessions = pgTable(
  'proofing_sessions',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').$type<ProofStatus>().notNull(),
    publishedVersion: integer('published_version').notNull().default(0),
    albumName: text('album_name').notNull(),
    snapshot: jsonb('snapshot').$type<ProofSnapshot>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('proofing_sessions_project_idx').on(t.projectId)],
);

/** Comments. `stale` is NOT stored — derived from spreadVersion < current version (v2). */
export const proofingComments = pgTable(
  'proofing_comments',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => proofingSessions.id, { onDelete: 'cascade' }),
    spreadId: text('spread_id').notNull(),
    spreadVersion: integer('spread_version').notNull(),
    frameId: text('frame_id'),
    anchorX: real('anchor_x').notNull(),
    anchorY: real('anchor_y').notNull(),
    authorName: text('author_name').notNull(),
    authorRole: text('author_role').notNull(),
    text: text('text').notNull(),
    type: text('type').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('proofing_comments_session_idx').on(t.sessionId)],
);

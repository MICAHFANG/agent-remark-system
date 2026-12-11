import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {
  AnchorType,
  AttachmentKind,
  RemarkCategory,
  RemarkSeverity,
  RemarkStatus,
  TargetKind,
  VideoMarkerCreator,
  VideoMarkerKind,
} from './types.js';

export const metaTable = sqliteTable('meta', {
  id: integer('id').primaryKey(),
  workspacePath: text('workspace_path').notNull(),
  targetUrl: text('target_url'),
  schemaVersion: integer('schema_version').notNull().default(2),
  createdAt: text('created_at').notNull(),
});

export const countersTable = sqliteTable('ars_counters', {
  name: text('name').primaryKey(),
  value: integer('value').notNull().default(0),
});

export const targetsTable = sqliteTable(
  'targets',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<TargetKind>().notNull(),
    title: text('title').notNull(),
    ref: text('ref').notNull(),
    metaJson: text('meta_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_targets_kind_ref').on(table.kind, table.ref)],
);

export const remarksTable = sqliteTable(
  'remarks',
  {
    id: text('id').primaryKey(),
    seqNo: integer('seq_no').notNull(),
    targetId: text('target_id')
      .notNull()
      .references(() => targetsTable.id, { onDelete: 'cascade' }),
    status: text('status').$type<RemarkStatus>().notNull().default('open'),
    category: text('category').$type<RemarkCategory>().notNull().default('other'),
    severity: text('severity')
      .$type<RemarkSeverity>()
      .notNull()
      .default('normal'),
    routeOrRef: text('route_or_ref').notNull(),
    anchorType: text('anchor_type').$type<AnchorType>().notNull(),
    anchorJson: text('anchor_json').notNull(),
    content: text('content').notNull().default(''),
    agentReply: text('agent_reply'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    resolvedAt: text('resolved_at'),
  },
  (table) => [
    uniqueIndex('uidx_remarks_seq_no').on(table.seqNo),
    index('idx_remarks_target_id').on(table.targetId),
    index('idx_remarks_status').on(table.status),
    index('idx_remarks_route_or_ref').on(table.routeOrRef),
  ],
);

export const attachmentsTable = sqliteTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    remarkId: text('remark_id')
      .notNull()
      .references(() => remarksTable.id, { onDelete: 'cascade' }),
    kind: text('kind')
      .$type<AttachmentKind>()
      .notNull()
      .default('reference'),
    filename: text('filename').notNull(),
    absPath: text('abs_path').notNull(),
    mimeType: text('mime_type').notNull(),
    width: integer('width'),
    height: integer('height'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_attachments_remark_id').on(table.remarkId)],
);

export const videoSegmentsTable = sqliteTable(
  'video_segments',
  {
    id: text('id').primaryKey(),
    targetId: text('target_id')
      .notNull()
      .references(() => targetsTable.id, { onDelete: 'cascade' }),
    seqNo: integer('seq_no').notNull(),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    startFrame: integer('start_frame'),
    endFrame: integer('end_frame'),
    speaker: text('speaker'),
    originalText: text('original_text').notNull(),
    editedText: text('edited_text'),
    approved: integer('approved').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_video_segments_target_seq').on(table.targetId, table.seqNo),
  ],
);

export const videoMarkersTable = sqliteTable(
  'video_markers',
  {
    id: text('id').primaryKey(),
    targetId: text('target_id')
      .notNull()
      .references(() => targetsTable.id, { onDelete: 'cascade' }),
    kind: text('kind')
      .$type<VideoMarkerKind>()
      .notNull()
      .default('highlight'),
    label: text('label').notNull(),
    summary: text('summary'),
    timeMs: integer('time_ms').notNull(),
    frame: integer('frame'),
    xPct: real('x_pct'),
    yPct: real('y_pct'),
    createdBy: text('created_by')
      .$type<VideoMarkerCreator>()
      .notNull()
      .default('agent'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_video_markers_target_time').on(table.targetId, table.timeMs),
  ],
);

export const arsSchema = {
  meta: metaTable,
  counters: countersTable,
  targets: targetsTable,
  remarks: remarksTable,
  attachments: attachmentsTable,
  videoSegments: videoSegmentsTable,
  videoMarkers: videoMarkersTable,
};

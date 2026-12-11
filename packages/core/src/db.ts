import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  drizzle,
  type BetterSQLite3Database,
} from 'drizzle-orm/better-sqlite3';
import { arsSchema } from './schema.js';
import { SCHEMA_VERSION } from './types.js';

export interface ArsDatabase {
  readonly sqlite: Database.Database;
  readonly db: BetterSQLite3Database<typeof arsSchema>;
  readonly dbPath: string;
  close(): void;
}

export interface OpenArsDbOptions {
  workspacePath?: string;
  targetUrl?: string | null;
}

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  id INTEGER PRIMARY KEY,
  workspace_path TEXT NOT NULL,
  target_url TEXT,
  schema_version INTEGER NOT NULL DEFAULT 2,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ars_counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  ref TEXT NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_targets_kind_ref
  ON targets(kind, ref);

CREATE TABLE IF NOT EXISTS remarks (
  id TEXT PRIMARY KEY,
  seq_no INTEGER NOT NULL,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open',
  category TEXT NOT NULL DEFAULT 'other',
  severity TEXT NOT NULL DEFAULT 'normal',
  route_or_ref TEXT NOT NULL,
  anchor_type TEXT NOT NULL,
  anchor_json TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  agent_reply TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_remarks_seq_no
  ON remarks(seq_no);
CREATE INDEX IF NOT EXISTS idx_remarks_target_id
  ON remarks(target_id);
CREATE INDEX IF NOT EXISTS idx_remarks_status
  ON remarks(status);
CREATE INDEX IF NOT EXISTS idx_remarks_route_or_ref
  ON remarks(route_or_ref);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  remark_id TEXT NOT NULL REFERENCES remarks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'reference',
  filename TEXT NOT NULL,
  abs_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attachments_remark_id
  ON attachments(remark_id);

CREATE TABLE IF NOT EXISTS video_segments (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  seq_no INTEGER NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  start_frame INTEGER,
  end_frame INTEGER,
  speaker TEXT,
  original_text TEXT NOT NULL,
  edited_text TEXT,
  approved INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_video_segments_target_seq
  ON video_segments(target_id, seq_no);

CREATE TABLE IF NOT EXISTS video_markers (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'highlight',
  label TEXT NOT NULL,
  summary TEXT,
  time_ms INTEGER NOT NULL,
  frame INTEGER,
  x_pct REAL,
  y_pct REAL,
  created_by TEXT NOT NULL DEFAULT 'agent',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_video_markers_target_time
  ON video_markers(target_id, time_ms);
`;

export function openArsDb(
  dbPath: string,
  options: OpenArsDbOptions = {},
): ArsDatabase {
  const isMemory = dbPath === ':memory:';
  const resolvedDbPath = isMemory ? ':memory:' : path.resolve(dbPath);

  if (!isMemory) {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }

  const sqlite = new Database(resolvedDbPath);

  // Critical SQLite PRAGMAs for safe concurrent local access (CLI + Server)
  if (!isMemory) {
    sqlite.pragma('journal_mode = WAL');
  }
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  // Idempotent schema creation
  sqlite.exec(INIT_SQL);

  // Seed monotonic counter row idempotently
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO ars_counters (name, value)
       VALUES ('remark_seq', COALESCE((SELECT MAX(seq_no) FROM remarks), 0))`,
    )
    .run();

  // Seed singleton meta row idempotently
  const inferredWorkspace =
    options.workspacePath ??
    (isMemory
      ? process.cwd()
      : path.dirname(path.dirname(resolvedDbPath)));
  const now = new Date().toISOString();

  sqlite
    .prepare(
      `INSERT OR IGNORE INTO meta (id, workspace_path, target_url, schema_version, created_at)
       VALUES (1, ?, ?, ?, ?)`,
    )
    .run(
      path.resolve(inferredWorkspace),
      options.targetUrl ?? null,
      SCHEMA_VERSION,
      now,
    );

  // Lossless schema migration (e.g., v1 -> v2) for existing databases
  sqlite
    .prepare(
      `UPDATE meta SET schema_version = ? WHERE id = 1 AND schema_version < ?`,
    )
    .run(SCHEMA_VERSION, SCHEMA_VERSION);

  // If caller explicitly passed a targetUrl (non-undefined), update meta
  if (options.targetUrl !== undefined) {
    sqlite
      .prepare(`UPDATE meta SET target_url = ? WHERE id = 1`)
      .run(options.targetUrl);
  }

  const db = drizzle(sqlite, { schema: arsSchema });

  return {
    sqlite,
    db,
    dbPath: resolvedDbPath,
    close() {
      if (sqlite.open) {
        sqlite.close();
      }
    },
  };
}

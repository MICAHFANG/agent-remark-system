import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import {
  deleteAttachmentFile,
  resolveSafeAttachmentPath,
} from './attachments.js';
import { openArsDb, type ArsDatabase } from './db.js';
import {
  ArsLimitExceededError,
  ArsNotFoundError,
  ArsValidationError,
} from './errors.js';
import {
  attachmentsTable,
  metaTable,
  remarksTable,
  targetsTable,
  videoMarkersTable,
  videoSegmentsTable,
} from './schema.js';
import {
  AnchorSchema,
  ApproveAllSegmentsRequestSchema,
  AttachmentKindSchema,
  CreateRemarkRequestSchema,
  CreateTargetRequestSchema,
  CreateVideoMarkerRequestSchema,
  MAX_ATTACHMENTS_PER_REMARK,
  RemarkStatusSchema,
  TargetMetaSchema,
  UpdateRemarkRequestSchema,
  UpdateTargetRequestSchema,
  UpdateVideoSegmentRequestSchema,
  UpsertAudioTargetRequestSchema,
  UpsertVideoTargetRequestSchema,
  deriveAnchorType,
  type Anchor,
  type AttachmentKind,
  type AttachmentRecord,
  type AudioDataResponse,
  type AudioTargetMeta,
  type CreateRemarkRequest,
  type CreateTargetRequest,
  type CreateVideoMarkerRequest,
  type ListRemarksQuery,
  type MetaRecord,
  type RemarkRecord,
  type RemarkStatus,
  type RemarkStatusCounts,
  type RemarkWithRelations,
  type TargetKind,
  type TargetMeta,
  type TargetRecord,
  type UpdateRemarkRequest,
  type UpdateTargetRequest,
  type UpdateVideoSegmentRequest,
  type UpsertAudioTargetRequest,
  type UpsertVideoTargetRequest,
  type VideoDataResponse,
  type VideoMarkerInput,
  type VideoMarkerRecord,
  type VideoSegmentInput,
  type VideoSegmentRecord,
  type VideoSegmentStats,
  type VideoTargetMeta,
  type VideoTranscriptDiffItem,
} from './types.js';
import { msToFrame } from './video-subtitles.js';
import { getArsPaths, type ArsWorkspacePaths } from './workspace.js';

type TargetRow = typeof targetsTable.$inferSelect;
type RemarkRow = typeof remarksTable.$inferSelect;
type AttachmentRow = typeof attachmentsTable.$inferSelect;
type MetaRow = typeof metaTable.$inferSelect;
type VideoSegmentRow = typeof videoSegmentsTable.$inferSelect;
type VideoMarkerRow = typeof videoMarkersTable.$inferSelect;

function parseTargetMeta(raw: string | null): TargetMeta | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ArsValidationError('Corrupted target meta_json in SQLite database.');
  }
  const result = TargetMetaSchema.safeParse(parsed);
  if (!result.success) {
    throw new ArsValidationError(
      'Invalid target meta_json stored in database.',
      result.error.issues,
    );
  }
  return result.data;
}

function parseAnchor(raw: string): Anchor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ArsValidationError('Corrupted anchor_json in SQLite database.');
  }
  const result = AnchorSchema.safeParse(parsed);
  if (!result.success) {
    throw new ArsValidationError(
      'Invalid anchor_json stored in database.',
      result.error.issues,
    );
  }
  return result.data;
}

function toMetaRecord(row: MetaRow): MetaRecord {
  return {
    workspacePath: row.workspacePath,
    targetUrl: row.targetUrl,
    schemaVersion: row.schemaVersion,
    createdAt: row.createdAt,
  };
}

function toTargetRecord(row: TargetRow): TargetRecord {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    ref: row.ref,
    meta: parseTargetMeta(row.metaJson),
    createdAt: row.createdAt,
  };
}

function toAttachmentRecord(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    remarkId: row.remarkId,
    kind: row.kind,
    filename: row.filename,
    absPath: row.absPath,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    createdAt: row.createdAt,
  };
}

function toRemarkRecord(row: RemarkRow): RemarkRecord {
  return {
    id: row.id,
    seqNo: row.seqNo,
    targetId: row.targetId,
    status: row.status,
    category: row.category,
    severity: row.severity,
    routeOrRef: row.routeOrRef,
    anchorType: row.anchorType,
    anchor: parseAnchor(row.anchorJson),
    content: row.content,
    agentReply: row.agentReply,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    resolvedAt: row.resolvedAt,
  };
}

function toVideoSegmentRecord(row: VideoSegmentRow): VideoSegmentRecord {
  return {
    id: row.id,
    targetId: row.targetId,
    seqNo: row.seqNo,
    startMs: row.startMs,
    endMs: row.endMs,
    startFrame: row.startFrame,
    endFrame: row.endFrame,
    speaker: row.speaker,
    originalText: row.originalText,
    editedText: row.editedText,
    approved: row.approved === 1,
    updatedAt: row.updatedAt,
  };
}

function toVideoMarkerRecord(row: VideoMarkerRow): VideoMarkerRecord {
  return {
    id: row.id,
    targetId: row.targetId,
    kind: row.kind,
    label: row.label,
    summary: row.summary,
    timeMs: row.timeMs,
    frame: row.frame,
    xPct: row.xPct,
    yPct: row.yPct,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

function computeVideoSegmentStats(
  segments: readonly VideoSegmentRecord[],
): VideoSegmentStats {
  let approved = 0;
  let edited = 0;
  let unapprovedEdited = 0;

  for (const seg of segments) {
    const isEdited =
      seg.editedText !== null && seg.editedText !== seg.originalText;
    if (seg.approved) {
      approved += 1;
    }
    if (isEdited) {
      edited += 1;
      if (!seg.approved) {
        unapprovedEdited += 1;
      }
    }
  }

  return {
    total: segments.length,
    approved,
    edited,
    unapprovedEdited,
  };
}

export interface AddAttachmentInput {
  remarkId: string;
  kind?: AttachmentKind;
  filename: string;
  mimeType: string;
  width?: number | null;
  height?: number | null;
}

export interface ArsRepository {
  // Meta
  getMeta(): MetaRecord;
  updateTargetUrl(targetUrl: string | null): MetaRecord;

  // Targets
  createTarget(input: CreateTargetRequest): TargetRecord;
  ensureWebTarget(targetUrl: string, title?: string): TargetRecord;
  listTargets(kind?: TargetKind): TargetRecord[];
  getTargetById(id: string): TargetRecord | null;
  getTargetByRef(kind: TargetKind, ref: string): TargetRecord | null;
  updateTarget(id: string, patch: UpdateTargetRequest): TargetRecord | null;
  deleteTarget(id: string): boolean;

  // Remarks
  createRemark(input: CreateRemarkRequest): RemarkWithRelations;
  listRemarks(filter?: ListRemarksQuery): RemarkWithRelations[];
  getRemarkById(id: string): RemarkWithRelations | null;
  getRemarkBySeqNo(seqNo: number): RemarkWithRelations | null;
  updateRemark(
    idOrSeqNo: string | number,
    patch: UpdateRemarkRequest,
  ): RemarkWithRelations | null;
  resolveRemarks(seqNos: number[], note: string): RemarkWithRelations[];
  setRemarkStatus(
    seqNo: number,
    status: RemarkStatus,
    note?: string,
  ): RemarkWithRelations | null;
  deleteRemark(idOrSeqNo: string | number): boolean;
  getCounts(): RemarkStatusCounts;

  // Attachments
  addAttachment(input: AddAttachmentInput): AttachmentRecord;
  listAttachmentsByRemarkIds(
    remarkIds: readonly string[],
  ): Map<string, AttachmentRecord[]>;
  getAttachmentById(id: string): AttachmentRecord | null;
  deleteAttachment(id: string): boolean;

  // Video & Audio Annotation
  upsertVideoTarget(input: UpsertVideoTargetRequest): VideoDataResponse;
  getVideoData(targetId: string): VideoDataResponse | null;
  upsertAudioTarget(input: UpsertAudioTargetRequest): AudioDataResponse;
  getAudioData(targetId: string): AudioDataResponse | null;
  updateVideoSegment(
    targetId: string,
    segmentId: string,
    patch: UpdateVideoSegmentRequest,
  ): VideoSegmentRecord | null;
  approveAllVideoSegments(
    targetId: string,
    approved: boolean,
  ): { updatedCount: number; stats: VideoSegmentStats };
  createVideoMarker(
    targetId: string,
    input: CreateVideoMarkerRequest,
  ): VideoMarkerRecord;
  deleteVideoMarker(targetId: string, markerId: string): boolean;
  listVideoTranscriptDiffs(filter?: {
    targetId?: string;
    includeApproved?: boolean;
  }): VideoTranscriptDiffItem[];
}

export function createArsRepository(
  arsDb: ArsDatabase,
  attachmentsDir: string,
): ArsRepository {
  const { db, sqlite } = arsDb;

  const incrementRemarkSeqStmt = sqlite.prepare<[], { value: number }>(
    `UPDATE ars_counters
     SET value = value + 1
     WHERE name = 'remark_seq'
     RETURNING value`,
  );

  function hydrateRemarks(rows: RemarkRow[]): RemarkWithRelations[] {
    if (rows.length === 0) return [];

    const remarkIds = rows.map((r) => r.id);
    const targetIds = Array.from(new Set(rows.map((r) => r.targetId)));

    // Single batch query for targets + single batch query for attachments (ZERO N+1)
    const targetRows = db
      .select()
      .from(targetsTable)
      .where(inArray(targetsTable.id, targetIds))
      .all();

    const attachmentRows = db
      .select()
      .from(attachmentsTable)
      .where(inArray(attachmentsTable.remarkId, remarkIds))
      .orderBy(asc(attachmentsTable.createdAt))
      .all();

    const targetById = new Map<string, TargetRecord>();
    for (const row of targetRows) {
      targetById.set(row.id, toTargetRecord(row));
    }

    const attachmentsByRemarkId = new Map<string, AttachmentRecord[]>();
    for (const row of attachmentRows) {
      const list = attachmentsByRemarkId.get(row.remarkId);
      const record = toAttachmentRecord(row);
      if (list) {
        list.push(record);
      } else {
        attachmentsByRemarkId.set(row.remarkId, [record]);
      }
    }

    return rows.map((row) => ({
      ...toRemarkRecord(row),
      target: targetById.get(row.targetId) ?? null,
      attachments: attachmentsByRemarkId.get(row.id) ?? [],
    }));
  }

  function getMeta(): MetaRecord {
    const row = db
      .select()
      .from(metaTable)
      .where(eq(metaTable.id, 1))
      .get();
    if (!row) {
      throw new ArsNotFoundError('Workspace metadata row is missing.');
    }
    return toMetaRecord(row);
  }

  function updateTargetUrl(targetUrl: string | null): MetaRecord {
    const updated = db
      .update(metaTable)
      .set({ targetUrl })
      .where(eq(metaTable.id, 1))
      .returning()
      .get();
    if (!updated) {
      throw new ArsNotFoundError('Workspace metadata row is missing.');
    }
    return toMetaRecord(updated);
  }

  function createTarget(input: CreateTargetRequest): TargetRecord {
    const parsed = CreateTargetRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new ArsValidationError('Invalid target payload.', parsed.error.issues);
    }

    const data = parsed.data;
    if (data.meta && data.meta.kind !== data.kind) {
      throw new ArsValidationError(
        `Target meta kind "${data.meta.kind}" does not match target kind "${data.kind}".`,
      );
    }

    const row = db
      .insert(targetsTable)
      .values({
        id: crypto.randomUUID(),
        kind: data.kind,
        title: data.title,
        ref: data.ref,
        metaJson: data.meta ? JSON.stringify(data.meta) : null,
        createdAt: new Date().toISOString(),
      })
      .returning()
      .get();

    return toTargetRecord(row);
  }

  function ensureWebTarget(targetUrl: string, title?: string): TargetRecord {
    const tx = sqlite.transaction(() => {
      const existing = db
        .select()
        .from(targetsTable)
        .where(
          and(eq(targetsTable.kind, 'web'), eq(targetsTable.ref, targetUrl)),
        )
        .get();
      if (existing) {
        return existing;
      }

      const derivedTitle =
        title ??
        (() => {
          try {
            const url = new URL(targetUrl);
            return `Web (${url.host})`;
          } catch {
            return `Web (${targetUrl})`;
          }
        })();

      return db
        .insert(targetsTable)
        .values({
          id: crypto.randomUUID(),
          kind: 'web',
          title: derivedTitle,
          ref: targetUrl,
          metaJson: JSON.stringify({ kind: 'web', baseUrl: targetUrl }),
          createdAt: new Date().toISOString(),
        })
        .returning()
        .get();
    });

    return toTargetRecord(tx.immediate());
  }

  function listTargets(kind?: TargetKind): TargetRecord[] {
    const rows = kind
      ? db
          .select()
          .from(targetsTable)
          .where(eq(targetsTable.kind, kind))
          .orderBy(asc(targetsTable.createdAt))
          .all()
      : db
          .select()
          .from(targetsTable)
          .orderBy(asc(targetsTable.createdAt))
          .all();

    return rows.map(toTargetRecord);
  }

  function getTargetById(id: string): TargetRecord | null {
    const row = db
      .select()
      .from(targetsTable)
      .where(eq(targetsTable.id, id))
      .get();
    return row ? toTargetRecord(row) : null;
  }

  function getTargetByRef(kind: TargetKind, ref: string): TargetRecord | null {
    const row = db
      .select()
      .from(targetsTable)
      .where(and(eq(targetsTable.kind, kind), eq(targetsTable.ref, ref)))
      .get();
    return row ? toTargetRecord(row) : null;
  }

  function updateTarget(
    id: string,
    patch: UpdateTargetRequest,
  ): TargetRecord | null {
    const parsed = UpdateTargetRequestSchema.safeParse(patch);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid target update payload.',
        parsed.error.issues,
      );
    }

    const existing = db
      .select()
      .from(targetsTable)
      .where(eq(targetsTable.id, id))
      .get();
    if (!existing) return null;

    const data = parsed.data;
    if (data.meta && data.meta.kind !== existing.kind) {
      throw new ArsValidationError(
        `Target meta kind "${data.meta.kind}" does not match target kind "${existing.kind}".`,
      );
    }

    const updated = db
      .update(targetsTable)
      .set({
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.ref !== undefined ? { ref: data.ref } : {}),
        ...(data.meta !== undefined
          ? { metaJson: data.meta ? JSON.stringify(data.meta) : null }
          : {}),
      })
      .where(eq(targetsTable.id, id))
      .returning()
      .get();

    return updated ? toTargetRecord(updated) : null;
  }

  function deleteTarget(id: string): boolean {
    const tx = sqlite.transaction(() => {
      const remarkRows = db
        .select({ id: remarksTable.id })
        .from(remarksTable)
        .where(eq(remarksTable.targetId, id))
        .all();

      const remarkIds = remarkRows.map((r) => r.id);
      const attachmentFilenames =
        remarkIds.length > 0
          ? db
              .select({ filename: attachmentsTable.filename })
              .from(attachmentsTable)
              .where(inArray(attachmentsTable.remarkId, remarkIds))
              .all()
              .map((a) => a.filename)
          : [];

      const deleted = db
        .delete(targetsTable)
        .where(eq(targetsTable.id, id))
        .returning({ id: targetsTable.id })
        .get();

      return { deleted: Boolean(deleted), attachmentFilenames };
    });

    const result = tx.immediate();
    // Clean up attachment files AFTER DB commit (never perform FS IO inside tx)
    if (result.deleted) {
      for (const filename of result.attachmentFilenames) {
        try {
          deleteAttachmentFile(attachmentsDir, filename);
        } catch {
          // Best-effort cleanup for already-deleted files
        }
      }
    }
    return result.deleted;
  }

  function createRemark(input: CreateRemarkRequest): RemarkWithRelations {
    const parsed = CreateRemarkRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid remark payload.',
        parsed.error.issues,
      );
    }
    const data = parsed.data;
    const anchorType = deriveAnchorType(data.anchor);
    const now = new Date().toISOString();

    const tx = sqlite.transaction(() => {
      let resolvedTargetId = data.targetId;
      if (!resolvedTargetId) {
        const isWebAnchor = data.anchor.kind.startsWith('web-');
        if (!isWebAnchor) {
          throw new ArsValidationError(
            'targetId is required when creating an image, video, or audio remark.',
          );
        }
        const metaRow = db
          .select()
          .from(metaTable)
          .where(eq(metaTable.id, 1))
          .get();
        const defaultUrl = metaRow?.targetUrl ?? 'http://localhost';
        const existingWeb = db
          .select()
          .from(targetsTable)
          .where(
            and(eq(targetsTable.kind, 'web'), eq(targetsTable.ref, defaultUrl)),
          )
          .get();
        if (existingWeb) {
          resolvedTargetId = existingWeb.id;
        } else {
          const createdWeb = db
            .insert(targetsTable)
            .values({
              id: crypto.randomUUID(),
              kind: 'web',
              title: `Web (${defaultUrl})`,
              ref: defaultUrl,
              metaJson: JSON.stringify({ kind: 'web' }),
              createdAt: now,
            })
            .returning()
            .get();
          resolvedTargetId = createdWeb.id;
        }
      } else {
        const target = db
          .select({ id: targetsTable.id })
          .from(targetsTable)
          .where(eq(targetsTable.id, resolvedTargetId))
          .get();
        if (!target) {
          throw new ArsNotFoundError(`Target "${resolvedTargetId}" not found.`, {
            targetId: resolvedTargetId,
          });
        }
      }

      const counterRow = incrementRemarkSeqStmt.get();
      if (!counterRow) {
        throw new Error('Failed to allocate remark sequence number.');
      }

      return db
        .insert(remarksTable)
        .values({
          id: crypto.randomUUID(),
          seqNo: counterRow.value,
          targetId: resolvedTargetId,
          status: 'open',
          category: data.category,
          severity: data.severity,
          routeOrRef: data.routeOrRef,
          anchorType,
          anchorJson: JSON.stringify(data.anchor),
          content: data.content,
          agentReply: null,
          createdAt: now,
          updatedAt: now,
          resolvedAt: null,
        })
        .returning()
        .get();
    });

    const inserted = tx.immediate();
    const [hydrated] = hydrateRemarks([inserted]);
    return hydrated!;
  }

  function listRemarks(filter: ListRemarksQuery = {}): RemarkWithRelations[] {
    const conditions: SQL[] = [];

    if (filter.status && filter.status !== 'all') {
      conditions.push(eq(remarksTable.status, filter.status));
    }
    if (filter.targetId) {
      conditions.push(eq(remarksTable.targetId, filter.targetId));
    }
    if (filter.routeOrRef) {
      conditions.push(eq(remarksTable.routeOrRef, filter.routeOrRef));
    }
    if (filter.ids && filter.ids.length > 0) {
      conditions.push(inArray(remarksTable.seqNo, filter.ids));
    }

    const baseQuery = db
      .select()
      .from(remarksTable)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(remarksTable.seqNo));

    const rows =
      filter.limit !== undefined
        ? baseQuery.limit(filter.limit).all()
        : baseQuery.all();

    return hydrateRemarks(rows);
  }

  function getRemarkById(id: string): RemarkWithRelations | null {
    const row = db
      .select()
      .from(remarksTable)
      .where(eq(remarksTable.id, id))
      .get();
    if (!row) return null;
    const [hydrated] = hydrateRemarks([row]);
    return hydrated ?? null;
  }

  function getRemarkBySeqNo(seqNo: number): RemarkWithRelations | null {
    const row = db
      .select()
      .from(remarksTable)
      .where(eq(remarksTable.seqNo, seqNo))
      .get();
    if (!row) return null;
    const [hydrated] = hydrateRemarks([row]);
    return hydrated ?? null;
  }

  function updateRemark(
    idOrSeqNo: string | number,
    patch: UpdateRemarkRequest,
  ): RemarkWithRelations | null {
    const parsed = UpdateRemarkRequestSchema.safeParse(patch);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid remark update payload.',
        parsed.error.issues,
      );
    }
    const data = parsed.data;
    const now = new Date().toISOString();

    const whereClause =
      typeof idOrSeqNo === 'number'
        ? eq(remarksTable.seqNo, idOrSeqNo)
        : eq(remarksTable.id, idOrSeqNo);

    const updates: Partial<typeof remarksTable.$inferInsert> = {
      updatedAt: now,
    };

    if (data.status !== undefined) {
      updates.status = data.status;
      if (data.status === 'resolved') {
        updates.resolvedAt = now;
      } else if (data.status === 'open' || data.status === 'in_progress') {
        updates.resolvedAt = null;
      }
    }
    if (data.category !== undefined) updates.category = data.category;
    if (data.severity !== undefined) updates.severity = data.severity;
    if (data.routeOrRef !== undefined) updates.routeOrRef = data.routeOrRef;
    if (data.anchor !== undefined) {
      updates.anchorType = deriveAnchorType(data.anchor);
      updates.anchorJson = JSON.stringify(data.anchor);
    }
    if (data.content !== undefined) updates.content = data.content;
    if (data.agentReply !== undefined) updates.agentReply = data.agentReply;

    const updated = db
      .update(remarksTable)
      .set(updates)
      .where(whereClause)
      .returning()
      .get();

    if (!updated) return null;
    const [hydrated] = hydrateRemarks([updated]);
    return hydrated ?? null;
  }

  function resolveRemarks(
    seqNos: number[],
    note: string,
  ): RemarkWithRelations[] {
    const uniqueSeqNos = Array.from(new Set(seqNos));
    if (uniqueSeqNos.length === 0) {
      throw new ArsValidationError('At least one remark seq_no is required.');
    }
    const trimmedNote = note.trim();
    if (trimmedNote.length === 0) {
      throw new ArsValidationError('Resolution note must be non-empty.');
    }

    const now = new Date().toISOString();
    const tx = sqlite.transaction(() => {
      return db
        .update(remarksTable)
        .set({
          status: 'resolved',
          agentReply: trimmedNote,
          updatedAt: now,
          resolvedAt: now,
        })
        .where(inArray(remarksTable.seqNo, uniqueSeqNos))
        .returning()
        .all();
    });

    const updatedRows = tx.immediate().sort((a, b) => a.seqNo - b.seqNo);
    return hydrateRemarks(updatedRows);
  }

  function setRemarkStatus(
    seqNo: number,
    status: RemarkStatus,
    note?: string,
  ): RemarkWithRelations | null {
    const parsedStatus = RemarkStatusSchema.safeParse(status);
    if (!parsedStatus.success) {
      throw new ArsValidationError(
        `Invalid remark status "${String(status)}".`,
        parsedStatus.error.issues,
      );
    }
    return updateRemark(seqNo, {
      status: parsedStatus.data,
      ...(note !== undefined ? { agentReply: note } : {}),
    });
  }

  function deleteRemark(idOrSeqNo: string | number): boolean {
    const whereClause =
      typeof idOrSeqNo === 'number'
        ? eq(remarksTable.seqNo, idOrSeqNo)
        : eq(remarksTable.id, idOrSeqNo);

    const tx = sqlite.transaction(() => {
      const existing = db
        .select({ id: remarksTable.id })
        .from(remarksTable)
        .where(whereClause)
        .get();
      if (!existing) {
        return { deleted: false, attachmentFilenames: [] as string[] };
      }

      const attachmentFilenames = db
        .select({ filename: attachmentsTable.filename })
        .from(attachmentsTable)
        .where(eq(attachmentsTable.remarkId, existing.id))
        .all()
        .map((a) => a.filename);

      db.delete(remarksTable).where(eq(remarksTable.id, existing.id)).run();
      return { deleted: true, attachmentFilenames };
    });

    const result = tx.immediate();
    if (result.deleted) {
      for (const filename of result.attachmentFilenames) {
        try {
          deleteAttachmentFile(attachmentsDir, filename);
        } catch {
          // Best-effort cleanup
        }
      }
    }
    return result.deleted;
  }

  function getCounts(): RemarkStatusCounts {
    const rows = db
      .select({
        status: remarksTable.status,
        count: sql<number>`count(*)`,
      })
      .from(remarksTable)
      .groupBy(remarksTable.status)
      .all();

    const counts: RemarkStatusCounts = {
      open: 0,
      in_progress: 0,
      resolved: 0,
      dismissed: 0,
      total: 0,
    };

    for (const row of rows) {
      const n = Number(row.count);
      counts[row.status] = n;
      counts.total += n;
    }

    return counts;
  }

  function addAttachment(input: AddAttachmentInput): AttachmentRecord {
    const kind = AttachmentKindSchema.parse(input.kind ?? 'reference');
    const absPath = resolveSafeAttachmentPath(attachmentsDir, input.filename);

    const tx = sqlite.transaction(() => {
      const remark = db
        .select({ id: remarksTable.id })
        .from(remarksTable)
        .where(eq(remarksTable.id, input.remarkId))
        .get();
      if (!remark) {
        throw new ArsNotFoundError(`Remark "${input.remarkId}" not found.`, {
          remarkId: input.remarkId,
        });
      }

      const countRow = db
        .select({ count: sql<number>`count(*)` })
        .from(attachmentsTable)
        .where(eq(attachmentsTable.remarkId, input.remarkId))
        .get();

      const currentCount = Number(countRow?.count ?? 0);
      if (currentCount >= MAX_ATTACHMENTS_PER_REMARK) {
        throw new ArsLimitExceededError(
          `Remark already has the maximum of ${MAX_ATTACHMENTS_PER_REMARK} attachments.`,
          { remarkId: input.remarkId, limit: MAX_ATTACHMENTS_PER_REMARK },
        );
      }

      return db
        .insert(attachmentsTable)
        .values({
          id: crypto.randomUUID(),
          remarkId: input.remarkId,
          kind,
          filename: input.filename,
          absPath,
          mimeType: input.mimeType,
          width: input.width ?? null,
          height: input.height ?? null,
          createdAt: new Date().toISOString(),
        })
        .returning()
        .get();
    });

    return toAttachmentRecord(tx.immediate());
  }

  function listAttachmentsByRemarkIds(
    remarkIds: readonly string[],
  ): Map<string, AttachmentRecord[]> {
    const map = new Map<string, AttachmentRecord[]>();
    if (remarkIds.length === 0) return map;

    const rows = db
      .select()
      .from(attachmentsTable)
      .where(inArray(attachmentsTable.remarkId, [...remarkIds]))
      .orderBy(asc(attachmentsTable.createdAt))
      .all();

    for (const row of rows) {
      const record = toAttachmentRecord(row);
      const list = map.get(row.remarkId);
      if (list) {
        list.push(record);
      } else {
        map.set(row.remarkId, [record]);
      }
    }
    return map;
  }

  function getAttachmentById(id: string): AttachmentRecord | null {
    const row = db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.id, id))
      .get();
    return row ? toAttachmentRecord(row) : null;
  }

  function deleteAttachment(id: string): boolean {
    const deleted = db
      .delete(attachmentsTable)
      .where(eq(attachmentsTable.id, id))
      .returning({ filename: attachmentsTable.filename })
      .get();

    if (!deleted) return false;
    try {
      deleteAttachmentFile(attachmentsDir, deleted.filename);
    } catch {
      // Best-effort cleanup
    }
    return true;
  }

  function readMediaDataForTarget(target: TargetRecord): VideoDataResponse {
    const segmentRows = db
      .select()
      .from(videoSegmentsTable)
      .where(eq(videoSegmentsTable.targetId, target.id))
      .orderBy(asc(videoSegmentsTable.seqNo), asc(videoSegmentsTable.startMs))
      .all();

    const markerRows = db
      .select()
      .from(videoMarkersTable)
      .where(eq(videoMarkersTable.targetId, target.id))
      .orderBy(asc(videoMarkersTable.timeMs), asc(videoMarkersTable.createdAt))
      .all();

    const segments = segmentRows.map(toVideoSegmentRecord);
    const markers = markerRows.map(toVideoMarkerRecord);
    const stats = computeVideoSegmentStats(segments);

    return {
      target,
      segments,
      markers,
      stats,
    };
  }

  function upsertMediaTarget(params: {
    kind: 'video' | 'audio';
    title: string;
    ref: string;
    meta: VideoTargetMeta | AudioTargetMeta;
    fps?: number;
    segments?: VideoSegmentInput[];
    markers?: VideoMarkerInput[];
  }): VideoDataResponse {
    const { kind, title, ref, meta, fps, segments, markers } = params;
    const now = new Date().toISOString();

    const tx = sqlite.transaction(() => {
      const existing = db
        .select()
        .from(targetsTable)
        .where(and(eq(targetsTable.kind, kind), eq(targetsTable.ref, ref)))
        .get();

      const targetRow = existing
        ? db
            .update(targetsTable)
            .set({
              title,
              metaJson: JSON.stringify(meta),
            })
            .where(eq(targetsTable.id, existing.id))
            .returning()
            .get()!
        : db
            .insert(targetsTable)
            .values({
              id: crypto.randomUUID(),
              kind,
              title,
              ref,
              metaJson: JSON.stringify(meta),
              createdAt: now,
            })
            .returning()
            .get();

      if (segments !== undefined) {
        const existingSegments = db
          .select()
          .from(videoSegmentsTable)
          .where(eq(videoSegmentsTable.targetId, targetRow.id))
          .orderBy(asc(videoSegmentsTable.seqNo), asc(videoSegmentsTable.startMs))
          .all();

        const existingById = new Map<string, VideoSegmentRow>();
        const existingByContentKey = new Map<string, VideoSegmentRow[]>();
        const existingBySeqNo = new Map<number, VideoSegmentRow[]>();

        for (const row of existingSegments) {
          existingById.set(row.id, row);
          const contentKey = `${row.startMs}|${row.endMs}|${row.originalText}`;
          const contentList = existingByContentKey.get(contentKey);
          if (contentList) {
            contentList.push(row);
          } else {
            existingByContentKey.set(contentKey, [row]);
          }
          const seqList = existingBySeqNo.get(row.seqNo);
          if (seqList) {
            seqList.push(row);
          } else {
            existingBySeqNo.set(row.seqNo, [row]);
          }
        }

        const matchedExistingIds = new Set<string>();
        const normalizedIncoming = segments.map((seg, idx) => {
          const startMs = Math.round(seg.startMs);
          const endMs = Math.round(Math.max(seg.startMs, seg.endMs));
          return {
            seg,
            seqNo: seg.seqNo ?? idx + 1,
            startMs,
            endMs,
            startFrame:
              seg.startFrame !== undefined
                ? seg.startFrame
                : fps !== undefined
                  ? msToFrame(startMs, fps)
                  : null,
            endFrame:
              seg.endFrame !== undefined
                ? seg.endFrame
                : fps !== undefined
                  ? msToFrame(endMs, fps)
                  : null,
            speaker: seg.speaker ?? null,
          };
        });

        // Three-pass matching so explicit ids and exact content/timing matches claim
        // their rows before falling back to seqNo matching.
        const matchedRowByIndex = new Array<VideoSegmentRow | null>(
          normalizedIncoming.length,
        ).fill(null);

        // Pass 1: match by explicit seg.id
        for (let i = 0; i < normalizedIncoming.length; i++) {
          const item = normalizedIncoming[i]!;
          if (item.seg.id) {
            const candidate = existingById.get(item.seg.id);
            if (candidate && !matchedExistingIds.has(candidate.id)) {
              matchedRowByIndex[i] = candidate;
              matchedExistingIds.add(candidate.id);
            }
          }
        }

        // Pass 2: match by exact (startMs, endMs, originalText)
        for (let i = 0; i < normalizedIncoming.length; i++) {
          if (matchedRowByIndex[i]) continue;
          const item = normalizedIncoming[i]!;
          const contentKey = `${item.startMs}|${item.endMs}|${item.seg.originalText}`;
          const candidates = existingByContentKey.get(contentKey);
          if (candidates) {
            const candidate = candidates.find(
              (c) => !matchedExistingIds.has(c.id),
            );
            if (candidate) {
              matchedRowByIndex[i] = candidate;
              matchedExistingIds.add(candidate.id);
            }
          }
        }

        // Pass 3: match remaining by seqNo
        for (let i = 0; i < normalizedIncoming.length; i++) {
          if (matchedRowByIndex[i]) continue;
          const item = normalizedIncoming[i]!;
          const candidates = existingBySeqNo.get(item.seqNo);
          if (candidates) {
            const candidate = candidates.find(
              (c) => !matchedExistingIds.has(c.id),
            );
            if (candidate) {
              matchedRowByIndex[i] = candidate;
              matchedExistingIds.add(candidate.id);
            }
          }
        }

        // Delete existing segments that are no longer present
        const segmentIdsToDelete = existingSegments
          .filter((row) => !matchedExistingIds.has(row.id))
          .map((row) => row.id);
        if (segmentIdsToDelete.length > 0) {
          db.delete(videoSegmentsTable)
            .where(inArray(videoSegmentsTable.id, segmentIdsToDelete))
            .run();
        }

        // Update matched rows in-place (preserving id + human edits/approvals) and insert new ones
        const segmentsToInsert: Array<typeof videoSegmentsTable.$inferInsert> = [];
        for (let i = 0; i < normalizedIncoming.length; i++) {
          const item = normalizedIncoming[i]!;
          const matched = matchedRowByIndex[i];

          if (matched) {
            const originalTextChanged =
              item.seg.originalText !== matched.originalText;
            const nextEditedText =
              item.seg.editedText !== undefined
                ? item.seg.editedText === null ||
                  item.seg.editedText === item.seg.originalText
                  ? null
                  : item.seg.editedText
                : originalTextChanged
                  ? null
                  : matched.editedText;
            const nextApproved =
              item.seg.approved !== undefined
                ? item.seg.approved
                  ? 1
                  : 0
                : matched.approved;

            db.update(videoSegmentsTable)
              .set({
                seqNo: item.seqNo,
                startMs: item.startMs,
                endMs: item.endMs,
                startFrame: item.startFrame,
                endFrame: item.endFrame,
                speaker: item.speaker,
                originalText: item.seg.originalText,
                editedText: nextEditedText,
                approved: nextApproved,
                updatedAt: now,
              })
              .where(eq(videoSegmentsTable.id, matched.id))
              .run();
          } else {
            const normalizedEditedText =
              item.seg.editedText === undefined ||
              item.seg.editedText === null ||
              item.seg.editedText === item.seg.originalText
                ? null
                : item.seg.editedText;

            segmentsToInsert.push({
              id: item.seg.id ?? crypto.randomUUID(),
              targetId: targetRow.id,
              seqNo: item.seqNo,
              startMs: item.startMs,
              endMs: item.endMs,
              startFrame: item.startFrame,
              endFrame: item.endFrame,
              speaker: item.speaker,
              originalText: item.seg.originalText,
              editedText: normalizedEditedText,
              approved: item.seg.approved ? 1 : 0,
              updatedAt: now,
            });
          }
        }

        if (segmentsToInsert.length > 0) {
          db.insert(videoSegmentsTable).values(segmentsToInsert).run();
        }
      }

      if (markers !== undefined) {
        const existingMarkers = db
          .select()
          .from(videoMarkersTable)
          .where(eq(videoMarkersTable.targetId, targetRow.id))
          .orderBy(asc(videoMarkersTable.timeMs), asc(videoMarkersTable.createdAt))
          .all();

        const existingById = new Map<string, VideoMarkerRow>();
        const existingByKey = new Map<string, VideoMarkerRow[]>();

        for (const row of existingMarkers) {
          existingById.set(row.id, row);
          const key = `${row.createdBy}|${row.kind}|${row.timeMs}|${row.label}`;
          const list = existingByKey.get(key);
          if (list) {
            list.push(row);
          } else {
            existingByKey.set(key, [row]);
          }
        }

        const matchedMarkerIds = new Set<string>();
        const normalizedMarkers = markers.map((marker) => {
          const timeMs = Math.round(marker.timeMs);
          return {
            marker,
            kind: marker.kind ?? 'highlight',
            createdBy: marker.createdBy ?? 'agent',
            timeMs,
            frame:
              marker.frame !== undefined
                ? marker.frame
                : fps !== undefined
                  ? msToFrame(timeMs, fps)
                  : null,
            summary: marker.summary ?? null,
            xPct: marker.xPct ?? null,
            yPct: marker.yPct ?? null,
          };
        });

        const matchedMarkerByIndex = new Array<VideoMarkerRow | null>(
          normalizedMarkers.length,
        ).fill(null);

        // Pass 1: match by explicit marker.id
        for (let i = 0; i < normalizedMarkers.length; i++) {
          const item = normalizedMarkers[i]!;
          if (item.marker.id) {
            const candidate = existingById.get(item.marker.id);
            if (candidate && !matchedMarkerIds.has(candidate.id)) {
              matchedMarkerByIndex[i] = candidate;
              matchedMarkerIds.add(candidate.id);
            }
          }
        }

        // Pass 2: match by (createdBy, kind, timeMs, label)
        for (let i = 0; i < normalizedMarkers.length; i++) {
          if (matchedMarkerByIndex[i]) continue;
          const item = normalizedMarkers[i]!;
          const key = `${item.createdBy}|${item.kind}|${item.timeMs}|${item.marker.label}`;
          const candidates = existingByKey.get(key);
          if (candidates) {
            const candidate = candidates.find(
              (c) => !matchedMarkerIds.has(c.id),
            );
            if (candidate) {
              matchedMarkerByIndex[i] = candidate;
              matchedMarkerIds.add(candidate.id);
            }
          }
        }

        // Only prune unmatched agent-created markers; NEVER delete user markers
        const agentMarkerIdsToDelete = existingMarkers
          .filter(
            (row) => row.createdBy === 'agent' && !matchedMarkerIds.has(row.id),
          )
          .map((row) => row.id);
        if (agentMarkerIdsToDelete.length > 0) {
          db.delete(videoMarkersTable)
            .where(inArray(videoMarkersTable.id, agentMarkerIdsToDelete))
            .run();
        }

        const markersToInsert: Array<typeof videoMarkersTable.$inferInsert> = [];
        for (let i = 0; i < normalizedMarkers.length; i++) {
          const item = normalizedMarkers[i]!;
          const matched = matchedMarkerByIndex[i];

          if (matched) {
            db.update(videoMarkersTable)
              .set({
                kind: item.kind,
                label: item.marker.label,
                summary: item.summary,
                timeMs: item.timeMs,
                frame: item.frame,
                xPct: item.xPct,
                yPct: item.yPct,
                createdBy: item.createdBy,
              })
              .where(eq(videoMarkersTable.id, matched.id))
              .run();
          } else {
            markersToInsert.push({
              id: item.marker.id ?? crypto.randomUUID(),
              targetId: targetRow.id,
              kind: item.kind,
              label: item.marker.label,
              summary: item.summary,
              timeMs: item.timeMs,
              frame: item.frame,
              xPct: item.xPct,
              yPct: item.yPct,
              createdBy: item.createdBy,
              createdAt: now,
            });
          }
        }

        if (markersToInsert.length > 0) {
          db.insert(videoMarkersTable).values(markersToInsert).run();
        }
      }

      return readMediaDataForTarget(toTargetRecord(targetRow));
    });

    return tx.immediate();
  }

  function upsertVideoTarget(
    input: UpsertVideoTargetRequest,
  ): VideoDataResponse {
    const parsed = UpsertVideoTargetRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid video target payload.',
        parsed.error.issues,
      );
    }

    const data = parsed.data;
    const fps =
      data.meta.fps !== undefined &&
      data.meta.fps !== null &&
      Number.isFinite(data.meta.fps) &&
      data.meta.fps > 0
        ? data.meta.fps
        : undefined;

    return upsertMediaTarget({
      kind: 'video',
      title: data.title,
      ref: data.ref,
      meta: data.meta,
      fps,
      segments: data.segments,
      markers: data.markers,
    });
  }

  function getVideoData(targetId: string): VideoDataResponse | null {
    const target = getTargetById(targetId);
    if (!target) return null;
    if (target.kind !== 'video') {
      throw new ArsValidationError(
        `Target "${targetId}" is of kind "${target.kind}", expected "video".`,
        { targetId, kind: target.kind },
      );
    }
    return readMediaDataForTarget(target);
  }

  function upsertAudioTarget(
    input: UpsertAudioTargetRequest,
  ): AudioDataResponse {
    const parsed = UpsertAudioTargetRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid audio target payload.',
        parsed.error.issues,
      );
    }

    const data = parsed.data;
    return upsertMediaTarget({
      kind: 'audio',
      title: data.title,
      ref: data.ref,
      meta: data.meta,
      segments: data.segments,
      markers: data.markers,
    });
  }

  function getAudioData(targetId: string): AudioDataResponse | null {
    const target = getTargetById(targetId);
    if (!target) return null;
    if (target.kind !== 'audio') {
      throw new ArsValidationError(
        `Target "${targetId}" is of kind "${target.kind}", expected "audio".`,
        { targetId, kind: target.kind },
      );
    }
    return readMediaDataForTarget(target);
  }

  function updateVideoSegment(
    targetId: string,
    segmentId: string,
    patch: UpdateVideoSegmentRequest,
  ): VideoSegmentRecord | null {
    const parsed = UpdateVideoSegmentRequestSchema.safeParse(patch);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid video segment update payload.',
        parsed.error.issues,
      );
    }

    const existing = db
      .select()
      .from(videoSegmentsTable)
      .where(
        and(
          eq(videoSegmentsTable.id, segmentId),
          eq(videoSegmentsTable.targetId, targetId),
        ),
      )
      .get();

    if (!existing) return null;

    const data = parsed.data;
    const updates: Partial<typeof videoSegmentsTable.$inferInsert> = {
      updatedAt: new Date().toISOString(),
    };

    if (data.editedText !== undefined) {
      updates.editedText =
        data.editedText === null || data.editedText === existing.originalText
          ? null
          : data.editedText;
    }

    if (data.approved !== undefined) {
      updates.approved = data.approved ? 1 : 0;
    }

    const updated = db
      .update(videoSegmentsTable)
      .set(updates)
      .where(
        and(
          eq(videoSegmentsTable.id, segmentId),
          eq(videoSegmentsTable.targetId, targetId),
        ),
      )
      .returning()
      .get();

    return updated ? toVideoSegmentRecord(updated) : null;
  }

  function approveAllVideoSegments(
    targetId: string,
    approved: boolean,
  ): { updatedCount: number; stats: VideoSegmentStats } {
    const parsed = ApproveAllSegmentsRequestSchema.safeParse({ approved });
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid approve-all payload.',
        parsed.error.issues,
      );
    }

    const now = new Date().toISOString();
    const tx = sqlite.transaction(() => {
      const targetRow = db
        .select()
        .from(targetsTable)
        .where(eq(targetsTable.id, targetId))
        .get();
      if (!targetRow) {
        throw new ArsNotFoundError(`Target "${targetId}" not found.`, {
          targetId,
        });
      }
      if (targetRow.kind !== 'video' && targetRow.kind !== 'audio') {
        throw new ArsValidationError(
          `Target "${targetId}" is of kind "${targetRow.kind}", expected "video" or "audio".`,
          { targetId, kind: targetRow.kind },
        );
      }

      const updatedRows = db
        .update(videoSegmentsTable)
        .set({
          approved: parsed.data.approved ? 1 : 0,
          updatedAt: now,
        })
        .where(eq(videoSegmentsTable.targetId, targetId))
        .returning()
        .all();

      const segments = updatedRows.map(toVideoSegmentRecord);
      return {
        updatedCount: segments.length,
        stats: computeVideoSegmentStats(segments),
      };
    });

    return tx.immediate();
  }

  function createVideoMarker(
    targetId: string,
    input: CreateVideoMarkerRequest,
  ): VideoMarkerRecord {
    const parsed = CreateVideoMarkerRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new ArsValidationError(
        'Invalid video marker payload.',
        parsed.error.issues,
      );
    }

    const target = getTargetById(targetId);
    if (!target) {
      throw new ArsNotFoundError(`Target "${targetId}" not found.`, {
        targetId,
      });
    }
    if (target.kind !== 'video' && target.kind !== 'audio') {
      throw new ArsValidationError(
        `Target "${targetId}" is of kind "${target.kind}", expected "video" or "audio".`,
        { targetId, kind: target.kind },
      );
    }

    const data = parsed.data;
    const timeMs = Math.round(data.timeMs);
    const fps =
      target.meta?.kind === 'video' &&
      target.meta.fps !== undefined &&
      target.meta.fps !== null &&
      target.meta.fps > 0
        ? target.meta.fps
        : undefined;

    const inserted = db
      .insert(videoMarkersTable)
      .values({
        id: crypto.randomUUID(),
        targetId,
        kind: data.kind,
        label: data.label,
        summary: data.summary ?? null,
        timeMs,
        frame:
          data.frame !== undefined
            ? data.frame
            : fps !== undefined
              ? msToFrame(timeMs, fps)
              : null,
        xPct: data.xPct ?? null,
        yPct: data.yPct ?? null,
        createdBy: data.createdBy ?? 'user',
        createdAt: new Date().toISOString(),
      })
      .returning()
      .get();

    return toVideoMarkerRecord(inserted);
  }

  function deleteVideoMarker(targetId: string, markerId: string): boolean {
    const deleted = db
      .delete(videoMarkersTable)
      .where(
        and(
          eq(videoMarkersTable.id, markerId),
          eq(videoMarkersTable.targetId, targetId),
        ),
      )
      .returning({ id: videoMarkersTable.id })
      .get();
    return Boolean(deleted);
  }

  function listVideoTranscriptDiffs(
    filter: { targetId?: string; includeApproved?: boolean } = {},
  ): VideoTranscriptDiffItem[] {
    const conditions: SQL[] = [
      inArray(targetsTable.kind, ['video', 'audio']),
      isNotNull(videoSegmentsTable.editedText),
      sql`${videoSegmentsTable.editedText} != ${videoSegmentsTable.originalText}`,
    ];

    if (filter.targetId) {
      conditions.push(eq(videoSegmentsTable.targetId, filter.targetId));
    }
    if (!filter.includeApproved) {
      conditions.push(eq(videoSegmentsTable.approved, 0));
    }

    const rows = db
      .select({
        segment: videoSegmentsTable,
        target: targetsTable,
      })
      .from(videoSegmentsTable)
      .innerJoin(targetsTable, eq(videoSegmentsTable.targetId, targetsTable.id))
      .where(and(...conditions))
      .orderBy(
        asc(targetsTable.createdAt),
        asc(videoSegmentsTable.seqNo),
        asc(videoSegmentsTable.startMs),
      )
      .all();

    return rows.map(({ segment, target }) => {
      const targetMeta = parseTargetMeta(target.metaJson);
      const targetKind: 'video' | 'audio' =
        target.kind === 'audio' ? 'audio' : 'video';
      const videoAbsPath =
        targetMeta?.kind === 'video' ? targetMeta.absPath : undefined;
      const audioAbsPath =
        targetMeta?.kind === 'audio' ? targetMeta.absPath : undefined;

      return {
        targetId: target.id,
        targetKind,
        targetTitle: target.title,
        targetRef: target.ref,
        ...(videoAbsPath ? { videoAbsPath } : {}),
        ...(audioAbsPath ? { audioAbsPath } : {}),
        segmentId: segment.id,
        seqNo: segment.seqNo,
        startMs: segment.startMs,
        endMs: segment.endMs,
        startFrame: segment.startFrame,
        endFrame: segment.endFrame,
        speaker: segment.speaker,
        originalText: segment.originalText,
        editedText: segment.editedText!,
        approved: segment.approved === 1,
      };
    });
  }

  return {
    getMeta,
    updateTargetUrl,
    createTarget,
    ensureWebTarget,
    listTargets,
    getTargetById,
    getTargetByRef,
    updateTarget,
    deleteTarget,
    createRemark,
    listRemarks,
    getRemarkById,
    getRemarkBySeqNo,
    updateRemark,
    resolveRemarks,
    setRemarkStatus,
    deleteRemark,
    getCounts,
    addAttachment,
    listAttachmentsByRemarkIds,
    getAttachmentById,
    deleteAttachment,
    upsertVideoTarget,
    getVideoData,
    upsertAudioTarget,
    getAudioData,
    updateVideoSegment,
    approveAllVideoSegments,
    createVideoMarker,
    deleteVideoMarker,
    listVideoTranscriptDiffs,
  };
}

export interface OpenedArsWorkspace {
  readonly paths: ArsWorkspacePaths;
  readonly db: ArsDatabase;
  readonly repo: ArsRepository;
  close(): void;
}

export function openArsWorkspace(workspaceRoot: string): OpenedArsWorkspace {
  const paths = getArsPaths(workspaceRoot);
  const db = openArsDb(paths.dbPath, { workspacePath: paths.workspaceRoot });
  const repo = createArsRepository(db, paths.attachmentsDir);
  return {
    paths,
    db,
    repo,
    close() {
      db.close();
    },
  };
}

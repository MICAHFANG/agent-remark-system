import crypto from 'node:crypto';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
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
} from './schema.js';
import {
  AnchorSchema,
  AttachmentKindSchema,
  CreateRemarkRequestSchema,
  CreateTargetRequestSchema,
  MAX_ATTACHMENTS_PER_REMARK,
  RemarkStatusSchema,
  TargetMetaSchema,
  UpdateRemarkRequestSchema,
  UpdateTargetRequestSchema,
  deriveAnchorType,
  type Anchor,
  type AttachmentKind,
  type AttachmentRecord,
  type CreateRemarkRequest,
  type CreateTargetRequest,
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
} from './types.js';
import { getArsPaths, type ArsWorkspacePaths } from './workspace.js';

type TargetRow = typeof targetsTable.$inferSelect;
type RemarkRow = typeof remarksTable.$inferSelect;
type AttachmentRow = typeof attachmentsTable.$inferSelect;
type MetaRow = typeof metaTable.$inferSelect;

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
            'targetId is required when creating an image remark.',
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

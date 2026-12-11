import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { ZodError, z } from 'zod';
import {
  ApproveAllSegmentsRequestSchema,
  ArsError,
  ArsLimitExceededError,
  ArsNotFoundError,
  ArsSecurityError,
  ArsValidationError,
  CreateRemarkRequestSchema,
  CreateTargetRequestSchema,
  CreateVideoMarkerRequestSchema,
  ExportFormatSchema,
  ListRemarksQuerySchema,
  MAX_ATTACHMENTS_PER_REMARK,
  RemarkStatusFilterSchema,
  ResolveRemarksRequestSchema,
  TargetKindSchema,
  UpdateRemarkRequestSchema,
  UpdateTargetRequestSchema,
  UpdateVideoSegmentRequestSchema,
  UpdateWorkspaceConfigRequestSchema,
  UpsertAudioTargetRequestSchema,
  UpsertVideoTargetRequestSchema,
  buildExportPayload,
  deleteAttachmentFile,
  formatRemarksJson,
  formatRemarksMarkdown,
  saveAttachmentFile,
  type ApiErrorResponse,
  type ArsRepository,
  type ArsWorkspacePaths,
  type ExportFormat,
  type HealthResponse,
  type ListRemarksQuery,
  type RemarkWithRelations,
  type TargetKind,
  type TargetRecord,
} from '@ars/core';
import type { ProxyController } from './proxy.js';
import {
  getDefaultOverlayBundlePath,
  getDefaultWebDistDir,
  serveOverlayBundle,
  serveWebSpa,
} from './static.js';
import {
  InlineAttachmentInputSchema,
  parseDataUrlImage,
  parseImageUploadRequest,
  readRegisteredTargetImageFile,
  readSafeAttachmentFile,
  type ParsedImageUpload,
} from './uploads.js';
import {
  buildMediaStreamResponse,
  resolveRegisteredTargetAudioFile,
} from './media.js';
import { resolveRegisteredTargetVideoFile } from './video.js';

export interface CreateArsAppOptions {
  repo: ArsRepository;
  paths: ArsWorkspacePaths;
  proxyController?: ProxyController;
  getServerPort?: () => number | undefined;
  getProxyPort?: () => number | undefined;
  overlayBundlePath?: string;
  webDistDir?: string;
}

const LOCAL_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOCAL_HOST_REGEX = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_REQUEST_BODY_BYTES = 35 * 1024 * 1024; // 35 MiB (covers 25 MiB base64 payload + JSON envelope)

const CreateRemarkBodySchema = CreateRemarkRequestSchema.extend({
  attachments: z
    .array(InlineAttachmentInputSchema)
    .max(MAX_ATTACHMENTS_PER_REMARK)
    .optional(),
});

function isAllowedLocalOrigin(origin: string): boolean {
  return LOCAL_ORIGIN_REGEX.test(origin);
}

function isAllowedLocalHost(host: string): boolean {
  return LOCAL_HOST_REGEX.test(host.trim());
}

function getMediaType(contentType: string | undefined): string {
  if (!contentType) return '';
  return contentType.split(';')[0]?.trim().toLowerCase() ?? '';
}

function buildErrorBody(
  code: string,
  message: string,
  details?: unknown,
): ApiErrorResponse {
  return {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

async function readJsonBody<T>(
  c: Context,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<T> {
  const mediaType = getMediaType(c.req.header('content-type'));
  if (mediaType !== 'application/json') {
    throw new HTTPException(415, {
      message: 'Unsupported Media Type: expected Content-Type "application/json".',
    });
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ArsValidationError('Invalid JSON request body.');
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ArsValidationError('Request validation failed.', parsed.error.issues);
  }
  return parsed.data;
}

function parseIdsQueryParam(values: string[]): number[] | undefined {
  if (values.length === 0) return undefined;

  const ids: number[] = [];
  for (const raw of values) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length === 0) continue;
      if (!/^\d+$/.test(trimmed)) {
        throw new ArsValidationError(
          `Invalid remark id "${trimmed}" in "ids" query parameter.`,
        );
      }
      const num = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(num) || num <= 0) {
        throw new ArsValidationError(
          `Remark id "${trimmed}" must be a positive integer.`,
        );
      }
      ids.push(num);
    }
  }

  return ids.length > 0 ? Array.from(new Set(ids)) : undefined;
}

function parseListRemarksQuery(c: Context): ListRemarksQuery {
  const statusRaw = c.req.query('status');
  const targetIdRaw = c.req.query('targetId');
  const routeOrRefRaw = c.req.query('routeOrRef');
  const limitRaw = c.req.query('limit');
  const idsValues = c.req.queries('ids') ?? [];

  let limit: number | undefined;
  if (limitRaw !== undefined && limitRaw.trim().length > 0) {
    if (!/^\d+$/.test(limitRaw.trim())) {
      throw new ArsValidationError(
        `Invalid "limit" query parameter: "${limitRaw}".`,
      );
    }
    limit = Number.parseInt(limitRaw.trim(), 10);
  }

  const ids = parseIdsQueryParam(idsValues);

  const candidate: Record<string, unknown> = {};
  if (statusRaw !== undefined && statusRaw.trim().length > 0) {
    candidate.status = statusRaw.trim();
  }
  if (targetIdRaw !== undefined && targetIdRaw.trim().length > 0) {
    candidate.targetId = targetIdRaw.trim();
  }
  if (routeOrRefRaw !== undefined && routeOrRefRaw.trim().length > 0) {
    candidate.routeOrRef = routeOrRefRaw.trim();
  }
  if (ids !== undefined) {
    candidate.ids = ids;
  }
  if (limit !== undefined) {
    candidate.limit = limit;
  }

  const parsed = ListRemarksQuerySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ArsValidationError('Invalid query parameters.', parsed.error.issues);
  }
  return parsed.data;
}

function resolveRemarkByParam(
  repo: ArsRepository,
  idParam: string,
): RemarkWithRelations | null {
  const byId = repo.getRemarkById(idParam);
  if (byId) return byId;
  if (/^\d+$/.test(idParam)) {
    const seqNo = Number.parseInt(idParam, 10);
    if (Number.isSafeInteger(seqNo) && seqNo > 0) {
      return repo.getRemarkBySeqNo(seqNo);
    }
  }
  return null;
}

function requireMediaTarget(
  repo: ArsRepository,
  targetId: string,
  allowedKinds: readonly ('video' | 'audio')[],
  label: string,
): TargetRecord {
  const target = repo.getTargetById(targetId);
  if (
    !target ||
    (target.kind !== 'video' && target.kind !== 'audio') ||
    !allowedKinds.includes(target.kind)
  ) {
    throw new ArsNotFoundError(`${label} target "${targetId}" not found.`);
  }
  return target;
}

function buildImageBinaryResponse(
  buffer: Buffer,
  mimeType: string,
  cacheControl: string,
): Response {
  const headers: Record<string, string> = {
    'Content-Type': mimeType,
    'Content-Length': String(buffer.byteLength),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
  };
  if (mimeType === 'image/svg+xml') {
    headers['Content-Security-Policy'] = 'sandbox';
  }
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers,
  });
}

function assertHttpOrHttpsUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ArsValidationError(`Invalid URL: "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ArsValidationError(
      `Target URL must use http:// or https:// protocol (got "${parsed.protocol}").`,
    );
  }
}

export function createArsApp(options: CreateArsAppOptions): Hono {
  const { repo, paths, proxyController } = options;
  const overlayBundlePath =
    options.overlayBundlePath ?? getDefaultOverlayBundlePath();
  const webDistDir = options.webDistDir ?? getDefaultWebDistDir();

  const app = new Hono();

  // Local-only security guard (DNS rebinding, CSRF Origin, and write Content-Type checks)
  app.use('/api/*', async (c, next) => {
    const host = c.req.header('host');
    if (host !== undefined && !isAllowedLocalHost(host)) {
      return c.json(
        buildErrorBody(
          'SECURITY_ERROR',
          `Forbidden Host header "${host}": ARS API only accepts local requests.`,
        ),
        403,
      );
    }

    const method = c.req.method.toUpperCase();
    if (!SAFE_HTTP_METHODS.has(method)) {
      const origin = c.req.header('origin');
      if (origin !== undefined && !isAllowedLocalOrigin(origin)) {
        return c.json(
          buildErrorBody(
            'SECURITY_ERROR',
            `Forbidden Origin "${origin}": cross-origin writes are rejected.`,
          ),
          403,
        );
      }

      const mediaType = getMediaType(c.req.header('content-type'));
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        if (
          mediaType !== 'application/json' &&
          mediaType !== 'multipart/form-data'
        ) {
          return c.json(
            buildErrorBody(
              'UNSUPPORTED_MEDIA_TYPE',
              'Write requests require Content-Type "application/json" or "multipart/form-data".',
            ),
            415,
          );
        }
      } else if (
        method === 'DELETE' &&
        mediaType.length > 0 &&
        mediaType !== 'application/json'
      ) {
        return c.json(
          buildErrorBody(
            'UNSUPPORTED_MEDIA_TYPE',
            'DELETE requests with a Content-Type header must use "application/json".',
          ),
          415,
        );
      }
    }

    await next();
  });

  // Cap raw request body size before buffering JSON/multipart payloads
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_REQUEST_BODY_BYTES,
      onError: (c) =>
        c.json(
          buildErrorBody(
            'PAYLOAD_TOO_LARGE',
            `Request body exceeds maximum allowed size (${MAX_REQUEST_BODY_BYTES} bytes).`,
          ),
          413,
        ),
    }),
  );

  // CORS for localhost / 127.0.0.1 origins on API routes
  app.use(
    '/api/*',
    cors({
      origin: (origin) => (isAllowedLocalOrigin(origin) ? origin : null),
      allowMethods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Range'],
      exposeHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
      credentials: true,
      maxAge: 86400,
    }),
  );

  // Unified error boundary mapping domain & validation errors to ApiErrorResponseSchema
  app.onError((err, c) => {
    if (err instanceof ArsValidationError) {
      return c.json(buildErrorBody(err.code, err.message, err.details), 400);
    }
    if (err instanceof ArsSecurityError) {
      return c.json(buildErrorBody(err.code, err.message, err.details), 403);
    }
    if (err instanceof ArsNotFoundError) {
      return c.json(buildErrorBody(err.code, err.message, err.details), 404);
    }
    if (err instanceof ArsLimitExceededError) {
      return c.json(buildErrorBody(err.code, err.message, err.details), 409);
    }
    if (err instanceof ArsError) {
      return c.json(buildErrorBody(err.code, err.message, err.details), 400);
    }
    if (err instanceof ZodError) {
      return c.json(
        buildErrorBody('VALIDATION_ERROR', 'Validation failed.', err.issues),
        400,
      );
    }
    if (err instanceof HTTPException) {
      const code =
        err.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'HTTP_ERROR';
      return c.json(
        buildErrorBody(code, err.message || 'HTTP request failed.'),
        err.status,
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        buildErrorBody('INVALID_JSON', 'Malformed JSON payload.'),
        400,
      );
    }

    return c.json(
      buildErrorBody('INTERNAL_ERROR', 'An unexpected internal error occurred.'),
      500,
    );
  });

  function buildHealthResponse(): HealthResponse {
    const meta = repo.getMeta();
    const counts = repo.getCounts();
    const serverPort = options.getServerPort?.();
    const proxyPort = options.getProxyPort?.();

    return {
      ok: true,
      workspacePath: meta.workspacePath,
      targetUrl: meta.targetUrl,
      ...(serverPort !== undefined && serverPort > 0 ? { serverPort } : {}),
      ...(proxyPort !== undefined && proxyPort > 0 ? { proxyPort } : {}),
      schemaVersion: meta.schemaVersion,
      counts,
    };
  }

  // -------------------------------------------------------------------------
  // Health & Workspace Config
  // -------------------------------------------------------------------------

  app.get('/api/health', (c) => {
    return c.json(buildHealthResponse());
  });

  app.patch('/api/config', async (c) => {
    const body = await readJsonBody(c, UpdateWorkspaceConfigRequestSchema);
    if (body.targetUrl !== null) {
      assertHttpOrHttpsUrl(body.targetUrl);
    }

    const meta = repo.updateTargetUrl(body.targetUrl);
    const target = body.targetUrl ? repo.ensureWebTarget(body.targetUrl) : null;
    proxyController?.setTargetUrl(body.targetUrl);

    return c.json({
      ...buildHealthResponse(),
      meta,
      target,
    });
  });

  // -------------------------------------------------------------------------
  // Targets
  // -------------------------------------------------------------------------

  app.get('/api/targets', (c) => {
    const kindRaw = c.req.query('kind');
    let kind: TargetKind | undefined;
    if (kindRaw !== undefined && kindRaw.trim().length > 0) {
      const parsed = TargetKindSchema.safeParse(kindRaw.trim());
      if (!parsed.success) {
        throw new ArsValidationError(
          `Invalid target kind "${kindRaw}".`,
          parsed.error.issues,
        );
      }
      kind = parsed.data;
    }

    const targets = repo.listTargets(kind);
    return c.json({ targets });
  });

  app.post('/api/targets', async (c) => {
    const body = await readJsonBody(c, CreateTargetRequestSchema);
    const target = repo.createTarget(body);
    return c.json({ target }, 201);
  });

  app.post('/api/targets/upload-image', async (c) => {
    const upload = await parseImageUploadRequest(c);
    const saved = saveAttachmentFile(paths.attachmentsDir, {
      data: upload.data,
      mimeType: upload.mimeType,
      prefix: 'img',
    });

    try {
      const fallbackTitle = upload.originalFilename
        ? path.basename(upload.originalFilename)
        : saved.filename;
      const title = upload.title ?? fallbackTitle;

      const target = repo.createTarget({
        kind: 'image',
        title,
        ref: `.ars/attachments/${saved.filename}`,
        meta: {
          kind: 'image',
          ...(upload.originalFilename
            ? { originalPath: upload.originalFilename }
            : {}),
          absPath: saved.absPath,
          storedFilename: saved.filename,
          mimeType: saved.mimeType,
          width: saved.width,
          height: saved.height,
          sizeBytes: saved.sizeBytes,
        },
      });

      return c.json({ target }, 201);
    } catch (err) {
      try {
        deleteAttachmentFile(paths.attachmentsDir, saved.filename);
      } catch {
        // Best-effort cleanup
      }
      throw err;
    }
  });

  app.post('/api/targets/video', async (c) => {
    const body = await readJsonBody(c, UpsertVideoTargetRequestSchema);
    const videoData = repo.upsertVideoTarget(body);
    return c.json({ target: videoData.target, videoData }, 201);
  });

  app.post('/api/targets/audio', async (c) => {
    const body = await readJsonBody(c, UpsertAudioTargetRequestSchema);
    const upserted = repo.upsertAudioTarget(body);
    const audioData = repo.getAudioData(upserted.target.id) ?? upserted;
    return c.json({ target: audioData.target, audioData }, 201);
  });

  app.patch('/api/targets/:id', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c, UpdateTargetRequestSchema);
    const target = repo.updateTarget(id, body);
    if (!target) {
      throw new ArsNotFoundError(`Target "${id}" not found.`);
    }
    return c.json({ target });
  });

  app.delete('/api/targets/:id', (c) => {
    const id = c.req.param('id');
    const existing = repo.getTargetById(id);
    if (!existing) {
      throw new ArsNotFoundError(`Target "${id}" not found.`);
    }

    const deleted = repo.deleteTarget(id);
    if (!deleted) {
      throw new ArsNotFoundError(`Target "${id}" not found.`);
    }

    if (existing.meta?.kind === 'image' && existing.meta.storedFilename) {
      try {
        deleteAttachmentFile(paths.attachmentsDir, existing.meta.storedFilename);
      } catch {
        // Best-effort cleanup
      }
    }

    return c.json({ deleted: true, id });
  });

  app.get('/api/targets/:id/file', (c) => {
    const id = c.req.param('id');
    const target = repo.getTargetById(id);
    if (!target) {
      throw new ArsNotFoundError(`Target "${id}" not found.`);
    }

    const file = readRegisteredTargetImageFile(paths, target);
    return buildImageBinaryResponse(
      file.buffer,
      file.mimeType,
      'private, max-age=60',
    );
  });

  app.on(['GET', 'HEAD'], '/api/targets/:id/video', (c) => {
    const id = c.req.param('id');
    const target = repo.getTargetById(id);
    const videoFile = resolveRegisteredTargetVideoFile(target, id);
    return buildMediaStreamResponse(videoFile, {
      rangeHeader: c.req.header('range'),
      headOnly: c.req.method.toUpperCase() === 'HEAD',
    });
  });

  app.get('/api/targets/:id/video-data', (c) => {
    const id = c.req.param('id');
    requireMediaTarget(repo, id, ['video'], 'Video');
    const videoData = repo.getVideoData(id);
    if (!videoData) {
      throw new ArsNotFoundError(`Video target "${id}" not found.`);
    }
    return c.json(videoData);
  });

  app.on(['GET', 'HEAD'], '/api/targets/:id/audio', (c) => {
    const id = c.req.param('id');
    const target = repo.getTargetById(id);
    const audioFile = resolveRegisteredTargetAudioFile(target, id);
    return buildMediaStreamResponse(audioFile, {
      rangeHeader: c.req.header('range'),
      headOnly: c.req.method.toUpperCase() === 'HEAD',
    });
  });

  app.get('/api/targets/:id/audio-data', (c) => {
    const id = c.req.param('id');
    requireMediaTarget(repo, id, ['audio'], 'Audio');
    const audioData = repo.getAudioData(id);
    if (!audioData) {
      throw new ArsNotFoundError(`Audio target "${id}" not found.`);
    }
    return c.json(audioData);
  });

  app.post('/api/targets/:id/segments/approve-all', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c, ApproveAllSegmentsRequestSchema);
    requireMediaTarget(repo, id, ['video', 'audio'], 'Media');
    const result = repo.approveAllVideoSegments(id, body.approved);
    return c.json(result);
  });

  app.patch('/api/targets/:id/segments/:segmentId', async (c) => {
    const id = c.req.param('id');
    const segmentId = c.req.param('segmentId');
    const body = await readJsonBody(c, UpdateVideoSegmentRequestSchema);
    const target = requireMediaTarget(repo, id, ['video', 'audio'], 'Media');
    const segment = repo.updateVideoSegment(id, segmentId, body);
    if (!segment) {
      throw new ArsNotFoundError(
        `Segment "${segmentId}" not found for target "${id}".`,
      );
    }
    const mediaData =
      target.kind === 'audio' ? repo.getAudioData(id) : repo.getVideoData(id);
    if (!mediaData) {
      throw new ArsNotFoundError(`Media target "${id}" not found.`);
    }
    return c.json({ segment, stats: mediaData.stats });
  });

  app.post('/api/targets/:id/markers', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c, CreateVideoMarkerRequestSchema);
    requireMediaTarget(repo, id, ['video', 'audio'], 'Media');
    const marker = repo.createVideoMarker(id, body);
    return c.json({ marker }, 201);
  });

  app.delete('/api/targets/:id/markers/:markerId', (c) => {
    const id = c.req.param('id');
    const markerId = c.req.param('markerId');
    requireMediaTarget(repo, id, ['video', 'audio'], 'Media');
    const deleted = repo.deleteVideoMarker(id, markerId);
    if (!deleted) {
      throw new ArsNotFoundError(
        `Marker "${markerId}" not found for target "${id}".`,
      );
    }
    return c.json({ deleted: true });
  });

  // -------------------------------------------------------------------------
  // Remarks
  // -------------------------------------------------------------------------

  app.get('/api/remarks', (c) => {
    const query = parseListRemarksQuery(c);
    const remarks = repo.listRemarks(query);
    const counts = repo.getCounts();
    return c.json({ remarks, counts });
  });

  app.post('/api/remarks', async (c) => {
    const body = await readJsonBody(c, CreateRemarkBodySchema);
    const { attachments: inlineAttachments, ...remarkInput } = body;

    // Parse & validate all inline attachments BEFORE writing remark or files
    const parsedUploads: ParsedImageUpload[] = [];
    if (inlineAttachments && inlineAttachments.length > 0) {
      for (const att of inlineAttachments) {
        parsedUploads.push(
          parseDataUrlImage({
            dataUrl: att.dataUrl,
            filename: att.filename,
            kind: att.kind,
          }),
        );
      }
    }

    const created = repo.createRemark(remarkInput);

    if (parsedUploads.length === 0) {
      return c.json({ remark: created }, 201);
    }

    const savedFilenames: string[] = [];
    try {
      for (const upload of parsedUploads) {
        const saved = saveAttachmentFile(paths.attachmentsDir, {
          data: upload.data,
          mimeType: upload.mimeType,
          prefix: 'att',
        });
        savedFilenames.push(saved.filename);
        repo.addAttachment({
          remarkId: created.id,
          kind: upload.kind ?? 'reference',
          filename: saved.filename,
          mimeType: saved.mimeType,
          width: saved.width,
          height: saved.height,
        });
      }
    } catch (err) {
      for (const filename of savedFilenames) {
        try {
          deleteAttachmentFile(paths.attachmentsDir, filename);
        } catch {
          // Best-effort cleanup
        }
      }
      repo.deleteRemark(created.id);
      throw err;
    }

    const hydrated = repo.getRemarkById(created.id) ?? created;
    return c.json({ remark: hydrated }, 201);
  });

  app.post('/api/remarks/resolve', async (c) => {
    const body = await readJsonBody(c, ResolveRemarksRequestSchema);
    const remarks = repo.resolveRemarks(body.seqNos, body.note);
    return c.json({ remarks });
  });

  app.get('/api/remarks/:id', (c) => {
    const id = c.req.param('id');
    const remark = resolveRemarkByParam(repo, id);
    if (!remark) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }
    return c.json({ remark });
  });

  app.patch('/api/remarks/:id', async (c) => {
    const id = c.req.param('id');
    const existing = resolveRemarkByParam(repo, id);
    if (!existing) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }

    const body = await readJsonBody(c, UpdateRemarkRequestSchema);
    const updated = repo.updateRemark(existing.id, body);
    if (!updated) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }
    return c.json({ remark: updated });
  });

  app.delete('/api/remarks/:id', (c) => {
    const id = c.req.param('id');
    const existing = resolveRemarkByParam(repo, id);
    if (!existing) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }

    const deleted = repo.deleteRemark(existing.id);
    if (!deleted) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }
    return c.json({ deleted: true, id: existing.id });
  });

  // -------------------------------------------------------------------------
  // Attachments
  // -------------------------------------------------------------------------

  app.post('/api/remarks/:id/attachments', async (c) => {
    const id = c.req.param('id');
    const remark = resolveRemarkByParam(repo, id);
    if (!remark) {
      throw new ArsNotFoundError(`Remark "${id}" not found.`);
    }
    if (remark.attachments.length >= MAX_ATTACHMENTS_PER_REMARK) {
      throw new ArsLimitExceededError(
        `Remark already has the maximum of ${MAX_ATTACHMENTS_PER_REMARK} attachments.`,
        { remarkId: remark.id, limit: MAX_ATTACHMENTS_PER_REMARK },
      );
    }

    const upload = await parseImageUploadRequest(c);
    const saved = saveAttachmentFile(paths.attachmentsDir, {
      data: upload.data,
      mimeType: upload.mimeType,
      prefix: 'att',
    });

    try {
      const attachment = repo.addAttachment({
        remarkId: remark.id,
        kind: upload.kind ?? 'reference',
        filename: saved.filename,
        mimeType: saved.mimeType,
        width: saved.width,
        height: saved.height,
      });
      return c.json({ attachment }, 201);
    } catch (err) {
      try {
        deleteAttachmentFile(paths.attachmentsDir, saved.filename);
      } catch {
        // Best-effort cleanup
      }
      throw err;
    }
  });

  app.delete('/api/attachments/:id', (c) => {
    const id = c.req.param('id');
    const deleted = repo.deleteAttachment(id);
    if (!deleted) {
      throw new ArsNotFoundError(`Attachment "${id}" not found.`);
    }
    return c.json({ deleted: true, id });
  });

  app.get('/api/attachments/file/:filename', (c) => {
    const filename = c.req.param('filename');
    const file = readSafeAttachmentFile(paths.attachmentsDir, filename);
    return buildImageBinaryResponse(
      file.buffer,
      file.mimeType,
      'private, max-age=3600',
    );
  });

  app.get('/api/attachments/file/*', () => {
    throw new ArsSecurityError(
      'Invalid attachment filename (path traversal rejected).',
    );
  });

  // -------------------------------------------------------------------------
  // Export
  // -------------------------------------------------------------------------

  app.get('/api/export', (c) => {
    const formatRaw = c.req.query('format')?.trim() || 'json';
    const parsedFormat = ExportFormatSchema.safeParse(formatRaw);
    if (!parsedFormat.success) {
      throw new ArsValidationError(
        `Invalid export format "${formatRaw}". Expected "md" or "json".`,
        parsedFormat.error.issues,
      );
    }
    const format: ExportFormat = parsedFormat.data;

    const statusRaw = c.req.query('status')?.trim();
    let status: ListRemarksQuery['status'];
    if (statusRaw && statusRaw.length > 0) {
      const parsedStatus = RemarkStatusFilterSchema.safeParse(statusRaw);
      if (!parsedStatus.success) {
        throw new ArsValidationError(
          `Invalid status filter "${statusRaw}".`,
          parsedStatus.error.issues,
        );
      }
      status = parsedStatus.data;
    }

    const targetId = c.req.query('targetId')?.trim() || undefined;
    const ids = parseIdsQueryParam(c.req.queries('ids') ?? []);
    const rawFlag = c.req.query('raw')?.trim();
    const isRaw = rawFlag === '1' || rawFlag === 'true';

    const meta = repo.getMeta();
    const remarks = repo.listRemarks({
      ...(status ? { status } : {}),
      ...(targetId ? { targetId } : {}),
      ...(ids ? { ids } : {}),
    });
    const transcriptDiffs = repo.listVideoTranscriptDiffs({
      ...(targetId ? { targetId } : {}),
      includeApproved: false,
    });
    const exportedAt = new Date().toISOString();

    if (format === 'md') {
      const markdown = formatRemarksMarkdown(
        meta,
        remarks,
        exportedAt,
        transcriptDiffs,
      );
      return new Response(markdown, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (isRaw) {
      const jsonText = formatRemarksJson(
        meta,
        remarks,
        exportedAt,
        transcriptDiffs,
      );
      return new Response(jsonText, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    return c.json(
      buildExportPayload(meta, remarks, exportedAt, transcriptDiffs),
    );
  });

  // Explicit 404 JSON for unmatched /api/* routes
  app.all('/api/*', (c) => {
    return c.json(
      buildErrorBody('NOT_FOUND', `API route "${c.req.path}" not found.`),
      404,
    );
  });

  // -------------------------------------------------------------------------
  // Static Hosting: /overlay.js + Workbench Web SPA
  // -------------------------------------------------------------------------

  app.get('/overlay.js', (c) => {
    return serveOverlayBundle(c, overlayBundlePath);
  });

  app.get('*', (c) => {
    return serveWebSpa(c, webDistDir);
  });

  return app;
}

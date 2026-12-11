import fs from 'node:fs';
import path from 'node:path';
import type { Context } from 'hono';
import { z } from 'zod';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ArsNotFoundError,
  ArsSecurityError,
  ArsValidationError,
  AttachmentKindSchema,
  detectImageMimeType,
  isAllowedImageMimeType,
  resolveSafeAttachmentPath,
  type AllowedImageMimeType,
  type ArsWorkspacePaths,
  type AttachmentKind,
  type TargetRecord,
} from '@ars/core';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB

export const DataUrlUploadSchema = z.object({
  dataUrl: z.string().min(1),
  filename: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1).optional(),
  kind: AttachmentKindSchema.optional(),
});

export const InlineAttachmentInputSchema = z.object({
  dataUrl: z.string().min(1),
  filename: z.string().trim().min(1).optional(),
  kind: AttachmentKindSchema.default('reference'),
});

export type InlineAttachmentInput = z.infer<typeof InlineAttachmentInputSchema>;

export interface ParsedImageUpload {
  data: Buffer;
  mimeType: AllowedImageMimeType;
  originalFilename?: string;
  title?: string;
  kind?: AttachmentKind;
}

function looksLikeSvg(buffer: Uint8Array): boolean {
  const head = Buffer.from(buffer.subarray(0, 512))
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  return (
    head.startsWith('<svg') ||
    (head.startsWith('<?xml') && head.includes('<svg'))
  );
}

export function resolveValidatedImageMime(
  buffer: Uint8Array,
  declaredMime?: string | null,
  filename?: string,
): AllowedImageMimeType {
  // Prefer magic-byte inspection over client-declared headers
  const magicDetected = detectImageMimeType('', buffer);
  if (magicDetected && isAllowedImageMimeType(magicDetected)) {
    return magicDetected;
  }

  const normalizedDeclared = declaredMime?.split(';')[0]?.trim().toLowerCase();
  const extDetected = filename ? detectImageMimeType(filename) : null;

  if (
    (normalizedDeclared === 'image/svg+xml' || extDetected === 'image/svg+xml') &&
    looksLikeSvg(buffer)
  ) {
    return 'image/svg+xml';
  }

  throw new ArsValidationError(
    `Unsupported or corrupted image payload. Allowed MIME types: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}`,
    { declaredMime: normalizedDeclared ?? null, filename: filename ?? null },
  );
}

export function parseDataUrlImage(input: {
  dataUrl: string;
  filename?: string;
  title?: string;
  kind?: AttachmentKind;
}): ParsedImageUpload {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(input.dataUrl.trim());
  if (!match) {
    throw new ArsValidationError('Invalid dataUrl format. Expected data:<mime>;base64,<payload>.');
  }

  const declaredMime = match[1]?.trim().toLowerCase() ?? '';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? '';

  if (payload.length === 0) {
    throw new ArsValidationError('Empty image dataUrl payload.');
  }

  let data: Buffer;
  if (isBase64) {
    const cleaned = payload.replace(/\s+/g, '');
    // Estimate decoded size before allocating huge buffers
    const estimatedBytes = Math.ceil((cleaned.length * 3) / 4);
    if (estimatedBytes > MAX_UPLOAD_BYTES) {
      throw new ArsValidationError(
        `Image payload exceeds maximum allowed size (${MAX_UPLOAD_BYTES} bytes).`,
      );
    }
    data = Buffer.from(cleaned, 'base64');
  } else {
    try {
      data = Buffer.from(decodeURIComponent(payload), 'utf8');
    } catch {
      throw new ArsValidationError('Invalid URL-encoded dataUrl payload.');
    }
  }

  if (data.byteLength === 0) {
    throw new ArsValidationError('Decoded image payload is empty.');
  }
  if (data.byteLength > MAX_UPLOAD_BYTES) {
    throw new ArsValidationError(
      `Image payload exceeds maximum allowed size (${MAX_UPLOAD_BYTES} bytes).`,
    );
  }

  const mimeType = resolveValidatedImageMime(data, declaredMime, input.filename);

  return {
    data,
    mimeType,
    originalFilename: input.filename,
    title: input.title,
    kind: input.kind,
  };
}

export async function parseImageUploadRequest(
  c: Context,
): Promise<ParsedImageUpload> {
  const contentType = (c.req.header('content-type') ?? '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      throw new ArsValidationError('Invalid multipart/form-data body.');
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof Blob)) {
      throw new ArsValidationError(
        'Multipart upload requires a "file" field containing an image.',
      );
    }

    if (fileEntry.size === 0) {
      throw new ArsValidationError('Uploaded image file is empty.');
    }
    if (fileEntry.size > MAX_UPLOAD_BYTES) {
      throw new ArsValidationError(
        `Uploaded file exceeds maximum allowed size (${MAX_UPLOAD_BYTES} bytes).`,
      );
    }

    const data = Buffer.from(await fileEntry.arrayBuffer());
    const rawFilename =
      typeof formData.get('filename') === 'string' &&
      String(formData.get('filename')).trim().length > 0
        ? String(formData.get('filename')).trim()
        : fileEntry instanceof File && fileEntry.name.trim().length > 0
          ? fileEntry.name.trim()
          : undefined;

    const rawTitle = formData.get('title');
    const title =
      typeof rawTitle === 'string' && rawTitle.trim().length > 0
        ? rawTitle.trim()
        : undefined;

    const rawKind = formData.get('kind');
    let kind: AttachmentKind | undefined;
    if (typeof rawKind === 'string' && rawKind.trim().length > 0) {
      const parsedKind = AttachmentKindSchema.safeParse(rawKind.trim());
      if (!parsedKind.success) {
        throw new ArsValidationError(
          `Invalid attachment kind "${rawKind}".`,
          parsedKind.error.issues,
        );
      }
      kind = parsedKind.data;
    }

    const mimeType = resolveValidatedImageMime(data, fileEntry.type, rawFilename);

    return {
      data,
      mimeType,
      originalFilename: rawFilename,
      title,
      kind,
    };
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ArsValidationError(
      'Invalid JSON body. Expected { dataUrl, filename?, title?, kind? } or multipart/form-data.',
    );
  }

  const parsed = DataUrlUploadSchema.safeParse(body);
  if (!parsed.success) {
    throw new ArsValidationError('Invalid image upload payload.', parsed.error.issues);
  }

  return parseDataUrlImage(parsed.data);
}

export interface LoadedImageFile {
  absPath: string;
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
}

export function readSafeAttachmentFile(
  attachmentsDir: string,
  filename: string,
): LoadedImageFile {
  const absPath = resolveSafeAttachmentPath(attachmentsDir, filename);

  if (!fs.existsSync(absPath)) {
    throw new ArsNotFoundError(`Attachment file "${filename}" not found.`);
  }

  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new ArsSecurityError(`Attachment "${filename}" is not a regular file.`);
  }

  // Extra symlink containment guard
  const realBase = fs.realpathSync(path.resolve(attachmentsDir));
  const realTarget = fs.realpathSync(absPath);
  const prefix = realBase.endsWith(path.sep) ? realBase : `${realBase}${path.sep}`;
  if (!realTarget.startsWith(prefix)) {
    throw new ArsSecurityError(
      `Attachment "${filename}" symlink resolves outside attachments directory.`,
    );
  }

  const buffer = fs.readFileSync(realTarget);
  const mimeType = resolveValidatedImageMime(buffer, undefined, filename);

  return { absPath: realTarget, buffer, mimeType };
}

export function readRegisteredTargetImageFile(
  paths: ArsWorkspacePaths,
  target: TargetRecord,
): LoadedImageFile {
  if (target.kind !== 'image') {
    throw new ArsValidationError(
      `Target "${target.id}" is of kind "${target.kind}", not "image".`,
    );
  }

  let candidatePath: string;
  let requireWorkspaceContainment = false;
  if (target.meta?.kind === 'image' && target.meta.storedFilename) {
    candidatePath = resolveSafeAttachmentPath(
      paths.attachmentsDir,
      target.meta.storedFilename,
    );
  } else if (target.meta?.kind === 'image' && target.meta.absPath) {
    candidatePath = path.resolve(target.meta.absPath);
  } else {
    const resolvedRoot = path.resolve(paths.workspaceRoot);
    const resolved = path.resolve(resolvedRoot, target.ref);
    const prefix = resolvedRoot.endsWith(path.sep)
      ? resolvedRoot
      : `${resolvedRoot}${path.sep}`;
    if (resolved !== resolvedRoot && !resolved.startsWith(prefix)) {
      throw new ArsSecurityError(
        `Image target ref escapes workspace root: "${target.ref}"`,
      );
    }
    candidatePath = resolved;
    requireWorkspaceContainment = true;
  }

  if (!fs.existsSync(candidatePath)) {
    throw new ArsNotFoundError(
      `Image file for target "${target.id}" does not exist on disk.`,
    );
  }

  const stat = fs.statSync(candidatePath);
  if (!stat.isFile()) {
    throw new ArsSecurityError(
      `Image target "${target.id}" path is not a regular file.`,
    );
  }

  let finalPath = candidatePath;
  if (requireWorkspaceContainment) {
    const realRoot = fs.realpathSync(path.resolve(paths.workspaceRoot));
    const realTarget = fs.realpathSync(candidatePath);
    const realPrefix = realRoot.endsWith(path.sep)
      ? realRoot
      : `${realRoot}${path.sep}`;
    if (!realTarget.startsWith(realPrefix)) {
      throw new ArsSecurityError(
        `Image target ref symlink escapes workspace root: "${target.ref}"`,
      );
    }
    finalPath = realTarget;
  }

  const buffer = fs.readFileSync(finalPath);
  const declaredMime =
    target.meta?.kind === 'image' ? target.meta.mimeType : undefined;

  let mimeType: AllowedImageMimeType;
  try {
    mimeType = resolveValidatedImageMime(buffer, declaredMime, finalPath);
  } catch {
    throw new ArsSecurityError(
      `Registered target "${target.id}" does not point to a valid image file.`,
    );
  }

  return {
    absPath: finalPath,
    buffer,
    mimeType,
  };
}

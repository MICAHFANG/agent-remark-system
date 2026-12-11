import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ArsSecurityError, ArsValidationError } from './errors.js';
import { ALLOWED_IMAGE_MIME_TYPES, type AllowedImageMimeType } from './types.js';

/**
 * Strict safe filename pattern:
 * - starts with alphanumeric
 * - only alphanumerics, dots, underscores, hyphens
 * - 1..200 chars total
 * - explicitly rejects `..` sequences and any path separator
 */
export const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

const EXT_TO_MIME: Record<string, AllowedImageMimeType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export function assertSafeAttachmentFilename(filename: string): string {
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new ArsSecurityError('Attachment filename must be a non-empty string.');
  }
  if (
    filename.includes('\0') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..')
  ) {
    throw new ArsSecurityError(
      `Invalid attachment filename (path traversal rejected): "${filename}"`,
      { filename },
    );
  }
  if (path.basename(filename) !== filename) {
    throw new ArsSecurityError(
      `Invalid attachment filename (must be a bare basename): "${filename}"`,
      { filename },
    );
  }
  if (!SAFE_FILENAME_REGEX.test(filename)) {
    throw new ArsSecurityError(
      `Attachment filename "${filename}" violates strict safe filename policy.`,
      { filename },
    );
  }
  return filename;
}

/**
 * Resolves a filename strictly inside `attachmentsDir` with multi-layer traversal protection:
 * 1. Strict regex + `..` / separator / null-byte rejection
 * 2. `path.basename` equality check
 * 3. Canonical `path.resolve` containment check inside `attachmentsDir + path.sep`
 */
export function resolveSafeAttachmentPath(
  attachmentsDir: string,
  filename: string,
): string {
  const safeName = assertSafeAttachmentFilename(filename);
  const resolvedBase = path.resolve(attachmentsDir);
  const resolvedTarget = path.resolve(resolvedBase, safeName);

  const prefix = resolvedBase.endsWith(path.sep)
    ? resolvedBase
    : `${resolvedBase}${path.sep}`;

  if (
    resolvedTarget === resolvedBase ||
    !resolvedTarget.startsWith(prefix) ||
    path.dirname(resolvedTarget) !== resolvedBase
  ) {
    throw new ArsSecurityError(
      `Resolved attachment path escapes attachments directory: "${filename}"`,
      { filename, attachmentsDir: resolvedBase },
    );
  }

  return resolvedTarget;
}

export function sanitizeOriginalFilename(
  originalName: string,
  fallbackExt = '.png',
): string {
  const base = path.basename(originalName);
  const ext = path.extname(base).toLowerCase();
  const stem = path
    .basename(base, ext)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const safeExt =
    ext && EXT_TO_MIME[ext]
      ? ext
      : fallbackExt.startsWith('.')
        ? fallbackExt
        : `.${fallbackExt}`;

  const safeStem = stem.length > 0 ? stem : 'attachment';
  const candidate = `${safeStem}${safeExt}`;
  return assertSafeAttachmentFilename(candidate);
}

export function generateAttachmentFilename(
  mimeType: string,
  prefix = 'att',
): string {
  const normalizedPrefix =
    prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'att';
  const ext = MIME_TO_EXT[mimeType.toLowerCase()] ?? '.bin';
  const timestamp = Date.now().toString(36);
  const rand = crypto.randomBytes(6).toString('hex');
  return assertSafeAttachmentFilename(
    `${normalizedPrefix}-${timestamp}-${rand}${ext}`,
  );
}

export function detectImageMimeType(
  filePath: string,
  buffer?: Uint8Array,
): AllowedImageMimeType | null {
  if (buffer && buffer.length >= 12) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF: GIF87a / GIF89a
    if (
      buffer[0] === 0x47 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x38
    ) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return 'image/webp';
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  return EXT_TO_MIME[ext] ?? null;
}

export function isAllowedImageMimeType(
  mimeType: string,
): mimeType is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
    mimeType.toLowerCase(),
  );
}

/**
 * Pure-TS header parser for PNG, GIF, JPEG, WebP natural dimensions.
 * Zero native image-processing dependencies.
 */
export function readImageDimensions(
  data: Uint8Array,
): { width: number; height: number } | null {
  if (data.length < 10) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  // PNG: IHDR chunk width/height at byte offsets 16..23 (big-endian)
  if (
    data.length >= 24 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
  }

  // GIF: width/height at offsets 6..9 (little-endian)
  if (
    data.length >= 10 &&
    data[0] === 0x47 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x38
  ) {
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    if (width > 0 && height > 0) return { width, height };
  }

  // WebP: VP8 / VP8L / VP8X
  if (
    data.length >= 30 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  ) {
    const chunk = String.fromCharCode(
      data[12] ?? 0,
      data[13] ?? 0,
      data[14] ?? 0,
      data[15] ?? 0,
    );
    if (chunk === 'VP8X' && data.length >= 30) {
      const width =
        1 +
        ((data[24] ?? 0) | ((data[25] ?? 0) << 8) | ((data[26] ?? 0) << 16));
      const height =
        1 +
        ((data[27] ?? 0) | ((data[28] ?? 0) << 8) | ((data[29] ?? 0) << 16));
      if (width > 0 && height > 0) return { width, height };
    }
    if (chunk === 'VP8 ' && data.length >= 30) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
    if (chunk === 'VP8L' && data.length >= 25) {
      const bits = view.getUint32(21, true);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { width, height };
    }
  }

  // JPEG: scan SOF markers (0xFFC0..0xFFC3, 0xFFC5..0xFFC7, 0xFFC9..0xFFCB, 0xFFCD..0xFFCF)
  if (data[0] === 0xff && data[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < data.length) {
      if (data[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < data.length && data[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= data.length) break;
      const marker = data[offset] ?? 0;
      offset += 1;

      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (offset + 2 > data.length) break;
      const length = view.getUint16(offset, false);
      if (length < 2) break;

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof && offset + 7 < data.length) {
        const height = view.getUint16(offset + 3, false);
        const width = view.getUint16(offset + 5, false);
        if (width > 0 && height > 0) return { width, height };
        break;
      }

      offset += length;
    }
  }

  return null;
}

export interface SaveAttachmentFileOptions {
  data: Uint8Array | Buffer;
  mimeType: string;
  filename?: string;
  prefix?: string;
}

export interface SavedAttachmentFile {
  filename: string;
  absPath: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
}

export function saveAttachmentFile(
  attachmentsDir: string,
  options: SaveAttachmentFileOptions,
): SavedAttachmentFile {
  const mimeType = options.mimeType.toLowerCase();
  if (!isAllowedImageMimeType(mimeType)) {
    throw new ArsValidationError(
      `Unsupported attachment MIME type "${options.mimeType}". Allowed: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}`,
      { mimeType: options.mimeType },
    );
  }

  const filename = options.filename
    ? assertSafeAttachmentFilename(options.filename)
    : generateAttachmentFilename(mimeType, options.prefix);

  fs.mkdirSync(path.resolve(attachmentsDir), { recursive: true });
  const absPath = resolveSafeAttachmentPath(attachmentsDir, filename);
  fs.writeFileSync(absPath, options.data);

  const dims = readImageDimensions(options.data);
  return {
    filename,
    absPath,
    mimeType,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    sizeBytes: options.data.byteLength,
  };
}

export function deleteAttachmentFile(
  attachmentsDir: string,
  filename: string,
): boolean {
  const absPath = resolveSafeAttachmentPath(attachmentsDir, filename);
  if (!fs.existsSync(absPath)) {
    return false;
  }
  fs.unlinkSync(absPath);
  return true;
}

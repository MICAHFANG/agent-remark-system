import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ArsNotFoundError, type TargetRecord } from '@ars/core';

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
};

export interface ResolvedVideoFile {
  realPath: string;
  sizeBytes: number;
  mimeType: string;
}

export type ParsedByteRange =
  | { kind: 'valid'; start: number; end: number }
  | { kind: 'invalid' };

/** Map video file extension to a canonical MIME type, falling back safely. */
export function getVideoMimeType(
  filePath: string,
  fallbackMime?: string,
): string {
  const ext = path.extname(filePath).toLowerCase();
  return VIDEO_MIME_BY_EXT[ext] ?? fallbackMime ?? 'application/octet-stream';
}

/**
 * Resolve and validate the backing file of a registered `video` target.
 * Rejects missing, non-video, or non-file paths with 404 (never serves query paths).
 */
export function resolveRegisteredTargetVideoFile(
  target: TargetRecord | null,
  targetId: string,
): ResolvedVideoFile {
  if (
    !target ||
    target.kind !== 'video' ||
    target.meta?.kind !== 'video' ||
    !target.meta.absPath
  ) {
    throw new ArsNotFoundError(`Video target "${targetId}" not found.`);
  }

  const candidatePath = path.resolve(target.meta.absPath);
  let realPath: string;
  let stat: fs.Stats;
  try {
    realPath = fs.realpathSync(candidatePath);
    stat = fs.statSync(realPath);
  } catch {
    throw new ArsNotFoundError(
      `Video file for target "${targetId}" does not exist on disk.`,
    );
  }

  if (!stat.isFile()) {
    throw new ArsNotFoundError(
      `Video file for target "${targetId}" is not a regular file.`,
    );
  }

  return {
    realPath,
    sizeBytes: stat.size,
    mimeType: getVideoMimeType(realPath, target.meta.mimeType),
  };
}

/** Parse a single HTTP `Range: bytes=...` header against `totalSize`. */
export function parseByteRange(
  rangeHeader: string,
  totalSize: number,
): ParsedByteRange {
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) {
    return { kind: 'invalid' };
  }

  const startStr = match[1] ?? '';
  const endStr = match[2] ?? '';
  if (startStr.length === 0 && endStr.length === 0) {
    return { kind: 'invalid' };
  }
  if (totalSize <= 0) {
    return { kind: 'invalid' };
  }

  // Suffix byte-range: bytes=-<suffixLength>
  if (startStr.length === 0) {
    const suffixLength = Number.parseInt(endStr, 10);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'invalid' };
    }
    const start = Math.max(0, totalSize - suffixLength);
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  const start = Number.parseInt(startStr, 10);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { kind: 'invalid' };
  }

  // Open-ended range: bytes=<start>-
  if (endStr.length === 0) {
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  const rawEnd = Number.parseInt(endStr, 10);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) {
    return { kind: 'invalid' };
  }

  return {
    kind: 'valid',
    start,
    end: Math.min(rawEnd, totalSize - 1),
  };
}

function createVideoWebStream(
  filePath: string,
  range?: { start: number; end: number },
): ReadableStream<Uint8Array> {
  const nodeStream = range
    ? fs.createReadStream(filePath, { start: range.start, end: range.end })
    : fs.createReadStream(filePath);
  return Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
}

/** Build a streaming 200 / 206 / 416 HTTP response for a registered video file. */
export function buildVideoStreamResponse(
  file: ResolvedVideoFile,
  options: {
    rangeHeader?: string;
    headOnly: boolean;
  },
): Response {
  const baseHeaders: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    'Content-Type': file.mimeType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=60',
  };

  if (options.rangeHeader !== undefined) {
    const parsed = parseByteRange(options.rangeHeader, file.sizeBytes);
    if (parsed.kind === 'invalid') {
      return new Response(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes */${file.sizeBytes}`,
          'Content-Length': '0',
        },
      });
    }

    const { start, end } = parsed;
    const chunkSize = end - start + 1;
    const headers: Record<string, string> = {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${file.sizeBytes}`,
      'Content-Length': String(chunkSize),
    };

    if (options.headOnly) {
      return new Response(null, { status: 206, headers });
    }

    return new Response(createVideoWebStream(file.realPath, { start, end }), {
      status: 206,
      headers,
    });
  }

  const headers: Record<string, string> = {
    ...baseHeaders,
    'Content-Length': String(file.sizeBytes),
  };

  if (options.headOnly || file.sizeBytes === 0) {
    return new Response(null, { status: 200, headers });
  }

  return new Response(createVideoWebStream(file.realPath), {
    status: 200,
    headers,
  });
}

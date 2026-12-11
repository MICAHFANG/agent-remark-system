import type { TargetRecord } from '@ars/core';
import {
  VIDEO_MIME_BY_EXT,
  buildMediaStreamResponse,
  getMediaMimeType,
  parseByteRange,
  resolveRegisteredTargetMediaFile,
  type ParsedByteRange,
  type ResolvedMediaFile,
} from './media.js';

export type ResolvedVideoFile = ResolvedMediaFile;
export type { ParsedByteRange };
export { parseByteRange };

/** Map video file extension to a canonical MIME type, falling back safely. */
export function getVideoMimeType(
  filePath: string,
  fallbackMime?: string,
): string {
  return getMediaMimeType(filePath, VIDEO_MIME_BY_EXT, fallbackMime);
}

/**
 * Resolve and validate the backing file of a registered `video` target.
 * Rejects missing, non-video, or non-file paths with 404 (never serves query paths).
 */
export function resolveRegisteredTargetVideoFile(
  target: TargetRecord | null,
  targetId: string,
): ResolvedVideoFile {
  return resolveRegisteredTargetMediaFile(
    target,
    targetId,
    'video',
    VIDEO_MIME_BY_EXT,
  );
}

/** Build a streaming 200 / 206 / 416 HTTP response for a registered video file. */
export function buildVideoStreamResponse(
  file: ResolvedVideoFile,
  options: {
    rangeHeader?: string;
    headOnly: boolean;
  },
): Response {
  return buildMediaStreamResponse(file, options);
}

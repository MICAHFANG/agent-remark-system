import path from 'node:path';
import {
  VideoImportManifestItemSchema,
  VideoImportManifestSchema,
  type UpsertVideoTargetRequest,
  type VideoImportManifest,
  type VideoImportManifestItem,
  type VideoTargetMeta,
} from '@ars/core';
import {
  computeTargetRef,
  loadSubtitleSegments,
  parseDurationMs,
  parseMediaDataFile,
  parseMediaImportManifestFile,
  parsePositiveInt,
  resolveExistingMediaFile,
  runFfprobeJson,
  type ResolvedMediaFile,
} from './media.js';

export { computeTargetRef };

export const VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
};

export const SUPPORTED_VIDEO_EXTENSIONS = Object.keys(VIDEO_MIME_BY_EXT);

export interface ProbedVideoMetadata {
  durationMs: number | null;
  fps: number | null;
  width: number | null;
  height: number | null;
}

export type VideoProbeFn = (absPath: string) => ProbedVideoMetadata;

export type ResolvedVideoFile = ResolvedMediaFile;

function parseFrameRate(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let fps: number;
  if (trimmed.includes('/')) {
    const [numRaw, denRaw, ...rest] = trimmed.split('/');
    if (rest.length > 0) return null;
    const num = Number(numRaw);
    const den = Number(denRaw);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num <= 0) {
      return null;
    }
    fps = num / den;
  } else {
    fps = Number(trimmed);
  }

  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) {
    return null;
  }
  return Math.round(fps * 1000) / 1000;
}

/**
 * Probes local video metadata via `ffprobe` if installed.
 * Never throws: returns null fields if `ffprobe` is missing, times out, or fails.
 */
export function probeVideoWithFfprobe(absPath: string): ProbedVideoMetadata {
  const empty: ProbedVideoMetadata = {
    durationMs: null,
    fps: null,
    width: null,
    height: null,
  };

  const parsed = runFfprobeJson(
    absPath,
    'v:0',
    'stream=width,height,r_frame_rate,avg_frame_rate,duration:format=duration',
  );
  if (!parsed) {
    return empty;
  }

  const stream = parsed.streams?.[0];
  return {
    durationMs:
      parseDurationMs(parsed.format?.duration) ??
      parseDurationMs(stream?.duration),
    fps:
      parseFrameRate(stream?.r_frame_rate) ??
      parseFrameRate(stream?.avg_frame_rate),
    width: parsePositiveInt(stream?.width),
    height: parsePositiveInt(stream?.height),
  };
}

export function resolveExistingVideoFile(
  rawPath: string,
  searchDirs: readonly string[],
): ResolvedVideoFile {
  return resolveExistingMediaFile(rawPath, searchDirs, VIDEO_MIME_BY_EXT, 'Video');
}

export function parseVideoDataFile(
  dataAbsPath: string,
  fallbackVideoPath: string,
): VideoImportManifestItem {
  return parseMediaDataFile({
    dataAbsPath,
    fallbackMediaPath: fallbackVideoPath,
    mediaKindLabel: 'video',
    manifestKey: 'videos',
    commandName: 'add-video',
    itemSchema: VideoImportManifestItemSchema,
    manifestSchema: VideoImportManifestSchema,
  });
}

export function parseVideoImportManifestFile(
  manifestAbsPath: string,
): VideoImportManifest {
  return parseMediaImportManifestFile(
    manifestAbsPath,
    'video',
    VideoImportManifestSchema,
  );
}

export interface BuildVideoUpsertOptions {
  workspaceRoot: string;
  rawPath: string;
  file: ResolvedVideoFile;
  title?: string;
  fps?: number;
  durationMs?: number;
  width?: number;
  height?: number;
  segments?: VideoImportManifestItem['segments'];
  markers?: VideoImportManifestItem['markers'];
  subtitlesAbsPath?: string;
  sourceManifestPath?: string;
  probeVideo: VideoProbeFn;
}

export function buildVideoUpsertRequest(
  opts: BuildVideoUpsertOptions,
): UpsertVideoTargetRequest {
  const needsProbe =
    opts.durationMs === undefined ||
    opts.fps === undefined ||
    opts.width === undefined ||
    opts.height === undefined;

  const probed: ProbedVideoMetadata = needsProbe
    ? opts.probeVideo(opts.file.absPath)
    : { durationMs: null, fps: null, width: null, height: null };

  const fps = opts.fps ?? probed.fps ?? null;
  const durationMs = opts.durationMs ?? probed.durationMs ?? null;
  const width = opts.width ?? probed.width ?? null;
  const height = opts.height ?? probed.height ?? null;

  const segments = opts.subtitlesAbsPath
    ? loadSubtitleSegments(opts.subtitlesAbsPath, fps ?? undefined)
    : opts.segments;

  const ref = computeTargetRef(opts.workspaceRoot, opts.file.absPath);
  const title = opts.title ?? path.basename(opts.file.absPath);

  const meta: VideoTargetMeta = {
    kind: 'video',
    originalPath: opts.rawPath,
    absPath: opts.file.absPath,
    mimeType: opts.file.mimeType,
    durationMs,
    fps,
    width,
    height,
    sizeBytes: opts.file.sizeBytes,
    ...(opts.sourceManifestPath
      ? { sourceManifestPath: opts.sourceManifestPath }
      : {}),
  };

  return {
    title,
    ref,
    meta,
    ...(segments !== undefined ? { segments } : {}),
    ...(opts.markers !== undefined ? { markers: opts.markers } : {}),
  };
}

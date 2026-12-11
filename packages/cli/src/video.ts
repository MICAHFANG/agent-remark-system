import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ArsValidationError,
  VideoImportManifestItemSchema,
  VideoImportManifestSchema,
  parseSubtitleFileContent,
  type UpsertVideoTargetRequest,
  type VideoImportManifest,
  type VideoImportManifestItem,
  type VideoTargetMeta,
} from '@ars/core';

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

export interface ResolvedVideoFile {
  absPath: string;
  mimeType: string;
  sizeBytes: number;
}

export function computeTargetRef(workspaceRoot: string, absPath: string): string {
  const rel = path.relative(workspaceRoot, absPath);
  const isInsideWorkspace =
    rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  return isInsideWorkspace ? rel.split(path.sep).join('/') : absPath;
}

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

function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  const rounded = Math.round(raw);
  return rounded > 0 ? rounded : null;
}

function parseDurationMs(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const sec = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return Math.round(sec * 1000);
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

  try {
    const stdout = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,r_frame_rate,avg_frame_rate,duration:format=duration',
        '-of',
        'json',
        absPath,
      ],
      {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    const parsed = JSON.parse(stdout) as {
      streams?: Array<{
        width?: unknown;
        height?: unknown;
        r_frame_rate?: unknown;
        avg_frame_rate?: unknown;
        duration?: unknown;
      }>;
      format?: {
        duration?: unknown;
      };
    };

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
  } catch {
    return empty;
  }
}

export function resolveExistingVideoFile(
  rawPath: string,
  searchDirs: readonly string[],
): ResolvedVideoFile {
  const candidates = path.isAbsolute(rawPath)
    ? [path.resolve(rawPath)]
    : searchDirs.map((dir) => path.resolve(dir, rawPath));

  let absPath: string | null = null;
  let sizeBytes = 0;

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        absPath = candidate;
        sizeBytes = stat.size;
        break;
      }
    }
  }

  if (!absPath) {
    throw new Error(`Video file not found: ${candidates[0] ?? rawPath}`);
  }

  const ext = path.extname(absPath).toLowerCase();
  const mimeType = VIDEO_MIME_BY_EXT[ext];
  if (!mimeType) {
    throw new Error(
      `Unsupported video format for "${rawPath}". Supported: ${SUPPORTED_VIDEO_EXTENSIONS.join(', ')}.`,
    );
  }

  return { absPath, mimeType, sizeBytes };
}

function readJsonObject(filePath: string, label: string): Record<string, unknown> {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new ArsValidationError(
      `Invalid JSON in ${label} file "${filePath}".`,
      err instanceof Error ? err.message : undefined,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ArsValidationError(
      `Invalid ${label} file "${filePath}": expected a JSON object.`,
    );
  }
  return parsed as Record<string, unknown>;
}

export function parseVideoDataFile(
  dataAbsPath: string,
  fallbackVideoPath: string,
): VideoImportManifestItem {
  const rawObj = readJsonObject(dataAbsPath, 'video data');

  if ('videos' in rawObj) {
    const manifestParsed = VideoImportManifestSchema.safeParse(rawObj);
    if (!manifestParsed.success) {
      throw new ArsValidationError(
        `Invalid video manifest in "${dataAbsPath}".`,
        manifestParsed.error.issues,
      );
    }
    if (manifestParsed.data.videos.length !== 1) {
      throw new ArsValidationError(
        `--data manifest "${dataAbsPath}" must contain exactly 1 video entry when used with add-video (got ${manifestParsed.data.videos.length}).`,
      );
    }
    return manifestParsed.data.videos[0]!;
  }

  const candidate =
    rawObj.path === undefined ? { ...rawObj, path: fallbackVideoPath } : rawObj;
  const itemParsed = VideoImportManifestItemSchema.safeParse(candidate);
  if (!itemParsed.success) {
    throw new ArsValidationError(
      `Invalid video data JSON in "${dataAbsPath}".`,
      itemParsed.error.issues,
    );
  }
  return itemParsed.data;
}

export function parseVideoImportManifestFile(
  manifestAbsPath: string,
): VideoImportManifest {
  const rawObj = readJsonObject(manifestAbsPath, 'video import manifest');
  const parsed = VideoImportManifestSchema.safeParse(rawObj);
  if (!parsed.success) {
    throw new ArsValidationError(
      `Invalid video import manifest "${manifestAbsPath}".`,
      parsed.error.issues,
    );
  }
  return parsed.data;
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

  let segments = opts.segments;
  if (opts.subtitlesAbsPath) {
    if (
      !fs.existsSync(opts.subtitlesAbsPath) ||
      !fs.statSync(opts.subtitlesAbsPath).isFile()
    ) {
      throw new Error(`Subtitle file not found: ${opts.subtitlesAbsPath}`);
    }
    const subContent = fs.readFileSync(opts.subtitlesAbsPath, 'utf8');
    segments = parseSubtitleFileContent(
      subContent,
      opts.subtitlesAbsPath,
      fps ?? undefined,
    );
  }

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

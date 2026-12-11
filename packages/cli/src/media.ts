import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ArsValidationError,
  parseSubtitleFileContent,
  type VideoSegmentInput,
} from '@ars/core';

export interface SafeParseSchema<T> {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: unknown } };
}

export interface ResolvedMediaFile {
  absPath: string;
  mimeType: string;
  sizeBytes: number;
}

export interface FfprobeStream {
  width?: unknown;
  height?: unknown;
  r_frame_rate?: unknown;
  avg_frame_rate?: unknown;
  sample_rate?: unknown;
  channels?: unknown;
  bit_rate?: unknown;
  duration?: unknown;
}

export interface FfprobeJsonOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: unknown;
    bit_rate?: unknown;
  };
}

export function computeTargetRef(workspaceRoot: string, absPath: string): string {
  const rel = path.relative(workspaceRoot, absPath);
  const isInsideWorkspace =
    rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  return isInsideWorkspace ? rel.split(path.sep).join('/') : absPath;
}

export function parsePositiveInt(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' && raw.trim().length === 0) return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  const rounded = Math.round(num);
  return rounded > 0 ? rounded : null;
}

export function parseDurationMs(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' && raw.trim().length === 0) return null;
  const sec = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return Math.round(sec * 1000);
}

/**
 * Runs `ffprobe` safely with a 5s timeout.
 * Never throws: returns null if `ffprobe` is unavailable, times out, or fails.
 */
export function runFfprobeJson(
  absPath: string,
  selectStream: 'v:0' | 'a:0',
  entries: string,
): FfprobeJsonOutput | null {
  try {
    const stdout = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        selectStream,
        '-show_entries',
        entries,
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

    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as FfprobeJsonOutput;
  } catch {
    return null;
  }
}

export function resolveExistingMediaFile(
  rawPath: string,
  searchDirs: readonly string[],
  mimeByExt: Record<string, string>,
  mediaLabel: string,
): ResolvedMediaFile {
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
    throw new Error(`${mediaLabel} file not found: ${candidates[0] ?? rawPath}`);
  }

  const ext = path.extname(absPath).toLowerCase();
  const mimeType = mimeByExt[ext];
  if (!mimeType) {
    const supported = Object.keys(mimeByExt).join(', ');
    throw new Error(
      `Unsupported ${mediaLabel.toLowerCase()} format for "${rawPath}". Supported: ${supported}.`,
    );
  }

  return { absPath, mimeType, sizeBytes };
}

export function readJsonObject(
  filePath: string,
  label: string,
): Record<string, unknown> {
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

export function loadSubtitleSegments(
  subtitlesAbsPath: string,
  fps?: number,
): VideoSegmentInput[] {
  if (
    !fs.existsSync(subtitlesAbsPath) ||
    !fs.statSync(subtitlesAbsPath).isFile()
  ) {
    throw new Error(`Subtitle file not found: ${subtitlesAbsPath}`);
  }
  const subContent = fs.readFileSync(subtitlesAbsPath, 'utf8');
  return parseSubtitleFileContent(subContent, subtitlesAbsPath, fps);
}

export function parseMediaDataFile<
  TItem,
  TManifestKey extends string,
  TManifest extends Record<TManifestKey, TItem[]>,
>(opts: {
  dataAbsPath: string;
  fallbackMediaPath: string;
  mediaKindLabel: string;
  manifestKey: TManifestKey;
  commandName: string;
  itemSchema: SafeParseSchema<TItem>;
  manifestSchema: SafeParseSchema<TManifest>;
}): TItem {
  const rawObj = readJsonObject(
    opts.dataAbsPath,
    `${opts.mediaKindLabel} data`,
  );

  if (opts.manifestKey in rawObj) {
    const manifestParsed = opts.manifestSchema.safeParse(rawObj);
    if (!manifestParsed.success) {
      throw new ArsValidationError(
        `Invalid ${opts.mediaKindLabel} manifest in "${opts.dataAbsPath}".`,
        manifestParsed.error.issues,
      );
    }
    const items = manifestParsed.data[opts.manifestKey];
    if (items.length !== 1) {
      throw new ArsValidationError(
        `--data manifest "${opts.dataAbsPath}" must contain exactly 1 ${opts.mediaKindLabel} entry when used with ${opts.commandName} (got ${items.length}).`,
      );
    }
    return items[0]!;
  }

  const candidate =
    rawObj.path === undefined
      ? { ...rawObj, path: opts.fallbackMediaPath }
      : rawObj;
  const itemParsed = opts.itemSchema.safeParse(candidate);
  if (!itemParsed.success) {
    throw new ArsValidationError(
      `Invalid ${opts.mediaKindLabel} data JSON in "${opts.dataAbsPath}".`,
      itemParsed.error.issues,
    );
  }
  return itemParsed.data;
}

export function parseMediaImportManifestFile<TManifest>(
  manifestAbsPath: string,
  mediaKindLabel: string,
  manifestSchema: SafeParseSchema<TManifest>,
): TManifest {
  const rawObj = readJsonObject(
    manifestAbsPath,
    `${mediaKindLabel} import manifest`,
  );
  const parsed = manifestSchema.safeParse(rawObj);
  if (!parsed.success) {
    throw new ArsValidationError(
      `Invalid ${mediaKindLabel} import manifest "${manifestAbsPath}".`,
      parsed.error.issues,
    );
  }
  return parsed.data;
}

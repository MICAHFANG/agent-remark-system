import path from 'node:path';
import {
  AudioImportManifestItemSchema,
  AudioImportManifestSchema,
  type AudioImportManifest,
  type AudioImportManifestItem,
  type AudioTargetMeta,
  type UpsertAudioTargetRequest,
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

export const AUDIO_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
};

export const SUPPORTED_AUDIO_EXTENSIONS = Object.keys(AUDIO_MIME_BY_EXT);

export interface ProbedAudioMetadata {
  durationMs: number | null;
  sampleRate: number | null;
  channels: number | null;
  bitrate: number | null;
}

export type AudioProbeFn = (absPath: string) => ProbedAudioMetadata;

export type ResolvedAudioFile = ResolvedMediaFile;

/**
 * Probes local audio metadata via `ffprobe` if installed.
 * Never throws: returns null fields if `ffprobe` is missing, times out, or fails.
 */
export function probeAudioWithFfprobe(absPath: string): ProbedAudioMetadata {
  const empty: ProbedAudioMetadata = {
    durationMs: null,
    sampleRate: null,
    channels: null,
    bitrate: null,
  };

  const parsed = runFfprobeJson(
    absPath,
    'a:0',
    'stream=sample_rate,channels,bit_rate,duration:format=duration,bit_rate',
  );
  if (!parsed) {
    return empty;
  }

  const stream = parsed.streams?.[0];
  return {
    durationMs:
      parseDurationMs(parsed.format?.duration) ??
      parseDurationMs(stream?.duration),
    sampleRate: parsePositiveInt(stream?.sample_rate),
    channels: parsePositiveInt(stream?.channels),
    bitrate:
      parsePositiveInt(stream?.bit_rate) ??
      parsePositiveInt(parsed.format?.bit_rate),
  };
}

export function resolveExistingAudioFile(
  rawPath: string,
  searchDirs: readonly string[],
): ResolvedAudioFile {
  return resolveExistingMediaFile(rawPath, searchDirs, AUDIO_MIME_BY_EXT, 'Audio');
}

export function parseAudioDataFile(
  dataAbsPath: string,
  fallbackAudioPath: string,
): AudioImportManifestItem {
  return parseMediaDataFile({
    dataAbsPath,
    fallbackMediaPath: fallbackAudioPath,
    mediaKindLabel: 'audio',
    manifestKey: 'audios',
    commandName: 'add-audio',
    itemSchema: AudioImportManifestItemSchema,
    manifestSchema: AudioImportManifestSchema,
  });
}

export function parseAudioImportManifestFile(
  manifestAbsPath: string,
): AudioImportManifest {
  return parseMediaImportManifestFile(
    manifestAbsPath,
    'audio',
    AudioImportManifestSchema,
  );
}

export interface BuildAudioUpsertOptions {
  workspaceRoot: string;
  rawPath: string;
  file: ResolvedAudioFile;
  title?: string;
  durationMs?: number;
  sampleRate?: number;
  channels?: number;
  bitrate?: number;
  segments?: AudioImportManifestItem['segments'];
  markers?: AudioImportManifestItem['markers'];
  subtitlesAbsPath?: string;
  sourceManifestPath?: string;
  probeAudio: AudioProbeFn;
}

export function buildAudioUpsertRequest(
  opts: BuildAudioUpsertOptions,
): UpsertAudioTargetRequest {
  const needsProbe =
    opts.durationMs === undefined ||
    opts.sampleRate === undefined ||
    opts.channels === undefined ||
    opts.bitrate === undefined;

  const probed: ProbedAudioMetadata = needsProbe
    ? opts.probeAudio(opts.file.absPath)
    : { durationMs: null, sampleRate: null, channels: null, bitrate: null };

  const durationMs = opts.durationMs ?? probed.durationMs ?? null;
  const sampleRate = opts.sampleRate ?? probed.sampleRate ?? null;
  const channels = opts.channels ?? probed.channels ?? null;
  const bitrate = opts.bitrate ?? probed.bitrate ?? null;

  const segments = opts.subtitlesAbsPath
    ? loadSubtitleSegments(opts.subtitlesAbsPath)
    : opts.segments;

  const ref = computeTargetRef(opts.workspaceRoot, opts.file.absPath);
  const title = opts.title ?? path.basename(opts.file.absPath);

  const meta: AudioTargetMeta = {
    kind: 'audio',
    originalPath: opts.rawPath,
    absPath: opts.file.absPath,
    mimeType: opts.file.mimeType,
    durationMs,
    sampleRate,
    channels,
    bitrate,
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

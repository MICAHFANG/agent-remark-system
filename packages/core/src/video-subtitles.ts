import { ArsValidationError } from './errors.js';
import {
  VideoSegmentInputSchema,
  type VideoSegmentInput,
} from './types.js';

/**
 * Pure TypeScript subtitle parsing and time/frame conversion helpers.
 * Zero Node.js dependencies.
 */

export function msToFrame(ms: number, fps: number): number {
  if (!Number.isFinite(ms) || !Number.isFinite(fps) || fps <= 0 || ms <= 0) {
    return 0;
  }
  return Math.max(0, Math.round((ms / 1000) * fps));
}

export function formatTimeMs(ms: number): string {
  const safeMs =
    Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function normalizeLineEndings(content: string): string {
  return content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

const TIMESTAMP_PATTERN =
  /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/;

function parseTimestampMs(raw: string): number | null {
  const match = TIMESTAMP_PATTERN.exec(raw.trim());
  if (!match) return null;
  const hours = match[1] !== undefined ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millisStr = match[4]!.padEnd(3, '0');
  const millis = Number(millisStr);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis)
  ) {
    return null;
  }
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

function parseCueTimingLine(
  line: string,
): { startMs: number; endMs: number } | null {
  const arrowIdx = line.indexOf('-->');
  if (arrowIdx === -1) return null;
  const startRaw = line.slice(0, arrowIdx).trim();
  // End side may contain VTT cue settings after whitespace (e.g. "00:01:02.000 align:start")
  const endRaw = line
    .slice(arrowIdx + 3)
    .trim()
    .split(/\s+/)[0];
  if (!endRaw) return null;

  const startMs = parseTimestampMs(startRaw);
  const endMs = parseTimestampMs(endRaw);
  if (startMs === null || endMs === null) return null;

  return {
    startMs,
    endMs: Math.max(startMs, endMs),
  };
}

function extractVttVoiceTag(text: string): {
  speaker?: string;
  cleanedText: string;
} {
  const voiceMatch = /^<v(?:\.[^>\s]+)*\s+([^>]+)>([\s\S]*)$/i.exec(text);
  if (!voiceMatch) {
    return { cleanedText: text };
  }
  const speaker = voiceMatch[1]!.trim();
  const body = voiceMatch[2]!.replace(/<\/v>\s*$/i, '').trim();
  return {
    ...(speaker.length > 0 ? { speaker } : {}),
    cleanedText: body,
  };
}

function validFps(fps?: number): number | undefined {
  return fps !== undefined && Number.isFinite(fps) && fps > 0
    ? fps
    : undefined;
}

export function parseSrt(
  content: string,
  fps?: number,
): VideoSegmentInput[] {
  const normalized = normalizeLineEndings(content).trim();
  if (!normalized) return [];

  const resolvedFps = validFps(fps);
  const blocks = normalized.split(/\n{2,}/);
  const segments: VideoSegmentInput[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    let timingIdx = -1;
    let timing: { startMs: number; endMs: number } | null = null;

    for (let i = 0; i < Math.min(lines.length, 2); i++) {
      const candidate = parseCueTimingLine(lines[i]!);
      if (candidate) {
        timingIdx = i;
        timing = candidate;
        break;
      }
    }

    if (!timing || timingIdx === -1) continue;

    const textLines = lines
      .slice(timingIdx + 1)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const originalText = textLines.join('\n').trim();
    if (!originalText) continue;

    const segment: VideoSegmentInput = {
      seqNo: segments.length + 1,
      startMs: timing.startMs,
      endMs: timing.endMs,
      ...(resolvedFps !== undefined
        ? {
            startFrame: msToFrame(timing.startMs, resolvedFps),
            endFrame: msToFrame(timing.endMs, resolvedFps),
          }
        : {}),
      originalText,
    };
    segments.push(segment);
  }

  return segments;
}

export function parseVtt(
  content: string,
  fps?: number,
): VideoSegmentInput[] {
  const normalized = normalizeLineEndings(content).trim();
  if (!normalized) return [];

  const resolvedFps = validFps(fps);
  const blocks = normalized.split(/\n{2,}/);
  const segments: VideoSegmentInput[] = [];

  for (let blockIdx = 0; blockIdx < blocks.length; blockIdx++) {
    const lines = blocks[blockIdx]!
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    const firstLine = lines[0]!.trim();
    if (
      (blockIdx === 0 && /^WEBVTT\b/i.test(firstLine)) ||
      /^NOTE\b/i.test(firstLine) ||
      /^STYLE\b/i.test(firstLine) ||
      /^REGION\b/i.test(firstLine)
    ) {
      continue;
    }

    let timingIdx = -1;
    let timing: { startMs: number; endMs: number } | null = null;
    for (let i = 0; i < Math.min(lines.length, 2); i++) {
      const candidate = parseCueTimingLine(lines[i]!);
      if (candidate) {
        timingIdx = i;
        timing = candidate;
        break;
      }
    }

    if (!timing || timingIdx === -1) continue;

    const rawText = lines
      .slice(timingIdx + 1)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .join('\n')
      .trim();
    if (!rawText) continue;

    const { speaker, cleanedText } = extractVttVoiceTag(rawText);
    if (!cleanedText) continue;

    const segment: VideoSegmentInput = {
      seqNo: segments.length + 1,
      startMs: timing.startMs,
      endMs: timing.endMs,
      ...(resolvedFps !== undefined
        ? {
            startFrame: msToFrame(timing.startMs, resolvedFps),
            endFrame: msToFrame(timing.endMs, resolvedFps),
          }
        : {}),
      ...(speaker ? { speaker } : {}),
      originalText: cleanedText,
    };
    segments.push(segment);
  }

  return segments;
}

function parseJsonSubtitles(
  content: string,
  fps?: number,
): VideoSegmentInput[] {
  let raw: unknown;
  try {
    raw = JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new ArsValidationError(
      'Invalid JSON subtitle file.',
      err instanceof Error ? err.message : undefined,
    );
  }

  let items: unknown[];
  let fileFps: number | undefined;

  if (Array.isArray(raw)) {
    items = raw;
  } else if (
    raw !== null &&
    typeof raw === 'object' &&
    Array.isArray((raw as { segments?: unknown }).segments)
  ) {
    items = (raw as { segments: unknown[] }).segments;
    const rawFps = (raw as { fps?: unknown }).fps;
    if (typeof rawFps === 'number' && Number.isFinite(rawFps) && rawFps > 0) {
      fileFps = rawFps;
    }
  } else {
    throw new ArsValidationError(
      'JSON subtitle file must be an array of segments or an object with a "segments" array.',
    );
  }

  const resolvedFps = validFps(fps) ?? fileFps;
  const result: VideoSegmentInput[] = [];

  for (let idx = 0; idx < items.length; idx++) {
    const parsed = VideoSegmentInputSchema.safeParse(items[idx]);
    if (!parsed.success) {
      throw new ArsValidationError(
        `Invalid subtitle segment at index ${idx}.`,
        parsed.error.issues,
      );
    }
    const seg = parsed.data;
    result.push({
      ...seg,
      seqNo: seg.seqNo ?? idx + 1,
      startFrame:
        seg.startFrame !== undefined
          ? seg.startFrame
          : resolvedFps !== undefined
            ? msToFrame(seg.startMs, resolvedFps)
            : undefined,
      endFrame:
        seg.endFrame !== undefined
          ? seg.endFrame
          : resolvedFps !== undefined
            ? msToFrame(seg.endMs, resolvedFps)
            : undefined,
    });
  }

  return result;
}

export function parseSubtitleFileContent(
  content: string,
  filename: string,
  fps?: number,
): VideoSegmentInput[] {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.srt')) {
    return parseSrt(content, fps);
  }
  if (lower.endsWith('.vtt') || lower.endsWith('.webvtt')) {
    return parseVtt(content, fps);
  }
  if (lower.endsWith('.json')) {
    return parseJsonSubtitles(content, fps);
  }

  const trimmed = normalizeLineEndings(content).trim();
  if (/^WEBVTT\b/i.test(trimmed)) {
    return parseVtt(content, fps);
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return parseJsonSubtitles(content, fps);
  }
  if (trimmed.includes('-->')) {
    return parseSrt(content, fps);
  }

  throw new ArsValidationError(
    `Unsupported subtitle format for "${filename}". Expected .srt, .vtt, or .json.`,
  );
}

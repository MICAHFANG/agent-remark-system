import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command, CommanderError } from 'commander';
import {
  ArsError,
  ExportFormatSchema,
  RemarkStatusFilterSchema,
  RemarkStatusSchema,
  detectImageMimeType,
  exportRemarks,
  formatTimeMs,
  initArsWorkspace,
  openArsWorkspace,
  readImageDimensions,
  requireArsRoot,
  type ArsServerModule,
  type AudioDataResponse,
  type ExportFormat,
  type RemarkStatusFilter,
  type UpsertAudioTargetRequest,
  type UpsertVideoTargetRequest,
  type VideoDataResponse,
} from '@ars/core';
import {
  buildAudioUpsertRequest,
  parseAudioDataFile,
  parseAudioImportManifestFile,
  probeAudioWithFfprobe,
  resolveExistingAudioFile,
  type AudioProbeFn,
} from './audio.js';
import { computeTargetRef } from './media.js';
import {
  buildVideoUpsertRequest,
  parseVideoDataFile,
  parseVideoImportManifestFile,
  probeVideoWithFfprobe,
  resolveExistingVideoFile,
  type VideoProbeFn,
} from './video.js';

export interface SignalTarget {
  once(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
  off(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
}

export interface CliIO {
  cwd?: string;
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
  loadServerModule?: () => Promise<ArsServerModule>;
  probeVideo?: VideoProbeFn;
  probeAudio?: AudioProbeFn;
  skillSourcePath?: string;
  signalTarget?: SignalTarget | null;
  exit?: (code: number) => void;
}

const DEFAULT_SERVER_PORT = 4321;
const DEFAULT_PROXY_PORT = 4322;

function parseSeqNoToken(token: string): number {
  const cleaned = token.trim().replace(/^#/, '');
  if (!/^\d+$/.test(cleaned)) {
    throw new Error(`Invalid remark sequence number: "${token}"`);
  }
  const value = Number.parseInt(cleaned, 10);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Remark sequence number must be a positive integer: "${token}"`);
  }
  return value;
}

function parseSeqNoList(tokens: string[]): number[] {
  const result: number[] = [];
  for (const token of tokens) {
    for (const part of token.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length === 0) continue;
      result.push(parseSeqNoToken(trimmed));
    }
  }
  if (result.length === 0) {
    throw new Error('At least one positive remark sequence number is required.');
  }
  return Array.from(new Set(result));
}

function parsePort(raw: string, flagName: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid ${flagName}: "${raw}" (must be an integer port 1-65535)`);
  }
  const port = Number.parseInt(raw.trim(), 10);
  if (port < 1 || port > 65535) {
    throw new Error(`Invalid ${flagName}: ${port} (must be between 1 and 65535)`);
  }
  return port;
}

function parsePositiveNumber(raw: string, flagName: string): number {
  const num = Number(raw.trim());
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid ${flagName}: "${raw}" (must be a positive number)`);
  }
  return num;
}

function formatMediaSummaryLine(
  kind: 'video' | 'audio',
  verb: 'Registered' | 'Updated',
  res: VideoDataResponse | AudioDataResponse,
): string {
  const durationMs =
    res.target.meta?.kind === kind ? res.target.meta.durationMs : null;
  const durationText =
    durationMs !== null && durationMs !== undefined
      ? formatTimeMs(durationMs)
      : 'unknown duration';
  return `${verb} ${kind} target ${res.target.id}: ${res.target.title} (${durationText}, ${res.segments.length} segments, ${res.markers.length} markers)`;
}

function upsertMediaBatch<TReq extends { ref: string }, TRes>(
  workspaceRoot: string,
  kind: 'video' | 'audio',
  requests: readonly TReq[],
  upsertFn: (ws: ReturnType<typeof openArsWorkspace>, req: TReq) => TRes,
): Array<{ existed: boolean; result: TRes }> {
  const ws = openArsWorkspace(workspaceRoot);
  try {
    const tx = ws.db.sqlite.transaction(() =>
      requests.map((req) => {
        const existed = Boolean(ws.repo.getTargetByRef(kind, req.ref));
        const result = upsertFn(ws, req);
        return { existed, result };
      }),
    );
    return tx.immediate();
  } finally {
    ws.close();
  }
}

function truncateText(text: string, maxLen = 60): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length === 0) return '(image-only)';
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1)}…`;
}

function defaultSkillSourcePath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../../../skills/ars/SKILL.md'),
    path.resolve(here, '../../skills/ars/SKILL.md'),
    path.resolve(process.cwd(), 'skills/ars/SKILL.md'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0]!;
}

function defaultSkillInstallRoot(): string {
  if (process.env.ARS_SKILL_DIR) {
    return path.resolve(process.env.ARS_SKILL_DIR);
  }
  const geminiSkills = path.join(os.homedir(), '.gemini', 'config', 'skills');
  if (fs.existsSync(geminiSkills)) {
    return geminiSkills;
  }
  return path.join(os.homedir(), '.agents', 'skills');
}

async function defaultLoadServerModule(): Promise<ArsServerModule> {
  const pkgName = '@ars/server';
  return (await import(pkgName)) as ArsServerModule;
}

function isModuleNotFoundError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as NodeJS.ErrnoException).code;
  return (
    code === 'ERR_MODULE_NOT_FOUND' ||
    code === 'MODULE_NOT_FOUND' ||
    err.message.includes("Cannot find package '@ars/server'") ||
    err.message.includes("Cannot find module '@ars/server'")
  );
}

function isAddrInUseError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'EADDRINUSE') return true;
  if (err.message.includes('EADDRINUSE')) return true;
  if (err.cause instanceof Error) {
    return isAddrInUseError(err.cause);
  }
  return false;
}

const GUIDE_TEXT = `# ARS (AgentRemarkSystem) Guide

ARS stores visual, video & audio review remarks in \`<project>/.ars/ars.db\` (SQLite WAL) and
reference/frame snapshot images in \`<project>/.ars/attachments/\`. All commands automatically
walk up directories from \`cwd\` to locate the nearest \`.ars/ars.db\`.

## Recommended Agent Workflow
1. Pull open remarks (and unapproved video/audio transcript edits) in one batch:
   ars pull --status open --format md
2. Inspect every attachment \`abs_path\` (and target image file or auto-captured video frame snapshot) with \`read_file\`.
3. Locate the exact element/region/frame/timestamp/segment via the anchor fields:
   - Web: \`web-element\`, \`web-region\`, \`web-page\` (selector, fallbackSelectors, sectionTitle, textExcerpt, rect, viewport, scroll)
   - Image: \`image-point\`, \`image-region\`, \`image-page\` (xPct, yPct, wPct, hPct, naturalWidth, naturalHeight)
   - Video: \`video-point\`, \`video-region\` (timeMs as MM:SS.mmm, frame #N, xPct, yPct, wPct, hPct, videoWidth, videoHeight, segmentId, subtitleExcerpt, frame snapshot \`abs_path\`), \`video-transcript\` (segmentId, startMs–endMs, originalText, editedText, selectedText)
   - Audio: \`audio-point\` (timeMs as MM:SS.mmm, segmentId, subtitleExcerpt), \`audio-region\` (startMs ~ endMs, duration, segmentId, subtitleExcerpt), \`audio-transcript\` (segmentId, startMs–endMs, originalText, editedText, selectedText)
4. Check \`Transcript Edits\` (\`transcriptDiffs\` in JSON) for unapproved inline transcript edits made by reviewers.
5. Implement fixes and verify.
6. Write back resolution notes:
   ars resolve <seq_no...> --note "<summary of changes and verification>"

## Commands
- ars init [--target <url>] [--keep-tracked]
- ars serve [--target <url>] [--port 4321] [--proxy-port 4322]
- ars add-image <path...> [--title <title>]
- ars add-video <paths...> [--title <title>] [--data <jsonPath>] [--subtitles <path>] [--fps <fps>]
- ars import-videos <manifestPath>
- ars add-audio <paths...> [--title <title>] [--data <jsonPath>] [--subtitles <path>]
- ars import-audios <manifestPath>
- ars list [--status open|in_progress|resolved|dismissed|all] [--target <id>] [--json]
- ars pull [--status open|in_progress|resolved|dismissed|all] [--format md|json] [--ids 1,2] [--target <id>]
- ars resolve <seq_no...> --note "<fix note>"
- ars status <seq_no> <open|in_progress|resolved|dismissed> [--note "<note>"]
- ars guide
- ars skill install [--dir <skills-root-dir>]

## Field Values
- status:   open | in_progress | resolved | dismissed
- category: layout | visual | copy | motion | interaction | bug | other
- severity: blocker | normal | nit
`;

export async function runCli(
  argv: string[],
  io: CliIO = {},
): Promise<number> {
  const cwd = path.resolve(io.cwd ?? process.cwd());
  const writeOut = io.stdout ?? ((s: string) => process.stdout.write(s));
  const writeErr = io.stderr ?? ((s: string) => process.stderr.write(s));
  const loadServer = io.loadServerModule ?? defaultLoadServerModule;
  const probeVideo = io.probeVideo ?? probeVideoWithFfprobe;
  const probeAudio = io.probeAudio ?? probeAudioWithFfprobe;

  const program = new Command();
  program
    .name('ars')
    .description('AgentRemarkSystem — local visual review & remark CLI')
    .version('0.1.0')
    .exitOverride()
    .configureOutput({
      writeOut: (str) => writeOut(str),
      writeErr: (str) => writeErr(str),
    });

  // 1. ars init
  program
    .command('init')
    .description('Initialize .ars/ workspace, SQLite DB, and .gitignore entry')
    .option('--target <url>', 'Target dev server URL (e.g. http://localhost:3000)')
    .option('--keep-tracked', 'Do not add .ars/ to .gitignore')
    .action((opts: { target?: string; keepTracked?: boolean }) => {
      const result = initArsWorkspace({
        workspaceRoot: cwd,
        targetUrl: opts.target,
        keepTracked: Boolean(opts.keepTracked),
      });
      const verb = result.alreadyInitialized ? 'Updated' : 'Initialized';
      writeOut(`${verb} ARS workspace at ${result.paths.arsDir}\n`);
      writeOut(`  DB:          ${result.paths.dbPath}\n`);
      writeOut(`  Attachments: ${result.paths.attachmentsDir}\n`);
      if (result.meta.targetUrl) {
        writeOut(`  Target URL:  ${result.meta.targetUrl}\n`);
      }
      if (result.gitignoreUpdated) {
        writeOut('  .gitignore:  added .ars/\n');
      }
    });

  // 2. ars serve
  program
    .command('serve')
    .description('Start local ARS workbench UI, REST API, and reverse proxy')
    .option('--target <url>', 'Override target site URL to proxy')
    .option('--port <port>', 'Workbench & API port', String(DEFAULT_SERVER_PORT))
    .option('--proxy-port <port>', 'Reverse proxy port', String(DEFAULT_PROXY_PORT))
    .action(
      async (opts: { target?: string; port: string; proxyPort: string }) => {
        const workspaceRoot = requireArsRoot(cwd);
        const port = parsePort(opts.port, '--port');
        const proxyPort = parsePort(opts.proxyPort, '--proxy-port');

        let serverModule: ArsServerModule;
        try {
          serverModule = await loadServer();
        } catch (err) {
          if (isModuleNotFoundError(err)) {
            throw new ArsError(
              'SERVER_NOT_INSTALLED',
              '@ars/server is not installed yet. Install or build the @ars/server package (Stage 2 workbench/proxy) before running `ars serve`.',
            );
          }
          throw err;
        }

        if (typeof serverModule.startArsServer !== 'function') {
          throw new ArsError(
            'INVALID_SERVER_MODULE',
            '@ars/server does not export startArsServer().',
          );
        }

        let running;
        try {
          running = await serverModule.startArsServer({
            workspaceRoot,
            targetUrl: opts.target,
            port,
            proxyPort,
          });
        } catch (err) {
          if (isAddrInUseError(err)) {
            throw new ArsError(
              'PORT_IN_USE',
              `Port already in use (workbench port=${port}, proxy port=${proxyPort}). Hint: pick free ports with "ars serve --port <port> --proxy-port <proxyPort>".`,
            );
          }
          throw err;
        }

        const signalTarget =
          io.signalTarget === undefined ? process : io.signalTarget;
        const exitFn = io.exit ?? ((code: number) => process.exit(code));
        if (signalTarget) {
          let shuttingDown = false;
          const onSigInt = () => shutdown('SIGINT');
          const onSigTerm = () => shutdown('SIGTERM');
          const shutdown = (signal: 'SIGINT' | 'SIGTERM') => {
            if (shuttingDown) return;
            shuttingDown = true;
            signalTarget.off('SIGINT', onSigInt);
            signalTarget.off('SIGTERM', onSigTerm);
            writeOut(`\nReceived ${signal}, shutting down ARS server...\n`);
            void running
              .close()
              .then(
                () => exitFn(0),
                (closeErr: unknown) => {
                  writeErr(
                    `Error closing ARS server: ${closeErr instanceof Error ? closeErr.message : String(closeErr)}\n`,
                  );
                  exitFn(1);
                },
              );
          };
          signalTarget.once('SIGINT', onSigInt);
          signalTarget.once('SIGTERM', onSigTerm);
        }

        writeOut(`ARS workbench running at ${running.serverUrl}\n`);
        if (running.proxyUrl) {
          writeOut(`ARS reverse proxy running at ${running.proxyUrl}\n`);
        }
      },
    );

  // 3. ars add-image
  program
    .command('add-image <paths...>')
    .description('Register one or more local design/reference images as targets')
    .option('--title <title>', 'Custom target title (only when registering a single image)')
    .action((imagePaths: string[], opts: { title?: string }) => {
      if (opts.title && imagePaths.length > 1) {
        throw new Error('--title can only be used when adding a single image.');
      }

      const workspaceRoot = requireArsRoot(cwd);
      const ws = openArsWorkspace(workspaceRoot);
      try {
        for (const rawPath of imagePaths) {
          const absPath = path.resolve(cwd, rawPath);
          if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
            throw new Error(`Image file not found: ${absPath}`);
          }

          const stat = fs.statSync(absPath);
          const buffer = fs.readFileSync(absPath);
          const mimeType = detectImageMimeType(absPath, buffer);
          if (!mimeType) {
            throw new Error(
              `Unsupported image format for "${rawPath}". Supported: png, jpg, jpeg, webp, gif, svg.`,
            );
          }

          const dims = readImageDimensions(buffer);
          const ref = computeTargetRef(workspaceRoot, absPath);
          const title = opts.title ?? path.basename(absPath);

          const meta = {
            kind: 'image' as const,
            originalPath: rawPath,
            absPath,
            mimeType,
            width: dims?.width ?? null,
            height: dims?.height ?? null,
            sizeBytes: stat.size,
          };

          const existing = ws.repo.getTargetByRef('image', ref);
          if (existing) {
            const updated = ws.repo.updateTarget(existing.id, { title, meta });
            const dimsText = dims ? `${dims.width}x${dims.height}` : 'unknown size';
            writeOut(
              `Updated image target ${updated!.id}: ${updated!.title} (${ref}, ${dimsText})\n`,
            );
          } else {
            const created = ws.repo.createTarget({
              kind: 'image',
              title,
              ref,
              meta,
            });
            const dimsText = dims ? `${dims.width}x${dims.height}` : 'unknown size';
            writeOut(
              `Registered image target ${created.id}: ${created.title} (${ref}, ${dimsText})\n`,
            );
          }
        }
      } finally {
        ws.close();
      }
    });

  // 3b. ars add-video
  program
    .command('add-video <paths...>')
    .description('Register one or more local videos as review targets')
    .option(
      '--title <title>',
      'Custom target title (only when registering a single video)',
    )
    .option(
      '--data <jsonPath>',
      'Single-video JSON or 1-item VideoImportManifest JSON (only when registering a single video)',
    )
    .option(
      '--subtitles <path>',
      'Subtitle file (.srt, .vtt, .json) (only when registering a single video)',
    )
    .option('--fps <fps>', 'Override video frame rate (frames per second)')
    .action(
      (
        videoPaths: string[],
        opts: {
          title?: string;
          data?: string;
          subtitles?: string;
          fps?: string;
        },
      ) => {
        if (
          videoPaths.length > 1 &&
          (opts.title || opts.data || opts.subtitles)
        ) {
          throw new Error(
            '--title, --data, and --subtitles can only be used when adding a single video.',
          );
        }

        const cliFps =
          opts.fps !== undefined
            ? parsePositiveNumber(opts.fps, '--fps')
            : undefined;

        const workspaceRoot = requireArsRoot(cwd);

        const dataAbsPath = opts.data
          ? path.resolve(cwd, opts.data)
          : undefined;
        const dataItem = dataAbsPath
          ? parseVideoDataFile(dataAbsPath, videoPaths[0]!)
          : undefined;

        const subtitlesAbsPath = opts.subtitles
          ? path.resolve(cwd, opts.subtitles)
          : undefined;

        const requests: UpsertVideoTargetRequest[] = videoPaths.map(
          (rawPath) => {
            const file = resolveExistingVideoFile(rawPath, [cwd]);
            return buildVideoUpsertRequest({
              workspaceRoot,
              rawPath,
              file,
              title: opts.title ?? dataItem?.title,
              fps: cliFps ?? dataItem?.fps,
              durationMs: dataItem?.durationMs,
              width: dataItem?.width,
              height: dataItem?.height,
              segments: dataItem?.segments,
              markers: dataItem?.markers,
              subtitlesAbsPath,
              sourceManifestPath: dataAbsPath,
              probeVideo,
            });
          },
        );

        const outcomes = upsertMediaBatch(
          workspaceRoot,
          'video',
          requests,
          (ws, req) => ws.repo.upsertVideoTarget(req),
        );
        for (const { existed, result } of outcomes) {
          writeOut(
            `${formatMediaSummaryLine('video', existed ? 'Updated' : 'Registered', result)}\n`,
          );
        }
      },
    );

  // 3c. ars import-videos
  program
    .command('import-videos <manifestPath>')
    .description(
      'Import one or more videos with subtitles and AI highlight markers from a JSON manifest',
    )
    .action((manifestPath: string) => {
      const workspaceRoot = requireArsRoot(cwd);
      const manifestAbsPath = path.resolve(cwd, manifestPath);
      const manifest = parseVideoImportManifestFile(manifestAbsPath);
      const manifestDir = path.dirname(manifestAbsPath);

      const requests: UpsertVideoTargetRequest[] = manifest.videos.map(
        (item) => {
          const file = resolveExistingVideoFile(item.path, [manifestDir, cwd]);
          return buildVideoUpsertRequest({
            workspaceRoot,
            rawPath: item.path,
            file,
            title: item.title,
            fps: item.fps,
            durationMs: item.durationMs,
            width: item.width,
            height: item.height,
            segments: item.segments,
            markers: item.markers,
            sourceManifestPath: manifestAbsPath,
            probeVideo,
          });
        },
      );

      const outcomes = upsertMediaBatch(
        workspaceRoot,
        'video',
        requests,
        (ws, req) => ws.repo.upsertVideoTarget(req),
      );
      let totalSegments = 0;
      let totalMarkers = 0;
      for (const { existed, result } of outcomes) {
        totalSegments += result.segments.length;
        totalMarkers += result.markers.length;
        writeOut(
          `${formatMediaSummaryLine('video', existed ? 'Updated' : 'Registered', result)}\n`,
        );
      }

      const manifestRef = computeTargetRef(workspaceRoot, manifestAbsPath);
      writeOut(
        `Imported ${outcomes.length} video(s) from ${manifestRef} (${totalSegments} segments, ${totalMarkers} markers total).\n`,
      );
    });

  // 3d. ars add-audio
  program
    .command('add-audio <paths...>')
    .description('Register one or more local audio files as review targets')
    .option(
      '--title <title>',
      'Custom target title (only when registering a single audio)',
    )
    .option(
      '--data <jsonPath>',
      'Single-audio JSON or 1-item AudioImportManifest JSON (only when registering a single audio)',
    )
    .option(
      '--subtitles <path>',
      'Subtitle/transcript file (.srt, .vtt, .json) (only when registering a single audio)',
    )
    .action(
      (
        audioPaths: string[],
        opts: {
          title?: string;
          data?: string;
          subtitles?: string;
        },
      ) => {
        if (
          audioPaths.length > 1 &&
          (opts.title || opts.data || opts.subtitles)
        ) {
          throw new Error(
            '--title, --data, and --subtitles can only be used when adding a single audio.',
          );
        }

        const workspaceRoot = requireArsRoot(cwd);

        const dataAbsPath = opts.data
          ? path.resolve(cwd, opts.data)
          : undefined;
        const dataItem = dataAbsPath
          ? parseAudioDataFile(dataAbsPath, audioPaths[0]!)
          : undefined;

        const subtitlesAbsPath = opts.subtitles
          ? path.resolve(cwd, opts.subtitles)
          : undefined;

        const requests: UpsertAudioTargetRequest[] = audioPaths.map(
          (rawPath) => {
            const file = resolveExistingAudioFile(rawPath, [cwd]);
            return buildAudioUpsertRequest({
              workspaceRoot,
              rawPath,
              file,
              title: opts.title ?? dataItem?.title,
              durationMs: dataItem?.durationMs,
              sampleRate: dataItem?.sampleRate,
              channels: dataItem?.channels,
              bitrate: dataItem?.bitrate,
              segments: dataItem?.segments,
              markers: dataItem?.markers,
              subtitlesAbsPath,
              sourceManifestPath: dataAbsPath,
              probeAudio,
            });
          },
        );

        const outcomes = upsertMediaBatch(
          workspaceRoot,
          'audio',
          requests,
          (ws, req) => ws.repo.upsertAudioTarget(req),
        );
        for (const { existed, result } of outcomes) {
          writeOut(
            `${formatMediaSummaryLine('audio', existed ? 'Updated' : 'Registered', result)}\n`,
          );
        }
      },
    );

  // 3e. ars import-audios
  program
    .command('import-audios <manifestPath>')
    .description(
      'Import one or more audio files with transcripts and AI highlight markers from a JSON manifest',
    )
    .action((manifestPath: string) => {
      const workspaceRoot = requireArsRoot(cwd);
      const manifestAbsPath = path.resolve(cwd, manifestPath);
      const manifest = parseAudioImportManifestFile(manifestAbsPath);
      const manifestDir = path.dirname(manifestAbsPath);

      const requests: UpsertAudioTargetRequest[] = manifest.audios.map(
        (item) => {
          const file = resolveExistingAudioFile(item.path, [manifestDir, cwd]);
          return buildAudioUpsertRequest({
            workspaceRoot,
            rawPath: item.path,
            file,
            title: item.title,
            durationMs: item.durationMs,
            sampleRate: item.sampleRate,
            channels: item.channels,
            bitrate: item.bitrate,
            segments: item.segments,
            markers: item.markers,
            sourceManifestPath: manifestAbsPath,
            probeAudio,
          });
        },
      );

      const outcomes = upsertMediaBatch(
        workspaceRoot,
        'audio',
        requests,
        (ws, req) => ws.repo.upsertAudioTarget(req),
      );
      let totalSegments = 0;
      let totalMarkers = 0;
      for (const { existed, result } of outcomes) {
        totalSegments += result.segments.length;
        totalMarkers += result.markers.length;
        writeOut(
          `${formatMediaSummaryLine('audio', existed ? 'Updated' : 'Registered', result)}\n`,
        );
      }

      const manifestRef = computeTargetRef(workspaceRoot, manifestAbsPath);
      writeOut(
        `Imported ${outcomes.length} audio(s) from ${manifestRef} (${totalSegments} segments, ${totalMarkers} markers total).\n`,
      );
    });

  // 4. ars list
  program
    .command('list')
    .description('List remarks in a compact table')
    .option(
      '--status <status>',
      'Filter by status: open | in_progress | resolved | dismissed | all',
      'open',
    )
    .option('--target <id>', 'Filter by target ID')
    .option('--json', 'Output raw JSON instead of table')
    .action((opts: { status: string; target?: string; json?: boolean }) => {
      const statusParsed = RemarkStatusFilterSchema.safeParse(opts.status);
      if (!statusParsed.success) {
        throw new Error(
          `Invalid --status "${opts.status}". Expected: open | in_progress | resolved | dismissed | all.`,
        );
      }

      const workspaceRoot = requireArsRoot(cwd);
      const ws = openArsWorkspace(workspaceRoot);
      try {
        const remarks = ws.repo.listRemarks({
          status: statusParsed.data,
          targetId: opts.target,
        });
        const counts = ws.repo.getCounts();

        if (opts.json) {
          writeOut(`${JSON.stringify({ remarks, counts }, null, 2)}\n`);
          return;
        }

        if (remarks.length === 0) {
          writeOut(
            `No remarks matching status="${statusParsed.data}". (total: ${counts.total}, open: ${counts.open}, in_progress: ${counts.in_progress}, resolved: ${counts.resolved}, dismissed: ${counts.dismissed})\n`,
          );
          return;
        }

        const header = [
          '#'.padEnd(5),
          'STATUS'.padEnd(12),
          'SEV'.padEnd(8),
          'CATEGORY'.padEnd(12),
          'ROUTE / REF'.padEnd(22),
          'ATT'.padEnd(4),
          'CONTENT',
        ].join(' ');
        writeOut(`${header}\n`);
        writeOut(`${'-'.repeat(Math.min(header.length + 20, 100))}\n`);

        for (const r of remarks) {
          const line = [
            `#${r.seqNo}`.padEnd(5),
            r.status.padEnd(12),
            r.severity.padEnd(8),
            r.category.padEnd(12),
            truncateText(r.routeOrRef, 21).padEnd(22),
            String(r.attachments.length).padEnd(4),
            truncateText(r.content, 56),
          ].join(' ');
          writeOut(`${line}\n`);
        }

        writeOut(
          `\nShowing ${remarks.length} remark(s) | open=${counts.open} in_progress=${counts.in_progress} resolved=${counts.resolved} dismissed=${counts.dismissed}\n`,
        );
      } finally {
        ws.close();
      }
    });

  // 5. ars pull
  program
    .command('pull')
    .description(
      'Batch-export remarks with exact DOM/image/video/audio anchors, transcript diffs, and absolute attachment paths',
    )
    .option(
      '--status <status>',
      'Filter by status: open | in_progress | resolved | dismissed | all',
    )
    .option('--format <format>', 'Output format: md | json', 'md')
    .option('--ids <ids>', 'Comma-separated sequence numbers (e.g. 1,2,3)')
    .option('--target <id>', 'Filter by target ID')
    .action(
      (opts: {
        status?: string;
        format: string;
        ids?: string;
        target?: string;
      }) => {
        const formatParsed = ExportFormatSchema.safeParse(opts.format);
        if (!formatParsed.success) {
          throw new Error(
            `Invalid --format "${opts.format}". Expected: md | json.`,
          );
        }
        const format: ExportFormat = formatParsed.data;

        const ids = opts.ids ? parseSeqNoList([opts.ids]) : undefined;
        // When --ids is given without explicit --status, pull across all statuses
        const effectiveStatusRaw = opts.status ?? (ids ? 'all' : 'open');
        const statusParsed =
          RemarkStatusFilterSchema.safeParse(effectiveStatusRaw);
        if (!statusParsed.success) {
          throw new Error(
            `Invalid --status "${effectiveStatusRaw}". Expected: open | in_progress | resolved | dismissed | all.`,
          );
        }
        const statusFilter: RemarkStatusFilter = statusParsed.data;

        const workspaceRoot = requireArsRoot(cwd);
        const ws = openArsWorkspace(workspaceRoot);
        try {
          const meta = ws.repo.getMeta();
          const remarks = ws.repo.listRemarks({
            status: statusFilter,
            targetId: opts.target,
            ids,
          });
          const transcriptDiffs = ws.repo.listVideoTranscriptDiffs({
            targetId: opts.target,
            includeApproved: false,
          });
          writeOut(
            `${exportRemarks(meta, remarks, format, undefined, transcriptDiffs)}\n`,
          );
        } finally {
          ws.close();
        }
      },
    );

  // 6. ars resolve
  program
    .command('resolve <seqNos...>')
    .description('Mark one or more remarks as resolved with a fix note')
    .requiredOption('--note <text>', 'Summary of changes and verification')
    .action((rawSeqNos: string[], opts: { note: string }) => {
      const seqNos = parseSeqNoList(rawSeqNos);
      const workspaceRoot = requireArsRoot(cwd);
      const ws = openArsWorkspace(workspaceRoot);
      try {
        const resolved = ws.repo.resolveRemarks(seqNos, opts.note);
        const resolvedSet = new Set(resolved.map((r) => r.seqNo));
        const missing = seqNos.filter((n) => !resolvedSet.has(n));

        if (resolved.length === 0) {
          throw new Error(
            `No remarks found matching sequence number(s): ${seqNos.map((n) => `#${n}`).join(', ')}`,
          );
        }

        writeOut(
          `Resolved ${resolved.map((r) => `#${r.seqNo}`).join(', ')}: ${opts.note.trim()}\n`,
        );
        if (missing.length > 0) {
          writeErr(
            `Warning: remark(s) not found: ${missing.map((n) => `#${n}`).join(', ')}\n`,
          );
        }
      } finally {
        ws.close();
      }
    });

  // 7. ars status
  program
    .command('status <seqNo> <status>')
    .description('Update a remark status (open | in_progress | resolved | dismissed)')
    .option('--note <text>', 'Optional agent reply / status note')
    .action(
      (rawSeqNo: string, rawStatus: string, opts: { note?: string }) => {
        const seqNo = parseSeqNoToken(rawSeqNo);
        const statusParsed = RemarkStatusSchema.safeParse(rawStatus);
        if (!statusParsed.success) {
          throw new Error(
            `Invalid status "${rawStatus}". Expected: open | in_progress | resolved | dismissed.`,
          );
        }

        const workspaceRoot = requireArsRoot(cwd);
        const ws = openArsWorkspace(workspaceRoot);
        try {
          const updated = ws.repo.setRemarkStatus(
            seqNo,
            statusParsed.data,
            opts.note,
          );
          if (!updated) {
            throw new Error(`Remark #${seqNo} not found.`);
          }
          writeOut(
            `Updated #${updated.seqNo} -> ${updated.status}${updated.agentReply ? ` (${updated.agentReply})` : ''}\n`,
          );
        } finally {
          ws.close();
        }
      },
    );

  // 8. ars guide
  program
    .command('guide')
    .description('Output machine/Agent-friendly ARS usage guide and schema notes')
    .action(() => {
      writeOut(`${GUIDE_TEXT}`);
    });

  // 9. ars skill install
  const skillCmd = program
    .command('skill')
    .description('Manage the bundled ARS Agent skill');

  skillCmd
    .command('install')
    .description('Install built-in skills/ars/SKILL.md into the local Agent skills directory')
    .option('--dir <skillsRootDir>', 'Target skills root directory')
    .action((opts: { dir?: string }) => {
      const sourcePath = io.skillSourcePath ?? defaultSkillSourcePath();
      if (!fs.existsSync(sourcePath)) {
        throw new Error(`Bundled SKILL.md not found at ${sourcePath}`);
      }
      const skillsRoot = opts.dir
        ? path.resolve(cwd, opts.dir)
        : defaultSkillInstallRoot();
      const destDir = path.join(skillsRoot, 'ars');
      const destPath = path.join(destDir, 'SKILL.md');

      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(sourcePath, destPath);
      writeOut(`Installed ARS skill to ${destPath}\n`);
    });

  try {
    await program.parseAsync(argv, { from: 'user' });
    return 0;
  } catch (err) {
    if (err instanceof CommanderError) {
      return err.exitCode;
    }
    if (err instanceof ArsError) {
      writeErr(`Error [${err.code}]: ${err.message}\n`);
      return 1;
    }
    if (err instanceof Error) {
      writeErr(`Error: ${err.message}\n`);
      return 1;
    }
    writeErr(`Error: ${String(err)}\n`);
    return 1;
  }
}

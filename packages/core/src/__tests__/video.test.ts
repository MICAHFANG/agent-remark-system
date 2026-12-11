import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AnchorSchema,
  ArsNotFoundError,
  ArsValidationError,
  ExportPayloadSchema,
  SCHEMA_VERSION,
  TargetKindSchema,
  VideoDataResponseSchema,
  VideoImportManifestSchema,
  VideoTargetMetaSchema,
  buildExportPayload,
  createArsRepository,
  deriveAnchorType,
  exportRemarks,
  formatTimeMs,
  initArsWorkspace,
  msToFrame,
  openArsDb,
  openArsWorkspace,
  parseSrt,
  parseSubtitleFileContent,
  parseVtt,
  saveAttachmentFile,
} from '../index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-video-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makePngBytes(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@ars/core — Video Types & Discriminated Union Anchors', () => {
  it('exposes SCHEMA_VERSION=2, video target kind, and validates all 3 video anchor variants', () => {
    expect(SCHEMA_VERSION).toBe(2);
    expect(TargetKindSchema.parse('video')).toBe('video');

    const videoPoint = AnchorSchema.parse({
      kind: 'video-point',
      timeMs: 12_500,
      frame: 375,
      xPct: 50,
      yPct: 25,
      videoWidth: 1920,
      videoHeight: 1080,
      segmentId: 'seg-1',
      subtitleExcerpt: '什么是 GEO？',
    });
    expect(deriveAnchorType(videoPoint)).toBe('point');

    const videoRegion = AnchorSchema.parse({
      kind: 'video-region',
      timeMs: 30_250,
      frame: 908,
      xPct: 10,
      yPct: 15,
      wPct: 40,
      hPct: 30,
      videoWidth: 1920,
      videoHeight: 1080,
    });
    expect(deriveAnchorType(videoRegion)).toBe('region');

    const videoTranscript = AnchorSchema.parse({
      kind: 'video-transcript',
      segmentId: 'seg-2',
      startMs: 5_000,
      endMs: 9_200,
      originalText: 'AI 回答管线有三个阶段',
      editedText: 'AI 回答管线包含四个核心阶段',
      selectedText: '三个阶段',
    });
    expect(deriveAnchorType(videoTranscript)).toBe('transcript');

    // Reject invalid shapes
    expect(
      AnchorSchema.safeParse({
        kind: 'video-point',
        timeMs: -1,
        xPct: 50,
        yPct: 50,
        videoWidth: 1920,
        videoHeight: 1080,
      }).success,
    ).toBe(false);
    expect(
      AnchorSchema.safeParse({
        kind: 'video-region',
        timeMs: 1000,
        frame: 12.5, // non-integer frame
        xPct: 10,
        yPct: 10,
        wPct: 20,
        hPct: 20,
        videoWidth: 1920,
        videoHeight: 1080,
      }).success,
    ).toBe(false);
    expect(
      AnchorSchema.safeParse({
        kind: 'video-transcript',
        segmentId: '',
        startMs: 0,
        endMs: 1000,
        originalText: 'hello',
      }).success,
    ).toBe(false);

    // Video target meta & import manifest
    const meta = VideoTargetMetaSchema.parse({
      kind: 'video',
      absPath: '/tmp/lesson-01.mp4',
      durationMs: 120_000,
      fps: 30,
      width: 1920,
      height: 1080,
      sizeBytes: 12_345_678,
    });
    expect(meta.fps).toBe(30);

    const manifest = VideoImportManifestSchema.parse({
      version: 1,
      videos: [
        {
          path: './01-what-is-geo.mp4',
          title: '第 1 课：什么是 GEO',
          fps: 30,
          segments: [
            { startMs: 0, endMs: 3200, originalText: '大家好，欢迎来到第一课。' },
          ],
          markers: [
            { kind: 'chapter', label: '开场定义', timeMs: 0 },
          ],
        },
      ],
    });
    expect(manifest.videos).toHaveLength(1);
  });
});

describe('@ars/core — SQLite v2 Schema & Lossless v1->v2 Migration', () => {
  it('creates video_segments and video_markers tables with composite indexes', () => {
    const root = makeTempDir();
    const dbPath = path.join(root, '.ars', 'ars.db');
    const arsDb = openArsDb(dbPath, { workspacePath: root });
    try {
      const segIndexes = arsDb.sqlite
        .prepare(`PRAGMA index_list('video_segments')`)
        .all() as Array<{ name: string }>;
      expect(
        segIndexes.some((i) => i.name === 'idx_video_segments_target_seq'),
      ).toBe(true);

      const markerIndexes = arsDb.sqlite
        .prepare(`PRAGMA index_list('video_markers')`)
        .all() as Array<{ name: string }>;
      expect(
        markerIndexes.some((i) => i.name === 'idx_video_markers_target_time'),
      ).toBe(true);

      const repo = createArsRepository(
        arsDb,
        path.join(root, '.ars', 'attachments'),
      );
      expect(repo.getMeta().schemaVersion).toBe(2);
    } finally {
      arsDb.close();
    }
  });

  it('losslessly migrates an existing v1 SQLite database to v2 preserving all data', () => {
    const root = makeTempDir();
    const arsDir = path.join(root, '.ars');
    const dbPath = path.join(arsDir, 'ars.db');
    const attachmentsDir = path.join(arsDir, 'attachments');
    fs.mkdirSync(attachmentsDir, { recursive: true });

    // Create a genuine v1 schema DB directly with better-sqlite3
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE meta (
        id INTEGER PRIMARY KEY,
        workspace_path TEXT NOT NULL,
        target_url TEXT,
        schema_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE TABLE ars_counters (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE targets (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        ref TEXT NOT NULL,
        meta_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE remarks (
        id TEXT PRIMARY KEY,
        seq_no INTEGER NOT NULL,
        target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'open',
        category TEXT NOT NULL DEFAULT 'other',
        severity TEXT NOT NULL DEFAULT 'normal',
        route_or_ref TEXT NOT NULL,
        anchor_type TEXT NOT NULL,
        anchor_json TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        agent_reply TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        remark_id TEXT NOT NULL REFERENCES remarks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'reference',
        filename TEXT NOT NULL,
        abs_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        created_at TEXT NOT NULL
      );
    `);

    const createdAt = '2026-01-01T00:00:00.000Z';
    legacy
      .prepare(
        `INSERT INTO meta (id, workspace_path, target_url, schema_version, created_at)
         VALUES (1, ?, ?, 1, ?)`,
      )
      .run(path.resolve(root), 'http://localhost:3000', createdAt);
    legacy
      .prepare(`INSERT INTO ars_counters (name, value) VALUES ('remark_seq', 1)`)
      .run();
    legacy
      .prepare(
        `INSERT INTO targets (id, kind, title, ref, meta_json, created_at)
         VALUES ('t-web-1', 'web', 'Web App', 'http://localhost:3000', '{"kind":"web"}', ?)`,
      )
      .run(createdAt);
    legacy
      .prepare(
        `INSERT INTO remarks (id, seq_no, target_id, status, category, severity, route_or_ref, anchor_type, anchor_json, content, created_at, updated_at)
         VALUES ('r-1', 1, 't-web-1', 'open', 'layout', 'normal', '/', 'page', '{"kind":"web-page","title":"Home"}', 'Legacy remark', ?, ?)`,
      )
      .run(createdAt, createdAt);
    legacy.close();

    // Open with openArsDb -> must auto-upgrade to v2 without losing any v1 data
    const upgraded = openArsDb(dbPath);
    try {
      const repo = createArsRepository(upgraded, attachmentsDir);
      const meta = repo.getMeta();
      expect(meta.schemaVersion).toBe(2);
      expect(meta.targetUrl).toBe('http://localhost:3000');
      expect(meta.createdAt).toBe(createdAt);

      const remarks = repo.listRemarks();
      expect(remarks).toHaveLength(1);
      expect(remarks[0]!.seqNo).toBe(1);
      expect(remarks[0]!.content).toBe('Legacy remark');

      // New video tables work immediately on the migrated DB
      const video = repo.upsertVideoTarget({
        title: 'Lesson 1',
        ref: 'videos/01.mp4',
        meta: { kind: 'video', absPath: '/tmp/01.mp4', fps: 30 },
        segments: [{ startMs: 0, endMs: 2000, originalText: 'Hello' }],
      });
      expect(video.segments).toHaveLength(1);
      expect(video.segments[0]!.endFrame).toBe(60);

      // Next remark seq_no continues from 2
      const nextRemark = repo.createRemark({
        targetId: video.target.id,
        category: 'copy',
        severity: 'normal',
        routeOrRef: 'videos/01.mp4',
        anchor: {
          kind: 'video-transcript',
          segmentId: video.segments[0]!.id,
          startMs: 0,
          endMs: 2000,
          originalText: 'Hello',
        },
        content: 'Check greeting',
      });
      expect(nextRemark.seqNo).toBe(2);
    } finally {
      upgraded.close();
    }
  });
});

describe('@ars/core — Subtitle Parsing & Time/Frame Helpers', () => {
  it('formats timestamps as MM:SS.mmm and converts ms to frame', () => {
    expect(formatTimeMs(0)).toBe('00:00.000');
    expect(formatTimeMs(-50)).toBe('00:00.000');
    expect(formatTimeMs(1_500)).toBe('00:01.500');
    expect(formatTimeMs(65_432)).toBe('01:05.432');
    expect(formatTimeMs(3_661_005)).toBe('61:01.005');

    expect(msToFrame(0, 30)).toBe(0);
    expect(msToFrame(1_000, 30)).toBe(30);
    expect(msToFrame(500, 24)).toBe(12);
    expect(msToFrame(1_000, 29.97)).toBe(30);
    expect(msToFrame(-100, 30)).toBe(0);
    expect(msToFrame(1_000, 0)).toBe(0);
  });

  it('parses SRT with BOM, CRLF, multi-line cues, and optional fps', () => {
    const srt =
      '\uFEFF1\r\n00:00:00,000 --> 00:00:02,500\r\n第一句字幕\r\n第二行补充\r\n\r\n2\r\n00:01:05.5 --> 00:01:10.25\r\nGEO 是一套方法论。\r\n';
    const segments = parseSrt(srt, 30);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual({
      seqNo: 1,
      startMs: 0,
      endMs: 2500,
      startFrame: 0,
      endFrame: 75,
      originalText: '第一句字幕\n第二行补充',
    });
    expect(segments[1]).toEqual({
      seqNo: 2,
      startMs: 65_500,
      endMs: 70_250,
      startFrame: 1965,
      endFrame: 2108,
      originalText: 'GEO 是一套方法论。',
    });
  });

  it('parses WebVTT with headers, NOTE/STYLE blocks, cue settings, and speaker tags', () => {
    const vtt = [
      'WEBVTT - GEO Course',
      '',
      'STYLE',
      '::cue { color: white; }',
      '',
      'NOTE Ignore this comment block',
      '',
      'cue-1',
      '00:00.000 --> 00:04.200 align:start position:0%',
      '<v 讲师>欢迎来到 AI 回答管线课程。</v>',
      '',
      '00:00:04.200 --> 00:00:08.000',
      '今天拆解三个关键步骤。',
    ].join('\n');

    const segments = parseVtt(vtt, 25);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual({
      seqNo: 1,
      startMs: 0,
      endMs: 4200,
      startFrame: 0,
      endFrame: 105,
      speaker: '讲师',
      originalText: '欢迎来到 AI 回答管线课程。',
    });
    expect(segments[1]).toEqual({
      seqNo: 2,
      startMs: 4200,
      endMs: 8000,
      startFrame: 105,
      endFrame: 200,
      originalText: '今天拆解三个关键步骤。',
    });
  });

  it('dispatches subtitle parsing by filename extension and handles JSON + errors', () => {
    const jsonContent = JSON.stringify({
      fps: 30,
      segments: [
        { startMs: 1000, endMs: 3000, originalText: 'From JSON object' },
      ],
    });
    const fromJson = parseSubtitleFileContent(jsonContent, 'lesson1.json');
    expect(fromJson).toHaveLength(1);
    expect(fromJson[0]!.seqNo).toBe(1);
    expect(fromJson[0]!.startFrame).toBe(30);
    expect(fromJson[0]!.endFrame).toBe(90);

    const fromSrt = parseSubtitleFileContent(
      '1\n00:00:01,000 --> 00:00:02,000\nHi',
      'sub.SRT',
    );
    expect(fromSrt).toHaveLength(1);
    expect(fromSrt[0]!.startFrame).toBeUndefined();

    expect(() =>
      parseSubtitleFileContent('{bad json', 'broken.json'),
    ).toThrow(ArsValidationError);
    expect(() =>
      parseSubtitleFileContent('just plain text without timestamps', 'notes.txt'),
    ).toThrow(ArsValidationError);
  });
});

describe('@ars/core — Video Repository CRUD, Zero-N+1 & Exporter', () => {
  it('supports idempotent video upsert, segment editing/approval, markers, transcript diffs, and cascade delete', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root });
    const ws = openArsWorkspace(root);

    try {
      const videoPath = '/tmp/deliverables/01-what-is-geo-v2-clean.mp4';
      const initial = ws.repo.upsertVideoTarget({
        title: '第 1 课：什么是 GEO',
        ref: '01-what-is-geo-v2-clean.mp4',
        meta: {
          kind: 'video',
          absPath: videoPath,
          mimeType: 'video/mp4',
          durationMs: 90_000,
          fps: 30,
          width: 1920,
          height: 1080,
          sizeBytes: 15_000_000,
        },
        segments: [
          {
            id: 'seg-1',
            seqNo: 1,
            startMs: 0,
            endMs: 3500,
            speaker: '讲师',
            originalText: '大家好，今天我们讲什么是 GEO。',
          },
          {
            id: 'seg-2',
            seqNo: 2,
            startMs: 3500,
            endMs: 8000,
            speaker: '讲师',
            originalText: '传统 SEO 关注搜索排名，而 GEO 关注 AI 引用。',
          },
          {
            id: 'seg-3',
            seqNo: 3,
            startMs: 8000,
            endMs: 12000,
            originalText: '我们看一个实际案例。',
          },
        ],
        markers: [
          {
            id: 'mk-2',
            kind: 'highlight',
            label: '核心对比图',
            summary: 'SEO vs GEO 表格首次出现',
            timeMs: 6000,
            xPct: 55,
            yPct: 40,
            createdBy: 'agent',
          },
          {
            id: 'mk-1',
            kind: 'chapter',
            label: '开场引入',
            timeMs: 0,
          },
        ],
      });

      const parsedInitial = VideoDataResponseSchema.parse(initial);
      expect(parsedInitial.segments).toHaveLength(3);
      expect(parsedInitial.segments[0]!.endFrame).toBe(105);
      expect(parsedInitial.markers).toHaveLength(2);
      // Markers must be ordered by timeMs ascending
      expect(parsedInitial.markers[0]!.id).toBe('mk-1');
      expect(parsedInitial.markers[1]!.id).toBe('mk-2');
      expect(parsedInitial.markers[1]!.frame).toBe(180);
      expect(parsedInitial.stats).toEqual({
        total: 3,
        approved: 0,
        edited: 0,
        unapprovedEdited: 0,
      });

      // Markers do NOT pollute remark open counts
      expect(ws.repo.getCounts().open).toBe(0);

      // Re-upserting without segments/markers updates title & preserves existing segments/markers
      const reupserted = ws.repo.upsertVideoTarget({
        title: '第 1 课：什么是 GEO（修订版）',
        ref: '01-what-is-geo-v2-clean.mp4',
        meta: {
          kind: 'video',
          absPath: videoPath,
          mimeType: 'video/mp4',
          durationMs: 90_000,
          fps: 30,
          width: 1920,
          height: 1080,
        },
      });
      expect(reupserted.target.id).toBe(initial.target.id);
      expect(reupserted.target.title).toBe('第 1 课：什么是 GEO（修订版）');
      expect(reupserted.segments).toHaveLength(3);
      expect(reupserted.markers).toHaveLength(2);

      // Verify getVideoData uses constant O(1) queries (target + segments + markers = 3 SELECTs)
      const executedSql: string[] = [];
      const originalPrepare = ws.db.sqlite.prepare.bind(ws.db.sqlite);
      ws.db.sqlite.prepare = ((source: string) => {
        executedSql.push(source);
        return originalPrepare(source);
      }) as typeof ws.db.sqlite.prepare;

      const fetched = ws.repo.getVideoData(initial.target.id);
      ws.db.sqlite.prepare = originalPrepare;

      expect(fetched).not.toBeNull();
      expect(executedSql).toHaveLength(3);

      // Inline edit segment 1 & segment 2, approve segment 1
      const editedSeg1 = ws.repo.updateVideoSegment(initial.target.id, 'seg-1', {
        editedText: '大家好，今天我们来聊聊什么是 GEO。',
        approved: true,
      });
      expect(editedSeg1?.approved).toBe(true);
      expect(editedSeg1?.editedText).toBe('大家好，今天我们来聊聊什么是 GEO。');

      const editedSeg2 = ws.repo.updateVideoSegment(initial.target.id, 'seg-2', {
        editedText: '传统 SEO 关注网页排名，而 GEO 关注大模型答案引用。',
      });
      expect(editedSeg2?.approved).toBe(false);

      // Editing text back to originalText clears editedText to null
      const revertedSeg3 = ws.repo.updateVideoSegment(
        initial.target.id,
        'seg-3',
        { editedText: '我们看一个实际案例。' },
      );
      expect(revertedSeg3?.editedText).toBeNull();

      // Wrong targetId returns null
      expect(ws.repo.updateVideoSegment('other-target', 'seg-1', { approved: false })).toBeNull();

      // Verify stats & transcript diffs (default excludes approved)
      const afterEdits = ws.repo.getVideoData(initial.target.id)!;
      expect(afterEdits.stats).toEqual({
        total: 3,
        approved: 1,
        edited: 2,
        unapprovedEdited: 1,
      });

      const unapprovedDiffs = ws.repo.listVideoTranscriptDiffs();
      expect(unapprovedDiffs).toHaveLength(1);
      expect(unapprovedDiffs[0]!.segmentId).toBe('seg-2');
      expect(unapprovedDiffs[0]!.videoAbsPath).toBe(videoPath);
      expect(unapprovedDiffs[0]!.startFrame).toBe(105);
      expect(unapprovedDiffs[0]!.endFrame).toBe(240);

      const allDiffs = ws.repo.listVideoTranscriptDiffs({
        targetId: initial.target.id,
        includeApproved: true,
      });
      expect(allDiffs).toHaveLength(2);

      // Create & delete user marker
      const userMarker = ws.repo.createVideoMarker(initial.target.id, {
        kind: 'question',
        label: '语速偏快？',
        timeMs: 10_000,
      });
      expect(userMarker.createdBy).toBe('user');
      expect(userMarker.frame).toBe(300);
      expect(ws.repo.getCounts().open).toBe(0);

      expect(ws.repo.deleteVideoMarker('wrong-target', userMarker.id)).toBe(false);
      expect(ws.repo.deleteVideoMarker(initial.target.id, userMarker.id)).toBe(true);
      expect(ws.repo.deleteVideoMarker(initial.target.id, userMarker.id)).toBe(false);

      // Approve all segments
      const approvedAll = ws.repo.approveAllVideoSegments(initial.target.id, true);
      expect(approvedAll.updatedCount).toBe(3);
      expect(approvedAll.stats).toEqual({
        total: 3,
        approved: 3,
        edited: 2,
        unapprovedEdited: 0,
      });
      expect(ws.repo.listVideoTranscriptDiffs()).toHaveLength(0);

      // Unapprove segment 2 again so we can test exporter with both remarks & transcript diffs
      ws.repo.updateVideoSegment(initial.target.id, 'seg-2', { approved: false });

      // Create remarks for all 3 video anchor kinds + snapshot attachment
      const png = makePngBytes(1280, 720);
      const snapshot = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: png,
        mimeType: 'image/png',
        prefix: 'snap',
      });

      const rPoint = ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'visual',
        severity: 'normal',
        routeOrRef: '01-what-is-geo-v2-clean.mp4',
        anchor: {
          kind: 'video-point',
          timeMs: 6000,
          frame: 180,
          xPct: 50,
          yPct: 50,
          videoWidth: 1920,
          videoHeight: 1080,
          segmentId: 'seg-2',
          subtitleExcerpt: '传统 SEO 关注搜索排名',
        },
        content: '右下角角标被遮挡',
      });
      ws.repo.addAttachment({
        remarkId: rPoint.id,
        kind: 'snapshot',
        filename: snapshot.filename,
        mimeType: snapshot.mimeType,
        width: snapshot.width,
        height: snapshot.height,
      });

      ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'layout',
        severity: 'blocker',
        routeOrRef: '01-what-is-geo-v2-clean.mp4',
        anchor: {
          kind: 'video-region',
          timeMs: 9500,
          frame: 285,
          xPct: 10,
          yPct: 20,
          wPct: 30,
          hPct: 25,
          videoWidth: 1920,
          videoHeight: 1080,
        },
        content: '字幕底条对比度不够',
      });

      ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'copy',
        severity: 'nit',
        routeOrRef: '01-what-is-geo-v2-clean.mp4',
        anchor: {
          kind: 'video-transcript',
          segmentId: 'seg-2',
          startMs: 3500,
          endMs: 8000,
          originalText: '传统 SEO 关注搜索排名，而 GEO 关注 AI 引用。',
          editedText: '传统 SEO 关注网页排名，而 GEO 关注大模型答案引用。',
          selectedText: 'AI 引用',
        },
        content: '口播术语请统一为“大模型答案引用”',
      });

      const meta = ws.repo.getMeta();
      const remarks = ws.repo.listRemarks({ status: 'open' });
      const diffs = ws.repo.listVideoTranscriptDiffs();

      // Markdown export
      const md = exportRemarks(meta, remarks, 'md', '2026-12-11T00:00:00.000Z', diffs);
      expect(md).toContain(`- **Target Video File**: \`${videoPath}\``);
      expect(md).toContain('`video-point`');
      expect(md).toContain('`00:06.000` (frame #180)');
      expect(md).toContain('(50%, 50%) ≈ (960px, 540px)');
      expect(md).toContain('`video-region`');
      expect(md).toContain('x=192, y=216, w=576, h=270 (of 1920x1080)');
      expect(md).toContain('`video-transcript`');
      expect(md).toContain('`00:03.500` – `00:08.000`');
      expect(md).toContain(snapshot.absPath);
      expect(md).toContain('## Transcript Edits (1)');
      expect(md).toContain('frames #105–#240');
      expect(md).toContain('- Original: 传统 SEO 关注搜索排名，而 GEO 关注 AI 引用。');
      expect(md).toContain('+ Edited: 传统 SEO 关注网页排名，而 GEO 关注大模型答案引用。');

      // Markdown export with zero remarks still includes Transcript Edits
      const mdDiffsOnly = exportRemarks(meta, [], 'md', '2026-12-11T00:00:00.000Z', diffs);
      expect(mdDiffsOnly).toContain('## Transcript Edits (1)');
      expect(mdDiffsOnly).toContain('+ Edited:');

      // JSON export with and without transcriptDiffs
      const jsonWithDiffs = exportRemarks(meta, remarks, 'json', undefined, diffs);
      const parsedPayload = ExportPayloadSchema.parse(JSON.parse(jsonWithDiffs));
      expect(parsedPayload.transcriptDiffs).toHaveLength(1);
      expect(parsedPayload.transcriptDiffs![0]!.segmentId).toBe('seg-2');

      const legacyPayload = buildExportPayload(meta, remarks);
      expect('transcriptDiffs' in legacyPayload).toBe(false);

      // Error handling on non-video / missing targets
      const webTarget = ws.repo.ensureWebTarget('http://localhost:3333');
      expect(() => ws.repo.getVideoData(webTarget.id)).toThrow(ArsValidationError);
      expect(() => ws.repo.approveAllVideoSegments('missing-id', true)).toThrow(
        ArsNotFoundError,
      );
      expect(() =>
        ws.repo.createVideoMarker(webTarget.id, {
          kind: 'quote',
          label: 'bad',
          timeMs: 0,
        }),
      ).toThrow(ArsValidationError);

      // Deleting video target cascades segments, markers, remarks, and removes attachment file
      expect(fs.existsSync(snapshot.absPath)).toBe(true);
      expect(ws.repo.deleteTarget(initial.target.id)).toBe(true);
      expect(ws.repo.getVideoData(initial.target.id)).toBeNull();
      expect(ws.repo.listVideoTranscriptDiffs({ includeApproved: true })).toHaveLength(0);
      expect(ws.repo.listRemarks()).toHaveLength(0);
      expect(fs.existsSync(snapshot.absPath)).toBe(false);
    } finally {
      ws.close();
    }
  });

  it('preserves segment ids, inline edits/approvals, and user markers across idempotent re-upserts', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root });
    const ws = openArsWorkspace(root);

    try {
      const payload = {
        title: '第 2 课：AI 回答管线',
        ref: '02-ai-answer-pipeline-v1-clean.mp4',
        meta: {
          kind: 'video' as const,
          absPath: '/tmp/02-ai-answer-pipeline-v1-clean.mp4',
          fps: 24,
          durationMs: 20_000,
          width: 1280,
          height: 720,
        },
        segments: [
          { seqNo: 1, startMs: 0, endMs: 4000, originalText: 'Hello world' },
          { seqNo: 2, startMs: 4000, endMs: 9000, originalText: 'Second line' },
        ],
        markers: [
          {
            kind: 'highlight' as const,
            label: 'Key Slide',
            summary: 'Overview',
            timeMs: 2000,
            createdBy: 'agent' as const,
          },
        ],
      };

      const first = ws.repo.upsertVideoTarget(payload);
      const seg1Id = first.segments[0]!.id;
      const seg2Id = first.segments[1]!.id;
      const agentMarkerId = first.markers[0]!.id;

      // Reviewer edits + approves segment 1, edits segment 2, and adds a user marker
      ws.repo.updateVideoSegment(first.target.id, seg1Id, {
        editedText: 'HELLO',
        approved: true,
      });
      ws.repo.updateVideoSegment(first.target.id, seg2Id, {
        editedText: 'SECOND EDITED',
        approved: false,
      });
      const userMarker = ws.repo.createVideoMarker(first.target.id, {
        kind: 'question',
        label: 'Check pacing here',
        timeMs: 6500,
        createdBy: 'user',
      });

      // Re-upsert exact same manifest payload (no explicit ids)
      const second = ws.repo.upsertVideoTarget(payload);
      expect(second.target.id).toBe(first.target.id);
      expect(second.segments).toHaveLength(2);
      expect(second.segments[0]!.id).toBe(seg1Id);
      expect(second.segments[0]!.editedText).toBe('HELLO');
      expect(second.segments[0]!.approved).toBe(true);
      expect(second.segments[1]!.id).toBe(seg2Id);
      expect(second.segments[1]!.editedText).toBe('SECOND EDITED');
      expect(second.segments[1]!.approved).toBe(false);

      // Both agent marker (stable id) and user marker must be preserved
      expect(second.markers).toHaveLength(2);
      expect(second.markers.find((m) => m.id === agentMarkerId)).toBeDefined();
      expect(second.markers.find((m) => m.id === userMarker.id)).toMatchObject({
        id: userMarker.id,
        label: 'Check pacing here',
        createdBy: 'user',
      });

      // Re-upsert with updated originalText on seg 2 and replaced agent markers
      const third = ws.repo.upsertVideoTarget({
        ...payload,
        segments: [
          { seqNo: 1, startMs: 0, endMs: 4000, originalText: 'Hello world' },
          {
            seqNo: 2,
            startMs: 4000,
            endMs: 9200,
            originalText: 'Second line revised by agent',
          },
        ],
        markers: [
          {
            kind: 'chapter' as const,
            label: 'New Chapter',
            timeMs: 0,
            createdBy: 'agent' as const,
          },
        ],
      });

      // Seg 1 keeps id + edit + approval; Seg 2 keeps id, updates originalText, resets stale editedText
      expect(third.segments[0]!.id).toBe(seg1Id);
      expect(third.segments[0]!.editedText).toBe('HELLO');
      expect(third.segments[0]!.approved).toBe(true);
      expect(third.segments[1]!.id).toBe(seg2Id);
      expect(third.segments[1]!.originalText).toBe('Second line revised by agent');
      expect(third.segments[1]!.editedText).toBeNull();

      // Old agent marker pruned, new agent marker inserted, user marker NEVER deleted
      expect(third.markers).toHaveLength(2);
      expect(third.markers.some((m) => m.id === agentMarkerId)).toBe(false);
      expect(third.markers.some((m) => m.label === 'New Chapter')).toBe(true);
      expect(third.markers.some((m) => m.id === userMarker.id)).toBe(true);
    } finally {
      ws.close();
    }
  });
});

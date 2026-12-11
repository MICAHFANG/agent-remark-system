import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AnchorSchema,
  ArsNotFoundError,
  ArsValidationError,
  AudioDataResponseSchema,
  AudioImportManifestSchema,
  AudioPointAnchorSchema,
  AudioRegionAnchorSchema,
  AudioTargetMetaSchema,
  AudioTranscriptAnchorSchema,
  CreateRemarkRequestSchema,
  ExportPayloadSchema,
  SCHEMA_VERSION,
  TargetKindSchema,
  TargetMetaSchema,
  UpsertAudioTargetRequestSchema,
  VideoTranscriptDiffItemSchema,
  deriveAnchorType,
  exportRemarks,
  initArsWorkspace,
  openArsWorkspace,
  saveAttachmentFile,
} from '../index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-audio-test-'): string {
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

describe('@ars/core — Audio Types, Anchors & Validation', () => {
  it('keeps SCHEMA_VERSION=2, supports audio TargetKind, and validates all 3 audio anchor variants', () => {
    expect(SCHEMA_VERSION).toBe(2);
    expect(TargetKindSchema.parse('audio')).toBe('audio');

    const audioPoint = AnchorSchema.parse({
      kind: 'audio-point',
      timeMs: 12_500,
      segmentId: 'seg-1',
      subtitleExcerpt: '欢迎收听本期播客',
    });
    expect(AudioPointAnchorSchema.parse(audioPoint)).toEqual(audioPoint);
    expect(deriveAnchorType(audioPoint)).toBe('point');

    const audioRegion = AnchorSchema.parse({
      kind: 'audio-region',
      startMs: 15_000,
      endMs: 19_500,
      segmentId: 'seg-2',
      subtitleExcerpt: '这里有一点底噪',
    });
    expect(AudioRegionAnchorSchema.parse(audioRegion)).toEqual(audioRegion);
    expect(deriveAnchorType(audioRegion)).toBe('region');

    // Equal startMs and endMs is valid for audio-region
    const zeroLenRegion = AnchorSchema.parse({
      kind: 'audio-region',
      startMs: 5_000,
      endMs: 5_000,
    });
    expect(AudioRegionAnchorSchema.parse(zeroLenRegion)).toEqual(zeroLenRegion);

    const audioTranscript = AnchorSchema.parse({
      kind: 'audio-transcript',
      segmentId: 'seg-3',
      startMs: 20_000,
      endMs: 26_200,
      originalText: '今天我们来聊聊音频审阅',
      editedText: '今天我们来聊聊独立音频审阅工作流',
      selectedText: '音频审阅',
    });
    expect(AudioTranscriptAnchorSchema.parse(audioTranscript)).toEqual(
      audioTranscript,
    );
    expect(deriveAnchorType(audioTranscript)).toBe('transcript');
  });

  it('enforces endMs >= startMs on audio-region and rejects invalid audio anchor shapes', () => {
    const invalidRegion = {
      kind: 'audio-region' as const,
      startMs: 10_000,
      endMs: 9_999,
    };
    expect(AudioRegionAnchorSchema.safeParse(invalidRegion).success).toBe(false);
    expect(AnchorSchema.safeParse(invalidRegion).success).toBe(false);
    expect(
      CreateRemarkRequestSchema.safeParse({
        targetId: 't-audio-1',
        routeOrRef: 'episode-01.mp3',
        anchor: invalidRegion,
        content: 'bad range',
      }).success,
    ).toBe(false);

    // Reject negative timeMs / startMs / empty segmentId
    expect(
      AnchorSchema.safeParse({
        kind: 'audio-point',
        timeMs: -1,
      }).success,
    ).toBe(false);
    expect(
      AnchorSchema.safeParse({
        kind: 'audio-region',
        startMs: -10,
        endMs: 1000,
      }).success,
    ).toBe(false);
    expect(
      AnchorSchema.safeParse({
        kind: 'audio-transcript',
        segmentId: '',
        startMs: 0,
        endMs: 1000,
        originalText: 'hello',
      }).success,
    ).toBe(false);
  });

  it('validates AudioTargetMeta, UpsertAudioTargetRequest, AudioImportManifest, and VideoTranscriptDiffItem', () => {
    const meta = AudioTargetMetaSchema.parse({
      kind: 'audio',
      originalPath: './podcast/ep01.mp3',
      absPath: '/tmp/podcast/ep01.mp3',
      mimeType: 'audio/mpeg',
      durationMs: 180_000,
      sampleRate: 48_000,
      channels: 2,
      bitrate: 192_000,
      sizeBytes: 4_321_000,
      sourceManifestPath: '/tmp/podcast/manifest.json',
    });
    expect(TargetMetaSchema.parse(meta)).toEqual(meta);

    const upsertReq = UpsertAudioTargetRequestSchema.parse({
      title: 'EP01 音频审阅',
      ref: 'ep01.mp3',
      meta,
      segments: [{ startMs: 0, endMs: 4200, originalText: '开场白' }],
      markers: [{ kind: 'chapter', label: '开场', timeMs: 0 }],
    });
    expect(upsertReq.segments).toHaveLength(1);

    const manifest = AudioImportManifestSchema.parse({
      version: 1,
      audios: [
        {
          path: './ep01.mp3',
          title: 'EP01',
          durationMs: 180_000,
          sampleRate: 48_000,
          channels: 2,
          bitrate: 192_000,
          segments: [{ startMs: 0, endMs: 3000, originalText: '第一句' }],
          markers: [{ kind: 'highlight', label: '金句', timeMs: 1500 }],
        },
      ],
    });
    expect(manifest.audios).toHaveLength(1);

    const diff = VideoTranscriptDiffItemSchema.parse({
      targetId: 't-1',
      targetKind: 'audio',
      targetTitle: 'EP01',
      targetRef: 'ep01.mp3',
      audioAbsPath: '/tmp/podcast/ep01.mp3',
      segmentId: 'seg-1',
      seqNo: 1,
      startMs: 0,
      endMs: 3000,
      startFrame: null,
      endFrame: null,
      speaker: '主播',
      originalText: '旧文案',
      editedText: '新文案',
      approved: false,
    });
    expect(diff.targetKind).toBe('audio');
    expect(diff.audioAbsPath).toBe('/tmp/podcast/ep01.mp3');
  });
});

describe('@ars/core — Audio Repository CRUD, Idempotency & Exporter', () => {
  it('supports audio upsert, O(1) getAudioData, segment/marker CRUD, mixed video+audio transcript diffs, export, and cascade delete', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root });
    const ws = openArsWorkspace(root);

    try {
      const audioPath = '/tmp/podcast/ep01-master.wav';
      const initial = ws.repo.upsertAudioTarget({
        title: 'EP01：为什么需要独立音频审阅',
        ref: 'ep01-master.wav',
        meta: {
          kind: 'audio',
          absPath: audioPath,
          mimeType: 'audio/wav',
          durationMs: 65_000,
          sampleRate: 48_000,
          channels: 2,
          bitrate: 1_536_000,
          sizeBytes: 12_480_000,
        },
        segments: [
          {
            id: 'aseg-1',
            seqNo: 1,
            startMs: 0,
            endMs: 3500,
            speaker: '主播',
            originalText: '大家好，欢迎来到第一期音频播客。',
          },
          {
            id: 'aseg-2',
            seqNo: 2,
            startMs: 3500,
            endMs: 8500,
            speaker: '主播',
            originalText: '今天我们聊聊 TTS 音色克隆与口播质检。',
          },
          {
            id: 'aseg-3',
            seqNo: 3,
            startMs: 8500,
            endMs: 13000,
            originalText: '下面先听一段对比样本。',
          },
        ],
        markers: [
          {
            id: 'amk-2',
            kind: 'issue',
            label: '轻微爆破音',
            summary: '第 6 秒附近辅音能量偏高',
            timeMs: 6000,
            createdBy: 'agent',
          },
          {
            id: 'amk-1',
            kind: 'chapter',
            label: '开场白',
            timeMs: 0,
          },
        ],
      });

      const parsedInitial = AudioDataResponseSchema.parse(initial);
      expect(parsedInitial.target.kind).toBe('audio');
      expect(parsedInitial.segments).toHaveLength(3);
      expect(parsedInitial.segments[0]!.startFrame).toBeNull();
      expect(parsedInitial.segments[0]!.endFrame).toBeNull();
      expect(parsedInitial.markers).toHaveLength(2);
      // Markers ordered by timeMs ascending, frame/xPct/yPct null
      expect(parsedInitial.markers[0]!.id).toBe('amk-1');
      expect(parsedInitial.markers[1]!.id).toBe('amk-2');
      expect(parsedInitial.markers[1]!.frame).toBeNull();
      expect(parsedInitial.markers[1]!.xPct).toBeNull();
      expect(parsedInitial.stats).toEqual({
        total: 3,
        approved: 0,
        edited: 0,
        unapprovedEdited: 0,
      });

      // Verify listTargets('audio')
      expect(ws.repo.listTargets('audio')).toHaveLength(1);
      expect(ws.repo.getCounts().open).toBe(0);

      // Verify getAudioData uses O(1) queries (target + segments + markers = 3 SELECTs)
      const executedSql: string[] = [];
      const originalPrepare = ws.db.sqlite.prepare.bind(ws.db.sqlite);
      ws.db.sqlite.prepare = ((source: string) => {
        executedSql.push(source);
        return originalPrepare(source);
      }) as typeof ws.db.sqlite.prepare;

      const fetched = ws.repo.getAudioData(initial.target.id);
      ws.db.sqlite.prepare = originalPrepare;

      expect(fetched).not.toBeNull();
      expect(executedSql).toHaveLength(3);

      // Kind checks: getVideoData rejects audio target; getAudioData rejects non-audio target
      expect(() => ws.repo.getVideoData(initial.target.id)).toThrow(
        ArsValidationError,
      );
      const webTarget = ws.repo.ensureWebTarget('http://localhost:3333');
      expect(() => ws.repo.getAudioData(webTarget.id)).toThrow(
        ArsValidationError,
      );
      expect(ws.repo.getAudioData('missing-audio-id')).toBeNull();

      // Segment editing + approving on audio target
      const editedSeg1 = ws.repo.updateVideoSegment(
        initial.target.id,
        'aseg-1',
        {
          editedText: '大家好，欢迎收听第一期音频播客。',
          approved: true,
        },
      );
      expect(editedSeg1?.approved).toBe(true);
      expect(editedSeg1?.editedText).toBe('大家好，欢迎收听第一期音频播客。');

      const editedSeg2 = ws.repo.updateVideoSegment(
        initial.target.id,
        'aseg-2',
        {
          editedText: '今天我们聊聊 TTS 音色克隆与专业口播质检。',
        },
      );
      expect(editedSeg2?.approved).toBe(false);

      // Reverting to originalText clears editedText
      const revertedSeg3 = ws.repo.updateVideoSegment(
        initial.target.id,
        'aseg-3',
        { editedText: '下面先听一段对比样本。' },
      );
      expect(revertedSeg3?.editedText).toBeNull();

      // Marker create & delete on audio target
      const userMarker = ws.repo.createVideoMarker(initial.target.id, {
        kind: 'question',
        label: '气口是否需要修剪？',
        timeMs: 9200,
      });
      expect(userMarker.createdBy).toBe('user');
      expect(userMarker.frame).toBeNull();
      expect(ws.repo.deleteVideoMarker('wrong-target', userMarker.id)).toBe(
        false,
      );
      expect(ws.repo.deleteVideoMarker(initial.target.id, userMarker.id)).toBe(
        true,
      );

      // Approve all & unapprove segment 2
      const approvedAll = ws.repo.approveAllVideoSegments(
        initial.target.id,
        true,
      );
      expect(approvedAll.updatedCount).toBe(3);
      expect(approvedAll.stats.unapprovedEdited).toBe(0);
      expect(() =>
        ws.repo.approveAllVideoSegments(webTarget.id, true),
      ).toThrow(ArsValidationError);
      expect(() =>
        ws.repo.approveAllVideoSegments('non-existent', true),
      ).toThrow(ArsNotFoundError);

      ws.repo.updateVideoSegment(initial.target.id, 'aseg-2', {
        approved: false,
      });

      // Also add a video target with an edited segment so we verify mixed diffs
      const videoPath = '/tmp/video/clip01.mp4';
      const video = ws.repo.upsertVideoTarget({
        title: 'Clip 01',
        ref: 'clip01.mp4',
        meta: { kind: 'video', absPath: videoPath, fps: 30 },
        segments: [
          { id: 'vseg-1', seqNo: 1, startMs: 0, endMs: 2000, originalText: 'Video old' },
        ],
      });
      ws.repo.updateVideoSegment(video.target.id, 'vseg-1', {
        editedText: 'Video new',
      });

      const diffs = ws.repo.listVideoTranscriptDiffs();
      expect(diffs).toHaveLength(2);
      const audioDiff = diffs.find((d) => d.targetId === initial.target.id)!;
      const videoDiff = diffs.find((d) => d.targetId === video.target.id)!;

      expect(audioDiff.targetKind).toBe('audio');
      expect(audioDiff.audioAbsPath).toBe(audioPath);
      expect(audioDiff.videoAbsPath).toBeUndefined();
      expect(audioDiff.startFrame).toBeNull();
      expect(audioDiff.endFrame).toBeNull();

      expect(videoDiff.targetKind).toBe('video');
      expect(videoDiff.videoAbsPath).toBe(videoPath);
      expect(videoDiff.audioAbsPath).toBeUndefined();
      expect(videoDiff.startFrame).toBe(0);
      expect(videoDiff.endFrame).toBe(60);

      // Filter diffs by audio targetId
      const audioOnlyDiffs = ws.repo.listVideoTranscriptDiffs({
        targetId: initial.target.id,
      });
      expect(audioOnlyDiffs).toHaveLength(1);
      expect(audioOnlyDiffs[0]!.segmentId).toBe('aseg-2');

      // Audio remarks require targetId
      expect(() =>
        ws.repo.createRemark({
          routeOrRef: 'ep01-master.wav',
          anchor: { kind: 'audio-point', timeMs: 1000 },
          content: 'missing targetId',
        }),
      ).toThrow(ArsValidationError);

      // Create remarks for all 3 audio anchor kinds + reference attachment
      const png = makePngBytes(640, 360);
      const att = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: png,
        mimeType: 'image/png',
        prefix: 'ref',
      });

      const rPoint = ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'other',
        severity: 'normal',
        routeOrRef: 'ep01-master.wav',
        anchor: {
          kind: 'audio-point',
          timeMs: 6000,
          segmentId: 'aseg-2',
          subtitleExcerpt: 'TTS 音色克隆',
        },
        content: '此处有轻微齿音，建议做 de-ess 处理',
      });
      expect(rPoint.anchorType).toBe('point');
      ws.repo.addAttachment({
        remarkId: rPoint.id,
        kind: 'reference',
        filename: att.filename,
        mimeType: att.mimeType,
        width: att.width,
        height: att.height,
      });

      const rRegion = ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'bug',
        severity: 'blocker',
        routeOrRef: 'ep01-master.wav',
        anchor: {
          kind: 'audio-region',
          startMs: 3500,
          endMs: 8000,
          segmentId: 'aseg-2',
          subtitleExcerpt: '今天我们聊聊 TTS 音色克隆与口播质检。',
        },
        content: '这段区间背景底噪偏大，需降噪',
      });
      expect(rRegion.anchorType).toBe('region');

      const rTranscript = ws.repo.createRemark({
        targetId: initial.target.id,
        category: 'copy',
        severity: 'nit',
        routeOrRef: 'ep01-master.wav',
        anchor: {
          kind: 'audio-transcript',
          segmentId: 'aseg-2',
          startMs: 3500,
          endMs: 8500,
          originalText: '今天我们聊聊 TTS 音色克隆与口播质检。',
          editedText: '今天我们聊聊 TTS 音色克隆与专业口播质检。',
          selectedText: '口播质检',
        },
        content: '重录时加上“专业”二字',
      });
      expect(rTranscript.anchorType).toBe('transcript');

      // Markdown export checks
      const meta = ws.repo.getMeta();
      const remarks = ws.repo.listRemarks({ targetId: initial.target.id });
      const md = exportRemarks(
        meta,
        remarks,
        'md',
        '2026-12-11T00:00:00.000Z',
        diffs,
      );

      expect(md).toContain(`- **Target Audio File**: \`${audioPath}\``);
      expect(md).toContain('- **Anchor Kind**: `audio-point`');
      expect(md).toContain('- **Timestamp**: `00:06.000`');
      expect(md).toContain('- **Subtitle Excerpt**: "TTS 音色克隆"');
      expect(md).toContain('- **Anchor Kind**: `audio-region`');
      expect(md).toContain('- **Time Range**: `00:03.500` – `00:08.000` (4.50s)');
      expect(md).toContain('- **Anchor Kind**: `audio-transcript`');
      expect(md).toContain(
        '- **Original Transcript**: "今天我们聊聊 TTS 音色克隆与口播质检。"',
      );
      expect(md).toContain(
        '- **Edited Transcript**: "今天我们聊聊 TTS 音色克隆与专业口播质检。"',
      );
      expect(md).toContain('- **Selected Text**: "口播质检"');
      expect(md).toContain('## Transcript Edits (2)');
      // Audio diff heading has NO frame tag and uses Audio File
      expect(md).toContain(
        '### EP01：为什么需要独立音频审阅 — Segment #2 (`00:03.500` – `00:08.500`) [unapproved]',
      );
      expect(md).toContain(`- **Audio File**: \`${audioPath}\``);
      // Video diff still renders Video File + frames
      expect(md).toContain(
        '### Clip 01 — Segment #1 (`00:00.000` – `00:02.000` | frames #0–#60) [unapproved]',
      );
      expect(md).toContain(`- **Video File**: \`${videoPath}\``);

      // JSON export parses cleanly against ExportPayloadSchema
      const jsonStr = exportRemarks(meta, remarks, 'json', undefined, diffs);
      const parsedExport = ExportPayloadSchema.parse(JSON.parse(jsonStr));
      expect(parsedExport.remarks).toHaveLength(3);
      expect(parsedExport.transcriptDiffs).toHaveLength(2);

      // Cascade delete audio target removes segments, markers, remarks, and attachment files
      expect(fs.existsSync(att.absPath)).toBe(true);
      expect(ws.repo.deleteTarget(initial.target.id)).toBe(true);
      expect(ws.repo.getAudioData(initial.target.id)).toBeNull();
      expect(ws.repo.listRemarks({ targetId: initial.target.id })).toHaveLength(
        0,
      );
      expect(
        ws.repo.listVideoTranscriptDiffs({
          targetId: initial.target.id,
          includeApproved: true,
        }),
      ).toHaveLength(0);
      expect(fs.existsSync(att.absPath)).toBe(false);
    } finally {
      ws.close();
    }
  });

  it('preserves segment IDs, human edits/approvals, and user markers across 3-pass idempotent audio re-upserts', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root });
    const ws = openArsWorkspace(root);

    try {
      const basePayload = {
        title: 'EP02：音频幂等性测试',
        ref: 'ep02-idempotent.mp3',
        meta: {
          kind: 'audio' as const,
          absPath: '/tmp/podcast/ep02-idempotent.mp3',
          mimeType: 'audio/mpeg',
          durationMs: 24_000,
          sampleRate: 44_100,
          channels: 1,
          bitrate: 128_000,
        },
        segments: [
          { seqNo: 1, startMs: 0, endMs: 5000, originalText: 'First sentence.' },
          { seqNo: 2, startMs: 5000, endMs: 11000, originalText: 'Second sentence.' },
          { seqNo: 3, startMs: 11000, endMs: 16000, originalText: 'Third sentence.' },
        ],
        markers: [
          {
            kind: 'highlight' as const,
            label: 'Intro Hook',
            summary: 'Opening hook',
            timeMs: 1200,
            createdBy: 'agent' as const,
          },
          {
            kind: 'issue' as const,
            label: 'Stale Agent Marker',
            timeMs: 9000,
            createdBy: 'agent' as const,
          },
        ],
      };

      const first = ws.repo.upsertAudioTarget(basePayload);
      const seg1Id = first.segments[0]!.id;
      const seg2Id = first.segments[1]!.id;
      const seg3Id = first.segments[2]!.id;
      const keptAgentMarkerId = first.markers[0]!.id;

      // Reviewer edits & approves seg 1, edits seg 2, edits seg 3, and adds a user marker
      ws.repo.updateVideoSegment(first.target.id, seg1Id, {
        editedText: 'FIRST EDITED',
        approved: true,
      });
      ws.repo.updateVideoSegment(first.target.id, seg2Id, {
        editedText: 'SECOND EDITED',
        approved: false,
      });
      ws.repo.updateVideoSegment(first.target.id, seg3Id, {
        editedText: 'THIRD EDITED',
        approved: true,
      });
      const userMarker = ws.repo.createVideoMarker(first.target.id, {
        kind: 'question',
        label: 'Pause too long?',
        timeMs: 7500,
        createdBy: 'user',
      });

      // Re-upsert without segments/markers: preserves everything & updates title
      const metaOnly = ws.repo.upsertAudioTarget({
        title: 'EP02：音频幂等性测试（标题更新）',
        ref: basePayload.ref,
        meta: basePayload.meta,
      });
      expect(metaOnly.target.id).toBe(first.target.id);
      expect(metaOnly.target.title).toBe('EP02：音频幂等性测试（标题更新）');
      expect(metaOnly.segments).toHaveLength(3);
      expect(metaOnly.markers).toHaveLength(3);

      // Re-upsert with updated segments/markers:
      // - seg 1 matches via Pass 1 (explicit id) -> keeps id, editedText, approved
      // - seg 2 matches via Pass 2 (exact startMs|endMs|originalText even when shifted seqNo) -> keeps id, editedText
      // - seg 3 matches via Pass 3 (seqNo) with CHANGED originalText -> keeps id, resets editedText to null, preserves approved
      // - keptAgentMarker matches via (createdBy, kind, timeMs, label) -> keeps id
      // - Stale Agent Marker is pruned; user marker is NEVER deleted!
      const second = ws.repo.upsertAudioTarget({
        title: 'EP02：音频幂等性测试 v2',
        ref: basePayload.ref,
        meta: basePayload.meta,
        segments: [
          {
            id: seg1Id,
            seqNo: 1,
            startMs: 0,
            endMs: 5000,
            originalText: 'First sentence.',
          },
          {
            seqNo: 2,
            startMs: 5000,
            endMs: 11000,
            originalText: 'Second sentence.',
          },
          {
            seqNo: 3,
            startMs: 11000,
            endMs: 16500,
            originalText: 'Third sentence re-transcribed.',
          },
          {
            seqNo: 4,
            startMs: 16500,
            endMs: 22000,
            originalText: 'Fourth newly added.',
          },
        ],
        markers: [
          {
            kind: 'highlight',
            label: 'Intro Hook',
            summary: 'Updated summary',
            timeMs: 1200,
            createdBy: 'agent',
          },
        ],
      });

      expect(second.target.id).toBe(first.target.id);
      expect(second.segments).toHaveLength(4);

      expect(second.segments[0]!.id).toBe(seg1Id);
      expect(second.segments[0]!.editedText).toBe('FIRST EDITED');
      expect(second.segments[0]!.approved).toBe(true);

      expect(second.segments[1]!.id).toBe(seg2Id);
      expect(second.segments[1]!.editedText).toBe('SECOND EDITED');
      expect(second.segments[1]!.approved).toBe(false);

      // originalText changed -> editedText reset to null, id & approved preserved
      expect(second.segments[2]!.id).toBe(seg3Id);
      expect(second.segments[2]!.originalText).toBe(
        'Third sentence re-transcribed.',
      );
      expect(second.segments[2]!.editedText).toBeNull();
      expect(second.segments[2]!.approved).toBe(true);

      expect(second.segments[3]!.originalText).toBe('Fourth newly added.');
      expect(second.segments[3]!.editedText).toBeNull();
      expect(second.segments[3]!.approved).toBe(false);

      // Markers: kept agent marker updated in-place + user marker preserved + stale agent marker deleted
      expect(second.markers).toHaveLength(2);
      const keptAgent = second.markers.find((m) => m.id === keptAgentMarkerId);
      const preservedUser = second.markers.find((m) => m.id === userMarker.id);
      expect(keptAgent).toBeDefined();
      expect(keptAgent!.summary).toBe('Updated summary');
      expect(preservedUser).toBeDefined();
      expect(preservedUser!.createdBy).toBe('user');
      expect(preservedUser!.label).toBe('Pause too long?');
    } finally {
      ws.close();
    }
  });
});

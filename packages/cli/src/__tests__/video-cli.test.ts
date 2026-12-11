import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExportPayloadSchema,
  openArsWorkspace,
  saveAttachmentFile,
} from '@ars/core';
import { runCli, type CliIO } from '../cli.js';
import type { ProbedVideoMetadata } from '../video.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-video-cli-test-'): string {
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

const NULL_PROBE = (): ProbedVideoMetadata => ({
  durationMs: null,
  fps: null,
  width: null,
  height: null,
});

async function execCli(
  argv: string[],
  options: Omit<CliIO, 'stdout' | 'stderr'> = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@ars/cli — Video Annotation Commands', () => {
  it('supports add-video (plain, --subtitles .srt, --data .json) and rejects invalid multi-path flags', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const videosDir = path.join(root, 'videos');
    fs.mkdirSync(videosDir, { recursive: true });
    const v1Path = path.join(videosDir, 'lesson-01.mp4');
    const v2Path = path.join(videosDir, 'lesson-02.mov');
    fs.writeFileSync(v1Path, Buffer.from('fake-mp4-bytes'));
    fs.writeFileSync(v2Path, Buffer.from('fake-mov-bytes'));

    // 1. Plain add-video (works even when ffprobe returns null / unavailable)
    const plainRes = await execCli(['add-video', 'videos/lesson-01.mp4'], {
      cwd: root,
      probeVideo: NULL_PROBE,
    });
    expect(plainRes.exitCode).toBe(0);
    expect(plainRes.stdout).toContain('Registered video target');
    expect(plainRes.stdout).toContain('lesson-01.mp4');
    expect(plainRes.stdout).toContain('(unknown duration, 0 segments, 0 markers)');

    // Verify no video file was copied into .ars/
    const arsFiles = fs.readdirSync(path.join(root, '.ars'));
    expect(arsFiles).not.toContain('lesson-01.mp4');
    expect(arsFiles).not.toContain('videos');

    // 2. add-video with --subtitles .srt + --fps + probed duration
    const srtPath = path.join(videosDir, 'lesson-01.srt');
    fs.writeFileSync(
      srtPath,
      [
        '1',
        '00:00:01,000 --> 00:00:03,500',
        'Welcome to GEO methodology.',
        '',
        '2',
        '00:00:04,000 --> 00:00:06,000',
        'Let us begin.',
        '',
      ].join('\n'),
      'utf8',
    );

    const srtRes = await execCli(
      [
        'add-video',
        'videos/lesson-01.mp4',
        '--title',
        'Lesson 1 SRT',
        '--subtitles',
        'videos/lesson-01.srt',
        '--fps',
        '24',
      ],
      {
        cwd: root,
        probeVideo: () => ({
          durationMs: 65432,
          fps: 30,
          width: 1920,
          height: 1080,
        }),
      },
    );
    expect(srtRes.exitCode).toBe(0);
    expect(srtRes.stdout).toContain('Updated video target');
    expect(srtRes.stdout).toContain('Lesson 1 SRT');
    expect(srtRes.stdout).toContain('(01:05.432, 2 segments, 0 markers)');

    // Check DB state: CLI --fps 24 overrides probed fps 30
    const ws1 = openArsWorkspace(root);
    try {
      const target = ws1.repo.getTargetByRef('video', 'videos/lesson-01.mp4')!;
      expect(target.meta?.kind).toBe('video');
      if (target.meta?.kind === 'video') {
        expect(target.meta.absPath).toBe(v1Path);
        expect(target.meta.fps).toBe(24);
        expect(target.meta.durationMs).toBe(65432);
        expect(target.meta.width).toBe(1920);
        expect(target.meta.height).toBe(1080);
      }
      const data = ws1.repo.getVideoData(target.id)!;
      expect(data.segments).toHaveLength(2);
      expect(data.segments[0]!.startFrame).toBe(24);
      expect(data.segments[0]!.endFrame).toBe(84);
    } finally {
      ws1.close();
    }

    // 3. add-video with --data single-video JSON
    const singleDataPath = path.join(videosDir, 'lesson-02.data.json');
    fs.writeFileSync(
      singleDataPath,
      JSON.stringify({
        title: 'Lesson 2 from Data',
        fps: 25,
        durationMs: 12000,
        width: 1280,
        height: 720,
        segments: [
          { seqNo: 1, startMs: 0, endMs: 2000, originalText: 'Intro line' },
        ],
        markers: [
          {
            kind: 'quote',
            label: 'Key takeaway',
            summary: 'Important quote',
            timeMs: 1000,
            xPct: 50,
            yPct: 40,
            createdBy: 'agent',
          },
        ],
      }),
      'utf8',
    );

    const dataRes = await execCli(
      ['add-video', 'videos/lesson-02.mov', '--data', 'videos/lesson-02.data.json'],
      { cwd: root, probeVideo: NULL_PROBE },
    );
    expect(dataRes.exitCode).toBe(0);
    expect(dataRes.stdout).toContain('Registered video target');
    expect(dataRes.stdout).toContain('Lesson 2 from Data');
    expect(dataRes.stdout).toContain('(00:12.000, 1 segments, 1 markers)');

    // 3b. add-video with --data 1-item manifest JSON + --subtitles override + real probeVideoWithFfprobe fallback on dummy file
    const oneItemManifestPath = path.join(videosDir, 'lesson-02.manifest.json');
    fs.writeFileSync(
      oneItemManifestPath,
      JSON.stringify({
        version: 1,
        videos: [
          {
            path: 'videos/lesson-02.mov',
            title: 'Lesson 2 Manifest Title',
            fps: 25,
            durationMs: 12000,
            segments: [
              { seqNo: 1, startMs: 0, endMs: 1000, originalText: 'Will be overridden' },
            ],
            markers: [
              { kind: 'highlight', label: 'Keep marker', timeMs: 500 },
            ],
          },
        ],
      }),
      'utf8',
    );
    const vttPath = path.join(videosDir, 'lesson-02.vtt');
    fs.writeFileSync(
      vttPath,
      [
        'WEBVTT',
        '',
        '00:00.000 --> 00:02.500',
        '<v 讲师>第一句VTT字幕</v>',
        '',
      ].join('\n'),
      'utf8',
    );
    const manifestOverrideRes = await execCli(
      [
        'add-video',
        'videos/lesson-02.mov',
        '--data',
        'videos/lesson-02.manifest.json',
        '--subtitles',
        'videos/lesson-02.vtt',
      ],
      { cwd: root }, // real probeVideoWithFfprobe on dummy bytes + manifest metadata
    );
    expect(manifestOverrideRes.exitCode).toBe(0);
    expect(manifestOverrideRes.stdout).toContain('Updated video target');
    expect(manifestOverrideRes.stdout).toContain('Lesson 2 Manifest Title');
    expect(manifestOverrideRes.stdout).toContain('(00:12.000, 1 segments, 1 markers)');

    const ws2 = openArsWorkspace(root);
    try {
      const target2 = ws2.repo.getTargetByRef('video', 'videos/lesson-02.mov')!;
      const data2 = ws2.repo.getVideoData(target2.id)!;
      expect(data2.segments[0]!.originalText).toBe('第一句VTT字幕');
      expect(data2.segments[0]!.speaker).toBe('讲师');
      expect(data2.markers[0]!.label).toBe('Keep marker');
    } finally {
      ws2.close();
    }

    // 4. Reject --title / --data / --subtitles with multiple paths
    const multiBad = await execCli(
      ['add-video', 'videos/lesson-01.mp4', 'videos/lesson-02.mov', '--title', 'Nope'],
      { cwd: root, probeVideo: NULL_PROBE },
    );
    expect(multiBad.exitCode).toBe(1);
    expect(multiBad.stderr).toContain('single video');

    // 5. Reject unsupported extension
    const txtPath = path.join(videosDir, 'notes.txt');
    fs.writeFileSync(txtPath, 'not a video', 'utf8');
    const badExt = await execCli(['add-video', 'videos/notes.txt'], {
      cwd: root,
      probeVideo: NULL_PROBE,
    });
    expect(badExt.exitCode).toBe(1);
    expect(badExt.stderr).toContain('Unsupported video format');
  });

  it('imports multi-video manifest via import-videos atomically and resolves relative paths', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const mediaDir = path.join(root, 'course', 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, '01.mp4'), Buffer.from('v1'));
    fs.writeFileSync(path.join(mediaDir, '02.webm'), Buffer.from('v2'));

    const manifestPath = path.join(root, 'course', 'manifest.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        videos: [
          {
            path: 'media/01.mp4',
            title: 'Course 01',
            fps: 24,
            durationMs: 10000,
            width: 1280,
            height: 720,
            segments: [
              { seqNo: 1, startMs: 0, endMs: 4000, speaker: 'Host', originalText: 'Line 1' },
              { seqNo: 2, startMs: 4100, endMs: 8000, speaker: 'Host', originalText: 'Line 2' },
            ],
            markers: [
              { kind: 'chapter', label: 'Opening', timeMs: 0, createdBy: 'agent' },
            ],
          },
          {
            path: 'media/02.webm',
            title: 'Course 02',
            fps: 30,
            durationMs: 5500,
            segments: [
              { seqNo: 1, startMs: 500, endMs: 3000, originalText: 'Second video line' },
            ],
            markers: [
              { kind: 'highlight', label: 'Demo', timeMs: 1500, xPct: 60, yPct: 45 },
              { kind: 'issue', label: 'Check typo', timeMs: 2500 },
            ],
          },
        ],
      }),
      'utf8',
    );

    const importRes = await execCli(['import-videos', 'course/manifest.json'], {
      cwd: root,
      probeVideo: NULL_PROBE,
    });
    expect(importRes.exitCode).toBe(0);
    expect(importRes.stdout).toContain('Course 01 (00:10.000, 2 segments, 1 markers)');
    expect(importRes.stdout).toContain('Course 02 (00:05.500, 1 segments, 2 markers)');
    expect(importRes.stdout).toContain(
      'Imported 2 video(s) from course/manifest.json (3 segments, 3 markers total).',
    );

    // Verify idempotency on re-import
    const reimportRes = await execCli(['import-videos', 'course/manifest.json'], {
      cwd: root,
      probeVideo: NULL_PROBE,
    });
    expect(reimportRes.exitCode).toBe(0);
    expect(reimportRes.stdout).toContain('Updated video target');

    // Verify atomicity: bad second entry fails before writing anything new
    const badManifestPath = path.join(root, 'course', 'bad-manifest.json');
    fs.writeFileSync(path.join(mediaDir, '03.mp4'), Buffer.from('v3'));
    fs.writeFileSync(
      badManifestPath,
      JSON.stringify({
        version: 1,
        videos: [
          { path: 'media/03.mp4', title: 'Course 03' },
          { path: 'media/missing.mp4', title: 'Missing' },
        ],
      }),
      'utf8',
    );
    const badImportRes = await execCli(
      ['import-videos', 'course/bad-manifest.json'],
      { cwd: root, probeVideo: NULL_PROBE },
    );
    expect(badImportRes.exitCode).toBe(1);
    expect(badImportRes.stderr).toContain('Video file not found');

    const ws = openArsWorkspace(root);
    try {
      expect(ws.repo.listTargets('video')).toHaveLength(2);
      expect(ws.repo.getTargetByRef('video', 'course/media/03.mp4')).toBeNull();
    } finally {
      ws.close();
    }
  });

  it('exports video frame/transcript remarks + unapproved transcript diffs in pull and resolves via ars resolve', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const videoPath = path.join(root, 'deliverables', 'lesson.mp4');
    fs.mkdirSync(path.dirname(videoPath), { recursive: true });
    fs.writeFileSync(videoPath, Buffer.from('mp4-content'));

    const manifestPath = path.join(root, 'manifest.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        videos: [
          {
            path: 'deliverables/lesson.mp4',
            title: 'Lesson 01',
            fps: 24,
            durationMs: 30000,
            width: 1280,
            height: 720,
            segments: [
              {
                seqNo: 1,
                startMs: 1000,
                endMs: 4000,
                speaker: '讲师',
                originalText: '原始字幕第一句',
              },
              {
                seqNo: 2,
                startMs: 4500,
                endMs: 8000,
                speaker: '讲师',
                originalText: '原始字幕第二句',
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const imp = await execCli(['import-videos', 'manifest.json'], {
      cwd: root,
      probeVideo: NULL_PROBE,
    });
    expect(imp.exitCode).toBe(0);

    const ws = openArsWorkspace(root);
    let snapshotAbsPath = '';
    try {
      const target = ws.repo.getTargetByRef('video', 'deliverables/lesson.mp4')!;
      const videoData = ws.repo.getVideoData(target.id)!;
      const seg1 = videoData.segments[0]!;
      const seg2 = videoData.segments[1]!;

      // Unapproved inline edit (should appear in pull)
      ws.repo.updateVideoSegment(target.id, seg1.id, {
        editedText: '修改后的字幕第一句',
        approved: false,
      });
      // Approved inline edit (should NOT appear in pull because includeApproved=false)
      ws.repo.updateVideoSegment(target.id, seg2.id, {
        editedText: '已批准的字幕第二句',
        approved: true,
      });

      // Video point remark with auto-captured frame snapshot
      const r1 = ws.repo.createRemark({
        targetId: target.id,
        category: 'visual',
        severity: 'blocker',
        routeOrRef: target.ref,
        anchor: {
          kind: 'video-point',
          timeMs: 2500,
          frame: 60,
          xPct: 45,
          yPct: 30,
          videoWidth: 1280,
          videoHeight: 720,
          segmentId: seg1.id,
          subtitleExcerpt: '原始字幕第一句',
        },
        content: 'Lower-third card overlaps speaker chin',
      });

      const savedSnap = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: makePngBytes(1280, 720),
        mimeType: 'image/png',
        prefix: 'snap',
      });
      snapshotAbsPath = savedSnap.absPath;
      ws.repo.addAttachment({
        remarkId: r1.id,
        kind: 'snapshot',
        filename: savedSnap.filename,
        mimeType: savedSnap.mimeType,
        width: savedSnap.width,
        height: savedSnap.height,
      });

      // Video transcript remark
      ws.repo.createRemark({
        targetId: target.id,
        category: 'copy',
        severity: 'normal',
        routeOrRef: target.ref,
        anchor: {
          kind: 'video-transcript',
          segmentId: seg1.id,
          startMs: seg1.startMs,
          endMs: seg1.endMs,
          originalText: seg1.originalText,
          editedText: '修改后的字幕第一句',
          selectedText: '第一句',
        },
        content: 'Re-record voiceover tone here',
      });
    } finally {
      ws.close();
    }

    // 1. Pull Markdown
    const pullMd = await execCli(['pull', '--status', 'open', '--format', 'md'], {
      cwd: root,
    });
    expect(pullMd.exitCode).toBe(0);
    expect(pullMd.stdout).toContain(videoPath);
    expect(pullMd.stdout).toContain('`video-point`');
    expect(pullMd.stdout).toContain('00:02.500');
    expect(pullMd.stdout).toContain('frame #60');
    expect(pullMd.stdout).toContain(snapshotAbsPath);
    expect(pullMd.stdout).toContain('`video-transcript`');
    expect(pullMd.stdout).toContain('## Transcript Edits (1)');
    expect(pullMd.stdout).toContain('- Original: 原始字幕第一句');
    expect(pullMd.stdout).toContain('+ Edited: 修改后的字幕第一句');
    expect(pullMd.stdout).not.toContain('已批准的字幕第二句');

    // 2. Pull JSON
    const pullJson = await execCli(
      ['pull', '--status', 'open', '--format', 'json'],
      { cwd: root },
    );
    expect(pullJson.exitCode).toBe(0);
    const payload = ExportPayloadSchema.parse(JSON.parse(pullJson.stdout));
    expect(payload.count).toBe(2);
    expect(payload.transcriptDiffs).toHaveLength(1);
    expect(payload.transcriptDiffs![0]!.editedText).toBe('修改后的字幕第一句');
    expect(payload.transcriptDiffs![0]!.approved).toBe(false);

    // 3. Resolve remarks
    const resolveRes = await execCli(
      [
        'resolve',
        '1',
        '2',
        '--note',
        'Adjusted lower-third Y offset and re-synthesized TTS line 1',
      ],
      { cwd: root },
    );
    expect(resolveRes.exitCode).toBe(0);
    expect(resolveRes.stdout).toContain('Resolved #1, #2');

    const guideRes = await execCli(['guide']);
    expect(guideRes.exitCode).toBe(0);
    expect(guideRes.stdout).toContain('add-video');
    expect(guideRes.stdout).toContain('import-videos');
    expect(guideRes.stdout).toContain('video-point');
    expect(guideRes.stdout).toContain('video-transcript');
  });
});

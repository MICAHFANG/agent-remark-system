import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExportPayloadSchema,
  openArsWorkspace,
  saveAttachmentFile,
} from '@ars/core';
import { SUPPORTED_AUDIO_EXTENSIONS, type ProbedAudioMetadata } from '../audio.js';
import { runCli, type CliIO } from '../cli.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-audio-cli-test-'): string {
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

const NULL_AUDIO_PROBE = (): ProbedAudioMetadata => ({
  durationMs: null,
  sampleRate: null,
  channels: null,
  bitrate: null,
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

describe('@ars/cli — Audio Annotation Commands', () => {
  it('supports add-audio (plain, --subtitles .srt, --data single & 1-item manifest) and validates paths/flags', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const audioDir = path.join(root, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });
    const a1Path = path.join(audioDir, 'ep-01.mp3');
    const a2Path = path.join(audioDir, 'ep-02.wav');
    fs.writeFileSync(a1Path, Buffer.from('fake-mp3-bytes'));
    fs.writeFileSync(a2Path, Buffer.from('fake-wav-bytes'));

    // 1. Plain add-audio (works even when ffprobe fails / returns null)
    const plainRes = await execCli(['add-audio', 'audio/ep-01.mp3'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(plainRes.exitCode).toBe(0);
    expect(plainRes.stdout).toContain('Registered audio target');
    expect(plainRes.stdout).toContain('ep-01.mp3');
    expect(plainRes.stdout).toContain('(unknown duration, 0 segments, 0 markers)');

    // Verify no audio file was copied into .ars/
    const arsFiles = fs.readdirSync(path.join(root, '.ars'));
    expect(arsFiles).not.toContain('ep-01.mp3');
    expect(arsFiles).not.toContain('audio');

    // 2. add-audio with --title, --subtitles .srt, and probed metadata
    const srtPath = path.join(audioDir, 'ep-01.srt');
    fs.writeFileSync(
      srtPath,
      [
        '1',
        '00:00:01,500 --> 00:00:04,250',
        'Welcome to episode one.',
        '',
        '2',
        '00:00:05,000 --> 00:00:08,000',
        'Today we review audio waveforms.',
        '',
      ].join('\n'),
      'utf8',
    );

    const srtRes = await execCli(
      [
        'add-audio',
        'audio/ep-01.mp3',
        '--title',
        'Episode 1 SRT',
        '--subtitles',
        'audio/ep-01.srt',
      ],
      {
        cwd: root,
        probeAudio: () => ({
          durationMs: 92345,
          sampleRate: 48000,
          channels: 2,
          bitrate: 192000,
        }),
      },
    );
    expect(srtRes.exitCode).toBe(0);
    expect(srtRes.stdout).toContain('Updated audio target');
    expect(srtRes.stdout).toContain('Episode 1 SRT');
    expect(srtRes.stdout).toContain('(01:32.345, 2 segments, 0 markers)');

    const ws1 = openArsWorkspace(root);
    try {
      const target = ws1.repo.getTargetByRef('audio', 'audio/ep-01.mp3')!;
      expect(target.kind).toBe('audio');
      expect(target.meta?.kind).toBe('audio');
      if (target.meta?.kind === 'audio') {
        expect(target.meta.absPath).toBe(a1Path);
        expect(target.meta.mimeType).toBe('audio/mpeg');
        expect(target.meta.durationMs).toBe(92345);
        expect(target.meta.sampleRate).toBe(48000);
        expect(target.meta.channels).toBe(2);
        expect(target.meta.bitrate).toBe(192000);
      }
      const data = ws1.repo.getAudioData(target.id)!;
      expect(data.segments).toHaveLength(2);
      expect(data.segments[0]!.originalText).toBe('Welcome to episode one.');
      expect(data.segments[0]!.startFrame).toBeNull();
    } finally {
      ws1.close();
    }

    // 3. add-audio with --data single-audio JSON
    const singleDataPath = path.join(audioDir, 'ep-02.data.json');
    fs.writeFileSync(
      singleDataPath,
      JSON.stringify({
        title: 'Episode 2 from Data',
        durationMs: 18500,
        sampleRate: 44100,
        channels: 1,
        bitrate: 128000,
        segments: [
          {
            seqNo: 1,
            startMs: 0,
            endMs: 2500,
            speaker: 'Host',
            originalText: 'Audio intro segment',
          },
        ],
        markers: [
          {
            kind: 'quote',
            label: 'Soundbite',
            summary: 'Clean hook',
            timeMs: 1200,
            createdBy: 'agent',
          },
        ],
      }),
      'utf8',
    );

    const dataRes = await execCli(
      ['add-audio', 'audio/ep-02.wav', '--data', 'audio/ep-02.data.json'],
      { cwd: root, probeAudio: NULL_AUDIO_PROBE },
    );
    expect(dataRes.exitCode).toBe(0);
    expect(dataRes.stdout).toContain('Registered audio target');
    expect(dataRes.stdout).toContain('Episode 2 from Data');
    expect(dataRes.stdout).toContain('(00:18.500, 1 segments, 1 markers)');

    // 3b. add-audio with --data 1-item AudioImportManifest JSON + --subtitles override + real probeAudioWithFfprobe fallback
    const oneItemManifestPath = path.join(audioDir, 'ep-02.manifest.json');
    fs.writeFileSync(
      oneItemManifestPath,
      JSON.stringify({
        version: 1,
        audios: [
          {
            path: 'audio/ep-02.wav',
            title: 'Episode 2 Manifest Title',
            durationMs: 18500,
            sampleRate: 48000,
            channels: 2,
            segments: [
              { seqNo: 1, startMs: 0, endMs: 1000, originalText: 'Replaced by VTT' },
            ],
            markers: [
              { kind: 'highlight', label: 'Keep marker', timeMs: 600 },
            ],
          },
        ],
      }),
      'utf8',
    );
    const vttPath = path.join(audioDir, 'ep-02.vtt');
    fs.writeFileSync(
      vttPath,
      [
        'WEBVTT',
        '',
        '00:00.000 --> 00:02.200',
        '<v 主播>第一句音频文稿</v>',
        '',
      ].join('\n'),
      'utf8',
    );
    const manifestOverrideRes = await execCli(
      [
        'add-audio',
        'audio/ep-02.wav',
        '--data',
        'audio/ep-02.manifest.json',
        '--subtitles',
        'audio/ep-02.vtt',
      ],
      { cwd: root }, // exercises real probeAudioWithFfprobe graceful fallback on dummy bytes
    );
    expect(manifestOverrideRes.exitCode).toBe(0);
    expect(manifestOverrideRes.stdout).toContain('Updated audio target');
    expect(manifestOverrideRes.stdout).toContain('Episode 2 Manifest Title');
    expect(manifestOverrideRes.stdout).toContain('(00:18.500, 1 segments, 1 markers)');

    const ws2 = openArsWorkspace(root);
    try {
      const target2 = ws2.repo.getTargetByRef('audio', 'audio/ep-02.wav')!;
      const data2 = ws2.repo.getAudioData(target2.id)!;
      expect(data2.segments[0]!.originalText).toBe('第一句音频文稿');
      expect(data2.segments[0]!.speaker).toBe('主播');
      expect(data2.markers[0]!.label).toBe('Keep marker');
    } finally {
      ws2.close();
    }

    // 4. Multi-path add-audio works for all remaining supported extensions and rejects --title/--data/--subtitles
    const extraExts = SUPPORTED_AUDIO_EXTENSIONS.filter(
      (ext) => ext !== '.mp3' && ext !== '.wav',
    );
    expect(SUPPORTED_AUDIO_EXTENSIONS).toEqual([
      '.mp3',
      '.wav',
      '.m4a',
      '.aac',
      '.ogg',
      '.flac',
      '.opus',
      '.webm',
    ]);
    const extraRelPaths: string[] = [];
    for (const ext of extraExts) {
      const rel = `audio/sample${ext}`;
      fs.writeFileSync(path.join(root, rel), Buffer.from(`fake-${ext}`));
      extraRelPaths.push(rel);
    }
    const multiOkRes = await execCli(['add-audio', ...extraRelPaths], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(multiOkRes.exitCode).toBe(0);
    for (const ext of extraExts) {
      expect(multiOkRes.stdout).toContain(`sample${ext}`);
    }

    const multiBadTitle = await execCli(
      ['add-audio', 'audio/ep-01.mp3', 'audio/ep-02.wav', '--title', 'Nope'],
      { cwd: root, probeAudio: NULL_AUDIO_PROBE },
    );
    expect(multiBadTitle.exitCode).toBe(1);
    expect(multiBadTitle.stderr).toContain('single audio');

    const multiBadData = await execCli(
      ['add-audio', 'audio/ep-01.mp3', 'audio/ep-02.wav', '--data', 'audio/ep-02.data.json'],
      { cwd: root, probeAudio: NULL_AUDIO_PROBE },
    );
    expect(multiBadData.exitCode).toBe(1);
    expect(multiBadData.stderr).toContain('single audio');

    const multiBadSub = await execCli(
      ['add-audio', 'audio/ep-01.mp3', 'audio/ep-02.wav', '--subtitles', 'audio/ep-01.srt'],
      { cwd: root, probeAudio: NULL_AUDIO_PROBE },
    );
    expect(multiBadSub.exitCode).toBe(1);
    expect(multiBadSub.stderr).toContain('single audio');

    // 5. Reject unsupported extension and non-file/missing paths
    const txtPath = path.join(audioDir, 'notes.txt');
    fs.writeFileSync(txtPath, 'not audio', 'utf8');
    const badExt = await execCli(['add-audio', 'audio/notes.txt'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(badExt.exitCode).toBe(1);
    expect(badExt.stderr).toContain('Unsupported audio format');

    const dirRes = await execCli(['add-audio', 'audio'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(dirRes.exitCode).toBe(1);
    expect(dirRes.stderr).toContain('Audio file not found');
  });

  it('imports multi-audio manifest atomically, preserves human edits on re-import, and rolls back on missing file', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const mediaDir = path.join(root, 'podcast', 'tracks');
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, '01.mp3'), Buffer.from('a1'));
    fs.writeFileSync(path.join(mediaDir, '02.opus'), Buffer.from('a2'));

    const manifestPath = path.join(root, 'podcast', 'audio-manifest.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        audios: [
          {
            path: 'tracks/01.mp3',
            title: 'Track 01',
            durationMs: 14000,
            sampleRate: 48000,
            channels: 2,
            bitrate: 192000,
            segments: [
              { seqNo: 1, startMs: 0, endMs: 3500, speaker: 'Host', originalText: 'Intro line' },
              { seqNo: 2, startMs: 3600, endMs: 7000, speaker: 'Host', originalText: 'Body line' },
            ],
            markers: [
              { kind: 'chapter', label: 'Opening', timeMs: 0, createdBy: 'agent' },
            ],
          },
          {
            path: 'tracks/02.opus',
            title: 'Track 02',
            durationMs: 6500,
            sampleRate: 48000,
            channels: 1,
            segments: [
              { seqNo: 1, startMs: 500, endMs: 3000, originalText: 'Second track line' },
            ],
            markers: [
              { kind: 'highlight', label: 'Good pacing', timeMs: 1500 },
              { kind: 'issue', label: 'Check breath noise', timeMs: 2500 },
            ],
          },
        ],
      }),
      'utf8',
    );

    const importRes = await execCli(['import-audios', 'podcast/audio-manifest.json'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(importRes.exitCode).toBe(0);
    expect(importRes.stdout).toContain('Track 01 (00:14.000, 2 segments, 1 markers)');
    expect(importRes.stdout).toContain('Track 02 (00:06.500, 1 segments, 2 markers)');
    expect(importRes.stdout).toContain(
      'Imported 2 audio(s) from podcast/audio-manifest.json (3 segments, 3 markers total).',
    );

    // Simulate human reviewer edits, approval, and user marker before re-import
    let stableSegId = '';
    const wsEdit = openArsWorkspace(root);
    try {
      const t1 = wsEdit.repo.getTargetByRef('audio', 'podcast/tracks/01.mp3')!;
      const d1 = wsEdit.repo.getAudioData(t1.id)!;
      stableSegId = d1.segments[0]!.id;
      wsEdit.repo.updateVideoSegment(t1.id, stableSegId, {
        editedText: 'Edited intro line',
        approved: true,
      });
      wsEdit.repo.createVideoMarker(t1.id, {
        kind: 'issue',
        label: 'Human pin',
        timeMs: 4200,
        createdBy: 'user',
      });
    } finally {
      wsEdit.close();
    }

    // Re-import must be idempotent and preserve human edits, approval, and user markers
    const reimportRes = await execCli(['import-audios', 'podcast/audio-manifest.json'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(reimportRes.exitCode).toBe(0);
    expect(reimportRes.stdout).toContain('Updated audio target');

    const wsAfterReimport = openArsWorkspace(root);
    try {
      const t1 = wsAfterReimport.repo.getTargetByRef('audio', 'podcast/tracks/01.mp3')!;
      const d1 = wsAfterReimport.repo.getAudioData(t1.id)!;
      expect(d1.segments[0]!.id).toBe(stableSegId);
      expect(d1.segments[0]!.editedText).toBe('Edited intro line');
      expect(d1.segments[0]!.approved).toBe(true);
      expect(d1.markers.some((m) => m.label === 'Human pin' && m.createdBy === 'user')).toBe(true);
    } finally {
      wsAfterReimport.close();
    }

    // Atomic rollback: valid first entry + missing second entry must write neither
    const badManifestPath = path.join(root, 'podcast', 'bad-manifest.json');
    fs.writeFileSync(path.join(mediaDir, '03.m4a'), Buffer.from('a3'));
    fs.writeFileSync(
      badManifestPath,
      JSON.stringify({
        version: 1,
        audios: [
          { path: 'tracks/03.m4a', title: 'Track 03' },
          { path: 'tracks/missing.mp3', title: 'Missing' },
        ],
      }),
      'utf8',
    );
    const badImportRes = await execCli(
      ['import-audios', 'podcast/bad-manifest.json'],
      { cwd: root, probeAudio: NULL_AUDIO_PROBE },
    );
    expect(badImportRes.exitCode).toBe(1);
    expect(badImportRes.stderr).toContain('Audio file not found');

    const wsCheck = openArsWorkspace(root);
    try {
      expect(wsCheck.repo.listTargets('audio')).toHaveLength(2);
      expect(wsCheck.repo.getTargetByRef('audio', 'podcast/tracks/03.m4a')).toBeNull();
    } finally {
      wsCheck.close();
    }
  });

  it('exports audio point/region/transcript remarks + unapproved transcript diffs in pull, resolves remarks, and prints updated guide', async () => {
    const root = makeTempDir();
    await execCli(['init'], { cwd: root });

    const audioPath = path.join(root, 'deliverables', 'episode.mp3');
    fs.mkdirSync(path.dirname(audioPath), { recursive: true });
    fs.writeFileSync(audioPath, Buffer.from('mp3-content'));

    const manifestPath = path.join(root, 'audio-manifest.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        audios: [
          {
            path: 'deliverables/episode.mp3',
            title: 'Episode 01',
            durationMs: 45000,
            sampleRate: 48000,
            channels: 2,
            bitrate: 192000,
            segments: [
              {
                seqNo: 1,
                startMs: 1000,
                endMs: 4000,
                speaker: '主播',
                originalText: '原始音频文稿第一句',
              },
              {
                seqNo: 2,
                startMs: 4500,
                endMs: 8000,
                speaker: '主播',
                originalText: '原始音频文稿第二句',
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const imp = await execCli(['import-audios', 'audio-manifest.json'], {
      cwd: root,
      probeAudio: NULL_AUDIO_PROBE,
    });
    expect(imp.exitCode).toBe(0);

    const ws = openArsWorkspace(root);
    let refAttPath = '';
    try {
      const target = ws.repo.getTargetByRef('audio', 'deliverables/episode.mp3')!;
      const audioData = ws.repo.getAudioData(target.id)!;
      const seg1 = audioData.segments[0]!;
      const seg2 = audioData.segments[1]!;

      // Unapproved inline edit (should appear in pull)
      ws.repo.updateVideoSegment(target.id, seg1.id, {
        editedText: '修改后的音频文稿第一句',
        approved: false,
      });
      // Approved inline edit (should NOT appear in pull when includeApproved=false)
      ws.repo.updateVideoSegment(target.id, seg2.id, {
        editedText: '已批准的音频文稿第二句',
        approved: true,
      });

      // 1. audio-point remark with reference image
      const r1 = ws.repo.createRemark({
        targetId: target.id,
        category: 'bug',
        severity: 'blocker',
        routeOrRef: target.ref,
        anchor: {
          kind: 'audio-point',
          timeMs: 2500,
          segmentId: seg1.id,
          subtitleExcerpt: '原始音频文稿第一句',
        },
        content: 'Plosive pop on microphone at 2.5s',
      });
      const savedRef = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: makePngBytes(640, 360),
        mimeType: 'image/png',
        prefix: 'ref',
      });
      refAttPath = savedRef.absPath;
      ws.repo.addAttachment({
        remarkId: r1.id,
        kind: 'reference',
        filename: savedRef.filename,
        mimeType: savedRef.mimeType,
        width: savedRef.width,
        height: savedRef.height,
      });

      // 2. audio-region remark
      ws.repo.createRemark({
        targetId: target.id,
        category: 'motion',
        severity: 'normal',
        routeOrRef: target.ref,
        anchor: {
          kind: 'audio-region',
          startMs: 4500,
          endMs: 7500,
          segmentId: seg2.id,
          subtitleExcerpt: '原始音频文稿第二句',
        },
        content: 'Background music ducks too slowly in this 3s window',
      });

      // 3. audio-transcript remark
      ws.repo.createRemark({
        targetId: target.id,
        category: 'copy',
        severity: 'normal',
        routeOrRef: target.ref,
        anchor: {
          kind: 'audio-transcript',
          segmentId: seg1.id,
          startMs: seg1.startMs,
          endMs: seg1.endMs,
          originalText: seg1.originalText,
          editedText: '修改后的音频文稿第一句',
          selectedText: '第一句',
        },
        content: 'Re-synthesize TTS pronunciation for line 1',
      });
    } finally {
      ws.close();
    }

    // 1. Pull Markdown
    const pullMd = await execCli(['pull', '--status', 'open', '--format', 'md'], {
      cwd: root,
    });
    expect(pullMd.exitCode).toBe(0);
    expect(pullMd.stdout).toContain(`**Target Audio File**: \`${audioPath}\``);
    expect(pullMd.stdout).toContain('`audio-point`');
    expect(pullMd.stdout).toContain('00:02.500');
    expect(pullMd.stdout).toContain(refAttPath);
    expect(pullMd.stdout).toContain('`audio-region`');
    expect(pullMd.stdout).toContain('`00:04.500` – `00:07.500` (3s)');
    expect(pullMd.stdout).toContain('`audio-transcript`');
    expect(pullMd.stdout).toContain('## Transcript Edits (1)');
    expect(pullMd.stdout).toContain(`**Audio File**: \`${audioPath}\``);
    expect(pullMd.stdout).toContain('- Original: 原始音频文稿第一句');
    expect(pullMd.stdout).toContain('+ Edited: 修改后的音频文稿第一句');
    expect(pullMd.stdout).not.toContain('已批准的音频文稿第二句');

    // 2. Pull JSON
    const pullJson = await execCli(
      ['pull', '--status', 'open', '--format', 'json'],
      { cwd: root },
    );
    expect(pullJson.exitCode).toBe(0);
    const payload = ExportPayloadSchema.parse(JSON.parse(pullJson.stdout));
    expect(payload.count).toBe(3);
    expect(payload.transcriptDiffs).toHaveLength(1);
    expect(payload.transcriptDiffs![0]!.targetKind).toBe('audio');
    expect(payload.transcriptDiffs![0]!.audioAbsPath).toBe(audioPath);
    expect(payload.transcriptDiffs![0]!.editedText).toBe('修改后的音频文稿第一句');
    expect(payload.transcriptDiffs![0]!.approved).toBe(false);

    // 3. Resolve remarks
    const resolveRes = await execCli(
      [
        'resolve',
        '1',
        '2',
        '3',
        '--note',
        'Applied de-pop filter, tightened music ducking curve, and re-patched line 1 TTS',
      ],
      { cwd: root },
    );
    expect(resolveRes.exitCode).toBe(0);
    expect(resolveRes.stdout).toContain('Resolved #1, #2, #3');

    // 4. Guide & skill install include Audio workflow
    const guideRes = await execCli(['guide']);
    expect(guideRes.exitCode).toBe(0);
    expect(guideRes.stdout).toContain('add-audio');
    expect(guideRes.stdout).toContain('import-audios');
    expect(guideRes.stdout).toContain('audio-point');
    expect(guideRes.stdout).toContain('audio-region');
    expect(guideRes.stdout).toContain('audio-transcript');

    const tmpSkillsRoot = makeTempDir('ars-audio-skill-dest-');
    const installRes = await execCli([
      'skill',
      'install',
      '--dir',
      tmpSkillsRoot,
    ]);
    expect(installRes.exitCode).toBe(0);
    const installedSkill = fs.readFileSync(
      path.join(tmpSkillsRoot, 'ars', 'SKILL.md'),
      'utf8',
    );
    expect(installedSkill).toContain('Audio Annotation Workflow');
    expect(installedSkill).toContain('ars add-audio');
    expect(installedSkill).toContain('ars import-audios');
    expect(installedSkill).toContain('audio-region');
  });
});

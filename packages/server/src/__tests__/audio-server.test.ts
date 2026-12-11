import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AudioDataResponseSchema,
  ExportPayloadSchema,
  RemarkResponseSchema,
  TargetListResponseSchema,
  initArsWorkspace,
  type RunningArsServer,
} from '@ars/core';
import { startArsServer } from '../index.js';

const cleanupTasks: Array<() => Promise<void> | void> = [];

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ars-audio-server-test-'));
  initArsWorkspace({
    workspaceRoot: dir,
    keepTracked: true,
  });
  cleanupTasks.push(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

async function bootServer(workspaceRoot: string): Promise<RunningArsServer> {
  const running = await startArsServer({
    workspaceRoot,
    port: 0,
    proxyPort: 0,
  });
  cleanupTasks.push(() => running.close());
  return running;
}

function createSyntheticAudioFile(
  dir: string,
  filename: string,
  sizeBytes = 4096,
): { absPath: string; bytes: Buffer } {
  const bytes = Buffer.alloc(sizeBytes);
  for (let i = 0; i < sizeBytes; i += 1) {
    bytes[i] = (i * 7 + 13) % 251;
  }
  const absPath = path.join(dir, filename);
  fs.writeFileSync(absPath, bytes);
  return { absPath, bytes };
}

afterEach(async () => {
  while (cleanupTasks.length > 0) {
    const task = cleanupTasks.pop();
    if (task) {
      await task();
    }
  }
});

describe('@ars/server audio streaming & REST endpoints', () => {
  it('streams audio with 200, HEAD, 206 Range slices, 416 invalid ranges, MIME mapping, and 404 guards', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    const { absPath: mp3Path, bytes: mp3Bytes } = createSyntheticAudioFile(
      root,
      'podcast-ep01.mp3',
      4096,
    );

    // Register audio target via POST /api/targets/audio
    const upsertRes = await fetch(`${server.serverUrl}/api/targets/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Podcast Ep 01',
        ref: 'podcast-ep01.mp3',
        meta: {
          kind: 'audio',
          absPath: mp3Path,
          mimeType: 'audio/mpeg',
          durationMs: 18500,
          sampleRate: 48000,
          channels: 2,
          bitrate: 192000,
          sizeBytes: mp3Bytes.byteLength,
        },
      }),
    });
    expect(upsertRes.status).toBe(201);
    const upsertJson = (await upsertRes.json()) as {
      target: { id: string; kind: string };
      audioData: unknown;
    };
    const targetId = upsertJson.target.id;
    expect(upsertJson.target.kind).toBe('audio');
    AudioDataResponseSchema.parse(upsertJson.audioData);

    // 1. Full 200 OK stream without Range header
    const fullRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
    );
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
    expect(fullRes.headers.get('content-type')).toBe('audio/mpeg');
    expect(fullRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(fullRes.headers.get('content-length')).toBe(
      String(mp3Bytes.byteLength),
    );
    expect(Buffer.from(await fullRes.arrayBuffer())).toEqual(mp3Bytes);

    // 2. HEAD request (200 without Range, 206 with Range)
    const headRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      { method: 'HEAD' },
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('accept-ranges')).toBe('bytes');
    expect(headRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(headRes.headers.get('content-length')).toBe(
      String(mp3Bytes.byteLength),
    );
    expect((await headRes.arrayBuffer()).byteLength).toBe(0);

    const headRangeRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      {
        method: 'HEAD',
        headers: { Range: 'bytes=0-1023' },
      },
    );
    expect(headRangeRes.status).toBe(206);
    expect(headRangeRes.headers.get('content-range')).toBe(
      `bytes 0-1023/${mp3Bytes.byteLength}`,
    );
    expect(headRangeRes.headers.get('content-length')).toBe('1024');
    expect((await headRangeRes.arrayBuffer()).byteLength).toBe(0);

    // 3. Partial slice Range: bytes=0-1023
    const partialRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      { headers: { Range: 'bytes=0-1023' } },
    );
    expect(partialRes.status).toBe(206);
    expect(partialRes.headers.get('content-range')).toBe(
      `bytes 0-1023/${mp3Bytes.byteLength}`,
    );
    expect(partialRes.headers.get('content-length')).toBe('1024');
    expect(partialRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await partialRes.arrayBuffer())).toEqual(
      mp3Bytes.subarray(0, 1024),
    );

    // 4. Open-ended Range: bytes=1024-
    const openEndRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      { headers: { Range: 'bytes=1024-' } },
    );
    expect(openEndRes.status).toBe(206);
    expect(openEndRes.headers.get('content-range')).toBe(
      `bytes 1024-4095/${mp3Bytes.byteLength}`,
    );
    expect(openEndRes.headers.get('content-length')).toBe('3072');
    expect(Buffer.from(await openEndRes.arrayBuffer())).toEqual(
      mp3Bytes.subarray(1024),
    );

    // 5. Suffix Range: bytes=-500
    const suffixRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      { headers: { Range: 'bytes=-500' } },
    );
    expect(suffixRes.status).toBe(206);
    expect(suffixRes.headers.get('content-range')).toBe(
      `bytes 3596-4095/${mp3Bytes.byteLength}`,
    );
    expect(suffixRes.headers.get('content-length')).toBe('500');
    expect(Buffer.from(await suffixRes.arrayBuffer())).toEqual(
      mp3Bytes.subarray(mp3Bytes.byteLength - 500),
    );

    // 6. Clamped upper Range: bytes=3900-99999
    const clampedRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
      { headers: { Range: 'bytes=3900-99999' } },
    );
    expect(clampedRes.status).toBe(206);
    expect(clampedRes.headers.get('content-range')).toBe(
      `bytes 3900-4095/${mp3Bytes.byteLength}`,
    );
    expect(Buffer.from(await clampedRes.arrayBuffer())).toEqual(
      mp3Bytes.subarray(3900),
    );

    // 7. Invalid ranges -> 416 Range Not Satisfiable
    for (const badRange of [
      'bytes=4096-',
      'bytes=9999-10050',
      'bytes=500-100',
      'bytes=-0',
      'bytes=abc-def',
      'bytes=-',
    ]) {
      const badRes = await fetch(
        `${server.serverUrl}/api/targets/${targetId}/audio`,
        { headers: { Range: badRange } },
      );
      expect(badRes.status).toBe(416);
      expect(badRes.headers.get('content-range')).toBe(
        `bytes */${mp3Bytes.byteLength}`,
      );
    }

    // 8. Query parameters cannot hijack file resolution
    const traversalQueryRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio?path=/etc/passwd&file=../../secret`,
      { headers: { Range: 'bytes=0-15' } },
    );
    expect(traversalQueryRes.status).toBe(206);
    expect(Buffer.from(await traversalQueryRes.arrayBuffer())).toEqual(
      mp3Bytes.subarray(0, 16),
    );

    // 9. Canonical MIME types for all 8 supported audio extensions
    const extCases: Array<[string, string]> = [
      ['track.mp3', 'audio/mpeg'],
      ['track.wav', 'audio/wav'],
      ['track.m4a', 'audio/mp4'],
      ['track.aac', 'audio/aac'],
      ['track.ogg', 'audio/ogg'],
      ['track.flac', 'audio/flac'],
      ['track.opus', 'audio/opus'],
      ['track.webm', 'audio/webm'],
    ];
    for (const [filename, expectedMime] of extCases) {
      const created = createSyntheticAudioFile(root, filename, 256);
      const res = await fetch(`${server.serverUrl}/api/targets/audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: filename,
          ref: filename,
          meta: { kind: 'audio', absPath: created.absPath },
        }),
      });
      expect(res.status).toBe(201);
      const { target } = (await res.json()) as { target: { id: string } };
      const streamRes = await fetch(
        `${server.serverUrl}/api/targets/${target.id}/audio`,
        { method: 'HEAD' },
      );
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get('content-type')).toBe(expectedMime);
    }

    // 10. 404 on missing target, non-audio target (web & video), directory path, and missing file on disk
    const missingRes = await fetch(
      `${server.serverUrl}/api/targets/does-not-exist/audio`,
    );
    expect(missingRes.status).toBe(404);
    expect(
      ((await missingRes.json()) as { error: { code: string } }).error.code,
    ).toBe('NOT_FOUND');

    const videoFile = createSyntheticAudioFile(root, 'video.mp4', 128);
    const videoRes = await fetch(`${server.serverUrl}/api/targets/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Video Target',
        ref: 'video.mp4',
        meta: { kind: 'video', absPath: videoFile.absPath },
      }),
    });
    const { target: videoTarget } = (await videoRes.json()) as {
      target: { id: string };
    };
    const videoAsAudioRes = await fetch(
      `${server.serverUrl}/api/targets/${videoTarget.id}/audio`,
    );
    expect(videoAsAudioRes.status).toBe(404);

    const webRes = await fetch(`${server.serverUrl}/api/targets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'web',
        title: 'Web App',
        ref: 'http://localhost:3000',
        meta: { kind: 'web', baseUrl: 'http://localhost:3000' },
      }),
    });
    const { target: webTarget } = (await webRes.json()) as {
      target: { id: string };
    };
    expect(
      (await fetch(`${server.serverUrl}/api/targets/${webTarget.id}/audio`))
        .status,
    ).toBe(404);

    // Directory registered as absPath -> 404 (not a regular file)
    const dirPath = path.join(root, 'audio-dir');
    fs.mkdirSync(dirPath);
    const dirTargetRes = await fetch(`${server.serverUrl}/api/targets/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Dir Target',
        ref: 'audio-dir',
        meta: { kind: 'audio', absPath: dirPath },
      }),
    });
    expect(dirTargetRes.status).toBe(201);
    const { target: dirTarget } = (await dirTargetRes.json()) as {
      target: { id: string };
    };
    expect(
      (await fetch(`${server.serverUrl}/api/targets/${dirTarget.id}/audio`))
        .status,
    ).toBe(404);

    // Delete backing file on disk -> clean 404
    fs.unlinkSync(mp3Path);
    const deletedFileRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/audio`,
    );
    expect(deletedFileRes.status).toBe(404);
  });

  it('supports audio-data CRUD, segment edit/undo/approve/approve-all, markers, and /api/export transcript diffs', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    const { absPath: audioAbsPath, bytes } = createSyntheticAudioFile(
      root,
      'interview-clip.wav',
      2048,
    );

    // 1. Upsert audio target with segments & AI marker
    const upsertRes = await fetch(`${server.serverUrl}/api/targets/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '嘉宾访谈片段 01',
        ref: 'interview-clip.wav',
        meta: {
          kind: 'audio',
          absPath: audioAbsPath,
          mimeType: 'audio/wav',
          durationMs: 15000,
          sampleRate: 48000,
          channels: 2,
          bitrate: 1536000,
          sizeBytes: bytes.byteLength,
        },
        segments: [
          {
            id: 'aseg-1',
            seqNo: 1,
            startMs: 0,
            endMs: 5000,
            speaker: '主持人',
            originalText: '欢迎收听本期 AI 工程播客。',
          },
          {
            id: 'aseg-2',
            seqNo: 2,
            startMs: 5000,
            endMs: 10000,
            speaker: '嘉宾',
            originalText: '今天我们聊聊语音合成的音色一致性。',
          },
          {
            id: 'aseg-3',
            seqNo: 3,
            startMs: 10000,
            endMs: 15000,
            originalText: '先从停顿切片讲起。',
          },
        ],
        markers: [
          {
            id: 'amk-ai-1',
            kind: 'highlight',
            label: '口误候选',
            summary: '第 6 秒处疑似换气声偏大',
            timeMs: 6000,
            createdBy: 'agent',
          },
        ],
      }),
    });
    expect(upsertRes.status).toBe(201);
    const { target } = (await upsertRes.json()) as { target: { id: string } };

    // GET /api/targets?kind=audio lists it
    const listAudioTargetsRes = await fetch(
      `${server.serverUrl}/api/targets?kind=audio`,
    );
    expect(listAudioTargetsRes.status).toBe(200);
    const listedTargets = TargetListResponseSchema.parse(
      await listAudioTargetsRes.json(),
    ).targets;
    expect(listedTargets).toHaveLength(1);
    expect(listedTargets[0]!.id).toBe(target.id);

    // 2. GET /api/targets/:id/audio-data
    const audioDataRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/audio-data`,
    );
    expect(audioDataRes.status).toBe(200);
    const audioData = AudioDataResponseSchema.parse(await audioDataRes.json());
    expect(audioData.segments).toHaveLength(3);
    expect(audioData.markers).toHaveLength(1);
    expect(audioData.stats).toEqual({
      total: 3,
      approved: 0,
      edited: 0,
      unapprovedEdited: 0,
    });

    // Missing or non-audio target -> 404 on /audio-data
    expect(
      (await fetch(`${server.serverUrl}/api/targets/missing/audio-data`)).status,
    ).toBe(404);

    const videoFile = createSyntheticAudioFile(root, 'clip.mp4', 128);
    const videoTargetRes = await fetch(`${server.serverUrl}/api/targets/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Clip',
        ref: 'clip.mp4',
        meta: { kind: 'video', absPath: videoFile.absPath },
      }),
    });
    const { target: videoTarget } = (await videoTargetRes.json()) as {
      target: { id: string };
    };
    expect(
      (
        await fetch(
          `${server.serverUrl}/api/targets/${videoTarget.id}/audio-data`,
        )
      ).status,
    ).toBe(404);

    // 3. Edit segment, undo edit, edit + approve, edit without approve on audio target
    const editSeg1Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/aseg-1`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editedText: '欢迎收听本期的 AI 工程播客。',
          approved: true,
        }),
      },
    );
    expect(editSeg1Res.status).toBe(200);
    const editSeg1Json = (await editSeg1Res.json()) as {
      segment: { editedText: string | null; approved: boolean };
      stats: {
        total: number;
        approved: number;
        edited: number;
        unapprovedEdited: number;
      };
    };
    expect(editSeg1Json.segment.editedText).toBe('欢迎收听本期的 AI 工程播客。');
    expect(editSeg1Json.segment.approved).toBe(true);
    expect(editSeg1Json.stats).toEqual({
      total: 3,
      approved: 1,
      edited: 1,
      unapprovedEdited: 0,
    });

    // Edit aseg-3 then undo via editedText: null
    await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/aseg-3`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editedText: '临时改动' }),
      },
    );
    const undoSeg3Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/aseg-3`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editedText: null }),
      },
    );
    expect(undoSeg3Res.status).toBe(200);
    const undoSeg3Json = (await undoSeg3Res.json()) as {
      segment: { editedText: string | null };
      stats: { edited: number };
    };
    expect(undoSeg3Json.segment.editedText).toBeNull();
    expect(undoSeg3Json.stats.edited).toBe(1);

    // Non-existent segment -> 404
    const missingSegRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/no-such-seg`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      },
    );
    expect(missingSegRes.status).toBe(404);

    // 4. Approve-all toggle on audio target
    const approveAllRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/approve-all`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      },
    );
    expect(approveAllRes.status).toBe(200);
    expect(await approveAllRes.json()).toEqual({
      updatedCount: 3,
      stats: { total: 3, approved: 3, edited: 1, unapprovedEdited: 0 },
    });

    // Edit aseg-2 without approving so it becomes an unapproved diff
    const editSeg2Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/aseg-2`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editedText: '今天我们聊聊语音合成里的音色一致性。',
          approved: false,
        }),
      },
    );
    expect(editSeg2Res.status).toBe(200);
    expect(
      (
        (await editSeg2Res.json()) as {
          stats: { unapprovedEdited: number };
        }
      ).stats.unapprovedEdited,
    ).toBe(1);

    // 5. Create & delete marker on audio target
    const createMarkerRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/markers`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'issue',
          label: '底噪偏高',
          summary: '建议降噪处理 3dB',
          timeMs: 11250,
        }),
      },
    );
    expect(createMarkerRes.status).toBe(201);
    const { marker } = (await createMarkerRes.json()) as {
      marker: { id: string; frame: number | null; createdBy: string };
    };
    expect(marker.frame).toBeNull();
    expect(marker.createdBy).toBe('user');

    const delMarkerRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/markers/${marker.id}`,
      { method: 'DELETE' },
    );
    expect(delMarkerRes.status).toBe(200);
    expect(await delMarkerRes.json()).toEqual({ deleted: true });

    const delMissingMarkerRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/markers/${marker.id}`,
      { method: 'DELETE' },
    );
    expect(delMissingMarkerRes.status).toBe(404);

    // 6. Create audio remarks (point, region, transcript) + verify /api/export includes remarks + unapproved transcriptDiffs only
    const pointRemarkRes = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: target.id,
        category: 'other',
        severity: 'blocker',
        routeOrRef: 'interview-clip.wav',
        anchor: {
          kind: 'audio-point',
          timeMs: 6000,
          segmentId: 'aseg-2',
          subtitleExcerpt: '今天我们聊聊语音合成的音色一致性。',
        },
        content: '此处换气声太重，需要剪掉。',
      }),
    });
    expect(pointRemarkRes.status).toBe(201);
    RemarkResponseSchema.parse(await pointRemarkRes.json());

    const regionRemarkRes = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: target.id,
        category: 'copy',
        severity: 'normal',
        routeOrRef: 'interview-clip.wav',
        anchor: {
          kind: 'audio-region',
          startMs: 10000,
          endMs: 12500,
          segmentId: 'aseg-3',
          subtitleExcerpt: '先从停顿切片讲起。',
        },
        content: '语速偏快，建议略微拉长停顿。',
      }),
    });
    expect(regionRemarkRes.status).toBe(201);
    RemarkResponseSchema.parse(await regionRemarkRes.json());

    const transcriptRemarkRes = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: target.id,
        category: 'copy',
        severity: 'nit',
        routeOrRef: 'interview-clip.wav',
        anchor: {
          kind: 'audio-transcript',
          segmentId: 'aseg-2',
          startMs: 5000,
          endMs: 10000,
          originalText: '今天我们聊聊语音合成的音色一致性。',
          editedText: '今天我们聊聊语音合成里的音色一致性。',
        },
        content: '确认改字是否符合口播语气。',
      }),
    });
    expect(transcriptRemarkRes.status).toBe(201);
    RemarkResponseSchema.parse(await transcriptRemarkRes.json());

    // Markdown export carries audio remarks + unapproved aseg-2 diff, and excludes approved aseg-1 diff
    const exportMdRes = await fetch(
      `${server.serverUrl}/api/export?format=md&status=open&targetId=${target.id}`,
    );
    expect(exportMdRes.status).toBe(200);
    const mdText = await exportMdRes.text();
    expect(mdText).toContain('# ARS Remarks Export (3)');
    expect(mdText).toContain(`- **Target Audio File**: \`${audioAbsPath}\``);
    expect(mdText).toContain('`audio-point`');
    expect(mdText).toContain('`audio-region`');
    expect(mdText).toContain('`audio-transcript`');
    expect(mdText).toContain('## Transcript Edits (1)');
    expect(mdText).toContain(`- **Audio File**: \`${audioAbsPath}\``);
    expect(mdText).toContain(
      '+ Edited: 今天我们聊聊语音合成里的音色一致性。',
    );
    expect(mdText).not.toContain('欢迎收听本期的 AI 工程播客。');

    // JSON export carries transcriptDiffs
    const exportJsonRes = await fetch(
      `${server.serverUrl}/api/export?format=json&status=open&targetId=${target.id}`,
    );
    expect(exportJsonRes.status).toBe(200);
    const jsonPayload = ExportPayloadSchema.parse(await exportJsonRes.json());
    expect(jsonPayload.remarks).toHaveLength(3);
    expect(jsonPayload.transcriptDiffs).toHaveLength(1);
    expect(jsonPayload.transcriptDiffs![0]!.segmentId).toBe('aseg-2');
    expect(jsonPayload.transcriptDiffs![0]!.targetKind).toBe('audio');
    expect(jsonPayload.transcriptDiffs![0]!.audioAbsPath).toBe(audioAbsPath);

    // Raw JSON export carries transcriptDiffs
    const exportRawRes = await fetch(
      `${server.serverUrl}/api/export?format=json&raw=1&targetId=${target.id}`,
    );
    expect(exportRawRes.status).toBe(200);
    const rawPayload = ExportPayloadSchema.parse(
      JSON.parse(await exportRawRes.text()),
    );
    expect(rawPayload.transcriptDiffs).toHaveLength(1);

    // 7. Security guard still protects audio write endpoints
    const evilOriginRes = await fetch(`${server.serverUrl}/api/targets/audio`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Evil',
        ref: 'evil.wav',
        meta: { kind: 'audio', absPath: audioAbsPath },
      }),
    });
    expect(evilOriginRes.status).toBe(403);

    const badContentTypeRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/markers`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'not json',
      },
    );
    expect(badContentTypeRes.status).toBe(415);
  });
});

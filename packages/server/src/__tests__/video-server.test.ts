import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExportPayloadSchema,
  RemarkResponseSchema,
  TargetListResponseSchema,
  VideoDataResponseSchema,
  initArsWorkspace,
  type RunningArsServer,
} from '@ars/core';
import { startArsServer } from '../index.js';

const cleanupTasks: Array<() => Promise<void> | void> = [];

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ars-video-server-test-'));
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

function createSyntheticVideoFile(
  dir: string,
  filename: string,
  sizeBytes = 4096,
): { absPath: string; bytes: Buffer } {
  const bytes = Buffer.alloc(sizeBytes);
  for (let i = 0; i < sizeBytes; i += 1) {
    bytes[i] = i % 251;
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

describe('@ars/server video streaming & REST endpoints', () => {
  it('streams video with 200, HEAD, 206 Range slices, 416 invalid ranges, MIME mapping, and 404 guards', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    const { absPath: mp4Path, bytes: mp4Bytes } = createSyntheticVideoFile(
      root,
      'lesson-01.mp4',
      4096,
    );

    // Register video target via POST /api/targets/video
    const upsertRes = await fetch(`${server.serverUrl}/api/targets/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Lesson 01',
        ref: 'lesson-01.mp4',
        meta: {
          kind: 'video',
          absPath: mp4Path,
          mimeType: 'video/mp4',
          durationMs: 12000,
          fps: 30,
          width: 1920,
          height: 1080,
          sizeBytes: mp4Bytes.byteLength,
        },
      }),
    });
    expect(upsertRes.status).toBe(201);
    const upsertJson = (await upsertRes.json()) as {
      target: { id: string };
      videoData: unknown;
    };
    const targetId = upsertJson.target.id;
    VideoDataResponseSchema.parse(upsertJson.videoData);

    // 1. Full 200 OK stream without Range header
    const fullRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
    );
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
    expect(fullRes.headers.get('content-type')).toBe('video/mp4');
    expect(fullRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(fullRes.headers.get('content-length')).toBe(
      String(mp4Bytes.byteLength),
    );
    const fullBody = Buffer.from(await fullRes.arrayBuffer());
    expect(fullBody).toEqual(mp4Bytes);

    // 2. HEAD request (200 without Range, 206 with Range)
    const headRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      { method: 'HEAD' },
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('accept-ranges')).toBe('bytes');
    expect(headRes.headers.get('content-length')).toBe(
      String(mp4Bytes.byteLength),
    );
    expect((await headRes.arrayBuffer()).byteLength).toBe(0);

    const headRangeRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      {
        method: 'HEAD',
        headers: { Range: 'bytes=0-1023' },
      },
    );
    expect(headRangeRes.status).toBe(206);
    expect(headRangeRes.headers.get('content-range')).toBe(
      `bytes 0-1023/${mp4Bytes.byteLength}`,
    );
    expect(headRangeRes.headers.get('content-length')).toBe('1024');
    expect((await headRangeRes.arrayBuffer()).byteLength).toBe(0);

    // 3. Partial slice Range: bytes=0-1023
    const partialRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      { headers: { Range: 'bytes=0-1023' } },
    );
    expect(partialRes.status).toBe(206);
    expect(partialRes.headers.get('content-range')).toBe(
      `bytes 0-1023/${mp4Bytes.byteLength}`,
    );
    expect(partialRes.headers.get('content-length')).toBe('1024');
    expect(partialRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await partialRes.arrayBuffer())).toEqual(
      mp4Bytes.subarray(0, 1024),
    );

    // 4. Open-ended Range: bytes=1024-
    const openEndRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      { headers: { Range: 'bytes=1024-' } },
    );
    expect(openEndRes.status).toBe(206);
    expect(openEndRes.headers.get('content-range')).toBe(
      `bytes 1024-4095/${mp4Bytes.byteLength}`,
    );
    expect(openEndRes.headers.get('content-length')).toBe('3072');
    expect(Buffer.from(await openEndRes.arrayBuffer())).toEqual(
      mp4Bytes.subarray(1024),
    );

    // 5. Suffix Range: bytes=-500
    const suffixRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      { headers: { Range: 'bytes=-500' } },
    );
    expect(suffixRes.status).toBe(206);
    expect(suffixRes.headers.get('content-range')).toBe(
      `bytes 3596-4095/${mp4Bytes.byteLength}`,
    );
    expect(suffixRes.headers.get('content-length')).toBe('500');
    expect(Buffer.from(await suffixRes.arrayBuffer())).toEqual(
      mp4Bytes.subarray(mp4Bytes.byteLength - 500),
    );

    // 6. Clamped upper Range: bytes=3900-99999
    const clampedRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
      { headers: { Range: 'bytes=3900-99999' } },
    );
    expect(clampedRes.status).toBe(206);
    expect(clampedRes.headers.get('content-range')).toBe(
      `bytes 3900-4095/${mp4Bytes.byteLength}`,
    );
    expect(Buffer.from(await clampedRes.arrayBuffer())).toEqual(
      mp4Bytes.subarray(3900),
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
        `${server.serverUrl}/api/targets/${targetId}/video`,
        { headers: { Range: badRange } },
      );
      expect(badRes.status).toBe(416);
      expect(badRes.headers.get('content-range')).toBe(
        `bytes */${mp4Bytes.byteLength}`,
      );
    }

    // 8. Query parameters cannot hijack file resolution
    const traversalQueryRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video?path=/etc/passwd&file=../../secret`,
      { headers: { Range: 'bytes=0-15' } },
    );
    expect(traversalQueryRes.status).toBe(206);
    expect(Buffer.from(await traversalQueryRes.arrayBuffer())).toEqual(
      mp4Bytes.subarray(0, 16),
    );

    // 9. MIME types for .webm, .mov, .m4v, .mkv
    const extCases: Array<[string, string]> = [
      ['clip.webm', 'video/webm'],
      ['clip.mov', 'video/quicktime'],
      ['clip.m4v', 'video/mp4'],
      ['clip.mkv', 'video/x-matroska'],
    ];
    for (const [filename, expectedMime] of extCases) {
      const created = createSyntheticVideoFile(root, filename, 256);
      const res = await fetch(`${server.serverUrl}/api/targets/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: filename,
          ref: filename,
          meta: { kind: 'video', absPath: created.absPath },
        }),
      });
      expect(res.status).toBe(201);
      const { target } = (await res.json()) as { target: { id: string } };
      const streamRes = await fetch(
        `${server.serverUrl}/api/targets/${target.id}/video`,
        { method: 'HEAD' },
      );
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get('content-type')).toBe(expectedMime);
    }

    // 10. 404 on missing target, non-video target, and missing file on disk
    const missingRes = await fetch(
      `${server.serverUrl}/api/targets/does-not-exist/video`,
    );
    expect(missingRes.status).toBe(404);
    expect(((await missingRes.json()) as { error: { code: string } }).error.code).toBe(
      'NOT_FOUND',
    );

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
    const nonVideoStreamRes = await fetch(
      `${server.serverUrl}/api/targets/${webTarget.id}/video`,
    );
    expect(nonVideoStreamRes.status).toBe(404);

    // Delete backing file on disk -> clean 404
    fs.unlinkSync(mp4Path);
    const deletedFileRes = await fetch(
      `${server.serverUrl}/api/targets/${targetId}/video`,
    );
    expect(deletedFileRes.status).toBe(404);
  });

  it('supports video-data CRUD, segment edit/undo/approve/approve-all, markers, and /api/export transcript diffs', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    const { absPath: videoAbsPath, bytes } = createSyntheticVideoFile(
      root,
      '01-what-is-geo-v2-clean.mp4',
      1024,
    );

    // 1. Upsert video target with segments & AI marker
    const upsertRes = await fetch(`${server.serverUrl}/api/targets/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '第 1 课：什么是 GEO',
        ref: '01-what-is-geo-v2-clean.mp4',
        meta: {
          kind: 'video',
          absPath: videoAbsPath,
          mimeType: 'video/mp4',
          durationMs: 12000,
          fps: 30,
          width: 1920,
          height: 1080,
          sizeBytes: bytes.byteLength,
        },
        segments: [
          {
            id: 'seg-1',
            seqNo: 1,
            startMs: 0,
            endMs: 4000,
            speaker: '讲师',
            originalText: '大家好，今天讲什么是 GEO。',
          },
          {
            id: 'seg-2',
            seqNo: 2,
            startMs: 4000,
            endMs: 8000,
            speaker: '讲师',
            originalText: '传统 SEO 关注搜索排名，而 GEO 关注 AI 引用。',
          },
          {
            id: 'seg-3',
            seqNo: 3,
            startMs: 8000,
            endMs: 12000,
            originalText: '最后看一个实际案例。',
          },
        ],
        markers: [
          {
            id: 'mk-ai-1',
            kind: 'highlight',
            label: '核心公式',
            summary: '首次出现 GEO 三要素图解',
            timeMs: 4500,
            xPct: 50,
            yPct: 40,
            createdBy: 'agent',
          },
        ],
      }),
    });
    expect(upsertRes.status).toBe(201);
    const { target } = (await upsertRes.json()) as { target: { id: string } };

    // GET /api/targets?kind=video lists it
    const listVideoTargetsRes = await fetch(
      `${server.serverUrl}/api/targets?kind=video`,
    );
    expect(listVideoTargetsRes.status).toBe(200);
    const listedTargets = TargetListResponseSchema.parse(
      await listVideoTargetsRes.json(),
    ).targets;
    expect(listedTargets).toHaveLength(1);
    expect(listedTargets[0]!.id).toBe(target.id);

    // 2. GET /api/targets/:id/video-data
    const videoDataRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/video-data`,
    );
    expect(videoDataRes.status).toBe(200);
    const videoData = VideoDataResponseSchema.parse(await videoDataRes.json());
    expect(videoData.segments).toHaveLength(3);
    expect(videoData.markers).toHaveLength(1);
    expect(videoData.stats).toEqual({
      total: 3,
      approved: 0,
      edited: 0,
      unapprovedEdited: 0,
    });

    // Missing or non-video target -> 404
    expect(
      (await fetch(`${server.serverUrl}/api/targets/missing/video-data`)).status,
    ).toBe(404);

    // 3. Edit segment, undo edit, edit + approve, edit without approve
    const editSeg1Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/seg-1`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editedText: '大家好，今天我们来聊聊什么是 GEO。',
          approved: true,
        }),
      },
    );
    expect(editSeg1Res.status).toBe(200);
    const editSeg1Json = (await editSeg1Res.json()) as {
      segment: { editedText: string | null; approved: boolean };
      stats: { total: number; approved: number; edited: number; unapprovedEdited: number };
    };
    expect(editSeg1Json.segment.editedText).toBe(
      '大家好，今天我们来聊聊什么是 GEO。',
    );
    expect(editSeg1Json.segment.approved).toBe(true);
    expect(editSeg1Json.stats).toEqual({
      total: 3,
      approved: 1,
      edited: 1,
      unapprovedEdited: 0,
    });

    // Edit seg-3 then undo via editedText: null
    await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/seg-3`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editedText: '临时改动' }),
      },
    );
    const undoSeg3Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/seg-3`,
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

    // 4. Approve-all toggle on and off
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

    // Edit seg-2 without approving so it becomes an unapproved diff
    const editSeg2Res = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/segments/seg-2`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editedText: '传统 SEO 关注网页排名，而 GEO 关注大模型答案引用。',
          approved: false,
        }),
      },
    );
    expect(editSeg2Res.status).toBe(200);
    expect(((await editSeg2Res.json()) as { stats: { unapprovedEdited: number } }).stats.unapprovedEdited).toBe(1);

    // 5. Create & delete video marker
    const createMarkerRes = await fetch(
      `${server.serverUrl}/api/targets/${target.id}/markers`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'question',
          label: '这里转场太快',
          summary: '建议多留 0.5 秒停顿',
          timeMs: 9000,
          xPct: 30,
          yPct: 70,
        }),
      },
    );
    expect(createMarkerRes.status).toBe(201);
    const { marker } = (await createMarkerRes.json()) as {
      marker: { id: string; frame: number | null; createdBy: string };
    };
    expect(marker.frame).toBe(270);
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

    // 6. Create video remark + verify /api/export includes remark + unapproved transcriptDiffs only
    const createRemarkRes = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: target.id,
        category: 'visual',
        severity: 'blocker',
        routeOrRef: '01-what-is-geo-v2-clean.mp4',
        anchor: {
          kind: 'video-point',
          timeMs: 4500,
          frame: 135,
          xPct: 50,
          yPct: 40,
          videoWidth: 1920,
          videoHeight: 1080,
          segmentId: 'seg-2',
          subtitleExcerpt: '传统 SEO 关注搜索排名',
        },
        content: '标题字号偏小，建议放大 20%。',
      }),
    });
    expect(createRemarkRes.status).toBe(201);
    RemarkResponseSchema.parse(await createRemarkRes.json());

    // Markdown export carries remark + unapproved seg-2 diff, and excludes approved seg-1 diff
    const exportMdRes = await fetch(
      `${server.serverUrl}/api/export?format=md&status=open&targetId=${target.id}`,
    );
    expect(exportMdRes.status).toBe(200);
    const mdText = await exportMdRes.text();
    expect(mdText).toContain('# ARS Remarks Export (1)');
    expect(mdText).toContain(`- **Target Video File**: \`${videoAbsPath}\``);
    expect(mdText).toContain('`video-point`');
    expect(mdText).toContain('## Transcript Edits (1)');
    expect(mdText).toContain(
      '+ Edited: 传统 SEO 关注网页排名，而 GEO 关注大模型答案引用。',
    );
    expect(mdText).not.toContain('今天我们来聊聊什么是 GEO。');

    // JSON export carries transcriptDiffs
    const exportJsonRes = await fetch(
      `${server.serverUrl}/api/export?format=json&status=open&targetId=${target.id}`,
    );
    expect(exportJsonRes.status).toBe(200);
    const jsonPayload = ExportPayloadSchema.parse(await exportJsonRes.json());
    expect(jsonPayload.remarks).toHaveLength(1);
    expect(jsonPayload.transcriptDiffs).toHaveLength(1);
    expect(jsonPayload.transcriptDiffs![0]!.segmentId).toBe('seg-2');

    // Raw JSON export carries transcriptDiffs
    const exportRawRes = await fetch(
      `${server.serverUrl}/api/export?format=json&raw=1&targetId=${target.id}`,
    );
    expect(exportRawRes.status).toBe(200);
    const rawPayload = ExportPayloadSchema.parse(
      JSON.parse(await exportRawRes.text()),
    );
    expect(rawPayload.transcriptDiffs).toHaveLength(1);

    // 7. Security guard still protects new video write endpoints
    const evilOriginRes = await fetch(`${server.serverUrl}/api/targets/video`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Evil',
        ref: 'evil.mp4',
        meta: { kind: 'video', absPath: videoAbsPath },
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

import {
  ApiErrorResponseSchema,
  type ApproveAllSegmentsRequest,
  type AttachmentResponse,
  type AudioDataResponse,
  type CreateRemarkRequest,
  type CreateVideoMarkerRequest,
  type ExportPayload,
  type HealthResponse,
  type RemarkListResponse,
  type RemarkResponse,
  type RemarkStatusFilter,
  type TargetListResponse,
  type TargetRecord,
  type TargetResponse,
  type UpdateRemarkRequest,
  type UpdateVideoSegmentRequest,
  type UpsertAudioTargetRequest,
  type UpsertVideoTargetRequest,
  type VideoDataResponse,
  type VideoMarkerRecord,
  type VideoSegmentRecord,
  type VideoSegmentStats,
} from '@ars/core/types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = `请求失败 (${response.status})`;
    try {
      const json: unknown = await response.json();
      const parsed = ApiErrorResponseSchema.safeParse(json);
      if (parsed.success) {
        code = parsed.data.error.code;
        message = parsed.data.error.message;
      }
    } catch {
      // Fall back to HTTP status message if response body is not JSON
    }
    throw new ApiClientError(response.status, code, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}

export function updateConfig(targetUrl: string | null): Promise<{ targetUrl: string | null }> {
  return requestJson<{ targetUrl: string | null }>('/api/config', {
    method: 'PATCH',
    body: JSON.stringify({ targetUrl }),
  });
}

export function listTargets(): Promise<TargetListResponse> {
  return requestJson<TargetListResponse>('/api/targets');
}

export function deleteTarget(targetId: string): Promise<void> {
  return requestJson<void>(`/api/targets/${encodeURIComponent(targetId)}`, {
    method: 'DELETE',
  });
}

export function uploadImageTarget(
  input:
    | { kind: 'file'; file: File; title?: string }
    | { kind: 'dataUrl'; dataUrl: string; filename?: string; title?: string },
): Promise<TargetResponse> {
  if (input.kind === 'file') {
    const form = new FormData();
    form.append('file', input.file);
    if (input.title) {
      form.append('title', input.title);
    }
    return requestJson<TargetResponse>('/api/targets/upload-image', {
      method: 'POST',
      body: form,
    });
  }

  return requestJson<TargetResponse>('/api/targets/upload-image', {
    method: 'POST',
    body: JSON.stringify({
      dataUrl: input.dataUrl,
      filename: input.filename,
      title: input.title,
    }),
  });
}

export function listRemarks(params?: {
  status?: RemarkStatusFilter;
  targetId?: string;
  routeOrRef?: string;
}): Promise<RemarkListResponse> {
  const search = new URLSearchParams();
  if (params?.status) search.set('status', params.status);
  if (params?.targetId) search.set('targetId', params.targetId);
  if (params?.routeOrRef) search.set('routeOrRef', params.routeOrRef);
  const qs = search.toString();
  return requestJson<RemarkListResponse>(qs ? `/api/remarks?${qs}` : '/api/remarks');
}

export interface CreateRemarkInlineAttachment {
  dataUrl: string;
  filename?: string;
  kind?: 'reference' | 'snapshot';
}

export type CreateRemarkWithAttachmentsRequest = CreateRemarkRequest & {
  attachments?: CreateRemarkInlineAttachment[];
};

export function createRemark(
  payload: CreateRemarkWithAttachmentsRequest,
): Promise<RemarkResponse> {
  return requestJson<RemarkResponse>('/api/remarks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateRemark(
  id: string,
  payload: UpdateRemarkRequest,
): Promise<RemarkResponse> {
  return requestJson<RemarkResponse>(`/api/remarks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteRemark(id: string): Promise<void> {
  return requestJson<void>(`/api/remarks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function uploadRemarkAttachment(
  remarkId: string,
  payload: { dataUrl: string; filename?: string; kind?: 'reference' | 'snapshot' },
): Promise<AttachmentResponse> {
  return requestJson<AttachmentResponse>(
    `/api/remarks/${encodeURIComponent(remarkId)}/attachments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function deleteAttachment(attachmentId: string): Promise<void> {
  return requestJson<void>(`/api/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
  });
}

export async function exportRemarksMarkdown(status: RemarkStatusFilter = 'open'): Promise<{
  markdown: string;
  payload: ExportPayload | null;
}> {
  const search = new URLSearchParams({ format: 'md', status, raw: '1' });
  const [rawRes, jsonPayload] = await Promise.all([
    fetch(`/api/export?${search.toString()}`),
    requestJson<ExportPayload>(
      `/api/export?${new URLSearchParams({ format: 'json', status }).toString()}`,
    ).catch(() => null),
  ]);

  if (!rawRes.ok) {
    throw new ApiClientError(rawRes.status, 'EXPORT_FAILED', `导出失败 (${rawRes.status})`);
  }

  const markdown = await rawRes.text();
  return { markdown, payload: jsonPayload };
}

export function getTargetFileUrl(targetId: string): string {
  return `/api/targets/${encodeURIComponent(targetId)}/file`;
}

export function getVideoStreamUrl(targetId: string): string {
  return `/api/targets/${encodeURIComponent(targetId)}/video`;
}

export function getVideoData(targetId: string): Promise<VideoDataResponse> {
  return requestJson<VideoDataResponse>(
    `/api/targets/${encodeURIComponent(targetId)}/video-data`,
  );
}

export function upsertVideoTarget(
  payload: UpsertVideoTargetRequest,
): Promise<{ target: TargetRecord; videoData: VideoDataResponse }> {
  return requestJson<{ target: TargetRecord; videoData: VideoDataResponse }>(
    '/api/targets/video',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function getAudioStreamUrl(targetId: string): string {
  return `/api/targets/${encodeURIComponent(targetId)}/audio`;
}

export function getAudioData(targetId: string): Promise<AudioDataResponse> {
  return requestJson<AudioDataResponse>(
    `/api/targets/${encodeURIComponent(targetId)}/audio-data`,
  );
}

export function upsertAudioTarget(
  payload: UpsertAudioTargetRequest,
): Promise<{ target: TargetRecord; audioData: AudioDataResponse }> {
  return requestJson<{ target: TargetRecord; audioData: AudioDataResponse }>(
    '/api/targets/audio',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function updateVideoSegment(
  targetId: string,
  segmentId: string,
  payload: UpdateVideoSegmentRequest,
): Promise<{ segment: VideoSegmentRecord; stats: VideoSegmentStats }> {
  return requestJson<{ segment: VideoSegmentRecord; stats: VideoSegmentStats }>(
    `/api/targets/${encodeURIComponent(targetId)}/segments/${encodeURIComponent(segmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function approveAllVideoSegments(
  targetId: string,
  payload: ApproveAllSegmentsRequest,
): Promise<{ updatedCount: number; stats: VideoSegmentStats }> {
  return requestJson<{ updatedCount: number; stats: VideoSegmentStats }>(
    `/api/targets/${encodeURIComponent(targetId)}/segments/approve-all`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function createVideoMarker(
  targetId: string,
  payload: CreateVideoMarkerRequest,
): Promise<{ marker: VideoMarkerRecord }> {
  return requestJson<{ marker: VideoMarkerRecord }>(
    `/api/targets/${encodeURIComponent(targetId)}/markers`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function deleteVideoMarker(
  targetId: string,
  markerId: string,
): Promise<{ deleted: true }> {
  return requestJson<{ deleted: true }>(
    `/api/targets/${encodeURIComponent(targetId)}/markers/${encodeURIComponent(markerId)}`,
    {
      method: 'DELETE',
    },
  );
}

export function getAttachmentFileUrl(filename: string): string {
  return `/api/attachments/file/${encodeURIComponent(filename)}`;
}

export function resolveProxyUrl(health: HealthResponse): string | null {
  if (!health.proxyPort || !health.targetUrl) return null;
  if (typeof window === 'undefined') {
    return `http://localhost:${health.proxyPort}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
  const hostname = window.location.hostname || 'localhost';
  return `${protocol}//${hostname}:${health.proxyPort}`;
}

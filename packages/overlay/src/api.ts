import {
  DEFAULT_ARS_API_BASE,
  type CreateRemarkRequest,
  type CreateTargetRequest,
  type OverlayConfig,
  type PendingImage,
  type RemarkListResponse,
  type RemarkResponse,
  type RemarkStatus,
  type RemarkWithRelations,
  type TargetListResponse,
  type TargetRecord,
  type TargetResponse,
  type UpdateRemarkRequest,
} from './types';

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function normalizeOrigin(urlOrRef: string): string | null {
  try {
    return new URL(urlOrRef).origin;
  } catch {
    return null;
  }
}

export function resolveOverlayConfig(
  scriptEl: HTMLScriptElement | null,
  win: Window = window,
  doc: Document = document,
): OverlayConfig {
  const candidateScript =
    scriptEl ??
    (doc.querySelector('script[data-ars-api]') as HTMLScriptElement | null) ??
    (doc.querySelector('script[src*="overlay.js"], script[src*="overlay.global.js"]') as HTMLScriptElement | null);

  const attrApi = candidateScript?.getAttribute('data-ars-api')?.trim();
  const winGlobalApi = (win as Window & { __ARS_API_BASE__?: unknown }).__ARS_API_BASE__;
  const globalApi = typeof winGlobalApi === 'string' ? winGlobalApi.trim() : '';

  const apiBase = stripTrailingSlash(attrApi || globalApi || DEFAULT_ARS_API_BASE);

  const attrEmbed = candidateScript?.getAttribute('data-ars-embed')?.trim();
  let inIframe = false;
  try {
    inIframe = win.parent !== win;
  } catch {
    inIframe = true;
  }

  const embedded = attrEmbed === '1' || attrEmbed === 'true' || inIframe;

  return { apiBase, embedded };
}

export class ArsApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ArsApiError';
    this.status = status;
  }
}

export interface CreateRemarkWithInlineAttachmentsRequest extends CreateRemarkRequest {
  attachments?: Array<{
    dataUrl: string;
    filename?: string;
    kind?: 'reference' | 'snapshot';
  }>;
}

interface HealthSummary {
  targetUrl?: string | null;
}

export class ArsOverlayClient {
  private readonly apiBase: string;
  private activeWebTargetId: string | null = null;

  constructor(apiBase: string) {
    this.apiBase = stripTrailingSlash(apiBase);
  }

  getApiBase(): string {
    return this.apiBase;
  }

  getAttachmentUrl(filename: string): string {
    return `${this.apiBase}/api/attachments/file/${encodeURIComponent(filename)}`;
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.apiBase}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      let errMsg = `Request failed (${res.status})`;
      if (
        parsed &&
        typeof parsed === 'object' &&
        'error' in parsed &&
        parsed.error &&
        typeof parsed.error === 'object' &&
        'message' in parsed.error &&
        typeof parsed.error.message === 'string' &&
        parsed.error.message.length > 0
      ) {
        errMsg = parsed.error.message;
      }
      throw new ArsApiError(errMsg, res.status);
    }

    return parsed as T;
  }

  private async fetchActiveTargetUrl(): Promise<string | null> {
    try {
      const health = await this.requestJson<HealthSummary>('/api/health');
      return typeof health?.targetUrl === 'string' && health.targetUrl.trim().length > 0
        ? health.targetUrl.trim()
        : null;
    } catch {
      return null;
    }
  }

  private pickMatchingWebTarget(
    targets: TargetRecord[],
    configuredTargetUrl: string | null,
  ): TargetRecord | null {
    const webTargets = targets.filter((t) => t.kind === 'web');
    if (webTargets.length === 0) return null;

    if (configuredTargetUrl) {
      const configuredOrigin = normalizeOrigin(configuredTargetUrl);
      const exact = webTargets.find((t) => t.ref === configuredTargetUrl);
      if (exact) return exact;

      if (configuredOrigin) {
        const byOrigin = webTargets.find(
          (t) =>
            normalizeOrigin(t.ref) === configuredOrigin ||
            (t.meta?.kind === 'web' &&
              t.meta.baseUrl !== undefined &&
              normalizeOrigin(t.meta.baseUrl) === configuredOrigin),
        );
        if (byOrigin) return byOrigin;
      }
    }

    const pageOrigin = window.location.origin;
    if (/^https?:\/\//i.test(pageOrigin)) {
      const byPageOrigin = webTargets.find(
        (t) =>
          t.ref === pageOrigin ||
          normalizeOrigin(t.ref) === pageOrigin ||
          (t.meta?.kind === 'web' &&
            t.meta.baseUrl !== undefined &&
            normalizeOrigin(t.meta.baseUrl) === pageOrigin),
      );
      if (byPageOrigin) return byPageOrigin;
    }

    return webTargets[webTargets.length - 1] ?? null;
  }

  async ensureWebTarget(): Promise<string> {
    const [list, configuredTargetUrl] = await Promise.all([
      this.requestJson<TargetListResponse>('/api/targets'),
      this.fetchActiveTargetUrl(),
    ]);

    const matched = this.pickMatchingWebTarget(list.targets, configuredTargetUrl);
    if (matched) {
      this.activeWebTargetId = matched.id;
      return matched.id;
    }

    const origin = window.location.origin;
    const preferredUrl = configuredTargetUrl ?? (/^https?:\/\//i.test(origin) ? origin : null);
    const isHttp = preferredUrl !== null && /^https?:\/\//i.test(preferredUrl);
    const title = document.title.trim() || window.location.hostname || 'Web Application';
    const ref = preferredUrl ?? (window.location.href || '/');
    const baseUrl = preferredUrl ? normalizeOrigin(preferredUrl) : null;

    const body: CreateTargetRequest = {
      kind: 'web',
      title,
      ref,
      meta: isHttp && baseUrl ? { kind: 'web', baseUrl } : { kind: 'web' },
    };

    const created = await this.requestJson<TargetResponse>('/api/targets', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    this.activeWebTargetId = created.target.id;
    return created.target.id;
  }

  async listWebRemarks(): Promise<RemarkWithRelations[]> {
    try {
      await this.ensureWebTarget();
    } catch {
      // Fall back to unfiltered web remarks if target lookup fails
    }

    const query = this.activeWebTargetId
      ? `?targetId=${encodeURIComponent(this.activeWebTargetId)}`
      : '';
    const data = await this.requestJson<RemarkListResponse>(`/api/remarks${query}`);
    return data.remarks.filter(
      (r) =>
        r.anchor.kind === 'web-element' ||
        r.anchor.kind === 'web-region' ||
        r.anchor.kind === 'web-page',
    );
  }

  async createRemark(
    payload: Omit<CreateRemarkRequest, 'targetId'>,
    images: PendingImage[],
  ): Promise<RemarkWithRelations> {
    const targetId = await this.ensureWebTarget();
    const body: CreateRemarkWithInlineAttachmentsRequest = {
      ...payload,
      targetId,
      ...(images.length > 0
        ? {
            attachments: images.map((img) => ({
              dataUrl: img.dataUrl,
              filename: img.filename,
              kind: 'reference' as const,
            })),
          }
        : {}),
    };

    const created = await this.requestJson<RemarkResponse>('/api/remarks', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return created.remark;
  }

  async updateRemarkStatus(
    remarkId: string,
    status: RemarkStatus,
  ): Promise<RemarkWithRelations> {
    const body: UpdateRemarkRequest = { status };
    const updated = await this.requestJson<RemarkResponse>(
      `/api/remarks/${encodeURIComponent(remarkId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
    return updated.remark;
  }

  async deleteRemark(remarkId: string): Promise<void> {
    await this.requestJson<unknown>(`/api/remarks/${encodeURIComponent(remarkId)}`, {
      method: 'DELETE',
    });
  }
}

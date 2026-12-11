import type {
  Anchor,
  AudioTargetMeta,
  RemarkCategory,
  RemarkSeverity,
  RemarkStatus,
  RemarkStatusFilter,
  VideoMarkerKind,
} from '@ars/core/types';
import type { ViewportPreset } from '../types/workbench';

export const STATUS_META: Record<
  RemarkStatus,
  {
    label: string;
    shortLabel: string;
    badgeVariant: 'open' | 'in_progress' | 'resolved' | 'dismissed';
  }
> = {
  open: { label: '待处理', shortLabel: '待处理', badgeVariant: 'open' },
  in_progress: {
    label: '处理中',
    shortLabel: '处理中',
    badgeVariant: 'in_progress',
  },
  resolved: { label: '已解决', shortLabel: '已解决', badgeVariant: 'resolved' },
  dismissed: {
    label: '已忽略',
    shortLabel: '已忽略',
    badgeVariant: 'dismissed',
  },
};

export const FILTER_TABS: ReadonlyArray<{
  value: RemarkStatusFilter;
  label: string;
}> = [
  { value: 'all', label: '全部' },
  { value: 'open', label: '待处理' },
  { value: 'in_progress', label: '处理中' },
  { value: 'resolved', label: '已解决' },
];

export const CATEGORY_OPTIONS: ReadonlyArray<{
  value: RemarkCategory;
  label: string;
}> = [
  { value: 'layout', label: '布局' },
  { value: 'visual', label: '视觉' },
  { value: 'copy', label: '文案' },
  { value: 'motion', label: '动效' },
  { value: 'interaction', label: '交互' },
  { value: 'bug', label: '缺陷' },
  { value: 'other', label: '其他' },
];

export const CATEGORY_LABEL: Record<RemarkCategory, string> = {
  layout: '布局',
  visual: '视觉',
  copy: '文案',
  motion: '动效',
  interaction: '交互',
  bug: '缺陷',
  other: '其他',
};

export const SEVERITY_OPTIONS: ReadonlyArray<{
  value: RemarkSeverity;
  label: string;
}> = [
  { value: 'blocker', label: '阻塞' },
  { value: 'normal', label: '常规' },
  { value: 'nit', label: '微调' },
];

export const SEVERITY_META: Record<
  RemarkSeverity,
  { label: string; badgeVariant: 'blocker' | 'normal' | 'nit' }
> = {
  blocker: { label: '阻塞', badgeVariant: 'blocker' },
  normal: { label: '常规', badgeVariant: 'normal' },
  nit: { label: '微调', badgeVariant: 'nit' },
};

export const VIEWPORT_PRESETS: ReadonlyArray<{
  id: ViewportPreset;
  label: string;
  widthPx: number | null;
}> = [
  { id: 'desktop', label: '桌面', widthPx: null },
  { id: 'tablet', label: '平板', widthPx: 768 },
  { id: 'mobile', label: '移动', widthPx: 390 },
  { id: 'custom', label: '自定义', widthPx: null },
];

export const VIDEO_MARKER_META: Record<
  VideoMarkerKind,
  {
    label: string;
    shortLabel: string;
    dotClass: string;
    pillClass: string;
    ringClass: string;
    hex: string;
  }
> = {
  quote: {
    label: '金句',
    shortLabel: '金句',
    dotClass: 'bg-[#e2b969]',
    pillClass: 'bg-[#2a2417] text-[#efd08e] border-[#7a6331]',
    ringClass: 'border-[#e2b969] bg-[#2a2417]/90 text-[#efd08e]',
    hex: '#e2b969',
  },
  question: {
    label: '问题提出',
    shortLabel: '问题',
    dotClass: 'bg-[#7ec8e3]',
    pillClass: 'bg-[#17262d] text-[#a7ddf0] border-[#3d6b7d]',
    ringClass: 'border-[#7ec8e3] bg-[#17262d]/90 text-[#a7ddf0]',
    hex: '#7ec8e3',
  },
  highlight: {
    label: '核心高光',
    shortLabel: '高光',
    dotClass: 'bg-[#6cc794]',
    pillClass: 'bg-[#14271d] text-[#8be0b0] border-[#16884c]',
    ringClass: 'border-[#6cc794] bg-[#14271d]/90 text-[#8be0b0]',
    hex: '#6cc794',
  },
  issue: {
    label: '待核查',
    shortLabel: '核查',
    dotClass: 'bg-[#e38686]',
    pillClass: 'bg-[#2d1a1a] text-[#f3b2b2] border-[#b85c5c]',
    ringClass: 'border-[#e38686] bg-[#2d1a1a]/90 text-[#f3b2b2]',
    hex: '#e38686',
  },
  chapter: {
    label: '章节',
    shortLabel: '章节',
    dotClass: 'bg-[#b7a6f6]',
    pillClass: 'bg-[#221d33] text-[#cfc2fa] border-[#5f5094]',
    ringClass: 'border-[#b7a6f6] bg-[#221d33]/90 text-[#cfc2fa]',
    hex: '#b7a6f6',
  },
  other: {
    label: '标记',
    shortLabel: '标记',
    dotClass: 'bg-[#cccccc]',
    pillClass: 'bg-[#252525] text-[#f5f5f5] border-[#555555]',
    ringClass: 'border-[#cccccc] bg-[#252525]/90 text-[#f5f5f5]',
    hex: '#cccccc',
  },
};

export function formatVideoTimeMs(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatVideoDurationShort(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '--:--';
  const totalSec = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function msToVideoFrame(ms: number, fps: number): number {
  if (!Number.isFinite(ms) || !Number.isFinite(fps) || fps <= 0 || ms <= 0) {
    return 0;
  }
  return Math.max(0, Math.round((ms / 1000) * fps));
}

export function getVideoAnchorTimeMs(anchor: Anchor): number | null {
  switch (anchor.kind) {
    case 'video-point':
    case 'video-region':
      return anchor.timeMs;
    case 'video-transcript':
      return anchor.startMs;
    default:
      return null;
  }
}

export function getVideoAnchorSegmentId(anchor: Anchor): string | undefined {
  switch (anchor.kind) {
    case 'video-point':
    case 'video-region':
    case 'audio-point':
    case 'audio-region':
      return anchor.segmentId;
    case 'video-transcript':
    case 'audio-transcript':
      return anchor.segmentId;
    default:
      return undefined;
  }
}

export function getAudioAnchorTimeMs(anchor: Anchor): number | null {
  switch (anchor.kind) {
    case 'audio-point':
      return anchor.timeMs;
    case 'audio-region':
    case 'audio-transcript':
      return anchor.startMs;
    default:
      return null;
  }
}

export function getAudioAnchorRange(
  anchor: Anchor,
): { startMs: number; endMs: number } | null {
  switch (anchor.kind) {
    case 'audio-region':
    case 'audio-transcript':
      return { startMs: anchor.startMs, endMs: anchor.endMs };
    default:
      return null;
  }
}

export function getAudioAnchorSegmentId(anchor: Anchor): string | undefined {
  switch (anchor.kind) {
    case 'audio-point':
    case 'audio-region':
    case 'audio-transcript':
      return anchor.segmentId;
    default:
      return undefined;
  }
}

export function formatAudioDurationDelta(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (safeMs < 1000) {
    return `${Math.round(safeMs)}ms`;
  }
  const totalSec = safeMs / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const minutes = Math.floor(totalSec / 60);
  const seconds = (totalSec % 60).toFixed(1);
  return `${minutes}m${seconds}s`;
}

export function formatAudioTechMeta(
  meta: AudioTargetMeta | null | undefined,
): string | null {
  if (!meta) return null;
  const parts: string[] = [];
  if (meta.sampleRate != null && Number.isFinite(meta.sampleRate) && meta.sampleRate > 0) {
    if (meta.sampleRate >= 1000) {
      const khz = Number((meta.sampleRate / 1000).toFixed(1));
      parts.push(`${khz} kHz`);
    } else {
      parts.push(`${Math.round(meta.sampleRate)} Hz`);
    }
  }
  if (meta.channels != null && Number.isFinite(meta.channels) && meta.channels > 0) {
    parts.push(`${meta.channels}ch`);
  }
  if (meta.bitrate != null && Number.isFinite(meta.bitrate) && meta.bitrate > 0) {
    const kbps = meta.bitrate >= 1000 ? Math.round(meta.bitrate / 1000) : Math.round(meta.bitrate);
    parts.push(`${kbps} kbps`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function formatAnchorSummary(anchor: Anchor): string {
  switch (anchor.kind) {
    case 'web-element':
      return anchor.textExcerpt?.trim()
        ? `元素 ${anchor.selector} · 「${anchor.textExcerpt.trim()}」`
        : `元素 ${anchor.selector}`;
    case 'web-region':
      return anchor.selector
        ? `框选 ${anchor.selector}`
        : `框选区域 ${Math.round(anchor.rect.width)}×${Math.round(anchor.rect.height)}px`;
    case 'web-page':
      return anchor.title ? `整页 · ${anchor.title}` : '整页批注';
    case 'image-point':
      return `点选 (${anchor.xPct.toFixed(1)}%, ${anchor.yPct.toFixed(1)}%)`;
    case 'image-region':
      return `框选 (${anchor.xPct.toFixed(1)}%, ${anchor.yPct.toFixed(1)}%) · ${anchor.wPct.toFixed(1)}%×${anchor.hPct.toFixed(1)}%`;
    case 'image-page':
      return `整图 (${anchor.naturalWidth}×${anchor.naturalHeight})`;
    case 'video-point': {
      const framePart = anchor.frame != null ? ` F${anchor.frame}` : '';
      return `画面打点 ${formatVideoTimeMs(anchor.timeMs)}${framePart} (${anchor.xPct.toFixed(1)}%, ${anchor.yPct.toFixed(1)}%)`;
    }
    case 'video-region': {
      const framePart = anchor.frame != null ? ` F${anchor.frame}` : '';
      return `画面框选 ${formatVideoTimeMs(anchor.timeMs)}${framePart} · ${anchor.wPct.toFixed(1)}%×${anchor.hPct.toFixed(1)}%`;
    }
    case 'video-transcript':
      return `文稿 ${formatVideoTimeMs(anchor.startMs)}–${formatVideoTimeMs(anchor.endMs)}${anchor.editedText ? ' · 含改字' : ''}`;
    case 'audio-point':
      return `波形打点 ${formatVideoTimeMs(anchor.timeMs)}`;
    case 'audio-region':
      return `波形区间 ${formatVideoTimeMs(anchor.startMs)}–${formatVideoTimeMs(anchor.endMs)} (${formatAudioDurationDelta(anchor.endMs - anchor.startMs)})`;
    case 'audio-transcript':
      return `音频文稿 ${formatVideoTimeMs(anchor.startMs)}–${formatVideoTimeMs(anchor.endMs)}${anchor.editedText ? ' · 含改字' : ''}`;
    default: {
      const _exhaustive: never = anchor;
      return _exhaustive;
    }
  }
}

export function extractWorkspaceName(workspacePath: string): string {
  const parts = workspacePath.replace(/\/+$/, '').split('/');
  return parts.at(-1) || workspacePath;
}

export function formatPortReadout(
  targetUrl: string | null | undefined,
  proxyPort: number | null | undefined,
): string {
  if (targetUrl) {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.port) {
        return `PORT ${parsed.port}`;
      }
      return parsed.protocol === 'https:' ? 'PORT 443' : 'PORT 80';
    } catch {
      // Fall through to proxyPort
    }
  }
  if (proxyPort) {
    return `PORT ${proxyPort}`;
  }
  return '未配置';
}

export function formatBrowserUrlHint(
  targetUrl: string | null | undefined,
  currentRoute: string,
): string {
  const cleanRoute = currentRoute && currentRoute.startsWith('/')
    ? currentRoute
    : `/${currentRoute || ''}`;
  if (!targetUrl) return cleanRoute;
  try {
    const parsed = new URL(targetUrl);
    return `${parsed.host}${cleanRoute}`;
  } catch {
    return `${targetUrl}${cleanRoute}`;
  }
}

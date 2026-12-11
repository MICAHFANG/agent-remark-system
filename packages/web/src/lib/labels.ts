import type {
  Anchor,
  RemarkCategory,
  RemarkSeverity,
  RemarkStatus,
  RemarkStatusFilter,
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

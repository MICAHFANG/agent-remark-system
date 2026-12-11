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
  { label: string; shortLabel: string; badgeVariant: 'open' | 'in_progress' | 'resolved' | 'dismissed' }
> = {
  open: { label: '待处理', shortLabel: 'Open', badgeVariant: 'open' },
  in_progress: { label: '处理中', shortLabel: 'In Progress', badgeVariant: 'in_progress' },
  resolved: { label: '已解决', shortLabel: 'Resolved', badgeVariant: 'resolved' },
  dismissed: { label: '已忽略', shortLabel: 'Dismissed', badgeVariant: 'dismissed' },
};

export const FILTER_TABS: ReadonlyArray<{
  value: RemarkStatusFilter;
  label: string;
}> = [
  { value: 'open', label: '待处理' },
  { value: 'in_progress', label: '处理中' },
  { value: 'resolved', label: '已解决' },
  { value: 'all', label: '全部' },
];

export const CATEGORY_OPTIONS: ReadonlyArray<{
  value: RemarkCategory;
  label: string;
}> = [
  { value: 'layout', label: '布局 Layout' },
  { value: 'visual', label: '视觉 Visual' },
  { value: 'copy', label: '文案 Copy' },
  { value: 'interaction', label: '交互 Interaction' },
  { value: 'motion', label: '动效 Motion' },
  { value: 'bug', label: '缺陷 Bug' },
  { value: 'other', label: '其他 Other' },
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
  { value: 'blocker', label: '阻塞 Blocker' },
  { value: 'normal', label: '常规 Normal' },
  { value: 'nit', label: '细节 Nit' },
];

export const SEVERITY_META: Record<
  RemarkSeverity,
  { label: string; badgeVariant: 'blocker' | 'normal' | 'nit' }
> = {
  blocker: { label: 'P0 阻塞', badgeVariant: 'blocker' },
  normal: { label: '常规', badgeVariant: 'normal' },
  nit: { label: '细节', badgeVariant: 'nit' },
};

export const VIEWPORT_PRESETS: ReadonlyArray<{
  id: ViewportPreset;
  label: string;
  widthPx: number | null;
}> = [
  { id: 'desktop', label: 'Desktop', widthPx: null },
  { id: 'tablet', label: '768px', widthPx: 768 },
  { id: 'mobile', label: '390px', widthPx: 390 },
];

export function formatAnchorSummary(anchor: Anchor): string {
  switch (anchor.kind) {
    case 'web-element':
      return anchor.textExcerpt?.trim()
        ? `${anchor.selector} · "${anchor.textExcerpt.trim()}"`
        : anchor.selector;
    case 'web-region':
      return `区域 ${Math.round(anchor.rect.width)}×${Math.round(anchor.rect.height)}px${
        anchor.selector ? ` · ${anchor.selector}` : ''
      }`;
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

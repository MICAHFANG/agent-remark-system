import { useMemo } from 'react';
import {
  AlertTriangle,
  Inbox,
  Layers,
  RefreshCw,
} from 'lucide-react';
import type {
  RemarkStatus,
  RemarkStatusCounts,
  RemarkStatusFilter,
  RemarkWithRelations,
} from '@ars/core/types';
import { FILTER_TABS } from '../lib/labels';
import type {
  LightboxImage,
  SidebarScope,
  WorkbenchRemarksState,
} from '../types/workbench';
import { RemarkDetailCard } from './RemarkDetailCard';

export interface RemarksSidebarProps {
  state: WorkbenchRemarksState;
  counts: RemarkStatusCounts;
  statusFilter: RemarkStatusFilter;
  onChangeStatusFilter: (next: RemarkStatusFilter) => void;
  scope: SidebarScope;
  onChangeScope: (next: SidebarScope) => void;
  activeTargetId: string | null;
  selectedRemarkId: string | null;
  busyRemarkIds: ReadonlySet<string>;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onTransitionStatus: (
    remark: RemarkWithRelations,
    nextStatus: RemarkStatus,
  ) => void;
  onDeleteRemark: (remark: RemarkWithRelations) => void;
  onOpenLightbox: (image: LightboxImage) => void;
  onRetry: () => void;
}

export function RemarksSidebar({
  state,
  counts,
  statusFilter,
  onChangeStatusFilter,
  scope,
  onChangeScope,
  activeTargetId,
  selectedRemarkId,
  busyRemarkIds,
  onSelectRemark,
  onTransitionStatus,
  onDeleteRemark,
  onOpenLightbox,
  onRetry,
}: RemarksSidebarProps) {
  const visibleRemarks = useMemo(() => {
    if (state.status !== 'ready') return [];
    return state.data.filter((remark) => {
      if (statusFilter !== 'all' && remark.status !== statusFilter) {
        return false;
      }
      if (scope === 'current' && activeTargetId) {
        return remark.targetId === activeTargetId;
      }
      return true;
    });
  }, [state, statusFilter, scope, activeTargetId]);

  const countForFilter = (filter: RemarkStatusFilter): number => {
    switch (filter) {
      case 'open':
        return counts.open;
      case 'in_progress':
        return counts.in_progress;
      case 'resolved':
        return counts.resolved;
      case 'dismissed':
        return counts.dismissed;
      case 'all':
        return counts.total;
      default: {
        const _exhaustive: never = filter;
        return _exhaustive;
      }
    }
  };

  return (
    <aside className="w-full md:w-[360px] lg:w-[400px] shrink-0 border-l border-white/10 bg-[#10131B] flex flex-col min-h-0">
      {/* Sidebar Header */}
      <div className="shrink-0 p-3 border-b border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-indigo-400" />
            <h2 className="text-xs font-semibold text-zinc-100">批注清单</h2>
            <span className="text-[11px] font-mono text-zinc-500">
              ({counts.total})
            </span>
          </div>

          {/* Scope toggle */}
          <div className="inline-flex rounded-md bg-black/40 border border-white/10 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onChangeScope('current')}
              className={`px-2 py-0.5 rounded transition-colors ${
                scope === 'current'
                  ? 'bg-white/12 text-zinc-100 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              当前产物
            </button>
            <button
              type="button"
              onClick={() => onChangeScope('all')}
              className={`px-2 py-0.5 rounded transition-colors ${
                scope === 'all'
                  ? 'bg-white/12 text-zinc-100 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              全部
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-1 flex-wrap">
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            const tabCount = countForFilter(tab.value);
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => onChangeStatusFilter(tab.value)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  active
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                    : 'bg-white/[0.03] text-zinc-400 border-white/8 hover:text-zinc-200 hover:bg-white/[0.06]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[10px] opacity-75">
                  {tabCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sidebar Body (4 States: Loading / Error / Empty / Normal) */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {state.status === 'loading' && (
          <div className="space-y-2.5" aria-label="正在加载批注">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-xl border border-white/8 bg-[#151822] p-3 space-y-2 animate-pulse"
              >
                <div className="flex items-center gap-2">
                  <div className="h-4 w-8 rounded bg-white/10" />
                  <div className="h-4 w-14 rounded bg-white/10" />
                  <div className="h-4 w-10 rounded bg-white/10" />
                </div>
                <div className="h-3 w-3/4 rounded bg-white/10" />
                <div className="h-10 w-full rounded bg-white/5" />
              </div>
            ))}
          </div>
        )}

        {state.status === 'error' && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-center space-y-2.5">
            <AlertTriangle className="w-6 h-6 text-rose-400 mx-auto" />
            <p className="text-xs text-rose-200 leading-relaxed">
              {state.message}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重试加载</span>
            </button>
          </div>
        )}

        {state.status === 'ready' && visibleRemarks.length === 0 && (
          <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-6 text-center space-y-2">
            <Inbox className="w-7 h-7 text-zinc-600 mx-auto" />
            <p className="text-xs font-medium text-zinc-300">
              当前筛选下暂无批注
            </p>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              按 <kbd className="px-1 rounded bg-white/10 font-mono">C</kbd> 点选或{' '}
              <kbd className="px-1 rounded bg-white/10 font-mono">R</kbd> 框选页面/图片区域即可创建批注。
            </p>
          </div>
        )}

        {state.status === 'ready' &&
          visibleRemarks.map((remark) => (
            <RemarkDetailCard
              key={remark.id}
              remark={remark}
              variant="sidebar"
              selected={remark.id === selectedRemarkId}
              busy={busyRemarkIds.has(remark.id)}
              onSelect={onSelectRemark}
              onTransitionStatus={onTransitionStatus}
              onDelete={onDeleteRemark}
              onOpenLightbox={onOpenLightbox}
            />
          ))}
      </div>
    </aside>
  );
}

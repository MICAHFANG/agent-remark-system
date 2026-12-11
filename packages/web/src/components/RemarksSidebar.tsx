import { useMemo } from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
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
  const scopedRemarks = useMemo(() => {
    if (state.status !== 'ready') return [];
    if (scope === 'current' && activeTargetId) {
      return state.data.filter((remark) => remark.targetId === activeTargetId);
    }
    return state.data;
  }, [state, scope, activeTargetId]);

  const visibleRemarks = useMemo(() => {
    if (statusFilter === 'all') return scopedRemarks;
    return scopedRemarks.filter((remark) => remark.status === statusFilter);
  }, [scopedRemarks, statusFilter]);

  const tabCounts = useMemo<RemarkStatusCounts>(() => {
    if (state.status !== 'ready' || scope === 'all' || !activeTargetId) {
      return counts;
    }
    const next: RemarkStatusCounts = {
      open: 0,
      in_progress: 0,
      resolved: 0,
      dismissed: 0,
      total: scopedRemarks.length,
    };
    for (const remark of scopedRemarks) {
      if (remark.status === 'open') next.open += 1;
      else if (remark.status === 'in_progress') next.in_progress += 1;
      else if (remark.status === 'resolved') next.resolved += 1;
      else if (remark.status === 'dismissed') next.dismissed += 1;
    }
    return next;
  }, [state.status, scope, activeTargetId, scopedRemarks, counts]);

  const countForFilter = (filter: RemarkStatusFilter): number => {
    switch (filter) {
      case 'open':
        return tabCounts.open;
      case 'in_progress':
        return tabCounts.in_progress;
      case 'resolved':
        return tabCounts.resolved;
      case 'dismissed':
        return tabCounts.dismissed;
      case 'all':
        return tabCounts.total;
      default: {
        const _exhaustive: never = filter;
        return _exhaustive;
      }
    }
  };

  return (
    <aside
      aria-label="批注清单"
      className="flex flex-col bg-[#111111] min-h-0 overflow-hidden"
    >
      {/* Sidebar Header */}
      <div className="px-4 py-3 border-b border-[#222222] flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-bold text-[#f5f5f5]">批注清单</span>

          {/* Scope Toggle */}
          <div
            role="group"
            aria-label="范围切换"
            className="inline-flex bg-[#101010] border border-[#333333] rounded-[4px] p-[2px]"
          >
            <button
              type="button"
              onClick={() => onChangeScope('current')}
              className={`px-2 py-[3px] text-[11px] rounded-[2px] transition-colors ${
                scope === 'current'
                  ? 'bg-[#252525] text-[#f5f5f5] font-medium'
                  : 'text-[#888888] hover:text-[#f5f5f5]'
              }`}
            >
              当前产物
            </button>
            <button
              type="button"
              onClick={() => onChangeScope('all')}
              className={`px-2 py-[3px] text-[11px] rounded-[2px] transition-colors ${
                scope === 'all'
                  ? 'bg-[#252525] text-[#f5f5f5] font-medium'
                  : 'text-[#888888] hover:text-[#f5f5f5]'
              }`}
            >
              全部
            </button>
          </div>
        </div>

        {/* 4-Column Status Tabs */}
        <div
          role="tablist"
          aria-label="状态筛选"
          className="grid grid-cols-4 gap-1"
        >
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            const tabCount = countForFilter(tab.value);
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeStatusFilter(tab.value)}
                className={`flex items-center justify-center gap-1 py-[5px] px-1 text-[11px] rounded-[4px] border transition-colors ${
                  active
                    ? 'bg-[#252525] border-[#555555] text-[#ffffff] font-semibold'
                    : 'bg-[#101010] border-[#333333] text-[#888888] hover:text-[#f5f5f5]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] ${
                    active ? 'text-[#f5f5f5]' : 'text-[#777777]'
                  }`}
                >
                  {tabCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Annotation Cards List (4 States: Loading / Error / Empty / Normal) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-[14px] py-3 flex flex-col gap-2.5">
        {state.status === 'loading' && (
          <div className="flex flex-col gap-2.5" aria-label="正在加载批注">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-[8px] border border-[#333333] bg-[#101010] p-3 space-y-2 animate-pulse"
              >
                <div className="flex items-center gap-1.5">
                  <div className="h-4 w-8 rounded-[10px] bg-[#252525]" />
                  <div className="h-4 w-10 rounded-[3px] bg-[#252525]" />
                  <div className="h-4 w-10 rounded-[3px] bg-[#252525]" />
                </div>
                <div className="h-3 w-3/4 rounded-[3px] bg-[#252525]" />
                <div className="h-10 w-full rounded-[4px] bg-[#252525]" />
              </div>
            ))}
          </div>
        )}

        {state.status === 'error' && (
          <div className="rounded-[8px] border border-[#b85c5c] bg-[#101010] p-4 text-center space-y-2.5">
            <AlertTriangle className="w-5 h-5 text-[#f3b2b2] mx-auto" />
            <p className="text-[12px] text-[#f3b2b2] leading-relaxed">
              {state.message}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="ars-btn-secondary mx-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重试加载</span>
            </button>
          </div>
        )}

        {state.status === 'ready' && visibleRemarks.length === 0 && (
          <div className="rounded-[8px] border border-dashed border-[#444444] bg-[#101010] p-6 text-center space-y-2">
            <Inbox className="w-6 h-6 text-[#777777] mx-auto" strokeWidth={1.5} />
            <p className="text-[12px] font-medium text-[#f5f5f5]">
              当前筛选下暂无批注
            </p>
            <p className="text-[11px] text-[#888888] leading-[1.55]">
              按 <kbd className="ars-kbd">C</kbd> 点选元素或{' '}
              <kbd className="ars-kbd">R</kbd> 框选区域，即可快速创建批注。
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

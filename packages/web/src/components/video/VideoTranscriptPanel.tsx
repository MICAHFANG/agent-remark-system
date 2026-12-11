import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCheck, FileText, Loader2 } from 'lucide-react';
import type {
  AudioTranscriptAnchor,
  RemarkCategory,
  RemarkSeverity,
  RemarkWithRelations,
  UpdateVideoSegmentRequest,
  VideoMarkerRecord,
  VideoSegmentRecord,
  VideoSegmentStats,
  VideoTranscriptAnchor,
} from '@ars/core/types';
import { getVideoAnchorSegmentId } from '../../lib/labels';
import { TranscriptSegmentCard } from './TranscriptSegmentCard';

type TranscriptFilter = 'all' | 'unapproved' | 'edited';

export interface VideoTranscriptPanelProps {
  targetKind?: 'video' | 'audio';
  segments: VideoSegmentRecord[];
  stats: VideoSegmentStats;
  markers: VideoMarkerRecord[];
  remarks: RemarkWithRelations[];
  currentTimeMs: number;
  fps: number | null;
  selectedRemarkId: string | null;
  focusSegmentId: string | null;
  focusNonce: number;
  loading: boolean;
  onSeek: (timeMs: number) => void;
  onUpdateSegment: (
    segmentId: string,
    payload: UpdateVideoSegmentRequest,
  ) => Promise<void>;
  onApproveAll: (approved: boolean) => Promise<void>;
  onCreateTranscriptRemark: (
    segment: VideoSegmentRecord,
    payload: {
      content: string;
      category: RemarkCategory;
      severity: RemarkSeverity;
    },
    anchor: VideoTranscriptAnchor | AudioTranscriptAnchor,
  ) => Promise<void>;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onAnnotateFromMarker: (marker: VideoMarkerRecord) => void;
}

export function VideoTranscriptPanel({
  targetKind = 'video',
  segments,
  stats,
  markers,
  remarks,
  currentTimeMs,
  fps,
  selectedRemarkId,
  focusSegmentId,
  focusNonce,
  loading,
  onSeek,
  onUpdateSegment,
  onApproveAll,
  onCreateTranscriptRemark,
  onSelectRemark,
  onAnnotateFromMarker,
}: VideoTranscriptPanelProps) {
  const [filter, setFilter] = useState<TranscriptFilter>('all');
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [remarkingSegmentId, setRemarkingSegmentId] = useState<string | null>(
    null,
  );
  const [busySegmentIds, setBusySegmentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [approvingAll, setApprovingAll] = useState(false);

  const segmentRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const activeSegmentId = useMemo(() => {
    for (const seg of segments) {
      if (currentTimeMs >= seg.startMs && currentTimeMs < seg.endMs) {
        return seg.id;
      }
    }
    const last = segments.at(-1);
    if (last && currentTimeMs >= last.startMs && currentTimeMs <= last.endMs) {
      return last.id;
    }
    return null;
  }, [segments, currentTimeMs]);

  // Smooth auto-scroll to active segment (paused while user edits or writes remark)
  useEffect(() => {
    if (!activeSegmentId || editingSegmentId || remarkingSegmentId) return;
    segmentRefs.current
      .get(activeSegmentId)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeSegmentId, editingSegmentId, remarkingSegmentId]);

  useEffect(() => {
    if (!focusSegmentId) return;
    segmentRefs.current
      .get(focusSegmentId)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusSegmentId, focusNonce]);

  const filteredSegments = useMemo(() => {
    switch (filter) {
      case 'unapproved':
        return segments.filter((seg) => !seg.approved);
      case 'edited':
        return segments.filter(
          (seg) =>
            seg.editedText !== null && seg.editedText !== seg.originalText,
        );
      case 'all':
        return segments;
      default: {
        const _exhaustive: never = filter;
        return _exhaustive;
      }
    }
  }, [segments, filter]);

  const remarksBySegmentId = useMemo(() => {
    const map = new Map<string, RemarkWithRelations[]>();
    for (const remark of remarks) {
      const segId = getVideoAnchorSegmentId(remark.anchor);
      if (!segId) continue;
      const list = map.get(segId);
      if (list) list.push(remark);
      else map.set(segId, [remark]);
    }
    return map;
  }, [remarks]);

  const markersBySegmentId = useMemo(() => {
    const map = new Map<string, VideoMarkerRecord[]>();
    for (const marker of markers) {
      const matched = segments.find(
        (seg) => marker.timeMs >= seg.startMs && marker.timeMs <= seg.endMs,
      );
      if (!matched) continue;
      const list = map.get(matched.id);
      if (list) list.push(marker);
      else map.set(matched.id, [marker]);
    }
    return map;
  }, [markers, segments]);

  const runSegmentMutation = useCallback(
    async (segmentId: string, fn: () => Promise<void>) => {
      setBusySegmentIds((prev) => new Set(prev).add(segmentId));
      try {
        await fn();
      } finally {
        setBusySegmentIds((prev) => {
          const next = new Set(prev);
          next.delete(segmentId);
          return next;
        });
      }
    },
    [],
  );

  const allApproved = stats.total > 0 && stats.approved === stats.total;
  const approvedPct =
    stats.total > 0 ? Math.round((stats.approved / stats.total) * 100) : 0;

  const isAudio = targetKind === 'audio';

  return (
    <section
      aria-label="同步文字稿审校"
      className={`flex flex-col min-h-0 bg-[#111111] overflow-hidden h-full ${
        isAudio ? 'border-t border-[#222222]' : 'border-l border-[#222222]'
      }`}
    >
      {/* Header: Progress + Filters + Approve All */}
      <div className="px-3 py-2.5 border-b border-[#222222] flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileText className="w-3.5 h-3.5 text-[#888888] shrink-0" />
            <span className="text-[12px] font-bold text-[#f5f5f5] truncate">
              同步文稿
            </span>
            <span className="ars-font-dot text-[10px] px-1.5 py-[1px] rounded-[3px] bg-[#1a1a1a] border border-[#333333] text-[#6cc794] shrink-0">
              已批准 {stats.approved}/{stats.total}
            </span>
          </div>

          {stats.total > 0 && (
            <button
              type="button"
              disabled={approvingAll}
              onClick={async () => {
                setApprovingAll(true);
                try {
                  await onApproveAll(!allApproved);
                } finally {
                  setApprovingAll(false);
                }
              }}
              className={`inline-flex items-center gap-1 px-2 py-[3px] rounded-[3px] border text-[10px] font-medium transition-colors shrink-0 ${
                allApproved
                  ? 'bg-[#14271d] border-[#16884c] text-[#6cc794] hover:bg-[#1a3326]'
                  : 'bg-[#050505] border-[#444444] text-[#f5f5f5] hover:border-[#f5f5f5]'
              }`}
            >
              {approvingAll ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <CheckCheck className="w-3 h-3" />
              )}
              <span>{allApproved ? '取消全批' : '一键全部批准'}</span>
            </button>
          )}
        </div>

        {stats.total > 0 && (
          <div className="h-[3px] w-full rounded-full bg-[#222222] overflow-hidden">
            <div
              style={{ width: `${approvedPct}%` }}
              className="h-full bg-[#16884c] transition-[width] duration-200"
            />
          </div>
        )}

        <div className="grid grid-cols-3 gap-1" role="tablist" aria-label="文稿筛选">
          {(
            [
              { id: 'all', label: '全部', count: stats.total },
              {
                id: 'unapproved',
                label: '未批准',
                count: Math.max(0, stats.total - stats.approved),
              },
              { id: 'edited', label: '已修改', count: stats.edited },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`flex items-center justify-center gap-1 py-[4px] px-1.5 text-[11px] rounded-[4px] border transition-colors ${
                  active
                    ? 'bg-[#252525] border-[#555555] text-[#ffffff] font-semibold'
                    : 'bg-[#101010] border-[#2c2c2c] text-[#888888] hover:text-[#f5f5f5]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] ars-font-dot ${
                    active ? 'text-[#f5f5f5]' : 'text-[#666666]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Segments List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 flex flex-col gap-2">
        {loading ? (
          <div className="flex flex-col gap-2" aria-label="正在加载字幕">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-[6px] border border-[#2a2a2a] bg-[#141414] p-2.5 space-y-2 animate-pulse"
              >
                <div className="h-3 w-24 rounded bg-[#252525]" />
                <div className="h-8 w-full rounded bg-[#252525]" />
              </div>
            ))}
          </div>
        ) : segments.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[#383838] bg-[#101010] p-5 text-center space-y-1.5 my-4">
            <FileText className="w-5 h-5 text-[#666666] mx-auto" />
            <p className="text-[12px] font-medium text-[#f5f5f5]">
              {isAudio ? '该音频暂无导入字幕段' : '该视频暂无导入字幕段'}
            </p>
            <p className="text-[11px] text-[#888888] leading-[1.5]">
              可通过{' '}
              <code className="font-mono text-[#f5f5f5] bg-[#252525] px-1 rounded">
                {isAudio
                  ? 'ars add-audio --subtitles'
                  : 'ars add-video --subtitles'}
              </code>{' '}
              或 manifest JSON 导入{isAudio ? '时间同步文稿' : '帧同步文稿'}。
            </p>
          </div>
        ) : filteredSegments.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[#383838] bg-[#101010] p-5 text-center">
            <p className="text-[12px] text-[#888888]">当前筛选下暂无字幕句</p>
          </div>
        ) : (
          filteredSegments.map((seg) => (
            <TranscriptSegmentCard
              key={seg.id}
              segment={seg}
              fps={fps}
              isActive={seg.id === activeSegmentId}
              isFocused={seg.id === focusSegmentId}
              isEditing={seg.id === editingSegmentId}
              isRemarking={seg.id === remarkingSegmentId}
              isBusy={busySegmentIds.has(seg.id)}
              segmentRemarks={remarksBySegmentId.get(seg.id) ?? []}
              segmentMarkers={markersBySegmentId.get(seg.id) ?? []}
              selectedRemarkId={selectedRemarkId}
              registerRef={(el) => {
                if (el) segmentRefs.current.set(seg.id, el);
                else segmentRefs.current.delete(seg.id);
              }}
              onSeek={onSeek}
              onStartEdit={() => {
                setRemarkingSegmentId(null);
                setEditingSegmentId(seg.id);
              }}
              onCancelEdit={() => setEditingSegmentId(null)}
              onSaveEdit={async (editedText) => {
                await runSegmentMutation(seg.id, () =>
                  onUpdateSegment(seg.id, { editedText }),
                );
                setEditingSegmentId(null);
              }}
              onToggleApprove={() =>
                runSegmentMutation(seg.id, () =>
                  onUpdateSegment(seg.id, { approved: !seg.approved }),
                )
              }
              onToggleRemarkComposer={() => {
                setEditingSegmentId(null);
                setRemarkingSegmentId((prev) =>
                  prev === seg.id ? null : seg.id,
                );
              }}
              onCreateRemark={async (payload) => {
                const anchor: VideoTranscriptAnchor | AudioTranscriptAnchor =
                  isAudio
                    ? {
                        kind: 'audio-transcript',
                        segmentId: seg.id,
                        startMs: seg.startMs,
                        endMs: seg.endMs,
                        originalText: seg.originalText,
                        ...(seg.editedText
                          ? { editedText: seg.editedText }
                          : {}),
                      }
                    : {
                        kind: 'video-transcript',
                        segmentId: seg.id,
                        startMs: seg.startMs,
                        endMs: seg.endMs,
                        originalText: seg.originalText,
                        ...(seg.editedText
                          ? { editedText: seg.editedText }
                          : {}),
                      };
                await onCreateTranscriptRemark(seg, payload, anchor);
                setRemarkingSegmentId(null);
              }}
              onSelectRemark={onSelectRemark}
              onAnnotateFromMarker={onAnnotateFromMarker}
            />
          ))
        )}
      </div>
    </section>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  RemarkCategory,
  RemarkSeverity,
  TargetRecord,
  UpdateVideoSegmentRequest,
  VideoDataResponse,
  VideoSegmentRecord,
  VideoSegmentStats,
} from '@ars/core/types';
import {
  approveAllVideoSegments,
  createRemark,
  getVideoData,
  updateVideoSegment,
} from '../../lib/api';
import type { AsyncResource } from '../../types/workbench';

const EMPTY_STATS: VideoSegmentStats = {
  total: 0,
  approved: 0,
  edited: 0,
  unapprovedEdited: 0,
};

export interface UseVideoDataOptions {
  target: TargetRecord | null;
  onRemarkCreated: (remarkId: string) => Promise<void>;
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

export function useVideoData({
  target,
  onRemarkCreated,
  onNotify,
}: UseVideoDataOptions) {
  const targetId = target?.id ?? null;
  const activeTargetIdRef = useRef<string | null>(targetId);
  activeTargetIdRef.current = targetId;

  const [state, setState] = useState<AsyncResource<VideoDataResponse>>({
    status: 'loading',
  });

  const reload = useCallback(async (id: string) => {
    setState((prev) =>
      prev.status === 'ready' && prev.data.target.id === id
        ? prev
        : { status: 'loading' },
    );
    try {
      const data = await getVideoData(id);
      if (activeTargetIdRef.current !== id) return;
      setState({ status: 'ready', data });
    } catch (err) {
      if (activeTargetIdRef.current !== id) return;
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : '加载视频字幕与图钉失败',
      });
    }
  }, []);

  useEffect(() => {
    if (!targetId) {
      setState({ status: 'loading' });
      return;
    }
    void reload(targetId);
  }, [targetId, reload]);

  const updateSegment = useCallback(
    async (segmentId: string, payload: UpdateVideoSegmentRequest) => {
      if (!targetId) return;
      try {
        const res = await updateVideoSegment(targetId, segmentId, payload);
        setState((prev) =>
          prev.status !== 'ready'
            ? prev
            : {
                status: 'ready',
                data: {
                  ...prev.data,
                  segments: prev.data.segments.map((s) =>
                    s.id === segmentId ? res.segment : s,
                  ),
                  stats: res.stats,
                },
              },
        );
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : '更新字幕段失败');
      }
    },
    [targetId, onNotify],
  );

  const approveAll = useCallback(
    async (approved: boolean) => {
      if (!targetId) return;
      try {
        const res = await approveAllVideoSegments(targetId, { approved });
        setState((prev) =>
          prev.status !== 'ready'
            ? prev
            : {
                status: 'ready',
                data: {
                  ...prev.data,
                  segments: prev.data.segments.map((s) => ({ ...s, approved })),
                  stats: res.stats,
                },
              },
        );
        onNotify(
          'success',
          approved
            ? `已全部批准 ${res.stats.approved} 句文稿`
            : '已取消全部批准状态',
        );
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : '批量更新失败');
      }
    },
    [targetId, onNotify],
  );

  const createTranscriptRemark = useCallback(
    async (
      seg: VideoSegmentRecord,
      payload: {
        content: string;
        category: RemarkCategory;
        severity: RemarkSeverity;
      },
    ) => {
      if (!target) return;
      try {
        const created = await createRemark({
          targetId: target.id,
          category: payload.category,
          severity: payload.severity,
          routeOrRef: target.ref,
          anchor: {
            kind: 'video-transcript',
            segmentId: seg.id,
            startMs: seg.startMs,
            endMs: seg.endMs,
            originalText: seg.originalText,
            ...(seg.editedText ? { editedText: seg.editedText } : {}),
          },
          content: payload.content,
        });
        await onRemarkCreated(created.remark.id);
        onNotify('success', `已添加文稿批注 #${created.remark.seqNo}`);
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error ? err.message : '创建文稿批注失败',
        );
      }
    },
    [target, onRemarkCreated, onNotify],
  );

  return {
    state,
    segments: state.status === 'ready' ? state.data.segments : [],
    markers: state.status === 'ready' ? state.data.markers : [],
    stats: state.status === 'ready' ? state.data.stats : EMPTY_STATS,
    reload,
    updateSegment,
    approveAll,
    createTranscriptRemark,
  };
}

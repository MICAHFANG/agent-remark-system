import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioDataResponse,
  AudioTranscriptAnchor,
  RemarkCategory,
  RemarkSeverity,
  TargetRecord,
  UpdateVideoSegmentRequest,
  VideoDataResponse,
  VideoSegmentRecord,
  VideoSegmentStats,
  VideoTranscriptAnchor,
} from '@ars/core/types';
import {
  approveAllVideoSegments,
  createRemark,
  getAudioData,
  getVideoData,
  updateVideoSegment,
} from '../../lib/api';
import type { AsyncResource } from '../../types/workbench';

export type MediaKind = 'video' | 'audio';
export type MediaDataResponse = VideoDataResponse | AudioDataResponse;

const EMPTY_STATS: VideoSegmentStats = {
  total: 0,
  approved: 0,
  edited: 0,
  unapprovedEdited: 0,
};

const MEDIA_COPY: Record<
  MediaKind,
  {
    loadError: string;
    updateSegmentError: string;
    remarkCreatedLabel: string;
    remarkCreateError: string;
  }
> = {
  video: {
    loadError: '加载视频字幕与图钉失败',
    updateSegmentError: '更新字幕段失败',
    remarkCreatedLabel: '文稿批注',
    remarkCreateError: '创建文稿批注失败',
  },
  audio: {
    loadError: '加载音频文稿与图钉失败',
    updateSegmentError: '更新文稿段失败',
    remarkCreatedLabel: '音频文稿批注',
    remarkCreateError: '创建音频文稿批注失败',
  },
};

export interface UseMediaDataOptions {
  kind: MediaKind;
  target: TargetRecord | null;
  onRemarkCreated: (remarkId: string) => Promise<void>;
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

export function useMediaData({
  kind,
  target,
  onRemarkCreated,
  onNotify,
}: UseMediaDataOptions) {
  const targetId = target?.id ?? null;
  const activeTargetIdRef = useRef<string | null>(targetId);
  activeTargetIdRef.current = targetId;

  const [state, setState] = useState<AsyncResource<MediaDataResponse>>({
    status: 'loading',
  });

  const copy = MEDIA_COPY[kind];

  const reload = useCallback(
    async (id: string) => {
      setState((prev) =>
        prev.status === 'ready' && prev.data.target.id === id
          ? prev
          : { status: 'loading' },
      );
      try {
        const data =
          kind === 'audio' ? await getAudioData(id) : await getVideoData(id);
        if (activeTargetIdRef.current !== id) return;
        setState({ status: 'ready', data });
      } catch (err) {
        if (activeTargetIdRef.current !== id) return;
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : copy.loadError,
        });
      }
    },
    [kind, copy.loadError],
  );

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
        if (activeTargetIdRef.current !== targetId) return;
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
        onNotify(
          'error',
          err instanceof Error ? err.message : copy.updateSegmentError,
        );
      }
    },
    [targetId, onNotify, copy.updateSegmentError],
  );

  const approveAll = useCallback(
    async (approved: boolean) => {
      if (!targetId) return;
      try {
        const res = await approveAllVideoSegments(targetId, { approved });
        if (activeTargetIdRef.current !== targetId) return;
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
      providedAnchor?: VideoTranscriptAnchor | AudioTranscriptAnchor,
    ) => {
      if (!target) return;
      const expectedAnchorKind =
        kind === 'audio' ? 'audio-transcript' : 'video-transcript';
      const anchor: VideoTranscriptAnchor | AudioTranscriptAnchor =
        providedAnchor?.kind === expectedAnchorKind
          ? providedAnchor
          : {
              kind: expectedAnchorKind,
              segmentId: seg.id,
              startMs: seg.startMs,
              endMs: seg.endMs,
              originalText: seg.originalText,
              ...(seg.editedText ? { editedText: seg.editedText } : {}),
            };
      try {
        const created = await createRemark({
          targetId: target.id,
          category: payload.category,
          severity: payload.severity,
          routeOrRef: target.ref,
          anchor,
          content: payload.content,
        });
        await onRemarkCreated(created.remark.id);
        onNotify(
          'success',
          `已添加${copy.remarkCreatedLabel} #${created.remark.seqNo}`,
        );
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error ? err.message : copy.remarkCreateError,
        );
      }
    },
    [target, kind, onRemarkCreated, onNotify, copy],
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

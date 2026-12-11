import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  MAX_ATTACHMENTS_PER_REMARK,
  type RemarkCategory,
  type RemarkSeverity,
  type RemarkWithRelations,
  type TargetRecord,
  type VideoMarkerRecord,
  type VideoSegmentRecord,
} from '@ars/core/types';
import {
  createRemark,
  getVideoStreamUrl,
  type CreateRemarkInlineAttachment,
} from '../../lib/api';
import { clampNumber, type BoxRect } from '../../lib/composer-utils';
import {
  formatVideoTimeMs,
  msToVideoFrame,
  VIDEO_MARKER_META,
} from '../../lib/labels';
import type {
  AnnotationMode,
  DraftImageAttachment,
  FocusRequest,
  LightboxImage,
  VideoDraftAnchor,
} from '../../types/workbench';
import { MediaComposerPopover } from '../media/MediaComposerPopover';
import { MediaEmptyState } from '../media/MediaEmptyState';
import { useMediaData } from '../media/useMediaData';
import { VideoFrameOverlay } from './VideoFrameOverlay';
import { VideoTimeline } from './VideoTimeline';
import { VideoTranscriptPanel } from './VideoTranscriptPanel';
import { useVideoPlayback } from './useVideoPlayback';
import {
  captureVideoFrameSnapshot,
  computeContainedVideoRect,
  type VideoDragRegionState,
} from './video-utils';

export interface VideoReviewStageProps {
  target: TargetRecord | null;
  remarks: RemarkWithRelations[];
  annotationMode: AnnotationMode;
  showPins: boolean;
  selectedRemarkId: string | null;
  focusRequest: FocusRequest | null;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onRemarkCreated: (remarkId: string) => Promise<void>;
  onDeleteTarget?: (target: TargetRecord) => void;
  onOpenLightbox: (image: LightboxImage) => void;
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

interface VideoComposerState {
  anchor: VideoDraftAnchor;
  openedAt: number;
  initialContent?: string;
  sourceMarkerLabel?: string | null;
}

const DEFAULT_FPS = 24;
// Reserve 1 attachment slot for the auto-captured video frame snapshot
const MAX_VIDEO_MANUAL_ATTACHMENTS = Math.max(1, MAX_ATTACHMENTS_PER_REMARK - 1);

function computeVideoComposerAnchorRect(
  anchor: VideoDraftAnchor,
  videoRect: { left: number; top: number; width: number; height: number },
): BoxRect {
  if (anchor.kind === 'video-point') {
    const cx = videoRect.left + (anchor.xPct / 100) * videoRect.width;
    const cy = videoRect.top + (anchor.yPct / 100) * videoRect.height;
    return { x: cx - 14, y: cy - 14, width: 28, height: 28 };
  }
  return {
    x: videoRect.left + (anchor.xPct / 100) * videoRect.width,
    y: videoRect.top + (anchor.yPct / 100) * videoRect.height,
    width: (anchor.wPct / 100) * videoRect.width,
    height: (anchor.hPct / 100) * videoRect.height,
  };
}

export function VideoReviewStage({
  target,
  remarks,
  annotationMode,
  showPins,
  selectedRemarkId,
  focusRequest,
  onSelectRemark,
  onRemarkCreated,
  onDeleteTarget,
  onOpenLightbox,
  onNotify,
}: VideoReviewStageProps) {
  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 800, height: 450 });
  const [transcriptOpen, setTranscriptOpen] = useState(true);
  const [transcriptWidth, setTranscriptWidth] = useState(340);
  const [resizingTranscript, setResizingTranscript] = useState(false);

  const [dragRegion, setDragRegion] = useState<VideoDragRegionState | null>(
    null,
  );
  const [composer, setComposer] = useState<VideoComposerState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeFrameMarkerId, setActiveFrameMarkerId] = useState<string | null>(
    null,
  );

  const targetId = target?.id ?? null;
  const videoMeta = target?.meta?.kind === 'video' ? target.meta : null;
  const fps = videoMeta?.fps && videoMeta.fps > 0 ? videoMeta.fps : DEFAULT_FPS;

  const videoData = useMediaData({
    kind: 'video',
    target,
    onRemarkCreated,
    onNotify,
  });
  const playback = useVideoPlayback({
    target,
    fps,
    remarks,
    focusRequest,
    composerOpen: composer !== null,
    onBeforePlay: useCallback(() => {
      setComposer(null);
      setActiveFrameMarkerId(null);
    }, []),
  });

  useEffect(() => {
    setComposer(null);
    setDragRegion(null);
    setActiveFrameMarkerId(null);
  }, [targetId]);

  useEffect(() => {
    const el = videoStageRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) {
        setStageSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h },
        );
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [targetId, transcriptOpen, transcriptWidth]);

  useEffect(() => {
    if (!resizingTranscript) return;
    const handleMove = (event: MouseEvent) => {
      setTranscriptWidth((prev) => clampNumber(prev - event.movementX, 260, 480));
    };
    const handleUp = () => setResizingTranscript(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [resizingTranscript]);

  const targetRemarks = useMemo(
    () => (targetId ? remarks.filter((r) => r.targetId === targetId) : []),
    [remarks, targetId],
  );

  const renderedVideoRect = useMemo(
    () =>
      computeContainedVideoRect(
        stageSize.width,
        stageSize.height,
        playback.naturalSize.w,
        playback.naturalSize.h,
      ),
    [stageSize, playback.naturalSize],
  );

  const findSegmentAtTime = useCallback(
    (timeMs: number): VideoSegmentRecord | null =>
      videoData.segments.find((s) => timeMs >= s.startMs && timeMs <= s.endMs) ??
      null,
    [videoData.segments],
  );

  const clientToVideoPct = useCallback(
    (clientX: number, clientY: number) => {
      const container = videoStageRef.current;
      if (
        !container ||
        renderedVideoRect.width <= 0 ||
        renderedVideoRect.height <= 0
      ) {
        return null;
      }
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left - renderedVideoRect.left;
      const localY = clientY - rect.top - renderedVideoRect.top;
      return {
        xPct: clampNumber((localX / renderedVideoRect.width) * 100, 0, 100),
        yPct: clampNumber((localY / renderedVideoRect.height) * 100, 0, 100),
        inBounds:
          localX >= 0 &&
          localY >= 0 &&
          localX <= renderedVideoRect.width &&
          localY <= renderedVideoRect.height,
      };
    },
    [renderedVideoRect],
  );

  const handleVideoStageMouseDown = (
    event: ReactMouseEvent<HTMLDivElement>,
  ) => {
    if (!target || playback.videoStatus === 'error') return;
    if ((event.target as HTMLElement).closest('[data-ars-interactive="true"]')) {
      return;
    }
    setActiveFrameMarkerId(null);

    if (annotationMode === 'off') {
      if (composer) setComposer(null);
      else playback.togglePlay();
      return;
    }

    const pt = clientToVideoPct(event.clientX, event.clientY);
    if (!pt || !pt.inBounds) {
      setComposer(null);
      return;
    }

    playback.pauseVideo();
    const video = playback.videoRef.current;
    const exactTimeMs =
      video && Number.isFinite(video.currentTime)
        ? Math.round(video.currentTime * 1000)
        : playback.currentTimeMs;
    playback.setCurrentTimeMs(exactTimeMs);

    if (annotationMode === 'element') {
      const seg = findSegmentAtTime(exactTimeMs);
      setComposer({
        anchor: {
          kind: 'video-point',
          timeMs: exactTimeMs,
          frame: msToVideoFrame(exactTimeMs, fps),
          xPct: Number(pt.xPct.toFixed(2)),
          yPct: Number(pt.yPct.toFixed(2)),
          videoWidth: playback.naturalSize.w,
          videoHeight: playback.naturalSize.h,
          ...(seg
            ? {
                segmentId: seg.id,
                subtitleExcerpt: seg.editedText ?? seg.originalText,
              }
            : {}),
        },
        openedAt: Date.now(),
      });
      return;
    }

    if (annotationMode === 'region') {
      setComposer(null);
      setDragRegion({
        startXPct: pt.xPct,
        startYPct: pt.yPct,
        currentXPct: pt.xPct,
        currentYPct: pt.yPct,
      });
    }
  };

  const handleVideoStageMouseMove = (
    event: ReactMouseEvent<HTMLDivElement>,
  ) => {
    if (!dragRegion) return;
    const pt = clientToVideoPct(event.clientX, event.clientY);
    if (!pt) return;
    setDragRegion((prev) =>
      prev ? { ...prev, currentXPct: pt.xPct, currentYPct: pt.yPct } : null,
    );
  };

  const finishRegionDrag = () => {
    if (!dragRegion) return;
    const x1 = Math.min(dragRegion.startXPct, dragRegion.currentXPct);
    const y1 = Math.min(dragRegion.startYPct, dragRegion.currentYPct);
    const wPct = Math.abs(dragRegion.currentXPct - dragRegion.startXPct);
    const hPct = Math.abs(dragRegion.currentYPct - dragRegion.startYPct);
    setDragRegion(null);

    if (
      (wPct / 100) * renderedVideoRect.width < 10 ||
      (hPct / 100) * renderedVideoRect.height < 10
    ) {
      return;
    }

    const video = playback.videoRef.current;
    const exactTimeMs =
      video && Number.isFinite(video.currentTime)
        ? Math.round(video.currentTime * 1000)
        : playback.currentTimeMs;
    const seg = findSegmentAtTime(exactTimeMs);

    setComposer({
      anchor: {
        kind: 'video-region',
        timeMs: exactTimeMs,
        frame: msToVideoFrame(exactTimeMs, fps),
        xPct: Number(x1.toFixed(2)),
        yPct: Number(y1.toFixed(2)),
        wPct: Number(wPct.toFixed(2)),
        hPct: Number(hPct.toFixed(2)),
        videoWidth: playback.naturalSize.w,
        videoHeight: playback.naturalSize.h,
        ...(seg
          ? {
              segmentId: seg.id,
              subtitleExcerpt: seg.editedText ?? seg.originalText,
            }
          : {}),
      },
      openedAt: Date.now(),
    });
  };

  const handleAnnotateFromMarker = useCallback(
    (marker: VideoMarkerRecord) => {
      playback.pauseVideo();
      playback.seekToMs(marker.timeMs);
      setActiveFrameMarkerId(null);
      const seg = findSegmentAtTime(marker.timeMs);
      const meta = VIDEO_MARKER_META[marker.kind];

      setComposer({
        anchor: {
          kind: 'video-point',
          timeMs: marker.timeMs,
          frame: marker.frame ?? msToVideoFrame(marker.timeMs, fps),
          xPct: Number((marker.xPct ?? 50).toFixed(2)),
          yPct: Number((marker.yPct ?? 50).toFixed(2)),
          videoWidth: playback.naturalSize.w,
          videoHeight: playback.naturalSize.h,
          ...(seg
            ? {
                segmentId: seg.id,
                subtitleExcerpt: seg.editedText ?? seg.originalText,
              }
            : {}),
        },
        openedAt: Date.now(),
        initialContent: `[${meta.label}] ${marker.label}：`,
        sourceMarkerLabel: `${meta.label} · ${marker.label}`,
      });
    },
    [
      playback.pauseVideo,
      playback.seekToMs,
      playback.naturalSize.w,
      playback.naturalSize.h,
      findSegmentAtTime,
      fps,
    ],
  );

  const handleSubmitFrameRemark = async (payload: {
    content: string;
    category: RemarkCategory;
    severity: RemarkSeverity;
    attachments: DraftImageAttachment[];
  }) => {
    if (!target || !composer || submitting) return;
    setSubmitting(true);
    try {
      const snapshot = captureVideoFrameSnapshot(
        playback.videoRef.current,
        composer.anchor.timeMs,
      );
      const attachments: CreateRemarkInlineAttachment[] = [
        ...(snapshot ? [snapshot] : []),
        ...payload.attachments.map((att) => ({
          dataUrl: att.dataUrl,
          filename: att.filename,
          kind: att.kind,
        })),
      ];

      const created = await createRemark({
        targetId: target.id,
        category: payload.category,
        severity: payload.severity,
        routeOrRef: target.ref,
        anchor: composer.anchor,
        content: payload.content,
        attachments: attachments.length > 0 ? attachments : undefined,
      });

      setComposer(null);
      await onRemarkCreated(created.remark.id);
      onNotify(
        'success',
        snapshot
          ? `已添加画面批注 #${created.remark.seqNo}（含当前帧快照）`
          : `已添加画面批注 #${created.remark.seqNo}`,
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : '保存视频批注失败',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const visibleFrameRemarks = useMemo(() => {
    if (!showPins) return [];
    return targetRemarks.filter((remark) => {
      if (
        remark.anchor.kind !== 'video-point' &&
        remark.anchor.kind !== 'video-region'
      ) {
        return false;
      }
      if (remark.id === selectedRemarkId) return true;
      return Math.abs(remark.anchor.timeMs - playback.currentTimeMs) <= 1200;
    });
  }, [showPins, targetRemarks, selectedRemarkId, playback.currentTimeMs]);

  const visibleFrameMarkers = useMemo(() => {
    if (!showPins) return [];
    return videoData.markers.filter(
      (marker) =>
        marker.xPct != null &&
        marker.yPct != null &&
        Math.abs(marker.timeMs - playback.currentTimeMs) <= 1500,
    );
  }, [showPins, videoData.markers, playback.currentTimeMs]);

  if (!target) {
    return <MediaEmptyState kind="video" onNotify={onNotify} />;
  }

  const streamUrl = `${getVideoStreamUrl(target.id)}?v=${playback.videoReloadKey}`;
  const cursorClass =
    annotationMode === 'off' ? 'cursor-pointer' : 'cursor-crosshair';

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222] overflow-hidden">
      {/* 40px Stage Control Bar */}
      <div className="h-[40px] shrink-0 px-3.5 bg-[#111111] border-b border-[#222222] flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="ars-route-pill" title={target.ref}>
            <Film className="w-3.5 h-3.5 text-[#888888] shrink-0" />
            <span className="truncate max-w-[240px]">{target.title}</span>
          </div>
          <span className="ars-font-dot text-[11px] text-[#777777] px-2 py-0.5 rounded-[4px] bg-[#101010] border border-[#333333] shrink-0">
            {playback.naturalSize.w}×{playback.naturalSize.h} ·{' '}
            {fps.toFixed(fps % 1 === 0 ? 0 : 2)}fps
          </span>
          <span className="text-[11px] text-[#777777] hidden 2xl:inline truncate">
            Space 播放/暂停 · C 画面打点 · R 框选画面
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTranscriptOpen((prev) => !prev)}
            title={transcriptOpen ? '收起同步文稿栏' : '展开同步文稿栏'}
            className={`inline-flex items-center gap-1.5 h-[26px] px-2 rounded-[4px] border text-[11px] transition-colors ${
              transcriptOpen
                ? 'bg-[#252525] border-[#444444] text-[#f5f5f5]'
                : 'bg-[#101010] border-[#333333] text-[#888888] hover:text-[#f5f5f5]'
            }`}
          >
            {transcriptOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            <span>同步文稿</span>
            {videoData.stats.total > 0 && (
              <span className="ars-font-dot text-[10px] text-[#6cc794]">
                {videoData.stats.approved}/{videoData.stats.total}
              </span>
            )}
          </button>

          {onDeleteTarget && (
            <button
              type="button"
              onClick={() => onDeleteTarget(target)}
              title={`删除视频产物 ${target.title}`}
              aria-label={`删除视频产物 ${target.title}`}
              className="ars-icon-btn hover:text-[#f3b2b2]"
            >
              <Trash2 className="w-[14px] h-[14px]" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {/* Stage-Internal Split: Left (Video + Timeline) | Right (Synchronized Transcript) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {videoData.state.status === 'error' && (
            <div className="px-3.5 py-2 bg-[#231414] border-b border-[#b85c5c]/60 flex items-center justify-between gap-2 text-[11px] text-[#f3b2b2] shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  字幕与高光图钉加载失败：{videoData.state.message}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void videoData.reload(target.id)}
                className="ars-action-link !text-[10px] !py-[2px] !px-2 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>重试</span>
              </button>
            </div>
          )}

          {/* Video Frame Canvas Viewport */}
          <div
            ref={videoStageRef}
            onMouseDown={handleVideoStageMouseDown}
            onMouseMove={handleVideoStageMouseMove}
            onMouseUp={finishRegionDrag}
            onMouseLeave={finishRegionDrag}
            className={`relative flex-1 min-h-0 overflow-hidden bg-[#080808] ars-canvas-grid flex items-center justify-center select-none ${cursorClass}`}
          >
            <video
              ref={playback.videoRef}
              key={`${target.id}-${playback.videoReloadKey}`}
              src={streamUrl}
              preload="metadata"
              playsInline
              onLoadedMetadata={(e) =>
                playback.handleLoadedMetadata(e.currentTarget)
              }
              onCanPlay={() => playback.setVideoStatus('ready')}
              onPlay={() => playback.setIsPlaying(true)}
              onPause={() => playback.setIsPlaying(false)}
              onEnded={() => playback.setIsPlaying(false)}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                if (Number.isFinite(t)) {
                  playback.setCurrentTimeMs(Math.round(t * 1000));
                }
              }}
              onSeeked={(e) => {
                const t = e.currentTarget.currentTime;
                if (Number.isFinite(t)) {
                  playback.setCurrentTimeMs(Math.round(t * 1000));
                }
              }}
              onError={() => playback.setVideoStatus('error')}
              className="w-full h-full object-contain pointer-events-none"
            />

            {playback.videoStatus === 'loading' && (
              <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
                <div className="flex items-center gap-2 px-3.5 py-2 rounded-[6px] bg-[#111111]/95 border border-[#333333] text-[12px] text-[#f5f5f5]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#888888]" />
                  <span>正在缓冲视频流与元数据...</span>
                </div>
              </div>
            )}

            {playback.videoStatus === 'error' && (
              <div className="absolute inset-0 flex items-center justify-center z-20 p-6 bg-[#0a0a0a]/90">
                <div className="max-w-sm rounded-[10px] border border-[#b85c5c] bg-[#111111] p-5 text-center space-y-3">
                  <AlertTriangle className="w-7 h-7 text-[#f3b2b2] mx-auto" />
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-[#f5f5f5]">
                      视频流加载失败
                    </p>
                    <p className="text-[11px] text-[#888888] leading-relaxed break-all">
                      无法读取本地视频文件{' '}
                      <code className="font-mono text-[#cccccc]">
                        {target.ref}
                      </code>
                      ，请确认文件存在且编码受浏览器支持（MP4/H.264/WebM）。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      playback.retryVideo();
                    }}
                    className="ars-btn-secondary mx-auto"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>重试加载视频</span>
                  </button>
                </div>
              </div>
            )}

            {playback.videoStatus === 'ready' &&
              !playback.isPlaying &&
              annotationMode === 'off' &&
              !composer && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-12 h-12 rounded-full bg-[#000000]/65 border border-[#f5f5f5]/45 flex items-center justify-center text-[#ffffff] backdrop-blur-[2px]">
                    <Play className="w-5 h-5 translate-x-[1px]" />
                  </div>
                </div>
              )}

            <VideoFrameOverlay
              rect={renderedVideoRect}
              dragRegion={dragRegion}
              draftAnchor={composer?.anchor ?? null}
              remarks={visibleFrameRemarks}
              markers={visibleFrameMarkers}
              selectedRemarkId={selectedRemarkId}
              pulsingRemarkId={playback.pulsingRemarkId}
              activeMarkerId={activeFrameMarkerId}
              onSelectRemark={(remark, timeMs) => {
                playback.pauseVideo();
                playback.seekToMs(timeMs);
                onSelectRemark(remark);
              }}
              onToggleMarker={(markerId) => {
                if (markerId) playback.pauseVideo();
                setActiveFrameMarkerId(markerId);
              }}
              onAnnotateFromMarker={handleAnnotateFromMarker}
            />

            {composer && (
              <MediaComposerPopover
                anchorRect={computeVideoComposerAnchorRect(
                  composer.anchor,
                  renderedVideoRect,
                )}
                viewportSize={stageSize}
                openedAt={composer.openedAt}
                width={328}
                dotClassName="bg-[#f5f5f5]"
                dialogLabel="新建视频画面批注"
                textareaLabel="画面批注内容"
                title={
                  composer.anchor.kind === 'video-point'
                    ? '画面打点批注'
                    : '画面框选批注'
                }
                timecodeBadge={`${formatVideoTimeMs(composer.anchor.timeMs)}${
                  composer.anchor.frame != null ? ` · F${composer.anchor.frame}` : ''
                }`}
                contextBanner={
                  composer.sourceMarkerLabel
                    ? `基于图钉：${composer.sourceMarkerLabel}`
                    : composer.anchor.subtitleExcerpt
                      ? `当前字幕：「${composer.anchor.subtitleExcerpt}」`
                      : null
                }
                placeholder="描述画面修改意见…（输入 c 选分类、p 选优先级，支持 ⌘V 贴参考图）"
                footerHint={
                  composer.anchor.kind === 'video-point'
                    ? `点选 (${composer.anchor.xPct.toFixed(0)}%, ${composer.anchor.yPct.toFixed(0)}%)`
                    : `框选 ${composer.anchor.wPct.toFixed(0)}%×${composer.anchor.hPct.toFixed(0)}%`
                }
                microBarStatus={
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#6cc794] shrink-0 select-none">
                    <Camera className="w-3 h-3" />
                    <span>自动截帧</span>
                  </span>
                }
                microBarDragStatus={
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#6cc794] shrink-0 select-none">
                    <Camera className="w-3 h-3" />
                    <span>松开贴图</span>
                  </span>
                }
                defaultCategory="visual"
                initialContent={composer.initialContent}
                maxAttachments={MAX_VIDEO_MANUAL_ATTACHMENTS}
                attachmentLimitMessage={`除自动截帧外最多可附加 ${MAX_VIDEO_MANUAL_ATTACHMENTS} 张参考图`}
                submitting={submitting}
                onCancel={() => setComposer(null)}
                onSubmit={handleSubmitFrameRemark}
                onOpenLightbox={onOpenLightbox}
                onNotify={onNotify}
              />
            )}
          </div>

          <VideoTimeline
            currentTimeMs={playback.currentTimeMs}
            durationMs={playback.durationMs}
            fps={fps}
            isPlaying={playback.isPlaying}
            playbackRate={playback.playbackRate}
            muted={playback.muted}
            markers={videoData.markers}
            remarks={targetRemarks}
            selectedRemarkId={selectedRemarkId}
            onTogglePlay={playback.togglePlay}
            onSeek={playback.seekToMs}
            onStepFrame={playback.stepFrame}
            onJumpSeconds={playback.jumpSeconds}
            onChangePlaybackRate={playback.setPlaybackRate}
            onToggleMute={() => playback.setMuted((prev) => !prev)}
            onSelectRemark={(remark) => {
              playback.pauseVideo();
              onSelectRemark(remark);
            }}
            onAnnotateFromMarker={handleAnnotateFromMarker}
          />
        </div>

        {transcriptOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整文稿面板宽度"
              onMouseDown={(event) => {
                event.preventDefault();
                setResizingTranscript(true);
              }}
              className="w-[4px] shrink-0 cursor-col-resize bg-transparent hover:bg-[#555555]/50 transition-colors"
            />
            <div
              style={{ width: `${transcriptWidth}px` }}
              className="shrink-0 min-h-0 h-full"
            >
              <VideoTranscriptPanel
                segments={videoData.segments}
                stats={videoData.stats}
                markers={videoData.markers}
                remarks={targetRemarks}
                currentTimeMs={playback.currentTimeMs}
                fps={fps}
                selectedRemarkId={selectedRemarkId}
                focusSegmentId={focusRequest?.segmentId ?? null}
                focusNonce={focusRequest?.nonce ?? 0}
                loading={videoData.state.status === 'loading'}
                onSeek={playback.seekToMs}
                onUpdateSegment={videoData.updateSegment}
                onApproveAll={videoData.approveAll}
                onCreateTranscriptRemark={videoData.createTranscriptRemark}
                onSelectRemark={(remark) => {
                  playback.pauseVideo();
                  onSelectRemark(remark);
                }}
                onAnnotateFromMarker={handleAnnotateFromMarker}
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}

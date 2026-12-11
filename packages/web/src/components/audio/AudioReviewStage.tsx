import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  AudioLines,
  Loader2,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react';
import type {
  RemarkCategory,
  RemarkSeverity,
  RemarkWithRelations,
  TargetRecord,
  VideoMarkerRecord,
  VideoSegmentRecord,
} from '@ars/core/types';
import {
  createRemark,
  getAudioStreamUrl,
  type CreateRemarkInlineAttachment,
} from '../../lib/api';
import { clampNumber, type BoxRect } from '../../lib/composer-utils';
import {
  formatAudioDurationDelta,
  formatAudioTechMeta,
  formatVideoTimeMs,
  VIDEO_MARKER_META,
} from '../../lib/labels';
import type {
  AnnotationMode,
  AudioDraftAnchor,
  DraftImageAttachment,
  FocusRequest,
  LightboxImage,
} from '../../types/workbench';
import { MediaComposerPopover } from '../media/MediaComposerPopover';
import { MediaEmptyState } from '../media/MediaEmptyState';
import { useMediaData } from '../media/useMediaData';
import { VideoTranscriptPanel } from '../video/VideoTranscriptPanel';
import { AudioTransportBar } from './AudioTransportBar';
import { AudioWaveformCanvas } from './AudioWaveformCanvas';
import { useAudioPlayback } from './useAudioPlayback';
import { useAudioWaveform } from './useAudioWaveform';

export interface AudioReviewStageProps {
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

interface AudioComposerState {
  anchor: AudioDraftAnchor;
  openedAt: number;
  initialContent?: string;
  sourceMarkerLabel?: string | null;
}

function computeAudioComposerAnchorRect(
  anchor: AudioDraftAnchor,
  waveformRect: BoxRect,
  durationMs: number,
): BoxRect {
  const safeDuration = Math.max(durationMs, 1);
  if (anchor.kind === 'audio-point') {
    const ratio = clampNumber(anchor.timeMs / safeDuration, 0, 1);
    const cx = waveformRect.x + ratio * waveformRect.width;
    const cy = waveformRect.y + waveformRect.height * 0.55;
    return { x: cx - 10, y: cy - 10, width: 20, height: 20 };
  }
  const startRatio = clampNumber(anchor.startMs / safeDuration, 0, 1);
  const endRatio = clampNumber(anchor.endMs / safeDuration, startRatio, 1);
  const x1 = waveformRect.x + startRatio * waveformRect.width;
  const x2 = waveformRect.x + endRatio * waveformRect.width;
  return {
    x: x1,
    y: waveformRect.y + 20,
    width: Math.max(16, x2 - x1),
    height: Math.max(40, waveformRect.height - 24),
  };
}

export function AudioReviewStage({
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
}: AudioReviewStageProps) {
  const stageRef = useRef<HTMLElement | null>(null);
  const waveformSurfaceRef = useRef<HTMLDivElement | null>(null);

  const [stageSize, setStageSize] = useState({ width: 880, height: 640 });
  const [waveformRect, setWaveformRect] = useState<BoxRect>({
    x: 68,
    y: 72,
    width: 780,
    height: 136,
  });
  const [composer, setComposer] = useState<AudioComposerState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const targetId = target?.id ?? null;
  const audioMeta = target?.meta?.kind === 'audio' ? target.meta : null;

  const audioData = useMediaData({
    kind: 'audio',
    target,
    onRemarkCreated,
    onNotify,
  });
  const playback = useAudioPlayback({
    target,
    remarks,
    focusRequest,
    composerOpen: composer !== null,
  });

  const waveform = useAudioWaveform({
    targetId,
    sizeBytes: audioMeta?.sizeBytes,
    reloadKey: playback.audioReloadKey,
  });

  useEffect(() => {
    setComposer(null);
  }, [targetId]);

  // Measure stage & waveform rect relative to stage so composer popover anchors accurately
  const measureGeometry = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const stageBox = stageEl.getBoundingClientRect();
    if (stageBox.width > 0 && stageBox.height > 0) {
      setStageSize((prev) =>
        prev.width === Math.round(stageBox.width) &&
        prev.height === Math.round(stageBox.height)
          ? prev
          : {
              width: Math.round(stageBox.width),
              height: Math.round(stageBox.height),
            },
      );
    }

    const waveEl = waveformSurfaceRef.current;
    if (waveEl) {
      const waveBox = waveEl.getBoundingClientRect();
      const nextRect: BoxRect = {
        x: Math.round(waveBox.left - stageBox.left),
        y: Math.round(waveBox.top - stageBox.top),
        width: Math.round(waveBox.width),
        height: Math.round(waveBox.height),
      };
      setWaveformRect((prev) =>
        prev.x === nextRect.x &&
        prev.y === nextRect.y &&
        prev.width === nextRect.width &&
        prev.height === nextRect.height
          ? prev
          : nextRect,
      );
    }
  }, []);

  useEffect(() => {
    measureGeometry();
    const ro = new ResizeObserver(measureGeometry);
    if (stageRef.current) ro.observe(stageRef.current);
    if (waveformSurfaceRef.current) ro.observe(waveformSurfaceRef.current);
    window.addEventListener('resize', measureGeometry);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureGeometry);
    };
  }, [measureGeometry, targetId, audioData.state.status]);

  const targetRemarks = useMemo(
    () => (targetId ? remarks.filter((r) => r.targetId === targetId) : []),
    [remarks, targetId],
  );

  const findSegmentAtTime = useCallback(
    (timeMs: number): VideoSegmentRecord | null =>
      audioData.segments.find((s) => timeMs >= s.startMs && timeMs <= s.endMs) ??
      null,
    [audioData.segments],
  );

  const findSegmentOverlap = useCallback(
    (startMs: number, endMs: number): VideoSegmentRecord | null => {
      const mid = (startMs + endMs) / 2;
      return (
        audioData.segments.find((s) => mid >= s.startMs && mid <= s.endMs) ??
        audioData.segments.find((s) => s.endMs >= startMs && s.startMs <= endMs) ??
        null
      );
    },
    [audioData.segments],
  );

  const handlePickPoint = useCallback(
    (timeMs: number) => {
      measureGeometry();
      const seg = findSegmentAtTime(timeMs);
      setComposer({
        anchor: {
          kind: 'audio-point',
          timeMs,
          ...(seg
            ? {
                segmentId: seg.id,
                subtitleExcerpt: seg.editedText ?? seg.originalText,
              }
            : {}),
        },
        openedAt: Date.now(),
      });
    },
    [findSegmentAtTime, measureGeometry],
  );

  const handlePickRegion = useCallback(
    (startMs: number, endMs: number) => {
      measureGeometry();
      const seg = findSegmentOverlap(startMs, endMs);
      setComposer({
        anchor: {
          kind: 'audio-region',
          startMs,
          endMs,
          ...(seg
            ? {
                segmentId: seg.id,
                subtitleExcerpt: seg.editedText ?? seg.originalText,
              }
            : {}),
        },
        openedAt: Date.now(),
      });
    },
    [findSegmentOverlap, measureGeometry],
  );

  const handleAnnotateFromMarker = useCallback(
    (marker: VideoMarkerRecord) => {
      measureGeometry();
      playback.pauseAudio();
      playback.seekToMs(marker.timeMs);
      const seg = findSegmentAtTime(marker.timeMs);
      const meta = VIDEO_MARKER_META[marker.kind];

      setComposer({
        anchor: {
          kind: 'audio-point',
          timeMs: marker.timeMs,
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
    [playback.pauseAudio, playback.seekToMs, findSegmentAtTime, measureGeometry],
  );

  const handleSubmitWaveformRemark = async (payload: {
    content: string;
    category: RemarkCategory;
    severity: RemarkSeverity;
    attachments: DraftImageAttachment[];
  }) => {
    if (!target || !composer || submitting) return;
    setSubmitting(true);
    try {
      const attachments: CreateRemarkInlineAttachment[] = payload.attachments.map(
        (att) => ({
          dataUrl: att.dataUrl,
          filename: att.filename,
          kind: att.kind,
        }),
      );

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
        composer.anchor.kind === 'audio-region'
          ? `已添加波形区间批注 #${created.remark.seqNo}`
          : `已添加波形打点批注 #${created.remark.seqNo}`,
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : '保存音频批注失败',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!target) {
    return <MediaEmptyState kind="audio" onNotify={onNotify} />;
  }

  const streamUrl = `${getAudioStreamUrl(target.id)}?v=${playback.audioReloadKey}`;
  const techMetaText = formatAudioTechMeta(audioMeta);
  const isLoopingComposerRegion =
    composer?.anchor.kind === 'audio-region' &&
    playback.loopRegion !== null &&
    Math.abs(playback.loopRegion.startMs - composer.anchor.startMs) < 30 &&
    Math.abs(playback.loopRegion.endMs - composer.anchor.endMs) < 30;

  return (
    <main
      ref={stageRef}
      className="relative flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222] overflow-hidden"
    >
      {/* Hidden native <audio> player */}
      <audio
        ref={playback.audioRef}
        key={`${target.id}-${playback.audioReloadKey}`}
        src={streamUrl}
        preload="metadata"
        onLoadedMetadata={(e) => playback.handleLoadedMetadata(e.currentTarget)}
        onDurationChange={(e) => playback.handleDurationChange(e.currentTarget)}
        onCanPlay={() => playback.setAudioStatus('ready')}
        onPlay={() => playback.setIsPlaying(true)}
        onPause={() => playback.setIsPlaying(false)}
        onEnded={playback.handleEnded}
        onTimeUpdate={(e) => playback.handleTimeUpdate(e.currentTarget)}
        onSeeked={(e) => {
          const t = e.currentTarget.currentTime;
          if (Number.isFinite(t)) {
            playback.setCurrentTimeMs(Math.round(t * 1000));
          }
        }}
        onError={() => playback.setAudioStatus('error')}
      />

      {/* 40px Stage Control Bar */}
      <div className="h-[40px] shrink-0 px-3.5 bg-[#111111] border-b border-[#222222] flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="ars-route-pill" title={target.ref}>
            <AudioLines className="w-3.5 h-3.5 text-[#888888] shrink-0" />
            <span className="truncate max-w-[260px]">{target.title}</span>
          </div>
          {techMetaText && (
            <span className="ars-font-dot text-[11px] text-[#777777] px-2 py-0.5 rounded-[4px] bg-[#101010] border border-[#333333] shrink-0">
              {techMetaText}
            </span>
          )}
          <span className="text-[11px] text-[#777777] hidden 2xl:inline truncate">
            Space 播放/暂停 · C 波形打点 · R 框选区间
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {audioData.stats.total > 0 && (
            <span className="ars-font-dot text-[10px] px-2 py-0.5 rounded-[4px] bg-[#14271d] border border-[#16884c]/60 text-[#6cc794] shrink-0">
              文稿 {audioData.stats.approved}/{audioData.stats.total}
            </span>
          )}
          {onDeleteTarget && (
            <button
              type="button"
              onClick={() => onDeleteTarget(target)}
              title={`删除音频产物 ${target.title}`}
              aria-label={`删除音频产物 ${target.title}`}
              className="ars-icon-btn hover:text-[#f3b2b2]"
            >
              <Trash2 className="w-[14px] h-[14px]" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {/* Audio Data Error Banner (non-blocking) */}
      {audioData.state.status === 'error' && (
        <div className="px-3.5 py-2 bg-[#231414] border-b border-[#b85c5c]/60 flex items-center justify-between gap-2 text-[11px] text-[#f3b2b2] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              音频文稿与高光图钉加载失败：{audioData.state.message}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void audioData.reload(target.id)}
            className="ars-action-link !text-[10px] !py-[2px] !px-2 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>重试</span>
          </button>
        </div>
      )}

      {/* Top Section: Full-width Waveform Canvas + Compact Transport Bar */}
      <div className="relative shrink-0 border-b border-[#222222] bg-[#0c0c0c]">
        <AudioWaveformCanvas
          peaks={waveform.peaks}
          waveformStatus={waveform.status}
          isFallbackWaveform={waveform.isFallback}
          fallbackReason={waveform.fallbackReason}
          currentTimeMs={playback.currentTimeMs}
          durationMs={playback.durationMs}
          annotationMode={annotationMode}
          showPins={showPins}
          markers={audioData.markers}
          remarks={targetRemarks}
          selectedRemarkId={selectedRemarkId}
          pulsingRemarkId={playback.pulsingRemarkId}
          focusedRange={playback.focusedRange}
          draftAnchor={composer?.anchor ?? null}
          loopRegion={playback.loopRegion}
          waveformSurfaceRef={waveformSurfaceRef}
          onSeek={playback.seekToMs}
          onPause={playback.pauseAudio}
          onPickPoint={handlePickPoint}
          onPickRegion={handlePickRegion}
          onSelectRemark={(remark) => onSelectRemark(remark)}
          onToggleLoopRegion={playback.toggleLoopRegion}
          onAnnotateFromMarker={handleAnnotateFromMarker}
        />

        {/* Audio Loading Overlay */}
        {playback.audioStatus === 'loading' && (
          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[44px] flex items-center justify-center z-10">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-[6px] bg-[#111111]/95 border border-[#333333] text-[12px] text-[#f5f5f5]">
              <Loader2 className="w-4 h-4 animate-spin text-[#6cc794]" />
              <span>正在缓冲音频流与元数据...</span>
            </div>
          </div>
        )}

        {/* Audio Stream Error Overlay */}
        {playback.audioStatus === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center z-20 p-4 bg-[#0a0a0a]/92">
            <div className="max-w-md w-full rounded-[10px] border border-[#b85c5c] bg-[#111111] p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <AlertTriangle className="w-6 h-6 text-[#f3b2b2] shrink-0" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[13px] font-semibold text-[#f5f5f5]">
                    音频流加载失败
                  </p>
                  <p className="text-[11px] text-[#888888] truncate">
                    无法读取本地音频文件 <code className="font-mono text-[#cccccc]">{target.ref}</code>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => playback.retryAudio()}
                className="ars-btn-secondary shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重试</span>
              </button>
            </div>
          </div>
        )}

        <AudioTransportBar
          currentTimeMs={playback.currentTimeMs}
          durationMs={playback.durationMs}
          isPlaying={playback.isPlaying}
          disabled={playback.audioStatus === 'error'}
          playbackRate={playback.playbackRate}
          muted={playback.muted}
          volume={playback.volume}
          loopRegion={playback.loopRegion}
          onTogglePlay={playback.togglePlay}
          onStepMs={playback.stepMs}
          onChangePlaybackRate={playback.setPlaybackRate}
          onToggleMute={() => playback.setMuted((prev) => !prev)}
          onChangeVolume={(next) => {
            playback.setVolume(next);
            if (next > 0 && playback.muted) {
              playback.setMuted(false);
            }
          }}
          onPause={playback.pauseAudio}
          onStartLoopRegion={playback.startLoopRegion}
          onClearLoopRegion={playback.clearLoopRegion}
        />
      </div>

      {/* Bottom Section (Full-Width Flex-1): Reused Synchronized Transcript Panel */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <VideoTranscriptPanel
          targetKind="audio"
          segments={audioData.segments}
          stats={audioData.stats}
          markers={audioData.markers}
          remarks={targetRemarks}
          currentTimeMs={playback.currentTimeMs}
          fps={null}
          selectedRemarkId={selectedRemarkId}
          focusSegmentId={focusRequest?.segmentId ?? null}
          focusNonce={focusRequest?.nonce ?? 0}
          loading={audioData.state.status === 'loading'}
          onSeek={playback.seekToMs}
          onUpdateSegment={audioData.updateSegment}
          onApproveAll={audioData.approveAll}
          onCreateTranscriptRemark={audioData.createTranscriptRemark}
          onSelectRemark={(remark) => {
            playback.pauseAudio();
            onSelectRemark(remark);
          }}
          onAnnotateFromMarker={handleAnnotateFromMarker}
        />
      </div>

      {/* Anchor-Nearest Waveform Composer Popover */}
      {composer && (
        <MediaComposerPopover
          anchorRect={computeAudioComposerAnchorRect(
            composer.anchor,
            waveformRect,
            playback.durationMs,
          )}
          viewportSize={stageSize}
          openedAt={composer.openedAt}
          width={356}
          dotClassName="bg-[#6cc794]"
          dialogLabel="新建音频波形批注"
          textareaLabel="音频批注内容"
          title={composer.anchor.kind === 'audio-point' ? '波形打点' : '波形区间'}
          timecodeBadge={
            composer.anchor.kind === 'audio-point'
              ? formatVideoTimeMs(composer.anchor.timeMs)
              : `${formatVideoTimeMs(composer.anchor.startMs)}–${formatVideoTimeMs(composer.anchor.endMs)}`
          }
          headerExtra={
            composer.anchor.kind === 'audio-region' ? (
              <button
                type="button"
                onClick={() => {
                  if (composer.anchor.kind === 'audio-region') {
                    playback.toggleLoopRegion(
                      composer.anchor.startMs,
                      composer.anchor.endMs,
                    );
                  }
                }}
                title={
                  isLoopingComposerRegion
                    ? '停止循环试听此区间'
                    : '循环试听此区间'
                }
                className={`inline-flex items-center gap-1 h-[22px] px-1.5 rounded-[3px] border text-[10px] font-medium transition-colors ${
                  isLoopingComposerRegion
                    ? 'bg-[#14271d] border-[#16884c] text-[#6cc794]'
                    : 'bg-[#1a1a1a] border-[#3a3a3a] text-[#cccccc] hover:border-[#6cc794] hover:text-[#6cc794]'
                }`}
              >
                <Repeat className="w-3 h-3" />
                <span>
                  {isLoopingComposerRegion ? '停止循环' : '循环试听此区间'}
                </span>
              </button>
            ) : null
          }
          contextBanner={
            composer.sourceMarkerLabel
              ? `基于图钉：${composer.sourceMarkerLabel}`
              : composer.anchor.subtitleExcerpt
                ? `对应文稿：「${composer.anchor.subtitleExcerpt}」`
                : null
          }
          placeholder="输入对这段音频的修改意见（语速、重音、杂音、口误等）… 输入 c 分类、p 优先级"
          footerHint={
            composer.anchor.kind === 'audio-point'
              ? `时刻 ${formatVideoTimeMs(composer.anchor.timeMs)}`
              : `时长 ${formatAudioDurationDelta(composer.anchor.endMs - composer.anchor.startMs)}`
          }
          microBarStatus={
            <span className="text-[10px] text-[#777777] shrink-0 select-none">
              ⌘V 可贴参考图
            </span>
          }
          defaultCategory={composer.anchor.subtitleExcerpt ? 'copy' : 'other'}
          initialContent={composer.initialContent}
          submitting={submitting}
          onCancel={() => setComposer(null)}
          onSubmit={handleSubmitWaveformRemark}
          onOpenLightbox={onOpenLightbox}
          onNotify={onNotify}
        />
      )}
    </main>
  );
}

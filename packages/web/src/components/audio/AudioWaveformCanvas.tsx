import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Bookmark,
  Loader2,
  MessageSquarePlus,
  Repeat,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  RemarkWithRelations,
  VideoMarkerRecord,
} from '@ars/core/types';
import { clampNumber } from '../../lib/composer-utils';
import {
  formatAudioDurationDelta,
  formatVideoTimeMs,
  getAudioAnchorRange,
  getAudioAnchorTimeMs,
  VIDEO_MARKER_META,
} from '../../lib/labels';
import type { AnnotationMode, AudioDraftAnchor } from '../../types/workbench';
import type { AudioLoopRegion } from './useAudioPlayback';
import {
  CANVAS_HEIGHT,
  drawAudioWaveform,
  type ParsedAudioRemarkTrackItem,
} from './waveform-draw';

export interface AudioWaveformCanvasProps {
  peaks: number[];
  waveformStatus: 'idle' | 'loading' | 'ready';
  isFallbackWaveform: boolean;
  fallbackReason: string | null;
  currentTimeMs: number;
  durationMs: number;
  annotationMode: AnnotationMode;
  showPins: boolean;
  markers: VideoMarkerRecord[];
  remarks: RemarkWithRelations[];
  selectedRemarkId: string | null;
  pulsingRemarkId: string | null;
  focusedRange: AudioLoopRegion | null;
  draftAnchor: AudioDraftAnchor | null;
  loopRegion: AudioLoopRegion | null;
  waveformSurfaceRef: React.RefObject<HTMLDivElement | null>;
  onSeek: (timeMs: number) => void;
  onPause: () => void;
  onPickPoint: (timeMs: number) => void;
  onPickRegion: (startMs: number, endMs: number) => void;
  onSelectRemark: (remark: RemarkWithRelations, timeMs: number) => void;
  onToggleLoopRegion: (startMs: number, endMs: number) => void;
  onAnnotateFromMarker: (marker: VideoMarkerRecord) => void;
}

interface DragRangeState {
  startMs: number;
  currentMs: number;
  startX: number;
  currentX: number;
}

export function AudioWaveformCanvas({
  peaks,
  waveformStatus,
  isFallbackWaveform,
  fallbackReason,
  currentTimeMs,
  durationMs,
  annotationMode,
  showPins,
  markers,
  remarks,
  selectedRemarkId,
  pulsingRemarkId,
  focusedRange,
  draftAnchor,
  loopRegion,
  waveformSurfaceRef,
  onSeek,
  onPause,
  onPickPoint,
  onPickRegion,
  onSelectRemark,
  onToggleLoopRegion,
  onAnnotateFromMarker,
}: AudioWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 720, height: CANVAS_HEIGHT });
  const [scrubbing, setScrubbing] = useState(false);
  const [dragRange, setDragRange] = useState<DragRangeState | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [hoveredMarkerId, setHoveredMarkerId] = useState<string | null>(null);
  const [pinnedMarkerId, setPinnedMarkerId] = useState<string | null>(null);
  const [hoveredRemarkId, setHoveredRemarkId] = useState<string | null>(null);

  const dragRangeRef = useRef<DragRangeState | null>(dragRange);
  dragRangeRef.current = dragRange;

  const safeDuration = Math.max(durationMs, 1);
  const progressPct = clampNumber((currentTimeMs / safeDuration) * 100, 0, 100);

  // Measure canvas container for crisp Hi-DPI rendering
  useEffect(() => {
    const el = waveformSurfaceRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight) || CANVAS_HEIGHT;
      if (w > 0) {
        setCanvasSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h },
        );
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [waveformSurfaceRef]);

  const clientXToTime = useCallback(
    (clientX: number): { timeMs: number; localX: number } => {
      const box = waveformSurfaceRef.current;
      if (!box) return { timeMs: 0, localX: 0 };
      const rect = box.getBoundingClientRect();
      const localX = clampNumber(clientX - rect.left, 0, Math.max(rect.width, 1));
      const ratio = clampNumber(localX / Math.max(rect.width, 1), 0, 1);
      return {
        timeMs: durationMs > 0 ? Math.round(ratio * durationMs) : 0,
        localX,
      };
    },
    [durationMs, waveformSurfaceRef],
  );

  const isDraggingRange = dragRange !== null;

  // Window mouse listeners for smooth scrub & region drag
  useEffect(() => {
    if (!scrubbing && !isDraggingRange) return;

    const handleMove = (event: MouseEvent) => {
      const { timeMs, localX } = clientXToTime(event.clientX);
      if (scrubbing) {
        onSeek(timeMs);
      } else if (dragRangeRef.current) {
        setDragRange((prev) =>
          prev ? { ...prev, currentMs: timeMs, currentX: localX } : null,
        );
      }
    };

    const handleUp = () => {
      if (scrubbing) {
        setScrubbing(false);
      }
      const currentDrag = dragRangeRef.current;
      if (currentDrag) {
        setDragRange(null);
        const startMs = Math.min(currentDrag.startMs, currentDrag.currentMs);
        const endMs = Math.max(currentDrag.startMs, currentDrag.currentMs);
        const pxSpan = Math.abs(currentDrag.currentX - currentDrag.startX);
        if (pxSpan >= 6 && endMs - startMs >= 60) {
          onPickRegion(startMs, endMs);
        } else if (pxSpan < 6) {
          onSeek(startMs);
        }
      }
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [scrubbing, isDraggingRange, clientXToTime, onSeek, onPickRegion]);

  // Parsed remark entries for canvas shading + bottom track
  const remarkItems = useMemo<ParsedAudioRemarkTrackItem[]>(() => {
    return remarks
      .map((remark) => {
        const timeMs = getAudioAnchorTimeMs(remark.anchor);
        if (timeMs == null) return null;
        const range = getAudioAnchorRange(remark.anchor);
        const isRegion = remark.anchor.kind === 'audio-region' && range != null;
        const startPct = clampNumber((timeMs / safeDuration) * 100, 0, 100);
        const endPct =
          isRegion && range
            ? clampNumber((range.endMs / safeDuration) * 100, startPct, 100)
            : startPct;
        return {
          remark,
          timeMs,
          endMs: isRegion && range ? range.endMs : null,
          isRegion,
          startPct,
          endPct,
        };
      })
      .filter((item): item is ParsedAudioRemarkTrackItem => item !== null);
  }, [remarks, safeDuration]);

  // Draw Hi-DPI waveform canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = canvasSize;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawAudioWaveform({
      ctx,
      width,
      height,
      peaks,
      currentTimeMs,
      durationMs,
      showPins,
      remarkItems,
      selectedRemarkId,
      pulsingRemarkId,
      focusedRange,
      loopRegion,
      dragRange,
      draftAnchor,
      hoverX,
    });
  }, [
    peaks,
    canvasSize,
    currentTimeMs,
    durationMs,
    showPins,
    remarkItems,
    selectedRemarkId,
    pulsingRemarkId,
    focusedRange,
    loopRegion,
    dragRange,
    draftAnchor,
    hoverX,
  ]);

  const handleCanvasMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || durationMs <= 0) return;
    event.preventDefault();
    setPinnedMarkerId(null);
    const { timeMs, localX } = clientXToTime(event.clientX);

    if (annotationMode === 'off') {
      setScrubbing(true);
      onSeek(timeMs);
      return;
    }

    onPause();
    if (annotationMode === 'element') {
      onSeek(timeMs);
      onPickPoint(timeMs);
      return;
    }

    if (annotationMode === 'region') {
      setDragRange({
        startMs: timeMs,
        currentMs: timeMs,
        startX: localX,
        currentX: localX,
      });
    }
  };

  const activePreviewMarker = useMemo(() => {
    const id = pinnedMarkerId ?? hoveredMarkerId;
    if (!id) return null;
    return markers.find((m) => m.id === id) ?? null;
  }, [markers, pinnedMarkerId, hoveredMarkerId]);

  const activePreviewPct = activePreviewMarker
    ? clampNumber((activePreviewMarker.timeMs / safeDuration) * 100, 8, 92)
    : 50;

  const hoverTimeMs =
    hoverX !== null && canvasSize.width > 0 && durationMs > 0
      ? Math.round((hoverX / canvasSize.width) * durationMs)
      : null;

  const dragPreview = dragRange
    ? {
        startMs: Math.min(dragRange.startMs, dragRange.currentMs),
        endMs: Math.max(dragRange.startMs, dragRange.currentMs),
        centerPct: clampNumber(
          (((dragRange.startX + dragRange.currentX) / 2) /
            Math.max(canvasSize.width, 1)) *
            100,
          10,
          90,
        ),
      }
    : null;

  const cursorClass =
    annotationMode === 'region'
      ? 'cursor-col-resize'
      : annotationMode === 'element'
        ? 'cursor-crosshair'
        : 'cursor-pointer';

  return (
    <div className="px-3.5 pt-2.5 pb-2 bg-[#0c0c0c] flex flex-col gap-1.5 select-none">
      {/* Track 1: AI Highlight Markers */}
      <div className="relative flex items-center gap-2">
        <span
          title="AI 高光图钉轨（独立于待修批注计数）"
          className="w-[50px] text-[10px] text-[#888888] shrink-0 flex items-center justify-end gap-1"
        >
          <Sparkles className="w-2.5 h-2.5 text-[#e2b969]" />
          <span>AI高光</span>
        </span>
        <div className="relative flex-1 h-[22px] rounded-[4px] bg-[#111111] border border-[#242424]">
          {/* Playhead hairline */}
          <div
            style={{ left: `${progressPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#16884c]/55"
          />
          {markers.length === 0 ? (
            <span className="absolute inset-0 flex items-center justify-center text-[10px] text-[#555555]">
              暂无 AI 高光图钉
            </span>
          ) : (
            markers.map((marker) => {
              const pct = clampNumber(
                (marker.timeMs / safeDuration) * 100,
                1,
                99,
              );
              const meta = VIDEO_MARKER_META[marker.kind];
              const isActive =
                pinnedMarkerId === marker.id || hoveredMarkerId === marker.id;
              return (
                <button
                  key={marker.id}
                  type="button"
                  style={{ left: `${pct}%` }}
                  onMouseEnter={() => setHoveredMarkerId(marker.id)}
                  onMouseLeave={() =>
                    setHoveredMarkerId((prev) =>
                      prev === marker.id ? null : prev,
                    )
                  }
                  onClick={() => {
                    onSeek(marker.timeMs);
                    setPinnedMarkerId((prev) =>
                      prev === marker.id ? null : marker.id,
                    );
                  }}
                  aria-label={`${meta.label}: ${marker.label}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[10px] h-[10px] rounded-full border transition-transform ${
                    meta.dotClass
                  } ${
                    isActive
                      ? 'scale-125 border-[#ffffff] z-20'
                      : 'border-[#000000] hover:scale-125 z-10'
                  }`}
                />
              );
            })
          )}

          {/* Hover / Pinned AI Marker Preview Popover */}
          {activePreviewMarker && (
            <div
              style={{ left: `${activePreviewPct}%` }}
              onMouseEnter={() => setHoveredMarkerId(activePreviewMarker.id)}
              onMouseLeave={() => setHoveredMarkerId(null)}
              className="absolute top-full pt-1.5 -translate-x-1/2 z-40"
            >
              <div className="w-[272px] rounded-[8px] border border-[#555555] bg-[#111111] p-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.85)] ars-popover-in">
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center px-1.5 py-[1px] rounded-[3px] border text-[10px] font-medium shrink-0 ${VIDEO_MARKER_META[activePreviewMarker.kind].pillClass}`}
                    >
                      {VIDEO_MARKER_META[activePreviewMarker.kind].label}
                    </span>
                    <span className="ars-font-dot text-[10px] text-[#888888] shrink-0">
                      {formatVideoTimeMs(activePreviewMarker.timeMs)}
                    </span>
                  </div>
                  {pinnedMarkerId === activePreviewMarker.id && (
                    <button
                      type="button"
                      onClick={() => setPinnedMarkerId(null)}
                      aria-label="关闭图钉详情"
                      className="text-[#777777] hover:text-[#f5f5f5]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-[12px] font-semibold text-[#f5f5f5] leading-[1.4]">
                  {activePreviewMarker.label}
                </p>
                {activePreviewMarker.summary && (
                  <p className="mt-1 text-[11px] text-[#999999] leading-[1.45] line-clamp-3">
                    {activePreviewMarker.summary}
                  </p>
                )}
                <div className="mt-2 pt-1.5 border-t border-[#222222] flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSeek(activePreviewMarker.timeMs)}
                    className="ars-action-link !text-[10px] !py-[2px] !px-2"
                  >
                    跳到此位置
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPinnedMarkerId(null);
                      setHoveredMarkerId(null);
                      onAnnotateFromMarker(activePreviewMarker);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-[3px] rounded-[3px] bg-[#050505] hover:bg-[#252525] border border-[#f5f5f5] text-[10px] font-semibold text-[#ffffff] transition-colors"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span>基于此图钉建批注</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Hi-DPI Waveform Canvas */}
      <div className="flex items-stretch gap-2">
        <div className="w-[50px] shrink-0 flex flex-col items-end justify-between py-2 text-[10px] text-[#666666]">
          <span className="ars-font-dot text-[9px] text-[#555555]">TIME</span>
          <span className="text-[#888888]">波形</span>
          <span className="ars-font-dot text-[9px] text-[#555555]">
            {annotationMode === 'element'
              ? '打点'
              : annotationMode === 'region'
                ? '框选'
                : '试听'}
          </span>
        </div>

        <div
          ref={waveformSurfaceRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setHoverX(clampNumber(event.clientX - rect.left, 0, rect.width));
          }}
          onMouseLeave={() => setHoverX(null)}
          style={{ height: `${CANVAS_HEIGHT}px` }}
          className={`relative flex-1 rounded-[6px] border border-[#2a2a2a] overflow-hidden bg-[#0b0b0b] ${cursorClass}`}
        >
          <canvas
            ref={canvasRef}
            aria-label="音频波形画布"
            className="block w-full h-full"
          />

          {/* Waveform Decoding Subtle Pill */}
          {waveformStatus === 'loading' && (
            <div className="pointer-events-none absolute top-[24px] right-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-[#111111]/90 border border-[#333333] text-[10px] text-[#aaaaaa]">
              <Loader2 className="w-3 h-3 animate-spin text-[#6cc794]" />
              <span>解析波形中...</span>
            </div>
          )}

          {/* Fallback Notice Pill */}
          {waveformStatus === 'ready' && isFallbackWaveform && (
            <div
              title={fallbackReason ?? '占位波形'}
              className="pointer-events-none absolute top-[24px] right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#111111]/90 border border-[#3a3a3a] text-[10px] text-[#999999]"
            >
              <span>占位波形</span>
            </div>
          )}

          {/* Hover Timecode Readout */}
          {hoverTimeMs !== null && !dragPreview && hoverX !== null && (
            <span
              style={{
                left: `${clampNumber(
                  (hoverX / Math.max(canvasSize.width, 1)) * 100,
                  5,
                  95,
                )}%`,
              }}
              className="pointer-events-none absolute bottom-1.5 -translate-x-1/2 px-1.5 py-[1px] rounded-[2px] bg-[#000000]/90 border border-[#444444] ars-font-dot text-[10px] text-[#f5f5f5] whitespace-nowrap"
            >
              {formatVideoTimeMs(hoverTimeMs)}
            </span>
          )}

          {/* Live Drag Region Readout */}
          {dragPreview && (
            <span
              style={{ left: `${dragPreview.centerPct}%` }}
              className="pointer-events-none absolute bottom-1.5 -translate-x-1/2 px-2 py-[2px] rounded-[3px] bg-[#000000]/95 border border-[#f5f5f5] ars-font-dot text-[10px] text-[#ffffff] whitespace-nowrap shadow-[0_4px_12px_rgba(0,0,0,0.7)]"
            >
              {formatVideoTimeMs(dragPreview.startMs)} –{' '}
              {formatVideoTimeMs(dragPreview.endMs)} (
              {formatAudioDurationDelta(dragPreview.endMs - dragPreview.startMs)})
            </span>
          )}
        </div>
      </div>

      {/* Track 2: User Remark Pins & Audio-Region Range Bars */}
      <div className="flex items-center gap-2">
        <span
          title="用户批注钉标轨（点击跳转并选中批注，区间批注支持一键循环试听）"
          className="w-[50px] text-[10px] text-[#888888] shrink-0 flex items-center justify-end gap-1"
        >
          <Bookmark className="w-2.5 h-2.5 text-[#f5f5f5]" />
          <span>批注轨</span>
        </span>
        <div className="relative flex-1 h-[28px] rounded-[4px] bg-[#111111] border border-[#242424]">
          {/* Playhead hairline */}
          <div
            style={{ left: `${progressPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#16884c]/55"
          />

          {!showPins ? (
            <span className="absolute inset-0 flex items-center justify-center text-[10px] text-[#555555]">
              批注钉标已隐藏（按 H 显示）
            </span>
          ) : remarkItems.length === 0 ? (
            <span className="absolute inset-0 flex items-center justify-center text-[10px] text-[#555555]">
              按 C 波形打点 / R 框选区间，或在下方文稿点击「批注」
            </span>
          ) : (
            remarkItems.map((item) => {
              const { remark, timeMs, endMs, isRegion, startPct, endPct } = item;
              const isSelected = remark.id === selectedRemarkId;
              const isPulsing = remark.id === pulsingRemarkId;
              const isResolved = remark.status === 'resolved';
              const isHovered = hoveredRemarkId === remark.id;

              if (isRegion && endMs != null) {
                const widthPct = Math.max(2.6, endPct - startPct);
                const clampedLeft = clampNumber(startPct, 0.5, 100 - widthPct);
                const isLoopingThis =
                  loopRegion !== null &&
                  Math.abs(loopRegion.startMs - timeMs) < 30 &&
                  Math.abs(loopRegion.endMs - endMs) < 30;

                return (
                  <div
                    key={remark.id}
                    style={{
                      left: `${clampedLeft}%`,
                      width: `${widthPct}%`,
                    }}
                    onMouseEnter={() => setHoveredRemarkId(remark.id)}
                    onMouseLeave={() =>
                      setHoveredRemarkId((prev) =>
                        prev === remark.id ? null : prev,
                      )
                    }
                    className={`absolute top-1/2 -translate-y-1/2 h-[18px] rounded-[4px] border flex items-center justify-between gap-0.5 px-1 transition-colors ${
                      isSelected || isPulsing
                        ? 'bg-[#050505] border-[#ffffff] text-[#ffffff] z-30'
                        : isResolved
                          ? 'bg-[#14271d] border-[#16884c] text-[#6cc794] z-10'
                          : 'bg-[#2a2417] border-[#e2b969] text-[#f5f5f5] z-20'
                    } ${isPulsing ? 'ars-pin-pulse' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onPause();
                        onSeek(timeMs);
                        onSelectRemark(remark, timeMs);
                      }}
                      title={`#${remark.seqNo} 波形区间 ${formatVideoTimeMs(timeMs)}–${formatVideoTimeMs(endMs)} (${formatAudioDurationDelta(endMs - timeMs)}) ${remark.content}`}
                      className="flex-1 min-w-0 h-full flex items-center text-[9px] font-bold truncate"
                    >
                      <span>#{remark.seqNo}</span>
                    </button>

                    {(isSelected || isHovered || isLoopingThis) && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectRemark(remark, timeMs);
                          onToggleLoopRegion(timeMs, endMs);
                        }}
                        title={isLoopingThis ? '停止循环试听' : '循环试听此区间'}
                        aria-label={isLoopingThis ? '停止循环试听' : '循环试听此区间'}
                        className={`inline-flex items-center gap-0.5 px-1 h-[14px] rounded-[2px] text-[9px] font-medium shrink-0 transition-colors ${
                          isLoopingThis
                            ? 'bg-[#16884c] text-[#ffffff]'
                            : 'bg-[#111111]/90 hover:bg-[#252525] text-[#6cc794] border border-[#16884c]/70'
                        }`}
                      >
                        <Repeat className="w-2.5 h-2.5" />
                        <span className="hidden sm:inline">循环</span>
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={remark.id}
                  type="button"
                  style={{ left: `${clampNumber(startPct, 1.5, 98.5)}%` }}
                  onClick={() => {
                    onPause();
                    onSeek(timeMs);
                    onSelectRemark(remark, timeMs);
                  }}
                  title={`#${remark.seqNo} (${formatVideoTimeMs(timeMs)}) ${remark.content || '音频批注'}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-[18px] min-w-[22px] px-1.5 rounded-[9px] border text-[9px] font-bold flex items-center justify-center transition-transform hover:scale-110 ${
                    isSelected || isPulsing
                      ? 'bg-[#000000] border-[#ffffff] text-[#ffffff] z-30 scale-110'
                      : isResolved
                        ? 'bg-[#14271d] border-[#16884c] text-[#6cc794] z-10'
                        : 'bg-[#2a2417] border-[#e2b969] text-[#f5f5f5] z-20'
                  } ${isPulsing ? 'ars-pin-pulse' : ''}`}
                >
                  #{remark.seqNo}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

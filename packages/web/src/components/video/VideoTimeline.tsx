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
  MessageSquarePlus,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  RemarkWithRelations,
  VideoMarkerRecord,
} from '@ars/core/types';
import { clampNumber } from '../../lib/composer-utils';
import {
  formatVideoTimeMs,
  getVideoAnchorTimeMs,
  msToVideoFrame,
  VIDEO_MARKER_META,
} from '../../lib/labels';

export interface VideoTimelineProps {
  currentTimeMs: number;
  durationMs: number;
  fps: number;
  isPlaying: boolean;
  playbackRate: number;
  muted: boolean;
  markers: VideoMarkerRecord[];
  remarks: RemarkWithRelations[];
  selectedRemarkId: string | null;
  onTogglePlay: () => void;
  onSeek: (timeMs: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onJumpSeconds: (deltaSeconds: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onToggleMute: () => void;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onAnnotateFromMarker: (marker: VideoMarkerRecord) => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export function VideoTimeline({
  currentTimeMs,
  durationMs,
  fps,
  isPlaying,
  playbackRate,
  muted,
  markers,
  remarks,
  selectedRemarkId,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onJumpSeconds,
  onChangePlaybackRate,
  onToggleMute,
  onSelectRemark,
  onAnnotateFromMarker,
}: VideoTimelineProps) {
  const scrubBarRef = useRef<HTMLDivElement | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [hoveredMarkerId, setHoveredMarkerId] = useState<string | null>(null);
  const [pinnedMarkerId, setPinnedMarkerId] = useState<string | null>(null);

  const safeDuration = Math.max(durationMs, 1);
  const progressPct = clampNumber((currentTimeMs / safeDuration) * 100, 0, 100);
  const currentFrame = msToVideoFrame(currentTimeMs, fps);

  const timeFromClientX = useCallback(
    (clientX: number): number => {
      const bar = scrubBarRef.current;
      if (!bar || durationMs <= 0) return 0;
      const rect = bar.getBoundingClientRect();
      const ratio = clampNumber(
        (clientX - rect.left) / Math.max(rect.width, 1),
        0,
        1,
      );
      return Math.round(ratio * durationMs);
    },
    [durationMs],
  );

  useEffect(() => {
    if (!scrubbing) return;
    const handleMove = (event: MouseEvent) => {
      onSeek(timeFromClientX(event.clientX));
    };
    const handleUp = () => setScrubbing(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [scrubbing, timeFromClientX, onSeek]);

  const remarkPins = useMemo(() => {
    return remarks
      .map((remark) => {
        const timeMs = getVideoAnchorTimeMs(remark.anchor);
        if (timeMs == null) return null;
        return {
          remark,
          timeMs,
          pct: clampNumber((timeMs / safeDuration) * 100, 0, 100),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [remarks, safeDuration]);

  const activePreviewMarker = useMemo(() => {
    const id = pinnedMarkerId ?? hoveredMarkerId;
    if (!id) return null;
    return markers.find((m) => m.id === id) ?? null;
  }, [markers, pinnedMarkerId, hoveredMarkerId]);

  const activePreviewPct = activePreviewMarker
    ? clampNumber((activePreviewMarker.timeMs / safeDuration) * 100, 6, 94)
    : 50;

  const handleScrubMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setPinnedMarkerId(null);
    setScrubbing(true);
    onSeek(timeFromClientX(event.clientX));
  };

  return (
    <div className="shrink-0 bg-[#111111] border-t border-[#222222] px-3.5 py-2.5 flex flex-col gap-2 select-none">
      {/* Compact Playback Controls Row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {/* Left: Transport Buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
            aria-label={isPlaying ? '暂停' : '播放'}
            className="inline-flex items-center justify-center w-[30px] h-[26px] rounded-[4px] bg-[#050505] hover:bg-[#252525] border border-[#555555] hover:border-[#f5f5f5] text-[#f5f5f5] transition-colors"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5 translate-x-[0.5px]" />
            )}
          </button>

          <div className="ars-segmented !p-[1.5px]" role="group" aria-label="步进控制">
            <button
              type="button"
              onClick={() => onJumpSeconds(-5)}
              title="后退 5 秒"
              className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>-5s</span>
            </button>
            <button
              type="button"
              onClick={() => onStepFrame(-1)}
              title={`上一帧 (-1F · ${Math.round(1000 / Math.max(fps, 1))}ms)`}
              className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px] ars-font-dot"
            >
              <SkipBack className="w-3 h-3" />
              <span>-1F</span>
            </button>
            <button
              type="button"
              onClick={() => onStepFrame(1)}
              title={`下一帧 (+1F · ${Math.round(1000 / Math.max(fps, 1))}ms)`}
              className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px] ars-font-dot"
            >
              <span>+1F</span>
              <SkipForward className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onJumpSeconds(5)}
              title="前进 5 秒"
              className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px]"
            >
              <span>+5s</span>
              <RotateCw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Center: DotGothic16 Timecode + Frame Readout */}
        <div
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#0a0a0a] border border-[#2c2c2c] ars-font-dot text-[12px] tracking-[0.4px]"
          title={`当前时刻 ${formatVideoTimeMs(currentTimeMs)} / 帧号 F${currentFrame} (${fps.toFixed(fps % 1 === 0 ? 0 : 2)} fps)`}
        >
          <span className="text-[#ffffff]">{formatVideoTimeMs(currentTimeMs)}</span>
          <span className="text-[#555555]">/</span>
          <span className="text-[#6cc794]">F{currentFrame}</span>
          <span className="text-[#444444] mx-0.5">|</span>
          <span className="text-[#777777]">{formatVideoTimeMs(durationMs)}</span>
        </div>

        {/* Right: Playback Rate + Mute */}
        <div className="flex items-center gap-1.5">
          <div className="ars-segmented !p-[1.5px]" role="group" aria-label="播放倍速">
            {PLAYBACK_RATES.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => onChangePlaybackRate(rate)}
                className={`ars-seg-btn !px-1.5 !py-[3px] !text-[10px] ars-font-dot ${
                  playbackRate === rate ? 'active' : ''
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '取消静音' : '静音'}
            aria-label={muted ? '取消静音' : '静音'}
            className="ars-icon-btn !w-[26px] !h-[26px] border border-[#333333] bg-[#101010]"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-[#f3b2b2]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Interactive Scrub Track + Dual Pin Rows */}
      <div className="relative flex flex-col gap-1.5">
        {/* Hover / Pinned AI Marker Preview Popover */}
        {activePreviewMarker && (
          <div
            style={{ left: `${activePreviewPct}%` }}
            onMouseEnter={() => setHoveredMarkerId(activePreviewMarker.id)}
            onMouseLeave={() => setHoveredMarkerId(null)}
            className="absolute bottom-full pb-2 -translate-x-1/2 z-40"
          >
            <div className="w-[264px] rounded-[8px] border border-[#555555] bg-[#111111] p-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.82)] ars-popover-in">
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`inline-flex items-center px-1.5 py-[1px] rounded-[3px] border text-[10px] font-medium shrink-0 ${VIDEO_MARKER_META[activePreviewMarker.kind].pillClass}`}
                  >
                    {VIDEO_MARKER_META[activePreviewMarker.kind].label}
                  </span>
                  <span className="ars-font-dot text-[10px] text-[#888888] shrink-0">
                    {formatVideoTimeMs(activePreviewMarker.timeMs)}
                    {activePreviewMarker.frame != null
                      ? ` · F${activePreviewMarker.frame}`
                      : ''}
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
                  跳到此帧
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

        {/* Scrub Bar */}
        <div className="flex items-center gap-2">
          <span className="w-[54px] text-[10px] text-[#777777] shrink-0 text-right">
            时间轴
          </span>
          <div
            ref={scrubBarRef}
            role="slider"
            aria-label="视频播放进度"
            aria-valuemin={0}
            aria-valuemax={Math.round(durationMs)}
            aria-valuenow={Math.round(currentTimeMs)}
            tabIndex={0}
            onMouseDown={handleScrubMouseDown}
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setHoverPct(
                clampNumber(
                  ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100,
                  0,
                  100,
                ),
              );
            }}
            onMouseLeave={() => setHoverPct(null)}
            className="relative flex-1 h-[18px] flex items-center cursor-pointer group"
          >
            {/* Track background */}
            <div className="w-full h-[5px] rounded-full bg-[#222222] border border-[#333333] overflow-hidden">
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full bg-[#f5f5f5] transition-[width] duration-75"
              />
            </div>

            {/* Hover time indicator */}
            {hoverPct !== null && durationMs > 0 && (
              <>
                <div
                  style={{ left: `${hoverPct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#888888]/60"
                />
                <span
                  style={{ left: `${clampNumber(hoverPct, 5, 95)}%` }}
                  className="pointer-events-none absolute -top-5 -translate-x-1/2 px-1.5 py-[1px] rounded-[2px] bg-[#000000] border border-[#444444] ars-font-dot text-[10px] text-[#f5f5f5] whitespace-nowrap"
                >
                  {formatVideoTimeMs((hoverPct / 100) * durationMs)}
                </span>
              </>
            )}

            {/* Playhead Knob */}
            <div
              style={{ left: `${progressPct}%` }}
              className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[11px] h-[11px] rounded-full bg-[#ffffff] border-2 border-[#000000] shadow-[0_0_0_1px_rgba(245,245,245,0.6)]"
            />
          </div>
        </div>

        {/* Track 1: AI Highlight Markers */}
        <div className="flex items-center gap-2">
          <span
            title="AI 高光图钉轨（独立于待修批注计数）"
            className="w-[54px] text-[10px] text-[#888888] shrink-0 flex items-center justify-end gap-1"
          >
            <Sparkles className="w-2.5 h-2.5 text-[#e2b969]" />
            <span>AI高光</span>
          </span>
          <div className="relative flex-1 h-[20px] rounded-[4px] bg-[#0b0b0b] border border-[#242424]">
            {/* Playhead hairline */}
            <div
              style={{ left: `${progressPct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#f5f5f5]/25"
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
          </div>
        </div>

        {/* Track 2: User Remark Pins */}
        <div className="flex items-center gap-2">
          <span
            title="用户批注钉标轨（点击跳帧并定位批注）"
            className="w-[54px] text-[10px] text-[#888888] shrink-0 flex items-center justify-end gap-1"
          >
            <Bookmark className="w-2.5 h-2.5 text-[#f5f5f5]" />
            <span>批注钉</span>
          </span>
          <div className="relative flex-1 h-[22px] rounded-[4px] bg-[#0b0b0b] border border-[#242424]">
            <div
              style={{ left: `${progressPct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#f5f5f5]/25"
            />
            {remarkPins.length === 0 ? (
              <span className="absolute inset-0 flex items-center justify-center text-[10px] text-[#555555]">
                按 C 打点 / R 框选，或在右侧文稿点击「批注」
              </span>
            ) : (
              remarkPins.map(({ remark, timeMs, pct }) => {
                const isSelected = remark.id === selectedRemarkId;
                const isResolved = remark.status === 'resolved';
                return (
                  <button
                    key={remark.id}
                    type="button"
                    style={{ left: `${clampNumber(pct, 1.5, 98.5)}%` }}
                    onClick={() => {
                      onSeek(timeMs);
                      onSelectRemark(remark);
                    }}
                    title={`#${remark.seqNo} (${formatVideoTimeMs(timeMs)}) ${remark.content || '画面批注'}`}
                    className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-[16px] min-w-[20px] px-1 rounded-[8px] border text-[9px] font-bold flex items-center justify-center transition-transform hover:scale-110 ${
                      isSelected
                        ? 'bg-[#000000] border-[#ffffff] text-[#ffffff] z-30 scale-110'
                        : isResolved
                          ? 'bg-[#14271d] border-[#16884c] text-[#6cc794] z-10'
                          : 'bg-[#2a2417] border-[#e2b969] text-[#f5f5f5] z-20'
                    }`}
                  >
                    #{remark.seqNo}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

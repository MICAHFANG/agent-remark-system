import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatVideoTimeMs } from '../../lib/labels';
import type { AudioLoopRegion } from './useAudioPlayback';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export interface AudioTransportBarProps {
  currentTimeMs: number;
  durationMs: number;
  isPlaying: boolean;
  disabled: boolean;
  playbackRate: number;
  muted: boolean;
  volume: number;
  loopRegion: AudioLoopRegion | null;
  onTogglePlay: () => void;
  onStepMs: (deltaMs: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (volume: number) => void;
  onPause: () => void;
  onStartLoopRegion: (startMs: number, endMs: number) => void;
  onClearLoopRegion: () => void;
}

export function AudioTransportBar({
  currentTimeMs,
  durationMs,
  isPlaying,
  disabled,
  playbackRate,
  muted,
  volume,
  loopRegion,
  onTogglePlay,
  onStepMs,
  onChangePlaybackRate,
  onToggleMute,
  onChangeVolume,
  onPause,
  onStartLoopRegion,
  onClearLoopRegion,
}: AudioTransportBarProps) {
  return (
    <div className="px-3.5 py-2 bg-[#111111] border-t border-[#1e1e1e] flex items-center justify-between gap-2 flex-wrap select-none">
      {/* Left: Play/Pause + Step Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={disabled}
          title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
          aria-label={isPlaying ? '暂停' : '播放'}
          className="inline-flex items-center justify-center w-[30px] h-[26px] rounded-[4px] bg-[#050505] hover:bg-[#252525] border border-[#555555] hover:border-[#f5f5f5] text-[#f5f5f5] transition-colors disabled:opacity-45"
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
            onClick={() => onStepMs(-5000)}
            title="后退 5 秒"
            className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>-5s</span>
          </button>
          <button
            type="button"
            onClick={() => onStepMs(-500)}
            title="微调后退 0.5 秒"
            className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px] ars-font-dot"
          >
            <SkipBack className="w-3 h-3" />
            <span>-0.5s</span>
          </button>
          <button
            type="button"
            onClick={() => onStepMs(500)}
            title="微调前进 0.5 秒"
            className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px] ars-font-dot"
          >
            <span>+0.5s</span>
            <SkipForward className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onStepMs(5000)}
            title="前进 5 秒"
            className="ars-seg-btn !px-1.5 !py-[3px] !text-[11px]"
          >
            <span>+5s</span>
            <RotateCw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Center: DotGothic16 Timecode + Active Loop Region Pill */}
      <div className="flex items-center gap-2 min-w-0 flex-wrap justify-center">
        <div
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#0a0a0a] border border-[#2c2c2c] ars-font-dot text-[12px] tracking-[0.4px]"
          title={`当前时刻 ${formatVideoTimeMs(currentTimeMs)} / 总时长 ${formatVideoTimeMs(durationMs)}`}
        >
          <span className="text-[#ffffff]">{formatVideoTimeMs(currentTimeMs)}</span>
          <span className="text-[#444444]">/</span>
          <span className="text-[#777777]">{formatVideoTimeMs(durationMs)}</span>
        </div>

        {loopRegion && (
          <div className="inline-flex items-center gap-1 pl-2 pr-1 py-[3px] rounded-[4px] bg-[#14271d] border border-[#16884c] text-[11px] text-[#6cc794]">
            <button
              type="button"
              onClick={() => {
                if (isPlaying) {
                  onPause();
                } else {
                  onStartLoopRegion(loopRegion.startMs, loopRegion.endMs);
                }
              }}
              title={isPlaying ? '暂停区间循环' : '播放区间循环'}
              className="inline-flex items-center gap-1 hover:text-[#ffffff] transition-colors"
            >
              <Repeat className="w-3 h-3 shrink-0" />
              <span className="font-medium">区间循环</span>
              <span className="ars-font-dot text-[10px]">
                {formatVideoTimeMs(loopRegion.startMs)}–
                {formatVideoTimeMs(loopRegion.endMs)}
              </span>
            </button>
            <button
              type="button"
              onClick={onClearLoopRegion}
              title="取消区间循环"
              aria-label="取消区间循环"
              className="p-0.5 rounded-[2px] text-[#6cc794] hover:text-[#ffffff] hover:bg-[#16884c]/40 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Right: Playback Rate + Mute + Volume */}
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

        <div className="inline-flex items-center gap-1.5 pl-1 pr-2 h-[26px] rounded-[4px] border border-[#333333] bg-[#101010]">
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '取消静音' : '静音'}
            aria-label={muted ? '取消静音' : '静音'}
            className="text-[#888888] hover:text-[#f5f5f5] transition-colors"
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-3.5 h-3.5 text-[#f3b2b2]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(event) => onChangeVolume(Number(event.target.value))}
            aria-label="音量"
            className="w-[56px] accent-[#6cc794] cursor-pointer h-[3px]"
          />
        </div>
      </div>
    </div>
  );
}

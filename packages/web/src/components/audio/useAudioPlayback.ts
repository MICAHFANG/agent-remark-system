import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemarkWithRelations, TargetRecord } from '@ars/core/types';
import { clampNumber } from '../../lib/composer-utils';
import type { FocusRequest } from '../../types/workbench';
import { isTypingTargetElement } from '../video/video-utils';

export interface AudioLoopRegion {
  startMs: number;
  endMs: number;
}

export interface UseAudioPlaybackOptions {
  target: TargetRecord | null;
  remarks: RemarkWithRelations[];
  focusRequest: FocusRequest | null;
  composerOpen: boolean;
  onBeforePlay?: () => void;
}

export function useAudioPlayback({
  target,
  remarks,
  focusRequest,
  composerOpen,
  onBeforePlay,
}: UseAudioPlaybackOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekMsRef = useRef<number | null>(null);
  const lastFocusNonceRef = useRef<number | null>(null);

  const [audioStatus, setAudioStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [audioReloadKey, setAudioReloadKey] = useState(0);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [loopRegion, setLoopRegion] = useState<AudioLoopRegion | null>(null);
  const [pulsingRemarkId, setPulsingRemarkId] = useState<string | null>(null);
  const [focusedRange, setFocusedRange] = useState<AudioLoopRegion | null>(null);

  const loopRegionRef = useRef<AudioLoopRegion | null>(loopRegion);
  loopRegionRef.current = loopRegion;

  const targetId = target?.id ?? null;
  const audioMeta = target?.meta?.kind === 'audio' ? target.meta : null;

  useEffect(() => {
    pendingSeekMsRef.current = null;
    setCurrentTimeMs(0);
    setIsPlaying(false);
    setLoopRegion(null);
    if (!targetId) return;
    setAudioStatus('loading');
    setDurationMs(audioMeta?.durationMs ?? 0);
  }, [targetId, audioMeta?.durationMs]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, targetId]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted, targetId]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = clampNumber(volume, 0, 1);
  }, [volume, targetId]);

  // Smooth rAF playhead sync + automatic loop region bounce
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio && Number.isFinite(audio.currentTime)) {
        const ms = Math.round(audio.currentTime * 1000);
        const activeLoop = loopRegionRef.current;
        if (
          activeLoop &&
          activeLoop.endMs > activeLoop.startMs &&
          ms >= activeLoop.endMs
        ) {
          audio.currentTime = activeLoop.startMs / 1000;
          setCurrentTimeMs(activeLoop.startMs);
        } else {
          setCurrentTimeMs(ms);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const seekToMs = useCallback(
    (timeMs: number) => {
      const safeMs = Math.max(0, Math.round(timeMs));
      const audio = audioRef.current;
      if (audio && audio.readyState >= 1) {
        const maxMs =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.round(audio.duration * 1000)
            : durationMs > 0
              ? durationMs
              : safeMs;
        const clamped = clampNumber(safeMs, 0, maxMs);
        setCurrentTimeMs(clamped);
        audio.currentTime = clamped / 1000;
        pendingSeekMsRef.current = null;
      } else {
        setCurrentTimeMs(safeMs);
        pendingSeekMsRef.current = safeMs;
      }
    },
    [durationMs],
  );

  const pauseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
    setIsPlaying(false);
  }, []);

  const playAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || audioStatus === 'error') return;
    const activeLoop = loopRegionRef.current;
    if (
      activeLoop &&
      activeLoop.endMs > activeLoop.startMs &&
      (audio.currentTime * 1000 < activeLoop.startMs ||
        audio.currentTime * 1000 >= activeLoop.endMs)
    ) {
      audio.currentTime = activeLoop.startMs / 1000;
      setCurrentTimeMs(activeLoop.startMs);
    }
    void audio.play().catch(() => undefined);
  }, [audioStatus]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || audioStatus === 'error') return;
    if (audio.paused) {
      onBeforePlay?.();
      playAudio();
    } else {
      audio.pause();
    }
  }, [audioStatus, onBeforePlay, playAudio]);

  const stepMs = useCallback(
    (deltaMs: number) => {
      seekToMs(currentTimeMs + deltaMs);
    },
    [currentTimeMs, seekToMs],
  );

  const startLoopRegion = useCallback(
    (startMs: number, endMs: number) => {
      const safeStart = Math.max(0, Math.round(Math.min(startMs, endMs)));
      const safeEnd = Math.max(safeStart + 50, Math.round(Math.max(startMs, endMs)));
      const next = { startMs: safeStart, endMs: safeEnd };
      loopRegionRef.current = next;
      setLoopRegion(next);
      seekToMs(safeStart);
      const audio = audioRef.current;
      if (audio && audioStatus !== 'error') {
        audio.currentTime = safeStart / 1000;
        void audio.play().catch(() => undefined);
      }
    },
    [audioStatus, seekToMs],
  );

  const toggleLoopRegion = useCallback(
    (startMs: number, endMs: number) => {
      const safeStart = Math.max(0, Math.round(Math.min(startMs, endMs)));
      const safeEnd = Math.max(safeStart + 50, Math.round(Math.max(startMs, endMs)));
      const current = loopRegionRef.current;
      const isSame =
        current !== null &&
        Math.abs(current.startMs - safeStart) < 30 &&
        Math.abs(current.endMs - safeEnd) < 30;
      if (isSame) {
        loopRegionRef.current = null;
        setLoopRegion(null);
        pauseAudio();
      } else {
        startLoopRegion(safeStart, safeEnd);
      }
    },
    [pauseAudio, startLoopRegion],
  );

  const clearLoopRegion = useCallback(() => {
    loopRegionRef.current = null;
    setLoopRegion(null);
  }, []);

  // Spacebar play/pause when not typing or composing
  useEffect(() => {
    if (!targetId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== 'Space' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTargetElement(event.target) ||
        composerOpen
      ) {
        return;
      }
      event.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [targetId, composerOpen, togglePlay]);

  // Focus & seek when user clicks an audio remark in RemarksSidebar
  useEffect(() => {
    if (!focusRequest || !targetId) return;
    if (lastFocusNonceRef.current === focusRequest.nonce) return;
    const matched = remarks.find(
      (r) => r.id === focusRequest.remarkId && r.targetId === targetId,
    );
    if (!matched) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    pauseAudio();
    if (focusRequest.timeMs != null) {
      seekToMs(focusRequest.timeMs);
    }
    if (
      focusRequest.timeMs != null &&
      focusRequest.endMs != null &&
      focusRequest.endMs > focusRequest.timeMs
    ) {
      setFocusedRange({
        startMs: focusRequest.timeMs,
        endMs: focusRequest.endMs,
      });
    } else {
      setFocusedRange(null);
    }
    setPulsingRemarkId(matched.id);
    const timer = window.setTimeout(() => {
      setPulsingRemarkId(null);
      setFocusedRange(null);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [focusRequest, targetId, remarks, pauseAudio, seekToMs]);

  const handleLoadedMetadata = useCallback(
    (el: HTMLAudioElement) => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDurationMs(Math.round(el.duration * 1000));
      }
      el.playbackRate = playbackRate;
      el.muted = muted;
      el.volume = clampNumber(volume, 0, 1);
      if (pendingSeekMsRef.current != null) {
        const maxMs =
          Number.isFinite(el.duration) && el.duration > 0
            ? Math.round(el.duration * 1000)
            : pendingSeekMsRef.current;
        const seekTarget = clampNumber(pendingSeekMsRef.current, 0, maxMs);
        el.currentTime = seekTarget / 1000;
        setCurrentTimeMs(seekTarget);
        pendingSeekMsRef.current = null;
      }
      setAudioStatus('ready');
    },
    [playbackRate, muted, volume],
  );

  const handleDurationChange = useCallback((el: HTMLAudioElement) => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDurationMs(Math.round(el.duration * 1000));
    }
  }, []);

  const handleTimeUpdate = useCallback((el: HTMLAudioElement) => {
    if (!Number.isFinite(el.currentTime)) return;
    const ms = Math.round(el.currentTime * 1000);
    const activeLoop = loopRegionRef.current;
    if (
      activeLoop &&
      !el.paused &&
      activeLoop.endMs > activeLoop.startMs &&
      ms >= activeLoop.endMs
    ) {
      el.currentTime = activeLoop.startMs / 1000;
      setCurrentTimeMs(activeLoop.startMs);
      return;
    }
    setCurrentTimeMs(ms);
  }, []);

  const handleEnded = useCallback(() => {
    const activeLoop = loopRegionRef.current;
    const audio = audioRef.current;
    if (activeLoop && audio && activeLoop.endMs > activeLoop.startMs) {
      audio.currentTime = activeLoop.startMs / 1000;
      setCurrentTimeMs(activeLoop.startMs);
      void audio.play().catch(() => undefined);
      return;
    }
    setIsPlaying(false);
  }, []);

  const retryAudio = useCallback(() => {
    setAudioStatus('loading');
    setAudioReloadKey((k) => k + 1);
  }, []);

  return {
    audioRef,
    audioStatus,
    setAudioStatus,
    audioReloadKey,
    retryAudio,
    currentTimeMs,
    setCurrentTimeMs,
    durationMs,
    isPlaying,
    setIsPlaying,
    playbackRate,
    setPlaybackRate,
    muted,
    setMuted,
    volume,
    setVolume,
    loopRegion,
    setLoopRegion,
    startLoopRegion,
    toggleLoopRegion,
    clearLoopRegion,
    pulsingRemarkId,
    focusedRange,
    seekToMs,
    pauseAudio,
    playAudio,
    togglePlay,
    stepMs,
    handleLoadedMetadata,
    handleDurationChange,
    handleTimeUpdate,
    handleEnded,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemarkWithRelations, TargetRecord } from '@ars/core/types';
import { clampNumber } from '../../lib/composer-utils';
import type { FocusRequest } from '../../types/workbench';
import { isTypingTargetElement } from './video-utils';

export interface UseVideoPlaybackOptions {
  target: TargetRecord | null;
  fps: number;
  remarks: RemarkWithRelations[];
  focusRequest: FocusRequest | null;
  composerOpen: boolean;
  onBeforePlay?: () => void;
}

export function useVideoPlayback({
  target,
  fps,
  remarks,
  focusRequest,
  composerOpen,
  onBeforePlay,
}: UseVideoPlaybackOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekMsRef = useRef<number | null>(null);
  const lastFocusNonceRef = useRef<number | null>(null);

  const [videoStatus, setVideoStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [videoReloadKey, setVideoReloadKey] = useState(0);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 1920,
    h: 1080,
  });
  const [pulsingRemarkId, setPulsingRemarkId] = useState<string | null>(null);

  const targetId = target?.id ?? null;
  const videoMeta = target?.meta?.kind === 'video' ? target.meta : null;

  useEffect(() => {
    pendingSeekMsRef.current = null;
    setCurrentTimeMs(0);
    setIsPlaying(false);
    if (!targetId) return;
    setVideoStatus('loading');
    setDurationMs(videoMeta?.durationMs ?? 0);
    setNaturalSize({
      w: videoMeta?.width ?? 1920,
      h: videoMeta?.height ?? 1080,
    });
  }, [targetId, videoMeta?.durationMs, videoMeta?.width, videoMeta?.height]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, targetId]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted, targetId]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video && Number.isFinite(video.currentTime)) {
        setCurrentTimeMs(Math.round(video.currentTime * 1000));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const seekToMs = useCallback(
    (timeMs: number) => {
      const clamped = clampNumber(
        Math.round(timeMs),
        0,
        durationMs > 0 ? durationMs : Math.max(0, Math.round(timeMs)),
      );
      setCurrentTimeMs(clamped);
      const video = videoRef.current;
      if (video && video.readyState >= 1) {
        video.currentTime = clamped / 1000;
        pendingSeekMsRef.current = null;
      } else {
        pendingSeekMsRef.current = clamped;
      }
    },
    [durationMs],
  );

  const pauseVideo = useCallback(() => {
    const video = videoRef.current;
    if (video && !video.paused) video.pause();
    setIsPlaying(false);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || videoStatus === 'error') return;
    if (video.paused) {
      onBeforePlay?.();
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [videoStatus, onBeforePlay]);

  const stepFrame = useCallback(
    (deltaFrames: number) => {
      pauseVideo();
      seekToMs(currentTimeMs + deltaFrames * (1000 / Math.max(fps, 1)));
    },
    [pauseVideo, fps, currentTimeMs, seekToMs],
  );

  const jumpSeconds = useCallback(
    (deltaSeconds: number) => seekToMs(currentTimeMs + deltaSeconds * 1000),
    [currentTimeMs, seekToMs],
  );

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

  // Focus & seek when user clicks a video remark in RemarksSidebar
  useEffect(() => {
    if (!focusRequest || !targetId) return;
    if (lastFocusNonceRef.current === focusRequest.nonce) return;
    const matched = remarks.find(
      (r) => r.id === focusRequest.remarkId && r.targetId === targetId,
    );
    if (!matched) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    pauseVideo();
    if (focusRequest.timeMs != null) seekToMs(focusRequest.timeMs);
    setPulsingRemarkId(matched.id);
    const timer = window.setTimeout(() => setPulsingRemarkId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [focusRequest, targetId, remarks, pauseVideo, seekToMs]);

  const handleLoadedMetadata = useCallback(
    (vid: HTMLVideoElement) => {
      if (vid.videoWidth > 0 && vid.videoHeight > 0) {
        setNaturalSize({ w: vid.videoWidth, h: vid.videoHeight });
      }
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        setDurationMs(Math.round(vid.duration * 1000));
      }
      vid.playbackRate = playbackRate;
      vid.muted = muted;
      if (pendingSeekMsRef.current != null) {
        const maxMs =
          Number.isFinite(vid.duration) && vid.duration > 0
            ? Math.round(vid.duration * 1000)
            : pendingSeekMsRef.current;
        const seekTarget = clampNumber(pendingSeekMsRef.current, 0, maxMs);
        vid.currentTime = seekTarget / 1000;
        setCurrentTimeMs(seekTarget);
        pendingSeekMsRef.current = null;
      }
      setVideoStatus('ready');
    },
    [playbackRate, muted],
  );

  const retryVideo = useCallback(() => {
    setVideoStatus('loading');
    setVideoReloadKey((k) => k + 1);
  }, []);

  return {
    videoRef,
    videoStatus,
    setVideoStatus,
    videoReloadKey,
    retryVideo,
    currentTimeMs,
    setCurrentTimeMs,
    durationMs,
    isPlaying,
    setIsPlaying,
    playbackRate,
    setPlaybackRate,
    muted,
    setMuted,
    naturalSize,
    pulsingRemarkId,
    seekToMs,
    pauseVideo,
    togglePlay,
    stepFrame,
    jumpSeconds,
    handleLoadedMetadata,
  };
}

import { useEffect, useState } from 'react';
import { getAudioStreamUrl } from '../../lib/api';

const MAX_DECODE_BYTES = 40 * 1024 * 1024; // 40 MiB safety threshold
const DEFAULT_BAR_COUNT = 280;

export interface AudioWaveformState {
  status: 'idle' | 'loading' | 'ready';
  peaks: number[];
  isFallback: boolean;
  fallbackReason: string | null;
}

export interface UseAudioWaveformOptions {
  targetId: string | null;
  sizeBytes?: number | null;
  reloadKey?: number;
  barCount?: number;
}

/**
 * Deterministic stylized fallback waveform when file exceeds 40 MiB or Web Audio decode fails.
 * Never blocks HTMLAudioElement playback.
 */
function generateFallbackPeaks(seed: string, barCount: number): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = (hash >>> 0) || 1;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };

  const peaks = new Array<number>(barCount);
  for (let i = 0; i < barCount; i += 1) {
    const t = i / Math.max(barCount - 1, 1);
    const phrase =
      0.5 +
      0.28 * Math.sin(t * Math.PI * 14 + (hash % 7)) +
      0.16 * Math.sin(t * Math.PI * 33 + 1.3);
    const edgeFade = Math.min(1, t * 18, (1 - t) * 18);
    const jitter = 0.35 + nextRand() * 0.65;
    const raw = Math.max(0.08, Math.min(0.96, phrase * jitter * (0.4 + 0.6 * edgeFade)));
    peaks[i] = Number(raw.toFixed(3));
  }
  return peaks;
}

function extractNormalizedPeaks(
  buffer: AudioBuffer,
  barCount: number,
): number[] {
  const channelCount = Math.max(1, buffer.numberOfChannels);
  const totalSamples = buffer.length;
  if (totalSamples <= 0) {
    return new Array<number>(barCount).fill(0.12);
  }

  const channels: Float32Array[] = [];
  for (let c = 0; c < channelCount; c += 1) {
    channels.push(buffer.getChannelData(c));
  }

  const samplesPerBar = totalSamples / barCount;
  const raw = new Float32Array(barCount);
  let globalMax = 0;

  for (let i = 0; i < barCount; i += 1) {
    const start = Math.floor(i * samplesPerBar);
    const end = Math.min(totalSamples, Math.max(start + 1, Math.floor((i + 1) * samplesPerBar)));
    const span = end - start;
    // Stride large buckets so long podcasts decode to bars in <15ms
    const step = Math.max(1, Math.floor(span / 256));

    let peak = 0;
    let sumSq = 0;
    let count = 0;

    for (let s = start; s < end; s += step) {
      let sample = 0;
      for (let c = 0; c < channelCount; c += 1) {
        const v = Math.abs(channels[c]![s] ?? 0);
        if (v > sample) sample = v;
      }
      if (sample > peak) peak = sample;
      sumSq += sample * sample;
      count += 1;
    }

    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const blended = peak * 0.65 + rms * 0.35;
    raw[i] = blended;
    if (blended > globalMax) globalMax = blended;
  }

  const normalizer = globalMax > 1e-4 ? globalMax : 1;
  const normalized = new Array<number>(barCount);
  for (let i = 0; i < barCount; i += 1) {
    const scaled = Math.pow(raw[i]! / normalizer, 0.85);
    normalized[i] = Number(Math.max(0.06, Math.min(1, scaled)).toFixed(3));
  }
  return normalized;
}

export function useAudioWaveform({
  targetId,
  sizeBytes,
  reloadKey = 0,
  barCount = DEFAULT_BAR_COUNT,
}: UseAudioWaveformOptions): AudioWaveformState {
  const [state, setState] = useState<AudioWaveformState>({
    status: 'idle',
    peaks: [],
    isFallback: false,
    fallbackReason: null,
  });

  useEffect(() => {
    if (!targetId) {
      setState({
        status: 'idle',
        peaks: [],
        isFallback: false,
        fallbackReason: null,
      });
      return;
    }

    if (sizeBytes != null && sizeBytes > MAX_DECODE_BYTES) {
      setState({
        status: 'ready',
        peaks: generateFallbackPeaks(targetId, barCount),
        isFallback: true,
        fallbackReason: '音频超过 40 MB，已切换轻量占位波形（播放与标注不受影响）',
      });
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    setState({
      status: 'loading',
      peaks: generateFallbackPeaks(targetId, barCount),
      isFallback: false,
      fallbackReason: null,
    });

    const run = async () => {
      let audioCtx: AudioContext | null = null;
      try {
        const url = `${getAudioStreamUrl(targetId)}?v=${reloadKey}`;
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const contentLengthHeader = response.headers.get('content-length');
        const declaredBytes = contentLengthHeader
          ? Number.parseInt(contentLengthHeader, 10)
          : NaN;
        if (Number.isFinite(declaredBytes) && declaredBytes > MAX_DECODE_BYTES) {
          controller.abort();
          if (!cancelled) {
            setState({
              status: 'ready',
              peaks: generateFallbackPeaks(targetId, barCount),
              isFallback: true,
              fallbackReason:
                '音频超过 40 MB，已切换轻量占位波形（播放与标注不受影响）',
            });
          }
          return;
        }

        const arrayBuffer = await response.arrayBuffer();
        if (cancelled || controller.signal.aborted) return;

        if (arrayBuffer.byteLength > MAX_DECODE_BYTES) {
          setState({
            status: 'ready',
            peaks: generateFallbackPeaks(targetId, barCount),
            isFallback: true,
            fallbackReason:
              '音频超过 40 MB，已切换轻量占位波形（播放与标注不受影响）',
          });
          return;
        }

        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtxCtor) {
          throw new Error('AudioContext unavailable');
        }

        audioCtx = new AudioCtxCtor();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
        if (cancelled || controller.signal.aborted) return;

        const peaks = extractNormalizedPeaks(audioBuffer, barCount);
        setState({
          status: 'ready',
          peaks,
          isFallback: false,
          fallbackReason: null,
        });
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        const isAbort =
          err instanceof DOMException && err.name === 'AbortError';
        if (isAbort) return;

        setState({
          status: 'ready',
          peaks: generateFallbackPeaks(targetId, barCount),
          isFallback: true,
          fallbackReason: '波形解码降级，播放与打点/框选功能不受影响',
        });
      } finally {
        if (audioCtx) {
          void audioCtx.close().catch(() => undefined);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [targetId, sizeBytes, reloadKey, barCount]);

  return state;
}

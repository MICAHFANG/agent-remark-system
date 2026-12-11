import type { RemarkWithRelations } from '@ars/core/types';
import { clampNumber } from '../../lib/composer-utils';
import { formatVideoDurationShort } from '../../lib/labels';
import type { AudioDraftAnchor } from '../../types/workbench';
import type { AudioLoopRegion } from './useAudioPlayback';

export const RULER_HEIGHT = 20;
export const CANVAS_HEIGHT = 136;

export interface ParsedAudioRemarkTrackItem {
  remark: RemarkWithRelations;
  timeMs: number;
  endMs: number | null;
  isRegion: boolean;
  startPct: number;
  endPct: number;
}

export interface DrawWaveformParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  peaks: number[];
  currentTimeMs: number;
  durationMs: number;
  showPins: boolean;
  remarkItems: ParsedAudioRemarkTrackItem[];
  selectedRemarkId: string | null;
  pulsingRemarkId: string | null;
  focusedRange: AudioLoopRegion | null;
  loopRegion: AudioLoopRegion | null;
  dragRange: { startMs: number; currentMs: number } | null;
  draftAnchor: AudioDraftAnchor | null;
  hoverX: number | null;
}

function pickRulerStepMs(durationMs: number, widthPx: number): number {
  const safeDuration = Math.max(durationMs, 1000);
  const maxLabels = Math.max(2, Math.floor(widthPx / 108));
  const rawStep = safeDuration / maxLabels;
  const steps = [
    500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000,
    600_000,
  ];
  for (const step of steps) {
    if (step >= rawStep) return step;
  }
  return 600_000;
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

/**
 * Pure Hi-DPI dark drafting waveform renderer.
 */
export function drawAudioWaveform({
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
}: DrawWaveformParams): void {
  const safeDuration = Math.max(durationMs, 1);

  // 1. Background + Ruler Header
  ctx.fillStyle = '#0b0b0b';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f0f0f';
  ctx.fillRect(0, 0, width, RULER_HEIGHT);

  ctx.strokeStyle = '#222222';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_HEIGHT + 0.5);
  ctx.lineTo(width, RULER_HEIGHT + 0.5);
  ctx.stroke();

  const waveTop = RULER_HEIGHT + 8;
  const waveBottom = height - 8;
  const waveHeight = Math.max(20, waveBottom - waveTop);
  const midY = waveTop + waveHeight / 2;

  // 2. Time Ruler Ticks + Subtle Vertical Drafting Grid
  if (durationMs > 0) {
    const stepMs = pickRulerStepMs(durationMs, width);
    ctx.font = '10px "DotGothic16", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    for (let t = 0; t <= durationMs; t += stepMs) {
      const x = Math.round((t / safeDuration) * width) + 0.5;
      if (x > width - 2) continue;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(x, RULER_HEIGHT + 1);
      ctx.lineTo(x, height);
      ctx.stroke();

      ctx.strokeStyle = '#444444';
      ctx.beginPath();
      ctx.moveTo(x, RULER_HEIGHT - 5);
      ctx.lineTo(x, RULER_HEIGHT);
      ctx.stroke();

      ctx.fillStyle = '#707070';
      const label = formatVideoDurationShort(t);
      const labelX = Math.min(x + 4, width - 34);
      ctx.fillText(label, labelX, RULER_HEIGHT / 2);
    }
  }

  // Center zero-axis hairline
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, Math.round(midY) + 0.5);
  ctx.lineTo(width, Math.round(midY) + 0.5);
  ctx.stroke();

  // 3. Existing Audio-Region Remarks Shading
  if (showPins && durationMs > 0) {
    for (const item of remarkItems) {
      if (!item.isRegion || item.endMs == null) continue;
      const x1 = (item.timeMs / safeDuration) * width;
      const x2 = (item.endMs / safeDuration) * width;
      const spanW = Math.max(3, x2 - x1);
      const isSelected =
        item.remark.id === selectedRemarkId ||
        item.remark.id === pulsingRemarkId;
      const isResolved = item.remark.status === 'resolved';

      ctx.fillStyle = isSelected
        ? 'rgba(245, 245, 245, 0.14)'
        : isResolved
          ? 'rgba(22, 136, 76, 0.10)'
          : 'rgba(226, 185, 105, 0.10)';
      ctx.fillRect(x1, RULER_HEIGHT + 1, spanW, height - RULER_HEIGHT - 1);

      if (isSelected) {
        ctx.strokeStyle = 'rgba(245, 245, 245, 0.72)';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.round(x1) + 0.5,
          RULER_HEIGHT + 1.5,
          Math.max(2, Math.round(spanW) - 1),
          height - RULER_HEIGHT - 3,
        );
      }
    }
  }

  // 3b. Focused Range Highlight (triggered from RemarksSidebar audio-region/transcript click)
  if (focusedRange && durationMs > 0 && focusedRange.endMs > focusedRange.startMs) {
    const fx1 = (focusedRange.startMs / safeDuration) * width;
    const fx2 = (focusedRange.endMs / safeDuration) * width;
    const fw = Math.max(3, fx2 - fx1);
    ctx.fillStyle = 'rgba(245, 245, 245, 0.16)';
    ctx.fillRect(fx1, RULER_HEIGHT + 1, fw, height - RULER_HEIGHT - 1);
    ctx.strokeStyle = 'rgba(245, 245, 245, 0.85)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(
      Math.round(fx1) + 0.5,
      RULER_HEIGHT + 1.5,
      Math.max(2, Math.round(fw) - 1),
      height - RULER_HEIGHT - 3,
    );
  }

  // 4. Active Loop Region Highlight & Brackets
  if (loopRegion && durationMs > 0 && loopRegion.endMs > loopRegion.startMs) {
    const lx1 = (loopRegion.startMs / safeDuration) * width;
    const lx2 = (loopRegion.endMs / safeDuration) * width;
    const lw = Math.max(3, lx2 - lx1);

    ctx.fillStyle = 'rgba(22, 136, 76, 0.16)';
    ctx.fillRect(lx1, RULER_HEIGHT + 1, lw, height - RULER_HEIGHT - 1);

    ctx.strokeStyle = '#16884c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lx1 + 5, RULER_HEIGHT + 3);
    ctx.lineTo(lx1, RULER_HEIGHT + 3);
    ctx.lineTo(lx1, height - 3);
    ctx.lineTo(lx1 + 5, height - 3);
    ctx.moveTo(lx2 - 5, RULER_HEIGHT + 3);
    ctx.lineTo(lx2, RULER_HEIGHT + 3);
    ctx.lineTo(lx2, height - 3);
    ctx.lineTo(lx2 - 5, height - 3);
    ctx.stroke();
  }

  // 5. Waveform Bars
  const activeSelectionRange: { startMs: number; endMs: number } | null =
    dragRange
      ? {
          startMs: Math.min(dragRange.startMs, dragRange.currentMs),
          endMs: Math.max(dragRange.startMs, dragRange.currentMs),
        }
      : draftAnchor?.kind === 'audio-region'
        ? { startMs: draftAnchor.startMs, endMs: draftAnchor.endMs }
        : null;

  const barCount = peaks.length;
  if (barCount > 0) {
    const step = width / barCount;
    const barWidth = Math.max(1.2, Math.min(3.5, step * 0.62));
    const halfMax = waveHeight / 2 - 2;
    const playX = (currentTimeMs / safeDuration) * width;

    for (let i = 0; i < barCount; i += 1) {
      const amp = clampNumber(peaks[i] ?? 0.08, 0.05, 1);
      const x = i * step + (step - barWidth) / 2;
      const barCenterMs = ((i + 0.5) / barCount) * safeDuration;
      const isPlayed = x + barWidth / 2 <= playX;
      const barHalfH = Math.max(2, amp * halfMax);
      const y = midY - barHalfH;
      const barH = barHalfH * 2;

      const inActiveSelection =
        activeSelectionRange !== null &&
        barCenterMs >= activeSelectionRange.startMs &&
        barCenterMs <= activeSelectionRange.endMs;
      const inLoop =
        loopRegion !== null &&
        barCenterMs >= loopRegion.startMs &&
        barCenterMs <= loopRegion.endMs;

      if (inActiveSelection) {
        ctx.fillStyle = isPlayed ? '#ffffff' : '#b8b8b8';
      } else if (inLoop) {
        ctx.fillStyle = isPlayed ? '#6cc794' : '#2e6346';
      } else {
        ctx.fillStyle = isPlayed ? '#f5f5f5' : '#3a3a3a';
      }

      drawRoundedBar(ctx, x, y, barWidth, barH, Math.min(barWidth / 2, 1.5));
    }
  }

  // 6. Active Drag / Draft Region Overlay
  if (activeSelectionRange && durationMs > 0) {
    const rx1 = (activeSelectionRange.startMs / safeDuration) * width;
    const rx2 = (activeSelectionRange.endMs / safeDuration) * width;
    const rw = Math.max(2, rx2 - rx1);

    ctx.fillStyle = 'rgba(245, 245, 245, 0.11)';
    ctx.fillRect(rx1, RULER_HEIGHT + 1, rw, height - RULER_HEIGHT - 1);

    ctx.save();
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(
      Math.round(rx1) + 0.5,
      RULER_HEIGHT + 1.5,
      Math.max(2, Math.round(rw) - 1),
      height - RULER_HEIGHT - 3,
    );
    ctx.restore();
  }

  // 7. Draft Point Anchor Marker
  if (draftAnchor?.kind === 'audio-point' && durationMs > 0) {
    const px = (draftAnchor.timeMs / safeDuration) * width;
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, RULER_HEIGHT);
    ctx.lineTo(px, height);
    ctx.stroke();

    ctx.fillStyle = '#f5f5f5';
    ctx.beginPath();
    ctx.arc(px, midY, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // 8. Hover Crosshair
  if (hoverX !== null && !dragRange) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 245, 245, 0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(hoverX) + 0.5, RULER_HEIGHT);
    ctx.lineTo(Math.round(hoverX) + 0.5, height);
    ctx.stroke();
    ctx.restore();
  }

  // 9. Emerald Playhead (#16884c)
  const playheadX = clampNumber(
    (currentTimeMs / safeDuration) * width,
    0.5,
    width - 0.5,
  );
  ctx.strokeStyle = '#16884c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(playheadX, RULER_HEIGHT - 2);
  ctx.lineTo(playheadX, height);
  ctx.stroke();

  ctx.fillStyle = '#6cc794';
  ctx.beginPath();
  ctx.moveTo(playheadX, RULER_HEIGHT + 5);
  ctx.lineTo(playheadX - 5, RULER_HEIGHT - 3);
  ctx.lineTo(playheadX + 5, RULER_HEIGHT - 3);
  ctx.closePath();
  ctx.fill();
}

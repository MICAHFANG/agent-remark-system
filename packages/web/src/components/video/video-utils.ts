import type { CreateRemarkInlineAttachment } from '../../lib/api';

export interface RenderedVideoRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface VideoDragRegionState {
  startXPct: number;
  startYPct: number;
  currentXPct: number;
  currentYPct: number;
}

export function computeContainedVideoRect(
  containerW: number,
  containerH: number,
  naturalW: number,
  naturalH: number,
): RenderedVideoRect {
  if (containerW <= 0 || containerH <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const safeW = naturalW > 0 ? naturalW : 16;
  const safeH = naturalH > 0 ? naturalH : 9;
  const containerRatio = containerW / containerH;
  const videoRatio = safeW / safeH;

  let width = containerW;
  let height = containerH;
  if (videoRatio > containerRatio) {
    height = containerW / videoRatio;
  } else {
    width = containerH * videoRatio;
  }
  return {
    left: (containerW - width) / 2,
    top: (containerH - height) / 2,
    width,
    height,
  };
}

export function captureVideoFrameSnapshot(
  video: HTMLVideoElement | null,
  timeMs: number,
): CreateRemarkInlineAttachment | null {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  try {
    const maxWidth = 1280;
    const scale =
      video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    const outW = Math.max(1, Math.round(video.videoWidth * scale));
    const outH = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, outW, outH);

    let dataUrl = '';
    let ext = 'jpg';
    try {
      dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    } catch {
      dataUrl = canvas.toDataURL('image/png');
      ext = 'png';
    }
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return null;
    }

    return {
      dataUrl,
      filename: `frame-${Math.max(0, Math.round(timeMs))}ms.${ext}`,
      kind: 'snapshot',
    };
  } catch {
    return null;
  }
}

export function isTypingTargetElement(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { StageCursorPoint } from '../../types/workbench';

export const RULER_SIZE = 22;

const MAJOR_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
const RULER_FONT = '9px "DotGothic16", ui-monospace, SFMono-Regular, Menlo, monospace';

export interface DraftingRulersProps {
  /** Whether the top/left rulers and live cursor guide lines are visible (defaults to true) */
  visible?: boolean;
  /** Horizontal offset (px) of logical canvas 0 relative to the inner stage viewport left edge */
  originX: number;
  /** Vertical offset (px) of logical canvas 0 relative to the inner stage viewport top edge */
  originY: number;
  /** Logical-to-screen zoom scale (1 for WebStage, zoom for ImageCanvasStage) */
  scale: number;
  /** Logical width of the active frame/image (highlighted as 0..W span on top ruler) */
  canvasWidth: number | null;
  /** Logical height of the active frame/image (highlighted as 0..H span on left ruler) */
  canvasHeight: number | null;
  /** Live cursor coordinate relative to the inner stage viewport top-left, or null when idle */
  cursor: StageCursorPoint | null;
  /** Emphasize active canvas span while interactively resizing */
  activeResize?: boolean;
  /** Stage content rendered inside the ruled area */
  children: ReactNode;
  className?: string;
}

function pickMajorStep(scale: number): number {
  const minScreenSpacing = 64;
  for (const step of MAJOR_STEPS) {
    if (step * scale >= minScreenSpacing) {
      return step;
    }
  }
  return MAJOR_STEPS[MAJOR_STEPS.length - 1]!;
}

function getSubdivisions(majorStep: number): number {
  if (majorStep === 1) return 1;
  if (majorStep === 2) return 2;
  if (majorStep === 25 || majorStep === 250) return 5;
  return 5;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderHorizontalRuler(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  originX: number,
  scale: number,
  canvasWidth: number | null,
  cursorX: number | null,
  activeResize: boolean,
) {
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const targetW = Math.max(1, Math.round(cssWidth * dpr));
  const targetH = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Base background
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // Highlight active canvas span [0..W]
  const spanStart = originX;
  const spanEnd = canvasWidth != null ? originX + canvasWidth * scale : null;
  if (spanEnd != null && canvasWidth != null && canvasWidth > 0) {
    const drawStart = Math.max(0, spanStart);
    const drawEnd = Math.min(cssWidth, spanEnd);
    if (drawEnd > drawStart) {
      ctx.fillStyle = activeResize
        ? 'rgba(245, 245, 245, 0.11)'
        : 'rgba(245, 245, 245, 0.05)';
      ctx.fillRect(drawStart, 0, drawEnd - drawStart, cssHeight);

      // Subtle bottom edge accent for active span
      ctx.fillStyle = activeResize ? '#f5f5f5' : '#555555';
      ctx.fillRect(drawStart, cssHeight - 1, drawEnd - drawStart, 1);
    }

    // Crisp 0 and W boundary markers
    ctx.fillStyle = activeResize ? '#f5f5f5' : '#666666';
    if (spanStart >= 0 && spanStart <= cssWidth) {
      ctx.fillRect(Math.round(spanStart) + 0.5, 0, 1, cssHeight);
    }
    if (spanEnd >= 0 && spanEnd <= cssWidth) {
      ctx.fillRect(Math.round(spanEnd) - 0.5, 0, 1, cssHeight);
    }
  }

  // Adaptive ticks
  const safeScale = Math.max(scale, 0.01);
  const majorStep = pickMajorStep(safeScale);
  const subdivisions = getSubdivisions(majorStep);
  const minorStep = majorStep / subdivisions;

  const minDoc = (0 - originX) / safeScale;
  const maxDoc = (cssWidth - originX) / safeScale;
  const firstMinorIdx = Math.floor(minDoc / minorStep) - 1;
  const lastMinorIdx = Math.ceil(maxDoc / minorStep) + 1;

  ctx.font = RULER_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  for (let i = firstMinorIdx; i <= lastMinorIdx; i++) {
    const docVal = i * minorStep;
    const screenX = originX + docVal * safeScale;
    if (screenX < -2 || screenX > cssWidth + 2) continue;

    const isMajor = Math.abs(i % subdivisions) === 0;
    const inSpan =
      canvasWidth != null && docVal >= -0.001 && docVal <= canvasWidth + 0.001;

    const px = Math.round(screenX) + 0.5;
    if (isMajor) {
      ctx.strokeStyle = inSpan ? '#666666' : '#3a3a3a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, cssHeight - 9);
      ctx.lineTo(px, cssHeight);
      ctx.stroke();

      const label = String(Math.round(docVal));
      ctx.fillStyle = inSpan ? '#929292' : '#5c5c5c';
      ctx.fillText(label, Math.round(screenX) + 3, 2);
    } else if (minorStep * safeScale >= 6) {
      ctx.strokeStyle = inSpan ? '#3e3e3e' : '#2a2a2a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, cssHeight - 4);
      ctx.lineTo(px, cssHeight);
      ctx.stroke();
    }
  }

  // Live cursor marker tick + numeric X pill
  if (cursorX != null && cursorX >= 0 && cursorX <= cssWidth) {
    const docX = Math.round((cursorX - originX) / safeScale);
    const label = `${docX}`;
    const tickX = Math.round(cursorX) + 0.5;

    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tickX, 0);
    ctx.lineTo(tickX, cssHeight);
    ctx.stroke();

    ctx.font = RULER_FONT;
    const textW = ctx.measureText(label).width;
    const pillW = Math.ceil(textW) + 8;
    const pillH = 14;
    const preferredX = cursorX + 4;
    const pillX =
      preferredX + pillW <= cssWidth - 2
        ? preferredX
        : Math.max(2, cursorX - pillW - 4);
    const pillY = Math.round((cssHeight - pillH) / 2);

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 2.5);
    ctx.fillStyle = '#050505';
    ctx.fill();
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
  }

  ctx.restore();
}

function renderVerticalRuler(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  originY: number,
  scale: number,
  canvasHeight: number | null,
  cursorY: number | null,
  activeResize: boolean,
) {
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const targetW = Math.max(1, Math.round(cssWidth * dpr));
  const targetH = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Base background
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // Highlight active canvas span [0..H]
  const spanStart = originY;
  const spanEnd = canvasHeight != null ? originY + canvasHeight * scale : null;
  if (spanEnd != null && canvasHeight != null && canvasHeight > 0) {
    const drawStart = Math.max(0, spanStart);
    const drawEnd = Math.min(cssHeight, spanEnd);
    if (drawEnd > drawStart) {
      ctx.fillStyle = activeResize
        ? 'rgba(245, 245, 245, 0.11)'
        : 'rgba(245, 245, 245, 0.05)';
      ctx.fillRect(0, drawStart, cssWidth, drawEnd - drawStart);

      // Subtle right edge accent for active span
      ctx.fillStyle = activeResize ? '#f5f5f5' : '#555555';
      ctx.fillRect(cssWidth - 1, drawStart, 1, drawEnd - drawStart);
    }

    ctx.fillStyle = activeResize ? '#f5f5f5' : '#666666';
    if (spanStart >= 0 && spanStart <= cssHeight) {
      ctx.fillRect(0, Math.round(spanStart) + 0.5, cssWidth, 1);
    }
    if (spanEnd >= 0 && spanEnd <= cssHeight) {
      ctx.fillRect(0, Math.round(spanEnd) - 0.5, cssWidth, 1);
    }
  }

  // Adaptive ticks
  const safeScale = Math.max(scale, 0.01);
  const majorStep = pickMajorStep(safeScale);
  const subdivisions = getSubdivisions(majorStep);
  const minorStep = majorStep / subdivisions;

  const minDoc = (0 - originY) / safeScale;
  const maxDoc = (cssHeight - originY) / safeScale;
  const firstMinorIdx = Math.floor(minDoc / minorStep) - 1;
  const lastMinorIdx = Math.ceil(maxDoc / minorStep) + 1;

  ctx.font = RULER_FONT;

  for (let i = firstMinorIdx; i <= lastMinorIdx; i++) {
    const docVal = i * minorStep;
    const screenY = originY + docVal * safeScale;
    if (screenY < -2 || screenY > cssHeight + 2) continue;

    const isMajor = Math.abs(i % subdivisions) === 0;
    const inSpan =
      canvasHeight != null && docVal >= -0.001 && docVal <= canvasHeight + 0.001;

    const py = Math.round(screenY) + 0.5;
    if (isMajor) {
      ctx.strokeStyle = inSpan ? '#666666' : '#3a3a3a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cssWidth - 9, py);
      ctx.lineTo(cssWidth, py);
      ctx.stroke();

      const label = String(Math.round(docVal));
      ctx.save();
      ctx.translate(2, Math.round(screenY) + 3);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = inSpan ? '#929292' : '#5c5c5c';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    } else if (minorStep * safeScale >= 6) {
      ctx.strokeStyle = inSpan ? '#3e3e3e' : '#2a2a2a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cssWidth - 4, py);
      ctx.lineTo(cssWidth, py);
      ctx.stroke();
    }
  }

  // Live cursor marker tick + rotated numeric Y pill
  if (cursorY != null && cursorY >= 0 && cursorY <= cssHeight) {
    const docY = Math.round((cursorY - originY) / safeScale);
    const label = `${docY}`;
    const tickY = Math.round(cursorY) + 0.5;

    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, tickY);
    ctx.lineTo(cssWidth, tickY);
    ctx.stroke();

    ctx.font = RULER_FONT;
    const textW = ctx.measureText(label).width;
    const pillLength = Math.ceil(textW) + 8;
    const pillThickness = 14;
    const preferredY = cursorY + 4;
    const pillY =
      preferredY + pillLength <= cssHeight - 2
        ? preferredY
        : Math.max(2, cursorY - pillLength - 4);
    const pillX = Math.round((cssWidth - pillThickness) / 2);

    drawRoundedRectPath(ctx, pillX, pillY, pillThickness, pillLength, 2.5);
    ctx.fillStyle = '#050505';
    ctx.fill();
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.translate(pillX + pillThickness / 2, pillY + pillLength / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 0.5);
    ctx.restore();
  }

  ctx.restore();
}

export function DraftingRulers({
  visible = true,
  originX,
  originY,
  scale,
  canvasWidth,
  canvasHeight,
  cursor,
  activeResize = false,
  children,
  className = '',
}: DraftingRulersProps) {
  const topHostRef = useRef<HTMLDivElement | null>(null);
  const leftHostRef = useRef<HTMLDivElement | null>(null);
  const topCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [rulerDims, setRulerDims] = useState({ topW: 0, leftH: 0 });
  const [fontsLoadedNonce, setFontsLoadedNonce] = useState(0);

  // Trigger a crisp redraw once DotGothic16 finishes loading
  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) setFontsLoadedNonce((n) => n + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  // Measure ruler tracks via ResizeObserver
  useEffect(() => {
    if (!visible) return;
    const topEl = topHostRef.current;
    const leftEl = leftHostRef.current;
    if (!topEl && !leftEl) return;

    const update = () => {
      const nextTopW = topEl ? Math.round(topEl.clientWidth) : 0;
      const nextLeftH = leftEl ? Math.round(leftEl.clientHeight) : 0;
      setRulerDims((prev) =>
        prev.topW === nextTopW && prev.leftH === nextLeftH
          ? prev
          : { topW: nextTopW, leftH: nextLeftH },
      );
    };

    update();
    const ro = new ResizeObserver(update);
    if (topEl) ro.observe(topEl);
    if (leftEl) ro.observe(leftEl);
    return () => ro.disconnect();
  }, [visible]);

  // Draw both rulers whenever geometry, zoom, or cursor changes
  useEffect(() => {
    if (!visible) return;
    if (topCanvasRef.current && rulerDims.topW > 0) {
      renderHorizontalRuler(
        topCanvasRef.current,
        rulerDims.topW,
        RULER_SIZE,
        originX,
        scale,
        canvasWidth,
        cursor?.x ?? null,
        activeResize,
      );
    }
    if (leftCanvasRef.current && rulerDims.leftH > 0) {
      renderVerticalRuler(
        leftCanvasRef.current,
        RULER_SIZE,
        rulerDims.leftH,
        originY,
        scale,
        canvasHeight,
        cursor?.y ?? null,
        activeResize,
      );
    }
  }, [
    visible,
    rulerDims.topW,
    rulerDims.leftH,
    originX,
    originY,
    scale,
    canvasWidth,
    canvasHeight,
    cursor?.x,
    cursor?.y,
    activeResize,
    fontsLoadedNonce,
  ]);

  const safeScale = Math.max(scale, 0.01);
  const liveDocX =
    cursor != null ? Math.round((cursor.x - originX) / safeScale) : null;
  const liveDocY =
    cursor != null ? Math.round((cursor.y - originY) / safeScale) : null;

  return (
    <div
      className={`relative flex-1 min-h-0 min-w-0 overflow-hidden bg-[#101010] ${className}`}
    >
      {visible && (
        <>
          {/* 22×22 Corner Tile */}
          <div
            style={{ width: RULER_SIZE, height: RULER_SIZE }}
            title={
              liveDocX != null && liveDocY != null
                ? `指针坐标 X: ${liveDocX}px, Y: ${liveDocY}px`
                : '制图标尺 (px)'
            }
            className={`absolute top-0 left-0 z-30 flex items-center justify-center bg-[#111111] border-r border-b select-none pointer-events-none transition-colors ${
              cursor ? 'border-[#555555] text-[#f5f5f5]' : 'border-[#222222] text-[#777777]'
            }`}
          >
            <span className="ars-font-dot text-[9px] leading-none tracking-tight">
              px
            </span>
          </div>

          {/* Top Horizontal Ruler (22px height) */}
          <div
            ref={topHostRef}
            style={{ left: RULER_SIZE, height: RULER_SIZE }}
            className="absolute top-0 right-0 z-30 bg-[#111111] border-b border-[#222222] select-none pointer-events-none overflow-hidden"
          >
            <canvas ref={topCanvasRef} className="block w-full h-full" />
          </div>

          {/* Left Vertical Ruler (22px width) */}
          <div
            ref={leftHostRef}
            style={{ top: RULER_SIZE, width: RULER_SIZE }}
            className="absolute bottom-0 left-0 z-30 bg-[#111111] border-r border-[#222222] select-none pointer-events-none overflow-hidden"
          >
            <canvas ref={leftCanvasRef} className="block w-full h-full" />
          </div>
        </>
      )}

      {/* Inner Stage Container */}
      <div
        style={visible ? { top: RULER_SIZE, left: RULER_SIZE } : undefined}
        className="absolute inset-0 min-w-0 min-h-0 flex flex-col"
      >
        {children}

        {/* Live Cursor Guide Lines across the stage */}
        {visible && cursor && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[25] overflow-hidden"
          >
            <div
              style={{
                transform: `translate3d(${Math.round(cursor.x)}px, 0, 0)`,
              }}
              className="absolute top-0 bottom-0 left-0 w-px bg-[rgba(245,245,245,0.22)]"
            />
            <div
              style={{
                transform: `translate3d(0, ${Math.round(cursor.y)}px, 0)`,
              }}
              className="absolute left-0 right-0 top-0 h-px bg-[rgba(245,245,245,0.22)]"
            />
            {liveDocX != null && liveDocY != null && (
              <div className="absolute bottom-2 left-2 px-1.5 py-[2px] rounded-[3px] bg-[#050505]/90 border border-[#333333] ars-font-dot text-[10px] leading-none text-[#888888] tracking-wide">
                X {liveDocX} · Y {liveDocY}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Ruler,
} from 'lucide-react';
import { clampNumber } from '../lib/composer-utils';
import { formatBrowserUrlHint, VIEWPORT_PRESETS } from '../lib/labels';
import type {
  OverlayMessage,
  StageCursorPoint,
  ViewportPreset,
} from '../types/workbench';
import { DraftingRulers } from './ui/DraftingRulers';

const MIN_CUSTOM_W = 280;
const MAX_CUSTOM_W = 2560;
const MIN_CUSTOM_H = 320;
const MAX_CUSTOM_H = 2000;

type ResizeAxis = 'x' | 'y' | 'xy';

interface FrameMetrics {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

interface ResizeDragState {
  axis: ResizeAxis;
  startClientX: number;
  startClientY: number;
  startWidth: number;
  startHeight: number;
}

export interface WebStageProps {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  targetUrl: string | null;
  proxyUrl: string | null;
  currentRoute: string;
  overlayReady: boolean;
  proxyReachable: 'unknown' | 'online' | 'offline';
  onConfigureTargetUrl: (url: string) => Promise<void>;
  onRefresh: () => void;
  onIframeLoad: () => void;
  onIframeError: () => void;
  reloadKey: number;
}

export function WebStage({
  iframeRef,
  targetUrl,
  proxyUrl,
  currentRoute,
  overlayReady,
  proxyReachable,
  onConfigureTargetUrl,
  onRefresh,
  onIframeLoad,
  onIframeError,
  reloadKey,
}: WebStageProps) {
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const iframeBoxRef = useRef<HTMLDivElement | null>(null);
  const widthInputRef = useRef<HTMLInputElement | null>(null);

  const [viewport, setViewport] = useState<ViewportPreset>('desktop');
  const [customSize, setCustomSize] = useState<{ width: number; height: number }>({
    width: 1024,
    height: 720,
  });
  const [widthDraft, setWidthDraft] = useState('1024');
  const [heightDraft, setHeightDraft] = useState('720');
  const [showRulers, setShowRulers] = useState(true);

  const [quickUrl, setQuickUrl] = useState('http://localhost:3333');
  const [submitting, setSubmitting] = useState(false);
  const [iframeLoading, setIframeLoading] = useState(false);

  const [metrics, setMetrics] = useState<FrameMetrics>({
    originX: 20,
    originY: 54,
    width: 0,
    height: 0,
  });
  const [localCursor, setLocalCursor] = useState<StageCursorPoint | null>(null);
  const [iframeCursor, setIframeCursor] = useState<StageCursorPoint | null>(null);
  const [resizeDrag, setResizeDrag] = useState<ResizeDragState | null>(null);

  useEffect(() => {
    setIframeCursor(null);
    if (proxyUrl) {
      setIframeLoading(true);
    }
  }, [proxyUrl, reloadKey]);

  // Listen directly to iframe cursor telemetry so 60Hz pointer moves stay local to WebStage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframeWin = iframeRef.current?.contentWindow;
      if (!iframeWin || event.source !== iframeWin) return;
      const data = event.data as OverlayMessage | null | undefined;
      if (!data || typeof data !== 'object' || data.source !== 'ars-overlay') {
        return;
      }

      if (data.type === 'ars:cursor-move') {
        const x = data.payload?.x;
        const y = data.payload?.y;
        if (
          typeof x === 'number' &&
          Number.isFinite(x) &&
          typeof y === 'number' &&
          Number.isFinite(y)
        ) {
          setIframeCursor({ x, y });
        }
      } else if (data.type === 'ars:cursor-leave') {
        setIframeCursor(null);
        setLocalCursor(null);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [iframeRef]);

  // Keep draft numeric inputs synced when customSize changes externally (e.g. handle drag / swap)
  useEffect(() => {
    setWidthDraft(String(customSize.width));
    setHeightDraft(String(customSize.height));
  }, [customSize.width, customSize.height]);

  const measureFrame = useCallback(() => {
    const stageEl = stageScrollRef.current;
    const iframeBoxEl = iframeBoxRef.current;
    if (!stageEl || !iframeBoxEl) return;

    const stageRect = stageEl.getBoundingClientRect();
    const boxRect = iframeBoxEl.getBoundingClientRect();
    const next: FrameMetrics = {
      originX: boxRect.left - stageRect.left,
      originY: boxRect.top - stageRect.top,
      width: Math.round(boxRect.width),
      height: Math.round(boxRect.height),
    };

    setMetrics((prev) =>
      Math.abs(prev.originX - next.originX) < 0.5 &&
      Math.abs(prev.originY - next.originY) < 0.5 &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    measureFrame();
  }, [measureFrame, viewport, customSize.width, customSize.height, showRulers, proxyUrl]);

  useEffect(() => {
    const stageEl = stageScrollRef.current;
    const iframeBoxEl = iframeBoxRef.current;
    if (!stageEl || !iframeBoxEl) return;

    measureFrame();
    const ro = new ResizeObserver(measureFrame);
    ro.observe(stageEl);
    ro.observe(iframeBoxEl);
    window.addEventListener('resize', measureFrame);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureFrame);
    };
  }, [measureFrame, targetUrl, proxyUrl]);

  // Interactive drag-resize listeners on window while dragging
  useEffect(() => {
    if (!resizeDrag) return;

    const handleMouseMove = (event: MouseEvent) => {
      const dx = event.clientX - resizeDrag.startClientX;
      const dy = event.clientY - resizeDrag.startClientY;

      const stageEl = stageScrollRef.current;
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect();
        setLocalCursor({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
      }

      setCustomSize((prev) => {
        let nextW = prev.width;
        let nextH = prev.height;

        if (resizeDrag.axis === 'x' || resizeDrag.axis === 'xy') {
          // Account smoothly for mx-auto centering (2x while narrower than stage, 1x once overflowing)
          const availW = stageEl
            ? Math.max(MIN_CUSTOM_W, stageEl.clientWidth - 42)
            : MAX_CUSTOM_W;
          let rawW: number;
          if (resizeDrag.startWidth < availW) {
            const dxToFill = (availW - resizeDrag.startWidth) / 2;
            rawW =
              dx <= dxToFill
                ? resizeDrag.startWidth + dx * 2
                : availW + (dx - dxToFill);
          } else {
            const dxToShrink = availW - resizeDrag.startWidth;
            rawW =
              dx >= dxToShrink
                ? resizeDrag.startWidth + dx
                : availW + (dx - dxToShrink) * 2;
          }
          nextW = clampNumber(Math.round(rawW), MIN_CUSTOM_W, MAX_CUSTOM_W);
        }
        if (resizeDrag.axis === 'y' || resizeDrag.axis === 'xy') {
          nextH = clampNumber(
            Math.round(resizeDrag.startHeight + dy),
            MIN_CUSTOM_H,
            MAX_CUSTOM_H,
          );
        }
        if (nextW === prev.width && nextH === prev.height) return prev;
        return { width: nextW, height: nextH };
      });
    };

    const handleMouseUp = () => {
      setResizeDrag(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizeDrag]);

  const commitCustomDimension = (axis: 'width' | 'height', raw: string) => {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isNaN(parsed)) {
      if (axis === 'width') setWidthDraft(String(customSize.width));
      else setHeightDraft(String(customSize.height));
      return;
    }

    if (axis === 'width') {
      const clamped = clampNumber(parsed, MIN_CUSTOM_W, MAX_CUSTOM_W);
      setCustomSize((prev) => ({ ...prev, width: clamped }));
      setWidthDraft(String(clamped));
    } else {
      const clamped = clampNumber(parsed, MIN_CUSTOM_H, MAX_CUSTOM_H);
      setCustomSize((prev) => ({ ...prev, height: clamped }));
      setHeightDraft(String(clamped));
    }
  };

  const handleDimInputKeyDown = (
    axis: 'width' | 'height',
    event: ReactKeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitCustomDimension(axis, event.currentTarget.value);
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const step = event.shiftKey ? 1 : 10;
      const delta = event.key === 'ArrowUp' ? step : -step;
      if (axis === 'width') {
        const next = clampNumber(customSize.width + delta, MIN_CUSTOM_W, MAX_CUSTOM_W);
        setCustomSize((prev) => ({ ...prev, width: next }));
      } else {
        const next = clampNumber(customSize.height + delta, MIN_CUSTOM_H, MAX_CUSTOM_H);
        setCustomSize((prev) => ({ ...prev, height: next }));
      }
    }
  };

  const enterCustomFromCurrent = (focusWidth = false) => {
    const boxRect = iframeBoxRef.current?.getBoundingClientRect();
    if (boxRect && boxRect.width > 0 && boxRect.height > 0) {
      const nextW = clampNumber(Math.round(boxRect.width), MIN_CUSTOM_W, MAX_CUSTOM_W);
      const nextH = clampNumber(Math.round(boxRect.height), MIN_CUSTOM_H, MAX_CUSTOM_H);
      setCustomSize({ width: nextW, height: nextH });
    }
    setViewport('custom');
    if (focusWidth) {
      window.requestAnimationFrame(() => {
        widthInputRef.current?.focus();
        widthInputRef.current?.select();
      });
    }
  };

  const handleSwapOrientation = () => {
    const nextW = clampNumber(customSize.height, MIN_CUSTOM_W, MAX_CUSTOM_W);
    const nextH = clampNumber(customSize.width, MIN_CUSTOM_H, MAX_CUSTOM_H);
    setViewport('custom');
    setCustomSize({ width: nextW, height: nextH });
  };

  const startResize = (axis: ResizeAxis, event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();

    const boxRect = iframeBoxRef.current?.getBoundingClientRect();
    const currentW = clampNumber(
      Math.round(boxRect?.width ?? customSize.width),
      MIN_CUSTOM_W,
      MAX_CUSTOM_W,
    );
    const currentH = clampNumber(
      Math.round(boxRect?.height ?? customSize.height),
      MIN_CUSTOM_H,
      MAX_CUSTOM_H,
    );

    setViewport('custom');
    setCustomSize({ width: currentW, height: currentH });
    setResizeDrag({
      axis,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidth: currentW,
      startHeight: currentH,
    });
  };

  const activePreset = VIEWPORT_PRESETS.find((p) => p.id === viewport);
  const browserUrlHint = formatBrowserUrlHint(targetUrl, currentRoute);

  // Empty state: targetUrl not configured yet
  if (!targetUrl) {
    return (
      <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
        <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
          <div className="max-w-[420px] w-full rounded-[10px] border border-[#555555] bg-[#111111] p-6 text-center space-y-4">
            <div className="w-11 h-11 mx-auto rounded-[8px] bg-[#252525] border border-[#333333] flex items-center justify-center text-[#f5f5f5]">
              <Globe className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[14px] font-bold text-[#f5f5f5]">
                尚未配置网页预览目标地址
              </h2>
              <p className="text-[12px] text-[#888888] leading-[1.55]">
                输入本地开发服务器地址，ARS 将通过独立代理端口自动注入隔离批注浮层，无需修改目标项目源码。
              </p>
            </div>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!quickUrl.trim()) return;
                setSubmitting(true);
                try {
                  await onConfigureTargetUrl(quickUrl.trim());
                } finally {
                  setSubmitting(false);
                }
              }}
              className="flex flex-col gap-2.5"
            >
              <input
                type="url"
                value={quickUrl}
                onChange={(event) => setQuickUrl(event.target.value)}
                placeholder="http://localhost:3333"
                required
                className="w-full px-3 py-2 rounded-[4px] bg-[#252525] border border-[#555555] text-[12px] text-[#f5f5f5] placeholder:text-[#777777] focus:outline-none focus:border-[#f5f5f5] transition-colors"
              />
              <button
                type="submit"
                disabled={submitting}
                className="ars-btn-primary w-full"
              >
                {submitting ? '正在连接...' : '启动代理预览'}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  // Error state: proxy disabled or missing
  if (!proxyUrl) {
    return (
      <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
        <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
          <div className="max-w-[420px] w-full rounded-[10px] border border-[#b85c5c] bg-[#111111] p-6 text-center space-y-3.5">
            <AlertTriangle className="w-7 h-7 text-[#f3b2b2] mx-auto" />
            <h2 className="text-[14px] font-bold text-[#f5f5f5]">
              反向代理服务未启用
            </h2>
            <p className="text-[12px] text-[#888888] leading-[1.55]">
              当前服务未返回可用代理端口，请确认已通过{' '}
              <code className="font-mono px-1.5 py-0.5 rounded-[3px] bg-[#252525] border border-[#333333] text-[#f5f5f5] text-[11px]">
                ars serve
              </code>{' '}
              启动，或点击右上角「接入脚本」手动引入。
            </p>
            <button
              type="button"
              onClick={onRefresh}
              className="ars-btn-secondary mx-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重试连接</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const isCustom = viewport === 'custom';
  const presetMaxWidth =
    activePreset?.widthPx != null ? activePreset.widthPx + 2 : 1282;

  // Map iframe cursor coordinates into stage-local space using the iframe's measured offset
  const effectiveCursor: StageCursorPoint | null = resizeDrag
    ? localCursor
    : iframeCursor
      ? {
          x: metrics.originX + iframeCursor.x,
          y: metrics.originY + iframeCursor.y,
        }
      : localCursor;

  const resizeCursorClass =
    resizeDrag?.axis === 'x'
      ? 'cursor-ew-resize'
      : resizeDrag?.axis === 'y'
        ? 'cursor-ns-resize'
        : 'cursor-nwse-resize';

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
      {/* 40px Viewport Bar — compact & overflow-free at 1280px–1600px */}
      <div className="h-[40px] shrink-0 px-[14px] bg-[#111111] border-b border-[#222222] flex items-center justify-between gap-2 min-w-0">
        {/* Left: Route Pill & Overlay Sync Indicator */}
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div
            className="ars-route-pill max-w-[200px]"
            title={`当前路由：${currentRoute || '/'} · ${
              overlayReady ? '浮层已同步' : '等待浮层'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                overlayReady ? 'bg-[#16884c]' : 'bg-[#777777]'
              }`}
            />
            <span className="text-[#888888] text-[11px] shrink-0 hidden xl:inline">
              路由
            </span>
            <span className="truncate">{currentRoute || '/'}</span>
          </div>

          <span
            title={
              overlayReady
                ? '页面批注浮层已建立双向通信'
                : '等待页面加载批注浮层'
            }
            className="hidden 2xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-[#101010] border border-[#333333] text-[11px] text-[#888888] shrink-0"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                overlayReady ? 'bg-[#16884c]' : 'bg-[#777777]'
              }`}
            />
            <span>{overlayReady ? '浮层已同步' : '等待浮层'}</span>
          </span>
        </div>

        {/* Center: Viewport Segmented Toggle + Custom W × H Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="ars-segmented shrink-0" role="group" aria-label="视口切换">
            {VIEWPORT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  if (preset.id === 'custom') {
                    enterCustomFromCurrent(false);
                  } else {
                    setViewport(preset.id);
                  }
                }}
                className={`ars-seg-btn !px-2 xl:!px-2.5 ${
                  viewport === preset.id ? 'active' : ''
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {isCustom ? (
            <div
              className="inline-flex items-center gap-1 h-[28px] px-1.5 rounded-[4px] bg-[#101010] border border-[#555555] shrink-0"
              aria-label="自定义视口尺寸"
            >
              <input
                ref={widthInputRef}
                type="number"
                min={MIN_CUSTOM_W}
                max={MAX_CUSTOM_W}
                value={widthDraft}
                onChange={(event) => setWidthDraft(event.target.value)}
                onBlur={(event) => commitCustomDimension('width', event.target.value)}
                onKeyDown={(event) => handleDimInputKeyDown('width', event)}
                aria-label="视口宽度"
                title={`视口宽度 (${MIN_CUSTOM_W}–${MAX_CUSTOM_W}px)`}
                className="ars-dim-input ars-font-dot w-[42px] bg-[#252525] border border-[#333333] focus:border-[#f5f5f5] rounded-[2px] px-1 py-0.5 text-center text-[11px] text-[#f5f5f5] focus:outline-none transition-colors"
              />
              <span className="text-[10px] text-[#777777] select-none">×</span>
              <input
                type="number"
                min={MIN_CUSTOM_H}
                max={MAX_CUSTOM_H}
                value={heightDraft}
                onChange={(event) => setHeightDraft(event.target.value)}
                onBlur={(event) => commitCustomDimension('height', event.target.value)}
                onKeyDown={(event) => handleDimInputKeyDown('height', event)}
                aria-label="视口高度"
                title={`视口高度 (${MIN_CUSTOM_H}–${MAX_CUSTOM_H}px)`}
                className="ars-dim-input ars-font-dot w-[42px] bg-[#252525] border border-[#333333] focus:border-[#f5f5f5] rounded-[2px] px-1 py-0.5 text-center text-[11px] text-[#f5f5f5] focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={handleSwapOrientation}
                title="横竖屏切换"
                aria-label="横竖屏切换"
                className="inline-flex items-center justify-center w-[20px] h-[20px] rounded-[2px] text-[#888888] hover:text-[#f5f5f5] hover:bg-[#252525] transition-colors"
              >
                <ArrowLeftRight className="w-3 h-3" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => enterCustomFromCurrent(true)}
              title="点击切换为自定义并编辑 W × H 尺寸"
              aria-label="编辑自定义视口尺寸"
              className="ars-font-dot h-[28px] px-2 rounded-[4px] bg-[#101010] border border-[#333333] hover:border-[#555555] text-[11px] text-[#888888] hover:text-[#f5f5f5] transition-colors shrink-0 whitespace-nowrap"
            >
              {metrics.width > 0 && metrics.height > 0
                ? `${metrics.width} × ${metrics.height}`
                : '自定义尺寸'}
            </button>
          )}
        </div>

        {/* Right: Ruler Toggle, Refresh & External Open Icon Buttons */}
        <div className="flex items-center gap-1 shrink-0">
          {iframeLoading && (
            <Loader2 className="w-3.5 h-3.5 text-[#888888] animate-spin mr-0.5" />
          )}
          <button
            type="button"
            onClick={() => setShowRulers((prev) => !prev)}
            title={showRulers ? '隐藏标尺与参考线' : '显示标尺与参考线'}
            aria-label={showRulers ? '隐藏标尺与参考线' : '显示标尺与参考线'}
            aria-pressed={showRulers}
            className={`ars-icon-btn ${showRulers ? 'active' : ''}`}
          >
            <Ruler className="w-[14px] h-[14px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="刷新预览"
            aria-label="刷新预览"
            className="ars-icon-btn"
          >
            <RefreshCw className="w-[14px] h-[14px]" strokeWidth={1.75} />
          </button>
          <a
            href={proxyUrl}
            target="_blank"
            rel="noreferrer"
            title="在新窗口打开"
            aria-label="在新窗口打开"
            className="ars-icon-btn"
          >
            <ExternalLink className="w-[14px] h-[14px]" strokeWidth={1.75} />
          </a>
        </div>
      </div>

      {/* Offline / Proxy Error Banner */}
      {proxyReachable === 'offline' && (
        <div className="shrink-0 px-[18px] py-2 bg-[#111111] border-b border-[#b85c5c] flex items-center justify-between gap-3 text-[12px] text-[#f3b2b2]">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#f3b2b2] shrink-0" />
            <span className="truncate">
              代理无法连接到目标地址{' '}
              <code className="font-mono text-[#ffffff]">{targetUrl}</code>
              ，请确认本地开发服务器已启动。
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="ars-action-link shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* Drafting Rulers + Drafting Sheet Canvas Stage + Browser Frame */}
      <DraftingRulers
        visible={showRulers}
        originX={metrics.originX}
        originY={metrics.originY}
        scale={1}
        canvasWidth={metrics.width > 0 ? metrics.width : null}
        canvasHeight={metrics.height > 0 ? metrics.height : null}
        cursor={effectiveCursor}
        activeResize={resizeDrag !== null}
      >
        <div
          ref={stageScrollRef}
          onScroll={measureFrame}
          onMouseMove={(event) => {
            if (iframeCursor) {
              setIframeCursor(null);
            }
            const rect = event.currentTarget.getBoundingClientRect();
            setLocalCursor({
              x: event.clientX - rect.left,
              y: event.clientY - rect.top,
            });
          }}
          onMouseLeave={() => {
            if (!resizeDrag) {
              setLocalCursor(null);
            }
          }}
          className="relative flex-1 min-h-0 ars-canvas-grid overflow-auto px-5 py-5 flex flex-col items-start"
        >
          {/* Browser Frame Wrapper (supports mx-auto without left clipping on overflow + resize handles) */}
          <div
            style={
              isCustom
                ? { width: `${customSize.width + 2}px` }
                : { maxWidth: `${presetMaxWidth}px` }
            }
            className={`relative mx-auto shrink-0 ${
              isCustom
                ? ''
                : 'w-full flex-1 min-h-[480px] flex flex-col'
            } ${resizeDrag ? '' : 'transition-[max-width] duration-200'}`}
          >
            <div
              className={`w-full flex flex-col bg-[#111111] border rounded-[12px] overflow-hidden ${
                isCustom ? '' : 'flex-1 min-h-0'
              } ${resizeDrag ? 'border-[#f5f5f5]' : 'border-[#929292]'}`}
            >
              {/* 34px Monochrome Browser Chrome */}
              <div className="h-[34px] shrink-0 px-[14px] flex items-center justify-between bg-[#111111] border-b border-[#222222]">
                <div className="flex items-center gap-[7px]">
                  <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
                  <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
                  <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
                </div>
                <div
                  title={browserUrlHint}
                  className="ars-font-dot text-[11px] tracking-[0.5px] text-[#777777] truncate max-w-[70%]"
                >
                  {browserUrlHint}
                </div>
                <div className="ars-font-dot text-[10px] text-[#777777] min-w-[44px] text-right">
                  {metrics.width > 0 ? `${metrics.width}px` : ''}
                </div>
              </div>

              {/* Live Proxied Iframe Box */}
              <div
                ref={iframeBoxRef}
                style={
                  isCustom
                    ? {
                        width: `${customSize.width}px`,
                        height: `${customSize.height}px`,
                      }
                    : undefined
                }
                className={`relative bg-white ${
                  isCustom ? 'shrink-0' : 'flex-1 min-h-0'
                }`}
              >
                <iframe
                  ref={iframeRef}
                  key={`${proxyUrl}:${reloadKey}`}
                  src={proxyUrl}
                  title="ARS 网页代理预览"
                  onLoad={() => {
                    setIframeLoading(false);
                    onIframeLoad();
                    measureFrame();
                  }}
                  onError={() => {
                    setIframeLoading(false);
                    onIframeError();
                  }}
                  className="w-full h-full border-0 bg-white block"
                />

                {/* Full-iframe transparent pointer-capture overlay ONLY while dragging resize handles */}
                {resizeDrag && (
                  <div
                    aria-hidden="true"
                    className={`absolute inset-0 z-40 bg-transparent ${resizeCursorClass}`}
                  />
                )}
              </div>
            </div>

            {/* Right-edge Drag Resize Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖拽调整视口宽度"
              title="拖拽调整视口宽度"
              onMouseDown={(event) => startResize('x', event)}
              className="group absolute top-[38px] bottom-[14px] -right-[10px] w-[14px] z-20 flex items-center justify-center cursor-ew-resize select-none"
            >
              <span
                className={`w-[3px] h-10 rounded-full transition-colors ${
                  resizeDrag?.axis === 'x'
                    ? 'bg-[#f5f5f5]'
                    : 'bg-[#444444] group-hover:bg-[#f5f5f5]'
                }`}
              />
            </div>

            {/* Bottom-edge Drag Resize Handle */}
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="拖拽调整视口高度"
              title="拖拽调整视口高度"
              onMouseDown={(event) => startResize('y', event)}
              className="group absolute left-[14px] right-[14px] -bottom-[10px] h-[14px] z-20 flex items-center justify-center cursor-ns-resize select-none"
            >
              <span
                className={`h-[3px] w-10 rounded-full transition-colors ${
                  resizeDrag?.axis === 'y'
                    ? 'bg-[#f5f5f5]'
                    : 'bg-[#444444] group-hover:bg-[#f5f5f5]'
                }`}
              />
            </div>

            {/* Bottom-right Corner Drag Resize Handle */}
            <div
              role="separator"
              aria-label="拖拽同时调整视口宽高"
              title="拖拽调整视口宽高"
              onMouseDown={(event) => startResize('xy', event)}
              className="group absolute -right-[9px] -bottom-[9px] w-[16px] h-[16px] z-30 flex items-center justify-center cursor-nwse-resize select-none"
            >
              <span
                className={`block w-[9px] h-[9px] rounded-br-[3px] border-r-2 border-b-2 transition-colors ${
                  resizeDrag?.axis === 'xy'
                    ? 'border-[#f5f5f5]'
                    : 'border-[#555555] group-hover:border-[#f5f5f5]'
                }`}
              />
            </div>

            {/* Live Resize Dimension HUD */}
            {resizeDrag && (
              <div className="pointer-events-none absolute right-2 bottom-2 z-50 px-2 py-1 rounded-[4px] bg-[#000000]/95 border border-[#f5f5f5] ars-font-dot text-[11px] text-[#ffffff] shadow-lg">
                {customSize.width} × {customSize.height} px
              </div>
            )}
          </div>

          {/* Full-screen pointer-capture shield ONLY while dragging resize handles */}
          {resizeDrag && (
            <div
              aria-hidden="true"
              className={`fixed inset-0 z-50 bg-transparent ${resizeCursorClass}`}
            />
          )}
        </div>
      </DraftingRulers>
    </main>
  );
}

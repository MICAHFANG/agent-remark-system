import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  AlertTriangle,
  ClipboardPaste,
  ImagePlus,
  Loader2,
  Maximize2,
  RefreshCw,
  Send,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MAX_ATTACHMENTS_PER_REMARK,
  type RemarkCategory,
  type RemarkSeverity,
  type RemarkWithRelations,
  type TargetRecord,
} from '@ars/core/types';
import {
  createRemark,
  getTargetFileUrl,
  uploadRemarkAttachment,
} from '../lib/api';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
} from '../lib/files';
import { CATEGORY_OPTIONS, SEVERITY_OPTIONS } from '../lib/labels';
import type {
  AnnotationMode,
  CanvasDraftAnchor,
  DraftImageAttachment,
} from '../types/workbench';
import { Badge } from './ui/Badge';
import { ImageUploader } from './ui/ImageUploader';

export interface ImageCanvasStageProps {
  target: TargetRecord | null;
  remarks: RemarkWithRelations[];
  annotationMode: AnnotationMode;
  showPins: boolean;
  selectedRemarkId: string | null;
  focusRequest: { remarkId: string; nonce: number } | null;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onRemarkCreated: (remarkId: string) => Promise<void>;
  onUploadNewImageTarget: (file: File) => Promise<void>;
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

interface DragRegionState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface ComposerState {
  anchor: CanvasDraftAnchor;
  screenX: number;
  screenY: number;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function ImageCanvasStage({
  target,
  remarks,
  annotationMode,
  showPins,
  selectedRemarkId,
  focusRequest,
  onSelectRemark,
  onRemarkCreated,
  onUploadNewImageTarget,
  onNotify,
}: ImageCanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [imageReloadKey, setImageReloadKey] = useState(0);

  const [spacePressed, setSpacePressed] = useState(false);
  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const [dragRegion, setDragRegion] = useState<DragRegionState | null>(null);
  const [dropzoneActive, setDropzoneActive] = useState(false);

  // Inline composer state
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [draftCategory, setDraftCategory] = useState<RemarkCategory>('visual');
  const [draftSeverity, setDraftSeverity] = useState<RemarkSeverity>('normal');
  const [draftAttachments, setDraftAttachments] = useState<DraftImageAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Pulse highlighted pin
  const [pulsingRemarkId, setPulsingRemarkId] = useState<string | null>(null);

  const targetId = target?.id ?? null;

  // Reset per-target state on target change
  useEffect(() => {
    setComposer(null);
    setDragRegion(null);
    if (!target) {
      setNaturalSize(null);
      return;
    }
    setImageStatus('loading');
    const metaW =
      target.meta?.kind === 'image' ? target.meta.width ?? null : null;
    const metaH =
      target.meta?.kind === 'image' ? target.meta.height ?? null : null;
    if (metaW && metaH) {
      setNaturalSize({ w: metaW, h: metaH });
    } else {
      setNaturalSize(null);
    }
  }, [targetId, target]);

  const fitToViewport = useCallback(
    (dims?: { w: number; h: number }) => {
      const size = dims ?? naturalSize;
      const el = viewportRef.current;
      if (!size || !el) return;
      const pad = 48;
      const availW = Math.max(120, el.clientWidth - pad * 2);
      const availH = Math.max(120, el.clientHeight - pad * 2);
      const nextZoom = clamp(Math.min(availW / size.w, availH / size.h, 1), MIN_ZOOM, MAX_ZOOM);
      const nextX = (el.clientWidth - size.w * nextZoom) / 2;
      const nextY = (el.clientHeight - size.h * nextZoom) / 2;
      setZoom(nextZoom);
      setPan({ x: nextX, y: nextY });
    },
    [naturalSize],
  );

  // Spacebar pan modifier
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !isTypingTarget(event.target)) {
        event.preventDefault();
        setSpacePressed(true);
      }
      if (event.key === 'Escape' && composer) {
        setComposer(null);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [composer]);

  // Global Cmd+V paste to create new image target when composer is NOT open
  useEffect(() => {
    if (composer) return;
    const handlePaste = (event: ClipboardEvent) => {
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      const files = extractImageFilesFromClipboard(event.clipboardData);
      const first = files[0];
      if (first) {
        event.preventDefault();
        void onUploadNewImageTarget(first);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [composer, onUploadNewImageTarget]);

  // Focus & center canvas on selected remark from sidebar
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const remarksRef = useRef(remarks);
  remarksRef.current = remarks;
  const lastFocusedNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusRequest || !naturalSize || !viewportRef.current) return;
    if (lastFocusedNonceRef.current === focusRequest.nonce) return;

    const remark = remarksRef.current.find(
      (r) => r.id === focusRequest.remarkId,
    );
    if (!remark || remark.targetId !== targetId) return;

    lastFocusedNonceRef.current = focusRequest.nonce;

    let targetXPct = 50;
    let targetYPct = 50;
    if (remark.anchor.kind === 'image-point') {
      targetXPct = remark.anchor.xPct;
      targetYPct = remark.anchor.yPct;
    } else if (remark.anchor.kind === 'image-region') {
      targetXPct = remark.anchor.xPct + remark.anchor.wPct / 2;
      targetYPct = remark.anchor.yPct + remark.anchor.hPct / 2;
    }

    const rect = viewportRef.current.getBoundingClientRect();
    const currentZoom = zoomRef.current;
    const imgX = (targetXPct / 100) * naturalSize.w;
    const imgY = (targetYPct / 100) * naturalSize.h;
    setPan({
      x: rect.width / 2 - imgX * currentZoom,
      y: rect.height / 2 - imgY * currentZoom,
    });
    setPulsingRemarkId(remark.id);
    const timer = window.setTimeout(() => setPulsingRemarkId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [focusRequest, naturalSize, targetId]);

  const targetRemarks = useMemo(() => {
    if (!target) return [];
    return remarks.filter((r) => r.targetId === target.id);
  }, [remarks, target]);

  const clientToImageCoords = useCallback(
    (clientX: number, clientY: number) => {
      const vp = viewportRef.current;
      if (!vp || !naturalSize) return null;
      const rect = vp.getBoundingClientRect();
      const imgX = (clientX - rect.left - pan.x) / zoom;
      const imgY = (clientY - rect.top - pan.y) / zoom;
      return {
        imgX,
        imgY,
        screenX: clientX - rect.left,
        screenY: clientY - rect.top,
        inBounds:
          imgX >= 0 &&
          imgY >= 0 &&
          imgX <= naturalSize.w &&
          imgY <= naturalSize.h,
      };
    },
    [naturalSize, pan.x, pan.y, zoom],
  );

  const openComposerWithAnchor = useCallback(
    (anchor: CanvasDraftAnchor, screenX: number, screenY: number) => {
      setComposer({ anchor, screenX, screenY });
      setDraftContent('');
      setDraftAttachments([]);
      setDraftCategory('visual');
      setDraftSeverity('normal');
    },
    [],
  );

  const handleViewportMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!target || !naturalSize || imageStatus !== 'ready') return;
    // Ignore clicks on composer or pins
    if ((event.target as HTMLElement).closest('[data-ars-interactive="true"]')) {
      return;
    }

    const shouldPan =
      event.button === 1 || spacePressed || annotationMode === 'off';

    if (shouldPan) {
      event.preventDefault();
      setPanning({
        startClientX: event.clientX,
        startClientY: event.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
      return;
    }

    const coords = clientToImageCoords(event.clientX, event.clientY);
    if (!coords || !coords.inBounds) {
      setComposer(null);
      return;
    }

    if (annotationMode === 'element') {
      const xPct = clamp((coords.imgX / naturalSize.w) * 100, 0, 100);
      const yPct = clamp((coords.imgY / naturalSize.h) * 100, 0, 100);
      openComposerWithAnchor(
        {
          kind: 'image-point',
          xPct: Number(xPct.toFixed(2)),
          yPct: Number(yPct.toFixed(2)),
          naturalWidth: naturalSize.w,
          naturalHeight: naturalSize.h,
        },
        coords.screenX,
        coords.screenY,
      );
      return;
    }

    if (annotationMode === 'region') {
      setComposer(null);
      setDragRegion({
        startX: coords.imgX,
        startY: coords.imgY,
        currentX: coords.imgX,
        currentY: coords.imgY,
      });
    }
  };

  const handleViewportMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (panning) {
      setPan({
        x: panning.origPanX + (event.clientX - panning.startClientX),
        y: panning.origPanY + (event.clientY - panning.startClientY),
      });
      return;
    }

    if (dragRegion && naturalSize) {
      const coords = clientToImageCoords(event.clientX, event.clientY);
      if (!coords) return;
      setDragRegion({
        ...dragRegion,
        currentX: clamp(coords.imgX, 0, naturalSize.w),
        currentY: clamp(coords.imgY, 0, naturalSize.h),
      });
    }
  };

  const handleViewportMouseUp = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (panning) {
      setPanning(null);
      return;
    }

    if (dragRegion && naturalSize) {
      const x1 = clamp(Math.min(dragRegion.startX, dragRegion.currentX), 0, naturalSize.w);
      const y1 = clamp(Math.min(dragRegion.startY, dragRegion.currentY), 0, naturalSize.h);
      const x2 = clamp(Math.max(dragRegion.startX, dragRegion.currentX), 0, naturalSize.w);
      const y2 = clamp(Math.max(dragRegion.startY, dragRegion.currentY), 0, naturalSize.h);
      const w = x2 - x1;
      const h = y2 - y1;
      setDragRegion(null);

      if (w * zoom < 8 || h * zoom < 8) {
        return;
      }

      const vp = viewportRef.current;
      const vpRect = vp?.getBoundingClientRect();
      const screenX = vpRect ? event.clientX - vpRect.left : 200;
      const screenY = vpRect ? event.clientY - vpRect.top : 200;

      openComposerWithAnchor(
        {
          kind: 'image-region',
          xPct: Number(((x1 / naturalSize.w) * 100).toFixed(2)),
          yPct: Number(((y1 / naturalSize.h) * 100).toFixed(2)),
          wPct: Number(((w / naturalSize.w) * 100).toFixed(2)),
          hPct: Number(((h / naturalSize.h) * 100).toFixed(2)),
          naturalWidth: naturalSize.w,
          naturalHeight: naturalSize.h,
        },
        screenX,
        screenY,
      );
    }
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!target || !naturalSize) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;
      const factor = event.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / zoom;
      setZoom(nextZoom);
      setPan({
        x: cursorX - (cursorX - pan.x) * ratio,
        y: cursorY - (cursorY - pan.y) * ratio,
      });
    } else {
      setPan((prev) => ({
        x: prev.x - event.deltaX,
        y: prev.y - event.deltaY,
      }));
    }
  };

  const adjustZoomCenter = (nextZoomRaw: number) => {
    const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(nextZoom);
      return;
    }
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const ratio = nextZoom / zoom;
    setZoom(nextZoom);
    setPan({
      x: cx - (cx - pan.x) * ratio,
      y: cy - (cy - pan.y) * ratio,
    });
  };

  const handleSaveRemark = async () => {
    if (!target || !composer) return;
    if (!draftContent.trim() && draftAttachments.length === 0) {
      onNotify('error', '请输入批注说明或粘贴至少 1 张参考图');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createRemark({
        targetId: target.id,
        category: draftCategory,
        severity: draftSeverity,
        routeOrRef: target.ref,
        anchor: composer.anchor,
        content: draftContent.trim(),
      });

      if (draftAttachments.length > 0) {
        await Promise.all(
          draftAttachments.map((att) =>
            uploadRemarkAttachment(created.remark.id, {
              dataUrl: att.dataUrl,
              filename: att.filename,
              kind: att.kind,
            }),
          ),
        );
      }

      setComposer(null);
      setDraftContent('');
      setDraftAttachments([]);
      await onRemarkCreated(created.remark.id);
      onNotify('success', `已添加批注 #${created.remark.seqNo}`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : '保存批注失败',
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Empty state: no image target selected
  if (!target) {
    return (
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDropzoneActive(true);
        }}
        onDragLeave={() => setDropzoneActive(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDropzoneActive(false);
          const first = extractImageFilesFromDataTransfer(event.dataTransfer)[0];
          if (first) void onUploadNewImageTarget(first);
        }}
        className="flex-1 ars-canvas-grid flex items-center justify-center p-6"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          className="hidden"
          onChange={(event) => {
            const first = event.target.files?.[0];
            if (first) void onUploadNewImageTarget(first);
            event.target.value = '';
          }}
        />
        <div
          onClick={() => fileInputRef.current?.click()}
          className={`max-w-md w-full rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all ${
            dropzoneActive
              ? 'border-indigo-400 bg-indigo-500/15 scale-[1.01]'
              : 'border-white/15 bg-[#141720]/90 hover:border-white/30'
          }`}
        >
          <div className="w-12 h-12 mx-auto rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 mb-3">
            <Upload className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-zinc-100">
            拖入设计图或按 ⌘V 粘贴截图开始标注
          </h2>
          <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
            图片上传后将保存在项目 <code className="font-mono">.ars/attachments/</code> 中，支持百分比坐标点选与框选，缩放不变形。
          </p>
          <div className="mt-4 flex items-center justify-center gap-3 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 border border-white/10">
              <ImagePlus className="w-3.5 h-3.5 text-indigo-400" />
              选择本地图片
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 border border-white/10">
              <ClipboardPaste className="w-3.5 h-3.5 text-indigo-400" />
              ⌘V 直接粘贴
            </span>
          </div>
        </div>
      </div>
    );
  }

  const fileUrl = `${getTargetFileUrl(target.id)}?v=${imageReloadKey}`;

  // Clamp composer inside viewport
  const composerStyle = (() => {
    if (!composer || !viewportRef.current) return undefined;
    const vpW = viewportRef.current.clientWidth;
    const vpH = viewportRef.current.clientHeight;
    const cardW = 340;
    const cardH = 320;
    const left = clamp(composer.screenX + 12, 12, Math.max(12, vpW - cardW - 12));
    const top = clamp(composer.screenY + 12, 12, Math.max(12, vpH - cardH - 12));
    return { left, top, width: cardW };
  })();

  const cursorClass =
    panning || spacePressed || annotationMode === 'off'
      ? panning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0B0D12]">
      {/* Canvas Toolbar */}
      <div className="shrink-0 px-3 py-1.5 border-b border-white/8 bg-[#10131B] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="neutral" size="xs" title={target.ref}>
            {target.title}
          </Badge>
          {naturalSize && (
            <Badge variant="code" size="xs">
              {naturalSize.w} × {naturalSize.h}px
            </Badge>
          )}
          <span className="text-[11px] text-zinc-500 hidden md:inline">
            滚轮平移 · ⌘+滚轮/按钮缩放 · 拖入或 ⌘V 粘贴新图
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => adjustZoomCenter(zoom / 1.25)}
            title="缩小"
            className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-[11px] text-zinc-300">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => adjustZoomCenter(zoom * 1.25)}
            title="放大"
            className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitToViewport()}
            title="适应画布"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            onClick={() => adjustZoomCenter(1)}
            className="px-2 py-0.5 rounded text-[11px] font-mono text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            100%
          </button>
        </div>
      </div>

      {/* Interactive Canvas Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={handleViewportMouseDown}
        onMouseMove={handleViewportMouseMove}
        onMouseUp={handleViewportMouseUp}
        onMouseLeave={handleViewportMouseUp}
        onWheel={handleWheel}
        onDragOver={(event) => {
          if (composer) return;
          if (event.dataTransfer?.types.includes('Files')) {
            event.preventDefault();
            setDropzoneActive(true);
          }
        }}
        onDragLeave={() => setDropzoneActive(false)}
        onDrop={(event) => {
          if (composer) return;
          const first = extractImageFilesFromDataTransfer(event.dataTransfer)[0];
          if (first) {
            event.preventDefault();
            setDropzoneActive(false);
            void onUploadNewImageTarget(first);
          }
        }}
        className={`relative flex-1 min-h-0 overflow-hidden ars-canvas-grid select-none ${cursorClass}`}
      >
        {/* Loading state */}
        {imageStatus === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#141720]/90 border border-white/10 text-xs text-zinc-300">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              <span>正在加载图片画布...</span>
            </div>
          </div>
        )}

        {/* Error state */}
        {imageStatus === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center z-20 p-6">
            <div className="max-w-sm rounded-xl border border-rose-500/30 bg-[#141720] p-5 text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-rose-400 mx-auto" />
              <p className="text-xs text-zinc-200">
                无法读取图片产物 <code className="font-mono">{target.ref}</code>
              </p>
              <button
                type="button"
                onClick={() => {
                  setImageStatus('loading');
                  setImageReloadKey((k) => k + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-zinc-100"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重新加载</span>
              </button>
            </div>
          </div>
        )}

        {/* Dropzone highlight overlay */}
        {dropzoneActive && (
          <div className="absolute inset-3 z-30 rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-500/15 flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2 rounded-lg bg-[#141720] border border-indigo-400/50 text-xs font-medium text-indigo-200">
              松开即可上传并创建新的图片画布
            </div>
          </div>
        )}

        {/* Transformed image & pins layer */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            width: naturalSize ? `${naturalSize.w}px` : undefined,
            height: naturalSize ? `${naturalSize.h}px` : undefined,
          }}
          className="relative shadow-2xl shadow-black/70 ring-1 ring-white/15 bg-zinc-950"
        >
          <img
            src={fileUrl}
            alt={target.title}
            draggable={false}
            onLoad={(event) => {
              const img = event.currentTarget;
              const dims = {
                w: img.naturalWidth || 800,
                h: img.naturalHeight || 600,
              };
              setNaturalSize(dims);
              setImageStatus('ready');
              fitToViewport(dims);
            }}
            onError={() => setImageStatus('error')}
            className="block max-w-none select-none pointer-events-none"
          />

          {/* Live drag marquee */}
          {dragRegion && naturalSize && (
            <div
              style={{
                left: `${(Math.min(dragRegion.startX, dragRegion.currentX) / naturalSize.w) * 100}%`,
                top: `${(Math.min(dragRegion.startY, dragRegion.currentY) / naturalSize.h) * 100}%`,
                width: `${(Math.abs(dragRegion.currentX - dragRegion.startX) / naturalSize.w) * 100}%`,
                height: `${(Math.abs(dragRegion.currentY - dragRegion.startY) / naturalSize.h) * 100}%`,
              }}
              className="absolute border-2 border-dashed border-indigo-400 bg-indigo-500/15 pointer-events-none"
            >
              <span
                style={{ transform: `scale(${1 / Math.max(zoom, 0.35)})` }}
                className="absolute -top-6 left-0 origin-bottom-left px-1.5 py-0.5 rounded bg-indigo-600 text-[10px] font-mono text-white whitespace-nowrap"
              >
                {Math.round(Math.abs(dragRegion.currentX - dragRegion.startX))} ×{' '}
                {Math.round(Math.abs(dragRegion.currentY - dragRegion.startY))} px
              </span>
            </div>
          )}

          {/* Draft preview marker while composer is open */}
          {composer?.anchor.kind === 'image-point' && (
            <div
              style={{
                left: `${composer.anchor.xPct}%`,
                top: `${composer.anchor.yPct}%`,
                transform: `translate(-50%, -100%) scale(${1 / Math.max(zoom, 0.35)})`,
              }}
              className="absolute origin-bottom w-6 h-6 rounded-full bg-indigo-500 border-2 border-white shadow-lg flex items-center justify-center text-[10px] font-bold text-white pointer-events-none"
            >
              +
            </div>
          )}
          {composer?.anchor.kind === 'image-region' && (
            <div
              style={{
                left: `${composer.anchor.xPct}%`,
                top: `${composer.anchor.yPct}%`,
                width: `${composer.anchor.wPct}%`,
                height: `${composer.anchor.hPct}%`,
              }}
              className="absolute border-2 border-indigo-400 bg-indigo-500/20 pointer-events-none"
            />
          )}

          {/* Existing remark pins & regions */}
          {showPins &&
            targetRemarks.map((remark) => {
              const isSelected = remark.id === selectedRemarkId;
              const isPulsing = remark.id === pulsingRemarkId;
              const pinColor =
                remark.status === 'resolved'
                  ? 'bg-emerald-500 border-emerald-200'
                  : remark.status === 'in_progress'
                    ? 'bg-sky-500 border-sky-200'
                    : 'bg-amber-500 border-amber-100';

              if (remark.anchor.kind === 'image-point') {
                return (
                  <button
                    key={remark.id}
                    type="button"
                    data-ars-interactive="true"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectRemark(remark);
                    }}
                    style={{
                      left: `${remark.anchor.xPct}%`,
                      top: `${remark.anchor.yPct}%`,
                      transform: `translate(-50%, -50%) scale(${1 / Math.max(zoom, 0.35)})`,
                    }}
                    title={`#${remark.seqNo} ${remark.content || '纯图批注'}`}
                    className={`absolute min-w-6 h-6 px-1.5 rounded-full border-2 text-[11px] font-mono font-bold text-zinc-950 shadow-lg transition-transform hover:scale-110 ${pinColor} ${
                      isSelected ? 'ring-2 ring-white z-20' : 'z-10'
                    } ${isPulsing ? 'ars-pin-pulse' : ''}`}
                  >
                    #{remark.seqNo}
                  </button>
                );
              }

              if (remark.anchor.kind === 'image-region') {
                return (
                  <div
                    key={remark.id}
                    data-ars-interactive="true"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectRemark(remark);
                    }}
                    style={{
                      left: `${remark.anchor.xPct}%`,
                      top: `${remark.anchor.yPct}%`,
                      width: `${remark.anchor.wPct}%`,
                      height: `${remark.anchor.hPct}%`,
                    }}
                    className={`absolute border-2 cursor-pointer transition-colors ${
                      remark.status === 'resolved'
                        ? 'border-emerald-400/80 bg-emerald-500/10'
                        : 'border-amber-400/85 bg-amber-500/10'
                    } ${isSelected ? 'ring-2 ring-white z-20' : 'z-10'} ${
                      isPulsing ? 'ars-pin-pulse' : ''
                    }`}
                  >
                    <span
                      style={{
                        transform: `scale(${1 / Math.max(zoom, 0.35)})`,
                      }}
                      className={`absolute -top-5 left-0 origin-bottom-left px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-zinc-950 shadow ${pinColor}`}
                    >
                      #{remark.seqNo}
                    </span>
                  </div>
                );
              }

              return null;
            })}
        </div>

        {/* Inline Composer Popover */}
        {composer && composerStyle && (
          <div
            data-ars-interactive="true"
            style={composerStyle}
            onMouseDown={(event) => event.stopPropagation()}
            className="absolute z-40 rounded-xl border border-white/15 bg-[#151822]/98 backdrop-blur-md shadow-2xl shadow-black/80 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Badge variant="accent" size="xs">
                  {composer.anchor.kind === 'image-point' ? '图片点选' : '图片框选'}
                </Badge>
                <span className="font-mono text-[10px] text-zinc-400">
                  ({composer.anchor.xPct.toFixed(1)}%, {composer.anchor.yPct.toFixed(1)}%)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setComposer(null)}
                className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <textarea
              autoFocus
              rows={3}
              value={draftContent}
              onChange={(event) => setDraftContent(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void handleSaveRemark();
                }
              }}
              placeholder="描述修改意见（允许留空纯图提交 · ⌘+Enter 保存）"
              className="w-full rounded-lg bg-[#0B0D12] border border-white/10 px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500 resize-none"
            />

            <ImageUploader
              items={draftAttachments}
              onChange={setDraftAttachments}
              maxFiles={MAX_ATTACHMENTS_PER_REMARK}
              size="sm"
              enableGlobalPaste
              onError={(msg) => onNotify('error', msg)}
            />

            <div className="grid grid-cols-2 gap-2">
              <select
                value={draftCategory}
                onChange={(event) =>
                  setDraftCategory(event.target.value as RemarkCategory)
                }
                aria-label="批注分类"
                className="rounded-lg bg-[#0B0D12] border border-white/10 px-2 py-1.5 text-[11px] text-zinc-200 focus:outline-none focus:border-indigo-500"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={draftSeverity}
                onChange={(event) =>
                  setDraftSeverity(event.target.value as RemarkSeverity)
                }
                aria-label="严重级别"
                className="rounded-lg bg-[#0B0D12] border border-white/10 px-2 py-1.5 text-[11px] text-zinc-200 focus:outline-none focus:border-indigo-500"
              >
                {SEVERITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setComposer(null)}
                className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
              >
                取消 (Esc)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveRemark()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>保存批注</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

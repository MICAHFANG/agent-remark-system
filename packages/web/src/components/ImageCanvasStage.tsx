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
  Minus,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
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
  onDeleteTarget?: (target: TargetRecord) => void;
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
  onDeleteTarget,
  onNotify,
}: ImageCanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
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
  const [draftAttachments, setDraftAttachments] = useState<
    DraftImageAttachment[]
  >([]);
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
      const nextZoom = clamp(
        Math.min(availW / size.w, availH / size.h, 1),
        MIN_ZOOM,
        MAX_ZOOM,
      );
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
      const x1 = clamp(
        Math.min(dragRegion.startX, dragRegion.currentX),
        0,
        naturalSize.w,
      );
      const y1 = clamp(
        Math.min(dragRegion.startY, dragRegion.currentY),
        0,
        naturalSize.h,
      );
      const x2 = clamp(
        Math.max(dragRegion.startX, dragRegion.currentX),
        0,
        naturalSize.w,
      );
      const y2 = clamp(
        Math.max(dragRegion.startY, dragRegion.currentY),
        0,
        naturalSize.h,
      );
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
      <main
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
        className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]"
      >
        <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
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
            className={`max-w-[440px] w-full rounded-[10px] border border-dashed p-8 text-center cursor-pointer transition-colors ${
              dropzoneActive
                ? 'border-[#f5f5f5] bg-[#252525]'
                : 'border-[#555555] bg-[#111111] hover:border-[#888888]'
            }`}
          >
            <div className="w-11 h-11 mx-auto rounded-[8px] bg-[#252525] border border-[#333333] flex items-center justify-center text-[#f5f5f5] mb-3.5">
              <Upload className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <h2 className="text-[14px] font-bold text-[#f5f5f5]">
              拖入设计图或按 ⌘V 粘贴截图开始标注
            </h2>
            <p className="mt-1.5 text-[12px] text-[#888888] leading-[1.55]">
              图片将保存至项目{' '}
              <code className="font-mono px-1 py-0.5 rounded-[3px] bg-[#252525] border border-[#333333] text-[#f5f5f5] text-[11px]">
                .ars/attachments/
              </code>{' '}
              目录，支持百分比坐标点选与框选，任意缩放不偏移。
            </p>
            <div className="mt-4 flex items-center justify-center gap-2.5 text-[11px] text-[#888888]">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#252525] border border-[#333333] text-[#f5f5f5]">
                <ImagePlus className="w-3.5 h-3.5 text-[#888888]" />
                选择本地设计图
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#252525] border border-[#333333] text-[#f5f5f5]">
                <ClipboardPaste className="w-3.5 h-3.5 text-[#888888]" />
                ⌘V 直接粘贴
              </span>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const fileUrl = `${getTargetFileUrl(target.id)}?v=${imageReloadKey}`;

  // Clamp composer inside viewport
  const composerStyle = (() => {
    if (!composer || !viewportRef.current) return undefined;
    const vpW = viewportRef.current.clientWidth;
    const vpH = viewportRef.current.clientHeight;
    const cardW = 316;
    const cardH = 380;
    const left = clamp(
      composer.screenX + 14,
      12,
      Math.max(12, vpW - cardW - 12),
    );
    const top = clamp(
      composer.screenY - 12,
      12,
      Math.max(12, vpH - cardH - 12),
    );
    return { left, top, width: cardW };
  })();

  const cursorClass =
    panning || spacePressed || annotationMode === 'off'
      ? panning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
      {/* 40px Canvas Control Bar (matching WebStage .viewport-bar) */}
      <div className="h-[40px] shrink-0 px-[18px] bg-[#111111] border-b border-[#222222] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="ars-route-pill" title={target.ref}>
            <span className="text-[#888888] text-[11px] shrink-0">设计图</span>
            <span className="truncate max-w-[180px]">{target.title}</span>
          </div>

          {naturalSize && (
            <span className="ars-font-dot text-[11px] text-[#777777] px-2 py-0.5 rounded-[4px] bg-[#101010] border border-[#333333] shrink-0">
              {naturalSize.w} × {naturalSize.h}
            </span>
          )}

          <span className="text-[11px] text-[#777777] hidden xl:inline truncate">
            滚轮平移 · ⌘+滚轮缩放 · 拖入或 ⌘V 粘贴新图
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="ars-segmented" role="group" aria-label="画布缩放">
            <button
              type="button"
              onClick={() => adjustZoomCenter(zoom / 1.25)}
              title="缩小"
              aria-label="缩小"
              className="ars-seg-btn px-2"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="ars-font-dot w-11 text-center text-[11px] text-[#f5f5f5] select-none">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => adjustZoomCenter(zoom * 1.25)}
              title="放大"
              aria-label="放大"
              className="ars-seg-btn px-2"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitToViewport()}
              title="适应画布"
              className="ars-seg-btn"
            >
              适应
            </button>
            <button
              type="button"
              onClick={() => adjustZoomCenter(1)}
              title="恢复 100% 原始尺寸"
              className="ars-seg-btn ars-font-dot"
            >
              100%
            </button>
          </div>

          {onDeleteTarget && (
            <button
              type="button"
              onClick={() => onDeleteTarget(target)}
              title={`删除当前设计图 ${target.title}`}
              aria-label={`删除当前设计图 ${target.title}`}
              className="ars-icon-btn hover:text-[#f3b2b2]"
            >
              <Trash2 className="w-[14px] h-[14px]" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Drafting Canvas Viewport */}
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
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-[6px] bg-[#111111] border border-[#333333] text-[12px] text-[#f5f5f5]">
              <Loader2 className="w-4 h-4 animate-spin text-[#888888]" />
              <span>正在加载设计图画布...</span>
            </div>
          </div>
        )}

        {/* Error state */}
        {imageStatus === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center z-20 p-6">
            <div className="max-w-sm rounded-[10px] border border-[#b85c5c] bg-[#111111] p-5 text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-[#f3b2b2] mx-auto" />
              <p className="text-[12px] text-[#f5f5f5] leading-relaxed">
                无法读取图片产物{' '}
                <code className="font-mono text-[#888888]">{target.ref}</code>
              </p>
              <button
                type="button"
                onClick={() => {
                  setImageStatus('loading');
                  setImageReloadKey((k) => k + 1);
                }}
                className="ars-btn-secondary mx-auto"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重新加载</span>
              </button>
            </div>
          </div>
        )}

        {/* Dropzone highlight overlay */}
        {dropzoneActive && (
          <div className="absolute inset-4 z-30 rounded-[10px] border border-dashed border-[#f5f5f5] bg-[#101010]/85 flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2.5 rounded-[6px] bg-[#111111] border border-[#555555] text-[12px] font-medium text-[#f5f5f5]">
              松开即可上传并创建新的设计图画布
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
          className="relative border border-[#929292] bg-[#000000]"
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

          {/* Live drag marquee (#878686 dashed) */}
          {dragRegion && naturalSize && (
            <div
              style={{
                left: `${(Math.min(dragRegion.startX, dragRegion.currentX) / naturalSize.w) * 100}%`,
                top: `${(Math.min(dragRegion.startY, dragRegion.currentY) / naturalSize.h) * 100}%`,
                width: `${(Math.abs(dragRegion.currentX - dragRegion.startX) / naturalSize.w) * 100}%`,
                height: `${(Math.abs(dragRegion.currentY - dragRegion.startY) / naturalSize.h) * 100}%`,
              }}
              className="absolute border-[1.5px] border-dashed border-[#878686] bg-[rgba(135,134,134,0.12)] rounded-[4px] pointer-events-none"
            >
              <span
                style={{ transform: `scale(${1 / Math.max(zoom, 0.35)})` }}
                className="absolute -top-5 left-0 origin-bottom-left px-1.5 py-[1px] rounded-[2px] bg-[#111111] border border-[#878686] text-[10px] ars-font-dot text-[#f5f5f5] whitespace-nowrap"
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
                transform: `translate(-50%, -50%) scale(${1 / Math.max(zoom, 0.35)})`,
              }}
              className="absolute w-[28px] h-[28px] rounded-full bg-[#000000] border-[3px] border-[#f5f5f5] flex items-center justify-center text-[12px] font-bold text-[#ffffff] pointer-events-none z-20"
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
              className="absolute border-[1.5px] border-dashed border-[#f5f5f5] bg-[rgba(245,245,245,0.08)] rounded-[4px] pointer-events-none z-20"
            />
          )}

          {/* Existing remark pins & regions (Juice monochrome #585757/#272727 & #878686) */}
          {showPins &&
            targetRemarks.map((remark) => {
              const isSelected = remark.id === selectedRemarkId;
              const isPulsing = remark.id === pulsingRemarkId;
              const isResolved = remark.status === 'resolved';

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
                    className={`absolute w-[28px] h-[28px] rounded-full border-[3px] text-[12px] font-bold text-[#ffffff] flex items-center justify-center transition-transform hover:scale-110 select-none ${
                      isSelected
                        ? 'bg-[#000000] border-[#f5f5f5] z-20'
                        : isResolved
                          ? 'bg-[#585757] border-[#16884c] opacity-85 z-10'
                          : 'bg-[#585757] border-[#272727] z-10'
                    } ${isPulsing ? 'ars-pin-pulse' : ''}`}
                  >
                    {remark.seqNo}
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
                    className={`absolute border-[1.5px] border-dashed rounded-[4px] cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#f5f5f5] bg-[rgba(245,245,245,0.10)] z-20'
                        : isResolved
                          ? 'border-[#16884c] bg-[rgba(22,136,76,0.08)] z-10'
                          : 'border-[#878686] bg-[rgba(135,134,134,0.08)] z-10'
                    } ${isPulsing ? 'ars-pin-pulse' : ''}`}
                  >
                    <span
                      style={{
                        transform: `scale(${1 / Math.max(zoom, 0.35)})`,
                      }}
                      className={`absolute -top-[19px] left-0 origin-bottom-left px-1.5 py-[1px] rounded-[2px] text-[10px] whitespace-nowrap border ${
                        isSelected
                          ? 'bg-[#000000] text-[#ffffff] border-[#f5f5f5]'
                          : 'bg-[#111111] text-[#f5f5f5] border-[#878686]'
                      }`}
                    >
                      #{remark.seqNo} 框选区域
                    </span>
                  </div>
                );
              }

              return null;
            })}
        </div>

        {/* Juice Inline Annotation Popover Composer */}
        {composer && composerStyle && (
          <div
            data-ars-interactive="true"
            role="dialog"
            aria-label="新建批注"
            style={composerStyle}
            onMouseDown={(event) => event.stopPropagation()}
            className="absolute z-40 rounded-[10px] border border-[#555555] bg-[#111111] p-3 text-[#f5f5f5] ars-popover-in"
          >
            {/* Popover Header */}
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-[7px] text-[13px] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#f5f5f5]" />
                <span>
                  {composer.anchor.kind === 'image-point'
                    ? '新建点选批注'
                    : '新建框选批注'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setComposer(null)}
                title="收起气泡 (Esc)"
                aria-label="收起气泡"
                className="ars-icon-btn w-[22px] h-[22px]"
              >
                <X className="w-[13px] h-[13px]" strokeWidth={1.75} />
              </button>
            </div>

            {/* Category Chips */}
            <span className="block text-[10px] text-[#888888] mb-[5px]">
              分类
            </span>
            <div className="flex flex-wrap gap-1 mb-2">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDraftCategory(opt.value)}
                  className={`ars-chip ${draftCategory === opt.value ? 'selected' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Severity Chips */}
            <span className="block text-[10px] text-[#888888] mb-[5px]">
              优先级
            </span>
            <div className="flex flex-wrap gap-1 mb-2">
              {SEVERITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDraftSeverity(opt.value)}
                  className={`ars-chip ${draftSeverity === opt.value ? 'selected' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Body Textarea */}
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
              placeholder="描述修改意见（支持留空纯图提交 · ⌘+Enter 提交）"
              aria-label="批注内容"
              className="w-full min-h-[66px] px-2.5 py-2 mb-2 bg-[#252525] border border-[#555555] focus:border-[#f5f5f5] rounded-[4px] text-[12px] leading-[1.5] text-[#f5f5f5] placeholder:text-[#777777] resize-y focus:outline-none transition-colors"
            />

            {/* Reference Image Dropzone */}
            <div className="mb-2.5">
              <ImageUploader
                items={draftAttachments}
                onChange={setDraftAttachments}
                maxFiles={MAX_ATTACHMENTS_PER_REMARK}
                size="sm"
                enableGlobalPaste
                onError={(msg) => onNotify('error', msg)}
              />
            </div>

            {/* Popover Footer */}
            <div className="flex items-center justify-between gap-2">
              <span className="ars-font-dot text-[11px] text-[#777777] truncate">
                {composer.anchor.kind === 'image-point'
                  ? `点选 (${composer.anchor.xPct.toFixed(0)}%, ${composer.anchor.yPct.toFixed(0)}%)`
                  : `框选 ${composer.anchor.wPct.toFixed(0)}%×${composer.anchor.hPct.toFixed(0)}%`}
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveRemark()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#000000] hover:bg-[#252525] border border-[#f5f5f5] rounded-[3px] text-[12px] font-semibold text-[#ffffff] disabled:opacity-50 transition-colors shrink-0"
              >
                {submitting && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>提交批注</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Ruler,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ATTACHMENTS_PER_REMARK,
  type RemarkCategory,
  type RemarkSeverity,
  type RemarkWithRelations,
  type TargetRecord,
} from '@ars/core/types';
import { createRemark, getTargetFileUrl } from '../lib/api';
import {
  clampNumber,
  computeSmartPopoverPosition,
  detectComposerCommandTrigger,
  stripCommandTrigger,
  type BoxRect,
  type CommandTriggerMatch,
  type ComposerCommandKind,
} from '../lib/composer-utils';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  filesToDraftAttachments,
} from '../lib/files';
import {
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  SEVERITY_META,
  SEVERITY_OPTIONS,
} from '../lib/labels';
import type {
  AnnotationMode,
  CanvasDraftAnchor,
  DraftImageAttachment,
  LightboxImage,
  StageCursorPoint,
} from '../types/workbench';
import { DraftingRulers } from './ui/DraftingRulers';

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
  onOpenLightbox: (image: LightboxImage) => void;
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
  openedAt: number;
}

interface CommandMenuState {
  kind: ComposerCommandKind;
  triggerMatch: CommandTriggerMatch | null;
  activeIndex: number;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const COMPOSER_WIDTH = 324;
const DEFAULT_COMPOSER_HEIGHT = 198;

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
  onOpenLightbox,
  onNotify,
}: ImageCanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composerCardRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);

  const [showRulers, setShowRulers] = useState(true);
  const [stageCursor, setStageCursor] = useState<StageCursorPoint | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });
  const [composerHeight, setComposerHeight] = useState(DEFAULT_COMPOSER_HEIGHT);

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
  const [composerDragOver, setComposerDragOver] = useState(false);
  const [commandMenu, setCommandMenu] = useState<CommandMenuState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Pulse highlighted pin
  const [pulsingRemarkId, setPulsingRemarkId] = useState<string | null>(null);

  const targetId = target?.id ?? null;

  const draftAttachmentsRef = useRef(draftAttachments);
  draftAttachmentsRef.current = draftAttachments;

  const closeComposer = useCallback(() => {
    setComposer(null);
    setCommandMenu(null);
    setComposerDragOver(false);
  }, []);

  // Reset per-target state on target change
  useEffect(() => {
    closeComposer();
    setDragRegion(null);
    setStageCursor(null);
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
  }, [targetId, target, closeComposer]);

  // Measure interactive canvas viewport via ResizeObserver
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const update = () => {
      const nextW = Math.round(vp.clientWidth);
      const nextH = Math.round(vp.clientHeight);
      if (nextW <= 0 || nextH <= 0) return;
      setViewportSize((prev) =>
        prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [targetId, showRulers]);

  // Measure live composer card height for accurate smart placement & tether endpoint
  useEffect(() => {
    if (!composer) return;
    const card = composerCardRef.current;
    if (!card) return;
    const update = () => {
      const h = Math.round(card.offsetHeight);
      if (h > 0) {
        setComposerHeight((prev) => (prev === h ? prev : h));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(card);
    return () => ro.disconnect();
  }, [composer?.openedAt]);

  // Auto-focus textarea whenever a composer opens
  useEffect(() => {
    if (!composer) return;
    const frame = window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [composer?.openedAt]);

  // Auto-grow borderless textarea smoothly inside unified container
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${clampNumber(el.scrollHeight, 62, 168)}px`;
  }, [draftContent, composer?.openedAt]);

  const fitToViewport = useCallback(
    (dims?: { w: number; h: number }) => {
      const size = dims ?? naturalSize;
      const el = viewportRef.current;
      if (!size || !el) return;
      const pad = 48;
      const availW = Math.max(120, el.clientWidth - pad * 2);
      const availH = Math.max(120, el.clientHeight - pad * 2);
      const nextZoom = clampNumber(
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

  // Append reference image files into the composer's unified input container
  const appendComposerFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const remaining = Math.max(
        0,
        MAX_ATTACHMENTS_PER_REMARK - draftAttachmentsRef.current.length,
      );
      if (remaining === 0) {
        onNotify('error', `最多只能附加 ${MAX_ATTACHMENTS_PER_REMARK} 张参考图`);
        return;
      }
      try {
        const { accepted, rejected } = await filesToDraftAttachments(
          files,
          remaining,
        );
        if (rejected.length > 0) {
          onNotify('error', `部分文件未添加：${rejected.join('、')}`);
        }
        if (accepted.length > 0) {
          setDraftAttachments((prev) => [...prev, ...accepted]);
        }
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : '图片解析失败');
      }
    },
    [onNotify],
  );

  // Spacebar pan modifier + Escape handling (command menu closes first before composer)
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
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing &&
        !isComposingRef.current &&
        composer
      ) {
        if (commandMenu) {
          setCommandMenu(null);
        } else {
          closeComposer();
        }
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
  }, [composer, commandMenu, closeComposer]);

  // Global Cmd+V paste:
  // - When composer is open: attaches pasted images to composer (unless already handled)
  // - When composer is closed: creates a new image target canvas
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const files = extractImageFilesFromClipboard(event.clipboardData);
      if (files.length === 0) return;

      if (composer) {
        event.preventDefault();
        void appendComposerFiles(files);
        return;
      }

      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      const first = files[0];
      if (first) {
        event.preventDefault();
        void onUploadNewImageTarget(first);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [composer, appendComposerFiles, onUploadNewImageTarget]);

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

  const openComposerWithAnchor = useCallback((anchor: CanvasDraftAnchor) => {
    setComposer({ anchor, openedAt: Date.now() });
    setDraftContent('');
    setDraftAttachments([]);
    setDraftCategory('visual');
    setDraftSeverity('normal');
    setCommandMenu(null);
    setComposerDragOver(false);
    setComposerHeight(DEFAULT_COMPOSER_HEIGHT);
  }, []);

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
      closeComposer();
      return;
    }

    if (annotationMode === 'element') {
      const xPct = clampNumber((coords.imgX / naturalSize.w) * 100, 0, 100);
      const yPct = clampNumber((coords.imgY / naturalSize.h) * 100, 0, 100);
      openComposerWithAnchor({
        kind: 'image-point',
        xPct: Number(xPct.toFixed(2)),
        yPct: Number(yPct.toFixed(2)),
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
      });
      return;
    }

    if (annotationMode === 'region') {
      closeComposer();
      setDragRegion({
        startX: coords.imgX,
        startY: coords.imgY,
        currentX: coords.imgX,
        currentY: coords.imgY,
      });
    }
  };

  const handleViewportMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      setStageCursor({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    }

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
        currentX: clampNumber(coords.imgX, 0, naturalSize.w),
        currentY: clampNumber(coords.imgY, 0, naturalSize.h),
      });
    }
  };

  const finishPointerInteractions = () => {
    if (panning) {
      setPanning(null);
      return;
    }

    if (dragRegion && naturalSize) {
      const x1 = clampNumber(
        Math.min(dragRegion.startX, dragRegion.currentX),
        0,
        naturalSize.w,
      );
      const y1 = clampNumber(
        Math.min(dragRegion.startY, dragRegion.currentY),
        0,
        naturalSize.h,
      );
      const x2 = clampNumber(
        Math.max(dragRegion.startX, dragRegion.currentX),
        0,
        naturalSize.w,
      );
      const y2 = clampNumber(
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

      openComposerWithAnchor({
        kind: 'image-region',
        xPct: Number(((x1 / naturalSize.w) * 100).toFixed(2)),
        yPct: Number(((y1 / naturalSize.h) * 100).toFixed(2)),
        wPct: Number(((w / naturalSize.w) * 100).toFixed(2)),
        hPct: Number(((h / naturalSize.h) * 100).toFixed(2)),
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
      });
    }
  };

  const handleViewportMouseUp = () => {
    finishPointerInteractions();
  };

  const handleViewportMouseLeave = () => {
    setStageCursor(null);
    finishPointerInteractions();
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
      const nextZoom = clampNumber(zoom * factor, MIN_ZOOM, MAX_ZOOM);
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
    const nextZoom = clampNumber(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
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

  // Evaluate c / p command trigger safely (skipped during IME composition)
  const syncCommandTrigger = useCallback(
    (value: string, caret: number) => {
      if (isComposingRef.current) return;
      const match = detectComposerCommandTrigger(value, caret);
      if (match) {
        const defaultIdx =
          match.kind === 'category'
            ? Math.max(
                0,
                CATEGORY_OPTIONS.findIndex((o) => o.value === draftCategory),
              )
            : Math.max(
                0,
                SEVERITY_OPTIONS.findIndex((o) => o.value === draftSeverity),
              );
        setCommandMenu((prev) => ({
          kind: match.kind,
          triggerMatch: match,
          activeIndex: prev && prev.kind === match.kind ? prev.activeIndex : defaultIdx,
        }));
      } else {
        setCommandMenu((prev) => (prev?.triggerMatch ? null : prev));
      }
    },
    [draftCategory, draftSeverity],
  );

  const toggleManualCommandMenu = (kind: ComposerCommandKind) => {
    setCommandMenu((prev) => {
      if (prev && prev.kind === kind && prev.triggerMatch === null) {
        return null;
      }
      const idx =
        kind === 'category'
          ? Math.max(
              0,
              CATEGORY_OPTIONS.findIndex((o) => o.value === draftCategory),
            )
          : Math.max(
              0,
              SEVERITY_OPTIONS.findIndex((o) => o.value === draftSeverity),
            );
      return { kind, triggerMatch: null, activeIndex: idx };
    });
    textareaRef.current?.focus();
  };

  const applyCommandSelection = useCallback(
    (kind: ComposerCommandKind, value: RemarkCategory | RemarkSeverity) => {
      if (kind === 'category') {
        setDraftCategory(value as RemarkCategory);
      } else {
        setDraftSeverity(value as RemarkSeverity);
      }

      const activeTrigger = commandMenu?.triggerMatch ?? null;
      if (activeTrigger) {
        const { nextText, nextCaret } = stripCommandTrigger(
          draftContent,
          activeTrigger,
        );
        setDraftContent(nextText);
        window.requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (el) {
            el.focus();
            el.setSelectionRange(nextCaret, nextCaret);
          }
        });
      } else {
        window.requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      }
      setCommandMenu(null);
    },
    [commandMenu?.triggerMatch, draftContent],
  );

  const handleSaveRemark = async () => {
    if (!target || !composer || submitting) return;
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
        attachments:
          draftAttachments.length > 0
            ? draftAttachments.map((att) => ({
                dataUrl: att.dataUrl,
                filename: att.filename,
                kind: att.kind,
              }))
            : undefined,
      });

      closeComposer();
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

  const handleTextareaKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (isComposingRef.current || event.nativeEvent.isComposing) return;

    // ⌘↵ / Ctrl+↵ always submits immediately, even when command menu is open
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      setCommandMenu(null);
      void handleSaveRemark();
      return;
    }

    if (commandMenu) {
      const options =
        commandMenu.kind === 'category' ? CATEGORY_OPTIONS : SEVERITY_OPTIONS;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setCommandMenu((prev) =>
          prev
            ? { ...prev, activeIndex: (prev.activeIndex + 1) % options.length }
            : prev,
        );
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setCommandMenu((prev) =>
          prev
            ? {
                ...prev,
                activeIndex:
                  (prev.activeIndex - 1 + options.length) % options.length,
              }
            : prev,
        );
        return;
      }
      if (
        (event.key === 'Enter' || event.key === 'Tab') &&
        !event.metaKey &&
        !event.ctrlKey
      ) {
        event.preventDefault();
        const picked = options[commandMenu.activeIndex];
        if (picked) {
          applyCommandSelection(commandMenu.kind, picked.value);
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setCommandMenu(null);
        return;
      }
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeComposer();
    }
  };

  const handleUnifiedPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const files = extractImageFilesFromClipboard(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      void appendComposerFiles(files);
    }
  };

  const handleUnifiedDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.stopPropagation();
      setComposerDragOver(true);
    }
  };

  const handleUnifiedDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setComposerDragOver(false);
    }
  };

  const handleUnifiedDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setComposerDragOver(false);
    const files = extractImageFilesFromDataTransfer(event.dataTransfer);
    if (files.length > 0) {
      void appendComposerFiles(files);
    }
  };

  // Compute smart nearest-anchor layout + visual tether coordinates
  const smartLayout = useMemo(() => {
    if (!composer || !naturalSize) return null;

    let anchorRect: BoxRect;
    if (composer.anchor.kind === 'image-point') {
      const cx = pan.x + (composer.anchor.xPct / 100) * naturalSize.w * zoom;
      const cy = pan.y + (composer.anchor.yPct / 100) * naturalSize.h * zoom;
      anchorRect = { x: cx - 14, y: cy - 14, width: 28, height: 28 };
    } else {
      anchorRect = {
        x: pan.x + (composer.anchor.xPct / 100) * naturalSize.w * zoom,
        y: pan.y + (composer.anchor.yPct / 100) * naturalSize.h * zoom,
        width: (composer.anchor.wPct / 100) * naturalSize.w * zoom,
        height: (composer.anchor.hPct / 100) * naturalSize.h * zoom,
      };
    }

    return computeSmartPopoverPosition(
      anchorRect,
      { width: COMPOSER_WIDTH, height: composerHeight },
      viewportSize,
      { gap: 18, margin: 12 },
    );
  }, [composer, naturalSize, pan.x, pan.y, zoom, composerHeight, viewportSize]);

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

  const cursorClass =
    panning || spacePressed || annotationMode === 'off'
      ? panning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : 'cursor-crosshair';

  // Open command menu upward if composer sits in the lower half of the viewport
  const openMenuUpward =
    smartLayout != null &&
    smartLayout.top + composerHeight > viewportSize.height - 190;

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

        <div className="flex items-center gap-1.5 shrink-0">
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

      {/* Drafting Rulers + Interactive Drafting Canvas Viewport */}
      <DraftingRulers
        visible={showRulers}
        originX={pan.x}
        originY={pan.y}
        scale={zoom}
        canvasWidth={naturalSize?.w ?? null}
        canvasHeight={naturalSize?.h ?? null}
        cursor={stageCursor}
      >
        <div
          ref={viewportRef}
          onMouseDown={handleViewportMouseDown}
          onMouseMove={handleViewportMouseMove}
          onMouseUp={handleViewportMouseUp}
          onMouseLeave={handleViewportMouseLeave}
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
            const first = extractImageFilesFromDataTransfer(
              event.dataTransfer,
            )[0];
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
                  {Math.round(Math.abs(dragRegion.currentX - dragRegion.startX))}{' '}
                  ×{' '}
                  {Math.round(Math.abs(dragRegion.currentY - dragRegion.startY))}{' '}
                  px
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

          {/* Visual Guidance: Hairline SVG Connector Tether + Pulsing Anchor Beacon */}
          {composer && smartLayout && (
            <>
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full z-[35] overflow-visible"
              >
                <line
                  x1={smartLayout.anchorPoint.x}
                  y1={smartLayout.anchorPoint.y}
                  x2={smartLayout.cardPoint.x}
                  y2={smartLayout.cardPoint.y}
                  stroke="rgba(245, 245, 245, 0.65)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={smartLayout.cardPoint.x}
                  cy={smartLayout.cardPoint.y}
                  r={2.5}
                  fill="#f5f5f5"
                />
              </svg>

              {/* Pulsing Anchor Beacon on Nearest Edge */}
              <div
                aria-hidden="true"
                style={{
                  left: `${smartLayout.anchorPoint.x}px`,
                  top: `${smartLayout.anchorPoint.y}px`,
                }}
                className="pointer-events-none absolute z-[36]"
              >
                <span className="ars-beacon-ring absolute top-0 left-0 w-[10px] h-[10px] rounded-full border border-[#f5f5f5]" />
                <span className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-[8px] h-[8px] rounded-full bg-[#f5f5f5] border-[1.5px] border-[#000000]" />
              </div>
            </>
          )}

          {/* Juice Upgraded Inline Annotation Popover Composer */}
          {composer && smartLayout && (
            <div
              key={composer.openedAt}
              ref={composerCardRef}
              data-ars-interactive="true"
              role="dialog"
              aria-label="新建批注"
              style={{
                left: smartLayout.left,
                top: smartLayout.top,
                width: COMPOSER_WIDTH,
              }}
              onMouseDown={(event) => event.stopPropagation()}
              className={`absolute z-40 rounded-[10px] border border-[#555555] bg-[#111111] p-3 text-[#f5f5f5] shadow-[0_14px_36px_rgba(0,0,0,0.72)] ars-composer-enter-${smartLayout.placement}`}
            >
              {/* Popover Header */}
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-[7px] text-[12px] font-bold">
                  <span className="w-2 h-2 rounded-full bg-[#f5f5f5]" />
                  <span>
                    {composer.anchor.kind === 'image-point'
                      ? '新建点选批注'
                      : '新建框选批注'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closeComposer}
                  title="收起气泡 (Esc)"
                  aria-label="收起气泡"
                  className="ars-icon-btn w-[22px] h-[22px]"
                >
                  <X className="w-[13px] h-[13px]" strokeWidth={1.75} />
                </button>
              </div>

              {/* Unified Single Input Container (Text + Drag/Paste Images + Inline `+` Button + Compact c/p Pills) */}
              <div className="relative mb-2.5">
                <div
                  onPaste={handleUnifiedPaste}
                  onDragOver={handleUnifiedDragOver}
                  onDragLeave={handleUnifiedDragLeave}
                  onDrop={handleUnifiedDrop}
                  className={`rounded-[6px] bg-[#252525] border transition-colors ${
                    composerDragOver
                      ? 'border-dashed border-[#f5f5f5] bg-[#2c2c2c]'
                      : 'border-[#555555] focus-within:border-[#f5f5f5]'
                  }`}
                >
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    accept={ALLOWED_IMAGE_MIME_TYPES.join(',')}
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      void appendComposerFiles(files);
                      event.target.value = '';
                    }}
                  />

                  <textarea
                    ref={textareaRef}
                    rows={2}
                    value={draftContent}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                      setCommandMenu(null);
                    }}
                    onCompositionEnd={(event) => {
                      isComposingRef.current = false;
                      syncCommandTrigger(
                        event.currentTarget.value,
                        event.currentTarget.selectionStart ??
                          event.currentTarget.value.length,
                      );
                    }}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      const caret =
                        event.target.selectionStart ?? nextValue.length;
                      setDraftContent(nextValue);
                      syncCommandTrigger(nextValue, caret);
                    }}
                    onClick={(event) => {
                      syncCommandTrigger(
                        event.currentTarget.value,
                        event.currentTarget.selectionStart ??
                          event.currentTarget.value.length,
                      );
                    }}
                    onKeyDown={handleTextareaKeyDown}
                    placeholder="描述修改意见…（输入 c 选分类、p 选优先级，支持 ⌘V 贴图）"
                    aria-label="批注内容"
                    className="w-full min-h-[62px] max-h-[168px] px-2.5 pt-2 pb-1.5 bg-transparent border-0 text-[12px] leading-[1.5] text-[#f5f5f5] placeholder:text-[#777777] resize-none focus:outline-none block"
                  />

                  {/* Inline Thumbnail Preview Strip */}
                  {draftAttachments.length > 0 && (
                    <div className="px-2 pb-1.5 flex flex-wrap gap-1.5">
                      {draftAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="group relative w-[42px] h-[42px] rounded-[4px] overflow-hidden border border-[#444444] bg-[#111111] shrink-0"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onOpenLightbox({
                                url: att.dataUrl,
                                title: att.filename,
                              })
                            }
                            title={`预览 ${att.filename}`}
                            className="w-full h-full block focus:outline-none"
                          >
                            <img
                              src={att.dataUrl}
                              alt={att.filename}
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setDraftAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id),
                              );
                            }}
                            title="移除参考图"
                            aria-label={`移除 ${att.filename}`}
                            className="absolute top-0.5 right-0.5 w-[15px] h-[15px] rounded-[2px] bg-[#000000]/85 border border-[#555555] text-[#f5f5f5] hover:border-[#f3b2b2] hover:text-[#f3b2b2] flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-2.5 h-2.5" strokeWidth={2} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Bottom Micro-Bar inside Unified Input Box */}
                  <div className="px-2 py-1.5 border-t border-[#333333] flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        disabled={
                          draftAttachments.length >= MAX_ATTACHMENTS_PER_REMARK
                        }
                        onClick={() => attachmentInputRef.current?.click()}
                        title={`上传参考图（支持 ⌘V 粘贴或拖拽，最多 ${MAX_ATTACHMENTS_PER_REMARK} 张）`}
                        aria-label="上传参考图"
                        className="inline-flex items-center justify-center w-[22px] h-[22px] rounded-[3px] bg-[#111111] hover:bg-[#050505] border border-[#444444] hover:border-[#f5f5f5] text-[#f5f5f5] disabled:opacity-40 transition-colors shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.9} />
                      </button>

                      {draftAttachments.length > 0 && (
                        <span className="ars-font-dot text-[10px] text-[#888888] px-1 shrink-0">
                          {draftAttachments.length}/{MAX_ATTACHMENTS_PER_REMARK}
                        </span>
                      )}

                      {/* Compact Clickable Selected Category Pill */}
                      <button
                        type="button"
                        onClick={() => toggleManualCommandMenu('category')}
                        title="点击切换分类（或在输入框输入 c）"
                        className={`inline-flex items-center gap-1 h-[20px] px-1.5 rounded-[3px] border text-[10px] transition-colors shrink-0 ${
                          commandMenu?.kind === 'category'
                            ? 'bg-[#000000] border-[#f5f5f5] text-[#ffffff]'
                            : 'bg-[#111111] border-[#333333] hover:border-[#555555] text-[#f5f5f5]'
                        }`}
                      >
                        <span className="text-[#777777] font-mono">c</span>
                        <span>{CATEGORY_LABEL[draftCategory]}</span>
                      </button>

                      {/* Compact Clickable Selected Priority Pill */}
                      <button
                        type="button"
                        onClick={() => toggleManualCommandMenu('severity')}
                        title="点击切换优先级（或在输入框输入 p）"
                        className={`inline-flex items-center gap-1 h-[20px] px-1.5 rounded-[3px] border text-[10px] transition-colors shrink-0 ${
                          draftSeverity === 'blocker'
                            ? 'bg-[#111111] border-[#b85c5c] text-[#f3b2b2]'
                            : commandMenu?.kind === 'severity'
                              ? 'bg-[#000000] border-[#f5f5f5] text-[#ffffff]'
                              : 'bg-[#111111] border-[#333333] hover:border-[#555555] text-[#f5f5f5]'
                        }`}
                      >
                        <span
                          className={`font-mono ${
                            draftSeverity === 'blocker'
                              ? 'text-[#f3b2b2]/80'
                              : 'text-[#777777]'
                          }`}
                        >
                          p
                        </span>
                        <span>{SEVERITY_META[draftSeverity].label}</span>
                      </button>
                    </div>

                    <span className="text-[10px] text-[#777777] truncate select-none">
                      {composerDragOver ? '松开添加参考图' : 'c 分类 · p 优先级'}
                    </span>
                  </div>
                </div>

                {/* Floating Keyboard-Navigable Command Menu (`c` 分类 / `p` 优先级) */}
                {commandMenu && (
                  <div
                    role="listbox"
                    aria-label={
                      commandMenu.kind === 'category' ? '选择分类' : '选择优先级'
                    }
                    className={`absolute left-0 right-0 z-50 rounded-[6px] border border-[#555555] bg-[#111111] p-1 shadow-[0_12px_28px_rgba(0,0,0,0.75)] ${
                      openMenuUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                    }`}
                  >
                    <div className="px-2 py-1 flex items-center justify-between text-[10px] text-[#777777] border-b border-[#222222] mb-1">
                      <span>
                        {commandMenu.kind === 'category'
                          ? '选择批注分类'
                          : '选择优先级'}
                      </span>
                      <span className="ars-font-dot">↑↓ 选择 · ↵ 确认</span>
                    </div>

                    {(commandMenu.kind === 'category'
                      ? CATEGORY_OPTIONS
                      : SEVERITY_OPTIONS
                    ).map((opt, idx) => {
                      const isActive = idx === commandMenu.activeIndex;
                      const isSelected =
                        commandMenu.kind === 'category'
                          ? draftCategory === opt.value
                          : draftSeverity === opt.value;
                      const isBlocker =
                        commandMenu.kind === 'severity' &&
                        opt.value === 'blocker';

                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() =>
                            setCommandMenu((prev) =>
                              prev ? { ...prev, activeIndex: idx } : prev,
                            )
                          }
                          onClick={() =>
                            applyCommandSelection(commandMenu.kind, opt.value)
                          }
                          className={`w-full px-2 py-1.5 rounded-[4px] flex items-center justify-between text-[12px] text-left transition-colors ${
                            isActive
                              ? 'bg-[#252525] text-[#ffffff]'
                              : 'text-[#f5f5f5] hover:bg-[#1a1a1a]'
                          }`}
                        >
                          <span
                            className={`flex items-center gap-1.5 ${
                              isBlocker ? 'text-[#f3b2b2]' : ''
                            }`}
                          >
                            {isBlocker && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#b85c5c]" />
                            )}
                            <span>{opt.label}</span>
                          </span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#16884c]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Popover Footer: Location Metadata + 取消 + 提交批注 ⌘↵ */}
              <div className="flex items-center justify-between gap-2">
                <span className="ars-font-dot text-[11px] text-[#777777] truncate min-w-0">
                  {composer.anchor.kind === 'image-point'
                    ? `点选 (${composer.anchor.xPct.toFixed(0)}%, ${composer.anchor.yPct.toFixed(0)}%)`
                    : `框选 ${composer.anchor.wPct.toFixed(0)}%×${composer.anchor.hPct.toFixed(0)}%`}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={closeComposer}
                    className="h-[28px] px-2.5 bg-[#050505] hover:bg-[#252525] border border-[#555555] rounded-[3px] text-[12px] text-[#888888] hover:text-[#f5f5f5] disabled:opacity-50 transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSaveRemark()}
                    className="inline-flex items-center gap-1.5 h-[28px] px-2.5 bg-[#000000] hover:bg-[#252525] border border-[#f5f5f5] rounded-[3px] text-[12px] font-semibold text-[#ffffff] disabled:opacity-50 transition-colors"
                  >
                    {submitting && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>提交批注</span>
                    <kbd className="ars-btn-kbd">⌘↵</kbd>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </DraftingRulers>
    </main>
  );
}

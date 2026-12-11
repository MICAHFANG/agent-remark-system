import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Camera, Check, Loader2, Plus, X } from 'lucide-react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ATTACHMENTS_PER_REMARK,
  type RemarkCategory,
  type RemarkSeverity,
} from '@ars/core/types';
import {
  clampNumber,
  computeSmartPopoverPosition,
  detectComposerCommandTrigger,
  stripCommandTrigger,
  type BoxRect,
  type CommandTriggerMatch,
  type ComposerCommandKind,
} from '../../lib/composer-utils';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  filesToDraftAttachments,
} from '../../lib/files';
import {
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  formatVideoTimeMs,
  SEVERITY_META,
  SEVERITY_OPTIONS,
} from '../../lib/labels';
import type {
  DraftImageAttachment,
  LightboxImage,
  VideoDraftAnchor,
} from '../../types/workbench';

export interface VideoFrameComposerProps {
  anchor: VideoDraftAnchor;
  openedAt: number;
  initialContent?: string;
  sourceMarkerLabel?: string | null;
  videoRect: { left: number; top: number; width: number; height: number };
  viewportSize: { width: number; height: number };
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: {
    content: string;
    category: RemarkCategory;
    severity: RemarkSeverity;
    attachments: DraftImageAttachment[];
  }) => Promise<void>;
  onOpenLightbox: (image: LightboxImage) => void;
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

interface CommandMenuState {
  kind: ComposerCommandKind;
  triggerMatch: CommandTriggerMatch | null;
  activeIndex: number;
}

const COMPOSER_WIDTH = 328;
const DEFAULT_COMPOSER_HEIGHT = 216;
// Reserve 1 attachment slot for the auto-captured video frame snapshot
const MAX_MANUAL_ATTACHMENTS = Math.max(1, MAX_ATTACHMENTS_PER_REMARK - 1);

export function VideoFrameComposer({
  anchor,
  openedAt,
  initialContent = '',
  sourceMarkerLabel,
  videoRect,
  viewportSize,
  submitting,
  onCancel,
  onSubmit,
  onOpenLightbox,
  onNotify,
}: VideoFrameComposerProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);

  const [composerHeight, setComposerHeight] = useState(DEFAULT_COMPOSER_HEIGHT);
  const [draftContent, setDraftContent] = useState(initialContent);
  const [draftCategory, setDraftCategory] = useState<RemarkCategory>('visual');
  const [draftSeverity, setDraftSeverity] = useState<RemarkSeverity>('normal');
  const [draftAttachments, setDraftAttachments] = useState<
    DraftImageAttachment[]
  >([]);
  const [dragOver, setDragOver] = useState(false);
  const [commandMenu, setCommandMenu] = useState<CommandMenuState | null>(null);

  const draftAttachmentsRef = useRef(draftAttachments);
  draftAttachmentsRef.current = draftAttachments;

  // Reset form when composer opens for a new anchor
  useEffect(() => {
    setDraftContent(initialContent);
    setDraftCategory('visual');
    setDraftSeverity('normal');
    setDraftAttachments([]);
    setCommandMenu(null);
    setDragOver(false);
    setComposerHeight(DEFAULT_COMPOSER_HEIGHT);
    const frame = window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [openedAt, initialContent]);

  // Measure live card height for accurate smart placement and tether
  useEffect(() => {
    const card = cardRef.current;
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
  }, [openedAt]);

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${clampNumber(el.scrollHeight, 62, 160)}px`;
  }, [draftContent, openedAt]);

  const appendFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const remaining = Math.max(
        0,
        MAX_MANUAL_ATTACHMENTS - draftAttachmentsRef.current.length,
      );
      if (remaining === 0) {
        onNotify(
          'error',
          `除自动截帧外最多可附加 ${MAX_MANUAL_ATTACHMENTS} 张参考图`,
        );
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

  // Global Cmd+V paste into open composer
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const files = extractImageFilesFromClipboard(event.clipboardData);
      if (files.length > 0) {
        event.preventDefault();
        void appendFiles(files);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [appendFiles]);

  // Global Esc closes command menu first, then composer
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing &&
        !isComposingRef.current
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (commandMenu) {
          setCommandMenu(null);
        } else {
          onCancel();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandMenu, onCancel]);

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
          activeIndex:
            prev && prev.kind === match.kind ? prev.activeIndex : defaultIdx,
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

  const handleSave = async () => {
    if (submitting) return;
    if (!draftContent.trim() && draftAttachments.length === 0) {
      onNotify('error', '请输入批注说明或附加参考图');
      return;
    }
    await onSubmit({
      content: draftContent.trim(),
      category: draftCategory,
      severity: draftSeverity,
      attachments: draftAttachments,
    });
  };

  const handleTextareaKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (isComposingRef.current || event.nativeEvent.isComposing) return;

    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      setCommandMenu(null);
      void handleSave();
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
      onCancel();
    }
  };

  const handleUnifiedPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const files = extractImageFilesFromClipboard(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      void appendFiles(files);
    }
  };

  const handleUnifiedDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.stopPropagation();
      setDragOver(true);
    }
  };

  const handleUnifiedDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragOver(false);
    }
  };

  const handleUnifiedDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    const files = extractImageFilesFromDataTransfer(event.dataTransfer);
    if (files.length > 0) {
      void appendFiles(files);
    }
  };

  const smartLayout = useMemo(() => {
    let anchorRect: BoxRect;
    if (anchor.kind === 'video-point') {
      const cx = videoRect.left + (anchor.xPct / 100) * videoRect.width;
      const cy = videoRect.top + (anchor.yPct / 100) * videoRect.height;
      anchorRect = { x: cx - 14, y: cy - 14, width: 28, height: 28 };
    } else {
      anchorRect = {
        x: videoRect.left + (anchor.xPct / 100) * videoRect.width,
        y: videoRect.top + (anchor.yPct / 100) * videoRect.height,
        width: (anchor.wPct / 100) * videoRect.width,
        height: (anchor.hPct / 100) * videoRect.height,
      };
    }

    return computeSmartPopoverPosition(
      anchorRect,
      { width: COMPOSER_WIDTH, height: composerHeight },
      viewportSize,
      { gap: 16, margin: 10 },
    );
  }, [anchor, videoRect, composerHeight, viewportSize]);

  const openMenuUpward =
    smartLayout.top + composerHeight > viewportSize.height - 190;

  return (
    <>
      {/* Visual Guidance: Hairline SVG Connector Tether + Pulsing Beacon */}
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

      {/* Popover Card */}
      <div
        key={openedAt}
        ref={cardRef}
        data-ars-interactive="true"
        role="dialog"
        aria-label="新建视频画面批注"
        style={{
          left: smartLayout.left,
          top: smartLayout.top,
          width: COMPOSER_WIDTH,
        }}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        className={`absolute z-40 rounded-[10px] border border-[#555555] bg-[#111111] p-3 text-[#f5f5f5] shadow-[0_14px_36px_rgba(0,0,0,0.78)] ars-composer-enter-${smartLayout.placement}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#f5f5f5] shrink-0" />
            <span className="text-[12px] font-bold truncate">
              {anchor.kind === 'video-point' ? '画面打点批注' : '画面框选批注'}
            </span>
            <span className="ars-font-dot text-[10px] text-[#aaaaaa] px-1.5 py-[1px] rounded-[3px] bg-[#252525] border border-[#333333] shrink-0">
              {formatVideoTimeMs(anchor.timeMs)}
              {anchor.frame != null ? ` · F${anchor.frame}` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            title="收起气泡 (Esc)"
            aria-label="收起气泡"
            className="ars-icon-btn w-[22px] h-[22px] shrink-0"
          >
            <X className="w-[13px] h-[13px]" strokeWidth={1.75} />
          </button>
        </div>

        {/* Optional Source Marker or Matched Subtitle Context */}
        {(sourceMarkerLabel || anchor.subtitleExcerpt) && (
          <div className="mb-2 px-2 py-1 rounded-[4px] bg-[#191919] border border-[#2a2a2a] text-[10px] text-[#999999] truncate">
            {sourceMarkerLabel ? (
              <span>基于图钉：{sourceMarkerLabel}</span>
            ) : (
              <span>当前字幕：「{anchor.subtitleExcerpt}」</span>
            )}
          </div>
        )}

        {/* Unified Input Box */}
        <div className="relative mb-2.5">
          <div
            onPaste={handleUnifiedPaste}
            onDragOver={handleUnifiedDragOver}
            onDragLeave={handleUnifiedDragLeave}
            onDrop={handleUnifiedDrop}
            className={`rounded-[6px] bg-[#252525] border transition-colors ${
              dragOver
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
                void appendFiles(files);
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
                const caret = event.target.selectionStart ?? nextValue.length;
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
              placeholder="描述画面修改意见…（输入 c 选分类、p 选优先级，支持 ⌘V 贴参考图）"
              aria-label="画面批注内容"
              className="w-full min-h-[62px] max-h-[160px] px-2.5 pt-2 pb-1.5 bg-transparent border-0 text-[12px] leading-[1.5] text-[#f5f5f5] placeholder:text-[#777777] resize-none focus:outline-none block"
            />

            {draftAttachments.length > 0 && (
              <div className="px-2 pb-1.5 flex flex-wrap gap-1.5">
                {draftAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="group relative w-[40px] h-[40px] rounded-[4px] overflow-hidden border border-[#444444] bg-[#111111] shrink-0"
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
                      className="absolute top-0.5 right-0.5 w-[15px] h-[15px] rounded-[2px] bg-[#000000]/85 border border-[#555555] text-[#f5f5f5] hover:border-[#f3b2b2] hover:text-[#f3b2b2] flex items-center justify-center"
                    >
                      <X className="w-2.5 h-2.5" strokeWidth={2} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Bottom Micro-Bar */}
            <div className="px-2 py-1.5 border-t border-[#333333] flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  disabled={draftAttachments.length >= MAX_MANUAL_ATTACHMENTS}
                  onClick={() => attachmentInputRef.current?.click()}
                  title={`上传参考图（支持 ⌘V 粘贴或拖拽，最多 ${MAX_MANUAL_ATTACHMENTS} 张）`}
                  aria-label="上传参考图"
                  className="inline-flex items-center justify-center w-[22px] h-[22px] rounded-[3px] bg-[#111111] hover:bg-[#050505] border border-[#444444] hover:border-[#f5f5f5] text-[#f5f5f5] disabled:opacity-40 transition-colors shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.9} />
                </button>

                {draftAttachments.length > 0 && (
                  <span className="ars-font-dot text-[10px] text-[#888888] px-0.5 shrink-0">
                    {draftAttachments.length}/{MAX_MANUAL_ATTACHMENTS}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => toggleManualCommandMenu('category')}
                  title="点击切换分类（或输入 c）"
                  className={`inline-flex items-center gap-1 h-[20px] px-1.5 rounded-[3px] border text-[10px] transition-colors shrink-0 ${
                    commandMenu?.kind === 'category'
                      ? 'bg-[#000000] border-[#f5f5f5] text-[#ffffff]'
                      : 'bg-[#111111] border-[#333333] hover:border-[#555555] text-[#f5f5f5]'
                  }`}
                >
                  <span className="text-[#777777] font-mono">c</span>
                  <span>{CATEGORY_LABEL[draftCategory]}</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleManualCommandMenu('severity')}
                  title="点击切换优先级（或输入 p）"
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

              <span className="inline-flex items-center gap-1 text-[10px] text-[#6cc794] shrink-0 select-none">
                <Camera className="w-3 h-3" />
                <span>{dragOver ? '松开贴图' : '自动截帧'}</span>
              </span>
            </div>
          </div>

          {/* Floating Command Menu */}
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
                  {commandMenu.kind === 'category' ? '选择批注分类' : '选择优先级'}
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
                  commandMenu.kind === 'severity' && opt.value === 'blocker';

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

        {/* Footer */}
        <div className="flex items-center justify-between gap-2">
          <span className="ars-font-dot text-[11px] text-[#777777] truncate min-w-0">
            {anchor.kind === 'video-point'
              ? `点选 (${anchor.xPct.toFixed(0)}%, ${anchor.yPct.toFixed(0)}%)`
              : `框选 ${anchor.wPct.toFixed(0)}%×${anchor.hPct.toFixed(0)}%`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="h-[28px] px-2.5 bg-[#050505] hover:bg-[#252525] border border-[#555555] rounded-[3px] text-[12px] text-[#888888] hover:text-[#f5f5f5] disabled:opacity-50 transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 h-[28px] px-2.5 bg-[#000000] hover:bg-[#252525] border border-[#f5f5f5] rounded-[3px] text-[12px] font-semibold text-[#ffffff] disabled:opacity-50 transition-colors"
            >
              {submitting && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>提交批注</span>
              <kbd className="ars-btn-kbd">⌘↵</kbd>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Check,
  Edit3,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  RemarkCategory,
  RemarkSeverity,
  RemarkWithRelations,
  VideoMarkerRecord,
  VideoSegmentRecord,
} from '@ars/core/types';
import {
  detectComposerCommandTrigger,
  stripCommandTrigger,
  type CommandTriggerMatch,
  type ComposerCommandKind,
} from '../../lib/composer-utils';
import {
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  formatVideoTimeMs,
  msToVideoFrame,
  SEVERITY_META,
  SEVERITY_OPTIONS,
  VIDEO_MARKER_META,
} from '../../lib/labels';

export interface TranscriptSegmentCardProps {
  segment: VideoSegmentRecord;
  fps: number | null;
  isActive: boolean;
  isFocused: boolean;
  isEditing: boolean;
  isRemarking: boolean;
  isBusy: boolean;
  segmentRemarks: RemarkWithRelations[];
  segmentMarkers: VideoMarkerRecord[];
  selectedRemarkId: string | null;
  registerRef: (el: HTMLDivElement | null) => void;
  onSeek: (timeMs: number) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (editedText: string | null) => Promise<void>;
  onToggleApprove: () => Promise<void>;
  onToggleRemarkComposer: () => void;
  onCreateRemark: (payload: {
    content: string;
    category: RemarkCategory;
    severity: RemarkSeverity;
  }) => Promise<void>;
  onSelectRemark: (remark: RemarkWithRelations) => void;
  onAnnotateFromMarker: (marker: VideoMarkerRecord) => void;
}

interface InlineCommandMenuState {
  kind: ComposerCommandKind;
  triggerMatch: CommandTriggerMatch | null;
  activeIndex: number;
}

export function TranscriptSegmentCard({
  segment,
  fps,
  isActive,
  isFocused,
  isEditing,
  isRemarking,
  isBusy,
  segmentRemarks,
  segmentMarkers,
  selectedRemarkId,
  registerRef,
  onSeek,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onToggleApprove,
  onToggleRemarkComposer,
  onCreateRemark,
  onSelectRemark,
  onAnnotateFromMarker,
}: TranscriptSegmentCardProps) {
  const [editDraft, setEditDraft] = useState(
    segment.editedText ?? segment.originalText,
  );
  const [remarkDraft, setRemarkDraft] = useState('');
  const [remarkCategory, setRemarkCategory] = useState<RemarkCategory>('copy');
  const [remarkSeverity, setRemarkSeverity] =
    useState<RemarkSeverity>('normal');
  const [commandMenu, setCommandMenu] = useState<InlineCommandMenuState | null>(
    null,
  );
  const [submittingRemark, setSubmittingRemark] = useState(false);

  const remarkTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (isEditing) {
      setEditDraft(segment.editedText ?? segment.originalText);
    }
  }, [isEditing, segment.editedText, segment.originalText]);

  useEffect(() => {
    if (isRemarking) {
      setRemarkDraft('');
      setRemarkCategory('copy');
      setRemarkSeverity('normal');
      setCommandMenu(null);
      window.requestAnimationFrame(() => remarkTextareaRef.current?.focus());
    }
  }, [isRemarking]);

  const syncCommandTrigger = useCallback(
    (value: string, caret: number) => {
      if (isComposingRef.current) return;
      const match = detectComposerCommandTrigger(value, caret);
      if (match) {
        const defaultIdx =
          match.kind === 'category'
            ? Math.max(
                0,
                CATEGORY_OPTIONS.findIndex((o) => o.value === remarkCategory),
              )
            : Math.max(
                0,
                SEVERITY_OPTIONS.findIndex((o) => o.value === remarkSeverity),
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
    [remarkCategory, remarkSeverity],
  );

  const applyCommandSelection = useCallback(
    (kind: ComposerCommandKind, value: RemarkCategory | RemarkSeverity) => {
      if (kind === 'category') {
        setRemarkCategory(value as RemarkCategory);
      } else {
        setRemarkSeverity(value as RemarkSeverity);
      }
      const trigger = commandMenu?.triggerMatch ?? null;
      if (trigger) {
        const { nextText, nextCaret } = stripCommandTrigger(
          remarkDraft,
          trigger,
        );
        setRemarkDraft(nextText);
        window.requestAnimationFrame(() => {
          const el = remarkTextareaRef.current;
          if (el) {
            el.focus();
            el.setSelectionRange(nextCaret, nextCaret);
          }
        });
      } else {
        window.requestAnimationFrame(() => remarkTextareaRef.current?.focus());
      }
      setCommandMenu(null);
    },
    [commandMenu?.triggerMatch, remarkDraft],
  );

  const commitEdit = async () => {
    const trimmed = editDraft.trim();
    const nextEditedText =
      trimmed.length === 0 || trimmed === segment.originalText.trim()
        ? null
        : trimmed;
    await onSaveEdit(nextEditedText);
  };

  const submitInlineRemark = async () => {
    const content = remarkDraft.trim();
    if (!content || submittingRemark) return;
    setSubmittingRemark(true);
    try {
      await onCreateRemark({
        content,
        category: remarkCategory,
        severity: remarkSeverity,
      });
      setRemarkDraft('');
      setCommandMenu(null);
    } finally {
      setSubmittingRemark(false);
    }
  };

  const handleRemarkKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (isComposingRef.current || event.nativeEvent.isComposing) return;

    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      setCommandMenu(null);
      void submitInlineRemark();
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
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const picked = options[commandMenu.activeIndex];
        if (picked) applyCommandSelection(commandMenu.kind, picked.value);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setCommandMenu(null);
        return;
      }
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onToggleRemarkComposer();
    }
  };

  const hasDiff =
    segment.editedText !== null && segment.editedText !== segment.originalText;
  const frameNo =
    fps != null && fps > 0
      ? (segment.startFrame ?? msToVideoFrame(segment.startMs, fps))
      : null;

  return (
    <div
      ref={registerRef}
      className={`rounded-[7px] border p-2.5 flex flex-col gap-1.5 transition-colors ${
        isFocused
          ? 'border-[#f5f5f5] bg-[#1a1a1a]'
          : isActive
            ? 'border-[#666666] bg-[#191919]'
            : segment.approved
              ? 'border-[#26382e] bg-[#121614]'
              : 'border-[#2a2a2a] bg-[#101010] hover:border-[#444444]'
      } ${segment.approved ? 'border-l-2 border-l-[#16884c]' : ''}`}
    >
      {/* Row Top: Timecode + Frame + Speaker + Remark Count + Approve */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={() => onSeek(segment.startMs)}
            title={`跳转到 ${formatVideoTimeMs(segment.startMs)}`}
            className={`ars-font-dot text-[10px] px-1.5 py-[1px] rounded-[3px] border transition-colors ${
              isActive
                ? 'bg-[#000000] border-[#f5f5f5] text-[#ffffff]'
                : 'bg-[#1c1c1c] border-[#333333] text-[#aaaaaa] hover:text-[#ffffff] hover:border-[#555555]'
            }`}
          >
            {formatVideoTimeMs(segment.startMs)}
          </button>
          {frameNo != null && (
            <span className="ars-font-dot text-[10px] text-[#666666]">
              F{frameNo}
            </span>
          )}
          {segment.speaker && (
            <span className="text-[10px] px-1.5 py-[1px] rounded-[3px] bg-[#252525] border border-[#333333] text-[#cccccc] truncate max-w-[80px]">
              {segment.speaker}
            </span>
          )}
          {segmentRemarks.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const target =
                  segmentRemarks.find((r) => r.id === selectedRemarkId) ??
                  segmentRemarks[0];
                if (target) onSelectRemark(target);
              }}
              title={`查看本句的 ${segmentRemarks.length} 条批注`}
              className="text-[10px] px-1.5 py-[1px] rounded-[8px] bg-[#2a2417] border border-[#7a6331] text-[#efd08e] hover:border-[#e2b969]"
            >
              批注 {segmentRemarks.length}
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => void onToggleApprove()}
          title={segment.approved ? '已批准（点击取消）' : '点击批准本句'}
          aria-label={segment.approved ? '取消批准' : '批准本句'}
          className={`inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[3px] border text-[10px] transition-colors shrink-0 ${
            segment.approved
              ? 'bg-[#14271d] border-[#16884c] text-[#6cc794]'
              : 'bg-[#161616] border-[#333333] text-[#777777] hover:text-[#f5f5f5] hover:border-[#555555]'
          }`}
        >
          {isBusy ? (
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
          ) : (
            <Check className="w-2.5 h-2.5" />
          )}
          <span>{segment.approved ? '已批' : '批准'}</span>
        </button>
      </div>

      {/* Inline AI Marker Pills */}
      {segmentMarkers.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {segmentMarkers.map((marker) => {
            const meta = VIDEO_MARKER_META[marker.kind];
            return (
              <button
                key={marker.id}
                type="button"
                onClick={() => onSeek(marker.timeMs)}
                onDoubleClick={() => onAnnotateFromMarker(marker)}
                title={`${meta.label} · ${marker.label}${marker.summary ? `：${marker.summary}` : ''}（单击${frameNo != null ? '跳帧' : '跳转'}，双击转批注）`}
                className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-[3px] border text-[10px] max-w-full transition-opacity hover:opacity-90 ${meta.pillClass}`}
              >
                <span className="shrink-0 font-semibold">{meta.shortLabel}</span>
                <span className="truncate">{marker.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Text Body OR Inline Editor */}
      {isEditing ? (
        <div className="flex flex-col gap-1.5">
          <textarea
            rows={3}
            autoFocus
            value={editDraft}
            onChange={(event) => setEditDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                void commitEdit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onCancelEdit();
              }
            }}
            className="w-full px-2 py-1.5 rounded-[4px] bg-[#252525] border border-[#f5f5f5] text-[12px] leading-[1.5] text-[#f5f5f5] focus:outline-none resize-none"
          />
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] text-[#777777]">⌘↵ 保存 · Esc 取消</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onCancelEdit}
                className="ars-action-link !text-[10px] !py-[2px] !px-2"
              >
                取消
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void commitEdit()}
                className="inline-flex items-center gap-1 px-2 py-[2px] rounded-[3px] bg-[#000000] border border-[#f5f5f5] text-[10px] font-semibold text-[#ffffff] hover:bg-[#252525]"
              >
                保存改字
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDoubleClick={onStartEdit}
          title="双击行内修改字幕文案"
          className="cursor-text space-y-1"
        >
          {hasDiff ? (
            <>
              <p className="text-[11px] leading-[1.45] text-[#777777] line-through break-words">
                {segment.originalText}
              </p>
              <p className="text-[12px] leading-[1.5] text-[#6cc794] break-words">
                {segment.editedText}
              </p>
            </>
          ) : (
            <p className="text-[12px] leading-[1.55] text-[#e7e6e8] break-words">
              {segment.originalText}
            </p>
          )}
        </div>
      )}

      {/* Segment Actions */}
      {!isEditing && (
        <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#1e1e1e]">
          {hasDiff && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onSaveEdit(null)}
              className="ars-action-link !text-[10px] !py-[2px] !px-1.5"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>撤销改字</span>
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            onClick={onStartEdit}
            className="ars-action-link !text-[10px] !py-[2px] !px-1.5"
          >
            <Edit3 className="w-2.5 h-2.5" />
            <span>改字</span>
          </button>
          <button
            type="button"
            onClick={onToggleRemarkComposer}
            className={`ars-action-link !text-[10px] !py-[2px] !px-1.5 ${
              isRemarking ? '!border-[#f5f5f5] !text-[#ffffff]' : ''
            }`}
          >
            <MessageSquarePlus className="w-2.5 h-2.5" />
            <span>批注</span>
          </button>
        </div>
      )}

      {/* Compact Inline Transcript Remark Composer (c/p shortcuts) */}
      {isRemarking && (
        <div className="relative mt-1 rounded-[6px] border border-[#555555] bg-[#191919] p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-[#888888]">
            <span>新建文稿批注（c 分类 · p 优先级）</span>
            <button
              type="button"
              onClick={onToggleRemarkComposer}
              aria-label="关闭文稿批注"
              className="text-[#777777] hover:text-[#f5f5f5]"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <textarea
            ref={remarkTextareaRef}
            rows={2}
            value={remarkDraft}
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
              const val = event.target.value;
              setRemarkDraft(val);
              syncCommandTrigger(
                val,
                event.currentTarget.selectionStart ?? val.length,
              );
            }}
            onKeyDown={handleRemarkKeyDown}
            placeholder="输入对这句口播/字幕的修改意见…"
            className="w-full px-2 py-1.5 rounded-[4px] bg-[#252525] border border-[#444444] focus:border-[#f5f5f5] text-[12px] leading-[1.45] text-[#f5f5f5] placeholder:text-[#777777] focus:outline-none resize-none"
          />

          {commandMenu && (
            <div
              role="listbox"
              className="rounded-[5px] border border-[#555555] bg-[#111111] p-1 space-y-0.5"
            >
              {(commandMenu.kind === 'category'
                ? CATEGORY_OPTIONS
                : SEVERITY_OPTIONS
              ).map((opt, idx) => (
                <button
                  key={opt.value}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    applyCommandSelection(commandMenu.kind, opt.value)
                  }
                  className={`w-full px-2 py-1 rounded-[3px] text-left text-[11px] flex items-center justify-between ${
                    idx === commandMenu.activeIndex
                      ? 'bg-[#252525] text-[#ffffff]'
                      : 'text-[#cccccc] hover:bg-[#1e1e1e]'
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setCommandMenu((prev) =>
                    prev?.kind === 'category'
                      ? null
                      : { kind: 'category', triggerMatch: null, activeIndex: 0 },
                  )
                }
                className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-[3px] bg-[#111111] border border-[#333333] text-[10px] text-[#f5f5f5]"
              >
                <span className="font-mono text-[#777777]">c</span>
                <span>{CATEGORY_LABEL[remarkCategory]}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setCommandMenu((prev) =>
                    prev?.kind === 'severity'
                      ? null
                      : { kind: 'severity', triggerMatch: null, activeIndex: 0 },
                  )
                }
                className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-[3px] bg-[#111111] border text-[10px] ${
                  remarkSeverity === 'blocker'
                    ? 'border-[#b85c5c] text-[#f3b2b2]'
                    : 'border-[#333333] text-[#f5f5f5]'
                }`}
              >
                <span className="font-mono text-[#777777]">p</span>
                <span>{SEVERITY_META[remarkSeverity].label}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={submittingRemark || !remarkDraft.trim()}
              onClick={() => void submitInlineRemark()}
              className="inline-flex items-center gap-1 px-2 py-[3px] rounded-[3px] bg-[#000000] hover:bg-[#252525] border border-[#f5f5f5] text-[10px] font-semibold text-[#ffffff] disabled:opacity-45"
            >
              {submittingRemark && (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              )}
              <span>提交</span>
              <kbd className="ars-btn-kbd">⌘↵</kbd>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Paperclip, X } from 'lucide-react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ATTACHMENTS_PER_REMARK,
} from '@ars/core/types';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  filesToDraftAttachments,
} from '../../lib/files';
import type { DraftImageAttachment } from '../../types/workbench';

export interface ImageUploaderProps {
  items: DraftImageAttachment[];
  onChange: (next: DraftImageAttachment[]) => void;
  onError?: (message: string) => void;
  maxFiles?: number;
  size?: 'sm' | 'md';
  enableGlobalPaste?: boolean;
  label?: string;
}

export function ImageUploader({
  items,
  onChange,
  onError,
  maxFiles = MAX_ATTACHMENTS_PER_REMARK,
  size = 'sm',
  enableGlobalPaste = false,
  label = '参考图',
}: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const appendFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const remaining = Math.max(0, maxFiles - itemsRef.current.length);
      if (remaining === 0) {
        onError?.(`最多只能附加 ${maxFiles} 张参考图`);
        return;
      }
      try {
        const { accepted, rejected } = await filesToDraftAttachments(
          files,
          remaining,
        );
        if (rejected.length > 0) {
          onError?.(`部分文件未添加：${rejected.join('、')}`);
        }
        if (accepted.length > 0) {
          onChange([...itemsRef.current, ...accepted]);
        }
      } catch (err) {
        onError?.(err instanceof Error ? err.message : '图片解析失败');
      }
    },
    [maxFiles, onChange, onError],
  );

  useEffect(() => {
    if (!enableGlobalPaste) return;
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
  }, [enableGlobalPaste, appendFiles]);

  const removeItem = (id: string) => {
    onChange(items.filter((item) => item.id !== id));
  };

  const thumbSize = size === 'sm' ? 'w-7 h-7' : 'w-11 h-11';

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const files = extractImageFilesFromDataTransfer(event.dataTransfer);
        void appendFiles(files);
      }}
      onPaste={(event) => {
        const files = extractImageFilesFromClipboard(event.clipboardData);
        if (files.length > 0) {
          event.preventDefault();
          void appendFiles(files);
        }
      }}
      title="支持 ⌘V 粘贴或拖入参考图"
      className={`rounded-[4px] border border-dashed px-2 py-1.5 transition-colors ${
        dragging
          ? 'border-[#f5f5f5] bg-[#252525]'
          : 'border-[#555555] bg-[#252525] hover:border-[#888888]'
      }`}
    >
      <input
        ref={inputRef}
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

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-[#f5f5f5]">
            <Paperclip className="w-3 h-3 text-[#888888] shrink-0" />
            <span className="truncate">
              {label} ({items.length}/{maxFiles})
            </span>
          </div>
          <div className="text-[10px] text-[#777777] mt-0.5">
            支持 ⌘V 粘贴 / 拖入参考图
          </div>
        </div>
        {items.length < maxFiles && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[#050505] hover:bg-[#111111] border border-[#555555] text-[11px] text-[#f5f5f5] transition-colors shrink-0"
          >
            <ImagePlus className="w-3 h-3" />
            <span>选择</span>
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="inline-flex items-center gap-1.5 pr-1 py-0.5 pl-0.5 rounded-[3px] bg-[#111111] border border-[#333333] max-w-full"
            >
              <img
                src={item.dataUrl}
                alt={item.filename}
                className={`${thumbSize} rounded-[2px] object-cover border border-[#222222] shrink-0`}
              />
              <span className="text-[10px] text-[#888888] max-w-[100px] truncate">
                {item.filename}
              </span>
              <button
                type="button"
                onClick={() => removeItem(item.id)}
                aria-label={`移除 ${item.filename}`}
                title="移除参考图"
                className="p-0.5 rounded-[2px] text-[#888888] hover:text-[#f3b2b2] transition-colors shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

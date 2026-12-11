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

  const thumbSize = size === 'sm' ? 'w-12 h-12' : 'w-16 h-16';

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
      className={`rounded-lg border border-dashed transition-colors p-2 ${
        dragging
          ? 'border-indigo-400 bg-indigo-500/10'
          : 'border-white/15 bg-black/25 hover:border-white/25'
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

      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <Paperclip className="w-3 h-3 text-zinc-500" />
          <span>
            {label} ({items.length}/{maxFiles}) · 支持 ⌘V 粘贴或拖拽
          </span>
        </span>
        {items.length < maxFiles && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/8 hover:bg-white/15 text-zinc-200 transition-colors"
          >
            <ImagePlus className="w-3 h-3" />
            <span>选择图片</span>
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {items.map((item) => (
            <div
              key={item.id}
              className={`relative group ${thumbSize} rounded-md overflow-hidden border border-white/15 bg-zinc-900`}
            >
              <img
                src={item.dataUrl}
                alt={item.filename}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() => removeItem(item.id)}
                aria-label={`移除 ${item.filename}`}
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/80 text-zinc-200 hover:bg-rose-600 flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

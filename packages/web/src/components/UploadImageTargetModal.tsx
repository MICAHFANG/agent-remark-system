import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, ImagePlus, Loader2, Upload } from 'lucide-react';
import { ALLOWED_IMAGE_MIME_TYPES } from '@ars/core/types';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  isAllowedImageFile,
} from '../lib/files';
import { Modal } from './ui/Modal';

export interface UploadImageTargetModalProps {
  open: boolean;
  onClose: () => void;
  onUploadFile: (file: File, title?: string) => Promise<void>;
}

export function UploadImageTargetModal({
  open,
  onClose,
  onUploadFile,
}: UploadImageTargetModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitFile = async (file: File) => {
    if (!isAllowedImageFile(file)) {
      setError('仅支持 PNG / JPEG / WebP / GIF / SVG 格式图片');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onUploadFile(file, title.trim() || undefined);
      setTitle('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传图片失败');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handlePaste = (event: ClipboardEvent) => {
      const files = extractImageFilesFromClipboard(event.clipboardData);
      const first = files[0];
      if (first) {
        event.preventDefault();
        void submitFile(first);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="sm"
      title="上传或粘贴设计图"
      subtitle="创建新的静态设计图画布，支持百分比坐标点选与框选批注。"
    >
      <div className="space-y-3">
        <div>
          <label className="block text-[11px] font-medium text-[#888888] mb-1.5">
            画布名称（可选，默认使用文件名）
          </label>
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：首页视觉稿 v2"
            disabled={busy}
            className="w-full px-2.5 py-2 rounded-[4px] bg-[#252525] border border-[#555555] text-[12px] text-[#f5f5f5] placeholder:text-[#777777] focus:outline-none focus:border-[#f5f5f5] transition-colors"
          />
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={ALLOWED_IMAGE_MIME_TYPES.join(',')}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void submitFile(file);
            event.target.value = '';
          }}
        />

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const first = extractImageFilesFromDataTransfer(event.dataTransfer)[0];
            if (first) void submitFile(first);
          }}
          onClick={() => !busy && inputRef.current?.click()}
          className={`rounded-[8px] border border-dashed p-6 text-center cursor-pointer transition-colors ${
            dragging
              ? 'border-[#f5f5f5] bg-[#252525]'
              : 'border-[#555555] bg-[#101010] hover:border-[#888888] hover:bg-[#252525]/60'
          }`}
        >
          {busy ? (
            <div className="flex flex-col items-center gap-2 text-[#f5f5f5]">
              <Loader2 className="w-5 h-5 animate-spin text-[#f5f5f5]" />
              <span className="text-[12px]">正在上传并解析尺寸...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-10 h-10 rounded-[8px] bg-[#252525] border border-[#333333] flex items-center justify-center text-[#f5f5f5]">
                <Upload className="w-[18px] h-[18px]" strokeWidth={1.75} />
              </div>
              <p className="text-[12px] font-medium text-[#f5f5f5]">
                点击选择文件、拖拽图片到此处，或直接按 ⌘V 粘贴截图
              </p>
              <div className="flex items-center gap-3 text-[11px] text-[#777777]">
                <span className="inline-flex items-center gap-1">
                  <ImagePlus className="w-3 h-3" /> PNG / JPG / WebP / GIF / SVG
                </span>
                <span className="inline-flex items-center gap-1">
                  <ClipboardPaste className="w-3 h-3" /> ⌘V 剪贴板直传
                </span>
              </div>
            </div>
          )}
        </div>

        {error && (
          <p className="text-[12px] text-[#f3b2b2] bg-[#101010] border border-[#b85c5c] rounded-[4px] px-3 py-2">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

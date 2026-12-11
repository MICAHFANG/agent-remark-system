import { ExternalLink } from 'lucide-react';
import type { LightboxImage } from '../types/workbench';
import { Modal } from './ui/Modal';

export interface LightboxModalProps {
  image: LightboxImage | null;
  onClose: () => void;
}

export function LightboxModal({ image, onClose }: LightboxModalProps) {
  return (
    <Modal
      open={Boolean(image)}
      onClose={onClose}
      size="xl"
      title={image?.title ?? '参考图预览'}
      footer={
        image ? (
          <a
            href={image.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-zinc-100 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>新标签打开原图</span>
          </a>
        ) : null
      }
    >
      {image && (
        <div className="flex items-center justify-center bg-black/50 rounded-lg p-2 min-h-[240px]">
          <img
            src={image.url}
            alt={image.title}
            className="max-w-full max-h-[70vh] object-contain rounded"
          />
        </div>
      )}
    </Modal>
  );
}

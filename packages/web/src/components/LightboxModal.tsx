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
          <>
            <button
              type="button"
              onClick={onClose}
              className="ars-btn-secondary"
            >
              关闭
            </button>
            <a
              href={image.url}
              target="_blank"
              rel="noreferrer"
              className="ars-btn-primary"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>在新窗口打开原图</span>
            </a>
          </>
        ) : null
      }
    >
      {image && (
        <div className="flex items-center justify-center bg-[#000000] border border-[#333333] rounded-[6px] p-2 min-h-[240px]">
          <img
            src={image.url}
            alt={image.title}
            className="max-w-full max-h-[70vh] object-contain rounded-[3px]"
          />
        </div>
      )}
    </Modal>
  );
}

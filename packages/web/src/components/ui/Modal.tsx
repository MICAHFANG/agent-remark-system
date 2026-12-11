import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  size?: ModalSize;
  children: ReactNode;
  footer?: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-[440px]',
  md: 'max-w-[480px]',
  lg: 'max-w-2xl',
  xl: 'max-w-5xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${SIZE_CLASSES[size]} rounded-[10px] border border-[#555555] bg-[#111111] overflow-hidden flex flex-col max-h-[90vh] ars-popover-in`}
      >
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 px-[18px] py-[14px] border-b border-[#222222] bg-[#111111]">
            <div className="min-w-0">
              {title && (
                <h2 className="text-[15px] font-bold text-[#f5f5f5] truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-[12px] text-[#888888] mt-1 leading-relaxed">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              title="关闭"
              className="ars-icon-btn shrink-0"
            >
              <X className="w-[15px] h-[15px]" strokeWidth={1.75} />
            </button>
          </div>
        )}

        <div className="p-[18px] overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-[18px] py-3 border-t border-[#222222] bg-[#111111] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

import { X } from 'lucide-react';
import type { ToastItem } from '../../types/workbench';

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const STYLE_MAP: Record<
  ToastItem['variant'],
  { wrapper: string; dot: string }
> = {
  info: {
    wrapper: 'bg-[#000000] border-[#555555] text-[#f5f5f5]',
    dot: 'bg-[#888888]',
  },
  success: {
    wrapper: 'bg-[#000000] border-[#f5f5f5] text-[#ffffff]',
    dot: 'bg-[#16884c]',
  },
  error: {
    wrapper: 'bg-[#000000] border-[#b85c5c] text-[#f3b2b2]',
    dot: 'bg-[#b85c5c]',
  },
};

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[22px] left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 max-w-[90vw] pointer-events-none"
    >
      {toasts.map((toast) => {
        const meta = STYLE_MAP[toast.variant];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2.5 px-4 py-[9px] rounded-[4px] border text-[12px] font-medium max-w-[480px] ars-popover-in ${meta.wrapper}`}
          >
            <span
              aria-hidden="true"
              className={`w-[7px] h-[7px] rounded-full shrink-0 ${meta.dot}`}
            />
            <p className="flex-1 leading-[1.45] break-words">{toast.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-0.5 rounded-[3px] text-[#888888] hover:text-[#ffffff] transition-colors shrink-0"
              aria-label="关闭通知"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

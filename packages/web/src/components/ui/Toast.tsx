import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../../types/workbench';

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const STYLE_MAP: Record<
  ToastItem['variant'],
  { wrapper: string; icon: typeof Info }
> = {
  info: {
    wrapper: 'bg-[#181C26] border-white/15 text-zinc-200',
    icon: Info,
  },
  success: {
    wrapper: 'bg-emerald-950/95 border-emerald-500/35 text-emerald-100',
    icon: CheckCircle2,
  },
  error: {
    wrapper: 'bg-rose-950/95 border-rose-500/40 text-rose-100',
    icon: AlertCircle,
  },
};

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const meta = STYLE_MAP[toast.variant];
        const Icon = meta.icon;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-3 py-2.5 rounded-lg border shadow-xl shadow-black/50 text-xs ${meta.wrapper}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="flex-1 leading-relaxed break-words">{toast.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-0.5 rounded hover:bg-white/10 text-current/70 hover:text-current transition-colors"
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

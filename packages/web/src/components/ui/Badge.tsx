import type { ReactNode } from 'react';

export type BadgeVariant =
  | 'neutral'
  | 'open'
  | 'in_progress'
  | 'resolved'
  | 'dismissed'
  | 'blocker'
  | 'normal'
  | 'nit'
  | 'accent'
  | 'code';

export type BadgeSize = 'xs' | 'sm' | 'md';

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  size?: BadgeSize;
  dot?: boolean;
  icon?: ReactNode;
  className?: string;
  title?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-zinc-800/80 text-zinc-300 border-zinc-700/70',
  open: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  in_progress: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  dismissed: 'bg-zinc-800/60 text-zinc-400 border-zinc-700/50',
  blocker: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  normal: 'bg-zinc-800/80 text-zinc-300 border-zinc-700/70',
  nit: 'bg-zinc-800/50 text-zinc-400 border-zinc-700/50',
  accent: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  code: 'bg-zinc-900 text-zinc-300 border-zinc-700/80 font-mono',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-zinc-400',
  open: 'bg-amber-400',
  in_progress: 'bg-sky-400',
  resolved: 'bg-emerald-400',
  dismissed: 'bg-zinc-500',
  blocker: 'bg-rose-400',
  normal: 'bg-zinc-400',
  nit: 'bg-zinc-500',
  accent: 'bg-indigo-400',
  code: 'bg-indigo-400',
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: 'text-[10px] leading-none px-1.5 py-0.5 gap-1 rounded',
  sm: 'text-[11px] leading-none px-2 py-1 gap-1.5 rounded-md',
  md: 'text-xs leading-none px-2.5 py-1.5 gap-1.5 rounded-md',
};

export function Badge({
  children,
  variant = 'neutral',
  size = 'sm',
  dot = false,
  icon,
  className = '',
  title,
}: BadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center font-medium border whitespace-nowrap select-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASSES[variant]}`}
        />
      )}
      {icon && <span className="shrink-0 flex items-center">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}

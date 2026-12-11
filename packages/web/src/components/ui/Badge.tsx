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
  neutral: 'bg-[#252525] text-[#f5f5f5] border-[#333333]',
  open: 'bg-[#252525] text-[#f5f5f5] border-[#555555]',
  in_progress: 'bg-[#252525] text-[#f5f5f5] border-[#444444]',
  resolved: 'bg-[#252525] text-[#6cc794] border-[#16884c]/70',
  dismissed: 'bg-[#111111] text-[#888888] border-[#333333]',
  blocker: 'bg-[#252525] text-[#f3b2b2] border-[#b85c5c]',
  normal: 'bg-[#252525] text-[#f5f5f5] border-[#555555]',
  nit: 'bg-[#252525] text-[#888888] border-[#333333]',
  accent: 'bg-[#000000] text-[#ffffff] border-[#f5f5f5]',
  code: 'bg-[#252525] text-[#f5f5f5] border-[#333333] ars-font-dot',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-[#888888]',
  open: 'bg-[#f5f5f5]',
  in_progress: 'bg-[#888888]',
  resolved: 'bg-[#16884c]',
  dismissed: 'bg-[#777777]',
  blocker: 'bg-[#b85c5c]',
  normal: 'bg-[#f5f5f5]',
  nit: 'bg-[#777777]',
  accent: 'bg-[#ffffff]',
  code: 'bg-[#888888]',
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: 'text-[10px] leading-[1.2] px-1.5 py-[2px] gap-1 rounded-[3px]',
  sm: 'text-[11px] leading-[1.2] px-2 py-1 gap-1.5 rounded-[4px]',
  md: 'text-[12px] leading-[1.2] px-2.5 py-1.5 gap-1.5 rounded-[4px]',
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

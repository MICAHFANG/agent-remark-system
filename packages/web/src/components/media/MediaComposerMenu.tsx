import { Check } from 'lucide-react';
import type { RemarkCategory, RemarkSeverity } from '@ars/core/types';
import type { ComposerCommandKind } from '../../lib/composer-utils';
import { CATEGORY_OPTIONS, SEVERITY_OPTIONS } from '../../lib/labels';

export type MediaCommandSelection =
  | { kind: 'category'; value: RemarkCategory }
  | { kind: 'severity'; value: RemarkSeverity };

export interface MediaComposerMenuProps {
  kind: ComposerCommandKind;
  activeIndex: number;
  selectedCategory: RemarkCategory;
  selectedSeverity: RemarkSeverity;
  openUpward: boolean;
  onHoverIndex: (index: number) => void;
  onSelect: (selection: MediaCommandSelection) => void;
}

export function MediaComposerMenu({
  kind,
  activeIndex,
  selectedCategory,
  selectedSeverity,
  openUpward,
  onHoverIndex,
  onSelect,
}: MediaComposerMenuProps) {
  return (
    <div
      role="listbox"
      aria-label={kind === 'category' ? '选择分类' : '选择优先级'}
      className={`absolute left-0 right-0 z-50 rounded-[6px] border border-[#555555] bg-[#111111] p-1 shadow-[0_12px_28px_rgba(0,0,0,0.75)] ${
        openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`}
    >
      <div className="px-2 py-1 flex items-center justify-between text-[10px] text-[#777777] border-b border-[#222222] mb-1">
        <span>{kind === 'category' ? '选择批注分类' : '选择优先级'}</span>
        <span className="ars-font-dot">↑↓ 选择 · ↵ 确认</span>
      </div>

      {kind === 'category'
        ? CATEGORY_OPTIONS.map((opt, idx) => {
            const isActive = idx === activeIndex;
            const isSelected = selectedCategory === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() =>
                  onSelect({ kind: 'category', value: opt.value })
                }
                className={`w-full px-2 py-1.5 rounded-[4px] flex items-center justify-between text-[12px] text-left transition-colors ${
                  isActive
                    ? 'bg-[#252525] text-[#ffffff]'
                    : 'text-[#f5f5f5] hover:bg-[#1a1a1a]'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-[#16884c]" />
                )}
              </button>
            );
          })
        : SEVERITY_OPTIONS.map((opt, idx) => {
            const isActive = idx === activeIndex;
            const isSelected = selectedSeverity === opt.value;
            const isBlocker = opt.value === 'blocker';
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() =>
                  onSelect({ kind: 'severity', value: opt.value })
                }
                className={`w-full px-2 py-1.5 rounded-[4px] flex items-center justify-between text-[12px] text-left transition-colors ${
                  isActive
                    ? 'bg-[#252525] text-[#ffffff]'
                    : 'text-[#f5f5f5] hover:bg-[#1a1a1a]'
                }`}
              >
                <span
                  className={`flex items-center gap-1.5 ${
                    isBlocker ? 'text-[#f3b2b2]' : ''
                  }`}
                >
                  {isBlocker && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#b85c5c]" />
                  )}
                  <span>{opt.label}</span>
                </span>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-[#16884c]" />
                )}
              </button>
            );
          })}
    </div>
  );
}

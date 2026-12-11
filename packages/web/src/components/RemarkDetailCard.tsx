import { useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  canTransitionRemarkStatus,
  type RemarkStatus,
  type RemarkWithRelations,
} from '@ars/core/types';
import { getAttachmentFileUrl } from '../lib/api';
import {
  CATEGORY_LABEL,
  formatAnchorSummary,
  SEVERITY_META,
  STATUS_META,
} from '../lib/labels';
import type { LightboxImage } from '../types/workbench';
import { Badge } from './ui/Badge';

export interface RemarkDetailCardProps {
  remark: RemarkWithRelations;
  variant?: 'sidebar' | 'popover';
  selected?: boolean;
  busy?: boolean;
  onSelect?: (remark: RemarkWithRelations) => void;
  onTransitionStatus: (remark: RemarkWithRelations, nextStatus: RemarkStatus) => void;
  onDelete: (remark: RemarkWithRelations) => void;
  onOpenLightbox: (image: LightboxImage) => void;
}

const LONG_TEXT_THRESHOLD = 140;

export function RemarkDetailCard({
  remark,
  variant = 'sidebar',
  selected = false,
  busy = false,
  onSelect,
  onTransitionStatus,
  onDelete,
  onOpenLightbox,
}: RemarkDetailCardProps) {
  const [expanded, setExpanded] = useState(false);

  const statusMeta = STATUS_META[remark.status];
  const severityMeta = SEVERITY_META[remark.severity];
  const anchorSummary = formatAnchorSummary(remark.anchor);
  const trimmedContent = remark.content.trim();
  const isLongText = trimmedContent.length > LONG_TEXT_THRESHOLD;

  const isSidebar = variant === 'sidebar';

  return (
    <article
      onClick={() => onSelect?.(remark)}
      className={`group rounded-xl border transition-all ${
        isSidebar ? 'p-3' : 'p-3.5 shadow-2xl shadow-black/60'
      } ${onSelect ? 'cursor-pointer' : ''} ${
        selected
          ? 'border-indigo-500/70 bg-indigo-500/[0.08] ring-1 ring-indigo-500/30'
          : 'border-white/10 bg-[#151822] hover:border-white/20 hover:bg-[#181C28]'
      }`}
    >
      {/* Header: #seqNo + status + category + severity */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <Badge variant="code" size="xs">
            #{remark.seqNo}
          </Badge>
          <Badge variant={statusMeta.badgeVariant} size="xs" dot>
            {statusMeta.label}
          </Badge>
          <Badge variant="neutral" size="xs">
            {CATEGORY_LABEL[remark.category]}
          </Badge>
          {remark.severity !== 'normal' && (
            <Badge variant={severityMeta.badgeVariant} size="xs">
              {severityMeta.label}
            </Badge>
          )}
        </div>
        <span className="text-[10px] font-mono text-zinc-500 shrink-0">
          {new Date(remark.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
      </div>

      {/* Route / target + anchor excerpt */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span
          title={remark.routeOrRef}
          className="inline-flex items-center max-w-full px-1.5 py-0.5 rounded bg-black/40 border border-white/8 font-mono text-zinc-300 truncate"
        >
          {remark.target?.kind === 'image' ? '🖼 ' : ''}
          {remark.routeOrRef}
        </span>
        <span
          title={anchorSummary}
          className="font-mono text-zinc-400 truncate max-w-full"
        >
          {anchorSummary}
        </span>
      </div>

      {/* Remark text (supports empty text for image-only remarks + overflow toggle) */}
      <div className="mt-2">
        {trimmedContent ? (
          <div>
            <p
              className={`text-xs leading-relaxed text-zinc-100 whitespace-pre-wrap break-words ${
                isLongText && !expanded ? 'line-clamp-3' : ''
              }`}
            >
              {trimmedContent}
            </p>
            {isLongText && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setExpanded((prev) => !prev);
                }}
                className="mt-1 inline-flex items-center gap-0.5 text-[11px] text-indigo-400 hover:text-indigo-300"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    <span>收起</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>展开全文</span>
                  </>
                )}
              </button>
            )}
          </div>
        ) : (
          <p className="text-[11px] italic text-zinc-500 flex items-center gap-1">
            <ImageIcon className="w-3 h-3" />
            <span>纯图批注（无文字说明）</span>
          </p>
        )}
      </div>

      {/* Reference attachments */}
      {remark.attachments.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {remark.attachments.map((att) => {
            const url = getAttachmentFileUrl(att.filename);
            return (
              <button
                key={att.id}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenLightbox({
                    url,
                    title: `#${remark.seqNo} · ${att.filename}`,
                  });
                }}
                title="点击放大查看参考图"
                className="relative w-14 h-14 rounded-md overflow-hidden border border-white/15 bg-black/50 hover:border-indigo-400 transition-colors shrink-0"
              >
                <img
                  src={url}
                  alt={att.filename}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Agent reply resolution banner */}
      {remark.agentReply && (
        <div className="mt-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-100">
          <div className="flex items-center gap-1.5 font-medium text-emerald-300 mb-0.5">
            <Bot className="w-3.5 h-3.5 shrink-0" />
            <span>Agent 修复说明</span>
          </div>
          <p className="leading-relaxed whitespace-pre-wrap break-words text-emerald-100/90">
            {remark.agentReply}
          </p>
        </div>
      )}

      {/* Actions */}
      <div
        className="mt-2.5 pt-2 border-t border-white/8 flex items-center justify-between gap-2"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-1.5">
          {remark.status !== 'resolved' &&
            canTransitionRemarkStatus(remark.status, 'resolved') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onTransitionStatus(remark, 'resolved')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Check className="w-3 h-3" />
                )}
                <span>验收通过</span>
              </button>
            )}

          {remark.status === 'open' &&
            canTransitionRemarkStatus(remark.status, 'in_progress') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onTransitionStatus(remark, 'in_progress')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 border border-sky-500/25 disabled:opacity-50 transition-colors"
              >
                <Clock className="w-3 h-3" />
                <span>处理中</span>
              </button>
            )}

          {remark.status !== 'open' &&
            canTransitionRemarkStatus(remark.status, 'open') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onTransitionStatus(remark, 'open')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30 disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RotateCcw className="w-3 h-3" />
                )}
                <span>Reopen</span>
              </button>
            )}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => onDelete(remark)}
          aria-label={`删除批注 #${remark.seqNo}`}
          title="删除批注"
          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </article>
  );
}

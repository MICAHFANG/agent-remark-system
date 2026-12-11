import { useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  FileText,
  Image as ImageIcon,
  Loader2,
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
  formatAudioDurationDelta,
  formatVideoTimeMs,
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
  onTransitionStatus: (
    remark: RemarkWithRelations,
    nextStatus: RemarkStatus,
  ) => void;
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
  const isResolved = remark.status === 'resolved';
  const isAgentResolved = isResolved && Boolean(remark.agentReply?.trim());
  const anchor = remark.anchor;
  const isVideoFrameAnchor =
    anchor.kind === 'video-point' || anchor.kind === 'video-region';
  const isAudioPointAnchor = anchor.kind === 'audio-point';
  const isAudioRegionAnchor = anchor.kind === 'audio-region';
  const isTranscriptAnchor =
    anchor.kind === 'video-transcript' || anchor.kind === 'audio-transcript';

  const severityTagClass =
    remark.severity === 'blocker'
      ? 'prio-block'
      : remark.severity === 'nit'
        ? 'prio-minor'
        : 'prio-normal';

  const timeLabel = new Date(
    remark.resolvedAt ?? remark.updatedAt ?? remark.createdAt,
  ).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return (
    <article
      onClick={() => onSelect?.(remark)}
      className={`rounded-[8px] border bg-[#101010] p-3 flex flex-col gap-2 transition-colors ${
        variant === 'popover' ? 'border-[#555555]' : ''
      } ${onSelect ? 'cursor-pointer' : ''} ${
        selected
          ? 'border-[#f5f5f5]'
          : 'border-[#333333] hover:border-[#555555]'
      } ${isResolved ? 'opacity-[0.78]' : ''}`}
    >
      {/* Card Head: #seqNo + category tag + severity tag | status label */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="text-[12px] font-bold text-[#ffffff] bg-[#585757] px-1.5 py-[1px] rounded-[10px] leading-[1.3]">
            #{remark.seqNo}
          </span>
          <span className="ars-tag">{CATEGORY_LABEL[remark.category]}</span>
          <span className={`ars-tag ${severityTagClass}`}>
            {severityMeta.label}
          </span>
        </div>

        {isAgentResolved ? (
          <Badge
            variant="resolved"
            size="xs"
            icon={<CheckCircle2 className="w-3 h-3" />}
            className="shrink-0"
          >
            Agent 已改好
          </Badge>
        ) : (
          <span
            className={`text-[10px] shrink-0 ${
              isResolved ? 'text-[#6cc794]' : 'text-[#888888]'
            }`}
          >
            {statusMeta.label}
          </span>
        )}
      </div>

      {/* Route / Target + Selector Metadata */}
      {isVideoFrameAnchor ? (
        <div className="rounded-[5px] bg-[#161616] border border-[#2a2a2a] px-2 py-1.5 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="code"
              size="xs"
              icon={<Film className="w-2.5 h-2.5 text-[#888888]" />}
            >
              {formatVideoTimeMs(anchor.timeMs)}
            </Badge>
            {anchor.frame != null && (
              <Badge variant="code" size="xs" className="text-[#888888]">
                F{anchor.frame}
              </Badge>
            )}
            <span className="text-[10px] text-[#888888] ars-font-dot truncate">
              {anchor.kind === 'video-point'
                ? `(${anchor.xPct.toFixed(1)}%, ${anchor.yPct.toFixed(1)}%)`
                : `${anchor.wPct.toFixed(1)}%×${anchor.hPct.toFixed(1)}%`}
            </span>
          </div>
          {anchor.subtitleExcerpt && (
            <p className="text-[11px] text-[#888888] line-clamp-2 leading-[1.45]">
              「{anchor.subtitleExcerpt}」
            </p>
          )}
        </div>
      ) : isAudioPointAnchor ? (
        <div className="rounded-[5px] bg-[#161616] border border-[#2a2a2a] px-2 py-1.5 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="code"
              size="xs"
              icon={<AudioLines className="w-2.5 h-2.5 text-[#888888]" />}
            >
              {formatVideoTimeMs(anchor.timeMs)}
            </Badge>
            <span className="text-[10px] text-[#888888]">波形打点</span>
          </div>
          {anchor.subtitleExcerpt && (
            <p className="text-[11px] text-[#888888] line-clamp-2 leading-[1.45]">
              「{anchor.subtitleExcerpt}」
            </p>
          )}
        </div>
      ) : isAudioRegionAnchor ? (
        <div className="rounded-[5px] bg-[#161616] border border-[#2a2a2a] px-2 py-1.5 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="code"
              size="xs"
              icon={<AudioLines className="w-2.5 h-2.5 text-[#888888]" />}
            >
              {formatVideoTimeMs(anchor.startMs)}–{formatVideoTimeMs(anchor.endMs)}
            </Badge>
            <Badge variant="code" size="xs" className="text-[#6cc794]">
              {formatAudioDurationDelta(anchor.endMs - anchor.startMs)}
            </Badge>
            <span className="text-[10px] text-[#888888]">波形区间</span>
          </div>
          {anchor.subtitleExcerpt && (
            <p className="text-[11px] text-[#888888] line-clamp-2 leading-[1.45]">
              「{anchor.subtitleExcerpt}」
            </p>
          )}
        </div>
      ) : isTranscriptAnchor ? (
        <div className="rounded-[5px] bg-[#161616] border border-[#2a2a2a] px-2 py-1.5 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="code"
              size="xs"
              icon={<FileText className="w-2.5 h-2.5 text-[#888888]" />}
            >
              {formatVideoTimeMs(anchor.startMs)}–{formatVideoTimeMs(anchor.endMs)}
            </Badge>
            <span className="text-[10px] text-[#888888]">
              {anchor.kind === 'audio-transcript' ? '音频文稿' : '文稿批注'}
            </span>
          </div>
          {anchor.editedText && anchor.editedText !== anchor.originalText ? (
            <div className="text-[11px] leading-[1.45] space-y-0.5">
              <p className="text-[#777777] line-through line-clamp-2">
                {anchor.originalText}
              </p>
              <p className="text-[#6cc794] line-clamp-2">{anchor.editedText}</p>
            </div>
          ) : (
            <p className="text-[11px] text-[#aaaaaa] line-clamp-2 leading-[1.45]">
              「{anchor.selectedText || anchor.originalText}」
            </p>
          )}
        </div>
      ) : (
        <div
          title={`${remark.routeOrRef} · ${anchorSummary}`}
          className="text-[11px] text-[#777777] flex items-center gap-1.5 min-w-0"
        >
          <span className="truncate">
            {remark.routeOrRef} · {anchorSummary}
          </span>
        </div>
      )}

      {/* Body Text */}
      <div>
        {trimmedContent ? (
          <div>
            <p
              className={`text-[12px] leading-[1.55] text-[#f5f5f5] whitespace-pre-wrap break-words ${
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
                className="mt-1 inline-flex items-center gap-0.5 text-[11px] text-[#888888] hover:text-[#f5f5f5] transition-colors"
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
          <p className="text-[11px] italic text-[#777777] flex items-center gap-1">
            <ImageIcon className="w-3 h-3" />
            <span>纯图批注（无文字说明）</span>
          </p>
        )}
      </div>

      {/* Reference Attachments (Juice .note-attachment thumb chips) */}
      {remark.attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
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
                className="inline-flex items-center gap-[7px] px-[7px] py-1 bg-[#252525] border border-[#333333] hover:border-[#555555] rounded-[4px] max-w-full transition-colors"
              >
                <img
                  src={url}
                  alt={att.filename}
                  loading="lazy"
                  className="w-6 h-6 rounded-[2px] object-cover shrink-0 bg-[#111111]"
                />
                <span className="text-[11px] text-[#888888] truncate max-w-[180px]">
                  {att.filename}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Agent Repair Receipt (2px solid #16884c left accent) */}
      {remark.agentReply && (
        <div className="bg-[#18231d] border border-[#16884c]/40 border-l-2 border-l-[#16884c] rounded-r-[4px] px-2.5 py-2 text-[11px] leading-[1.5] text-[#f5f5f5]">
          <div className="flex items-center justify-between text-[10px] mb-0.5">
            <span className="inline-flex items-center gap-1 font-semibold text-[#6cc794]">
              <CheckCircle2 className="w-3 h-3" />
              <span>{isResolved ? 'Agent 已改好 · 修复说明' : 'Agent 修复回执'}</span>
            </span>
            <span className="text-[#888888] ars-font-dot">{timeLabel}</span>
          </div>
          <p className="whitespace-pre-wrap break-words text-[#e7e6e8]">
            {remark.agentReply}
          </p>
        </div>
      )}

      {/* Card Actions */}
      <div
        className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-[#222222]"
        onClick={(event) => event.stopPropagation()}
      >
        {remark.status === 'open' &&
          canTransitionRemarkStatus(remark.status, 'in_progress') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransitionStatus(remark, 'in_progress')}
              className="ars-action-link"
            >
              <span>处理中</span>
            </button>
          )}

        {remark.status !== 'resolved' &&
          canTransitionRemarkStatus(remark.status, 'resolved') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransitionStatus(remark, 'resolved')}
              className="ars-action-link"
            >
              {busy && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>标记已解决</span>
            </button>
          )}

        {remark.status !== 'open' &&
          canTransitionRemarkStatus(remark.status, 'open') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransitionStatus(remark, 'open')}
              className="ars-action-link"
            >
              {busy && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>重新打开</span>
            </button>
          )}

        <button
          type="button"
          disabled={busy}
          onClick={() => onDelete(remark)}
          aria-label={`删除批注 #${remark.seqNo}`}
          className="ars-action-link danger"
        >
          删除
        </button>
      </div>
    </article>
  );
}

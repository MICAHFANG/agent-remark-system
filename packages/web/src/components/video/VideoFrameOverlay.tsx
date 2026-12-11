import { MessageSquarePlus, Sparkles, X } from 'lucide-react';
import type {
  RemarkWithRelations,
  VideoMarkerRecord,
} from '@ars/core/types';
import { formatVideoTimeMs, VIDEO_MARKER_META } from '../../lib/labels';
import type { VideoDraftAnchor } from '../../types/workbench';
import type {
  RenderedVideoRect,
  VideoDragRegionState,
} from './video-utils';

export interface VideoFrameOverlayProps {
  rect: RenderedVideoRect;
  dragRegion: VideoDragRegionState | null;
  draftAnchor: VideoDraftAnchor | null;
  remarks: RemarkWithRelations[];
  markers: VideoMarkerRecord[];
  selectedRemarkId: string | null;
  pulsingRemarkId: string | null;
  activeMarkerId: string | null;
  onSelectRemark: (remark: RemarkWithRelations, timeMs: number) => void;
  onToggleMarker: (markerId: string | null) => void;
  onAnnotateFromMarker: (marker: VideoMarkerRecord) => void;
}

export function VideoFrameOverlay({
  rect,
  dragRegion,
  draftAnchor,
  remarks,
  markers,
  selectedRemarkId,
  pulsingRemarkId,
  activeMarkerId,
  onSelectRemark,
  onToggleMarker,
  onAnnotateFromMarker,
}: VideoFrameOverlayProps) {
  if (rect.width <= 0 || rect.height <= 0) return null;

  return (
    <div
      style={{
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
      className="absolute pointer-events-none z-20"
    >
      {/* Live Drag Region Marquee */}
      {dragRegion && (
        <div
          style={{
            left: `${Math.min(dragRegion.startXPct, dragRegion.currentXPct)}%`,
            top: `${Math.min(dragRegion.startYPct, dragRegion.currentYPct)}%`,
            width: `${Math.abs(dragRegion.currentXPct - dragRegion.startXPct)}%`,
            height: `${Math.abs(dragRegion.currentYPct - dragRegion.startYPct)}%`,
          }}
          className="absolute border-[1.5px] border-dashed border-[#f5f5f5] bg-[rgba(245,245,245,0.12)] rounded-[4px]"
        >
          <span className="absolute -top-5 left-0 px-1.5 py-[1px] rounded-[2px] bg-[#111111] border border-[#878686] ars-font-dot text-[10px] text-[#f5f5f5] whitespace-nowrap">
            {Math.abs(dragRegion.currentXPct - dragRegion.startXPct).toFixed(0)}
            % ×{' '}
            {Math.abs(dragRegion.currentYPct - dragRegion.startYPct).toFixed(0)}
            %
          </span>
        </div>
      )}

      {/* Draft Anchor Preview While Composer is Open */}
      {draftAnchor?.kind === 'video-point' && (
        <div
          style={{
            left: `${draftAnchor.xPct}%`,
            top: `${draftAnchor.yPct}%`,
            transform: 'translate(-50%, -50%)',
          }}
          className="absolute w-[26px] h-[26px] rounded-full bg-[#000000] border-[2.5px] border-[#f5f5f5] flex items-center justify-center text-[12px] font-bold text-[#ffffff] z-30"
        >
          +
        </div>
      )}
      {draftAnchor?.kind === 'video-region' && (
        <div
          style={{
            left: `${draftAnchor.xPct}%`,
            top: `${draftAnchor.yPct}%`,
            width: `${draftAnchor.wPct}%`,
            height: `${draftAnchor.hPct}%`,
          }}
          className="absolute border-[1.5px] border-dashed border-[#f5f5f5] bg-[rgba(245,245,245,0.10)] rounded-[4px] z-30"
        />
      )}

      {/* On-Frame User Remark Pins & Regions (±1200ms or selected) */}
      {remarks.map((remark) => {
        const isSelected = remark.id === selectedRemarkId;
        const isPulsing = remark.id === pulsingRemarkId;
        const isResolved = remark.status === 'resolved';

        if (remark.anchor.kind === 'video-point') {
          const anchor = remark.anchor;
          return (
            <button
              key={remark.id}
              type="button"
              data-ars-interactive="true"
              onClick={(event) => {
                event.stopPropagation();
                onSelectRemark(remark, anchor.timeMs);
              }}
              style={{
                left: `${anchor.xPct}%`,
                top: `${anchor.yPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
              title={`#${remark.seqNo} (${formatVideoTimeMs(anchor.timeMs)}) ${remark.content || '画面批注'}`}
              className={`pointer-events-auto absolute w-[26px] h-[26px] rounded-full border-[2.5px] text-[11px] font-bold text-[#ffffff] flex items-center justify-center transition-transform hover:scale-110 ${
                isSelected
                  ? 'bg-[#000000] border-[#ffffff] z-30 scale-110'
                  : isResolved
                    ? 'bg-[#14271d] border-[#16884c] text-[#6cc794] z-20'
                    : 'bg-[#585757] border-[#272727] z-20'
              } ${isPulsing ? 'ars-pin-pulse' : ''}`}
            >
              {remark.seqNo}
            </button>
          );
        }

        if (remark.anchor.kind === 'video-region') {
          const anchor = remark.anchor;
          return (
            <div
              key={remark.id}
              data-ars-interactive="true"
              onClick={(event) => {
                event.stopPropagation();
                onSelectRemark(remark, anchor.timeMs);
              }}
              style={{
                left: `${anchor.xPct}%`,
                top: `${anchor.yPct}%`,
                width: `${anchor.wPct}%`,
                height: `${anchor.hPct}%`,
              }}
              className={`pointer-events-auto absolute border-[1.5px] border-dashed rounded-[4px] cursor-pointer transition-colors ${
                isSelected
                  ? 'border-[#ffffff] bg-[rgba(245,245,245,0.12)] z-30'
                  : isResolved
                    ? 'border-[#16884c] bg-[rgba(22,136,76,0.10)] z-20'
                    : 'border-[#e2b969] bg-[rgba(226,185,105,0.10)] z-20'
              } ${isPulsing ? 'ars-pin-pulse' : ''}`}
            >
              <span
                className={`absolute -top-[18px] left-0 px-1.5 py-[1px] rounded-[2px] text-[10px] whitespace-nowrap border ${
                  isSelected
                    ? 'bg-[#000000] text-[#ffffff] border-[#ffffff]'
                    : isResolved
                      ? 'bg-[#14271d] text-[#6cc794] border-[#16884c]'
                      : 'bg-[#111111] text-[#f5f5f5] border-[#878686]'
                }`}
              >
                #{remark.seqNo} 框选
              </span>
            </div>
          );
        }

        return null;
      })}

      {/* On-Frame AI Markers with Coordinates (±1500ms) */}
      {markers.map((marker) => {
        const meta = VIDEO_MARKER_META[marker.kind];
        const isExpanded = activeMarkerId === marker.id;
        return (
          <div
            key={marker.id}
            style={{
              left: `${marker.xPct}%`,
              top: `${marker.yPct}%`,
            }}
            className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-25"
          >
            <button
              type="button"
              data-ars-interactive="true"
              onClick={(event) => {
                event.stopPropagation();
                onToggleMarker(isExpanded ? null : marker.id);
              }}
              title={`${meta.label} · ${marker.label}`}
              className={`inline-flex items-center gap-1 px-1.5 py-[2px] rounded-full border text-[10px] font-medium shadow-[0_4px_12px_rgba(0,0,0,0.65)] transition-transform hover:scale-105 ${meta.ringClass}`}
            >
              <Sparkles className="w-2.5 h-2.5 shrink-0" />
              <span>{meta.shortLabel}</span>
            </button>

            {isExpanded && (
              <div
                data-ars-interactive="true"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute left-1/2 top-full mt-1.5 -translate-x-1/2 w-[236px] rounded-[8px] border border-[#555555] bg-[#111111] p-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.85)] z-40 ars-popover-in"
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span
                    className={`px-1.5 py-[1px] rounded-[3px] border text-[10px] ${meta.pillClass}`}
                  >
                    {meta.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleMarker(null)}
                    aria-label="关闭图钉气泡"
                    className="text-[#777777] hover:text-[#f5f5f5]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-[12px] font-semibold text-[#f5f5f5] leading-[1.4]">
                  {marker.label}
                </p>
                {marker.summary && (
                  <p className="mt-1 text-[11px] text-[#999999] leading-[1.45]">
                    {marker.summary}
                  </p>
                )}
                <div className="mt-2 pt-1.5 border-t border-[#222222] flex justify-end">
                  <button
                    type="button"
                    onClick={() => onAnnotateFromMarker(marker)}
                    className="inline-flex items-center gap-1 px-2 py-[3px] rounded-[3px] bg-[#050505] hover:bg-[#252525] border border-[#f5f5f5] text-[10px] font-semibold text-[#ffffff]"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span>转为批注</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

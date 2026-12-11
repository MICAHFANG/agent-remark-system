import type {
  AllowedImageMimeType,
  Anchor,
  AttachmentRecord,
  AttachmentResponse,
  CreateRemarkRequest,
  CreateTargetRequest,
  Rect,
  RemarkCategory,
  RemarkListResponse,
  RemarkResponse,
  RemarkSeverity,
  RemarkStatus,
  RemarkWithRelations,
  Scroll,
  TargetListResponse,
  TargetRecord,
  TargetResponse,
  UpdateRemarkRequest,
  Viewport,
  WebElementAnchor,
  WebPageAnchor,
  WebRegionAnchor,
} from '@ars/core/types';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ATTACHMENTS_PER_REMARK,
} from '@ars/core/types';

export type {
  AllowedImageMimeType,
  Anchor,
  AttachmentRecord,
  AttachmentResponse,
  CreateRemarkRequest,
  CreateTargetRequest,
  Rect,
  RemarkCategory,
  RemarkListResponse,
  RemarkResponse,
  RemarkSeverity,
  RemarkStatus,
  RemarkWithRelations,
  Scroll,
  TargetListResponse,
  TargetRecord,
  TargetResponse,
  UpdateRemarkRequest,
  Viewport,
  WebElementAnchor,
  WebPageAnchor,
  WebRegionAnchor,
};

export { ALLOWED_IMAGE_MIME_TYPES, MAX_ATTACHMENTS_PER_REMARK };

export const ARS_OVERLAY_ROOT_ID = '__ars-overlay-root__' as const;
export const DEFAULT_ARS_API_BASE = 'http://localhost:4321' as const;
export const PENDING_FOCUS_STORAGE_KEY = '__ars_pending_focus_remark__' as const;

export const REMARK_CATEGORIES: readonly {
  value: RemarkCategory;
  label: string;
}[] = [
  { value: 'layout', label: '布局' },
  { value: 'visual', label: '视觉' },
  { value: 'copy', label: '文案' },
  { value: 'motion', label: '动效' },
  { value: 'interaction', label: '交互' },
  { value: 'bug', label: '缺陷' },
  { value: 'other', label: '其他' },
] as const;

export const REMARK_SEVERITIES: readonly {
  value: RemarkSeverity;
  label: string;
}[] = [
  { value: 'blocker', label: '阻塞' },
  { value: 'normal', label: '常规' },
  { value: 'nit', label: '微调' },
] as const;

export const REMARK_STATUS_LABELS: Record<RemarkStatus, string> = {
  open: '待处理',
  in_progress: '处理中',
  resolved: '已解决',
  dismissed: '已忽略',
};

export type OverlayMode = 'off' | 'element' | 'region';

export interface PendingImage {
  id: string;
  dataUrl: string;
  filename: string;
}

export interface DraftSelection {
  anchor: WebElementAnchor | WebRegionAnchor;
  previewLabel: string;
  liveElement?: Element | null;
}

export interface OverlayConfig {
  apiBase: string;
  embedded: boolean;
}

// ---------------------------------------------------------------------------
// postMessage Bridge Contract (ars-overlay <-> ars-workbench)
// ---------------------------------------------------------------------------

export type OverlayToWorkbenchMessage =
  | {
      source: 'ars-overlay';
      type: 'ars:ready';
      payload: {
        route: string;
        mode: OverlayMode;
        showPins: boolean;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:route-change';
      payload: {
        route: string;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:remarks-changed';
      payload: {
        remarkId?: string;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:select-remark';
      payload: {
        remarkId: string;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:cursor-move';
      payload: {
        x: number;
        y: number;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:cursor-leave';
      payload: Record<string, never>;
    };

export type WorkbenchToOverlayMessage =
  | {
      source: 'ars-workbench';
      type: 'ars:set-mode';
      payload: {
        mode: OverlayMode | 'browse' | 'idle';
      };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:toggle-pins';
      payload: {
        visible?: boolean;
      };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:focus-remark';
      payload: {
        remarkId: string;
        routeOrRef?: string;
      };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:refresh';
      payload?: Record<string, never>;
    };

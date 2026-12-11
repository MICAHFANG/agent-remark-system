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
  { value: 'visual', label: 'Visual' },
  { value: 'layout', label: 'Layout' },
  { value: 'copy', label: 'Copy' },
  { value: 'interaction', label: 'Interaction' },
  { value: 'motion', label: 'Motion' },
  { value: 'bug', label: 'Bug' },
  { value: 'other', label: 'Other' },
] as const;

export const REMARK_SEVERITIES: readonly {
  value: RemarkSeverity;
  label: string;
}[] = [
  { value: 'blocker', label: 'Blocker' },
  { value: 'normal', label: 'Normal' },
  { value: 'nit', label: 'Nit' },
] as const;

export type OverlayMode = 'off' | 'element' | 'region';

export interface PendingImage {
  id: string;
  dataUrl: string;
  filename: string;
}

export interface DraftSelection {
  anchor: WebElementAnchor | WebRegionAnchor;
  previewLabel: string;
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

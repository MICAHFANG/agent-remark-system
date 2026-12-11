import type {
  AttachmentKind,
  AudioPointAnchor,
  AudioRegionAnchor,
  HealthResponse,
  ImagePointAnchor,
  ImageRegionAnchor,
  RemarkStatusFilter,
  RemarkWithRelations,
  TargetRecord,
  VideoPointAnchor,
  VideoRegionAnchor,
} from '@ars/core/types';

export type AsyncResource<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

export type AnnotationMode = 'off' | 'element' | 'region';

export type ViewportPreset = 'desktop' | 'tablet' | 'mobile' | 'custom';

export interface StageCursorPoint {
  x: number;
  y: number;
}

export type SidebarScope = 'current' | 'all';

export type StageSelection =
  | { kind: 'web' }
  | { kind: 'image'; targetId: string }
  | { kind: 'video'; targetId: string }
  | { kind: 'audio'; targetId: string };

export interface FocusRequest {
  remarkId: string;
  nonce: number;
  timeMs?: number;
  endMs?: number;
  segmentId?: string;
}

export type CanvasDraftAnchor = ImagePointAnchor | ImageRegionAnchor;
export type VideoDraftAnchor = VideoPointAnchor | VideoRegionAnchor;
export type AudioDraftAnchor = AudioPointAnchor | AudioRegionAnchor;

export interface DraftImageAttachment {
  id: string;
  dataUrl: string;
  filename: string;
  mimeType: string;
  kind: AttachmentKind;
}

export interface ToastItem {
  id: string;
  variant: 'info' | 'success' | 'error';
  message: string;
}

export interface LightboxImage {
  url: string;
  title: string;
}

export interface WorkbenchSnapshot {
  health: HealthResponse;
  targets: TargetRecord[];
}

export interface SidebarFilterState {
  status: RemarkStatusFilter;
  scope: SidebarScope;
}

// ---------------------------------------------------------------------------
// postMessage Bridge Contract (ars-workbench <-> ars-overlay)
// ---------------------------------------------------------------------------

export type OverlayMessage =
  | {
      source: 'ars-overlay';
      type: 'ars:ready';
      payload?: {
        route?: string;
        title?: string;
        mode?: AnnotationMode;
        showPins?: boolean;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:route-change';
      payload: {
        route: string;
        title?: string;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:remarks-changed';
      payload?: {
        action?: 'created' | 'updated' | 'deleted';
        remarkId?: string;
      };
    }
  | {
      source: 'ars-overlay';
      type: 'ars:select-remark';
      payload: {
        remarkId: string;
        seqNo?: number;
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
      payload?: Record<string, never>;
    };

export type WorkbenchMessage =
  | {
      source: 'ars-workbench';
      type: 'ars:set-mode';
      payload: { mode: AnnotationMode };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:toggle-pins';
      payload: { visible: boolean };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:focus-remark';
      payload: { remarkId: string; routeOrRef?: string };
    }
  | {
      source: 'ars-workbench';
      type: 'ars:refresh';
      payload?: Record<string, never>;
    };

export type WorkbenchRemarksState = AsyncResource<RemarkWithRelations[]>;

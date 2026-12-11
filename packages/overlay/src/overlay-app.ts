import {
  createWebElementAnchor,
  createWebRegionAnchor,
  resolveRemarkPinRect,
} from './anchor';
import { ArsOverlayClient, resolveOverlayConfig } from './api';
import {
  getCurrentRoute,
  installRouteObserver,
  routesMatch,
} from './route';
import { isOverlayElement } from './selector';
import { OVERLAY_STYLES } from './styles';
import {
  ARS_OVERLAY_ROOT_ID,
  MAX_ATTACHMENTS_PER_REMARK,
  PENDING_FOCUS_STORAGE_KEY,
  REMARK_CATEGORIES,
  REMARK_SEVERITIES,
  REMARK_STATUS_LABELS,
  type DraftSelection,
  type OverlayConfig,
  type OverlayMode,
  type OverlayToWorkbenchMessage,
  type PendingImage,
  type RemarkCategory,
  type RemarkSeverity,
  type RemarkStatus,
  type RemarkWithRelations,
  type WorkbenchToOverlayMessage,
} from './types';

function createSvgIcon(pathData: string, size = 14): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

const ICONS = {
  crosshair: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0',
  region: 'M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  eyeOff: 'M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  refresh: 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5',
  close: 'M18 6 6 18M6 6l12 12',
  image: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2ZM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM21 15l-5-5L5 21',
  check: 'M20 6 9 17l-5-5',
  rotateCcw: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5',
  trash: 'M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2',
  chevronRight: 'm9 18 6-6-6-6',
  chevronLeft: 'm15 18-6-6 6-6',
} as const;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取图片文件失败'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('文件读取出错'));
    reader.readAsDataURL(file);
  });
}

function isEditableEventTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  const rawTarget = (path[0] ?? event.target) as HTMLElement | null;
  if (!rawTarget || !(rawTarget instanceof HTMLElement)) return false;
  const tag = rawTarget.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    rawTarget.isContentEditable
  );
}

function statusChipClass(status: RemarkStatus): string {
  switch (status) {
    case 'resolved':
      return 'ars-chip-status-resolved';
    case 'in_progress':
      return 'ars-chip-status-in_progress';
    case 'dismissed':
      return 'ars-chip-status-dismissed';
    default:
      return 'ars-chip-status-open';
  }
}

function severityChipClass(severity: RemarkSeverity): string {
  switch (severity) {
    case 'blocker':
      return 'ars-chip-blocker';
    case 'nit':
      return 'ars-chip-nit';
    default:
      return 'ars-chip-normal';
  }
}

function getCategoryLabel(category: RemarkCategory): string {
  return REMARK_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

function getSeverityLabel(severity: RemarkSeverity): string {
  return REMARK_SEVERITIES.find((s) => s.value === severity)?.label ?? severity;
}

function getStatusLabel(status: RemarkStatus): string {
  return REMARK_STATUS_LABELS[status] ?? status;
}

export interface MountedOverlayHandle {
  destroy(): void;
  refresh(): Promise<void>;
}

export class ArsOverlayApp {
  private readonly config: OverlayConfig;
  private readonly client: ArsOverlayClient;
  private readonly hostEl: HTMLDivElement;
  private readonly shadow: ShadowRoot;

  private readonly pinsLayer: HTMLDivElement;
  private readonly hoverLayer: HTMLDivElement;
  private readonly regionLayer: HTMLDivElement;
  private readonly composerLayer: HTMLDivElement;
  private readonly detailLayer: HTMLDivElement;
  private readonly drawerLayer: HTMLDivElement;
  private readonly toolbarLayer: HTMLDivElement;
  private readonly lightboxLayer: HTMLDivElement;

  private mode: OverlayMode = 'off';
  private showPins = true;
  private collapsed = false;
  private drawerOpen = false;
  private currentRoute: string;
  private remarks: RemarkWithRelations[] = [];
  private activeRemarkId: string | null = null;
  private pulsingRemarkId: string | null = null;
  private pulseTimer: number | null = null;

  private hoverRect: {
    left: number;
    top: number;
    width: number;
    height: number;
    label: string;
  } | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private dragCurrent: { x: number; y: number } | null = null;

  private draft: DraftSelection | null = null;
  private draftCategory: RemarkCategory = 'visual';
  private draftSeverity: RemarkSeverity = 'normal';
  private draftContent = '';
  private draftImages: PendingImage[] = [];
  private composerError: string | null = null;
  private submitting = false;

  private detailBusy = false;
  private detailError: string | null = null;
  private deleteConfirmId: string | null = null;
  private lightboxUrl: string | null = null;

  private previousDocCursor = '';
  private pinSyncRaf: number | null = null;
  private pinElements = new Map<string, { box: HTMLDivElement; remark: RemarkWithRelations }>();
  private cleanupFns: Array<() => void> = [];
  private destroyed = false;
  private workbenchOrigin: string | null = null;

  // Persistent composer sub-elements so typing isn't interrupted during re-renders
  private composerTextareaEl: HTMLTextAreaElement | null = null;

  constructor(config: OverlayConfig) {
    this.config = config;
    this.client = new ArsOverlayClient(config.apiBase);
    this.currentRoute = getCurrentRoute();
    this.workbenchOrigin = this.detectInitialWorkbenchOrigin();

    this.hostEl = document.createElement('div');
    this.hostEl.id = ARS_OVERLAY_ROOT_ID;
    this.hostEl.setAttribute('data-ars-overlay', 'true');
    this.shadow = this.hostEl.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = OVERLAY_STYLES;
    this.shadow.appendChild(styleEl);

    this.pinsLayer = document.createElement('div');
    this.pinsLayer.className = 'ars-pins-layer';

    this.hoverLayer = document.createElement('div');
    this.regionLayer = document.createElement('div');
    this.composerLayer = document.createElement('div');
    this.detailLayer = document.createElement('div');
    this.drawerLayer = document.createElement('div');
    this.toolbarLayer = document.createElement('div');
    this.lightboxLayer = document.createElement('div');

    this.shadow.append(
      this.pinsLayer,
      this.hoverLayer,
      this.regionLayer,
      this.detailLayer,
      this.drawerLayer,
      this.composerLayer,
      this.toolbarLayer,
      this.lightboxLayer,
    );

    document.body.appendChild(this.hostEl);

    this.bindEvents();
    this.renderAll();
    void this.initializeData();
  }

  private async initializeData(): Promise<void> {
    this.postToWorkbench({
      source: 'ars-overlay',
      type: 'ars:ready',
      payload: {
        route: this.currentRoute,
        mode: this.mode,
        showPins: this.showPins,
      },
    });

    await this.refreshRemarks();
    this.consumePendingFocus();
  }

  private consumePendingFocus(): void {
    try {
      const pendingId = window.sessionStorage.getItem(PENDING_FOCUS_STORAGE_KEY);
      if (!pendingId) return;
      window.sessionStorage.removeItem(PENDING_FOCUS_STORAGE_KEY);
      void this.focusRemark({ remarkId: pendingId });
    } catch {
      // Ignore storage restrictions
    }
  }

  private detectInitialWorkbenchOrigin(): string | null {
    try {
      if (document.referrer) {
        const refOrigin = new URL(document.referrer).origin;
        if (/^https?:\/\//i.test(refOrigin)) {
          return refOrigin;
        }
      }
    } catch {
      // Ignore invalid referrer
    }
    return null;
  }

  private postToWorkbench(message: OverlayToWorkbenchMessage): void {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, this.workbenchOrigin ?? '*');
      }
    } catch {
      // Ignore cross-origin frame restrictions
    }
  }

  private bindEvents(): void {
    // 1. SPA Route Observation
    const unsubRoute = installRouteObserver((nextRoute) => {
      this.currentRoute = nextRoute;
      this.activeRemarkId = null;
      this.deleteConfirmId = null;
      this.renderPins();
      this.renderDetailCard();
      this.renderDrawer();
      this.renderToolbar();
      this.postToWorkbench({
        source: 'ars-overlay',
        type: 'ars:route-change',
        payload: { route: nextRoute },
      });
    });
    this.cleanupFns.push(unsubRoute);

    // 2. Keyboard Shortcuts
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (this.lightboxUrl) {
          this.lightboxUrl = null;
          this.renderLightbox();
          return;
        }
        if (this.draft) {
          this.closeComposer();
          return;
        }
        if (this.activeRemarkId) {
          this.activeRemarkId = null;
          this.deleteConfirmId = null;
          this.renderPins();
          this.renderDetailCard();
          return;
        }
        if (this.drawerOpen) {
          this.drawerOpen = false;
          this.renderDrawer();
          this.renderToolbar();
          return;
        }
        if (this.mode !== 'off') {
          this.setMode('off');
        }
        return;
      }

      if (isEditableEventTarget(e) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        this.setMode(this.mode === 'element' ? 'off' : 'element');
      } else if (key === 'r') {
        e.preventDefault();
        this.setMode(this.mode === 'region' ? 'off' : 'region');
      } else if (key === 'h') {
        e.preventDefault();
        this.setShowPins(!this.showPins);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    this.cleanupFns.push(() => window.removeEventListener('keydown', onKeyDown));

    // 3. Element Pick Mouse Listeners (capture phase)
    const onMouseMove = (e: MouseEvent) => {
      if (this.mode !== 'element') return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || isOverlayElement(el)) {
        if (this.hoverRect) {
          this.hoverRect = null;
          this.renderHoverLayer();
        }
        return;
      }

      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const tag = el.tagName.toLowerCase();
      const idPart = el.id ? `#${el.id}` : '';
      const clsPart =
        !idPart && el.classList[0] ? `.${el.classList[0]}` : '';
      this.hoverRect = {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        label: `${tag}${idPart}${clsPart}`,
      };
      this.renderHoverLayer();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (this.mode !== 'element') return;
      const rawTarget = e.target as Node | null;
      if (isOverlayElement(rawTarget)) return;

      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || isOverlayElement(el)) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const anchor = createWebElementAnchor(el);
      const previewLabel = anchor.sectionTitle || anchor.selector;
      this.openComposer({ anchor, previewLabel });
    };

    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click', onClickCapture, true);
    this.cleanupFns.push(() => {
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('click', onClickCapture, true);
    });

    // 4. Scroll & Resize Pin Sync
    const schedulePinSync = () => {
      if (this.pinSyncRaf !== null) return;
      this.pinSyncRaf = window.requestAnimationFrame(() => {
        this.pinSyncRaf = null;
        this.syncPinPositions();
      });
    };
    window.addEventListener('scroll', schedulePinSync, { passive: true });
    document.addEventListener('scroll', schedulePinSync, { passive: true, capture: true });
    window.addEventListener('resize', schedulePinSync, { passive: true });
    this.cleanupFns.push(() => {
      window.removeEventListener('scroll', schedulePinSync);
      document.removeEventListener('scroll', schedulePinSync, true);
      window.removeEventListener('resize', schedulePinSync);
      if (this.pinSyncRaf !== null) {
        window.cancelAnimationFrame(this.pinSyncRaf);
      }
    });

    // 5. Workbench postMessage Listener
    const onMessage = (e: MessageEvent) => {
      let inIframe = false;
      try {
        inIframe = Boolean(window.parent && window.parent !== window);
      } catch {
        inIframe = true;
      }
      if (inIframe && e.source !== window.parent) {
        return;
      }

      const data = e.data as Partial<WorkbenchToOverlayMessage> | null;
      if (!data || typeof data !== 'object' || data.source !== 'ars-workbench') {
        return;
      }

      if (typeof e.origin === 'string' && /^https?:\/\//i.test(e.origin)) {
        this.workbenchOrigin = e.origin;
      }

      switch (data.type) {
        case 'ars:set-mode': {
          const rawMode = data.payload?.mode;
          const nextMode: OverlayMode =
            rawMode === 'element' || rawMode === 'region' ? rawMode : 'off';
          this.setMode(nextMode);
          break;
        }
        case 'ars:toggle-pins': {
          const visible = data.payload?.visible;
          this.setShowPins(typeof visible === 'boolean' ? visible : !this.showPins);
          break;
        }
        case 'ars:focus-remark': {
          if (data.payload?.remarkId) {
            void this.focusRemark(data.payload);
          }
          break;
        }
        case 'ars:refresh': {
          void this.refreshRemarks();
          break;
        }
      }
    };
    window.addEventListener('message', onMessage);
    this.cleanupFns.push(() => window.removeEventListener('message', onMessage));
  }

  private setMode(next: OverlayMode): void {
    if (this.mode === next) return;
    if (this.mode === 'off' && next !== 'off') {
      this.previousDocCursor = document.documentElement.style.cursor;
    }

    this.mode = next;
    this.hoverRect = null;
    this.dragStart = null;
    this.dragCurrent = null;

    if (next !== 'off') {
      this.draft = null;
      this.activeRemarkId = null;
      this.drawerOpen = false;
      document.documentElement.style.cursor = next === 'element' ? 'crosshair' : 'crosshair';
    } else {
      document.documentElement.style.cursor = this.previousDocCursor;
    }

    this.renderHoverLayer();
    this.renderRegionLayer();
    this.renderComposer();
    this.renderDetailCard();
    this.renderDrawer();
    this.renderToolbar();
  }

  private setShowPins(visible: boolean): void {
    this.showPins = visible;
    this.renderPins();
    this.renderToolbar();
  }

  async refreshRemarks(): Promise<void> {
    try {
      this.remarks = await this.client.listWebRemarks();
    } catch {
      // Keep existing remarks if server is temporarily unreachable
    }
    if (!this.destroyed) {
      this.renderPins();
      this.renderDetailCard();
      this.renderDrawer();
      this.renderToolbar();
    }
  }

  private getRouteRemarks(): RemarkWithRelations[] {
    return this.remarks.filter(
      (r) =>
        r.status !== 'dismissed' &&
        routesMatch(r.routeOrRef, this.currentRoute),
    );
  }

  private openComposer(selection: DraftSelection): void {
    this.mode = 'off';
    document.documentElement.style.cursor = this.previousDocCursor;
    this.hoverRect = null;
    this.dragStart = null;
    this.dragCurrent = null;

    this.draft = selection;
    this.draftContent = '';
    this.draftImages = [];
    this.composerError = null;
    this.submitting = false;
    this.activeRemarkId = null;
    this.drawerOpen = false;

    this.renderAll();
    window.requestAnimationFrame(() => {
      this.composerTextareaEl?.focus();
    });
  }

  private closeComposer(): void {
    this.draft = null;
    this.draftContent = '';
    this.draftImages = [];
    this.composerError = null;
    this.submitting = false;
    this.composerTextareaEl = null;
    this.renderHoverLayer();
    this.renderComposer();
  }

  private async addImageFiles(files: FileList | File[]): Promise<void> {
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) return;

    const remaining = MAX_ATTACHMENTS_PER_REMARK - this.draftImages.length;
    if (remaining <= 0) {
      this.composerError = `最多只能添加 ${MAX_ATTACHMENTS_PER_REMARK} 张参考图。`;
      this.renderComposerError();
      return;
    }

    const added: PendingImage[] = [];
    for (const file of incoming.slice(0, remaining)) {
      try {
        const dataUrl = await fileToDataUrl(file);
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          dataUrl,
          filename: file.name || '粘贴图片.png',
        });
      } catch {
        // Ignore unreadable image
      }
    }

    if (added.length > 0) {
      this.draftImages = [...this.draftImages, ...added];
      this.composerError =
        incoming.length > remaining
          ? `已保留前 ${remaining} 张图片，单条批注最多支持 ${MAX_ATTACHMENTS_PER_REMARK} 张参考图。`
          : null;
      this.renderComposerAttachments();
      this.renderComposerError();
    }
  }

  private async submitDraft(): Promise<void> {
    if (!this.draft || this.submitting) return;
    const trimmed = this.draftContent.trim();
    if (!trimmed && this.draftImages.length === 0) {
      this.composerError = '请输入批注内容，或粘贴/添加至少 1 张参考图。';
      this.renderComposerError();
      return;
    }

    this.submitting = true;
    this.composerError = null;
    this.renderComposerFooter();

    try {
      const created = await this.client.createRemark(
        {
          category: this.draftCategory,
          severity: this.draftSeverity,
          routeOrRef: this.currentRoute,
          anchor: this.draft.anchor,
          content: trimmed,
        },
        this.draftImages,
      );

      this.closeComposer();
      this.showPins = true;
      await this.refreshRemarks();
      this.activeRemarkId = created.id;
      this.triggerPulse(created.id);
      this.renderPins();
      this.renderDetailCard();
      this.renderToolbar();

      this.postToWorkbench({
        source: 'ars-overlay',
        type: 'ars:remarks-changed',
        payload: { remarkId: created.id },
      });
    } catch (err) {
      this.submitting = false;
      this.composerError =
        err instanceof Error ? err.message : '保存批注失败，请确认 ARS 服务是否正在运行。';
      this.renderComposerError();
      this.renderComposerFooter();
    }
  }

  private async focusRemark(payload: {
    remarkId: string;
    routeOrRef?: string;
  }): Promise<void> {
    if (
      payload.routeOrRef &&
      !routesMatch(payload.routeOrRef, this.currentRoute)
    ) {
      try {
        window.sessionStorage.setItem(PENDING_FOCUS_STORAGE_KEY, payload.remarkId);
      } catch {
        // Ignore storage error
      }
      window.location.assign(payload.routeOrRef);
      return;
    }

    let target = this.remarks.find((r) => r.id === payload.remarkId);
    if (!target) {
      await this.refreshRemarks();
      target = this.remarks.find((r) => r.id === payload.remarkId);
    }
    if (!target) return;

    this.showPins = true;
    this.activeRemarkId = target.id;
    this.deleteConfirmId = null;
    this.triggerPulse(target.id);
    this.renderPins();
    this.renderDetailCard();
    this.renderToolbar();

    const resolved = resolveRemarkPinRect(target);
    if (resolved) {
      if (resolved.liveElement) {
        resolved.liveElement.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'nearest',
        });
      } else {
        window.scrollTo({
          top: Math.max(0, resolved.docRect.y - 160),
          behavior: 'smooth',
        });
      }
      window.setTimeout(() => this.syncPinPositions(), 250);
    }
  }

  private triggerPulse(remarkId: string): void {
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
    }
    this.pulsingRemarkId = remarkId;
    this.pulseTimer = window.setTimeout(() => {
      this.pulsingRemarkId = null;
      this.pulseTimer = null;
      this.renderPins();
    }, 2400);
  }

  private async handleUpdateStatus(remarkId: string, status: RemarkStatus): Promise<void> {
    if (this.detailBusy) return;
    this.detailBusy = true;
    this.detailError = null;
    this.renderDetailCard();

    try {
      await this.client.updateRemarkStatus(remarkId, status);
      await this.refreshRemarks();
      this.postToWorkbench({
        source: 'ars-overlay',
        type: 'ars:remarks-changed',
        payload: { remarkId },
      });
    } catch (err) {
      this.detailError = err instanceof Error ? err.message : '更新状态失败。';
    } finally {
      this.detailBusy = false;
      this.renderDetailCard();
    }
  }

  private async handleDeleteRemark(remarkId: string): Promise<void> {
    if (this.detailBusy) return;
    if (this.deleteConfirmId !== remarkId) {
      this.deleteConfirmId = remarkId;
      this.renderDetailCard();
      return;
    }

    this.detailBusy = true;
    this.detailError = null;
    this.renderDetailCard();

    try {
      await this.client.deleteRemark(remarkId);
      this.activeRemarkId = null;
      this.deleteConfirmId = null;
      await this.refreshRemarks();
      this.postToWorkbench({
        source: 'ars-overlay',
        type: 'ars:remarks-changed',
        payload: { remarkId },
      });
    } catch (err) {
      this.detailError = err instanceof Error ? err.message : '删除批注失败。';
    } finally {
      this.detailBusy = false;
      this.renderDetailCard();
    }
  }

  // -------------------------------------------------------------------------
  // Render Methods (Shadow DOM only, zero innerHTML interpolation)
  // -------------------------------------------------------------------------

  private renderAll(): void {
    this.renderPins();
    this.renderHoverLayer();
    this.renderRegionLayer();
    this.renderComposer();
    this.renderDetailCard();
    this.renderDrawer();
    this.renderToolbar();
    this.renderLightbox();
  }

  private renderPins(): void {
    this.pinsLayer.replaceChildren();
    this.pinElements.clear();

    if (!this.showPins) return;

    const routeRemarks = this.getRouteRemarks();
    for (const remark of routeRemarks) {
      const resolved = resolveRemarkPinRect(remark);
      if (!resolved) continue;

      const isRegion = remark.anchor.kind === 'web-region';
      const isSelected = this.activeRemarkId === remark.id;
      const isPulsing = this.pulsingRemarkId === remark.id;

      const box = document.createElement('div');
      box.className = [
        'ars-pin-box',
        isRegion ? 'is-region' : 'is-element',
        `is-status-${remark.status}`,
        isSelected ? 'is-selected' : '',
        isPulsing ? 'is-pulsing' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const vr = resolved.viewportRect;
      box.style.left = `${vr.x}px`;
      box.style.top = `${vr.y}px`;
      box.style.width = `${Math.max(vr.width, isRegion ? 12 : 24)}px`;
      box.style.height = `${Math.max(vr.height, isRegion ? 12 : 24)}px`;

      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = [
        'ars-pin-badge',
        `is-status-${remark.status}`,
        remark.severity === 'blocker' ? 'is-blocker' : '',
        isSelected ? 'is-selected' : '',
        isPulsing ? 'is-pulsing' : '',
      ]
        .filter(Boolean)
        .join(' ');
      badge.textContent = String(remark.seqNo);
      badge.title = `#${remark.seqNo} [${getCategoryLabel(remark.category)}] ${remark.content || '(图片附件)'}`;
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextId = this.activeRemarkId === remark.id ? null : remark.id;
        this.activeRemarkId = nextId;
        this.deleteConfirmId = null;
        this.detailError = null;
        this.renderPins();
        this.renderDetailCard();
        if (nextId) {
          this.postToWorkbench({
            source: 'ars-overlay',
            type: 'ars:select-remark',
            payload: { remarkId: nextId },
          });
        }
      });

      box.appendChild(badge);
      this.pinsLayer.appendChild(box);
      this.pinElements.set(remark.id, { box, remark });
    }
  }

  private syncPinPositions(): void {
    for (const { box, remark } of this.pinElements.values()) {
      const resolved = resolveRemarkPinRect(remark);
      if (!resolved) continue;
      const vr = resolved.viewportRect;
      const isRegion = remark.anchor.kind === 'web-region';
      box.style.left = `${vr.x}px`;
      box.style.top = `${vr.y}px`;
      box.style.width = `${Math.max(vr.width, isRegion ? 12 : 24)}px`;
      box.style.height = `${Math.max(vr.height, isRegion ? 12 : 24)}px`;
    }
  }

  private renderHoverLayer(): void {
    this.hoverLayer.replaceChildren();

    if (this.mode === 'element' && this.hoverRect) {
      const box = document.createElement('div');
      box.className = 'ars-hover-box';
      box.style.left = `${this.hoverRect.left}px`;
      box.style.top = `${this.hoverRect.top}px`;
      box.style.width = `${this.hoverRect.width}px`;
      box.style.height = `${this.hoverRect.height}px`;

      const label = document.createElement('span');
      label.className =
        this.hoverRect.top < 28 ? 'ars-hover-label ars-mono is-below' : 'ars-hover-label ars-mono';
      label.textContent = this.hoverRect.label;
      box.appendChild(label);
      this.hoverLayer.appendChild(box);
    }

    if (this.draft) {
      const r = this.draft.anchor.rect;
      const outline = document.createElement('div');
      outline.className =
        this.draft.anchor.kind === 'web-region'
          ? 'ars-draft-outline is-region'
          : 'ars-draft-outline';
      outline.style.left = `${r.x - window.scrollX}px`;
      outline.style.top = `${r.y - window.scrollY}px`;
      outline.style.width = `${r.width}px`;
      outline.style.height = `${r.height}px`;
      this.hoverLayer.appendChild(outline);
    }
  }

  private renderRegionLayer(): void {
    this.regionLayer.replaceChildren();
    if (this.mode !== 'region') return;

    const backdrop = document.createElement('div');
    backdrop.className = 'ars-region-backdrop';

    const hint = document.createElement('div');
    hint.className = 'ars-region-hint';
    hint.textContent = '拖拽框选区域 · 按 Esc 取消';
    backdrop.appendChild(hint);

    const marquee = document.createElement('div');
    marquee.className = 'ars-region-marquee';
    marquee.style.display = 'none';
    const sizePill = document.createElement('span');
    sizePill.className = 'ars-region-size ars-mono';
    marquee.appendChild(sizePill);
    backdrop.appendChild(marquee);

    const updateMarquee = () => {
      if (!this.dragStart || !this.dragCurrent) {
        marquee.style.display = 'none';
        return;
      }
      const left = Math.min(this.dragStart.x, this.dragCurrent.x);
      const top = Math.min(this.dragStart.y, this.dragCurrent.y);
      const width = Math.abs(this.dragCurrent.x - this.dragStart.x);
      const height = Math.abs(this.dragCurrent.y - this.dragStart.y);
      marquee.style.display = 'block';
      marquee.style.left = `${left}px`;
      marquee.style.top = `${top}px`;
      marquee.style.width = `${width}px`;
      marquee.style.height = `${height}px`;
      sizePill.textContent = `${Math.round(width)} × ${Math.round(height)}`;
    };

    backdrop.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.dragCurrent = { x: e.clientX, y: e.clientY };
      updateMarquee();
    });

    backdrop.addEventListener('mousemove', (e) => {
      if (!this.dragStart) return;
      this.dragCurrent = { x: e.clientX, y: e.clientY };
      updateMarquee();
    });

    backdrop.addEventListener('mouseup', () => {
      if (!this.dragStart || !this.dragCurrent) return;
      const left = Math.min(this.dragStart.x, this.dragCurrent.x);
      const top = Math.min(this.dragStart.y, this.dragCurrent.y);
      const width = Math.abs(this.dragCurrent.x - this.dragStart.x);
      const height = Math.abs(this.dragCurrent.y - this.dragStart.y);

      this.dragStart = null;
      this.dragCurrent = null;
      updateMarquee();

      if (width < 12 || height < 12) return;

      const anchor = createWebRegionAnchor({ left, top, width, height });
      const previewLabel =
        anchor.sectionTitle || anchor.selector || `${Math.round(width)}×${Math.round(height)} 区域`;
      this.openComposer({ anchor, previewLabel });
    });

    this.regionLayer.appendChild(backdrop);
  }

  private renderComposer(): void {
    this.composerLayer.replaceChildren();
    this.composerTextareaEl = null;

    if (!this.draft) return;

    const card = document.createElement('div');
    card.className = 'ars-card ars-composer';
    card.addEventListener('paste', (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void this.addImageFiles(files);
      }
    });

    // Header
    const header = document.createElement('div');
    header.className = 'ars-card-header';
    const titleRow = document.createElement('div');
    titleRow.className = 'ars-card-title-row';

    const dot = document.createElement('span');
    dot.className = 'ars-popover-dot';

    const kindChip = document.createElement('span');
    kindChip.className = 'ars-chip';
    kindChip.textContent =
      this.draft.anchor.kind === 'web-region'
        ? '框选区域'
        : `<${this.draft.anchor.tagName ?? 'element'}>`;

    const subLabel = document.createElement('span');
    subLabel.className = 'ars-sublabel ars-mono';
    subLabel.textContent = this.draft.previewLabel;
    subLabel.title = this.draft.previewLabel;

    titleRow.append(dot, kindChip, subLabel);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ars-icon-btn';
    closeBtn.setAttribute('aria-label', '关闭批注编辑器');
    closeBtn.appendChild(createSvgIcon(ICONS.close, 15));
    closeBtn.addEventListener('click', () => this.closeComposer());

    header.append(titleRow, closeBtn);
    card.appendChild(header);

    // Category Pills
    const catLabel = document.createElement('span');
    catLabel.className = 'ars-section-label';
    catLabel.textContent = '分类';
    card.appendChild(catLabel);

    const catRow = document.createElement('div');
    catRow.className = 'ars-pill-row';
    catRow.setAttribute('data-role', 'categories');
    for (const cat of REMARK_CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        this.draftCategory === cat.value ? 'ars-pill-btn is-active' : 'ars-pill-btn';
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        this.draftCategory = cat.value;
        this.renderComposerPills();
      });
      catRow.appendChild(btn);
    }
    card.appendChild(catRow);

    // Severity Pills
    const sevLabel = document.createElement('span');
    sevLabel.className = 'ars-section-label';
    sevLabel.textContent = '优先级';
    card.appendChild(sevLabel);

    const sevRow = document.createElement('div');
    sevRow.className = 'ars-pill-row';
    sevRow.setAttribute('data-role', 'severities');
    for (const sev of REMARK_SEVERITIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const activeClass =
        this.draftSeverity === sev.value
          ? sev.value === 'blocker'
            ? 'is-active-blocker'
            : 'is-active'
          : '';
      btn.className = `ars-pill-btn ${activeClass}`.trim();
      btn.textContent = sev.label;
      btn.addEventListener('click', () => {
        this.draftSeverity = sev.value;
        this.renderComposerPills();
      });
      sevRow.appendChild(btn);
    }
    card.appendChild(sevRow);

    // Textarea
    const textarea = document.createElement('textarea');
    textarea.className = 'ars-textarea';
    textarea.rows = 3;
    textarea.placeholder = '描述需要修改的内容（支持 ⌘V 粘贴或拖入参考图）…';
    textarea.value = this.draftContent;
    textarea.addEventListener('input', () => {
      this.draftContent = textarea.value;
    });
    textarea.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void this.submitDraft();
      }
    });
    this.composerTextareaEl = textarea;
    card.appendChild(textarea);

    // Image Upload / Drop Zone
    const dropzone = document.createElement('div');
    dropzone.className = 'ars-dropzone';
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('is-dragover');
    });
    dropzone.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) {
        void this.addImageFiles(e.dataTransfer.files);
      }
    });

    const dzHead = document.createElement('div');
    dzHead.className = 'ars-dropzone-head';
    const dzHint = document.createElement('span');
    dzHint.className = 'ars-dropzone-hint';
    dzHint.textContent = `支持 ⌘V 粘贴 / 拖入参考图（最多 ${MAX_ATTACHMENTS_PER_REMARK} 张）`;

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    fileInput.multiple = true;
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', () => {
      if (fileInput.files?.length) {
        void this.addImageFiles(fileInput.files);
        fileInput.value = '';
      }
    });

    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = 'ars-btn-outline';
    pickBtn.appendChild(createSvgIcon(ICONS.image, 13));
    const pickText = document.createElement('span');
    pickText.textContent = '添加图片';
    pickBtn.appendChild(pickText);
    pickBtn.addEventListener('click', () => fileInput.click());

    dzHead.append(dzHint, pickBtn, fileInput);
    dropzone.appendChild(dzHead);

    const thumbsContainer = document.createElement('div');
    thumbsContainer.className = 'ars-thumbs';
    thumbsContainer.setAttribute('data-role', 'composer-thumbs');
    dropzone.appendChild(thumbsContainer);
    card.appendChild(dropzone);

    const errorBox = document.createElement('div');
    errorBox.setAttribute('data-role', 'composer-error');
    card.appendChild(errorBox);

    const footer = document.createElement('div');
    footer.className = 'ars-card-footer';
    footer.setAttribute('data-role', 'composer-footer');
    card.appendChild(footer);

    this.composerLayer.appendChild(card);

    this.renderComposerAttachments();
    this.renderComposerError();
    this.renderComposerFooter();
  }

  private renderComposerPills(): void {
    const catRow = this.composerLayer.querySelector('[data-role="categories"]');
    if (catRow) {
      Array.from(catRow.children).forEach((el, idx) => {
        const cat = REMARK_CATEGORIES[idx];
        if (!cat) return;
        el.className =
          this.draftCategory === cat.value ? 'ars-pill-btn is-active' : 'ars-pill-btn';
      });
    }

    const sevRow = this.composerLayer.querySelector('[data-role="severities"]');
    if (sevRow) {
      Array.from(sevRow.children).forEach((el, idx) => {
        const sev = REMARK_SEVERITIES[idx];
        if (!sev) return;
        const activeClass =
          this.draftSeverity === sev.value
            ? sev.value === 'blocker'
              ? 'is-active-blocker'
              : 'is-active'
            : '';
        el.className = `ars-pill-btn ${activeClass}`.trim();
      });
    }
  }

  private renderComposerAttachments(): void {
    const container = this.composerLayer.querySelector('[data-role="composer-thumbs"]');
    if (!container) return;
    container.replaceChildren();

    if (this.draftImages.length === 0) {
      (container as HTMLElement).style.display = 'none';
      return;
    }

    (container as HTMLElement).style.display = 'flex';
    for (const img of this.draftImages) {
      const item = document.createElement('div');
      item.className = 'ars-thumb';

      const imgEl = document.createElement('img');
      imgEl.src = img.dataUrl;
      imgEl.alt = img.filename;
      imgEl.addEventListener('click', () => {
        this.lightboxUrl = img.dataUrl;
        this.renderLightbox();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ars-thumb-remove';
      removeBtn.setAttribute('aria-label', '移除图片');
      removeBtn.appendChild(createSvgIcon(ICONS.close, 10));
      removeBtn.addEventListener('click', () => {
        this.draftImages = this.draftImages.filter((entry) => entry.id !== img.id);
        this.renderComposerAttachments();
      });

      item.append(imgEl, removeBtn);
      container.appendChild(item);
    }
  }

  private renderComposerError(): void {
    const errorBox = this.composerLayer.querySelector('[data-role="composer-error"]');
    if (!errorBox) return;
    errorBox.replaceChildren();
    if (!this.composerError) {
      (errorBox as HTMLElement).style.display = 'none';
      return;
    }
    (errorBox as HTMLElement).style.display = 'block';
    errorBox.className = 'ars-error';
    errorBox.textContent = this.composerError;
  }

  private renderComposerFooter(): void {
    const footer = this.composerLayer.querySelector('[data-role="composer-footer"]');
    if (!footer) return;
    footer.replaceChildren();

    const kbdHint = document.createElement('span');
    kbdHint.className = 'ars-kbd-hint';
    kbdHint.textContent = '⌘+Enter 提交';

    const actions = document.createElement('div');
    actions.className = 'ars-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ars-btn-outline';
    cancelBtn.textContent = '取消';
    cancelBtn.disabled = this.submitting;
    cancelBtn.addEventListener('click', () => this.closeComposer());

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'ars-btn-primary';
    submitBtn.textContent = this.submitting ? '保存中…' : '提交批注';
    submitBtn.disabled = this.submitting;
    submitBtn.addEventListener('click', () => void this.submitDraft());

    actions.append(cancelBtn, submitBtn);
    footer.append(kbdHint, actions);
  }

  private renderDetailCard(): void {
    this.detailLayer.replaceChildren();
    if (this.draft || !this.activeRemarkId) return;

    const remark = this.remarks.find((r) => r.id === this.activeRemarkId);
    if (!remark) return;

    const card = document.createElement('div');
    card.className = 'ars-card ars-detail-card';

    // Header
    const header = document.createElement('div');
    header.className = 'ars-card-header';
    const titleRow = document.createElement('div');
    titleRow.className = 'ars-card-title-row';

    const seqChip = document.createElement('span');
    seqChip.className = 'ars-chip-seq ars-mono';
    seqChip.textContent = `#${remark.seqNo}`;

    const catChip = document.createElement('span');
    catChip.className = 'ars-chip';
    catChip.textContent = getCategoryLabel(remark.category);

    const sevChip = document.createElement('span');
    sevChip.className = `ars-chip ${severityChipClass(remark.severity)}`;
    sevChip.textContent = getSeverityLabel(remark.severity);

    titleRow.append(seqChip, catChip, sevChip);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ars-icon-btn';
    closeBtn.setAttribute('aria-label', '关闭详情');
    closeBtn.appendChild(createSvgIcon(ICONS.close, 15));
    closeBtn.addEventListener('click', () => {
      this.activeRemarkId = null;
      this.deleteConfirmId = null;
      this.renderPins();
      this.renderDetailCard();
    });

    header.append(titleRow, closeBtn);
    card.appendChild(header);

    // Selector / Section Metadata
    if (
      remark.anchor.kind === 'web-element' ||
      remark.anchor.kind === 'web-region'
    ) {
      const metaText =
        remark.anchor.sectionTitle || remark.anchor.selector || remark.routeOrRef;
      if (metaText) {
        const selectorBox = document.createElement('div');
        selectorBox.className = 'ars-selector-box ars-mono';
        selectorBox.textContent = remark.anchor.selector
          ? `${remark.routeOrRef} · ${remark.anchor.selector}`
          : `${remark.routeOrRef} · ${metaText}`;
        selectorBox.title = selectorBox.textContent;
        card.appendChild(selectorBox);
      }
    }

    // Content
    if (remark.content) {
      const contentBox = document.createElement('div');
      contentBox.className = 'ars-detail-content';
      contentBox.textContent = remark.content;
      card.appendChild(contentBox);
    }

    // Attachments
    if (remark.attachments.length > 0) {
      const thumbs = document.createElement('div');
      thumbs.className = 'ars-thumbs';
      for (const att of remark.attachments) {
        const item = document.createElement('div');
        item.className = 'ars-thumb';
        const img = document.createElement('img');
        const url = this.client.getAttachmentUrl(att.filename);
        img.src = url;
        img.alt = att.filename;
        img.addEventListener('click', () => {
          this.lightboxUrl = url;
          this.renderLightbox();
        });
        item.appendChild(img);
        thumbs.appendChild(item);
      }
      card.appendChild(thumbs);
    }

    // Agent Reply
    if (remark.agentReply) {
      const replyBox = document.createElement('div');
      replyBox.className = 'ars-agent-reply';
      const replyTitle = document.createElement('div');
      replyTitle.className = 'ars-agent-reply-title';
      replyTitle.textContent = 'Agent 修复回执';
      const replyBody = document.createElement('div');
      replyBody.textContent = remark.agentReply;
      replyBox.append(replyTitle, replyBody);
      card.appendChild(replyBox);
    }

    if (this.detailError) {
      const errBox = document.createElement('div');
      errBox.className = 'ars-error';
      errBox.textContent = this.detailError;
      card.appendChild(errBox);
    }

    // Footer Actions
    const footer = document.createElement('div');
    footer.className = 'ars-card-footer';

    const statusText = document.createElement('span');
    statusText.className =
      remark.status === 'resolved'
        ? 'ars-status-text is-resolved'
        : 'ars-status-text';
    statusText.textContent = getStatusLabel(remark.status);

    const actions = document.createElement('div');
    actions.className = 'ars-actions';

    if (remark.status !== 'resolved') {
      const resolveBtn = document.createElement('button');
      resolveBtn.type = 'button';
      resolveBtn.className = 'ars-btn-success';
      resolveBtn.disabled = this.detailBusy;
      resolveBtn.appendChild(createSvgIcon(ICONS.check, 13));
      const lbl = document.createElement('span');
      lbl.textContent = '标记已解决';
      resolveBtn.appendChild(lbl);
      resolveBtn.addEventListener('click', () =>
        void this.handleUpdateStatus(remark.id, 'resolved'),
      );
      actions.appendChild(resolveBtn);
    } else {
      const reopenBtn = document.createElement('button');
      reopenBtn.type = 'button';
      reopenBtn.className = 'ars-btn-outline';
      reopenBtn.disabled = this.detailBusy;
      reopenBtn.appendChild(createSvgIcon(ICONS.rotateCcw, 13));
      const lbl = document.createElement('span');
      lbl.textContent = '重新打开';
      reopenBtn.appendChild(lbl);
      reopenBtn.addEventListener('click', () =>
        void this.handleUpdateStatus(remark.id, 'open'),
      );
      actions.appendChild(reopenBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ars-btn-danger-ghost';
    delBtn.disabled = this.detailBusy;
    delBtn.appendChild(createSvgIcon(ICONS.trash, 13));
    const delLbl = document.createElement('span');
    delLbl.textContent = this.deleteConfirmId === remark.id ? '确认删除？' : '删除';
    delBtn.appendChild(delLbl);
    delBtn.addEventListener('click', () => void this.handleDeleteRemark(remark.id));
    actions.appendChild(delBtn);

    footer.append(statusText, actions);
    card.appendChild(footer);
    this.detailLayer.appendChild(card);
  }

  private renderDrawer(): void {
    this.drawerLayer.replaceChildren();
    if (this.config.embedded || !this.drawerOpen || this.draft || this.activeRemarkId) {
      return;
    }

    const card = document.createElement('div');
    card.className = 'ars-card ars-drawer';

    const header = document.createElement('div');
    header.className = 'ars-card-header';
    const titleRow = document.createElement('div');
    titleRow.className = 'ars-card-title-row';

    const title = document.createElement('span');
    title.style.fontWeight = '700';
    title.textContent = `批注清单 (${this.getRouteRemarks().length})`;

    const routePill = document.createElement('span');
    routePill.className = 'ars-chip ars-chip-zinc ars-mono';
    routePill.textContent = this.currentRoute;
    titleRow.append(title, routePill);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ars-icon-btn';
    closeBtn.setAttribute('aria-label', '关闭批注清单');
    closeBtn.appendChild(createSvgIcon(ICONS.close, 15));
    closeBtn.addEventListener('click', () => {
      this.drawerOpen = false;
      this.renderDrawer();
      this.renderToolbar();
    });

    header.append(titleRow, closeBtn);
    card.appendChild(header);

    const routeRemarks = this.getRouteRemarks();
    if (routeRemarks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ars-sublabel';
      empty.style.padding = '12px 0';
      empty.textContent = '当前路由暂无批注，按 C 点选元素或按 R 框选区域。';
      card.appendChild(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'ars-drawer-list';
      for (const remark of routeRemarks) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = [
          'ars-drawer-item',
          this.activeRemarkId === remark.id ? 'is-selected' : '',
          remark.status === 'resolved' ? 'is-resolved' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const meta = document.createElement('div');
        meta.className = 'ars-card-title-row';
        const seq = document.createElement('span');
        seq.className = 'ars-chip-seq ars-mono';
        seq.textContent = `#${remark.seqNo}`;
        const cat = document.createElement('span');
        cat.className = 'ars-chip';
        cat.textContent = getCategoryLabel(remark.category);
        const sev = document.createElement('span');
        sev.className = `ars-chip ${severityChipClass(remark.severity)}`;
        sev.textContent = getSeverityLabel(remark.severity);
        const status = document.createElement('span');
        status.className = `ars-chip ${statusChipClass(remark.status)}`;
        status.textContent = getStatusLabel(remark.status);
        meta.append(seq, cat, sev, status);

        const text = document.createElement('div');
        text.className = 'ars-drawer-text';
        text.textContent =
          remark.content || `[${remark.attachments.length} 张参考图]`;

        item.append(meta, text);
        item.addEventListener('click', () => {
          this.drawerOpen = false;
          void this.focusRemark({ remarkId: remark.id });
        });
        list.appendChild(item);
      }
      card.appendChild(list);
    }

    this.drawerLayer.appendChild(card);
  }

  private renderToolbar(): void {
    this.toolbarLayer.replaceChildren();

    const bar = document.createElement('div');
    bar.className = this.config.embedded ? 'ars-toolbar is-compact' : 'ars-toolbar';

    if (this.collapsed) {
      const expandBtn = document.createElement('button');
      expandBtn.type = 'button';
      expandBtn.className = 'ars-tb-btn';
      expandBtn.title = '展开 ARS 工具栏';
      expandBtn.appendChild(createSvgIcon(ICONS.chevronLeft, 14));
      const dot = document.createElement('span');
      dot.className = 'ars-brand-dot';
      expandBtn.appendChild(dot);

      const openCount = this.getRouteRemarks().filter((r) => r.status === 'open').length;
      if (openCount > 0) {
        const count = document.createElement('span');
        count.className = 'ars-tb-count';
        count.textContent = String(openCount);
        expandBtn.appendChild(count);
      }

      expandBtn.addEventListener('click', () => {
        this.collapsed = false;
        this.renderToolbar();
      });
      bar.appendChild(expandBtn);
      this.toolbarLayer.appendChild(bar);
      return;
    }

    if (!this.config.embedded) {
      const brand = document.createElement('div');
      brand.className = 'ars-brand';
      const dot = document.createElement('span');
      dot.className = 'ars-brand-dot';
      const name = document.createElement('span');
      name.textContent = 'ARS';
      brand.append(dot, name);
      bar.appendChild(brand);

      const div1 = document.createElement('span');
      div1.className = 'ars-tb-divider';
      bar.appendChild(div1);
    }

    // Pick Element (C)
    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = this.mode === 'element' ? 'ars-tb-btn is-active' : 'ars-tb-btn';
    pickBtn.title = '点选元素 (C)';
    pickBtn.appendChild(createSvgIcon(ICONS.crosshair, 14));
    if (!this.config.embedded) {
      const lbl = document.createElement('span');
      lbl.textContent = '点选元素';
      pickBtn.appendChild(lbl);
    }
    const pickKbd = document.createElement('span');
    pickKbd.className = 'ars-tb-kbd ars-mono';
    pickKbd.textContent = 'C';
    pickBtn.appendChild(pickKbd);
    pickBtn.addEventListener('click', () => {
      this.setMode(this.mode === 'element' ? 'off' : 'element');
    });
    bar.appendChild(pickBtn);

    // Region Drag (R)
    const regionBtn = document.createElement('button');
    regionBtn.type = 'button';
    regionBtn.className = this.mode === 'region' ? 'ars-tb-btn is-active' : 'ars-tb-btn';
    regionBtn.title = '框选区域 (R)';
    regionBtn.appendChild(createSvgIcon(ICONS.region, 14));
    if (!this.config.embedded) {
      const lbl = document.createElement('span');
      lbl.textContent = '框选区域';
      regionBtn.appendChild(lbl);
    }
    const regionKbd = document.createElement('span');
    regionKbd.className = 'ars-tb-kbd ars-mono';
    regionKbd.textContent = 'R';
    regionBtn.appendChild(regionKbd);
    regionBtn.addEventListener('click', () => {
      this.setMode(this.mode === 'region' ? 'off' : 'region');
    });
    bar.appendChild(regionBtn);

    // Toggle Pins (H)
    const pinsBtn = document.createElement('button');
    pinsBtn.type = 'button';
    pinsBtn.className = this.showPins ? 'ars-tb-btn is-active' : 'ars-tb-btn';
    pinsBtn.title = '显隐钉标 (H)';
    pinsBtn.appendChild(createSvgIcon(this.showPins ? ICONS.eye : ICONS.eyeOff, 14));
    const openCount = this.getRouteRemarks().filter((r) => r.status === 'open').length;
    if (openCount > 0) {
      const count = document.createElement('span');
      count.className = 'ars-tb-count';
      count.textContent = String(openCount);
      pinsBtn.appendChild(count);
    }
    const pinsKbd = document.createElement('span');
    pinsKbd.className = 'ars-tb-kbd ars-mono';
    pinsKbd.textContent = 'H';
    pinsBtn.appendChild(pinsKbd);
    pinsBtn.addEventListener('click', () => this.setShowPins(!this.showPins));
    bar.appendChild(pinsBtn);

    if (!this.config.embedded) {
      const div2 = document.createElement('span');
      div2.className = 'ars-tb-divider';
      bar.appendChild(div2);

      const listBtn = document.createElement('button');
      listBtn.type = 'button';
      listBtn.className = this.drawerOpen ? 'ars-tb-btn is-active' : 'ars-tb-btn';
      listBtn.title = '当前路由批注清单';
      listBtn.appendChild(createSvgIcon(ICONS.list, 14));
      const routeTotal = this.getRouteRemarks().length;
      const listCount = document.createElement('span');
      listCount.textContent = String(routeTotal);
      listBtn.appendChild(listCount);
      listBtn.addEventListener('click', () => {
        this.drawerOpen = !this.drawerOpen;
        this.activeRemarkId = null;
        this.renderDrawer();
        this.renderDetailCard();
        this.renderToolbar();
      });
      bar.appendChild(listBtn);

      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'ars-tb-btn';
      refreshBtn.title = '刷新批注';
      refreshBtn.appendChild(createSvgIcon(ICONS.refresh, 14));
      refreshBtn.addEventListener('click', () => void this.refreshRemarks());
      bar.appendChild(refreshBtn);
    }

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'ars-tb-btn';
    collapseBtn.title = '收起工具栏';
    collapseBtn.appendChild(createSvgIcon(ICONS.chevronRight, 14));
    collapseBtn.addEventListener('click', () => {
      this.collapsed = true;
      this.renderToolbar();
    });
    bar.appendChild(collapseBtn);

    this.toolbarLayer.appendChild(bar);
  }

  private renderLightbox(): void {
    this.lightboxLayer.replaceChildren();
    if (!this.lightboxUrl) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'ars-lightbox';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.lightboxUrl = null;
        this.renderLightbox();
      }
    });

    const img = document.createElement('img');
    img.src = this.lightboxUrl;
    img.alt = '附件预览';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ars-lightbox-close';
    closeBtn.setAttribute('aria-label', '关闭预览');
    closeBtn.appendChild(createSvgIcon(ICONS.close, 16));
    closeBtn.addEventListener('click', () => {
      this.lightboxUrl = null;
      this.renderLightbox();
    });

    backdrop.append(img, closeBtn);
    this.lightboxLayer.appendChild(backdrop);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
    }
    document.documentElement.style.cursor = this.previousDocCursor;
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];
    this.hostEl.remove();
  }
}

export function mountArsOverlay(
  scriptEl: HTMLScriptElement | null = null,
): MountedOverlayHandle | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  if (document.getElementById(ARS_OVERLAY_ROOT_ID)) {
    return null;
  }

  const config = resolveOverlayConfig(scriptEl, window, document);
  const app = new ArsOverlayApp(config);

  return {
    destroy: () => app.destroy(),
    refresh: () => app.refreshRemarks(),
  };
}

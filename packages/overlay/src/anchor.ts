import {
  buildCssSelector,
  buildFallbackSelectors,
  extractTextExcerpt,
  findSectionTitle,
  resolveElementByAnchor,
  sampleRegionContext,
} from './selector';
import type {
  Rect,
  RemarkWithRelations,
  Scroll,
  Viewport,
  WebElementAnchor,
  WebRegionAnchor,
} from './types';

export interface ViewportRectInput {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function getViewportSnapshot(win: Window = window): Viewport {
  const width = Math.max(1, Math.round(win.innerWidth || win.document.documentElement?.clientWidth || 1024));
  const height = Math.max(1, Math.round(win.innerHeight || win.document.documentElement?.clientHeight || 768));
  const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0
    ? win.devicePixelRatio
    : undefined;

  return dpr !== undefined ? { width, height, devicePixelRatio: dpr } : { width, height };
}

export function getScrollSnapshot(win: Window = window): Scroll {
  return {
    x: Math.round(win.scrollX || win.pageXOffset || 0),
    y: Math.round(win.scrollY || win.pageYOffset || 0),
  };
}

export function viewportRectToDocumentRect(
  viewportRect: ViewportRectInput,
  scroll: Scroll,
): Rect {
  return {
    x: Math.round(viewportRect.left + scroll.x),
    y: Math.round(viewportRect.top + scroll.y),
    width: Math.max(0, Math.round(viewportRect.width)),
    height: Math.max(0, Math.round(viewportRect.height)),
  };
}

/**
 * Captures a canonical WebElementAnchor matching WebElementAnchorSchema in @ars/core/types.
 */
export function createWebElementAnchor(
  el: Element,
  win: Window = window,
): WebElementAnchor {
  const scroll = getScrollSnapshot(win);
  const viewport = getViewportSnapshot(win);
  const domRect = el.getBoundingClientRect();
  const selector = buildCssSelector(el);
  const fallbackSelectors = buildFallbackSelectors(el, selector);
  const tagName = el.tagName.toLowerCase();
  const sectionTitle = findSectionTitle(el);
  const textExcerpt = extractTextExcerpt(el);

  return {
    kind: 'web-element',
    selector,
    ...(fallbackSelectors.length > 0 ? { fallbackSelectors } : {}),
    tagName,
    ...(sectionTitle ? { sectionTitle } : {}),
    ...(textExcerpt ? { textExcerpt } : {}),
    rect: viewportRectToDocumentRect(domRect, scroll),
    viewport,
    scroll,
  };
}

/**
 * Captures a canonical WebRegionAnchor matching WebRegionAnchorSchema in @ars/core/types.
 */
export function createWebRegionAnchor(
  viewportRect: ViewportRectInput,
  win: Window = window,
  doc: Document = win.document,
): WebRegionAnchor {
  const scroll = getScrollSnapshot(win);
  const viewport = getViewportSnapshot(win);
  const sampled = sampleRegionContext(
    {
      left: viewportRect.left,
      top: viewportRect.top,
      right: viewportRect.left + viewportRect.width,
      bottom: viewportRect.top + viewportRect.height,
    },
    doc,
  );

  return {
    kind: 'web-region',
    ...(sampled.selector ? { selector: sampled.selector } : {}),
    ...(sampled.sectionTitle ? { sectionTitle: sampled.sectionTitle } : {}),
    ...(sampled.textExcerpt ? { textExcerpt: sampled.textExcerpt } : {}),
    rect: viewportRectToDocumentRect(viewportRect, scroll),
    viewport,
    scroll,
  };
}

export interface ResolvedPinRect {
  /** Document-space rect */
  docRect: Rect;
  /** Viewport-space rect */
  viewportRect: Rect;
  liveElement: Element | null;
}

/**
 * Resolves the current document and viewport coordinates for a web remark pin.
 * For `web-element` anchors, prefers live DOM element bounding box so pins stay
 * aligned across responsive layout shifts, falling back to stored `anchor.rect`.
 */
export function resolveRemarkPinRect(
  remark: RemarkWithRelations,
  doc: Document = document,
  win: Window = window,
): ResolvedPinRect | null {
  const scroll = getScrollSnapshot(win);
  const anchor = remark.anchor;

  if (anchor.kind === 'web-element') {
    const liveEl = resolveElementByAnchor(anchor, doc);
    if (liveEl) {
      const r = liveEl.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        const viewportRect: Rect = {
          x: r.left,
          y: r.top,
          width: Math.max(0, r.width),
          height: Math.max(0, r.height),
        };
        return {
          docRect: {
            x: r.left + scroll.x,
            y: r.top + scroll.y,
            width: Math.max(0, r.width),
            height: Math.max(0, r.height),
          },
          viewportRect,
          liveElement: liveEl,
        };
      }
    }
    return {
      docRect: anchor.rect,
      viewportRect: {
        x: anchor.rect.x - scroll.x,
        y: anchor.rect.y - scroll.y,
        width: anchor.rect.width,
        height: anchor.rect.height,
      },
      liveElement: null,
    };
  }

  if (anchor.kind === 'web-region') {
    return {
      docRect: anchor.rect,
      viewportRect: {
        x: anchor.rect.x - scroll.x,
        y: anchor.rect.y - scroll.y,
        width: anchor.rect.width,
        height: anchor.rect.height,
      },
      liveElement: null,
    };
  }

  if (anchor.kind === 'web-page') {
    const docRect: Rect = { x: 24, y: 24, width: 0, height: 0 };
    return {
      docRect,
      viewportRect: {
        x: docRect.x - scroll.x,
        y: docRect.y - scroll.y,
        width: 0,
        height: 0,
      },
      liveElement: null,
    };
  }

  return null;
}

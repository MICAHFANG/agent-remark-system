import { ARS_OVERLAY_ROOT_ID, type WebElementAnchor } from './types';

/**
 * Escapes a CSS identifier safely, falling back when CSS.escape is unavailable (e.g. jsdom).
 */
export function escapeCssIdent(value: string): string {
  if (typeof globalThis.CSS !== 'undefined' && typeof globalThis.CSS.escape === 'function') {
    return globalThis.CSS.escape(value);
  }
  return value.replace(/([!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~\s])/g, '\\$1');
}

/**
 * Returns true if the node belongs to the ARS Shadow DOM overlay host or sits inside it.
 */
export function isOverlayElement(node: Node | null): boolean {
  if (!node) return false;

  const root = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
  if (root && 'host' in root) {
    const host = (root as ShadowRoot).host;
    if (host instanceof Element && host.id === ARS_OVERLAY_ROOT_ID) {
      return true;
    }
  }

  let current: Node | null = node;
  while (current) {
    if (current instanceof Element && current.id === ARS_OVERLAY_ROOT_ID) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}

function isUsableClass(cls: string): boolean {
  if (!cls || cls.length > 36) return false;
  // Skip Tailwind pseudo/responsive/arbitrary utility tokens that create noisy or invalid selectors
  if (cls.includes(':') || cls.includes('[') || cls.includes(']') || cls.includes('/')) {
    return false;
  }
  return true;
}

function buildNthOfTypeSegment(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  if (!parent) return tag;
  const siblings = Array.from(parent.children).filter(
    (child) => child.tagName === el.tagName,
  );
  if (siblings.length <= 1) return tag;
  const index = siblings.indexOf(el) + 1;
  return `${tag}:nth-of-type(${index})`;
}

/**
 * Builds a concise, resilient CSS selector for a DOM element.
 */
export function buildCssSelector(el: Element): string {
  if (el.id && el.id !== ARS_OVERLAY_ROOT_ID) {
    return `#${escapeCssIdent(el.id)}`;
  }

  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && current.nodeType === 1 && depth < 5) {
    const tag = current.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body') break;

    if (current.id && current.id !== ARS_OVERLAY_ROOT_ID) {
      parts.unshift(`#${escapeCssIdent(current.id)}`);
      break;
    }

    const testId =
      current.getAttribute('data-testid') ?? current.getAttribute('data-test-id');
    if (testId) {
      const attrName = current.hasAttribute('data-testid') ? 'data-testid' : 'data-test-id';
      parts.unshift(`[${attrName}="${escapeCssIdent(testId)}"]`);
      break;
    }

    const classes = Array.from(current.classList).filter(isUsableClass).slice(0, 2);
    let segment = tag;
    if (classes.length > 0) {
      segment += `.${classes.map((c) => escapeCssIdent(c)).join('.')}`;
    } else {
      segment = buildNthOfTypeSegment(current);
    }

    parts.unshift(segment);
    current = current.parentElement;
    depth += 1;
  }

  return parts.join(' > ') || el.tagName.toLowerCase();
}

/**
 * Builds secondary structural selectors for re-anchoring when classes change.
 */
export function buildFallbackSelectors(el: Element, primarySelector: string): string[] {
  const fallbacks: string[] = [];

  const testId = el.getAttribute('data-testid') ?? el.getAttribute('data-test-id');
  if (testId) {
    const attrName = el.hasAttribute('data-testid') ? 'data-testid' : 'data-test-id';
    const sel = `[${attrName}="${escapeCssIdent(testId)}"]`;
    if (sel !== primarySelector) fallbacks.push(sel);
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim().length > 0 && ariaLabel.length <= 80) {
    const escaped = ariaLabel.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const sel = `${el.tagName.toLowerCase()}[aria-label="${escaped}"]`;
    if (sel !== primarySelector) fallbacks.push(sel);
  }

  // Structural nth-of-type path up to 6 levels
  const structuralParts: string[] = [];
  let current: Element | null = el;
  let depth = 0;
  while (current && current.nodeType === 1 && depth < 6) {
    const tag = current.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body') break;
    if (current.id && current.id !== ARS_OVERLAY_ROOT_ID) {
      structuralParts.unshift(`#${escapeCssIdent(current.id)}`);
      break;
    }
    structuralParts.unshift(buildNthOfTypeSegment(current));
    current = current.parentElement;
    depth += 1;
  }
  const structural = structuralParts.join(' > ');
  if (structural && structural !== primarySelector && !fallbacks.includes(structural)) {
    fallbacks.push(structural);
  }

  return fallbacks.slice(0, 3);
}

/**
 * Extracts a compact human-readable excerpt from an element.
 */
export function extractTextExcerpt(el: Element): string {
  const raw = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (raw) return raw.slice(0, 120);

  if (el.tagName === 'IMG') {
    const alt = el.getAttribute('alt')?.trim();
    if (alt) return `[image] ${alt.slice(0, 100)}`;
  }

  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel.slice(0, 120);

  const placeholder = el.getAttribute('placeholder')?.trim();
  if (placeholder) return `[placeholder] ${placeholder.slice(0, 100)}`;

  return '';
}

/**
 * Finds the nearest section heading (h1-h4) inside the containing landmark.
 */
export function findSectionTitle(el: Element): string {
  const section = el.closest('section, header, footer, main, article, aside, nav');
  if (!section) return '';
  const heading = section.querySelector('h1, h2, h3, h4');
  if (!heading || isOverlayElement(heading)) return '';
  return (heading.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
}

/**
 * Resolves a WebElementAnchor back to a live DOM element, ignoring the overlay root.
 */
export function resolveElementByAnchor(
  anchor: Pick<WebElementAnchor, 'selector' | 'fallbackSelectors'>,
  doc: Document = document,
): Element | null {
  const candidates = [anchor.selector, ...(anchor.fallbackSelectors ?? [])];
  for (const selector of candidates) {
    if (!selector) continue;
    try {
      const matched = doc.querySelector(selector);
      if (matched && !isOverlayElement(matched)) {
        return matched;
      }
    } catch {
      // Invalid CSS selector; try next fallback
    }
  }
  return null;
}

export interface RegionSampleResult {
  selector?: string;
  sectionTitle?: string;
  textExcerpt?: string;
}

/**
 * Samples representative host DOM elements intersecting a dragged viewport rectangle.
 */
export function sampleRegionContext(
  viewportRect: { left: number; top: number; right: number; bottom: number },
  doc: Document = document,
): RegionSampleResult {
  const selectors: string[] = [];
  let sectionTitle = '';
  let textExcerpt = '';

  const candidates = doc.querySelectorAll(
    'main section, main h1, main h2, main h3, section, article, header, footer, button, a, img, [data-testid]',
  );

  for (const el of candidates) {
    if (isOverlayElement(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) continue;

    const intersects =
      r.right >= viewportRect.left &&
      r.left <= viewportRect.right &&
      r.bottom >= viewportRect.top &&
      r.top <= viewportRect.bottom;
    if (!intersects) continue;

    if (!sectionTitle && (el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3')) {
      sectionTitle = extractTextExcerpt(el).slice(0, 80);
    }

    if (!textExcerpt) {
      const excerpt = extractTextExcerpt(el);
      if (excerpt) textExcerpt = excerpt.slice(0, 120);
    }

    const sel = buildCssSelector(el);
    if (sel && !selectors.includes(sel)) {
      selectors.push(sel);
    }
    if (selectors.length >= 3 && sectionTitle && textExcerpt) break;
  }

  return {
    ...(selectors[0] ? { selector: selectors[0] } : {}),
    ...(sectionTitle ? { sectionTitle } : {}),
    ...(textExcerpt ? { textExcerpt } : {}),
  };
}

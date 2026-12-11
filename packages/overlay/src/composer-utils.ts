export type PopoverPlacement = 'right' | 'left' | 'bottom' | 'top';

export interface AnchorBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size2D {
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface SmartPopoverOptions {
  margin?: number;
  gap?: number;
}

export interface SmartPopoverPosition {
  left: number;
  top: number;
  placement: PopoverPlacement;
  anchorPoint: Point2D;
  popoverPoint: Point2D;
}

export type CommandMenuKind = 'category' | 'priority';

export interface CommandTriggerMatch {
  kind: CommandMenuKind;
  token: string;
  start: number;
  end: number;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function clampWithInset(value: number, min: number, max: number, inset = 16): number {
  if (max - min <= inset * 2) {
    return (min + max) / 2;
  }
  return clamp(value, min + inset, max - inset);
}

/**
 * Computes the nearest viewport-clamped popover position relative to an anchor
 * bounding box in viewport coordinates.
 * Preference order: right -> left -> bottom -> top, clamped to `margin` (default 12px).
 */
export function computeSmartPopoverPosition(
  anchorRect: AnchorBox,
  popoverSize: Size2D,
  viewportSize: Size2D,
  options: SmartPopoverOptions = {},
): SmartPopoverPosition {
  const margin = options.margin ?? 12;
  const gap = options.gap ?? 14;

  const vw = Math.max(1, viewportSize.width);
  const vh = Math.max(1, viewportSize.height);
  const pw = Math.max(1, popoverSize.width);
  const ph = Math.max(1, popoverSize.height);

  const ax1 = anchorRect.x;
  const ay1 = anchorRect.y;
  const ax2 = anchorRect.x + Math.max(0, anchorRect.width);
  const ay2 = anchorRect.y + Math.max(0, anchorRect.height);

  const visX1 = clamp(ax1, 0, vw);
  const visX2 = clamp(ax2, 0, vw);
  const visY1 = clamp(ay1, 0, vh);
  const visY2 = clamp(ay2, 0, vh);
  const visCenterX = (visX1 + visX2) / 2;
  const visCenterY = (visY1 + visY2) / 2;

  const rightSpace = vw - margin - (ax2 + gap);
  const leftSpace = ax1 - gap - margin;
  const bottomSpace = vh - margin - (ay2 + gap);
  const topSpace = ay1 - gap - margin;

  let placement: PopoverPlacement;
  if (rightSpace >= pw) {
    placement = 'right';
  } else if (leftSpace >= pw) {
    placement = 'left';
  } else if (bottomSpace >= ph) {
    placement = 'bottom';
  } else if (topSpace >= ph) {
    placement = 'top';
  } else {
    // None of the four sides strictly fits: choose the side with minimal overflow
    // (tie-breaking by right -> left -> bottom -> top).
    const candidates: Array<{ side: PopoverPlacement; slack: number }> = [
      { side: 'right', slack: rightSpace - pw },
      { side: 'left', slack: leftSpace - pw },
      { side: 'bottom', slack: bottomSpace - ph },
      { side: 'top', slack: topSpace - ph },
    ];
    candidates.sort((a, b) => b.slack - a.slack);
    placement = candidates[0]!.side;
  }

  const maxLeft = Math.max(margin, vw - pw - margin);
  const maxTop = Math.max(margin, vh - ph - margin);

  let left: number;
  let top: number;

  switch (placement) {
    case 'right':
      left = clamp(ax2 + gap, margin, maxLeft);
      top = clamp(visCenterY - ph / 2, margin, maxTop);
      break;
    case 'left':
      left = clamp(ax1 - gap - pw, margin, maxLeft);
      top = clamp(visCenterY - ph / 2, margin, maxTop);
      break;
    case 'bottom':
      left = clamp(visCenterX - pw / 2, margin, maxLeft);
      top = clamp(ay2 + gap, margin, maxTop);
      break;
    case 'top':
      left = clamp(visCenterX - pw / 2, margin, maxLeft);
      top = clamp(ay1 - gap - ph, margin, maxTop);
      break;
  }

  left = Math.round(left);
  top = Math.round(top);

  const popCenterX = left + pw / 2;
  const popCenterY = top + ph / 2;

  let anchorPoint: Point2D;
  let popoverPoint: Point2D;

  switch (placement) {
    case 'right': {
      const anchorY = clamp(popCenterY, visY1, visY2);
      anchorPoint = { x: Math.round(clamp(ax2, 0, vw)), y: Math.round(anchorY) };
      popoverPoint = {
        x: left,
        y: Math.round(clampWithInset(anchorY, top, top + ph)),
      };
      break;
    }
    case 'left': {
      const anchorY = clamp(popCenterY, visY1, visY2);
      anchorPoint = { x: Math.round(clamp(ax1, 0, vw)), y: Math.round(anchorY) };
      popoverPoint = {
        x: Math.round(left + pw),
        y: Math.round(clampWithInset(anchorY, top, top + ph)),
      };
      break;
    }
    case 'bottom': {
      const anchorX = clamp(popCenterX, visX1, visX2);
      anchorPoint = { x: Math.round(anchorX), y: Math.round(clamp(ay2, 0, vh)) };
      popoverPoint = {
        x: Math.round(clampWithInset(anchorX, left, left + pw)),
        y: top,
      };
      break;
    }
    case 'top': {
      const anchorX = clamp(popCenterX, visX1, visX2);
      anchorPoint = { x: Math.round(anchorX), y: Math.round(clamp(ay1, 0, vh)) };
      popoverPoint = {
        x: Math.round(clampWithInset(anchorX, left, left + pw)),
        y: Math.round(top + ph),
      };
      break;
    }
  }

  return {
    left,
    top,
    placement,
    anchorPoint,
    popoverPoint,
  };
}

const CATEGORY_TRIGGER_RE = /(?:^|\s)(\/?c)$/;
const PRIORITY_TRIGGER_RE = /(?:^|\s)(\/?p)$/;

/**
 * Detects a standalone `c`, `/c`, `p`, or `/p` command trigger right before the caret.
 * Returns null while IME composition is active so pinyin input never misfires.
 */
export function detectCommandTrigger(
  text: string,
  caretPos: number,
  isComposing = false,
): CommandTriggerMatch | null {
  if (isComposing) return null;
  const safeCaret = Math.max(0, Math.min(caretPos, text.length));
  const nextChar = text[safeCaret];
  if (nextChar !== undefined && !/\s/.test(nextChar)) {
    return null;
  }
  const prefix = text.slice(0, safeCaret);

  const catMatch = CATEGORY_TRIGGER_RE.exec(prefix);
  if (catMatch && catMatch[1]) {
    const token = catMatch[1];
    return {
      kind: 'category',
      token,
      start: safeCaret - token.length,
      end: safeCaret,
    };
  }

  const prioMatch = PRIORITY_TRIGGER_RE.exec(prefix);
  if (prioMatch && prioMatch[1]) {
    const token = prioMatch[1];
    return {
      kind: 'priority',
      token,
      start: safeCaret - token.length,
      end: safeCaret,
    };
  }

  return null;
}

/**
 * Removes the matched command trigger token (`c` / `/c` / `p` / `/p`) cleanly
 * without leaving dangling trailing spaces or double spaces.
 */
export function stripCommandTrigger(
  text: string,
  trigger: CommandTriggerMatch,
): { value: string; caretPos: number } {
  let before = text.slice(0, trigger.start);
  const after = text.slice(trigger.end);

  if (
    (before.endsWith(' ') || before.endsWith('\t')) &&
    (after.length === 0 ||
      after.startsWith(' ') ||
      after.startsWith('\t') ||
      after.startsWith('\n'))
  ) {
    before = before.slice(0, -1);
  }

  return {
    value: before + after,
    caretPos: before.length,
  };
}

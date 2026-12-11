export type PopoverPlacement = 'right' | 'left' | 'bottom' | 'top';

export interface BoxRect {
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

export interface SmartPopoverLayout {
  left: number;
  top: number;
  placement: PopoverPlacement;
  /** Pulsing beacon point on the anchor's nearest edge */
  anchorPoint: Point2D;
  /** Tether end point on the composer card's nearest edge */
  cardPoint: Point2D;
}

export interface SmartPopoverOptions {
  gap?: number;
  margin?: number;
}

export type ComposerCommandKind = 'category' | 'severity';

export interface CommandTriggerMatch {
  kind: ComposerCommandKind;
  token: string;
  startIndex: number;
  endIndex: number;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Pure nearest-anchor placement helper (`right -> left -> bottom -> top`, clamped inside viewport).
 * Returns the clamped card coordinates plus anchor/card connection points for the visual tether.
 */
export function computeSmartPopoverPosition(
  anchorRect: BoxRect,
  popoverSize: Size2D,
  viewportSize: Size2D,
  options?: SmartPopoverOptions,
): SmartPopoverLayout {
  const gap = options?.gap ?? 18;
  const margin = options?.margin ?? 12;

  const vw = Math.max(viewportSize.width, popoverSize.width + margin * 2);
  const vh = Math.max(viewportSize.height, popoverSize.height + margin * 2);

  const aLeft = anchorRect.x;
  const aTop = anchorRect.y;
  const aRight = anchorRect.x + anchorRect.width;
  const aBottom = anchorRect.y + anchorRect.height;
  const acx = aLeft + anchorRect.width / 2;
  const acy = aTop + anchorRect.height / 2;

  const rightSpace = vw - margin - (aRight + gap);
  const leftSpace = aLeft - gap - margin;
  const bottomSpace = vh - margin - (aBottom + gap);
  const topSpace = aTop - gap - margin;

  let placement: PopoverPlacement;
  if (rightSpace >= popoverSize.width) {
    placement = 'right';
  } else if (leftSpace >= popoverSize.width) {
    placement = 'left';
  } else if (bottomSpace >= popoverSize.height) {
    placement = 'bottom';
  } else if (topSpace >= popoverSize.height) {
    placement = 'top';
  } else {
    // Pick the side with the best available fit ratio (preserving priority on ties)
    const candidates: ReadonlyArray<{ side: PopoverPlacement; ratio: number }> = [
      { side: 'right', ratio: rightSpace / Math.max(popoverSize.width, 1) },
      { side: 'left', ratio: leftSpace / Math.max(popoverSize.width, 1) },
      { side: 'bottom', ratio: bottomSpace / Math.max(popoverSize.height, 1) },
      { side: 'top', ratio: topSpace / Math.max(popoverSize.height, 1) },
    ];
    let best = candidates[0]!;
    for (const candidate of candidates.slice(1)) {
      if (candidate.ratio > best.ratio) {
        best = candidate;
      }
    }
    placement = best.side;
  }

  let rawLeft = 0;
  let rawTop = 0;
  const verticalBias = Math.min(64, popoverSize.height * 0.34);

  switch (placement) {
    case 'right':
      rawLeft = aRight + gap;
      rawTop = acy - verticalBias;
      break;
    case 'left':
      rawLeft = aLeft - gap - popoverSize.width;
      rawTop = acy - verticalBias;
      break;
    case 'bottom':
      rawLeft = acx - popoverSize.width / 2;
      rawTop = aBottom + gap;
      break;
    case 'top':
      rawLeft = acx - popoverSize.width / 2;
      rawTop = aTop - gap - popoverSize.height;
      break;
  }

  const left = clampNumber(rawLeft, margin, vw - popoverSize.width - margin);
  const top = clampNumber(rawTop, margin, vh - popoverSize.height - margin);

  // Compute anchor beacon & card edge tether points
  let anchorPoint: Point2D;
  let cardPoint: Point2D;

  switch (placement) {
    case 'right':
      anchorPoint = { x: aRight, y: acy };
      cardPoint = {
        x: left,
        y: clampNumber(acy, top + 18, top + popoverSize.height - 18),
      };
      break;
    case 'left':
      anchorPoint = { x: aLeft, y: acy };
      cardPoint = {
        x: left + popoverSize.width,
        y: clampNumber(acy, top + 18, top + popoverSize.height - 18),
      };
      break;
    case 'bottom':
      anchorPoint = { x: acx, y: aBottom };
      cardPoint = {
        x: clampNumber(acx, left + 18, left + popoverSize.width - 18),
        y: top,
      };
      break;
    case 'top':
      anchorPoint = { x: acx, y: aTop };
      cardPoint = {
        x: clampNumber(acx, left + 18, left + popoverSize.width - 18),
        y: top + popoverSize.height,
      };
      break;
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    placement,
    anchorPoint: {
      x: Math.round(anchorPoint.x),
      y: Math.round(anchorPoint.y),
    },
    cardPoint: {
      x: Math.round(cardPoint.x),
      y: Math.round(cardPoint.y),
    },
  };
}

const COMMAND_TRIGGER_RE = /(?:^|\s)(\/?[cp])$/;

/**
 * Detects standalone `c` / `/c` (category) or `p` / `/p` (priority) command triggers
 * immediately before the caret (at text start, line start, or after whitespace).
 * Non-standalone words like `css` or `padding` return `null`.
 */
export function detectComposerCommandTrigger(
  text: string,
  caretIndex: number,
): CommandTriggerMatch | null {
  const safeCaret = clampNumber(caretIndex, 0, text.length);
  const nextChar = text[safeCaret];
  if (nextChar !== undefined && !/\s/.test(nextChar)) {
    return null;
  }

  const beforeCaret = text.slice(0, safeCaret);
  const match = COMMAND_TRIGGER_RE.exec(beforeCaret);
  if (!match || !match[1]) {
    return null;
  }

  const token = match[1];
  const kind: ComposerCommandKind =
    token === 'c' || token === '/c' ? 'category' : 'severity';

  return {
    kind,
    token,
    startIndex: safeCaret - token.length,
    endIndex: safeCaret,
  };
}

/**
 * Strips the matched trigger token from `text` and returns the updated string and caret offset.
 */
export function stripCommandTrigger(
  text: string,
  match: CommandTriggerMatch,
): { nextText: string; nextCaret: number } {
  const before = text.slice(0, match.startIndex);
  const after = text.slice(match.endIndex);
  return {
    nextText: `${before}${after}`,
    nextCaret: before.length,
  };
}

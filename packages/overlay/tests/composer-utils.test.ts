import { describe, expect, it } from 'vitest';
import {
  computeSmartPopoverPosition,
  detectCommandTrigger,
  stripCommandTrigger,
} from '../src/composer-utils';

describe('computeSmartPopoverPosition', () => {
  const popoverSize = { width: 352, height: 210 };
  const viewport = { width: 1200, height: 800 };

  it('prefers placing to the right when right side fits', () => {
    const pos = computeSmartPopoverPosition(
      { x: 100, y: 300, width: 140, height: 40 },
      popoverSize,
      viewport,
    );

    expect(pos.placement).toBe('right');
    expect(pos.left).toBe(254); // 100 + 140 + 14
    expect(pos.top).toBe(215); // centered vertically on anchor (320 - 105)
    expect(pos.anchorPoint.x).toBe(240);
    expect(pos.popoverPoint.x).toBe(pos.left);
  });

  it('flips to the left when right side does not fit', () => {
    const pos = computeSmartPopoverPosition(
      { x: 960, y: 300, width: 180, height: 40 },
      popoverSize,
      viewport,
    );

    expect(pos.placement).toBe('left');
    expect(pos.left).toBe(594); // 960 - 14 - 352
    expect(pos.anchorPoint.x).toBe(960);
    expect(pos.popoverPoint.x).toBe(pos.left + popoverSize.width);
  });

  it('flips to the bottom when neither right nor left fits', () => {
    const pos = computeSmartPopoverPosition(
      { x: 200, y: 80, width: 800, height: 60 },
      popoverSize,
      viewport,
    );

    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBe(154); // 80 + 60 + 14
    expect(pos.anchorPoint.y).toBe(140);
    expect(pos.popoverPoint.y).toBe(pos.top);
  });

  it('flips to the top when right, left, and bottom do not fit', () => {
    const pos = computeSmartPopoverPosition(
      { x: 200, y: 640, width: 800, height: 100 },
      popoverSize,
      viewport,
    );

    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(416); // 640 - 14 - 210
    expect(pos.anchorPoint.y).toBe(640);
    expect(pos.popoverPoint.y).toBe(pos.top + popoverSize.height);
  });

  it('clamps strictly to 12px viewport margin when anchor is huge or near edges', () => {
    const pos = computeSmartPopoverPosition(
      { x: 10, y: 10, width: 1180, height: 780 },
      popoverSize,
      viewport,
    );

    expect(pos.left).toBeGreaterThanOrEqual(12);
    expect(pos.top).toBeGreaterThanOrEqual(12);
    expect(pos.left + popoverSize.width).toBeLessThanOrEqual(viewport.width - 12);
    expect(pos.top + popoverSize.height).toBeLessThanOrEqual(viewport.height - 12);
  });

  it('clamps vertical position to 12px top/bottom margins on side placement', () => {
    const topEdge = computeSmartPopoverPosition(
      { x: 40, y: 10, width: 100, height: 24 },
      popoverSize,
      viewport,
    );
    expect(topEdge.placement).toBe('right');
    expect(topEdge.top).toBe(12);

    const bottomEdge = computeSmartPopoverPosition(
      { x: 40, y: 760, width: 100, height: 24 },
      popoverSize,
      viewport,
    );
    expect(bottomEdge.placement).toBe('right');
    expect(bottomEdge.top).toBe(viewport.height - popoverSize.height - 12);
  });
});

describe('detectCommandTrigger & stripCommandTrigger', () => {
  it('triggers on standalone c, /c, p, /p at start, after space, or after newline', () => {
    expect(detectCommandTrigger('c', 1)).toEqual({
      kind: 'category',
      token: 'c',
      start: 0,
      end: 1,
    });
    expect(detectCommandTrigger('/c', 2)).toEqual({
      kind: 'category',
      token: '/c',
      start: 0,
      end: 2,
    });
    expect(detectCommandTrigger('按钮间距太大 p', 8)).toEqual({
      kind: 'priority',
      token: 'p',
      start: 7,
      end: 8,
    });
    expect(detectCommandTrigger('第一行\n/p', 6)).toEqual({
      kind: 'priority',
      token: '/p',
      start: 4,
      end: 6,
    });
  });

  it('ignores normal words like css, padding, cs, pa, trailing space, and IME composing', () => {
    expect(detectCommandTrigger('cs', 2)).toBeNull();
    expect(detectCommandTrigger('css', 3)).toBeNull();
    expect(detectCommandTrigger('pa', 2)).toBeNull();
    expect(detectCommandTrigger('padding', 7)).toBeNull();
    expect(detectCommandTrigger('abc', 3)).toBeNull();
    expect(detectCommandTrigger('c ', 2)).toBeNull();
    expect(detectCommandTrigger('p ', 2)).toBeNull();
    expect(detectCommandTrigger('c', 1, true)).toBeNull();
    expect(detectCommandTrigger('/p', 2, true)).toBeNull();
    // Caret placed mid-word (e.g. "c|ss" or "p|adding") must not trigger
    expect(detectCommandTrigger('css', 1)).toBeNull();
    expect(detectCommandTrigger('padding', 1)).toBeNull();
  });

  it('strips matched trigger token cleanly without leaving stray spaces', () => {
    const t1 = detectCommandTrigger('c', 1)!;
    expect(stripCommandTrigger('c', t1)).toEqual({ value: '', caretPos: 0 });

    const t2 = detectCommandTrigger('间距不对 c', 6)!;
    expect(stripCommandTrigger('间距不对 c', t2)).toEqual({
      value: '间距不对',
      caretPos: 4,
    });

    const t3 = detectCommandTrigger('间距不对 /p 偏左', 7)!;
    expect(stripCommandTrigger('间距不对 /p 偏左', t3)).toEqual({
      value: '间距不对 偏左',
      caretPos: 4,
    });

    const t4 = detectCommandTrigger('第一行\n/c', 6)!;
    expect(stripCommandTrigger('第一行\n/c', t4)).toEqual({
      value: '第一行\n',
      caretPos: 4,
    });
  });
});

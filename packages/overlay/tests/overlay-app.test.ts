import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountArsOverlay, type MountedOverlayHandle } from '../src/overlay-app';
import { ARS_OVERLAY_ROOT_ID } from '../src/types';

describe('mountArsOverlay Shadow DOM integration', () => {
  let handle: MountedOverlayHandle | null = null;

  beforeEach(() => {
    document.body.innerHTML = `<main><button id="target-btn">Click me</button></main>`;
    const btn = document.getElementById('target-btn')!;
    btn.getBoundingClientRect = () =>
      ({ left: 20, top: 40, width: 120, height: 36, right: 140, bottom: 76 } as DOMRect);
  });

  afterEach(() => {
    handle?.destroy();
    handle = null;
    vi.restoreAllMocks();
  });

  it('mounts strictly inside #__ars-overlay-root__ Shadow DOM and handles shortcuts + REST flow', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/targets') && method === 'GET') {
        return new Response(
          JSON.stringify({
            targets: [
              {
                id: 'tgt_web_1',
                kind: 'web',
                title: 'Test App',
                ref: 'http://localhost:3333',
                meta: { kind: 'web', baseUrl: 'http://localhost:3333' },
                createdAt: '2026-12-11T00:00:00Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.startsWith('http://localhost:4321/api/remarks') && method === 'GET') {
        return new Response(
          JSON.stringify({
            remarks: [],
            counts: { open: 0, in_progress: 0, resolved: 0, dismissed: 0, total: 0 },
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/api/remarks') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            remark: {
              id: 'rem_new_1',
              seqNo: 1,
              targetId: body.targetId,
              status: 'open',
              category: body.category,
              severity: body.severity,
              routeOrRef: body.routeOrRef,
              anchorType: 'element',
              anchor: body.anchor,
              content: body.content,
              agentReply: null,
              createdAt: '2026-12-11T00:00:00Z',
              updatedAt: '2026-12-11T00:00:00Z',
              resolvedAt: null,
              target: null,
              attachments: [],
            },
          }),
          { status: 201 },
        );
      }

      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const script = document.createElement('script');
    script.setAttribute('data-ars-api', 'http://localhost:4321');
    script.setAttribute('data-ars-embed', '1');

    handle = mountArsOverlay(script);
    expect(handle).not.toBeNull();

    const host = document.getElementById(ARS_OVERLAY_ROOT_ID);
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).not.toBeNull();
    // No light DOM children on host or extra style tags in document.head
    expect(host?.children.length).toBe(0);
    expect(document.head.querySelectorAll('style').length).toBe(0);

    // Activate element mode via keyboard shortcut 'c'
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    const shadow = host!.shadowRoot!;
    const pickBtn = shadow.querySelector('button[title="点选元素 (C)"]');
    expect(pickBtn?.classList.contains('is-active')).toBe(true);

    // Mock elementFromPoint to return host button
    const targetBtn = document.getElementById('target-btn')!;
    document.elementFromPoint = () => targetBtn;

    targetBtn.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }),
    );

    const textarea = shadow.querySelector('textarea') as HTMLTextAreaElement | null;
    expect(textarea).not.toBeNull();

    // Typing 'c' inside Shadow DOM textarea must NOT toggle element mode
    textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true, composed: true }));
    expect(shadow.querySelector('textarea')).not.toBeNull();

    textarea!.value = 'Increase button horizontal padding';
    textarea!.dispatchEvent(new Event('input', { bubbles: true }));
    textarea!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }),
    );

    // Wait for async fetch chain
    await vi.waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter(
        ([u, init]) => String(u).endsWith('/api/remarks') && init?.method === 'POST',
      );
      expect(postCalls.length).toBe(1);
    });
  });

  it('ignores workbench postMessage events not originating from window.parent when embedded in an iframe', () => {
    const fakeParent = { postMessage: vi.fn() } as unknown as Window;
    const originalParent = window.parent;
    Object.defineProperty(window, 'parent', { configurable: true, value: fakeParent });

    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ targets: [], remarks: [] }), { status: 200 })),
      );
      const script = document.createElement('script');
      script.setAttribute('data-ars-embed', '1');
      handle = mountArsOverlay(script);
      const shadow = document.getElementById(ARS_OVERLAY_ROOT_ID)!.shadowRoot!;

      // Unrelated source should be ignored
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'ars-workbench', type: 'ars:set-mode', payload: { mode: 'element' } },
          source: window,
          origin: 'http://evil.example',
        }),
      );
      expect(shadow.querySelector('button[title="点选元素 (C)"]')?.classList.contains('is-active')).toBe(false);

      // Actual window.parent should be accepted
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'ars-workbench', type: 'ars:set-mode', payload: { mode: 'element' } },
          source: fakeParent,
          origin: 'http://localhost:4321',
        }),
      );
      expect(shadow.querySelector('button[title="点选元素 (C)"]')?.classList.contains('is-active')).toBe(true);
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: originalParent });
    }
  });

  it('renders unified input composer with + button, button-embedded ⌘↵, nearest-anchor guidance, and c/p command menu', async () => {
    const submittedPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/targets') && method === 'GET') {
        return new Response(
          JSON.stringify({
            targets: [
              {
                id: 'tgt_web_1',
                kind: 'web',
                title: 'Test App',
                ref: 'http://localhost:3333',
                meta: { kind: 'web', baseUrl: 'http://localhost:3333' },
                createdAt: '2026-12-11T00:00:00Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/remarks') && method === 'GET') {
        return new Response(
          JSON.stringify({
            remarks: [],
            counts: { open: 0, in_progress: 0, resolved: 0, dismissed: 0, total: 0 },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/remarks') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        submittedPayloads.push(body);
        return new Response(
          JSON.stringify({
            remark: {
              id: 'rem_new_2',
              seqNo: 1,
              targetId: body.targetId,
              status: 'open',
              category: body.category,
              severity: body.severity,
              routeOrRef: body.routeOrRef,
              anchorType: 'element',
              anchor: body.anchor,
              content: body.content,
              agentReply: null,
              createdAt: '2026-12-11T00:00:00Z',
              updatedAt: '2026-12-11T00:00:00Z',
              resolvedAt: null,
              target: null,
              attachments: [],
            },
          }),
          { status: 201 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const script = document.createElement('script');
    script.setAttribute('data-ars-api', 'http://localhost:4321');
    script.setAttribute('data-ars-embed', '1');
    handle = mountArsOverlay(script);

    const shadow = document.getElementById(ARS_OVERLAY_ROOT_ID)!.shadowRoot!;
    const targetBtn = document.getElementById('target-btn')!;
    document.elementFromPoint = () => targetBtn;

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    targetBtn.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }),
    );

    // Always-visible category/severity rows should be absent
    expect(shadow.querySelector('[data-role="categories"]')).toBeNull();
    expect(shadow.querySelector('[data-role="severities"]')).toBeNull();

    // Nearest-anchor composer, pulsing beacon, and hairline SVG tether should exist
    const composer = shadow.querySelector('[data-role="composer-card"]') as HTMLElement | null;
    expect(composer).not.toBeNull();
    expect(composer?.dataset.placement).toBe('right');
    expect(shadow.querySelector('[data-role="anchor-beacon"]')).not.toBeNull();
    expect(shadow.querySelector('svg.ars-composer-tether path')).not.toBeNull();

    // Unified input box with + icon button & compact meta pills
    expect(shadow.querySelector('[data-role="unified-input"]')).not.toBeNull();
    const addImgBtn = shadow.querySelector('[data-role="composer-add-image"]') as HTMLButtonElement | null;
    expect(addImgBtn).not.toBeNull();
    expect(addImgBtn?.title).toContain('上传参考图');

    // Footer submit button embeds ⌘↵ badge directly
    const submitBtn = shadow.querySelector('[data-role="composer-submit"]') as HTMLButtonElement | null;
    expect(submitBtn).not.toBeNull();
    expect(submitBtn?.textContent).toContain('提交批注');
    expect(submitBtn?.querySelector('.ars-btn-kbd')?.textContent).toBe('⌘↵');

    const textarea = shadow.querySelector('textarea') as HTMLTextAreaElement;

    // IME composition should NOT trigger menu
    textarea.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    textarea.value = 'c';
    textarea.setSelectionRange(1, 1);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('.ars-cmd-menu')).toBeNull();
    textarea.dispatchEvent(new Event('compositionend', { bubbles: true }));
    // After compositionend with literal 'c', menu opens; typing 'cs' closes silently
    expect(shadow.querySelector('.ars-cmd-menu[data-kind="category"]')).not.toBeNull();
    textarea.value = 'cs';
    textarea.setSelectionRange(2, 2);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('.ars-cmd-menu')).toBeNull();

    // Typing '按钮对齐不对 c' opens category menu, Escape closes menu WITHOUT closing composer
    textarea.value = '按钮对齐不对 c';
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('.ars-cmd-menu[data-kind="category"]')).not.toBeNull();

    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(shadow.querySelector('.ars-cmd-menu')).toBeNull();
    expect(shadow.querySelector('[data-role="composer-card"]')).not.toBeNull();

    // Re-trigger category menu via 'c', ArrowUp from 'visual'(index 1) -> 'layout'(index 0), Enter selects & strips 'c'
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(shadow.querySelector('.ars-cmd-menu')).toBeNull();
    expect(textarea.value).toBe('按钮对齐不对');
    expect(shadow.querySelector('[data-role="category-pill"]')?.textContent).toContain('布局');

    // Trigger priority menu via ' /p', ArrowUp from 'normal'(index 1) -> 'blocker'(index 0), Tab selects & strips '/p'
    textarea.value = '按钮对齐不对 /p';
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('.ars-cmd-menu[data-kind="priority"]')).not.toBeNull();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(textarea.value).toBe('按钮对齐不对');
    expect(shadow.querySelector('[data-role="priority-pill"]')?.textContent).toContain('阻塞');

    // Submit and verify category & severity payload
    submitBtn!.click();
    await vi.waitFor(() => {
      expect(submittedPayloads.length).toBe(1);
    });
    expect(submittedPayloads[0]).toMatchObject({
      category: 'layout',
      severity: 'blocker',
      content: '按钮对齐不对',
    });
  });

  it('emits rAF-throttled ars:cursor-move and ars:cursor-leave telemetry to parent when inside an iframe', () => {
    const postMessageMock = vi.fn();
    const fakeParent = { postMessage: postMessageMock } as unknown as Window;
    const originalParent = window.parent;
    Object.defineProperty(window, 'parent', { configurable: true, value: fakeParent });

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ targets: [], remarks: [] }), { status: 200 })),
      );

      const script = document.createElement('script');
      script.setAttribute('data-ars-embed', '1');
      handle = mountArsOverlay(script);
      postMessageMock.mockClear();

      // Multiple mousemoves within one frame should coalesce into one rAF postMessage with latest coords
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 120, clientY: 240 }));
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 155, clientY: 310 }));
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(postMessageMock).not.toHaveBeenCalled();

      // Flush rAF
      rafCallbacks.shift()?.(16);
      expect(postMessageMock).toHaveBeenCalledTimes(1);
      expect(postMessageMock).toHaveBeenLastCalledWith(
        {
          source: 'ars-overlay',
          type: 'ars:cursor-move',
          payload: { x: 155, y: 310 },
        },
        '*',
      );

      // Pending move followed by mouseleave cancels rAF and emits ars:cursor-leave
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 100 }));
      document.dispatchEvent(new MouseEvent('mouseleave'));
      expect(cafSpy).toHaveBeenCalled();
      expect(postMessageMock).toHaveBeenLastCalledWith(
        {
          source: 'ars-overlay',
          type: 'ars:cursor-leave',
          payload: {},
        },
        '*',
      );
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: originalParent });
    }
  });
});

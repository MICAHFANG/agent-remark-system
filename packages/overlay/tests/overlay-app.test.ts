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
    const pickBtn = shadow.querySelector('button[title="Pick element (C)"]');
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
      expect(shadow.querySelector('button[title="Pick element (C)"]')?.classList.contains('is-active')).toBe(false);

      // Actual window.parent should be accepted
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'ars-workbench', type: 'ars:set-mode', payload: { mode: 'element' } },
          source: fakeParent,
          origin: 'http://localhost:4321',
        }),
      );
      expect(shadow.querySelector('button[title="Pick element (C)"]')?.classList.contains('is-active')).toBe(true);
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: originalParent });
    }
  });
});

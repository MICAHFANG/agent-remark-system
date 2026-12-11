import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArsOverlayClient } from '../src/api';
import type { WebElementAnchor } from '../src/types';

const SAMPLE_ANCHOR: WebElementAnchor = {
  kind: 'web-element',
  selector: '#hero-cta',
  tagName: 'button',
  rect: { x: 10, y: 20, width: 100, height: 40 },
  viewport: { width: 1280, height: 800 },
  scroll: { x: 0, y: 0 },
};

describe('ArsOverlayClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates remark with inline attachments atomically in a single POST /api/remarks call', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/health')) {
        return new Response(JSON.stringify({ ok: true, targetUrl: 'http://localhost:3333' }), {
          status: 200,
        });
      }

      if (url.endsWith('/api/targets') && method === 'GET') {
        return new Response(
          JSON.stringify({
            targets: [
              {
                id: 'tgt_old',
                kind: 'web',
                title: 'Old App',
                ref: 'http://localhost:3000',
                meta: { kind: 'web', baseUrl: 'http://localhost:3000' },
                createdAt: '2026-12-11T00:00:00Z',
              },
              {
                id: 'tgt_active',
                kind: 'web',
                title: 'Active App',
                ref: 'http://localhost:3333',
                meta: { kind: 'web', baseUrl: 'http://localhost:3333' },
                createdAt: '2026-12-11T00:01:00Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/api/remarks') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        expect(body.targetId).toBe('tgt_active');
        expect(body.attachments).toEqual([
          {
            dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            filename: 'ref.png',
            kind: 'reference',
          },
        ]);

        return new Response(
          JSON.stringify({
            remark: {
              id: 'rem_atomic_1',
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
              createdAt: '2026-12-11T00:02:00Z',
              updatedAt: '2026-12-11T00:02:00Z',
              resolvedAt: null,
              target: null,
              attachments: [
                {
                  id: 'att_1',
                  remarkId: 'rem_atomic_1',
                  kind: 'reference',
                  filename: 'att_ref.png',
                  absPath: '/tmp/.ars/attachments/att_ref.png',
                  mimeType: 'image/png',
                  width: 100,
                  height: 100,
                  createdAt: '2026-12-11T00:02:00Z',
                },
              ],
            },
          }),
          { status: 201 },
        );
      }

      throw new Error(`Unexpected call: ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new ArsOverlayClient('http://localhost:4321');
    const created = await client.createRemark(
      {
        category: 'visual',
        severity: 'normal',
        routeOrRef: '/',
        anchor: SAMPLE_ANCHOR,
        content: 'Fix hero CTA spacing',
      },
      [
        {
          id: 'img_1',
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          filename: 'ref.png',
        },
      ],
    );

    expect(created.id).toBe('rem_atomic_1');
    expect(created.targetId).toBe('tgt_active');
    expect(created.attachments).toHaveLength(1);

    const calledUrls = fetchMock.mock.calls.map(([u, init]) => `${init?.method ?? 'GET'} ${u}`);
    expect(calledUrls).toEqual([
      'GET http://localhost:4321/api/targets',
      'GET http://localhost:4321/api/health',
      'POST http://localhost:4321/api/remarks',
    ]);
  });
});

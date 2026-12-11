import { beforeEach, describe, expect, it } from 'vitest';
import { WebElementAnchorSchema, WebRegionAnchorSchema } from '@ars/core/types';
import {
  createWebElementAnchor,
  createWebRegionAnchor,
  resolveRemarkPinRect,
} from '../src/anchor';
import { resolveOverlayConfig } from '../src/api';
import type { RemarkWithRelations } from '../src/types';

describe('anchor & config helpers', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('builds WebElementAnchor valid against @ars/core/types WebElementAnchorSchema', () => {
    document.body.innerHTML = `
      <section>
        <h1>Landing Hero</h1>
        <button id="hero-cta" class="primary">Launch App</button>
      </section>
    `;
    const btn = document.getElementById('hero-cta')!;
    btn.getBoundingClientRect = () =>
      ({ left: 120, top: 240, width: 160, height: 44, right: 280, bottom: 284 } as DOMRect);

    const anchor = createWebElementAnchor(btn, window);
    const parsed = WebElementAnchorSchema.parse(anchor);

    expect(parsed.kind).toBe('web-element');
    expect(parsed.selector).toBe('#hero-cta');
    expect(parsed.tagName).toBe('button');
    expect(parsed.sectionTitle).toBe('Landing Hero');
    expect(parsed.textExcerpt).toBe('Launch App');
    expect(parsed.rect).toEqual({ x: 120, y: 240, width: 160, height: 44 });
  });

  it('builds WebRegionAnchor valid against @ars/core/types WebRegionAnchorSchema', () => {
    document.body.innerHTML = `
      <main>
        <section>
          <h2>Feature Grid</h2>
          <article class="card">Card One</article>
        </section>
      </main>
    `;
    const h2 = document.querySelector('h2')!;
    h2.getBoundingClientRect = () =>
      ({ left: 50, top: 80, right: 250, bottom: 110, width: 200, height: 30 } as DOMRect);

    const anchor = createWebRegionAnchor({ left: 40, top: 60, width: 320, height: 180 }, window);
    const parsed = WebRegionAnchorSchema.parse(anchor);

    expect(parsed.kind).toBe('web-region');
    expect(parsed.sectionTitle).toBe('Feature Grid');
    expect(parsed.rect).toEqual({ x: 40, y: 60, width: 320, height: 180 });
  });

  it('resolves live DOM rect when element exists and falls back to stored rect otherwise', () => {
    document.body.innerHTML = `<button id="live-btn">Save</button>`;
    const btn = document.getElementById('live-btn')!;
    btn.getBoundingClientRect = () =>
      ({ left: 300, top: 400, width: 100, height: 36, right: 400, bottom: 436 } as DOMRect);

    const remark: RemarkWithRelations = {
      id: 'rem_1',
      seqNo: 1,
      targetId: 'tgt_1',
      status: 'open',
      category: 'visual',
      severity: 'normal',
      routeOrRef: '/',
      anchorType: 'element',
      anchor: {
        kind: 'web-element',
        selector: '#live-btn',
        rect: { x: 10, y: 20, width: 80, height: 30 },
        viewport: { width: 1280, height: 800 },
        scroll: { x: 0, y: 0 },
      },
      content: 'Align button',
      agentReply: null,
      createdAt: '2026-12-11T00:00:00Z',
      updatedAt: '2026-12-11T00:00:00Z',
      resolvedAt: null,
      target: null,
      attachments: [],
    };

    const liveResolved = resolveRemarkPinRect(remark, document, window);
    expect(liveResolved?.liveElement).toBe(btn);
    expect(liveResolved?.viewportRect).toEqual({ x: 300, y: 400, width: 100, height: 36 });

    btn.remove();
    const fallbackResolved = resolveRemarkPinRect(remark, document, window);
    expect(fallbackResolved?.liveElement).toBeNull();
    expect(fallbackResolved?.docRect).toEqual({ x: 10, y: 20, width: 80, height: 30 });
  });

  it('resolves apiBase and embedded mode from script attributes and window globals', () => {
    const script = document.createElement('script');
    script.setAttribute('data-ars-api', 'http://localhost:4321/');
    script.setAttribute('data-ars-embed', '1');

    const cfg = resolveOverlayConfig(script, window, document);
    expect(cfg).toEqual({
      apiBase: 'http://localhost:4321',
      embedded: true,
    });

    (window as Window & { __ARS_API_BASE__?: string }).__ARS_API_BASE__ =
      'http://127.0.0.1:4999/';
    const fallbackCfg = resolveOverlayConfig(null, window, document);
    expect(fallbackCfg.apiBase).toBe('http://127.0.0.1:4999');
    delete (window as Window & { __ARS_API_BASE__?: string }).__ARS_API_BASE__;
  });
});

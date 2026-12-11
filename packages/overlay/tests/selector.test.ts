import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCssSelector,
  buildFallbackSelectors,
  extractTextExcerpt,
  findSectionTitle,
  isOverlayElement,
  resolveElementByAnchor,
  sampleRegionContext,
} from '../src/selector';
import { ARS_OVERLAY_ROOT_ID } from '../src/types';

describe('selector helpers', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('prefers id and data-testid and skips noisy Tailwind utility classes', () => {
    document.body.innerHTML = `
      <main>
        <section>
          <h2>Hero Title</h2>
          <div class="card hover:bg-red-500 w-[120px] primary">
            <button id="cta-btn" type="button">Get Started</button>
            <button data-testid="secondary-cta" class="btn secondary">Learn More</button>
            <span class="badge-pill">New</span>
          </div>
        </section>
      </main>
    `;

    const cta = document.getElementById('cta-btn')!;
    expect(buildCssSelector(cta)).toBe('#cta-btn');

    const secondary = document.querySelector('[data-testid="secondary-cta"]')!;
    expect(buildCssSelector(secondary)).toBe('[data-testid="secondary-cta"]');

    const badge = document.querySelector('.badge-pill')!;
    const selector = buildCssSelector(badge);
    expect(selector).toContain('div.card.primary');
    expect(selector).toContain('span.badge-pill');
    expect(selector).not.toContain('hover:');
    expect(selector).not.toContain('w-[120px]');

    const fallbacks = buildFallbackSelectors(secondary, buildCssSelector(secondary));
    expect(fallbacks.length).toBeGreaterThan(0);
    expect(resolveElementByAnchor({ selector, fallbackSelectors: fallbacks })).toBe(badge);
  });

  it('ignores elements inside __ars-overlay-root__ and its ShadowRoot', () => {
    const host = document.createElement('div');
    host.id = ARS_OVERLAY_ROOT_ID;
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowBtn = document.createElement('button');
    shadowBtn.textContent = 'Overlay Button';
    shadow.appendChild(shadowBtn);
    document.body.appendChild(host);

    const normalBtn = document.createElement('button');
    normalBtn.textContent = 'Host Button';
    document.body.appendChild(normalBtn);

    expect(isOverlayElement(host)).toBe(true);
    expect(isOverlayElement(shadowBtn)).toBe(true);
    expect(isOverlayElement(normalBtn)).toBe(false);
    expect(resolveElementByAnchor({ selector: `#${ARS_OVERLAY_ROOT_ID}` })).toBeNull();
  });

  it('extracts text excerpts and nearest section headings', () => {
    document.body.innerHTML = `
      <section>
        <h2>Customer Stories</h2>
        <p class="quote">   ARS   makes visual reviews effortless.  </p>
        <img alt="Product Architecture Diagram" />
      </section>
    `;

    const p = document.querySelector('.quote')!;
    const img = document.querySelector('img')!;

    expect(extractTextExcerpt(p)).toBe('ARS makes visual reviews effortless.');
    expect(extractTextExcerpt(img)).toBe('[image] Product Architecture Diagram');
    expect(findSectionTitle(p)).toBe('Customer Stories');
  });

  it('samples region context while skipping overlay elements', () => {
    document.body.innerHTML = `
      <main>
        <section>
          <h2>Pricing Tiers</h2>
          <button id="buy-btn">Subscribe Now</button>
        </section>
      </main>
      <div id="${ARS_OVERLAY_ROOT_ID}">
        <section><h2>Overlay Ignored Heading</h2></section>
      </div>
    `;
    const h2 = document.querySelector('main h2')!;
    const ignoredH2 = document.querySelector(`#${ARS_OVERLAY_ROOT_ID} h2`)!;
    const btn = document.getElementById('buy-btn')!;
    h2.getBoundingClientRect = () =>
      ({ left: 40, top: 40, right: 240, bottom: 80, width: 200, height: 40 } as DOMRect);
    ignoredH2.getBoundingClientRect = () =>
      ({ left: 30, top: 30, right: 200, bottom: 70, width: 170, height: 40 } as DOMRect);
    btn.getBoundingClientRect = () =>
      ({ left: 40, top: 100, right: 180, bottom: 140, width: 140, height: 40 } as DOMRect);

    const sampled = sampleRegionContext({ left: 20, top: 20, right: 300, bottom: 200 });
    expect(sampled.sectionTitle).toBe('Pricing Tiers');
    expect(sampled.selector).toBe('main > section > h2');
  });
});

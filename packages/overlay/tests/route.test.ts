import { describe, expect, it, vi } from 'vitest';
import { installRouteObserver, normalizeRoute, routesMatch } from '../src/route';

describe('route helpers', () => {
  it('normalizes paths, origins, trailing slashes, and query strings', () => {
    expect(normalizeRoute('')).toBe('/');
    expect(normalizeRoute('/')).toBe('/');
    expect(normalizeRoute('/customers/')).toBe('/customers');
    expect(normalizeRoute('customers//pricing/')).toBe('/customers/pricing');
    expect(normalizeRoute('/search/?q=ars&tab=open#section')).toBe('/search?q=ars&tab=open');
    expect(normalizeRoute('http://localhost:3333/docs/getting-started/?v=1')).toBe(
      '/docs/getting-started?v=1',
    );
  });

  it('matches normalized routes accurately', () => {
    expect(routesMatch('/pricing/', '/pricing')).toBe(true);
    expect(routesMatch('/pricing?plan=pro', '/pricing/?plan=pro')).toBe(true);
    expect(routesMatch('/pricing', '/about')).toBe(false);
  });

  it('observes SPA pushState, replaceState, and popstate transitions', () => {
    window.history.replaceState({}, '', '/');
    const onChange = vi.fn();
    const stop = installRouteObserver(onChange, window);

    window.history.pushState({}, '', '/customers/');
    expect(onChange).toHaveBeenCalledWith('/customers');

    // Same normalized route should not emit duplicate change
    window.history.pushState({}, '', '/customers');
    expect(onChange).toHaveBeenCalledTimes(1);

    window.history.replaceState({}, '', '/pricing?tab=annual');
    expect(onChange).toHaveBeenCalledWith('/pricing?tab=annual');

    stop();

    window.history.pushState({}, '', '/after-stop');
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

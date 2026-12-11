/**
 * Normalizes a URL, pathname, or route string to a canonical path + search representation.
 * Strips origin if a full URL is passed, removes trailing slashes (except root '/'),
 * and preserves query strings.
 */
export function normalizeRoute(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '/';

  let pathname = trimmed;
  let search = '';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      pathname = url.pathname;
      search = url.search;
    } catch {
      // Fall through to path parsing
    }
  } else {
    const hashIdx = trimmed.indexOf('#');
    const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const queryIdx = withoutHash.indexOf('?');
    if (queryIdx >= 0) {
      pathname = withoutHash.slice(0, queryIdx);
      search = withoutHash.slice(queryIdx);
    } else {
      pathname = withoutHash;
    }
  }

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }

  // Collapse duplicate slashes and strip trailing slash except root '/'
  pathname = pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  return `${pathname}${search}`;
}

export function getCurrentRoute(
  loc: Pick<Location, 'pathname' | 'search'> = window.location,
): string {
  return normalizeRoute(`${loc.pathname}${loc.search}`);
}

export function routesMatch(a: string, b: string): boolean {
  return normalizeRoute(a) === normalizeRoute(b);
}

/**
 * Observes SPA route transitions via History API (pushState/replaceState)
 * as well as popstate and hashchange events. Returns an unsubscribe cleanup function.
 */
export function installRouteObserver(
  onRouteChange: (route: string) => void,
  win: Window = window,
): () => void {
  let lastRoute = getCurrentRoute(win.location);

  const checkAndNotify = () => {
    const nextRoute = getCurrentRoute(win.location);
    if (nextRoute !== lastRoute) {
      lastRoute = nextRoute;
      onRouteChange(nextRoute);
    }
  };

  const originalPushState = win.history.pushState.bind(win.history);
  const originalReplaceState = win.history.replaceState.bind(win.history);

  win.history.pushState = function (
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    originalPushState(data, unused, url);
    checkAndNotify();
  };

  win.history.replaceState = function (
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    originalReplaceState(data, unused, url);
    checkAndNotify();
  };

  win.addEventListener('popstate', checkAndNotify);
  win.addEventListener('hashchange', checkAndNotify);

  return () => {
    win.history.pushState = originalPushState;
    win.history.replaceState = originalReplaceState;
    win.removeEventListener('popstate', checkAndNotify);
    win.removeEventListener('hashchange', checkAndNotify);
  };
}

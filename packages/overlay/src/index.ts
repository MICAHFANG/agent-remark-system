import { mountArsOverlay, type MountedOverlayHandle } from './overlay-app';

const capturedScript =
  typeof document !== 'undefined'
    ? (document.currentScript as HTMLScriptElement | null)
    : null;

function boot(): void {
  const handle = mountArsOverlay(capturedScript);
  if (handle && typeof window !== 'undefined') {
    (window as Window & { __ARS_OVERLAY__?: MountedOverlayHandle }).__ARS_OVERLAY__ =
      handle;
  }
}

if (typeof document !== 'undefined') {
  if (document.body) {
    boot();
  } else {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  }
}

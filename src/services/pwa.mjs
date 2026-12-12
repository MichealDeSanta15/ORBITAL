/**
 * Service-worker registration.
 *
 * The build emits `sw.js` with a content-hash cache name, so a new deploy
 * installs a fresh cache and drops the old one on activate. Registration is
 * deliberately lazy and non-fatal: offline support is an enhancement, never a
 * prerequisite for the page working.
 */

export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost'
    && location.hostname !== '127.0.0.1') return;

  const start = () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('ORBITAL: service worker not registered', error);
    });
  };

  // Don't compete with the boot sequence or the first paint for bandwidth.
  if (document.readyState === 'complete') {
    setTimeout(start, 1200);
  } else {
    window.addEventListener('load', () => setTimeout(start, 1200), { once: true });
  }
}

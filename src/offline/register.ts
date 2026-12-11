/** Register the offline service worker in production builds only (dev reloads would fight a cache). */
export function registerServiceWorker(nav: Navigator = navigator, prod = import.meta.env.PROD): boolean {
  if (!prod || !('serviceWorker' in nav)) return false;
  const go = () => void nav.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  return true;
}

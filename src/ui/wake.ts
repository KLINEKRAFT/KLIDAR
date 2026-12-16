/**
 * Keep the phone's screen on while long work runs (a scan downloads and crunches lidar for
 * up to a minute, and iOS suspends a home-screen app as soon as the screen locks).
 * Best effort: without the Screen Wake Lock API, or when it is refused, nothing happens.
 * The browser drops the lock whenever the app goes to the background, so it is taken again
 * when the app comes back. Returns the function that lets the screen sleep again.
 */
interface Sentinel { release(): Promise<void> }
interface WakeLockApi { request(type: 'screen'): Promise<Sentinel> }

export function holdAwake(): () => void {
  const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
  if (!api?.request) return () => {};
  let held: Sentinel | null = null;
  let done = false;
  const take = () => {
    api.request('screen').then((s) => {
      if (done) void s.release().catch(() => {});
      else held = s;
    }).catch(() => {});
  };
  const onVisible = () => { if (!done && document.visibilityState === 'visible') take(); };
  document.addEventListener('visibilitychange', onVisible);
  take();
  return () => {
    if (done) return;
    done = true;
    document.removeEventListener('visibilitychange', onVisible);
    void held?.release().catch(() => {});
    held = null;
  };
}

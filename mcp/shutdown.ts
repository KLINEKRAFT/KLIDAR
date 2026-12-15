// How the connector stops: each step in turn (the live view first, so its event streams end, then the
// scan workers), then exit. It runs once, whichever of stdin closing, a signal or the transport asks.
export interface ShutdownDeps {
  steps: (() => Promise<void> | void)[];
  exit: (code: number) => void;
}

export function createShutdown(deps: ShutdownDeps): () => Promise<void> {
  let running: Promise<void> | null = null;
  return () => {
    running ??= (async () => {
      for (const step of deps.steps) {
        try { await step(); }
        catch (e) { console.error(`klidar: shutdown step failed: ${e instanceof Error ? e.message : 'unknown error'}`); }
      }
      deps.exit(0);
    })();
    return running;
  };
}

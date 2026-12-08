// Render-mode readiness registry. Components that load images, videos, or fonts call
// delayRender() before loading and continueRender() on load AND on error.

let nextHandle = 1;
const pending = new Map<number, string>();
const idleListeners = new Set<() => void>();

export function delayRender(label: string): number {
  const handle = nextHandle++;
  pending.set(handle, label);
  return handle;
}

export function continueRender(handle: number): void {
  if (!pending.delete(handle) || pending.size > 0) return;
  for (const listener of [...idleListeners]) listener();
}

export function pendingLabels(): string[] {
  return [...pending.values()];
}

/** Resolves once nothing is pending; rejects with the pending labels on timeout. */
export function waitUntilReady(timeoutMs = 30000): Promise<void> {
  if (pending.size === 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onIdle = () => {
      cleanup();
      resolve();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out after ${timeoutMs} ms waiting for: ${pendingLabels().join(', ')}`));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      idleListeners.delete(onIdle);
    };
    idleListeners.add(onIdle);
  });
}

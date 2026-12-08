import { parentPort } from 'node:worker_threads';
import type { blendPngs as BlendPngs } from './blend';

export interface BlendRequest {
  id: number;
  pngs: Uint8Array[];
  weights: number[];
  opaque: boolean;
}

export type BlendResponse = { id: number; png: Uint8Array } | { id: number; error: string };

// Worker threads don't get tsx's extensionless resolution, so load the blend module by its full file URL
// (works with tsx and with Node's own type stripping).
const { blendPngs } = (await import(new URL('./blend.ts', import.meta.url).href)) as { blendPngs: typeof BlendPngs };

const port = parentPort;
if (!port) throw new Error('blendWorker.ts must run in a worker thread');

port.on('message', (request: BlendRequest) => {
  try {
    const out = blendPngs(
      request.pngs.map((u) => Buffer.from(u.buffer, u.byteOffset, u.byteLength)),
      { weights: request.weights, opaque: request.opaque },
    );
    // A copy owns its ArrayBuffer, so it can be transferred instead of cloned.
    const png = new Uint8Array(out);
    port.postMessage({ id: request.id, png } satisfies BlendResponse, [png.buffer]);
  } catch (err) {
    port.postMessage({ id: request.id, error: err instanceof Error ? err.message : String(err) } satisfies BlendResponse);
  }
});
port.postMessage({ ready: true });

import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { errorMessage } from './abort';
import { blendPngs } from './blend';
import type { BlendRequest, BlendResponse } from './blendWorker';

export interface BlendJob {
  pngs: Buffer[];
  weights: number[];
  /** Combined frames: write RGB. Overlays keep alpha. */
  opaque: boolean;
}

/** Turns a frame's shutter samples into one PNG. */
export interface Blender {
  /** Worker threads blending in parallel; 0 means blends run on this thread. */
  readonly threads: number;
  blend(job: BlendJob): Promise<Buffer>;
  close(): Promise<void>;
}

const STARTUP_TIMEOUT_MS = 15_000;

/** Workers need tsx to load .ts; processes started by tsx already pass its loader flags down. */
function workerExecArgv(): string[] {
  const argv = process.execArgv.filter((arg) => !arg.startsWith('--inspect'));
  return argv.some((arg) => arg.includes('tsx')) ? argv : [...argv, '--import', 'tsx'];
}

function spawnWorker(): Promise<Worker> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./blendWorker.ts', import.meta.url), { execArgv: workerExecArgv() });
    // Remove only these listeners afterwards: Worker relies on its own listeners to deliver messages.
    const detach = () => {
      clearTimeout(timer);
      worker.off('error', onError);
      worker.off('exit', onExit);
      worker.off('message', onMessage);
    };
    const fail = (err: unknown) => {
      detach();
      void worker.terminate();
      reject(err);
    };
    const onError = (err: unknown) => fail(err);
    const onExit = (code: number) => fail(new Error(`blend worker exited during startup (code ${code})`));
    const onMessage = (message: { ready?: boolean }) => {
      if (!message?.ready) return;
      detach();
      resolve(worker);
    };
    const timer = setTimeout(() => fail(new Error(`blend worker didn't start within ${STARTUP_TIMEOUT_MS / 1000} s`)), STARTUP_TIMEOUT_MS);
    worker.on('error', onError);
    worker.on('exit', onExit);
    worker.on('message', onMessage);
  });
}

class WorkerBlender implements Blender {
  private readonly idle: Worker[];
  private readonly live: Set<Worker>;
  private readonly queue: { request: BlendRequest; transfer: ArrayBuffer[] }[] = [];
  private readonly waiting = new Map<number, { resolve: (png: Buffer) => void; reject: (err: Error) => void; worker?: Worker }>();
  private nextId = 1;

  constructor(private readonly workers: Worker[]) {
    this.idle = [...workers];
    this.live = new Set(workers);
    for (const worker of workers) {
      worker.on('message', (response: BlendResponse) => this.settle(worker, response));
      worker.on('error', (err) => this.failWorker(worker, err));
      worker.on('exit', (code) => this.failWorker(worker, new Error(`blend worker exited (code ${code})`)));
    }
  }

  get threads(): number {
    return this.live.size;
  }

  blend(job: BlendJob): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      if (!this.live.size) {
        reject(new Error('Motion blur workers have all stopped'));
        return;
      }
      const id = this.nextId++;
      // Copies own their ArrayBuffers, so they can be transferred to the worker instead of cloned.
      const pngs = job.pngs.map((buf) => new Uint8Array(buf));
      this.waiting.set(id, { resolve, reject });
      this.queue.push({ request: { id, pngs, weights: job.weights, opaque: job.opaque }, transfer: pngs.map((u) => u.buffer as ArrayBuffer) });
      this.dispatch();
    });
  }

  private dispatch(): void {
    while (this.idle.length && this.queue.length) {
      const worker = this.idle.pop()!;
      const { request, transfer } = this.queue.shift()!;
      const entry = this.waiting.get(request.id);
      if (entry) entry.worker = worker;
      worker.postMessage(request, transfer);
    }
  }

  private settle(worker: Worker, response: BlendResponse): void {
    const entry = this.waiting.get(response.id);
    this.waiting.delete(response.id);
    this.idle.push(worker);
    if (entry) {
      if ('error' in response) entry.reject(new Error(`Motion blur blend failed: ${response.error}`));
      else entry.resolve(Buffer.from(response.png.buffer, response.png.byteOffset, response.png.byteLength));
    }
    this.dispatch();
  }

  private failWorker(worker: Worker, err: unknown): void {
    if (!this.live.delete(worker)) return;
    const index = this.idle.indexOf(worker);
    if (index >= 0) this.idle.splice(index, 1);
    const reason = new Error(`Motion blur worker failed: ${errorMessage(err)}`);
    for (const [id, entry] of this.waiting) {
      // With no workers left, queued jobs would never run either.
      if (entry.worker !== worker && this.live.size) continue;
      this.waiting.delete(id);
      entry.reject(reason);
    }
    if (!this.live.size) this.queue.length = 0;
  }

  async close(): Promise<void> {
    for (const entry of this.waiting.values()) entry.reject(new Error('Motion blur blending was stopped'));
    this.waiting.clear();
    this.queue.length = 0;
    this.live.clear();
    await Promise.all(this.workers.map((worker) => worker.terminate().catch(() => undefined)));
  }
}

class InThreadBlender implements Blender {
  readonly threads = 0;

  blend(job: BlendJob): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      setImmediate(() => {
        try {
          resolve(blendPngs(job.pngs, { weights: job.weights, opaque: job.opaque }));
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  async close(): Promise<void> {}
}

/**
 * A blender on worker threads (a 1080p blend is ~0.4 s of decode, accumulate, and encode, so it can't share the
 * capture thread). Falls back to blending on this thread, with a note, if workers can't start.
 */
export async function createBlender(threads = Math.max(2, Math.min(6, Math.floor(os.availableParallelism() / 2)))): Promise<{ blender: Blender; note?: string }> {
  try {
    const first = await spawnWorker();
    const rest = await Promise.allSettled(Array.from({ length: threads - 1 }, () => spawnWorker()));
    const workers = [first, ...rest.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))];
    return { blender: new WorkerBlender(workers) };
  } catch (err) {
    return { blender: new InThreadBlender(), note: `Motion blur blends on the main thread (worker threads unavailable: ${errorMessage(err)})` };
  }
}

/**
 * Bounds the sub-frame PNGs held in memory (a fast frame carries up to 63) so captures keep going without unbounded
 * growth, and remembers the first failure.
 */
export class BlendQueue {
  private readonly inFlight = new Set<Promise<void>>();
  private heldSamples = 0;
  private failure: unknown;

  constructor(
    private readonly blender: Blender,
    private readonly maxHeldSamples = Math.max(64, blender.threads * 32),
  ) {}

  /** Resolves once the job is accepted (after waiting for room); `onDone` gets the blended PNG later. */
  async submit(job: BlendJob, onDone: (png: Buffer) => Promise<void>): Promise<void> {
    const size = job.pngs.length;
    while (this.inFlight.size && this.heldSamples + size > this.maxHeldSamples) await Promise.race(this.inFlight);
    this.throwIfFailed();
    this.heldSamples += size;
    const task = this.blender
      .blend(job)
      .then(onDone)
      .catch((err: unknown) => {
        this.failure ??= err;
      })
      .finally(() => {
        this.heldSamples -= size;
      });
    const tracked: Promise<void> = task.finally(() => this.inFlight.delete(tracked));
    this.inFlight.add(tracked);
  }

  throwIfFailed(): void {
    if (this.failure !== undefined) throw this.failure;
  }

  /** Waits for every accepted blend (and its onDone), then rethrows the first failure. */
  async drain(): Promise<void> {
    await Promise.all([...this.inFlight]);
    this.throwIfFailed();
  }
}

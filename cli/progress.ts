import path from 'node:path';
import type { RenderJobProgress } from '../server/render/renderJob';

const BAR_WIDTH = 24;
const REDRAW_MS = 100;

function bar(done: number, total: number): string {
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  const filled = Math.round(ratio * BAR_WIDTH);
  return `[${'#'.repeat(filled)}${'.'.repeat(BAR_WIDTH - filled)}]`;
}

export function formatDuration(ms: number): string {
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(Math.round(s % 60)).padStart(2, '0')}s`;
}

/** Path relative to cwd when inside it, else absolute. */
export function displayPath(p: string, cwd = process.cwd()): string {
  const rel = path.relative(cwd, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

function target(p: RenderJobProgress): string {
  return [p.layer, p.format, p.locale, p.review && `REVIEW-${p.review}`].filter(Boolean).join(' ');
}

/** Turns RenderProgress events into readable terminal lines (a live bar on a TTY, milestones otherwise). */
export class ProgressPrinter {
  private readonly tty: boolean;
  private transient = false;
  private comboKey = '';
  private completedKey = '';
  private comboStartedAt = 0;
  /** Frames already done when capture started (reused transparent frames), excluded from the frame rate. */
  private comboBaseFrame = 0;
  private lastDrawAt = 0;
  private lastQuarter = -1;

  constructor(private readonly stream: NodeJS.WriteStream = process.stdout) {
    this.tty = Boolean(stream.isTTY);
  }

  private clearTransient(): void {
    if (!this.transient) return;
    this.stream.write('\r\x1b[2K');
    this.transient = false;
  }

  println(text: string): void {
    this.clearTransient();
    this.stream.write(`${text}\n`);
  }

  private draw(text: string): void {
    this.stream.write(`\r\x1b[2K${text}`);
    this.transient = true;
  }

  handle(p: RenderJobProgress): void {
    switch (p.phase) {
      case 'queued':
        this.println(`  queued      job ${p.jobId}`);
        break;
      case 'preparing':
      case 'extracting':
      case 'encoding':
        if (p.message) this.println(`  ${p.phase.padEnd(11)} ${p.message}`);
        break;
      case 'capturing':
        this.capturing(p);
        break;
      case 'done':
        this.println(`  done        ${p.message ?? ''}`.trimEnd());
        break;
      case 'error':
        // The caller prints the full error once the job rejects.
        this.clearTransient();
        break;
      default: {
        const unreachable: never = p.phase;
        this.println(`  ${String(unreachable)}`);
      }
    }
  }

  private capturing(p: RenderJobProgress): void {
    const key = target(p);
    const done = p.frame ?? 0;
    const total = p.totalFrames ?? 0;
    const now = Date.now();
    if (key === this.completedKey && done >= total) return;
    if (key !== this.comboKey) {
      this.comboKey = key;
      this.comboStartedAt = now;
      this.comboBaseFrame = done;
      this.lastQuarter = -1;
      this.lastDrawAt = 0;
      if (p.message) this.println(`  capturing   ${key}: ${p.message}`);
    }
    const elapsed = (now - this.comboStartedAt) / 1000;
    const fps = elapsed > 0.2 ? (done - this.comboBaseFrame) / elapsed : 0;
    const complete = total > 0 && done >= total;
    const line = `  capturing   ${key.padEnd(22)} ${bar(done, total)} ${String(done).padStart(5)}/${total}${fps ? `  ${fps.toFixed(1)} fps` : ''}`;
    if (complete) {
      this.println(`${line}  (${formatDuration(now - this.comboStartedAt)})`);
      this.comboKey = '';
      this.completedKey = key;
      return;
    }
    if (this.tty) {
      if (now - this.lastDrawAt >= REDRAW_MS) {
        this.lastDrawAt = now;
        this.draw(line);
      }
      return;
    }
    const quarter = total > 0 ? Math.floor((done / total) * 4) : 0;
    if (quarter > this.lastQuarter) {
      this.lastQuarter = quarter;
      this.println(line);
    }
  }
}

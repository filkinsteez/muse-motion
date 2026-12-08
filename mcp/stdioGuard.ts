/**
 * Stdout isolation guard for the stdio MCP transport.
 *
 * Import this module FIRST in `mcp/server.ts` so every static import that runs after it
 * cannot accidentally pollute `process.stdout` with logs (dotenv v18 banners, ffmpeg/Vite/Playwright
 * notices, console.log/warn calls, etc.). Only the MCP `StdioServerTransport` writes to `mcpStdout`,
 * which forwards directly to the original stdout file descriptor.
 */
import { Writable } from 'node:stream';
import { format } from 'node:util';

// Suppress dotenv v18 startup tip if anything invokes dotenv.config().
process.env.DOTENV_CONFIG_QUIET = 'true';

const rawStdoutWrite = process.stdout.write.bind(process.stdout);

/** Dedicated writable stream wired directly to the real stdout for MCP JSON-RPC frames only. */
export const mcpStdout = new Writable({
  write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void) {
    if (typeof chunk === 'string') {
      rawStdoutWrite(chunk, encoding, callback);
    } else {
      rawStdoutWrite(chunk, callback);
    }
  },
});

// Route any stray process.stdout.write() from imported modules to process.stderr.
process.stdout.write = ((
  chunk: string | Uint8Array,
  encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
  cb?: (err?: Error | null) => void,
): boolean => {
  if (typeof encodingOrCb === 'function') {
    return process.stderr.write(chunk, encodingOrCb);
  }
  return process.stderr.write(chunk, encodingOrCb, cb);
}) as typeof process.stdout.write;

function writeStderrLine(...args: unknown[]): void {
  process.stderr.write(`${format(...args)}\n`);
}

// Redirect every console method away from stdout so all diagnostics stay on stderr.
console.log = writeStderrLine;
console.info = writeStderrLine;
console.debug = writeStderrLine;
console.warn = writeStderrLine;
console.error = writeStderrLine;
console.dir = (obj: unknown) => writeStderrLine(obj);
console.trace = (...args: unknown[]) => writeStderrLine('Trace:', ...args);

/** Explicit stderr logger for MCP server lifecycle and progress messages. */
export function logStderr(message: string): void {
  process.stderr.write(`[muse-mcp] ${message}\n`);
}

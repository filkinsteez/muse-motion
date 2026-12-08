/**
 * Local stdio MCP server for the Muse chat animation tool ("muse-studio").
 *
 * IMPORTANT: `./stdioGuard` MUST remain the very first import so all stray stdout
 * writes from imported modules (dotenv, ffmpeg, Vite, Playwright, console.*) are
 * redirected to stderr before any transport JSON-RPC frames are emitted.
 */
import { logStderr, mcpStdout } from './stdioGuard.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolveRepoRoot } from '../server/projects.js';
import { registerMuseTools } from './tools.js';

const server = new McpServer(
  {
    name: 'muse-studio',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

registerMuseTools(server, {
  getRepoRoot: resolveRepoRoot,
  log: logStderr,
});

const transport = new StdioServerTransport(process.stdin, mcpStdout);

let closing = false;
async function shutdown(reason: string): Promise<void> {
  if (closing) return;
  closing = true;
  logStderr(`Shutting down (${reason})...`);
  try {
    await server.close();
  } catch {
    // Ignore transport close errors on exit.
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.stdin.on('end', () => void shutdown('stdin-end'));

await server.connect(transport);
logStderr(`muse-studio MCP server ready (repo: ${resolveRepoRoot()})`);

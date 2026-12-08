import { HTTPException } from 'hono/http-exception';
import { errorMessage } from '../projects.js';
import type { ConnectionSecretPayload, DiscoveredMcpTool, StoredConnection } from './types.js';
import { readResponseWithLimit, safeFetch, type UrlGuardOptions } from './urlGuard.js';

const MAX_MCP_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MB
const MCP_PROTOCOL_VERSION = '2025-03-26';

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: unknown;
  error?: JsonRpcError;
}

export interface McpClientOptions {
  allowLocalhost?: boolean;
  resolveDns?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface McpTestResult {
  ok: boolean;
  serverInfo?: { name?: string; version?: string };
  tools: DiscoveredMcpTool[];
  error?: string;
}

/**
 * Parses a Streamable HTTP MCP response body, handling BOTH:
 * - `application/json` (single JSON-RPC object or batch array)
 * - `text/event-stream` (SSE frames with `data:` lines containing JSON-RPC responses)
 */
export function parseMcpResponseText(
  rawText: string,
  contentType: string,
  expectedId?: number | string,
): JsonRpcResponse {
  const lowerCt = contentType.toLowerCase();
  const trimmed = rawText.trim();

  if (!trimmed) {
    throw new Error('MCP server returned an empty response body');
  }

  if (lowerCt.includes('text/event-stream') || (!trimmed.startsWith('{') && !trimmed.startsWith('[') && trimmed.includes('data:'))) {
    const messages = parseSseJsonMessages(rawText);
    if (messages.length === 0) {
      throw new Error('MCP SSE stream contained no JSON-RPC messages');
    }
    const exact =
      expectedId !== undefined
        ? messages.find((m) => m.id === expectedId)
        : undefined;
    const withResultOrError = messages.find((m) => m.result !== undefined || m.error !== undefined);
    return exact ?? withResultOrError ?? messages[messages.length - 1]!;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`MCP server returned invalid JSON (${errorMessage(err)})`);
  }

  if (Array.isArray(parsed)) {
    const items = parsed.filter((x): x is JsonRpcResponse => Boolean(x && typeof x === 'object'));
    if (expectedId !== undefined) {
      const exact = items.find((m) => m.id === expectedId);
      if (exact) return exact;
    }
    const found = items.find((m) => m.result !== undefined || m.error !== undefined) ?? items[0];
    if (!found) throw new Error('MCP JSON-RPC batch response was empty');
    return found;
  }

  if (parsed && typeof parsed === 'object') {
    return parsed as JsonRpcResponse;
  }
  throw new Error('MCP server returned an unexpected JSON value');
}

function parseSseJsonMessages(sseText: string): JsonRpcResponse[] {
  const results: JsonRpcResponse[] = [];
  // Normalize CRLF / CR to LF and split events on blank lines.
  const blocks = sseText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(/\n\n+/);
  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) {
        const value = line.slice(5);
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
      }
    }
    if (dataLines.length === 0) continue;
    const joined = dataLines.join('\n').trim();
    if (!joined || joined === '[DONE]') continue;
    try {
      const obj = JSON.parse(joined) as unknown;
      if (Array.isArray(obj)) {
        for (const item of obj) {
          if (item && typeof item === 'object') results.push(item as JsonRpcResponse);
        }
      } else if (obj && typeof obj === 'object') {
        results.push(obj as JsonRpcResponse);
      }
    } catch {
      // Ignore non-JSON SSE event payloads (e.g. endpoint notices or pings).
    }
  }
  return results;
}

export function buildMcpAuthHeaders(
  conn: Pick<StoredConnection, 'authType' | 'headerName'>,
  secret: ConnectionSecretPayload | null,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (secret?.headers) {
    for (const [k, v] of Object.entries(secret.headers)) {
      if (k.trim() && typeof v === 'string') headers[k.trim()] = v;
    }
  }

  const token = secret?.accessToken?.trim();
  if (!token) return headers;

  switch (conn.authType) {
    case 'bearer':
    case 'oauth': {
      headers.Authorization = /^Bearer\s+/i.test(token) ? token : `Bearer ${token}`;
      break;
    }
    case 'api_key': {
      const header = conn.headerName?.trim() || 'Authorization';
      headers[header] = token;
      break;
    }
    case 'pat': {
      const header = conn.headerName?.trim() || 'Authorization';
      headers[header] = header.toLowerCase() === 'authorization' && !/^\S+\s+/.test(token) ? `Bearer ${token}` : token;
      break;
    }
    case 'none':
      break;
    default: {
      const exhaustive: never = conn.authType;
      throw new Error(`Unsupported authType: ${String(exhaustive)}`);
    }
  }

  return headers;
}

interface RpcCallState {
  url: string;
  headers: Record<string, string>;
  sessionId: string | null;
  nextId: number;
  guard: UrlGuardOptions;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

async function sendRpc(
  state: RpcCallState,
  method: string,
  params?: Record<string, unknown>,
  isNotification = false,
): Promise<JsonRpcResponse | null> {
  const id = isNotification ? undefined : state.nextId++;
  const payload = isNotification
    ? { jsonrpc: '2.0', method, ...(params ? { params } : {}) }
    : { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) };

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...state.headers,
  };
  if (state.sessionId) {
    headers['mcp-session-id'] = state.sessionId;
  }

  const { response } = await safeFetch(state.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(state.timeoutMs),
    guard: state.guard,
    fetchImpl: state.fetchImpl,
  });

  const returnedSession = response.headers.get('mcp-session-id');
  if (returnedSession) {
    state.sessionId = returnedSession;
  }

  if (isNotification) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }

  const buf = await readResponseWithLimit(response, MAX_MCP_RESPONSE_BYTES);
  const text = buf.toString('utf8');

  if (!response.ok) {
    let detail = '';
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string') detail = `: ${parsed.error}`;
      else if (parsed.error && typeof parsed.error.message === 'string') detail = `: ${parsed.error.message}`;
      else if (typeof parsed.message === 'string') detail = `: ${parsed.message}`;
    } catch {
      if (text.trim()) detail = `: ${text.trim().slice(0, 200)}`;
    }
    if (response.status === 401 || response.status === 403) {
      throw new HTTPException(response.status, {
        message: `MCP server rejected credentials (HTTP ${response.status}${detail})`,
      });
    }
    throw new HTTPException(502, {
      message: `MCP server returned HTTP ${response.status}${detail}`,
    });
  }

  const rpc = parseMcpResponseText(text, response.headers.get('content-type') ?? '', id);
  if (rpc.error) {
    throw new HTTPException(502, {
      message: `MCP error (${rpc.error.code}): ${rpc.error.message}`,
    });
  }
  return rpc;
}

async function initializeSession(
  conn: Pick<StoredConnection, 'serverUrl' | 'authType' | 'headerName'>,
  secret: ConnectionSecretPayload | null,
  opts: McpClientOptions = {},
): Promise<{ state: RpcCallState; serverInfo?: { name?: string; version?: string } }> {
  if (!conn.serverUrl) {
    throw new HTTPException(400, { message: 'MCP connection is missing serverUrl' });
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const state: RpcCallState = {
    url: conn.serverUrl,
    headers: buildMcpAuthHeaders(conn, secret),
    sessionId: null,
    nextId: 1,
    guard: {
      allowLocalhost: Boolean(opts.allowLocalhost),
      allowHttp: false,
      resolveDns: opts.resolveDns ?? fetchImpl === fetch,
    },
    fetchImpl,
    timeoutMs: opts.timeoutMs ?? 25_000,
  };

  const initRes = await sendRpc(state, 'initialize', {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'muse-studio', version: '0.2.0' },
  });

  // Notify initialized; ignore non-fatal errors (stateless servers may return 202/204).
  await sendRpc(state, 'notifications/initialized', undefined, true).catch(() => undefined);

  const result = initRes?.result as { serverInfo?: { name?: string; version?: string } } | undefined;
  return { state, serverInfo: result?.serverInfo };
}

export async function testMcpConnection(
  conn: Pick<StoredConnection, 'serverUrl' | 'authType' | 'headerName'>,
  secret: ConnectionSecretPayload | null,
  opts: McpClientOptions = {},
): Promise<McpTestResult> {
  try {
    const { state, serverInfo } = await initializeSession(conn, secret, opts);
    const tools: DiscoveredMcpTool[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < 5; page++) {
      const listRes = await sendRpc(state, 'tools/list', cursor ? { cursor } : {});
      const body = listRes?.result as {
        tools?: Array<{ name?: unknown; title?: unknown; description?: unknown; inputSchema?: unknown }>;
        nextCursor?: unknown;
      } | undefined;

      if (Array.isArray(body?.tools)) {
        for (const t of body.tools) {
          if (typeof t?.name !== 'string' || !t.name) continue;
          tools.push({
            name: t.name,
            ...(typeof t.title === 'string' ? { title: t.title } : {}),
            ...(typeof t.description === 'string' ? { description: t.description } : {}),
            ...(t.inputSchema && typeof t.inputSchema === 'object'
              ? { inputSchema: t.inputSchema as Record<string, unknown> }
              : {}),
          });
        }
      }

      if (typeof body?.nextCursor === 'string' && body.nextCursor) {
        cursor = body.nextCursor;
      } else {
        break;
      }
    }

    return { ok: true, serverInfo, tools };
  } catch (err) {
    return {
      ok: false,
      tools: [],
      error: errorMessage(err),
    };
  }
}

export async function callMcpTool(
  conn: Pick<StoredConnection, 'serverUrl' | 'authType' | 'headerName'>,
  secret: ConnectionSecretPayload | null,
  toolName: string,
  args: Record<string, unknown> = {},
  opts: McpClientOptions = {},
): Promise<unknown> {
  const { state } = await initializeSession(conn, secret, opts);
  const callRes = await sendRpc(state, 'tools/call', {
    name: toolName,
    arguments: args,
  });
  return callRes?.result ?? null;
}

import '@fontsource-variable/inter';
import '@react-spectrum/s2/page.css';
import '../editor-s2/editor-s2.css';
import './mcp-setup.css';

import {
  ActionButton,
  Button,
  Provider,
} from '@react-spectrum/s2';
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  KeyRoundIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactDOM from 'react-dom';
import { toast as sonner } from 'sonner';
import { ApiError, api, type ConnectionsOverview, type PublicApiKey } from '../editor/api';

// Spectrum 2's <Provider> unconditionally preloads Adobe Clean from use.typekit.net via ReactDOM.preload(),
// even though our stylesheet overrides --s2-font-family-sans with locally bundled Inter Variable.
// Skip external Typekit preloads so /mcp produces zero network/console errors offline or behind proxies.
const origReactPreload = (ReactDOM as { preload?: (href: string, opts?: unknown) => void }).preload;
if (typeof origReactPreload === 'function') {
  try {
    (ReactDOM as { preload: (href: string, opts?: unknown) => void }).preload = (href, opts) => {
      if (typeof href === 'string' && href.includes('use.typekit.net')) return;
      origReactPreload(href, opts);
    };
  } catch {
    // Non-writable namespace in strict ESM builds; no-op.
  }
}

export type AgentClientTab = 'cursor' | 'claude-code' | 'codex' | 'http';

const CLIENT_TABS: ReadonlyArray<{ id: AgentClientTab; label: string }> = [
  { id: 'cursor', label: 'Cursor' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'http', label: 'HTTP / Other' },
];

export interface McpToolSpec {
  name: string;
  description: string;
}

export interface McpToolGroup {
  id: string;
  title: string;
  tools: readonly McpToolSpec[];
}

export const PLACEHOLDER_API_KEY = 'muse_pat_YOUR_KEY';
const DEFAULT_KEY_LABEL = 'Cursor / Agent';

export const MCP_TOOL_GROUPS: readonly McpToolGroup[] = [
  {
    id: 'projects',
    title: 'Projects',
    tools: [
      {
        name: 'muse_list_projects',
        description: 'List all templates and editable team projects in Muse Studio.',
      },
      {
        name: 'muse_get_project',
        description: 'Read structured beats, timecodes, conversations, assets, locales, warnings, or full raw JSON.',
      },
      {
        name: 'muse_create_project',
        description: 'Create an empty project or clone an existing project/template via fromId and return its editor URL.',
      },
    ],
  },
  {
    id: 'dialogue',
    title: 'Dialogue & Localization',
    tools: [
      {
        name: 'muse_set_dialogue',
        description: 'Update base or localized (ja-JP, de-DE, etc.) conversation lines with optional reading-speed auto-timing.',
      },
      {
        name: 'muse_validate',
        description: 'Run engine validation for a format and locale, returning overlap, reading-time, and layout notices.',
      },
    ],
  },
  {
    id: 'assets',
    title: 'Assets & Figma',
    tools: [
      {
        name: 'muse_import_asset',
        description: 'Import video, image, or audio via HTTPS sourceUrl, base64/dataUrl, or local filePath and assign to a beat.',
      },
      {
        name: 'muse_import_asset_from_url',
        description: 'Fetch a remote image or video URL (e.g. Weave or Higgsfield), save to Muse Storage, and attach to a beat.',
      },
      {
        name: 'muse_import_figma',
        description: 'Export a Figma frame URL at @3x via the connected Figma account and optionally assign it to a beat.',
      },
    ],
  },
  {
    id: 'motion',
    title: 'Motion & Weave',
    tools: [
      {
        name: 'muse_update_beat',
        description: 'Patch beat timing, 3D phone finish/layout/punch-in/screen, scene plate/trim/layout, or card copy/reveal.',
      },
      {
        name: 'muse_analyze_motion',
        description: 'Detect character reaction onsets on a scene plate and propose or apply optimal plate trim and cue snaps.',
      },
      {
        name: 'muse_export_beat_sheet',
        description: 'Export the Weave Beat-by-Beat Markdown/JSON table and ready-to-paste Seedance 2.5 motion prompt.',
      },
    ],
  },
  {
    id: 'render',
    title: 'Render & Preview',
    tools: [
      {
        name: 'muse_preview_frames',
        description: 'Capture 1–5 fast keyframe PNG stills to inspect framing, typography, and bubble placement.',
      },
      {
        name: 'muse_render',
        description: 'Render 1080p MP4s, transparent ProRes 4444 / PNG overlays, or stills (async cloud Sandbox job on Vercel).',
      },
      {
        name: 'muse_get_render_status',
        description: 'Poll an async render job for phase, frame progress percentage, errors, and artifact download URLs.',
      },
      {
        name: 'muse_open_editor',
        description: 'Return a deep-linked Muse Studio editor URL (project, format, locale, beat), with optional local open.',
      },
    ],
  },
];

export const TOTAL_MCP_TOOLS = MCP_TOOL_GROUPS.reduce((sum, group) => sum + group.tools.length, 0);

interface StarterPrompt {
  id: string;
  tag: string;
  title: string;
  prompt: string;
}

const STARTER_PROMPTS: readonly StarterPrompt[] = [
  {
    id: 'localize',
    tag: 'Script & Locales',
    title: 'Update script & localize',
    prompt:
      'Clone "parents-school-pickup" into a new Muse project with muse_create_project, update the "pickup" conversation cues with localized ja-JP and de-DE lines via muse_set_dialogue (autoTime: true), then run muse_validate for 9x16 and 16x9 and report any warnings.',
  },
  {
    id: 'weave-higgsfield',
    tag: 'Weave / Higgsfield → Muse',
    title: 'Bring in a generated shot',
    prompt:
      'Take the generated video or image URL from Weave or Higgsfield, import it into my Muse project with muse_import_asset_from_url (kind: "plate" or "screen", attached to the target beatId), inspect key frames via muse_preview_frames, and queue a 9x16 + 16x9 render with muse_render.',
  },
  {
    id: 'figma-polish',
    tag: 'Figma → Muse',
    title: 'Pull Figma mocks & polish',
    prompt:
      'Import this Figma frame URL at @3x into the phone screen beat with muse_import_figma, verify zero overlap or layout warnings with muse_validate and muse_preview_frames, then run muse_render and poll muse_get_render_status until the MP4 download links are ready.',
  },
];

function formatShortDate(iso: string | null | undefined, emptyLabel = 'Never'): string {
  if (!iso) return emptyLabel;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function buildCursorSnippet(endpoint: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        muse: {
          url: endpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

function buildClaudeCodeCommand(endpoint: string, token: string): string {
  return `claude mcp add --transport http muse "${endpoint}" --header "Authorization: Bearer ${token}"`;
}

function buildCodexToml(endpoint: string): string {
  return `[mcp_servers.muse]\nurl = "${endpoint}"\nbearer_token_env_var = "MUSE_API_KEY"`;
}

function buildCodexExport(token: string): string {
  return `export MUSE_API_KEY="${token}"`;
}

function buildCurlSmokeTest(endpoint: string, token: string): string {
  return [
    '# 1. Initialize Streamable HTTP MCP session',
    `curl -sS -X POST "${endpoint}" \\`,
    '  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \\',
    `  -H "Authorization: Bearer ${token}" \\`,
    `  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"muse-check","version":"1.0.0"}}}'`,
    '',
    '# 2. List all 15 Muse tools',
    `curl -sS -X POST "${endpoint}" \\`,
    '  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \\',
    `  -H "Authorization: Bearer ${token}" \\`,
    `  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'`,
  ].join('\n');
}

interface CopyableBlockProps {
  id: string;
  label: string;
  code: string;
  copiedId: string | null;
  onCopy: (id: string, text: string, toastLabel: string) => void;
  toastLabel: string;
  testId?: string;
}

function CopyableBlock({ id, label, code, copiedId, onCopy, toastLabel, testId }: CopyableBlockProps) {
  const isCopied = copiedId === id;
  return (
    <div className="mcp-code-block" data-testid={testId}>
      <div className="mcp-code-head">
        <span className="mcp-code-label">{label}</span>
        <ActionButton
          size="XS"
          isQuiet
          UNSAFE_className="s2-btn-centered"
          onPress={() => onCopy(id, code, toastLabel)}
          data-testid={testId ? `${testId}-copy` : undefined}
        >
          <span className="s2-btn-inner">
            {isCopied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
            <span>{isCopied ? 'Copied' : 'Copy'}</span>
          </span>
        </ActionButton>
      </div>
      <pre className="mcp-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface FreshApiKey {
  id: string;
  name: string;
  token: string;
}

export function McpSetupPage() {
  const [overview, setOverview] = useState<ConnectionsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [authBlocked, setAuthBlocked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [keyLabel, setKeyLabel] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [freshKey, setFreshKey] = useState<FreshApiKey | null>(null);

  const [clientTab, setClientTab] = useState<AgentClientTab>('cursor');
  const [toolsExpanded, setToolsExpanded] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const html = document.documentElement;
    const prevScheme = html.dataset.colorScheme;
    const prevTitle = document.title;
    html.dataset.colorScheme = 'dark';
    document.title = 'Muse Studio · Agent & MCP Setup';
    return () => {
      if (prevScheme === undefined) delete html.dataset.colorScheme;
      else html.dataset.colorScheme = prevScheme;
      document.title = prevTitle;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      setLoadError(null);
      setAuthBlocked(false);
      const data = await api.getConnections();
      setOverview(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthBlocked(true);
      } else {
        setLoadError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCopy = useCallback((id: string, text: string, label: string) => {
    const clipboard = navigator.clipboard;
    if (clipboard?.writeText) {
      void clipboard
        .writeText(text)
        .then(() => sonner.success(`${label} copied`))
        .catch(() => sonner.error(`Couldn't copy ${label.toLowerCase()}`));
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1600);
  }, []);

  const handleGenerateKey = async () => {
    setKeyBusy(true);
    try {
      const name = keyLabel.trim() || DEFAULT_KEY_LABEL;
      const created = await api.createApiKey(name);
      setFreshKey({ id: created.apiKey.id, name: created.apiKey.name, token: created.token });
      setKeyLabel('');
      sonner.success('API key generated and injected into snippets');
      await refresh();
    } catch (err) {
      sonner.error((err as Error).message, { duration: 6000 });
    } finally {
      setKeyBusy(false);
    }
  };

  const handleRevokeKey = async (key: PublicApiKey) => {
    setRevokingId(key.id);
    try {
      await api.revokeApiKey(key.id);
      setFreshKey((curr) => (curr?.id === key.id ? null : curr));
      sonner.info(`Revoked "${key.name}"`);
      await refresh();
    } catch (err) {
      sonner.error((err as Error).message, { duration: 6000 });
    } finally {
      setRevokingId(null);
    }
  };

  const liveEndpoint = useMemo(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      return `${window.location.origin}/api/mcp`;
    }
    return overview?.mcpEndpoint ?? '/api/mcp';
  }, [overview?.mcpEndpoint]);

  const activeToken = freshKey?.token ?? PLACEHOLDER_API_KEY;
  const keys = overview?.apiKeys ?? [];
  const apiHealthy = !loadError;

  const cursorSnippet = useMemo(() => buildCursorSnippet(liveEndpoint, activeToken), [liveEndpoint, activeToken]);
  const claudeCommand = useMemo(() => buildClaudeCodeCommand(liveEndpoint, activeToken), [liveEndpoint, activeToken]);
  const codexToml = useMemo(() => buildCodexToml(liveEndpoint), [liveEndpoint]);
  const codexExport = useMemo(() => buildCodexExport(activeToken), [activeToken]);
  const curlSmoke = useMemo(() => buildCurlSmokeTest(liveEndpoint, activeToken), [liveEndpoint, activeToken]);

  const renderClientPanel = () => {
    switch (clientTab) {
      case 'cursor':
        return (
          <div className="mcp-client-panel" data-testid="mcp-panel-cursor">
            <CopyableBlock
              id="cursor-json"
              label=".cursor/mcp.json"
              code={cursorSnippet}
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="Cursor MCP config"
              testId="snippet-cursor"
            />
            <ol className="mcp-steps-list">
              <li>
                <span className="mcp-steps-bullet">1.</span>
                <span>
                  Save to <code className="mcp-inline-code">.cursor/mcp.json</code> (project) or{' '}
                  <code className="mcp-inline-code">~/.cursor/mcp.json</code> (global).
                </span>
              </li>
              <li>
                <span className="mcp-steps-bullet">2.</span>
                <span>
                  Reload MCP servers in Cursor Settings → Tools &amp; MCP to activate all {TOTAL_MCP_TOOLS} Muse tools.
                </span>
              </li>
            </ol>
          </div>
        );

      case 'claude-code':
        return (
          <div className="mcp-client-panel" data-testid="mcp-panel-claude-code">
            <CopyableBlock
              id="claude-add"
              label="Terminal — Add Muse MCP server"
              code={claudeCommand}
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="Claude Code command"
              testId="snippet-claude-code"
            />
            <CopyableBlock
              id="claude-list"
              label="Verify registration"
              code="claude mcp list"
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="Verification command"
              testId="snippet-claude-verify"
            />
            <p className="mcp-lead">
              Registers Muse over Streamable HTTP for the current repo. Add{' '}
              <code className="mcp-inline-code">--scope user</code> to make it available across all projects.
            </p>
          </div>
        );

      case 'codex':
        return (
          <div className="mcp-client-panel" data-testid="mcp-panel-codex">
            <CopyableBlock
              id="codex-toml"
              label="~/.codex/config.toml"
              code={codexToml}
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="Codex config.toml"
              testId="snippet-codex-toml"
            />
            <CopyableBlock
              id="codex-export"
              label="Shell environment (~/.zshrc or current shell)"
              code={codexExport}
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="MUSE_API_KEY export"
              testId="snippet-codex-export"
            />
            <p className="mcp-lead">
              Prefer exporting <code className="mcp-inline-code">MUSE_API_KEY</code> so credentials stay out of config
              files; alternatively set{' '}
              <code className="mcp-inline-code">{`http_headers = { Authorization = "Bearer ${activeToken}" }`}</code>{' '}
              under <code className="mcp-inline-code">[mcp_servers.muse]</code>.
            </p>
          </div>
        );

      case 'http':
        return (
          <div className="mcp-client-panel" data-testid="mcp-panel-http">
            <div className="mcp-kv-grid">
              <div className="mcp-kv-box">
                <div className="mcp-kv-main">
                  <span className="mcp-kv-label">Streamable HTTP Endpoint</span>
                  <code className="mcp-kv-val">{liveEndpoint}</code>
                </div>
                <ActionButton
                  size="XS"
                  isQuiet
                  UNSAFE_className="s2-btn-centered"
                  onPress={() => handleCopy('http-url', liveEndpoint, 'Endpoint URL')}
                >
                  <span className="s2-btn-inner">
                    {copiedId === 'http-url' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                    <span>Copy</span>
                  </span>
                </ActionButton>
              </div>
              <div className="mcp-kv-box">
                <div className="mcp-kv-main">
                  <span className="mcp-kv-label">Authorization Header</span>
                  <code className="mcp-kv-val">{`Authorization: Bearer ${activeToken}`}</code>
                </div>
                <ActionButton
                  size="XS"
                  isQuiet
                  UNSAFE_className="s2-btn-centered"
                  onPress={() => handleCopy('http-auth', `Authorization: Bearer ${activeToken}`, 'Authorization header')}
                >
                  <span className="s2-btn-inner">
                    {copiedId === 'http-auth' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                    <span>Copy</span>
                  </span>
                </ActionButton>
              </div>
            </div>
            <CopyableBlock
              id="http-curl"
              label="curl smoke test (initialize + tools/list)"
              code={curlSmoke}
              copiedId={copiedId}
              onCopy={handleCopy}
              toastLabel="curl smoke test"
              testId="snippet-http-curl"
            />
            <p className="mcp-lead">
              Works with Claude Desktop custom connectors and any Streamable HTTP MCP client. Pair Muse alongside{' '}
              <code className="mcp-inline-code">Figma / Weave</code> or{' '}
              <code className="mcp-inline-code">Higgsfield</code> MCPs in the same agent session to generate assets and
              import them directly via <code className="mcp-inline-code">muse_import_asset_from_url</code>.
            </p>
          </div>
        );

      default: {
        const exhaustive: never = clientTab;
        return exhaustive;
      }
    }
  };

  return (
    <Provider colorScheme="dark" background="base" UNSAFE_className="mcp-page-provider">
      <header className="mcp-header" data-testid="mcp-setup-header">
        <div className="mcp-header-left">
          <span className="mcp-brand-title">
            Muse Studio
            <span className="mcp-brand-sep" aria-hidden="true">
              ·
            </span>
            <span className="mcp-brand-sub">Agent &amp; MCP Setup</span>
          </span>
        </div>

        <div className="mcp-header-right">
          <div className="mcp-status-pill" data-testid="mcp-status-pill">
            <span
              className={`mcp-status-dot${apiHealthy ? '' : ' mcp-status-dot-offline'}`}
              aria-hidden="true"
            />
            <span className="mcp-status-endpoint">
              <span>Endpoint:</span>
              <code data-testid="mcp-header-endpoint">{liveEndpoint}</code>
            </span>
            <button
              type="button"
              className="mcp-status-copy"
              aria-label="Copy MCP endpoint URL"
              onClick={() => handleCopy('header-endpoint', liveEndpoint, 'Endpoint URL')}
            >
              {copiedId === 'header-endpoint' ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
            </button>
            <span className="mcp-status-divider" aria-hidden="true" />
            <span className="mcp-status-count" data-testid="mcp-tool-count">
              {TOTAL_MCP_TOOLS} tools
            </span>
          </div>

          <a href="/" className="mcp-back-link" data-testid="back-to-studio">
            <ArrowLeftIcon size={13} />
            <span>Back to Studio</span>
          </a>
        </div>
      </header>

      <main className="mcp-scroll" data-testid="mcp-setup-page">
        <div className="mcp-container">
          <div className="mcp-intro">
            <h1 className="mcp-intro-title">Connect your agent to Muse Studio</h1>
            <p className="mcp-intro-sub">
              Mint a personal API key once, copy the config for Cursor, Claude Code, Codex, or any Streamable HTTP MCP
              client, and edit projects, import media, inspect preview frames, or queue cloud renders directly from chat.
            </p>
          </div>

          {/* ---------- Section 1: API Key ---------- */}
          <section className="mcp-card" aria-labelledby="mcp-sec-key">
            <div className="mcp-card-header">
              <div className="mcp-card-heading">
                <span className="mcp-step-num">1</span>
                <h2 className="mcp-card-title" id="mcp-sec-key">
                  API Key
                </h2>
              </div>
              <div className="mcp-card-meta">
                {freshKey ? (
                  <span className="mcp-badge mcp-badge-accent">Auto-filled below</span>
                ) : (
                  <span>
                    {keys.length} active key{keys.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>
            </div>

            <div className="mcp-card-body">
              <p className="mcp-lead">
                Generate a personal <code className="mcp-inline-code">muse_pat_…</code> key for your agent. Newly minted
                keys are shown once and automatically populate every snippet below.
              </p>

              {authBlocked ? (
                <div className="mcp-auth-notice" role="status">
                  <span>Sign in to Muse Studio to generate or revoke personal API keys.</span>
                  <a href="/" className="mcp-back-link">
                    Open Studio to sign in
                  </a>
                </div>
              ) : (
                <>
                  <form
                    className="mcp-key-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleGenerateKey();
                    }}
                  >
                    <input
                      type="text"
                      value={keyLabel}
                      onChange={(e) => setKeyLabel(e.target.value)}
                      placeholder={`Key label (default: ${DEFAULT_KEY_LABEL})`}
                      aria-label="API key label"
                      className="mcp-key-input"
                      data-testid="mcp-key-label-input"
                      disabled={keyBusy}
                    />
                    <Button
                      variant="accent"
                      size="M"
                      type="submit"
                      isDisabled={keyBusy}
                      UNSAFE_className="s2-btn-centered"
                      data-testid="mcp-generate-key-btn"
                    >
                      <span className="s2-btn-inner">
                        <KeyRoundIcon size={13} />
                        <span>{keyBusy ? 'Generating…' : 'Generate API Key'}</span>
                      </span>
                    </Button>
                  </form>

                  {loadError && (
                    <div className="mcp-alert" role="alert">
                      {loadError}
                    </div>
                  )}

                  {freshKey && (
                    <div className="mcp-fresh-key" data-testid="mcp-fresh-key">
                      <div className="mcp-fresh-key-head">
                        <span>{freshKey.name} — shown once, injected into all snippets below</span>
                        <ActionButton
                          size="XS"
                          UNSAFE_className="s2-btn-centered"
                          onPress={() => handleCopy('fresh-key', freshKey.token, 'API key')}
                          data-testid="mcp-copy-fresh-key"
                        >
                          <span className="s2-btn-inner">
                            {copiedId === 'fresh-key' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                            <span>{copiedId === 'fresh-key' ? 'Copied' : 'Copy key'}</span>
                          </span>
                        </ActionButton>
                      </div>
                      <code className="mcp-fresh-key-value" data-testid="mcp-fresh-key-token">
                        {freshKey.token}
                      </code>
                    </div>
                  )}

                  <div className="mcp-keys-table-wrap">
                    {loading ? (
                      <div className="mcp-keys-empty">Loading active keys…</div>
                    ) : keys.length === 0 ? (
                      <div className="mcp-keys-empty" data-testid="mcp-keys-empty">
                        No active API keys yet. Generate one above to populate your agent configuration.
                      </div>
                    ) : (
                      <div data-testid="mcp-keys-list">
                        {keys.map((k) => (
                          <div key={k.id} className="mcp-key-row" data-testid={`mcp-key-row-${k.id}`}>
                            <span className="mcp-key-name">{k.name}</span>
                            <code className="mcp-key-prefix">{k.prefix}…</code>
                            <span className="mcp-key-date">Created {formatShortDate(k.createdAt, '—')}</span>
                            <span className="mcp-key-date">Used {formatShortDate(k.lastUsedAt, 'Never')}</span>
                            <ActionButton
                              size="XS"
                              isQuiet
                              isDisabled={revokingId === k.id}
                              UNSAFE_className="s2-btn-centered"
                              onPress={() => void handleRevokeKey(k)}
                              data-testid={`mcp-revoke-key-${k.id}`}
                            >
                              <span className="s2-btn-inner">
                                {revokingId === k.id ? 'Revoking…' : 'Revoke'}
                              </span>
                            </ActionButton>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>

          {/* ---------- Section 2: Connect Your Agent ---------- */}
          <section className="mcp-card" aria-labelledby="mcp-sec-connect">
            <div className="mcp-card-header">
              <div className="mcp-card-heading">
                <span className="mcp-step-num">2</span>
                <h2 className="mcp-card-title" id="mcp-sec-connect">
                  Connect Your Agent
                </h2>
              </div>
              <div
                className="mcp-seg-bar"
                role="tablist"
                aria-label="MCP client"
                onKeyDown={(e) => {
                  const idx = CLIENT_TABS.findIndex((t) => t.id === clientTab);
                  if (idx === -1) return;
                  let nextIdx: number | null = null;
                  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % CLIENT_TABS.length;
                  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + CLIENT_TABS.length) % CLIENT_TABS.length;
                  else if (e.key === 'Home') nextIdx = 0;
                  else if (e.key === 'End') nextIdx = CLIENT_TABS.length - 1;
                  if (nextIdx !== null) {
                    e.preventDefault();
                    setClientTab(CLIENT_TABS[nextIdx]!.id);
                  }
                }}
              >
                {CLIENT_TABS.map((tab) => {
                  const selected = clientTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      className={`mcp-seg-btn${selected ? ' is-active' : ''}`}
                      data-testid={`mcp-tab-${tab.id}`}
                      onClick={() => setClientTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mcp-card-body">{renderClientPanel()}</div>
          </section>

          {/* ---------- Section 3: Pairing + Starter Prompts ---------- */}
          <section className="mcp-card" aria-labelledby="mcp-sec-prompts">
            <div className="mcp-card-header">
              <div className="mcp-card-heading">
                <span className="mcp-step-num">3</span>
                <h2 className="mcp-card-title" id="mcp-sec-prompts">
                  Pair with Figma, Weave &amp; Higgsfield
                </h2>
              </div>
              <div className="mcp-card-meta">
                <span>Copyable starter prompts</span>
              </div>
            </div>

            <div className="mcp-card-body">
              <p className="mcp-lead">
                Keep Muse connected alongside your Figma, Weave, or Higgsfield MCP servers in the same session. Generate
                a video shot or export a frame there, then paste any workflow below to pull it straight into a beat and
                render.
              </p>

              <div className="mcp-prompts-grid">
                {STARTER_PROMPTS.map((item) => {
                  const copyKey = `prompt-${item.id}`;
                  const isCopied = copiedId === copyKey;
                  return (
                    <article key={item.id} className="mcp-prompt-card" data-testid={`starter-prompt-${item.id}`}>
                      <div className="mcp-prompt-head">
                        <span className="mcp-prompt-tag">{item.tag}</span>
                        <h3 className="mcp-prompt-title">{item.title}</h3>
                      </div>
                      <p className="mcp-prompt-text">{item.prompt}</p>
                      <div className="mcp-prompt-footer">
                        <ActionButton
                          size="XS"
                          isQuiet
                          UNSAFE_className="s2-btn-centered"
                          onPress={() => handleCopy(copyKey, item.prompt, item.title)}
                        >
                          <span className="s2-btn-inner">
                            {isCopied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                            <span>{isCopied ? 'Copied' : 'Copy prompt'}</span>
                          </span>
                        </ActionButton>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ---------- Section 4: Available Tools Reference ---------- */}
          <section className="mcp-card" aria-labelledby="mcp-sec-tools">
            <div className="mcp-card-header">
              <div className="mcp-card-heading">
                <span className="mcp-step-num">4</span>
                <h2 className="mcp-card-title" id="mcp-sec-tools">
                  Available Tools Reference
                </h2>
              </div>
              <div className="mcp-card-meta">
                <span className="mcp-badge">{TOTAL_MCP_TOOLS} tools</span>
                <button
                  type="button"
                  className="mcp-tools-toggle"
                  aria-expanded={toolsExpanded}
                  onClick={() => setToolsExpanded((v) => !v)}
                  data-testid="mcp-tools-toggle"
                >
                  {toolsExpanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                  <span>{toolsExpanded ? 'Collapse' : 'Expand'}</span>
                </button>
              </div>
            </div>

            {toolsExpanded && (
              <div className="mcp-card-body" data-testid="mcp-tools-reference">
                <div className="mcp-tool-groups">
                  {MCP_TOOL_GROUPS.map((group) => (
                    <div key={group.id} className="mcp-tool-group" data-testid={`mcp-tool-group-${group.id}`}>
                      <div className="mcp-tool-group-head">
                        <span className="mcp-tool-group-title">{group.title}</span>
                        <span className="mcp-tool-group-count">{group.tools.length}</span>
                      </div>
                      <div className="mcp-tool-list">
                        {group.tools.map((tool) => (
                          <div key={tool.name} className="mcp-tool-row">
                            <code className="mcp-tool-name">{tool.name}</code>
                            <span className="mcp-tool-desc">{tool.description}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </Provider>
  );
}

import {
  ActionButton,
  Button,
  SegmentedControl,
  SegmentedControlItem,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from '@react-spectrum/s2';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  PlugIcon,
  RefreshCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import {
  api,
  type ConnectionsOverview,
  type PublicConnection,
} from '../editor/api';
import {
  notifyConnectionsChanged,
  setConnectionsTab,
  useConnectionsUi,
  type ConnectionsTabId,
} from '../editor/connectionsState';
import { setState, toast } from '../editor/store';

type McpAuthChoice = 'oauth' | 'bearer' | 'api_key' | 'none';
type McpPresetId = 'figma-mcp' | 'higgsfield' | 'custom';

const MCP_PRESETS: Record<McpPresetId, { label: string; name: string; serverUrl: string; authType: McpAuthChoice; headerName?: string }> = {
  'figma-mcp': {
    label: 'Figma MCP',
    name: 'Figma MCP',
    serverUrl: 'https://mcp.figma.com/mcp',
    authType: 'oauth',
  },
  higgsfield: {
    label: 'Higgsfield',
    name: 'Higgsfield',
    serverUrl: 'https://mcp.higgsfield.ai/mcp',
    authType: 'bearer',
  },
  custom: {
    label: 'Custom MCP',
    name: '',
    serverUrl: '',
    authType: 'bearer',
  },
};

function copyText(text: string, label: string) {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast(`${label} copied`, 'success'))
    .catch(() => toast(`Couldn't copy ${label.toLowerCase()}`, 'error'));
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function authBadgeLabel(authType: PublicConnection['authType']): string {
  switch (authType) {
    case 'oauth':
      return 'OAuth';
    case 'bearer':
      return 'Bearer';
    case 'api_key':
      return 'API Key';
    case 'pat':
      return 'PAT';
    case 'none':
      return 'Open';
    default: {
      const exhaustive: never = authType;
      return String(exhaustive);
    }
  }
}

export function ConnectionsDialogS2() {
  const activeTab = useConnectionsUi((s) => s.tab);
  const [data, setData] = useState<ConnectionsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Figma tab state
  const [figmaToken, setFigmaToken] = useState('');
  const [figmaBusy, setFigmaBusy] = useState(false);
  const [figmaError, setFigmaError] = useState<string | null>(null);

  // External MCPs tab state
  const [preset, setPreset] = useState<McpPresetId>('figma-mcp');
  const [mcpName, setMcpName] = useState(MCP_PRESETS['figma-mcp'].name);
  const [mcpUrl, setMcpUrl] = useState(MCP_PRESETS['figma-mcp'].serverUrl);
  const [mcpAuthType, setMcpAuthType] = useState<McpAuthChoice>(MCP_PRESETS['figma-mcp'].authType);
  const [mcpToken, setMcpToken] = useState('');
  const [mcpHeaderName, setMcpHeaderName] = useState('X-API-Key');
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  // Agent API tab state
  const [keyName, setKeyName] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [freshKey, setFreshKey] = useState<{ name: string; token: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const close = () => setState({ modal: null });

  const refresh = useCallback(async () => {
    try {
      setLoadError(null);
      const overview = await api.getConnections();
      setData(overview);
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const markCopied = (id: string, text: string, label: string) => {
    copyText(text, label);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
  };

  // ---------- Figma actions ----------
  const handleFigmaPatConnect = async () => {
    const trimmed = figmaToken.trim();
    if (!trimmed) return;
    setFigmaBusy(true);
    setFigmaError(null);
    try {
      await api.connectFigmaToken(trimmed);
      setFigmaToken('');
      toast('Connected Figma account', 'success');
      notifyConnectionsChanged();
      await refresh();
    } catch (e) {
      setFigmaError((e as Error).message);
    } finally {
      setFigmaBusy(false);
    }
  };

  const handleFigmaDisconnect = async () => {
    setFigmaBusy(true);
    setFigmaError(null);
    try {
      await api.disconnectFigma();
      toast('Disconnected Figma', 'info');
      notifyConnectionsChanged();
      await refresh();
    } catch (e) {
      setFigmaError((e as Error).message);
    } finally {
      setFigmaBusy(false);
    }
  };

  // ---------- External MCP actions ----------
  const applyPreset = (id: McpPresetId) => {
    const p = MCP_PRESETS[id];
    setPreset(id);
    setMcpName(p.name);
    setMcpUrl(p.serverUrl);
    setMcpAuthType(p.authType);
    if (p.headerName) setMcpHeaderName(p.headerName);
    setMcpToken('');
    setMcpError(null);
  };

  const handleAddMcp = async () => {
    if (!mcpName.trim() || !mcpUrl.trim()) return;
    setMcpBusy(true);
    setMcpError(null);
    try {
      await api.addMcpServer({
        name: mcpName.trim(),
        serverUrl: mcpUrl.trim(),
        authType: mcpAuthType,
        ...(mcpAuthType === 'bearer' || mcpAuthType === 'api_key' ? { token: mcpToken.trim() || undefined } : {}),
        ...(mcpAuthType === 'api_key' ? { headerName: mcpHeaderName.trim() || 'Authorization' } : {}),
        preset,
      });
      setMcpToken('');
      toast(`Added ${mcpName.trim()}`, 'success');
      notifyConnectionsChanged();
      await refresh();
    } catch (e) {
      setMcpError((e as Error).message);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleTestMcp = async (conn: PublicConnection) => {
    setTestingId(conn.id);
    try {
      const res = await api.testMcpServer(conn.id);
      if (res.ok) {
        toast(`${conn.name}: ${res.tools.length} tool${res.tools.length === 1 ? '' : 's'} discovered`, 'success');
        setExpandedTools((prev) => ({ ...prev, [conn.id]: true }));
      } else {
        toast(`${conn.name}: ${res.error ?? 'Connection failed'}`, 'error', 6000);
      }
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteMcp = async (conn: PublicConnection) => {
    try {
      await api.deleteMcpServer(conn.id);
      toast(`Removed ${conn.name}`, 'info');
      notifyConnectionsChanged();
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  };

  // ---------- Agent API key actions ----------
  const handleCreateApiKey = async () => {
    setKeyBusy(true);
    try {
      const label = keyName.trim() || 'Internal Chat Agent';
      const created = await api.createApiKey(label);
      setFreshKey({ name: created.apiKey.name, token: created.token });
      setKeyName('');
      toast('API key generated', 'success');
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    } finally {
      setKeyBusy(false);
    }
  };

  const handleRevokeKey = async (id: string, name: string) => {
    try {
      await api.revokeApiKey(id);
      toast(`Revoked "${name}"`, 'info');
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  };

  const liveMcpEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/mcp`
      : (data?.mcpEndpoint ?? '/api/mcp');

  const mcpSnippet = useMemo(() => {
    const tokenPlaceholder = freshKey?.token ?? '<YOUR_MUSE_API_KEY>';
    return JSON.stringify(
      {
        mcpServers: {
          'muse-studio': {
            url: liveMcpEndpoint,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [liveMcpEndpoint, freshKey]);

  const mcpCount = data?.mcpServers.length ?? 0;
  const keyCount = data?.apiKeys.length ?? 0;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="s2-conn-dialog gap-0 overflow-hidden p-0 sm:max-w-[560px]"
        data-testid="connections-dialog"
      >
        <DialogHeader className="s2-conn-header">
          <DialogTitle className="s2-conn-title">
            <PlugIcon size={14} style={{ opacity: 0.75 }} />
            <span>Connections</span>
          </DialogTitle>
        </DialogHeader>

        <Tabs
          aria-label="Connections sections"
          density="compact"
          selectedKey={activeTab}
          onSelectionChange={(k) => setConnectionsTab(String(k) as ConnectionsTabId)}
          UNSAFE_className="s2-conn-tabs"
        >
          <div className="s2-conn-tablist-wrap">
            <TabList>
              <Tab id="figma" data-testid="conn-tab-figma">
                Figma
              </Tab>
              <Tab id="mcp" data-testid="conn-tab-mcp">
                External MCPs
                {mcpCount > 0 && <span className="s2-tab-count">{mcpCount}</span>}
              </Tab>
              <Tab id="api" data-testid="conn-tab-api">
                Agent API
                {keyCount > 0 && <span className="s2-tab-count">{keyCount}</span>}
              </Tab>
            </TabList>
          </div>

          {loadError && (
            <div className="s2-conn-error-banner" role="alert">
              {loadError}
            </div>
          )}

          {/* ---------- Tab 1: Figma ---------- */}
          <TabPanel id="figma" UNSAFE_className="s2-conn-panel">
            <div className="s2-conn-body">
              <p className="s2-conn-lead">
                Used automatically when importing Figma mockups into Assets.
              </p>

              <div className="s2-conn-status-row" data-testid="figma-connection-status">
                <div className="s2-conn-status-main">
                  <span className="s2-conn-status-label">
                    {loading
                      ? 'Checking…'
                      : data?.figma.connected
                        ? data.figma.account?.handle ||
                          data.figma.account?.email ||
                          (data.figma.source === 'env' ? 'Workspace FIGMA_TOKEN' : 'Connected')
                        : 'Not connected'}
                  </span>
                  {data?.figma.connected && (
                    <span className="s2-conn-status-sub">
                      {data.figma.account?.email && data.figma.account?.handle
                        ? data.figma.account.email
                        : data.figma.connection?.secretPreview
                          ? data.figma.connection.secretPreview
                          : data.figma.source === 'env'
                            ? 'Server environment fallback'
                            : ''}
                    </span>
                  )}
                </div>
                <div className="s2-conn-status-right">
                  {data?.figma.connected && (
                    <span className="s2-pill s2-pill-accent">
                      {data.figma.source === 'oauth' ? 'OAuth' : data.figma.source === 'pat' ? 'PAT' : 'Env'}
                    </span>
                  )}
                  {data?.figma.connection && (
                    <ActionButton
                      size="S"
                      isQuiet
                      isDisabled={figmaBusy}
                      UNSAFE_className="s2-btn-centered"
                      onPress={() => void handleFigmaDisconnect()}
                      data-testid="figma-disconnect"
                    >
                      <span className="s2-btn-inner">Disconnect</span>
                    </ActionButton>
                  )}
                </div>
              </div>

              {data?.figmaOAuthAvailable && (
                <div className="s2-conn-section">
                  <div className="s2-subhead">
                    <span className="s2-subhead-label">Figma OAuth</span>
                  </div>
                  <Button
                    variant="accent"
                    size="S"
                    UNSAFE_className="s2-btn-centered"
                    onPress={() => window.location.assign('/api/connections/figma/oauth/start')}
                    data-testid="figma-oauth-connect"
                  >
                    <span className="s2-btn-inner">
                      <ExternalLinkIcon size={13} />
                      <span>{data.figma.source === 'oauth' ? 'Reconnect with Figma' : 'Connect with Figma'}</span>
                    </span>
                  </Button>
                </div>
              )}

              <div className="s2-conn-section">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Connect with Personal Access Token</span>
                  <span className="s2-conn-hint">Figma Settings → Security → Personal access tokens</span>
                </div>
                <form
                  className="s2-conn-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleFigmaPatConnect();
                  }}
                >
                  <input
                    type="password"
                    value={figmaToken}
                    onChange={(e) => {
                      setFigmaToken(e.target.value);
                      if (figmaError) setFigmaError(null);
                    }}
                    placeholder="figd_…"
                    aria-label="Figma Personal Access Token"
                    data-testid="figma-pat-input"
                    className="s2-text-input s2-conn-mono-input"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={figmaBusy}
                  />
                  <Button
                    variant={data?.figmaOAuthAvailable ? 'secondary' : 'accent'}
                    size="S"
                    type="submit"
                    isDisabled={!figmaToken.trim() || figmaBusy}
                    UNSAFE_className="s2-btn-centered"
                    data-testid="figma-pat-submit"
                  >
                    <span className="s2-btn-inner">{figmaBusy ? 'Testing…' : 'Connect'}</span>
                  </Button>
                </form>
                {figmaError && (
                  <div className="s2-conn-inline-error" role="alert">
                    {figmaError}
                  </div>
                )}
              </div>
            </div>
          </TabPanel>

          {/* ---------- Tab 2: External MCPs ---------- */}
          <TabPanel id="mcp" UNSAFE_className="s2-conn-panel">
            <div className="s2-conn-body">
              <div className="s2-conn-section s2-conn-section-first">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Add remote MCP server</span>
                  <div className="s2-conn-preset-row">
                    {(['figma-mcp', 'higgsfield', 'custom'] as const).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => applyPreset(id)}
                        className={`s2-conn-preset-btn${preset === id ? ' is-active' : ''}`}
                        data-testid={`mcp-preset-${id}`}
                      >
                        {MCP_PRESETS[id].label}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  className="s2-conn-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddMcp();
                  }}
                >
                  <div className="s2-conn-grid-2">
                    <label className="s2-conn-field">
                      <span className="s2-conn-field-label">Name</span>
                      <input
                        type="text"
                        value={mcpName}
                        onChange={(e) => setMcpName(e.target.value)}
                        placeholder="Higgsfield"
                        className="s2-text-input"
                        data-testid="mcp-name-input"
                        disabled={mcpBusy}
                      />
                    </label>
                    <label className="s2-conn-field">
                      <span className="s2-conn-field-label">Server URL</span>
                      <input
                        type="url"
                        value={mcpUrl}
                        onChange={(e) => setMcpUrl(e.target.value)}
                        placeholder="https://mcp.example.com/mcp"
                        className="s2-text-input s2-conn-mono-input"
                        data-testid="mcp-url-input"
                        disabled={mcpBusy}
                      />
                    </label>
                  </div>

                  <div className="s2-row">
                    <span className="s2-row-label">Auth</span>
                    <SegmentedControl
                      aria-label="MCP authentication type"
                      UNSAFE_className="s2-seg-compact"
                      selectedKey={mcpAuthType}
                      onSelectionChange={(k) => setMcpAuthType(String(k) as McpAuthChoice)}
                    >
                      <SegmentedControlItem id="oauth">OAuth</SegmentedControlItem>
                      <SegmentedControlItem id="bearer">Bearer</SegmentedControlItem>
                      <SegmentedControlItem id="api_key">API Key</SegmentedControlItem>
                      <SegmentedControlItem id="none">None</SegmentedControlItem>
                    </SegmentedControl>
                  </div>

                  {mcpAuthType === 'bearer' && (
                    <label className="s2-conn-field">
                      <span className="s2-conn-field-label">Bearer token</span>
                      <input
                        type="password"
                        value={mcpToken}
                        onChange={(e) => setMcpToken(e.target.value)}
                        placeholder="Paste token (encrypted at rest)"
                        className="s2-text-input s2-conn-mono-input"
                        autoComplete="off"
                        data-testid="mcp-token-input"
                        disabled={mcpBusy}
                      />
                    </label>
                  )}

                  {mcpAuthType === 'api_key' && (
                    <div className="s2-conn-grid-2">
                      <label className="s2-conn-field">
                        <span className="s2-conn-field-label">Header</span>
                        <input
                          type="text"
                          value={mcpHeaderName}
                          onChange={(e) => setMcpHeaderName(e.target.value)}
                          placeholder="X-API-Key"
                          className="s2-text-input s2-conn-mono-input"
                          disabled={mcpBusy}
                        />
                      </label>
                      <label className="s2-conn-field">
                        <span className="s2-conn-field-label">Key value</span>
                        <input
                          type="password"
                          value={mcpToken}
                          onChange={(e) => setMcpToken(e.target.value)}
                          placeholder="Paste key"
                          className="s2-text-input s2-conn-mono-input"
                          autoComplete="off"
                          data-testid="mcp-token-input"
                          disabled={mcpBusy}
                        />
                      </label>
                    </div>
                  )}

                  {mcpAuthType === 'oauth' && (
                    <div className="s2-conn-hint">
                      Uses MCP OAuth 2.1 + PKCE discovery. Add the server, then click Sign in.
                    </div>
                  )}

                  <div className="s2-conn-form-footer">
                    {mcpError ? (
                      <span className="s2-conn-inline-error" role="alert">
                        {mcpError}
                      </span>
                    ) : (
                      <span />
                    )}
                    <Button
                      variant="accent"
                      size="S"
                      type="submit"
                      isDisabled={!mcpName.trim() || !mcpUrl.trim() || mcpBusy}
                      UNSAFE_className="s2-btn-centered"
                      data-testid="mcp-add-submit"
                    >
                      <span className="s2-btn-inner">{mcpBusy ? 'Adding…' : 'Add server'}</span>
                    </Button>
                  </div>
                </form>
              </div>

              <div className="s2-conn-section">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Connected servers</span>
                  <span className="s2-conn-count">{mcpCount}</span>
                </div>

                {mcpCount === 0 ? (
                  <div className="s2-conn-empty">No external MCP servers added yet.</div>
                ) : (
                  <div className="s2-conn-list">
                    {data?.mcpServers.map((conn) => {
                      const tools = conn.metadata.tools ?? [];
                      const isExpanded = Boolean(expandedTools[conn.id]);
                      const isTesting = testingId === conn.id;
                      return (
                        <div key={conn.id} className="s2-conn-row" data-testid={`mcp-server-${conn.id}`}>
                          <div className="s2-conn-row-head">
                            <div className="s2-conn-row-info">
                              <div className="s2-conn-row-title-line">
                                <span className="s2-conn-row-name">{conn.name}</span>
                                <span className="s2-pill">{authBadgeLabel(conn.authType)}</span>
                                {conn.secretPreview && (
                                  <span className="s2-conn-preview">{conn.secretPreview}</span>
                                )}
                              </div>
                              <span className="s2-conn-row-url">{conn.serverUrl}</span>
                            </div>

                            <div className="s2-conn-row-actions">
                              {conn.authType === 'oauth' && !conn.hasSecret && (
                                <ActionButton
                                  size="XS"
                                  UNSAFE_className="s2-btn-centered"
                                  onPress={() =>
                                    window.location.assign(
                                      `/api/connections/mcp/${encodeURIComponent(conn.id)}/oauth/start`,
                                    )
                                  }
                                >
                                  <span className="s2-btn-inner">Sign in</span>
                                </ActionButton>
                              )}
                              <ActionButton
                                size="XS"
                                isQuiet
                                isDisabled={isTesting}
                                UNSAFE_className="s2-btn-centered"
                                onPress={() => void handleTestMcp(conn)}
                                data-testid={`mcp-test-${conn.id}`}
                              >
                                <span className="s2-btn-inner">
                                  <RefreshCwIcon size={11} className={isTesting ? 'animate-spin' : undefined} />
                                  <span>{isTesting ? 'Testing' : 'Test'}</span>
                                </span>
                              </ActionButton>
                              <button
                                type="button"
                                className="s2-icon-btn"
                                aria-label={`Disconnect ${conn.name}`}
                                onClick={() => void handleDeleteMcp(conn)}
                              >
                                <Trash2Icon size={12} />
                              </button>
                            </div>
                          </div>

                          {conn.metadata.lastError && (
                            <div className="s2-conn-inline-error">{conn.metadata.lastError}</div>
                          )}

                          {tools.length > 0 && (
                            <div className="s2-conn-tools-wrap">
                              <button
                                type="button"
                                className="s2-conn-tools-toggle"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedTools((prev) => ({ ...prev, [conn.id]: !prev[conn.id] }))
                                }
                              >
                                {isExpanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                                <span>
                                  {tools.length} discovered tool{tools.length === 1 ? '' : 's'}
                                </span>
                              </button>
                              {isExpanded && (
                                <div className="s2-conn-tools-list">
                                  {tools.map((tool) => (
                                    <div key={tool.name} className="s2-conn-tool-item">
                                      <span className="s2-conn-tool-name">{tool.name}</span>
                                      {tool.description && (
                                        <span className="s2-conn-tool-desc">{tool.description}</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </TabPanel>

          {/* ---------- Tab 3: Agent API ---------- */}
          <TabPanel id="api" UNSAFE_className="s2-conn-panel">
            <div className="s2-conn-body">
              <div className="s2-conn-section s2-conn-section-first">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Muse Remote MCP endpoint</span>
                  <a
                    href="/mcp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="s2-conn-setup-link"
                    data-testid="open-mcp-setup-page"
                  >
                    <span>Open shareable setup page (/mcp)</span>
                    <ExternalLinkIcon size={11} />
                  </a>
                </div>
                <div className="s2-conn-endpoint-bar">
                  <code className="s2-conn-code-inline" data-testid="agent-mcp-endpoint">
                    {liveMcpEndpoint}
                  </code>
                  <ActionButton
                    size="XS"
                    isQuiet
                    UNSAFE_className="s2-btn-centered"
                    onPress={() => markCopied('endpoint', liveMcpEndpoint, 'Endpoint URL')}
                  >
                    <span className="s2-btn-inner">
                      {copiedId === 'endpoint' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                      <span>Copy</span>
                    </span>
                  </ActionButton>
                </div>
              </div>

              <div className="s2-conn-section">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Personal API Keys</span>
                  <span className="s2-conn-count">{keyCount}</span>
                </div>
                <form
                  className="s2-conn-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleCreateApiKey();
                  }}
                >
                  <input
                    type="text"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="Key label (e.g. Internal Chat Agent)"
                    aria-label="API key name"
                    className="s2-text-input"
                    data-testid="api-key-name-input"
                    disabled={keyBusy}
                  />
                  <Button
                    variant="accent"
                    size="S"
                    type="submit"
                    isDisabled={keyBusy}
                    UNSAFE_className="s2-btn-centered"
                    data-testid="generate-api-key"
                  >
                    <span className="s2-btn-inner">
                      <KeyRoundIcon size={12} />
                      <span>Generate API Key</span>
                    </span>
                  </Button>
                </form>

                {freshKey && (
                  <div className="s2-conn-fresh-key" data-testid="fresh-api-key">
                    <div className="s2-conn-fresh-key-head">
                      <span>{freshKey.name} — shown once, copy it now</span>
                      <ActionButton
                        size="XS"
                        UNSAFE_className="s2-btn-centered"
                        onPress={() => markCopied('fresh-key', freshKey.token, 'API key')}
                      >
                        <span className="s2-btn-inner">
                          {copiedId === 'fresh-key' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                          <span>Copy key</span>
                        </span>
                      </ActionButton>
                    </div>
                    <code className="s2-conn-fresh-key-value">{freshKey.token}</code>
                  </div>
                )}

                {keyCount === 0 ? (
                  <div className="s2-conn-empty">No active API keys.</div>
                ) : (
                  <div className="s2-conn-list">
                    {data?.apiKeys.map((k) => (
                      <div key={k.id} className="s2-conn-key-row" data-testid={`api-key-${k.id}`}>
                        <div className="s2-conn-key-main">
                          <span className="s2-conn-row-name">{k.name}</span>
                          <code className="s2-conn-preview">{k.prefix}…</code>
                        </div>
                        <span className="s2-conn-key-meta">
                          Used {formatShortDate(k.lastUsedAt)}
                        </span>
                        <ActionButton
                          size="XS"
                          isQuiet
                          UNSAFE_className="s2-btn-centered"
                          onPress={() => void handleRevokeKey(k.id, k.name)}
                        >
                          <span className="s2-btn-inner">Revoke</span>
                        </ActionButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="s2-conn-section">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">MCP client config (Cursor / Claude / internal agent)</span>
                  <ActionButton
                    size="XS"
                    isQuiet
                    UNSAFE_className="s2-btn-centered"
                    onPress={() => markCopied('snippet', mcpSnippet, 'MCP config')}
                  >
                    <span className="s2-btn-inner">
                      {copiedId === 'snippet' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                      <span>Copy JSON</span>
                    </span>
                  </ActionButton>
                </div>
                <pre className="s2-conn-pre">{mcpSnippet}</pre>
              </div>
            </div>
          </TabPanel>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

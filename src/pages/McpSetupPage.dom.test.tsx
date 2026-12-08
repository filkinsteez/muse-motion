import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type ConnectionsOverview, type PublicApiKey } from '../editor/api';
import { MCP_TOOL_GROUPS, McpSetupPage, PLACEHOLDER_API_KEY, TOTAL_MCP_TOOLS } from './McpSetupPage';

// Stub @react-spectrum/s2 (whose dist CSS imports aren't transformed by Vitest's Node loader)
// with lightweight semantic controls that preserve onPress and form submit behavior.
vi.mock('@fontsource-variable/inter', () => ({}));
vi.mock('@react-spectrum/s2/page.css', () => ({}));
vi.mock('@react-spectrum/s2', () => ({
  Provider: ({ children, UNSAFE_className }: { children: ReactNode; UNSAFE_className?: string }) => (
    <div className={UNSAFE_className}>{children}</div>
  ),
  Button: ({
    children,
    type = 'button',
    isDisabled,
    onPress,
    ...rest
  }: {
    children: ReactNode;
    type?: 'button' | 'submit' | 'reset';
    isDisabled?: boolean;
    onPress?: () => void;
    'data-testid'?: string;
  }) => (
    <button
      type={type}
      disabled={isDisabled}
      data-testid={rest['data-testid']}
      onClick={() => {
        if (type !== 'submit') onPress?.();
      }}
    >
      {children}
    </button>
  ),
  ActionButton: ({
    children,
    isDisabled,
    onPress,
    ...rest
  }: {
    children: ReactNode;
    isDisabled?: boolean;
    onPress?: () => void;
    'data-testid'?: string;
  }) => (
    <button type="button" disabled={isDisabled} data-testid={rest['data-testid']} onClick={() => onPress?.()}>
      {children}
    </button>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const INITIAL_KEY: PublicApiKey = {
  id: 'key-existing',
  name: 'Team Laptop',
  prefix: 'muse_pat_abcd',
  lastUsedAt: '2026-12-06T10:00:00.000Z',
  createdAt: '2026-12-01T09:00:00.000Z',
  revokedAt: null,
};

function makeOverview(apiKeys: PublicApiKey[]): ConnectionsOverview {
  return {
    figma: {
      connected: false,
      source: 'none',
      oauthAvailable: false,
      envFallback: false,
      account: null,
      connection: null,
    },
    mcpServers: [],
    apiKeys,
    mcpEndpoint: 'http://localhost:3000/api/mcp',
    figmaOAuthAvailable: false,
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.classList.add('editor-ui');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('McpSetupPage', () => {
  it('renders header, all 15 tools, starter prompts, and injects freshly generated keys across all client tabs', async () => {
    let activeKeys: PublicApiKey[] = [INITIAL_KEY];
    const mintedToken = 'muse_pat_live_9876543210abcdef';
    const mintedKey: PublicApiKey = {
      id: 'key-minted',
      name: 'Cursor / Agent',
      prefix: 'muse_pat_live',
      lastUsedAt: null,
      createdAt: '2026-12-07T12:00:00.000Z',
      revokedAt: null,
    };

    const getSpy = vi.spyOn(api, 'getConnections').mockImplementation(async () => makeOverview(activeKeys));
    const createSpy = vi.spyOn(api, 'createApiKey').mockImplementation(async (name) => {
      const created: PublicApiKey = { ...mintedKey, name };
      activeKeys = [created, ...activeKeys];
      return { apiKey: created, token: mintedToken };
    });
    const revokeSpy = vi.spyOn(api, 'revokeApiKey').mockImplementation(async (id) => {
      activeKeys = activeKeys.filter((k) => k.id !== id);
      return { ok: true as const };
    });

    act(() => root.render(<McpSetupPage />));
    await flush();

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(TOTAL_MCP_TOOLS).toBe(15);
    expect(container.querySelector('[data-testid="mcp-tool-count"]')?.textContent).toBe('15 tools');
    expect(container.querySelector('[data-testid="back-to-studio"]')?.getAttribute('href')).toBe('/');

    // All 15 tool names appear in the tools reference.
    const toolsText = container.querySelector('[data-testid="mcp-tools-reference"]')?.textContent ?? '';
    for (const group of MCP_TOOL_GROUPS) {
      for (const tool of group.tools) {
        expect(toolsText).toContain(tool.name);
      }
    }

    // Placeholder key appears in Cursor snippet prior to minting.
    const cursorBefore = container.querySelector('[data-testid="snippet-cursor"]')?.textContent ?? '';
    expect(cursorBefore).toContain(PLACEHOLDER_API_KEY);
    expect(cursorBefore).toContain('/api/mcp');

    // Submit empty key label -> defaults to "Cursor / Agent" and auto-injects token.
    const form = container.querySelector<HTMLFormElement>('.mcp-key-form');
    expect(form).not.toBeNull();
    await act(async () => {
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(createSpy).toHaveBeenCalledWith('Cursor / Agent');
    expect(container.querySelector('[data-testid="mcp-fresh-key-token"]')?.textContent).toBe(mintedToken);
    expect(container.querySelector('[data-testid="snippet-cursor"]')?.textContent).toContain(mintedToken);

    // Switch through Claude Code, Codex, and HTTP / Other tabs and confirm token injection.
    const clickTab = async (testId: string) => {
      const el = container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      expect(el).not.toBeNull();
      await act(async () => {
        el!.click();
      });
      await flush();
    };

    await clickTab('mcp-tab-claude-code');
    expect(container.querySelector('[data-testid="snippet-claude-code"]')?.textContent).toContain(
      `--header "Authorization: Bearer ${mintedToken}"`,
    );

    await clickTab('mcp-tab-codex');
    expect(container.querySelector('[data-testid="snippet-codex-toml"]')?.textContent).toContain('bearer_token_env_var = "MUSE_API_KEY"');
    expect(container.querySelector('[data-testid="snippet-codex-export"]')?.textContent).toContain(`export MUSE_API_KEY="${mintedToken}"`);

    await clickTab('mcp-tab-http');
    expect(container.querySelector('[data-testid="snippet-http-curl"]')?.textContent).toContain(`Authorization: Bearer ${mintedToken}`);
    expect(container.querySelector('[data-testid="snippet-http-curl"]')?.textContent).toContain('"method":"tools/list"');

    // Revoking the newly minted key clears it from the snippets back to placeholder.
    const revokeBtn = container.querySelector<HTMLButtonElement>('[data-testid="mcp-revoke-key-key-minted"]');
    expect(revokeBtn).not.toBeNull();
    await act(async () => {
      revokeBtn!.click();
    });
    await flush();

    expect(revokeSpy).toHaveBeenCalledWith('key-minted');
    expect(container.querySelector('[data-testid="mcp-fresh-key"]')).toBeNull();
    expect(container.querySelector('[data-testid="snippet-http-curl"]')?.textContent).toContain(PLACEHOLDER_API_KEY);
  });
});

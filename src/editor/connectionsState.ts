import { create } from 'zustand';
import { setState, toast } from './store';

export type ConnectionsTabId = 'figma' | 'mcp' | 'api';

interface ConnectionsUiState {
  tab: ConnectionsTabId;
  revision: number;
}

export const useConnectionsUi = create<ConnectionsUiState>()(() => ({
  tab: 'figma',
  revision: 0,
}));

export function openConnectionsModal(tab: ConnectionsTabId = 'figma'): void {
  useConnectionsUi.setState({ tab });
  setState({ modal: 'connections' });
}

export function setConnectionsTab(tab: ConnectionsTabId): void {
  useConnectionsUi.setState({ tab });
}

export function notifyConnectionsChanged(): void {
  useConnectionsUi.setState((s) => ({ revision: s.revision + 1 }));
}

/**
 * Handles OAuth callback redirect params (`?connections=figma-connected`, etc.) once on load
 * and strips them cleanly from the URL bar without reloading.
 */
export function consumeConnectionsQueryFeedback(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const status = url.searchParams.get('connections');
  if (!status) return;
  const reason = url.searchParams.get('reason');

  url.searchParams.delete('connections');
  url.searchParams.delete('reason');
  url.searchParams.delete('mcpId');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);

  notifyConnectionsChanged();

  if (status === 'figma-connected') {
    toast('Connected Figma account', 'success');
    openConnectionsModal('figma');
  } else if (status === 'figma-error') {
    toast(`Figma connection failed${reason ? `: ${reason}` : ''}`, 'error', 6000);
    openConnectionsModal('figma');
  } else if (status === 'mcp-connected') {
    toast('MCP server authorized', 'success');
    openConnectionsModal('mcp');
  } else if (status === 'mcp-error') {
    toast(`MCP authorization failed${reason ? `: ${reason}` : ''}`, 'error', 6000);
    openConnectionsModal('mcp');
  }
}

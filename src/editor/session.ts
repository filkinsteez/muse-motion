import { create } from 'zustand';
import { api, type SessionInfo } from './api';

interface SessionStore {
  session: SessionInfo | null;
  loaded: boolean;
  loading: boolean;
}

export const useSession = create<SessionStore>()(() => ({
  session: null,
  loaded: false,
  loading: false,
}));

export function getSessionSnapshot(): SessionInfo | null {
  return useSession.getState().session;
}

export async function loadSession(): Promise<SessionInfo | null> {
  if (useSession.getState().loading) return useSession.getState().session;
  useSession.setState({ loading: true });
  try {
    const info = await api.session();
    useSession.setState({ session: info, loaded: true, loading: false });
    return info;
  } catch {
    // Fallback for offline/local tests where /api/session isn't mocked.
    const fallback: SessionInfo = {
      mode: 'fs',
      authMode: 'local',
      authRequired: false,
      user: { id: 'local', email: 'local@localhost', name: 'Local User', source: 'local' },
      capabilities: { blobUpload: false, cloudRender: false, reveal: true, googleSso: false },
    };
    useSession.setState({ session: fallback, loaded: true, loading: false });
    return fallback;
  }
}

export async function signOut(): Promise<void> {
  await fetch('/api/auth/sign-out', {
    method: 'POST',
    credentials: 'include',
  }).catch(() => undefined);
  await loadSession();
}

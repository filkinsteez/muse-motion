import { useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { useSession } from '../session';

/**
 * Transparent when Studio auth is disabled (local FS mode or cloud mode behind Vercel Deployment Protection).
 * Only renders a gate when an explicit SSO / token auth mode is enabled (`authRequired: true`) and no user session exists.
 * Never renders email/password inputs.
 */
export function CloudAuthGate({ children }: { children: ReactNode }) {
  const session = useSession((s) => s.session);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!session || session.mode !== 'cloud' || !session.authRequired || session.user) {
    return <>{children}</>;
  }

  const signInGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: window.location.href }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; message?: string };
      if (data.url) {
        window.location.assign(data.url);
        return;
      }
      throw new Error(data.message || 'Could not start Google SSO');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#0a0a0a] p-6 text-foreground">
      <div className="flex w-[360px] max-w-full flex-col gap-4 rounded-xl border border-border/70 bg-card p-6 shadow-xl">
        <div className="flex items-center text-sm font-semibold">
          <span>Muse Studio</span>
        </div>

        {session.capabilities.googleSso ? (
          <>
            <p className="text-xs text-muted-foreground">
              Sign in with Google to open shared projects and cloud renders.
            </p>
            {error && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {error}
              </div>
            )}
            <Button type="button" disabled={busy} onClick={() => void signInGoogle()}>
              {busy ? 'Redirecting…' : 'Continue with Google'}
            </Button>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Access to Muse Studio is restricted by workspace authentication. Sign in through your organization&apos;s SSO
            provider or contact your workspace admin.
          </p>
        )}
      </div>
    </div>
  );
}

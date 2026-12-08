import '../ui/editor.css';
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from '../components/ui/sonner';
import { TooltipProvider } from '../components/ui/tooltip';

// Route-level code splitting keeps /mcp lightweight and prevents ?ui=classic from loading S2/DialKit CSS.
const McpSetupPage = lazy(() => import('../pages/McpSetupPage').then((m) => ({ default: m.McpSetupPage })));
const ClassicApp = lazy(() => import('./App').then((m) => ({ default: m.App })));
const StudioAppS2 = lazy(() => import('../editor-s2/AppS2').then((m) => ({ default: m.AppS2 })));

function isMcpRoute(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/mcp';
}

function RootRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (isMcpRoute(pathname)) {
    return (
      <Suspense fallback={null}>
        <McpSetupPage />
      </Suspense>
    );
  }

  // Instant rollback switch: ?ui=classic loads the untouched shadcn editor with zero S2/DialKit CSS.
  // To roll back permanently, change `=== 'classic'` to `!== 's2'`.
  const isClassic = new URLSearchParams(window.location.search).get('ui') === 'classic';
  return (
    <Suspense fallback={null}>
      {isClassic ? <ClassicApp /> : <StudioAppS2 />}
    </Suspense>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root');

document.body.classList.add('editor-ui');

createRoot(container).render(
  <StrictMode>
    <TooltipProvider delayDuration={300}>
      <RootRouter />
      <Toaster position="bottom-center" />
    </TooltipProvider>
  </StrictMode>,
);

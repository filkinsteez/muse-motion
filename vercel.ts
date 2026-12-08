import { routes, type VercelConfig } from '@vercel/config/v1';

export const config: VercelConfig = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  fluid: true,
  functions: {
    'api/index.ts': {
      maxDuration: 'max',
      excludeFiles: '{exports/**,cache/**,assets/plates/**,assets/videos/**,projects/versions/**,projects/dev/**}',
    },
    'api/internal/render-worker.ts': {
      maxDuration: 'max',
      excludeFiles: '{exports/**,cache/**,assets/plates/**,assets/videos/**,projects/versions/**,projects/dev/**}',
    },
  },
  rewrites: [
    // Private Muse media & font directories route through authenticated Hono presigned redirects,
    // leaving Vite's compiled JS/CSS/woff2 chunks in dist/assets/* served directly from Vercel CDN.
    routes.rewrite('/assets/(plates|avatars|figma|fonts|images|videos|audio|devices)/(.*)', '/api/index'),
    routes.rewrite('/cache/proxies/(.*)', '/api/index'),
    // Dedicated long-running internal render worker keeps its own Vercel Function.
    routes.rewrite('/api/internal/render-worker', '/api/internal/render-worker'),
    // MCP OAuth Protected Resource Metadata discovery endpoint.
    routes.rewrite('/.well-known/(.*)', '/api/index'),
    // All remaining API + Remote Streamable HTTP MCP routes go to the Hono app.
    routes.rewrite('/api/(.*)', '/api/index'),
    // Standalone shareable Agent & MCP setup page (/mcp and /mcp/).
    routes.rewrite('/mcp', '/index.html'),
    routes.rewrite('/mcp/', '/index.html'),
  ],
  headers: [
    routes.cacheControl('/assets/(.*)', { private: true, maxAge: '5 minutes' }),
  ],
};

export default config;

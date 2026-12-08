import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENTRYPOINTS = ['api/index.ts', 'api/internal/render-worker.ts', 'server/index.ts', 'mcp/server.ts'];
const STMT_RE = /^[ \t]*(import|export)\s+(type\s+)?(?:([^;]*?)\s+from\s+)?['"]([^'"]+)['"]/gm;

function resolveRelativeTs(fromFile: string, spec: string): { file: string; expectedSpec: string } | null {
  const clean = spec.replace(/\.js$/, '');
  const base = path.resolve(path.dirname(fromFile), clean);
  if (fs.existsSync(`${base}.ts`)) return { file: `${base}.ts`, expectedSpec: `${clean}.js` };
  if (fs.existsSync(`${base}.tsx`)) return { file: `${base}.tsx`, expectedSpec: `${clean}.js` };
  if (fs.existsSync(path.join(base, 'index.ts'))) {
    return { file: path.join(base, 'index.ts'), expectedSpec: `${clean.replace(/\/$/, '')}/index.js` };
  }
  if (fs.existsSync(path.join(base, 'index.tsx'))) {
    return { file: path.join(base, 'index.tsx'), expectedSpec: `${clean.replace(/\/$/, '')}/index.js` };
  }
  return null;
}

describe('Node & Vercel ESM compliance', () => {
  it('uses explicit .js specifiers and avoids browser CSS/fontsource or Playwright/Vite leaks in server entrypoints', () => {
    const visited = new Set<string>();
    const missingJs: string[] = [];
    const forbiddenImports: string[] = [];
    const queue = ENTRYPOINTS.map((rel) => path.resolve(REPO_ROOT, rel));

    while (queue.length > 0) {
      const file = queue.shift()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const src = fs.readFileSync(file, 'utf8');
      const relFile = path.relative(REPO_ROOT, file);

      let match: RegExpExecArray | null;
      STMT_RE.lastIndex = 0;
      while ((match = STMT_RE.exec(src)) !== null) {
        const isTypeOnly = Boolean(match[2]);
        const spec = match[4]!;
        if (isTypeOnly) continue;

        if (
          spec.endsWith('.css') ||
          spec.startsWith('@fontsource') ||
          spec === 'playwright' ||
          spec === 'vite' ||
          spec === '@vercel/sandbox'
        ) {
          forbiddenImports.push(`${relFile}: "${spec}"`);
          continue;
        }
        if (!spec.startsWith('.')) continue;

        const resolved = resolveRelativeTs(file, spec);
        if (!resolved) continue;
        queue.push(resolved.file);
        if (spec !== resolved.expectedSpec) {
          missingJs.push(`${relFile}: "${spec}" -> "${resolved.expectedSpec}"`);
        }
      }
    }

    expect(forbiddenImports).toEqual([]);
    expect(missingJs).toEqual([]);
  });
});

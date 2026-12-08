import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../../server/render/paths';
import { FIXTURE_PARITY, runParity } from './parity';

// Slow (Vite + Chromium + frame extraction): MUSE_SMOKE=1 npx vitest run src/ui/dev/parity.smoke.test.ts
const enabled = process.env.MUSE_SMOKE === '1';
const OUT = path.join(REPO_ROOT, 'cache', 'ui-parity', 'smoke');

describe.skipIf(!enabled)('editor stylesheet isolation (MUSE_SMOKE=1)', () => {
  it('renders the composition inside the editor stylesheet exactly as render.html does', async () => {
    const report = await runParity({ ...FIXTURE_PARITY, repoRoot: REPO_ROOT, outDir: OUT });
    const failures = report.comparisons
      .filter((c) => !c.pass)
      .map((c) => `${c.variant} ${c.format} f${c.frame}: ${c.pixels.changed} px (max delta ${c.pixels.maxDelta}); ${c.styleDiffs.slice(0, 3).join('; ')}`);
    expect(failures).toEqual([]);
    const inexactRender = report.comparisons.filter((c) => c.variant === 'render' && (c.pixels.changed || c.styleDiffs.length));
    expect(inexactRender).toEqual([]);
    const styleFailures = report.comparisons.filter((c) => !c.control && c.styleDiffs.length > 0);
    expect(styleFailures).toEqual([]);
  }, 600_000);

  it('fails when the isolation is removed (negative controls)', async () => {
    const report = await runParity({
      ...FIXTURE_PARITY,
      formats: ['9x16'],
      frames: [260, 345, 410],
      variants: ['unscoped', 'unpinned'],
      repoRoot: REPO_ROOT,
      outDir: path.join(OUT, 'controls'),
    });
    expect(report.comparisons).toHaveLength(6);
    expect(report.comparisons.filter((c) => c.pass)).toEqual([]);
  }, 600_000);
});

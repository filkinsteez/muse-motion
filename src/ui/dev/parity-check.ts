// Proves the editor stylesheet can't change the preview: renders the same frames through render.html and through
// dev/ui-parity.html (src/ui/editor.css, `editor-ui` host, dark color scheme) and diffs every pixel and every
// computed style in the composition. Exits 1 on any difference.
//   npx tsx src/ui/dev/parity-check.ts [--port 5208 | --url http://127.0.0.1:5173] [--out cache/ui-parity/run]
//     [--formats 9x16,16x9] [--frames 10,82] [--variants render,preview,hostile] [--baseline <snap folder>]
// Add the negative controls (--variants unscoped,unpinned) to see the check catch broken isolation.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT } from '../../../server/render/paths';
import type { FormatId } from '../../engine/schema';
import { CONTROL_VARIANTS, FIXTURE_PARITY, PARITY_VARIANTS, runParity, type ParityVariant } from './parity';

function list(value: string | undefined): string[] | undefined {
  return value
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      url: { type: 'string' },
      out: { type: 'string', default: 'cache/ui-parity/run' },
      formats: { type: 'string' },
      frames: { type: 'string' },
      variants: { type: 'string' },
      baseline: { type: 'string' },
      'editor-param': { type: 'string', multiple: true },
    },
  });
  const editorParams = Object.fromEntries((values['editor-param'] ?? []).map((pair) => {
    const [key = '', ...rest] = pair.split('=');
    return [key, rest.join('=')];
  }));
  const variants = list(values.variants) as ParityVariant[] | undefined;
  const known = [...PARITY_VARIANTS, ...CONTROL_VARIANTS];
  const unknown = variants?.filter((v) => !known.includes(v));
  if (unknown?.length) throw new Error(`Unknown variant(s) ${unknown.join(', ')} (use ${known.join(', ')})`);
  const started = Date.now();
  const report = await runParity({
    repoRoot: REPO_ROOT,
    projectPath: FIXTURE_PARITY.projectPath,
    beatIds: FIXTURE_PARITY.beatIds,
    frames: list(values.frames)?.map(Number) ?? FIXTURE_PARITY.frames,
    formats: (list(values.formats) as FormatId[] | undefined) ?? FIXTURE_PARITY.formats,
    variants,
    outDir: path.resolve(values.out),
    baseUrl: values.url,
    port: values.port ? Number(values.port) : undefined,
    baselineDir: values.baseline ? path.resolve(values.baseline) : undefined,
    editorParams,
    log: (line) => console.log(line),
  });

  for (const c of report.comparisons.filter((c) => c.styleDiffs.length)) {
    console.log(`\n${c.variant} ${c.format} f${c.frame}: ${c.styleDiffs.length} computed-style differences`);
    for (const line of c.styleDiffs.slice(0, 12)) console.log(`  ${line}`);
  }
  for (const b of report.baseline) {
    console.log(`baseline ${path.basename(b.file)}: ${b.missing ? 'missing' : `${b.pixels!.changed} px differ`}`);
  }
  const summarize = (label: string, comparisons: typeof report.comparisons) => {
    if (!comparisons.length) return;
    const identical = comparisons.filter((c) => !c.pixels.changed && !c.styleDiffs.length).length;
    const failing = comparisons.filter((c) => !c.pass).length;
    const pixels = comparisons.reduce((sum, c) => sum + c.pixels.changed, 0);
    const maxDelta = Math.max(0, ...comparisons.map((c) => c.pixels.maxDelta));
    console.log(
      `${label}: ${comparisons.length} comparisons, ${identical} identical, ${failing} failing; ` +
        `${pixels} differing pixels in total, max channel delta ${maxDelta}`,
    );
  };
  console.log('');
  summarize('Parity', report.comparisons.filter((c) => !c.control));
  summarize('Negative controls (expected to fail)', report.comparisons.filter((c) => c.control));
  console.log(`${((Date.now() - started) / 1000).toFixed(1)} s. Report: ${path.join(path.resolve(values.out), 'report.json')}`);
  process.exitCode = report.ok ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseProject, type FormatId, type Frame, type Project } from '../src/engine/schema';
import type { LayerId, MotionBlurSpec, RenderResult } from '../src/engine/contracts';
import { PLATFORM_IDS, parsePlatformList, type PlatformId } from '../src/overlays/platform/platforms';
import { errorMessage, isAbortError } from '../server/render/abort';
import type { RenderManifest } from '../server/render/manifest';
import { MAX_SHUTTER_SAMPLES, MIN_SHUTTER_SAMPLES, resolveMotionBlur } from '../server/render/motionBlur';
import { REPO_ROOT } from '../server/render/paths';
import { LAYER_IDS, REVIEW_FORMAT, REVIEW_LAYER, type RenderJobRequest } from '../server/render/plan';
import { runRenderJob } from '../server/render/renderJob';
import { startRenderServer, type RenderServer } from '../server/render/viteServer';
import { resolveProjectArgs } from './glob';
import { ProgressPrinter, displayPath, formatDuration } from './progress';

const USAGE = `Render Muse chat animation exports (1080p).

Usage:
  npm run render -- <project.muse.json | glob | folder> [...] [options]

Options:
  --formats 9x16,16x9,4x5          Formats (default: the project's formats)
  --layers phone,bubbles,combined  Layers (default: all three)
  --locales en-US,ja-JP            Locales (default: the project's default locale; "all" = every locale)
  --beats a,b                      Render exactly these beats in project order (ignores "enabled")
  --frames 0-120                   Timeline frames, end exclusive ("48" = one frame, "96-" = to the end)
  --no-png                         Don't keep overlay PNG sequences
  --no-prores                      Skip ProRes 4444 overlays
  --no-mp4                         Skip the combined H.264 MP4
  --still 0,48                     Also save PNG stills of these timeline frames
  --audio                          Mux plate audio into the combined MP4
  --score                          Compose and mix a procedural score for the combined MP4 and stereo WAV
  --review-overlay reels,tiktok    Also save REVIEW ONLY copies of the combined 9x16 output with that app's
                                   player UI mock burned in (${PLATFORM_IDS.join(', ')}); never deliverables
  --no-motion-blur                 Skip shutter motion blur (default: on for moving frames, 180°, 7 sub-frames)
  --shutter-samples 7              Sub-frames averaged per moving frame (odd, ${MIN_SHUTTER_SAMPLES}-${MAX_SHUTTER_SAMPLES})
  --shutter-angle 180              Shutter angle in degrees (0-360; 180 is the 24 fps cinema look)
  --show-placeholder-labels        Draw PLACEHOLDER pills in frames (hidden by default; manifests always list placeholders)
  --concurrency 4                  Parallel browser pages
  --out <folder>                   Output folder (default: exports/<projectId>/<YYYYMMDD-HHMMSS>/)
  --url <http://127.0.0.1:port>    Use a running Vite server (or set MUSE_RENDER_URL)
  -h, --help                       Show this help

Each output goes to <out>/<projectId>_<layer>_<format>_<fps>fps_<locale>/ with frames/ (overlay PNGs),
a ProRes 4444 .mov (overlays), an H.264 .mp4 (combined), stills/, and manifest.json. Review copies sit next to
the combined 9x16 MP4 as <name>_REVIEW-<platform>.mp4 (and stills/<name>_REVIEW-<platform>_<frame>.png),
listed under "review" in its manifest.json.`;

class UsageError extends Error {}

const OPTIONS = {
  formats: { type: 'string' },
  layers: { type: 'string' },
  locales: { type: 'string' },
  beats: { type: 'string' },
  frames: { type: 'string' },
  'no-png': { type: 'boolean' },
  'no-prores': { type: 'boolean' },
  'no-mp4': { type: 'boolean' },
  still: { type: 'string' },
  stills: { type: 'string' },
  audio: { type: 'boolean' },
  score: { type: 'boolean' },
  'review-overlay': { type: 'string' },
  'no-motion-blur': { type: 'boolean' },
  'shutter-samples': { type: 'string' },
  'shutter-angle': { type: 'string' },
  'show-placeholder-labels': { type: 'boolean' },
  concurrency: { type: 'string' },
  out: { type: 'string' },
  url: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const;

interface CliValues {
  formats?: string;
  layers?: string;
  locales?: string;
  beats?: string;
  frames?: string;
  'no-png'?: boolean;
  'no-prores'?: boolean;
  'no-mp4'?: boolean;
  still?: string;
  stills?: string;
  audio?: boolean;
  score?: boolean;
  'review-overlay'?: string;
  'no-motion-blur'?: boolean;
  'shutter-samples'?: string;
  'shutter-angle'?: string;
  'show-placeholder-labels'?: boolean;
  concurrency?: string;
  out?: string;
  url?: string;
  help?: boolean;
}

function parseList(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? items : undefined;
}

function parseFrameNumber(text: string, flag: string): Frame {
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(n)) throw new UsageError(`${flag} expects whole frame numbers; got "${text}"`);
  return n;
}

function parseFrames(value: string): [Frame, Frame] {
  const match = /^(\d+)(?:-(\d*))?$/.exec(value.trim());
  if (!match) throw new UsageError(`--frames expects START-END (end exclusive), e.g. 0-120; got "${value}"`);
  const start = parseFrameNumber(match[1]!, '--frames');
  if (match[2] === undefined) return [start, start + 1];
  const end = match[2] === '' ? Number.MAX_SAFE_INTEGER : parseFrameNumber(match[2], '--frames');
  if (end <= start) throw new UsageError(`--frames ${value}: the end must be after the start (the end is exclusive)`);
  return [start, end];
}

function parseReviewOverlays(value: string | undefined, formats: FormatId[], layers: LayerId[]): PlatformId[] | undefined {
  if (value === undefined) return undefined;
  let platforms: PlatformId[];
  try {
    platforms = parsePlatformList(value);
  } catch (err) {
    throw new UsageError(`--review-overlay: ${errorMessage(err)}`);
  }
  if (!formats.includes(REVIEW_FORMAT) || !layers.includes(REVIEW_LAYER)) {
    throw new UsageError(`--review-overlay only applies to the ${REVIEW_LAYER} ${REVIEW_FORMAT} output; render it too (--formats ${REVIEW_FORMAT} --layers ${REVIEW_LAYER}).`);
  }
  return platforms;
}

function parseNumber(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n)) throw new UsageError(`${flag} expects a number; got "${value}"`);
  return n;
}

function parseMotionBlur(values: CliValues): MotionBlurSpec {
  const spec: MotionBlurSpec = {
    enabled: !values['no-motion-blur'],
    samples: parseNumber(values['shutter-samples'], '--shutter-samples'),
    shutterAngle: parseNumber(values['shutter-angle'], '--shutter-angle'),
  };
  try {
    resolveMotionBlur(spec);
  } catch (err) {
    throw new UsageError(errorMessage(err));
  }
  return spec;
}

function buildSpec(values: CliValues, project: Project, file: string, multipleProjects: boolean): RenderJobRequest {
  const formats = (parseList(values.formats) ?? project.formats) as FormatId[];
  const layers = (parseList(values.layers) ?? [...LAYER_IDS]) as LayerId[];
  let locales = parseList(values.locales) ?? [project.defaultLocale];
  if (locales.length === 1 && locales[0] === 'all') {
    locales = [...new Set([project.defaultLocale, ...Object.keys(project.locales)])];
  }
  const stills = parseList(values.still ?? values.stills)?.map((s) => parseFrameNumber(s, '--still'));
  let concurrency: number | undefined;
  if (values.concurrency !== undefined) {
    concurrency = Number(values.concurrency);
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new UsageError(`--concurrency expects a whole number >= 1; got "${values.concurrency}"`);
  }
  let outDir: string | undefined;
  if (values.out) {
    const base = path.resolve(process.cwd(), values.out);
    outDir = multipleProjects ? path.join(base, project.id) : base;
  }
  return {
    projectPath: file,
    formats,
    layers,
    locales,
    outputs: {
      pngSequence: !values['no-png'],
      prores: !values['no-prores'],
      mp4: !values['no-mp4'],
      stills,
    },
    beatIds: parseList(values.beats),
    frameRange: values.frames ? parseFrames(values.frames) : undefined,
    outDir,
    includePlateAudio: Boolean(values.audio),
    score: Boolean(values.score),
    concurrency,
    reviewOverlays: parseReviewOverlays(values['review-overlay'], formats, layers),
    motionBlur: parseMotionBlur(values),
    showPlaceholderLabels: Boolean(values['show-placeholder-labels']),
  };
}

async function loadProject(file: string): Promise<Project> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read ${displayPath(file)}: ${errorMessage(err)}`);
  }
  try {
    return parseProject(raw);
  } catch (err) {
    throw new Error(`Invalid project ${displayPath(file)}: ${errorMessage(err)}`);
  }
}

async function readManifest(file: string): Promise<RenderManifest | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as RenderManifest;
  } catch {
    return undefined;
  }
}

function placeholderSummary(manifest: RenderManifest): string {
  const p = manifest.placeholders;
  const parts: string[] = [];
  if (p.devices.length) parts.push('device');
  if (p.screens.length) parts.push('screen');
  if (p.agentUserThreads.length) parts.push('agent-user thread');
  if (p.assets.length) parts.push('assets');
  if (p.missingAssets.length) parts.push(`missing: ${p.missingAssets.map((m) => m.assetId).join(', ')}`);
  if (p.scenesWithoutPlate.length) parts.push('no plate');
  return parts.join(', ');
}

async function printSummary(printer: ProgressPrinter, result: RenderResult, elapsedMs: number): Promise<void> {
  printer.println(`\nDone in ${formatDuration(elapsedMs)}: ${displayPath(result.outputDir)}`);
  for (const manifestPath of result.manifests) {
    const dir = path.dirname(manifestPath);
    const manifest = await readManifest(manifestPath);
    printer.println(`  ${displayPath(dir)}/`);
    for (const output of result.outputs.filter((o) => path.dirname(o) === dir || path.dirname(path.dirname(o)) === dir)) {
      const review = path.basename(output).includes('_REVIEW-') ? '   REVIEW ONLY: platform UI burned in, never deliver' : '';
      printer.println(`    ${path.relative(dir, output)}${output.endsWith(path.sep) || !path.extname(output) ? '/' : ''}${review}`);
    }
    if (!manifest) continue;
    const notes: string[] = [`${manifest.frameCount} frames, ${manifest.durationSeconds.toFixed(2)}s`];
    if (manifest.timing.capturedFrames) notes.push(`captured at ${manifest.timing.captureFps.toFixed(1)} fps`);
    const mb = manifest.motionBlur;
    if (mb?.blurredFrames) notes.push(`motion blur on ${mb.blurredFrames} moving frames (${mb.subframeCaptures} sub-frames), ${mb.singleFrames} still frames captured once`);
    if (manifest.warnings.length) notes.push(`${manifest.warnings.length} warning${manifest.warnings.length === 1 ? '' : 's'}`);
    printer.println(`    (${notes.join(', ')})`);
    if (manifest.placeholders.any) printer.println(`    PLACEHOLDER content (${placeholderSummary(manifest)}): not product verification`);
  }
}

async function main(argv: string[]): Promise<number> {
  let values: CliValues;
  let positionals: string[];
  try {
    const parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
    values = parsed.values as CliValues;
    positionals = parsed.positionals;
  } catch (err) {
    console.error(`${errorMessage(err)}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (!positionals.length) {
    console.error(`No project file given.\n\n${USAGE}`);
    return 2;
  }

  let jobs: { file: string; project: Project; spec: RenderJobRequest }[];
  try {
    const files = await resolveProjectArgs(positionals, process.cwd());
    jobs = [];
    for (const file of files) {
      const project = await loadProject(file);
      jobs.push({ file, project, spec: buildSpec(values, project, file, files.length > 1) });
    }
  } catch (err) {
    console.error(errorMessage(err));
    return err instanceof UsageError ? 2 : 1;
  }

  const controller = new AbortController();
  let interrupts = 0;
  process.on('SIGINT', () => {
    interrupts++;
    if (interrupts > 1) process.exit(130);
    console.error('\nCancelling the render… (press Ctrl+C again to force quit)');
    controller.abort();
  });

  const printer = new ProgressPrinter();
  let baseUrl = values.url ?? process.env.MUSE_RENDER_URL;
  let server: RenderServer | undefined;
  let failures = 0;
  try {
    if (!baseUrl && jobs.length > 1) {
      server = await startRenderServer({ repoRoot: REPO_ROOT });
      baseUrl = server.url;
    }
    for (const { file, project, spec } of jobs) {
      const review = spec.reviewOverlays?.length ? ` + REVIEW ONLY copies (${spec.reviewOverlays.join(', ')})` : '';
      const mb = resolveMotionBlur(spec.motionBlur);
      const blur = mb.enabled ? `, motion blur ${mb.shutterAngle}°/${mb.samples}` : ', no motion blur';
      const what = `${spec.layers.join(', ')} × ${spec.formats.join(', ')} × ${spec.locales.join(', ')}${review}${blur}`;
      printer.println(`\nRendering ${project.name} (${displayPath(file)}): ${what}`);
      const started = Date.now();
      try {
        const result = await runRenderJob(spec, (p) => printer.handle(p), { baseUrl, signal: controller.signal });
        await printSummary(printer, result, Date.now() - started);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          printer.println('Render cancelled.');
          return 130;
        }
        failures++;
        printer.println(`\nRender failed for ${displayPath(file)}:\n  ${errorMessage(err).split('\n').join('\n  ')}`);
      }
    }
  } catch (err) {
    printer.println(`\n${errorMessage(err)}`);
    return 1;
  } finally {
    await server?.close().catch(() => undefined);
  }
  if (failures) printer.println(`\n${failures} of ${jobs.length} project${jobs.length === 1 ? '' : 's'} failed.`);
  return failures ? 1 : 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
    // Exit even if a library leaves a handle open.
    setTimeout(() => process.exit(code), 2000).unref();
  },
  (err) => {
    console.error(errorMessage(err));
    process.exit(1);
  },
);

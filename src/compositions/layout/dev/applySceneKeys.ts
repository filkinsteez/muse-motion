// Applies the Scene worker's fixture keys (CONTRACT §7) from a keys file to a project file.
//   npx tsx src/compositions/layout/dev/applySceneKeys.ts --keys src/compositions/layout/dev/scene-keys.json \
//     --target projects/dev/scene-tune.muse.json [--from projects/parents-school-pickup.muse.json] [--lock]
// Only participants[].sceneAnchors/color, the scene beat's plateLayout/characterZones, and line positions change.
// --lock takes .fixture-lock around the read-modify-write (required for the shared fixture).
import { mkdir, readFile, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseProject } from '../../../engine/schema';

interface SceneKeys {
  participants?: Record<string, { sceneAnchors?: unknown; color?: unknown }>;
  beats?: Record<string, { plateLayout?: unknown; characterZones?: unknown }>;
  /** conversationId → lineId → positions (null removes them). */
  lines?: Record<string, Record<string, { positions: unknown }>>;
}

type Json = Record<string, unknown>;

function apply(project: Json, keys: SceneKeys): string[] {
  const changed: string[] = [];
  const participants = project.participants as Json[];
  for (const [id, patch] of Object.entries(keys.participants ?? {})) {
    const p = participants.find((x) => x.id === id);
    if (!p) throw new Error(`participant ${id} not found`);
    if (patch.sceneAnchors !== undefined) {
      p.sceneAnchors = patch.sceneAnchors;
      changed.push(`participants.${id}.sceneAnchors`);
    }
    if (patch.color !== undefined) {
      p.color = patch.color;
      changed.push(`participants.${id}.color`);
    }
  }
  const beats = project.beats as Json[];
  for (const [id, patch] of Object.entries(keys.beats ?? {})) {
    const b = beats.find((x) => x.id === id);
    if (!b || b.type !== 'scene') throw new Error(`scene beat ${id} not found`);
    if (patch.plateLayout !== undefined) {
      b.plateLayout = patch.plateLayout;
      changed.push(`beats.${id}.plateLayout`);
    }
    if (patch.characterZones !== undefined) {
      b.characterZones = patch.characterZones;
      changed.push(`beats.${id}.characterZones`);
    }
  }
  const conversations = project.conversations as Json[];
  for (const [conversationId, lines] of Object.entries(keys.lines ?? {})) {
    const c = conversations.find((x) => x.id === conversationId);
    if (!c) throw new Error(`conversation ${conversationId} not found`);
    for (const [lineId, patch] of Object.entries(lines)) {
      const line = (c.lines as Json[]).find((x) => x.id === lineId);
      if (!line) throw new Error(`line ${conversationId}/${lineId} not found`);
      if (patch.positions === null) delete line.positions;
      else line.positions = patch.positions;
      changed.push(`conversations.${conversationId}.lines.${lineId}.positions`);
    }
  }
  return changed;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      keys: { type: 'string', default: 'src/compositions/layout/dev/scene-keys.json' },
      target: { type: 'string' },
      from: { type: 'string' },
      lock: { type: 'boolean', default: false },
    },
  });
  if (!values.target) throw new Error('--target <project.muse.json> is required');
  const keys = JSON.parse(await readFile(values.keys, 'utf8')) as SceneKeys;
  const lockDir = path.resolve('.fixture-lock');
  if (values.lock) {
    while (true) {
      try {
        await mkdir(lockDir);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  try {
    const project = JSON.parse(await readFile(values.from ?? values.target, 'utf8')) as Json;
    const changed = apply(project, keys);
    parseProject(project);
    await mkdir(path.dirname(path.resolve(values.target)), { recursive: true });
    await writeFile(values.target, JSON.stringify(project, null, 2) + '\n');
    console.log(`updated ${values.target}:\n  ${changed.join('\n  ')}`);
  } finally {
    if (values.lock) await rmdir(lockDir);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

/**
 * Idempotent cloud seeder for Muse Studio (Neon Postgres + Private Vercel Blob).
 *
 * Uploads all files under `assets/` (plates, avatars, Figma frames, icons, OptimisticAIVF.ttf)
 * and existing `cache/proxies/*.mp4` to Private Vercel Blob, records sha256 metadata in Neon,
 * and seeds the 4 verified launch deliverables as read-only templates (`is_template = true`).
 *
 * Usage:
 *   npm run cloud:seed
 *   npm run cloud:seed -- --dry-run
 *   npm run cloud:seed -- --force
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { newId } from '../src/engine/defaults';
import { parseProject } from '../src/engine/schema';
import { resolveRepoRoot } from '../server/projects';
import { createCloudStorageAdapter } from '../server/storage/cloudStore';
import { applyCloudSchema } from '../server/storage/migrate';
import type { StoredAssetRecord } from '../server/storage/types';

const TEMPLATE_PROJECT_IDS = [
  'parents-school-pickup',
  'work-partners-smb',
  'close-friends-ski',
  'hero-60s-parents-friends',
  'family-dinner-pizza',
  'family-date-night',
  'friends-girls-mountain-weekend',
  'family-date-night-muse-network-end',
] as const;

const PROXY_UPLOAD_CONCURRENCY = 8;

async function runPool<T>(items: readonly T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      await worker(items[current]!);
    }
  });
  await Promise.all(workers);
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
};

function inferKind(relPath: string): StoredAssetRecord['kind'] {
  const lower = relPath.toLowerCase();
  const ext = path.posix.extname(lower);
  if (lower.startsWith('assets/fonts/') || ext === '.ttf' || ext === '.otf' || ext === '.woff2') return 'font';
  if (lower.startsWith('assets/avatars/')) return 'avatar';
  if (lower.startsWith('assets/devices/') || ext === '.glb') return 'device';
  if (ext === '.mov' || ext === '.mp4' || ext === '.webm') return 'video';
  if (ext === '.mp3' || ext === '.wav' || ext === '.m4a' || ext === '.aac') return 'audio';
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.svg' || ext === '.gif') return 'image';
  return 'other';
}

function inferContentType(relPath: string): string {
  return MIME_BY_EXT[path.posix.extname(relPath).toLowerCase()] ?? 'application/octet-stream';
}

async function walkFiles(baseDir: string, relPrefix: string): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(baseDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const abs = path.join(baseDir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(abs, rel)));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out.sort();
}

async function main(): Promise<void> {
  const repoRoot = resolveRepoRoot();
  dotenv.config({ path: path.join(repoRoot, '.env.local') });

  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const force = args.has('--force');

  const assetFiles = await walkFiles(path.join(repoRoot, 'assets'), 'assets');
  const proxyFiles = await walkFiles(path.join(repoRoot, 'cache', 'proxies'), 'cache/proxies');

  if (dryRun) {
    console.log(`[cloud:seed] Dry run — would upload ${assetFiles.length} asset files, ${proxyFiles.length} proxy files, and ${TEMPLATE_PROJECT_IDS.length} template projects.`);
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Run `npm run cloud:provision` or `vercel env pull .env.local --yes` first.');
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    throw new Error('Private Vercel Blob credentials missing (BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID).');
  }

  console.log('[cloud:seed] Ensuring Postgres schema...');
  await applyCloudSchema(process.env.DATABASE_URL);

  const storage = createCloudStorageAdapter({ repoRoot });
  const proxyByStem = new Map<string, string>();
  for (const proxyRel of proxyFiles) {
    const stem = path.posix.basename(proxyRel, path.posix.extname(proxyRel));
    proxyByStem.set(stem, proxyRel);
  }

  console.log(`[cloud:seed] Syncing ${proxyFiles.length} preview proxies to Private Vercel Blob (concurrency ${PROXY_UPLOAD_CONCURRENCY})...`);
  await runPool(proxyFiles, PROXY_UPLOAD_CONCURRENCY, async (proxyRel) => {
    const buf = await fs.readFile(path.join(repoRoot, proxyRel));
    await storage.assets.putBlob(proxyRel, buf, {
      contentType: inferContentType(proxyRel),
      allowOverwrite: true,
    });
  });

  console.log(`[cloud:seed] Syncing ${assetFiles.length} assets (including OptimisticAIVF.ttf & plates) to Private Vercel Blob...`);
  let uploaded = 0;
  let skipped = 0;
  for (const rel of assetFiles) {
    const abs = path.join(repoRoot, rel);
    const buf = await fs.readFile(abs);
    const sha256 = createHash('sha256').update(buf).digest('hex');
    const existing = !force ? await storage.assets.findByLogicalPath(rel) : null;
    const stem = path.posix.basename(rel, path.posix.extname(rel));
    const proxyRel = proxyByStem.get(stem) ?? null;

    if (existing && existing.sha256 === sha256 && (!proxyRel || existing.proxyBlobPathname === proxyRel)) {
      skipped++;
      continue;
    }

    const contentType = inferContentType(rel);
    const putRes = await storage.assets.putBlob(rel, buf, {
      contentType,
      allowOverwrite: true,
    });
    await storage.assets.upsert({
      id: existing?.id ?? newId('asset'),
      sha256,
      kind: inferKind(rel),
      logicalPath: rel,
      blobPathname: putRes.pathname,
      proxyBlobPathname: proxyRel,
      contentType,
      sizeBytes: buf.byteLength,
      metadata: { seededFrom: rel },
      createdBy: 'seed-cloud',
    });
    uploaded++;
  }
  console.log(`[cloud:seed] Assets complete: ${uploaded} uploaded, ${skipped} already up-to-date.`);

  console.log(`[cloud:seed] Seeding ${TEMPLATE_PROJECT_IDS.length} template projects...`);
  for (const id of TEMPLATE_PROJECT_IDS) {
    const projectPath = path.join(repoRoot, 'projects', `${id}.muse.json`);
    const raw = JSON.parse(await fs.readFile(projectPath, 'utf8'));
    const project = parseProject(raw);
    await storage.projects.seedTemplate!(project);
    console.log(`  - template seeded: ${project.id} (${project.name}, r${project.revision})`);
  }

  console.log('[cloud:seed] Cloud seed finished.');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err: unknown) => {
    console.error(`[cloud:seed] Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

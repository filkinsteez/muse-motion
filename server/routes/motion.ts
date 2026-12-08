import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { getAsset } from '../../src/engine/timeline.js';
import { resolveCharacterZones, sceneSpeakers } from '../../src/engine/zones.js';
import {
  analyzePlateMotion,
  DEFAULT_ANALYSIS_WIDTH,
  getBeatMotion,
  MotionError,
  zonesHash,
  type BeatMotion,
  type PlateMotion,
} from '../motion/analyze.js';
import { probeMedia } from '../media/ffmpeg.js';
import { MOTION_VERSION } from '../../src/engine/motion.js';
import type { Project, SceneBeat } from '../../src/engine/schema.js';
import type { StorageAdapter } from '../storage/types.js';
import type { ServerContext } from './context.js';

/**
 * Resolves beat motion in either local FS mode or cloud mode (Neon motion_cache + Private Vercel Blob plate download).
 */
export async function getBeatMotionWithStorage(
  storage: StorageAdapter,
  project: Project,
  beatId: string,
  opts: { refresh?: boolean; onAnalyze?: (info: { assetId: string; path: string }) => void } = {},
): Promise<BeatMotion> {
  if (storage.mode === 'fs') {
    return getBeatMotion(storage.repoRoot, project, beatId, opts);
  }

  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat) throw new MotionError(`Beat "${beatId}" not found in ${project.id}`, 404);
  if (beat.type !== 'scene') throw new MotionError(`Beat "${beatId}" is a ${beat.type} beat; motion needs a scene beat`, 422);
  const scene = beat as SceneBeat;
  const asset = getAsset(project, scene.plate);
  if (!asset) throw new MotionError(scene.plate ? `Plate asset "${scene.plate}" is missing` : `Scene "${beatId}" has no plate`, 422);
  if (asset.kind !== 'video') throw new MotionError(`Plate "${asset.id}" is a ${asset.kind}; motion needs a video plate`, 422);
  const zones = resolveCharacterZones(project, scene);
  if (!zones.length) throw new MotionError(`Scene "${beatId}" has no character zones; draw one per character (head, body, legs)`, 422);

  const stored = await storage.assets.findByLogicalPath(asset.path);
  const blobPath = stored?.blobPathname ?? asset.path;
  const sha = stored?.sha256 ?? asset.source.sha256 ?? asset.path;
  const keyData = {
    v: MOTION_VERSION,
    sha,
    fps: project.fps,
    width: DEFAULT_ANALYSIS_WIDTH,
    zones: zonesHash(zones),
  };
  const key = `cloud-${createHash('sha1').update(JSON.stringify(keyData)).digest('hex').slice(0, 16)}`;

  let cached = false;
  let plate: PlateMotion | null = null;
  if (!opts.refresh) {
    plate = await storage.motionCache.get(key);
    cached = Boolean(plate);
  }

  if (!plate) {
    opts.onAnalyze?.({ assetId: asset.id, path: asset.path });
    const bytes = await storage.assets.getBlobBuffer(blobPath);
    if (!bytes) throw new MotionError(`Plate asset "${asset.path}" was not found in cloud storage`, 404);

    const tmpFile = path.join(os.tmpdir(), `muse-motion-${key}${path.extname(asset.path) || '.mov'}`);
    await fs.writeFile(tmpFile, bytes);
    try {
      const dims =
        asset.width && asset.height
          ? { width: asset.width, height: asset.height }
          : await probeMedia(tmpFile).then((m) => {
              if (!m.width || !m.height) throw new MotionError(`Could not read plate dimensions for ${asset.path}`, 422);
              return { width: m.width, height: m.height };
            });
      plate = {
        ...(await analyzePlateMotion(tmpFile, { fps: project.fps, zones, plateSize: dims, width: DEFAULT_ANALYSIS_WIDTH })),
        key,
      };
      await storage.motionCache.set(key, stored?.sha256 ?? null, plate);
    } finally {
      await fs.rm(tmpFile, { force: true }).catch(() => undefined);
    }
  }

  const speakers = sceneSpeakers(project, scene);
  const rank = (id: string) => {
    const i = speakers.indexOf(id);
    return i < 0 ? speakers.length : i;
  };
  const participants = [...plate.participants].sort((a, b) => rank(a) - rank(b));

  return {
    version: plate.version,
    projectId: project.id,
    beatId: scene.id,
    assetId: asset.id,
    fps: plate.fps,
    plateFrameCount: plate.plateFrameCount,
    trimIn: scene.plateTrimInFrame ?? 0,
    beatDuration: scene.durationFrames,
    participants,
    tracks: plate.tracks,
    events: plate.events,
    zones,
    cached,
    analyzedAt: plate.analyzedAt,
    key,
    analysis: plate.analysis,
  };
}

/**
 * GET /api/motion?projectId=&beatId=[&refresh=1] → MotionData (src/engine/motion.ts).
 */
export function motionRoutes(ctx: ServerContext): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const projectId = c.req.query('projectId');
    const beatId = c.req.query('beatId');
    if (!projectId || !beatId) throw new HTTPException(400, { message: 'projectId and beatId query parameters are required' });
    const project = await ctx.storage.projects.get(projectId);
    try {
      return c.json(await getBeatMotionWithStorage(ctx.storage, project, beatId, { refresh: c.req.query('refresh') === '1' }));
    } catch (err) {
      if (err instanceof MotionError) throw new HTTPException(err.status, { message: err.message });
      throw err;
    }
  });

  return app;
}

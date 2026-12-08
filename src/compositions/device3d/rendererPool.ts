import * as THREE from 'three';
import { loadGlbPhone, type NormalizedGlbModel } from './glbLoader';
import { createProceduralPhone, type Phone3DAssembly } from './phoneModel';
import { addStudioAccentLights, createStudioEnvironment, type StudioEnvironment } from './studioEnv';

interface CachedTextureEntry {
  texture: THREE.Texture;
  width: number;
  height: number;
  lastUsed: number;
}

const MAX_CACHED_TEXTURES = 24;
const MAX_POOL_SLOTS = 6;

export interface RendererSlot {
  readonly id: number;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly proceduralPhone: Phone3DAssembly;
  readonly maxAnisotropy: number;
  inUse: boolean;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  getCachedTexture: (url: string) => CachedTextureEntry | undefined;
  putCachedTexture: (url: string, texture: THREE.Texture, width: number, height: number) => void;
  getGlbModel: (url: string, screenMeshName?: string) => Promise<NormalizedGlbModel>;
  getLoadedGlb: (url: string, screenMeshName?: string) => NormalizedGlbModel | undefined;
  dispose: () => void;
}

const pool: RendererSlot[] = [];
let nextSlotId = 1;

function createSlot(): RendererSlot | null {
  if (typeof document === 'undefined') return null;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  // Guard against environments (e.g. jsdom) where WebGLRenderer fails silently or lacks context
  if (!renderer.getContext()) {
    renderer.dispose();
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.setClearColor(0x000000, 0);
  renderer.sortObjects = true;

  const maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4);
  const studioEnv: StudioEnvironment = createStudioEnvironment(renderer);

  const scene = new THREE.Scene();
  scene.environment = studioEnv.envMap;
  addStudioAccentLights(scene);

  const camera = new THREE.PerspectiveCamera(24, 9 / 16, 0.25, 40);
  const proceduralPhone = createProceduralPhone(maxAnisotropy);

  const dom = renderer.domElement;
  dom.style.position = 'absolute';
  dom.style.left = '0';
  dom.style.top = '0';
  dom.style.width = '100%';
  dom.style.height = '100%';
  dom.style.display = 'block';
  dom.style.pointerEvents = 'none';

  let curW = 0;
  let curH = 0;
  let curPR = 0;
  let useCounter = 1;

  const textureCache = new Map<string, CachedTextureEntry>();
  const glbPromises = new Map<string, Promise<NormalizedGlbModel>>();
  const glbLoaded = new Map<string, NormalizedGlbModel>();

  const evictTexturesIfNeeded = () => {
    if (textureCache.size <= MAX_CACHED_TEXTURES) return;
    let oldestKey: string | undefined;
    let oldestStamp = Infinity;
    for (const [k, v] of textureCache) {
      if (v.lastUsed < oldestStamp) {
        oldestStamp = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const evicted = textureCache.get(oldestKey);
      textureCache.delete(oldestKey);
      evicted?.texture.dispose();
    }
  };

  const slot: RendererSlot = {
    id: nextSlotId++,
    renderer,
    scene,
    camera,
    proceduralPhone,
    maxAnisotropy,
    inUse: true,

    setSize(width: number, height: number, pixelRatio: number) {
      if (curW === width && curH === height && curPR === pixelRatio) return;
      curW = width;
      curH = height;
      curPR = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
    },

    getCachedTexture(url: string) {
      const entry = textureCache.get(url);
      if (entry) entry.lastUsed = ++useCounter;
      return entry;
    },

    putCachedTexture(url: string, texture: THREE.Texture, width: number, height: number) {
      const existing = textureCache.get(url);
      if (existing && existing.texture !== texture) existing.texture.dispose();
      textureCache.set(url, { texture, width, height, lastUsed: ++useCounter });
      evictTexturesIfNeeded();
    },

    getGlbModel(url: string, screenMeshName?: string) {
      const key = `${url}::${screenMeshName ?? ''}`;
      let p = glbPromises.get(key);
      if (!p) {
        p = loadGlbPhone(url, screenMeshName).then((model) => {
          glbLoaded.set(key, model);
          return model;
        });
        p.catch(() => {
          glbPromises.delete(key);
        });
        glbPromises.set(key, p);
      }
      return p;
    },

    getLoadedGlb(url: string, screenMeshName?: string) {
      return glbLoaded.get(`${url}::${screenMeshName ?? ''}`);
    },

    dispose() {
      for (const entry of textureCache.values()) entry.texture.dispose();
      textureCache.clear();
      for (const m of glbLoaded.values()) m.dispose();
      glbLoaded.clear();
      glbPromises.clear();
      proceduralPhone.dispose();
      studioEnv.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };

  pool.push(slot);
  return slot;
}

/**
 * Checks out an idle WebGLRenderer slot from the pool (reusing the exact same WebGL context,
 * PMREM studio HDRI, and compiled shaders across beat switches so Playwright never exhausts
 * WebGL contexts during long renders).
 */
export function acquireRendererSlot(): RendererSlot | null {
  for (const slot of pool) {
    if (!slot.inUse) {
      slot.inUse = true;
      return slot;
    }
  }
  if (pool.length >= MAX_POOL_SLOTS) return null;
  return createSlot();
}

/** Returns a slot to the pool without destroying its WebGL context. */
export function releaseRendererSlot(slot: RendererSlot | null): void {
  if (!slot) return;
  slot.renderer.domElement.remove();
  // Remove phone roots from scene while keeping lights & resources intact
  slot.scene.remove(slot.proceduralPhone.root);
  slot.inUse = false;
}

/** Disposes every pooled WebGLRenderer (primarily for tests/teardown). */
export function disposeAllRendererSlots(): void {
  for (const slot of pool) slot.dispose();
  pool.length = 0;
}

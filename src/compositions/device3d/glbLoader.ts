import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyScreenTextureFit, type ScreenImageFit, type ScreenMappingMode } from './phoneModel';
import { PHONE_DIMS } from './specs';

const SCREEN_NAME_PATTERN = /screen|display|oled|lcd/i;

export interface NormalizedGlbModel {
  /** Normalized wrapper group centered at (0,0,0) with exact height = targetHeight. */
  root: THREE.Group;
  /** Detected OLED/display mesh inside the model (if found). */
  screenMesh: THREE.Mesh | null;
  /** Normalized bounding box dimensions in world units. */
  width: number;
  height: number;
  depth: number;
  aspect: number;
  /** Front-most Z of the normalized silhouette for camera calibration. */
  zSilhouetteRef: number;
  /** 4 local-space corners of the detected screen mesh [TL, TR, BR, BL] (falls back to procedural OLED corners). */
  screenCornersLocal: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  setScreenMode: (mode: ScreenMappingMode) => void;
  setScreenTexture: (texture: THREE.Texture | null, fit?: ScreenImageFit, imgWidth?: number, imgHeight?: number) => void;
  dispose: () => void;
}

function materialNames(mat: THREE.Material | THREE.Material[]): string[] {
  return (Array.isArray(mat) ? mat : [mat]).map((m) => m.name || '');
}

function meshAreaXY(mesh: THREE.Mesh): number {
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  if (!bb) return 0;
  const size = new THREE.Vector3();
  bb.getSize(size);
  return size.x * size.y;
}

/**
 * Auto-detects the display mesh inside an arbitrary imported phone `.glb` hierarchy:
 * 1. If `screenMeshName` is given, matches exact mesh name or material name (case-sensitive first, then case-insensitive).
 * 2. Otherwise matches `/screen|display|oled|lcd/i` on mesh name or material name, picking the largest XY-area match.
 */
export function findScreenMesh(root: THREE.Object3D, screenMeshName?: string): THREE.Mesh | null {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
  });

  if (screenMeshName) {
    const trimmed = screenMeshName.trim();
    const exact = meshes.find((m) => m.name === trimmed || materialNames(m.material).includes(trimmed));
    if (exact) return exact;
    const lower = trimmed.toLowerCase();
    const ci = meshes.find(
      (m) => m.name.toLowerCase() === lower || materialNames(m.material).some((n) => n.toLowerCase() === lower),
    );
    if (ci) return ci;
  }

  const candidates = meshes.filter(
    (m) => SCREEN_NAME_PATTERN.test(m.name) || materialNames(m.material).some((n) => SCREEN_NAME_PATTERN.test(n)),
  );
  if (!candidates.length) return null;

  candidates.sort((a, b) => meshAreaXY(b) - meshAreaXY(a));
  return candidates[0] ?? null;
}

/**
 * Normalizes an imported 3D phone Object3D so its bounding box is centered at (0,0,0) and scaled
 * uniformly to `targetHeight` (default: PHONE_DIMS.height = 149.6 mm), auto-detects its display
 * mesh, and wires screen texture + depth-holdout modes + studio HDRI lighting.
 */
export function normalizePhoneModel(
  model: THREE.Object3D,
  opts: { targetHeight?: number; screenMeshName?: string; envMapIntensity?: number } = {},
): NormalizedGlbModel {
  const targetHeight = opts.targetHeight ?? PHONE_DIMS.height;
  const envMapIntensity = opts.envMapIntensity ?? 1.15;

  const root = new THREE.Group();
  root.name = 'NormalizedGLBPhone';
  root.add(model);

  model.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const scale = rawSize.y > 1e-6 ? targetHeight / rawSize.y : 1;
  model.scale.multiplyScalar(scale);
  model.position.sub(rawCenter.multiplyScalar(scale));
  root.updateMatrixWorld(true);

  const normBox = new THREE.Box3().setFromObject(root);
  const normSize = new THREE.Vector3();
  normBox.getSize(normSize);

  const screenMesh = findScreenMesh(root, opts.screenMeshName);

  const oledTextureMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const oledHoldoutMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, depthTest: true });
  const originalMaterials: THREE.Material[] = [];

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    if (mesh === screenMesh) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      originalMaterials.push(...mats);
      mesh.renderOrder = 0;
      return;
    }
    mesh.renderOrder = 2;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if ('envMapIntensity' in m && typeof (m as THREE.MeshStandardMaterial).envMapIntensity === 'number') {
        (m as THREE.MeshStandardMaterial).envMapIntensity = envMapIntensity;
      }
    }
  });

  // Extract 4 local corners of the screen mesh in `root` coordinates for DOM homography
  let screenCornersLocal: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  if (screenMesh) {
    root.updateMatrixWorld(true);
    const invRoot = root.matrixWorld.clone().invert();
    const screenBox = new THREE.Box3().setFromObject(screenMesh);
    screenBox.applyMatrix4(invRoot);
    const z = screenBox.max.z;
    screenCornersLocal = [
      new THREE.Vector3(screenBox.min.x, screenBox.max.y, z),
      new THREE.Vector3(screenBox.max.x, screenBox.max.y, z),
      new THREE.Vector3(screenBox.max.x, screenBox.min.y, z),
      new THREE.Vector3(screenBox.min.x, screenBox.min.y, z),
    ];
  } else {
    const hw = PHONE_DIMS.screenWidth / 2;
    const hh = PHONE_DIMS.screenHeight / 2;
    const z = normBox.max.z;
    screenCornersLocal = [
      new THREE.Vector3(-hw, hh, z),
      new THREE.Vector3(hw, hh, z),
      new THREE.Vector3(hw, -hh, z),
      new THREE.Vector3(-hw, -hh, z),
    ];
  }

  let currentMode: ScreenMappingMode = 'texture';
  const setScreenMode = (mode: ScreenMappingMode) => {
    currentMode = mode;
    if (!screenMesh) return;
    if (mode === 'dom-holdout') {
      screenMesh.material = oledHoldoutMat;
      screenMesh.renderOrder = 0;
    } else {
      screenMesh.material = oledTextureMat;
      screenMesh.renderOrder = 1;
    }
  };

  const setScreenTexture = (
    texture: THREE.Texture | null,
    fit: ScreenImageFit = 'top',
    imgWidth?: number,
    imgHeight?: number,
  ) => {
    if (texture) {
      applyScreenTextureFit(texture, fit, imgWidth, imgHeight);
      oledTextureMat.map = texture;
      oledTextureMat.color.setHex(0xffffff);
    } else {
      oledTextureMat.map = null;
      oledTextureMat.color.setHex(0x050507);
    }
    oledTextureMat.needsUpdate = true;
    if (screenMesh && currentMode === 'texture') {
      screenMesh.material = oledTextureMat;
    }
  };

  return {
    root,
    screenMesh,
    width: normSize.x,
    height: normSize.y,
    depth: normSize.z,
    aspect: normSize.y > 1e-6 ? normSize.x / normSize.y : PHONE_DIMS.width / PHONE_DIMS.height,
    zSilhouetteRef: normBox.max.z * 0.72,
    screenCornersLocal,
    setScreenMode,
    setScreenTexture,
    dispose: () => {
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m !== oledTextureMat && m !== oledHoldoutMat) m.dispose();
        }
      });
      for (const m of originalMaterials) m.dispose();
      oledTextureMat.dispose();
      oledHoldoutMat.dispose();
    },
  };
}

/**
 * Loads a `.glb` / `.gltf` phone model from a repo-served URL via Three.js GLTFLoader and
 * normalizes its scale, origin, studio lighting, and screen mesh automatically.
 */
export async function loadGlbPhone(url: string, screenMeshName?: string): Promise<NormalizedGlbModel> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  return normalizePhoneModel(gltf.scene, { screenMeshName });
}

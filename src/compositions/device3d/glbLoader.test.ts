import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findScreenMesh, normalizePhoneModel } from './glbLoader';
import { PHONE_DIMS } from './specs';

function makeMockGlbHierarchy(): THREE.Group {
  const root = new THREE.Group();
  // Intentionally off-center, arbitrary unit scale (meters / centimeters), multiple child meshes
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(7.15, 14.96, 0.825),
    new THREE.MeshStandardMaterial({ name: 'Titanium_Body', metalness: 0.9, roughness: 0.3 }),
  );
  body.name = 'Chassis_Titanium';
  body.position.set(12.5, -4.0, 3.2);
  root.add(body);

  const lens = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.4, 0.05),
    new THREE.MeshStandardMaterial({ name: 'Camera_Display_Dot' }),
  );
  lens.name = 'Small_Sensor_Display';
  lens.position.set(12.5, 2.5, 3.58);
  root.add(lens);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(6.687, 14.497),
    new THREE.MeshStandardMaterial({ name: 'OLED_Panel' }),
  );
  screen.name = 'Front_OLED_Screen';
  screen.position.set(12.5, -4.0, 3.61);
  root.add(screen);

  return root;
}

describe('glbLoader: normalization & screen-mesh auto-detection', () => {
  it('auto-detects the largest screen/display/oled/lcd mesh by name or material', () => {
    const model = makeMockGlbHierarchy();
    const detected = findScreenMesh(model);
    expect(detected?.name).toBe('Front_OLED_Screen');
  });

  it('honors explicit screenMeshName override (case-sensitive and case-insensitive)', () => {
    const model = makeMockGlbHierarchy();
    expect(findScreenMesh(model, 'Small_Sensor_Display')?.name).toBe('Small_Sensor_Display');
    expect(findScreenMesh(model, 'oled_panel')?.name).toBe('Front_OLED_Screen');
  });

  it('normalizes arbitrary scale and offset to exact PHONE_DIMS.height centered at origin', () => {
    const model = makeMockGlbHierarchy();
    const normalized = normalizePhoneModel(model);

    expect(normalized.height).toBeCloseTo(PHONE_DIMS.height, 4);
    expect(normalized.width).toBeCloseTo(PHONE_DIMS.width, 4);
    expect(normalized.depth).toBeCloseTo(PHONE_DIMS.depth, 3);
    expect(normalized.screenMesh?.name).toBe('Front_OLED_Screen');

    const box = new THREE.Box3().setFromObject(normalized.root);
    const center = new THREE.Vector3();
    box.getCenter(center);
    expect(center.x).toBeCloseTo(0, 4);
    expect(center.y).toBeCloseTo(0, 4);
    expect(center.z).toBeCloseTo(0, 4);

    // Extracted screen corners preserve aspect ratio and sit near the front face
    const [tl, tr, br] = normalized.screenCornersLocal;
    const screenW = tr.x - tl.x;
    const screenH = tr.y - br.y;
    expect(screenW / screenH).toBeCloseTo(6.687 / 14.497, 4);
    expect(tl.z).toBeGreaterThan(0);

    // Switching screen modes swaps material cleanly without throwing
    normalized.setScreenMode('dom-holdout');
    expect((normalized.screenMesh!.material as THREE.MeshBasicMaterial).colorWrite).toBe(false);
    normalized.setScreenMode('texture');
    expect((normalized.screenMesh!.material as THREE.MeshBasicMaterial).toneMapped).toBe(false);

    normalized.dispose();
  });
});

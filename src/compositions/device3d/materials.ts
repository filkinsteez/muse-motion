import * as THREE from 'three';
import type { Phone3DFinish } from '../../engine/schema';
import { FINISH_PRESETS, type FinishPalette } from './specs';

/** Deterministic PRNG (Mulberry32) — never uses Math.random(). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BrushedMetalMaps {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-resolution (1024x512) procedural brushed Grade-5 titanium maps.
 * Horizontal micro-streaks wrap longitudinally along the perimeter rail (U = perimeter arc length,
 * V = profile height from back to front). Completely deterministic.
 */
export function createBrushedTitaniumMaps(maxAnisotropy = 8): BrushedMetalMaps {
  const w = 1024;
  const h = 512;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  const rand = mulberry32(0x7a17a911);

  // Neutral mid-gray base (roughness ~1.0 multiplier around material.roughness; bump centered at 128)
  rCtx.fillStyle = 'rgb(228,228,228)';
  rCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, w, h);

  // Layer 1: broad subtle brushed-band variation across V (profile height)
  for (let y = 0; y < h; y++) {
    const wave = Math.sin((y / h) * Math.PI * 18) * 6 + Math.sin((y / h) * Math.PI * 53) * 4;
    const n = (rand() - 0.5) * 14 + wave;
    const rv = Math.max(185, Math.min(255, Math.round(228 + n)));
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, w, 1);

    const bv = Math.max(96, Math.min(160, Math.round(128 + n * 1.1)));
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, w, 1);
  }

  // Layer 2: thousands of fine longitudinal brushed micro-scratches wrapping seamlessly in U
  for (let i = 0; i < 4200; i++) {
    const y = Math.floor(rand() * h);
    const x = Math.floor(rand() * w);
    const len = 80 + Math.floor(rand() * 340);
    const light = rand() > 0.5;
    const alpha = 0.05 + rand() * 0.14;
    const lineH = rand() > 0.8 ? 2 : 1;

    rCtx.fillStyle = light ? `rgba(255,255,255,${alpha.toFixed(3)})` : `rgba(155,155,155,${alpha.toFixed(3)})`;
    bCtx.fillStyle = light ? `rgba(195,195,195,${(alpha * 0.9).toFixed(3)})` : `rgba(65,65,65,${(alpha * 0.9).toFixed(3)})`;

    rCtx.fillRect(x, y, len, lineH);
    bCtx.fillRect(x, y, len, lineH);
    if (x + len > w) {
      const wrap = x + len - w;
      rCtx.fillRect(0, y, wrap, lineH);
      bCtx.fillRect(0, y, wrap, lineH);
    }
  }

  const configure = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  const roughnessMap = configure(roughCanvas);
  const bumpMap = configure(bumpCanvas);

  return {
    roughnessMap,
    bumpMap,
    dispose: () => {
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates a fine frosted micro-grain map for the matte satin textured back glass.
 */
export function createSatinGlassBumpMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = mulberry32(0x5a71991a);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 112 + Math.floor(rand() * 32);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 12);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Custom physically based Fresnel Cover Glass ShaderMaterial.
 * - Sits 0.35 mm in front of the recessed OLED display plane.
 * - Evaluates Schlick Fresnel with AR-coated smartphone glass (F0 ≈ 0.012) against our analytical
 *   studio softbox rig so reflections sweep naturally during 3/4 turns and stay 0% glare head-on
 *   at rest (never washing out or blurring UI text!).
 * - Outputs true premultiplied RGBA (`One, OneMinusSrcAlpha`) so BOTH opaque WebGL OLED screens
 *   and transparent DOM-cutout screens (`--layer phone` RGBA PNGs) composite identically with zero
 *   haze or dark fringe!
 */
export function createCoverGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uF0: { value: 0.012 },
      uStrength: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vLocalXY;
      varying float vEdgeMask;
      attribute float aEdgeMask;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vLocalXY = position.xy;
        vEdgeMask = aEdgeMask;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uF0;
      uniform float uStrength;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vLocalXY;
      varying float vEdgeMask;

      // Analytical studio softbox lobe matching studioEnv.ts directions
      float softCard(vec3 R, vec3 dir, vec3 tangentX, vec3 tangentY, vec2 halfSize, float sharpness) {
        float d = dot(R, dir);
        if (d <= 0.05) return 0.0;
        vec3 proj = R / d - dir;
        float u = dot(proj, tangentX) / halfSize.x;
        float v = dot(proj, tangentY) / halfSize.y;
        float au = abs(u);
        float av = abs(v);
        if (au >= 1.0 || av >= 1.0) return 0.0;
        float fx = pow(cos(au * 1.5707963), sharpness);
        float fy = pow(cos(av * 1.5707963), sharpness);
        return fx * fy;
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        // AR-coated Ceramic Shield Schlick Fresnel (tight grazing curve keeps bezel & Dynamic Island deep obsidian)
        float fresnel = uF0 + (1.0 - uF0) * pow(1.0 - NdotV, 4.8);

        // Studio reflection cards (carefully offset from +Z so head-on flat glass reflects dark void = 0 glare!)
        vec3 dRight = normalize(vec3(0.60, 0.24, 0.76));
        vec3 tRightX = normalize(cross(vec3(0.0, 1.0, 0.0), dRight));
        vec3 tRightY = cross(dRight, tRightX);
        float sRight = softCard(R, dRight, tRightX, tRightY, vec2(0.40, 1.35), 2.2);

        vec3 dLeft = normalize(vec3(-0.60, 0.24, 0.76));
        vec3 tLeftX = normalize(cross(vec3(0.0, 1.0, 0.0), dLeft));
        vec3 tLeftY = cross(dLeft, tLeftX);
        float sLeft = softCard(R, dLeft, tLeftX, tLeftY, vec2(0.40, 1.35), 2.2);

        vec3 dTop = normalize(vec3(0.18, 0.62, 0.76));
        vec3 tTopX = normalize(cross(vec3(0.0, 1.0, 0.0), dTop));
        vec3 tTopY = cross(dTop, tTopX);
        float sTop = softCard(R, dTop, tTopX, tTopY, vec2(0.62, 0.42), 2.2);

        // Localized spatial softbox sweep gradient across the flat glass face (simulates finite studio
        // softbox falloff so a delicate silk sheen glides across the corner/edge without washing out
        // the entire Dynamic Island or black bezel into uniform gray!)
        float diagRight = smoothstep(-0.35, 0.72, vLocalXY.x * 1.1 + vLocalXY.y * 0.55);
        float diagLeft  = smoothstep(-0.35, 0.72, -vLocalXY.x * 1.1 + vLocalXY.y * 0.55);
        float topGrad   = smoothstep(-0.20, 0.75, vLocalXY.y);

        // Subtle crisp 2.5D perimeter edge sheen (along the 0.38mm outer glass micro-bevel only)
        float edgeRim = vEdgeMask * (0.28 + 0.72 * pow(1.0 - NdotV, 1.8)) *
                        (0.35 + 0.65 * clamp(abs(R.x) * 0.95 + max(0.0, R.y) * 0.75, 0.0, 1.0));

        vec3 reflCol = vec3(0.97, 0.985, 1.0) * (sRight * diagRight * 1.1 + sTop * topGrad * 0.65) +
                       vec3(1.0, 0.985, 0.96) * (sLeft * diagLeft * 1.0) +
                       vec3(0.96, 0.98, 1.0) * edgeRim * 0.68;

        // Smooth angular ramp: mathematically 0 at exact normal incidence (head-on rest = 100% crisp UI!)
        float angleFactor = smoothstep(0.025, 0.22, 1.0 - NdotV);
        float surfaceWeight = mix(0.0, 0.045 + fresnel * 1.65, angleFactor);
        float glassWeight = mix(surfaceWeight, max(fresnel * 3.0, 0.32), vEdgeMask);
        vec3 spec = reflCol * glassWeight * uStrength;

        // Restrained specular cap: whisper-delicate glass sheen over screen, crisp glint on 2.5D edge
        float luma = max(spec.r, max(spec.g, spec.b));
        float cap = mix(0.068, 0.42, vEdgeMask);
        if (luma > cap) {
          spec *= cap / luma;
          luma = cap;
        }

        // Premultiplied RGBA output (source-over with zero darkening of the screen behind!)
        float alpha = clamp(luma, 0.0, 0.55);
        if (alpha < 0.0015) discard;
        gl_FragColor = vec4(spec, alpha);
      }
    `,
  });
}

export interface PhoneMaterialSet {
  titanium: THREE.MeshPhysicalMaterial;
  button: THREE.MeshPhysicalMaterial;
  antenna: THREE.MeshStandardMaterial;
  backGlass: THREE.MeshPhysicalMaterial;
  recess: THREE.MeshStandardMaterial;
  blackBezel: THREE.MeshPhysicalMaterial;
  dynamicIsland: THREE.MeshPhysicalMaterial;
  lensBarrel: THREE.MeshStandardMaterial;
  lensOptic: THREE.MeshPhysicalMaterial;
  cameraControlGlass: THREE.MeshPhysicalMaterial;
  coverGlass: THREE.ShaderMaterial;
  oledTexture: THREE.MeshBasicMaterial;
  oledHoldout: THREE.MeshBasicMaterial;
  applyFinish: (finish: Phone3DFinish) => void;
  dispose: () => void;
}

export function createPhoneMaterials(maxAnisotropy = 8): PhoneMaterialSet {
  const brushed = createBrushedTitaniumMaps(maxAnisotropy);
  const satinBump = createSatinGlassBumpMap();

  const initial: FinishPalette = FINISH_PRESETS['natural-titanium'];

  const titanium = new THREE.MeshPhysicalMaterial({
    color: initial.metalColor,
    metalness: initial.metalness,
    roughness: initial.roughness,
    roughnessMap: brushed.roughnessMap,
    bumpMap: brushed.bumpMap,
    bumpScale: 0.00056,
    clearcoat: initial.clearcoat,
    clearcoatRoughness: initial.clearcoatRoughness,
    envMapIntensity: initial.envMapIntensity,
  });

  const button = new THREE.MeshPhysicalMaterial({
    color: initial.buttonColor,
    metalness: initial.metalness,
    roughness: initial.buttonRoughness,
    roughnessMap: brushed.roughnessMap,
    bumpMap: brushed.bumpMap,
    bumpScale: 0.00025,
    clearcoat: initial.clearcoat + 0.06,
    clearcoatRoughness: 0.2,
    envMapIntensity: initial.envMapIntensity * 1.06,
  });

  const antenna = new THREE.MeshStandardMaterial({
    color: initial.antennaColor,
    metalness: 0.08,
    roughness: 0.44,
    envMapIntensity: 0.65,
  });

  const backGlass = new THREE.MeshPhysicalMaterial({
    color: initial.backGlassColor,
    metalness: 0.05,
    roughness: initial.backGlassRoughness,
    bumpMap: satinBump,
    bumpScale: 0.00018,
    clearcoat: 0.08,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.78,
  });

  const recess = new THREE.MeshStandardMaterial({
    color: initial.recessColor,
    metalness: 0.6,
    roughness: 0.55,
    envMapIntensity: 0.5,
  });

  // Optical black ink mask laminated with OCA adhesive beneath the front cover glass:
  // index-matched (low internal Fresnel) so bezel & Dynamic Island stay deep, rich piano black
  // at every 3/4 studio angle while crisp Fresnel reflections live exclusively on Front_Cover_Glass.
  const blackBezel = new THREE.MeshPhysicalMaterial({
    color: 0x030305,
    metalness: 0.0,
    roughness: 0.12,
    ior: 1.06,
    reflectivity: 0.04,
    clearcoat: 0.0,
    envMapIntensity: 0.04,
  });

  const dynamicIsland = new THREE.MeshPhysicalMaterial({
    color: 0x020204,
    metalness: 0.0,
    roughness: 0.14,
    ior: 1.05,
    reflectivity: 0.03,
    clearcoat: 0.0,
    envMapIntensity: 0.03,
  });

  const lensBarrel = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    metalness: 0.72,
    roughness: 0.38,
    envMapIntensity: 0.85,
  });

  // Recessed AR-coated TrueDepth sapphire lens: discreet pure dark head-on, delicate indigo glint at 3/4 angle
  const lensOptic = new THREE.MeshPhysicalMaterial({
    color: 0x070d1a,
    metalness: 0.12,
    roughness: 0.04,
    ior: 1.76,
    reflectivity: 0.85,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.65,
    iridescenceIOR: 1.38,
    iridescenceThicknessMinimum: 180,
    iridescenceThicknessMaximum: 320,
    envMapIntensity: 1.1,
  });

  const cameraControlGlass = new THREE.MeshPhysicalMaterial({
    color: 0x15161a,
    metalness: 0.15,
    roughness: 0.09,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.95,
  });

  const coverGlass = createCoverGlassMaterial();

  // OLED screen material: toneMapped: false so UI whites (#FFFFFF / #F3F4F5) are 100% color-accurate!
  const oledTexture = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });

  // Depth-only holdout mask for live DOM screens behind the WebGL canvas
  const oledHoldout = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
  });

  const applyFinish = (finish: Phone3DFinish) => {
    const p = FINISH_PRESETS[finish] ?? FINISH_PRESETS['natural-titanium'];
    titanium.color.setHex(p.metalColor);
    titanium.metalness = p.metalness;
    titanium.roughness = p.roughness;
    titanium.clearcoat = p.clearcoat;
    titanium.clearcoatRoughness = p.clearcoatRoughness;
    titanium.envMapIntensity = p.envMapIntensity;

    button.color.setHex(p.buttonColor);
    button.metalness = p.metalness;
    button.roughness = p.buttonRoughness;
    button.clearcoat = Math.min(1, p.clearcoat + 0.06);
    button.clearcoatRoughness = Math.max(0.12, p.clearcoatRoughness - 0.02);
    button.envMapIntensity = p.envMapIntensity * 1.06;

    antenna.color.setHex(p.antennaColor);
    backGlass.color.setHex(p.backGlassColor);
    backGlass.roughness = p.backGlassRoughness;
    backGlass.clearcoat = Math.max(0.08, p.clearcoat * 0.55);
    backGlass.clearcoatRoughness = Math.max(0.28, p.clearcoatRoughness + 0.14);
    recess.color.setHex(p.recessColor);
  };

  return {
    titanium,
    button,
    antenna,
    backGlass,
    recess,
    blackBezel,
    dynamicIsland,
    lensBarrel,
    lensOptic,
    cameraControlGlass,
    coverGlass,
    oledTexture,
    oledHoldout,
    applyFinish,
    dispose: () => {
      brushed.dispose();
      satinBump.dispose();
      titanium.dispose();
      button.dispose();
      antenna.dispose();
      backGlass.dispose();
      recess.dispose();
      blackBezel.dispose();
      dynamicIsland.dispose();
      lensBarrel.dispose();
      lensOptic.dispose();
      cameraControlGlass.dispose();
      coverGlass.dispose();
      oledTexture.dispose();
      oledHoldout.dispose();
    },
  };
}

import * as THREE from 'three';

/**
 * Softbox light card material with smooth cosine-exponent vignette falloff, bright studio core,
 * and subtle gradient temperature shift so metal & glass reflections look silky and continuous
 * (zero harsh rectangular cutoff edges).
 */
function createSoftboxMaterial(opts: {
  coreColor: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  intensity: number;
  falloffX?: number;
  falloffY?: number;
  coreBoost?: number;
}): THREE.ShaderMaterial {
  const core = new THREE.Color(opts.coreColor);
  const edge = new THREE.Color(opts.edgeColor ?? opts.coreColor);
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    depthWrite: true,
    uniforms: {
      uCore: { value: core },
      uEdge: { value: edge },
      uIntensity: { value: opts.intensity },
      uFalloffX: { value: opts.falloffX ?? 1.5 },
      uFalloffY: { value: opts.falloffY ?? 1.3 },
      uCoreBoost: { value: opts.coreBoost ?? 0.55 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCore;
      uniform vec3 uEdge;
      uniform float uIntensity;
      uniform float uFalloffX;
      uniform float uFalloffY;
      uniform float uCoreBoost;
      varying vec2 vUv;

      void main() {
        vec2 p = abs(vUv * 2.0 - 1.0);
        float fx = pow(max(0.0, cos(p.x * 1.5707963)), uFalloffX);
        float fy = pow(max(0.0, cos(p.y * 1.5707963)), uFalloffY);
        float soft = fx * fy;
        // Hotter silk core in the center of the strip diffuser
        float hot = pow(max(0.0, cos(p.x * 1.5707963)), uFalloffX * 3.2) *
                    pow(max(0.0, cos(p.y * 1.5707963)), uFalloffY * 1.8);
        vec3 col = mix(uEdge, uCore, clamp(soft + hot * 0.5, 0.0, 1.0));
        float lum = (soft + hot * uCoreBoost) * uIntensity;
        gl_FragColor = vec4(col * lum, 1.0);
      }
    `,
  });
}

function addSoftbox(
  scene: THREE.Scene,
  opts: {
    pos: [number, number, number];
    lookAt?: [number, number, number];
    size: [number, number];
    coreColor: THREE.ColorRepresentation;
    edgeColor?: THREE.ColorRepresentation;
    intensity: number;
    falloffX?: number;
    falloffY?: number;
    coreBoost?: number;
  },
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] },
): void {
  const geo = new THREE.PlaneGeometry(opts.size[0], opts.size[1]);
  const mat = createSoftboxMaterial(opts);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  const target = opts.lookAt ?? [0, 0, 0];
  mesh.lookAt(target[0], target[1], target[2]);
  scene.add(mesh);
  disposables.geometries.push(geo);
  disposables.materials.push(mat);
}

export interface StudioEnvironment {
  envMap: THREE.Texture;
  dispose: () => void;
}

/**
 * Generates an Apple.com tabletop studio HDRI environment map procedurally via PMREMGenerator.
 * Features:
 * - Dark neutral studio surround with negative-fill contrast flags (gives titanium crisp form).
 * - Broad soft overhead diffuser panel with smooth vignette falloff.
 * - Dual tall vertical strip rim lights positioned so highlights sweep smoothly along the
 *   chamfered titanium rails & buttons during a 3/4 entrance turn and rim-separate the phone at rest.
 * - Soft side fill bounce cards + bottom floor bounce (illuminates the USB-C rail as phone rises).
 * - Clean dark camera-side gap directly behind +Z so front cover glass never washes out UI at rest.
 */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer): StudioEnvironment {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Dark neutral cyclorama dome (smooth vertical studio room ambient gradient)
  const domeGeo = new THREE.SphereGeometry(24, 32, 24);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        // Rich dark studio walls so brushed metal has deep, photographic contrast
        vec3 floorCol = vec3(0.085, 0.083, 0.080);
        vec3 horizonCol = vec3(0.055, 0.058, 0.064);
        vec3 ceilCol = vec3(0.115, 0.118, 0.126);
        vec3 col = y >= 0.0
          ? mix(horizonCol, ceilCol, smoothstep(0.0, 0.85, y))
          : mix(horizonCol, floorCol, smoothstep(0.0, 0.85, -y));
        // Subtle front-side ambient lift on the left/right edges while keeping camera center dark
        float sideLift = smoothstep(0.25, 0.95, abs(vDir.x)) * smoothstep(-0.3, 0.6, vDir.z);
        col += vec3(0.06, 0.062, 0.066) * sideLift;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  geometries.push(domeGeo);
  materials.push(domeMat);

  // 2. Broad soft overhead diffuser (top scrim)
  addSoftbox(
    envScene,
    {
      pos: [0, 14.5, 3.6],
      size: [18, 12],
      coreColor: 0xfffdf9,
      edgeColor: 0xe6ebf4,
      intensity: 3.9,
      falloffX: 1.35,
      falloffY: 1.45,
      coreBoost: 0.45,
    },
    { geometries, materials },
  );

  // 3. Primary tall vertical strip rim light (right-front-side: sweeps across right rail during -26°->0° turn)
  addSoftbox(
    envScene,
    {
      pos: [12.0, 0.8, 7.8],
      size: [4.6, 24],
      coreColor: 0xffffff,
      edgeColor: 0xebf2ff,
      intensity: 7.4,
      falloffX: 1.75,
      falloffY: 0.88,
      coreBoost: 0.95,
    },
    { geometries, materials },
  );

  // 4. Secondary tall vertical strip rim light (left-front-side: sweeps across left rail & buttons)
  addSoftbox(
    envScene,
    {
      pos: [-11.8, 0.6, 8.0],
      size: [4.8, 24],
      coreColor: 0xfffaf2,
      edgeColor: 0xf0e9df,
      intensity: 6.4,
      falloffX: 1.7,
      falloffY: 0.88,
      coreBoost: 0.85,
    },
    { geometries, materials },
  );

  // 5. Crisp upper-right modeling fill card (creates soft metallic gradient across front chamfers at rest)
  addSoftbox(
    envScene,
    {
      pos: [7.6, 5.8, 12.2],
      size: [8.0, 11.5],
      coreColor: 0xf8faff,
      edgeColor: 0xdce4f2,
      intensity: 1.85,
      falloffX: 1.55,
      falloffY: 1.55,
      coreBoost: 0.35,
    },
    { geometries, materials },
  );

  // 6. Soft low-intensity lower-left fill bounce (keeps shadow-side titanium sculptural, never flat)
  addSoftbox(
    envScene,
    {
      pos: [-8.6, -2.4, 11.4],
      size: [9.2, 12],
      coreColor: 0xfff7ec,
      edgeColor: 0xe3ddd4,
      intensity: 1.25,
      falloffX: 1.45,
      falloffY: 1.45,
      coreBoost: 0.25,
    },
    { geometries, materials },
  );

  // 7. Front-left & front-right gentle bezel-catching rim strips (keep the thin front titanium band
  //    luminous and legible even when settled dead front-on at yaw=0)
  addSoftbox(
    envScene,
    {
      pos: [14.2, 0, 2.2],
      size: [3.6, 22],
      coreColor: 0xf5f9ff,
      intensity: 4.1,
      falloffX: 1.55,
      falloffY: 1.0,
      coreBoost: 0.55,
    },
    { geometries, materials },
  );
  addSoftbox(
    envScene,
    {
      pos: [-14.2, 0, 2.2],
      size: [3.6, 22],
      coreColor: 0xfffaf2,
      intensity: 3.7,
      falloffX: 1.55,
      falloffY: 1.0,
      coreBoost: 0.55,
    },
    { geometries, materials },
  );

  // 8. Studio floor bounce card (lights the bottom rail, USB-C port & speaker holes as phone rises)
  addSoftbox(
    envScene,
    {
      pos: [0, -13.5, 6.2],
      size: [18, 13],
      coreColor: 0xfaf7f2,
      edgeColor: 0xdad7d0,
      intensity: 2.1,
      falloffX: 1.45,
      falloffY: 1.45,
      coreBoost: 0.35,
    },
    { geometries, materials },
  );

  // 9. Rear separation rim strips (catch back chamfer when viewed at wider 3/4 angles)
  addSoftbox(
    envScene,
    {
      pos: [10.0, 1.5, -10.0],
      size: [4.5, 22],
      coreColor: 0xf2f6ff,
      intensity: 2.8,
      falloffX: 1.6,
      falloffY: 1.0,
    },
    { geometries, materials },
  );
  addSoftbox(
    envScene,
    {
      pos: [-10.0, 1.5, -10.0],
      size: [4.5, 22],
      coreColor: 0xfff8ee,
      intensity: 2.6,
      falloffX: 1.6,
      falloffY: 1.0,
    },
    { geometries, materials },
  );

  // 10. Negative-fill black velvet flag directly behind camera (+Z) so front glass stays
  //     100% glare-free when settled front-on!
  const flagGeo = new THREE.PlaneGeometry(7.2, 9.6);
  const flagMat = new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.DoubleSide, toneMapped: false });
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(0, 0, 15.5);
  flag.lookAt(0, 0, 0);
  envScene.add(flag);
  geometries.push(flagGeo);
  materials.push(flagMat);

  const rt = pmrem.fromScene(envScene, 0.015);
  pmrem.dispose();
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();

  return {
    envMap: rt.texture,
    dispose: () => {
      rt.dispose();
    },
  };
}

/**
 * Adds subtle direct studio rim/key lights to the main scene to accentuate fine micro-brush
 * bump relief on the titanium frame and chamfered side buttons alongside the PMREM IBL.
 */
export function addStudioAccentLights(scene: THREE.Scene): THREE.Light[] {
  const key = new THREE.DirectionalLight(0xfffaf4, 0.72);
  key.position.set(3.2, 4.5, 5.0);

  const rimLeft = new THREE.DirectionalLight(0xeef4ff, 0.55);
  rimLeft.position.set(-4.8, 1.4, 2.2);

  const rimRight = new THREE.DirectionalLight(0xffffff, 0.6);
  rimRight.position.set(5.2, 0.8, 1.8);

  const bounceBottom = new THREE.DirectionalLight(0xf6f2eb, 0.35);
  bounceBottom.position.set(0.0, -5.0, 2.5);

  const lights: THREE.Light[] = [key, rimLeft, rimRight, bounceBottom];
  for (const l of lights) scene.add(l);
  return lights;
}

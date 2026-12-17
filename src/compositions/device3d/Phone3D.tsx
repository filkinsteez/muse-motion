import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import type { FormatSpec } from '../../engine/formats';
import type { Asset, Frame, PhoneBeat, ScreenState, WebGL3DDevice } from '../../engine/schema';
import { getPhoneRest, THREAD_SCREEN } from '../../engine/defaults';
import { clamp } from '../../engine/easing';
import { useFrameContext } from '../../engine/FrameContext';
import { phoneRestRect } from '../../engine/geometry';
import { reportMediaError } from '../../engine/media/mediaErrors';
import { syncVideo, type SyncTarget } from '../../engine/media/videoSync';
import { continueRender, delayRender } from '../../engine/readiness';
import { getAsset } from '../../engine/timeline';
import { deviceBounds, deviceLayout } from '../device/geometry';
import { resolvePunchInForFormat } from '../device/motion';
import { PlaceholderAssetTag } from '../screens/PlaceholderScreen';
import { ScreenStack } from '../screens/ScreenStack';
import { activeScreenIndex, screenClock, videoSourceFrame } from '../screens/screenState';
import { calibrateStudioCamera, computeScaledViewportRect } from './camera';
import type { NormalizedGlbModel } from './glbLoader';
import { projectScreenHomography } from './homography';
import { computePhone3DPose, type Phone3DPose } from './motion3d';
import type { ScreenImageFit } from './phoneModel';
import { acquireRendererSlot, releaseRendererSlot, type RendererSlot } from './rendererPool';
import { DEFAULT_FINISH, PHONE_3D_ASPECT, PHONE_DIMS } from './specs';
import { contourToCssPolygon, offsetContour, squircleContour } from './squircle';
import { useTransitionTransform } from '../transitions/TransitionWrap';

const DEFAULT_SCREEN_CORNERS_LOCAL: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
  new THREE.Vector3(-PHONE_DIMS.screenWidth / 2, PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(PHONE_DIMS.screenWidth / 2, PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(PHONE_DIMS.screenWidth / 2, -PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(-PHONE_DIMS.screenWidth / 2, -PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
];

const SCREEN_TO_BODY_HEIGHT = PHONE_DIMS.screenWidth / PHONE_DIMS.height;

// Bleed collar in logical 393x852 screen points tucked underneath the opaque WebGL black bezel
// so hardware MSAA at the aperture edge NEVER reveals empty pixels at any 3D angle.
const DOM_BLEED_PT = 3;

/**
 * Picks a beat-constant DOM raster scale (1x = 393x852 or 2x = 786x1704) matched to the beat's
 * peak projected screen width in this format. Downscaling a 786x1704 `scale(2)` DOM layer below
 * 0.5x via CSS `matrix3d` (typical 16:9 full-phone framing) drops below Chromium's bilinear
 * Nyquist limit and triggers partial-raster tile ping-ponging (±6% stroke-weight flicker). Using
 * 1x (no nested `scale(2)`) when projected width stays within ~1.05x of 393 px eliminates the
 * flicker cleanly while 9:16 and macro close-up beats retain full 2x Retina supersampling.
 */
function domRasterScaleForBeat(beat: PhoneBeat, format: FormatSpec, restHeight: number): 1 | 2 {
  let maxBodyHeight = restHeight;
  for (const pose of beat.poses ?? []) {
    const h = pose.layout?.[format.id]?.height;
    if (h !== undefined && h > maxBodyHeight) maxBodyHeight = h;
  }
  if (beat.punchIn) {
    const punchScale = resolvePunchInForFormat(beat.punchIn, format.id).scale;
    if (punchScale > 1) maxBodyHeight *= punchScale;
  }
  const maxScreenWidthPx = maxBodyHeight * SCREEN_TO_BODY_HEIGHT;
  return maxScreenWidthPx <= THREAD_SCREEN.width * 1.05 ? 1 : 2;
}
const DOM_CLIP_CONTOUR = offsetContour(
  squircleContour({
    width: PHONE_DIMS.screenWidth,
    height: PHONE_DIMS.screenHeight,
    cornerRadius: PHONE_DIMS.screenCornerRadius,
    exponent: PHONE_DIMS.squircleExponent,
    pullbackRatio: PHONE_DIMS.squirclePullbackRatio,
    segmentsPerCorner: 18,
    straightSubdivisions: 2,
  }),
  DOM_BLEED_PT * PHONE_DIMS.ptToWorld,
);
const DOM_CLIP_POLYGON = contourToCssPolygon(
  DOM_CLIP_CONTOUR,
  PHONE_DIMS.screenWidth + DOM_BLEED_PT * 2 * PHONE_DIMS.ptToWorld,
  PHONE_DIMS.screenHeight + DOM_BLEED_PT * 2 * PHONE_DIMS.ptToWorld,
);

const POSE_KEYS = [
  'txPx',
  'tyPx',
  'tzWorld',
  'yawRad',
  'pitchRad',
  'rollRad',
  'punchScale',
  'punchOffsetX',
  'punchOffsetY',
  'cx',
  'cy',
  'height',
  'depth',
  'opacity',
] as const;

function posesDiffer(a: Phone3DPose, b: Phone3DPose): boolean {
  return POSE_KEYS.some((key) => Math.abs(a[key] - b[key]) > 1e-7);
}

interface TextureScreenPlan {
  mode: 'texture';
  kind: 'image' | 'video-frame' | 'video-live';
  asset: Asset;
  src?: string;
  fit: ScreenImageFit;
  sourceFrame?: Frame;
  placeholderTag?: string;
}

interface DomScreenPlan {
  mode: 'dom-holdout';
}

type ScreenPlan = TextureScreenPlan | DomScreenPlan;

function resolveScreenPlan(opts: {
  state: ScreenState | undefined;
  beat: PhoneBeat;
  frame: Frame;
  project: ReturnType<typeof useFrameContext>['project'];
  mode: ReturnType<typeof useFrameContext>['mode'];
  assetUrl: (path: string) => string;
  frameSources: ReturnType<typeof useFrameContext>['frameSources'];
  showPlaceholderLabels: boolean;
}): ScreenPlan {
  const { state, beat, frame, project, mode, assetUrl, frameSources, showPlaceholderLabels } = opts;
  if (!state) return { mode: 'dom-holdout' };

  if (state.kind === 'image') {
    const asset = getAsset(project, state.asset);
    if (!asset) return { mode: 'dom-holdout' };
    return {
      mode: 'texture',
      kind: 'image',
      asset,
      src: assetUrl(asset.path),
      fit: state.fit ?? 'top',
      placeholderTag:
        asset.placeholder && showPlaceholderLabels
          ? `PLACEHOLDER — ${asset.label ?? 'unapproved screen image'}`
          : undefined,
    };
  }

  if (state.kind === 'video') {
    const asset = getAsset(project, state.asset);
    if (!asset) return { mode: 'dom-holdout' };
    const clock = screenClock(beat, frame);
    const srcFrame = videoSourceFrame(state, clock);
    const placeholderTag =
      asset.placeholder && showPlaceholderLabels
        ? `PLACEHOLDER — ${asset.label ?? 'unapproved screen recording'}`
        : undefined;

    if (mode === 'render') {
      const source = frameSources?.[asset.id];
      if (!source) {
        return { mode: 'dom-holdout' };
      }
      const index = clamp(Math.round(srcFrame), 0, Math.max(0, source.frameCount - 1));
      const src = source.urlPattern.replace('{frame}', String(index).padStart(6, '0'));
      return {
        mode: 'texture',
        kind: 'video-frame',
        asset,
        src,
        fit: 'cover',
        sourceFrame: index,
        placeholderTag,
      };
    }

    return {
      mode: 'texture',
      kind: 'video-live',
      asset,
      fit: 'cover',
      sourceFrame: srcFrame,
      placeholderTag,
    };
  }

  // 'thread' and 'placeholder' render live razor-sharp DOM behind the WebGL depth-holdout cutout
  return { mode: 'dom-holdout' };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load texture image: ${src}`));
    img.src = src;
  });
}

function configureScreenTexture(tex: THREE.Texture, maxAnisotropy: number): THREE.Texture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Photoreal WebGL 3D flagship phone with Apple.com studio lighting rig, procedural brushed
 * titanium geometry (with optional `.glb` drop-in replacement), physical Fresnel cover glass,
 * and sub-pixel locked screen mapping for image, video, and live Figma DOM thread screens.
 */
export function Phone3D({
  beat,
  device,
  frame,
  depthShadowStrength = 0,
}: {
  beat: PhoneBeat;
  device: WebGL3DDevice;
  frame: Frame;
  depthShadowStrength?: number;
}) {
  const { project, format, fps, mode, playing, assetUrl, frameSources, showPlaceholderLabels } = useFrameContext();
  const hostRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<RendererSlot | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoTexRef = useRef<{ video: HTMLVideoElement; texture: THREE.VideoTexture } | null>(null);
  const activeGlbRef = useRef<NormalizedGlbModel | null>(null);
  const [, bumpGlbVersion] = useState(0);

  const finish = device.finish ?? DEFAULT_FINISH;
  const glbAsset = device.modelAsset ? getAsset(project, device.modelAsset) : undefined;
  const glbUrl = glbAsset ? assetUrl(glbAsset.path) : undefined;
  const screenMeshName = device.screenMeshName;

  // Resolve layout, 3D pose, calibrated camera (including continuous punch-in dolly), and screen plan
  const layout2d = useMemo(() => deviceLayout(project, beat, format), [project, beat, format]);
  const rest = getPhoneRest(beat, format);
  const restRect = phoneRestRect(rest, PHONE_3D_ASPECT);
  const bounds = deviceBounds(layout2d);
  const domRasterScale = useMemo(() => domRasterScaleForBeat(beat, format, rest.height), [beat, format, rest.height]);
  const domBoxW = THREAD_SCREEN.width * domRasterScale;
  const domBoxH = THREAD_SCREEN.height * domRasterScale;
  const domBleedPx = DOM_BLEED_PT * domRasterScale;

  const pose = computePhone3DPose({ beat, frame, fps, bounds, format, restRect });
  const moving = [frame - 1, frame + 1].some((f) => posesDiffer(pose, computePhone3DPose({ beat, frame: f, fps, bounds, format, restRect })));
  const effectiveRest = {
    cx: pose.cx + pose.punchOffsetX,
    cy: pose.cy + pose.punchOffsetY,
    height: pose.height * pose.punchScale,
  };
  const effectiveRestRect = phoneRestRect(effectiveRest, PHONE_3D_ASPECT);

  const activeGlb = glbUrl && slotRef.current ? slotRef.current.getLoadedGlb(glbUrl, screenMeshName) : undefined;
  const modelHeight = activeGlb ? activeGlb.height : PHONE_DIMS.height;
  const zSilhouetteRef = activeGlb ? activeGlb.zSilhouetteRef : PHONE_DIMS.zSilhouetteRef;
  const screenCornersLocal = activeGlb ? activeGlb.screenCornersLocal : DEFAULT_SCREEN_CORNERS_LOCAL;

  const { camera, worldPerPx } = useMemo(
    () => calibrateStudioCamera({ format, rest: effectiveRest, modelHeight, zSilhouetteRef }),
    [format, effectiveRest.cx, effectiveRest.cy, effectiveRest.height, modelHeight, zSilhouetteRef],
  );

  // When TransitionWrap scales the beat subtree below 1.0 (pull-out exit or dive-in entry),
  // off-screen phone geometry enters the visible viewport. Widen the WebGL camera frustum and
  // canvas host to cover the exact visible child-space region around the same optical axis so the
  // 3D titanium bezel extends seamlessly to every frame edge while staying sub-pixel locked to DOM.
  const transitionTransform = useTransitionTransform();
  const overscanRect = useMemo(
    () =>
      transitionTransform
        ? computeScaledViewportRect({
            width: format.width,
            height: format.height,
            scale: transitionTransform.scale,
            focusX: transitionTransform.focusX,
            focusY: transitionTransform.focusY,
          })
        : null,
    [transitionTransform, format.width, format.height],
  );
  const renderCamera = useMemo(
    () =>
      overscanRect
        ? calibrateStudioCamera({
            format,
            rest: effectiveRest,
            modelHeight,
            zSilhouetteRef,
            viewportRect: overscanRect,
          }).camera
        : camera,
    [
      overscanRect,
      format,
      effectiveRest.cx,
      effectiveRest.cy,
      effectiveRest.height,
      modelHeight,
      zSilhouetteRef,
      camera,
    ],
  );

  // Compute phone world transform purely on CPU so DOM homography matches WebGL 100% synchronously!
  const modelTransform = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.rotation.order = 'YXZ';
    obj.position.set(pose.txPx * worldPerPx, -pose.tyPx * worldPerPx, pose.tzWorld);
    obj.rotation.set(pose.pitchRad, pose.yawRad, pose.rollRad);
    obj.updateMatrixWorld(true);
    return obj;
  }, [pose.txPx, pose.tyPx, pose.tzWorld, pose.pitchRad, pose.yawRad, pose.rollRad, worldPerPx]);

  const projection = useMemo(
    () =>
      projectScreenHomography({
        cornersLocal: screenCornersLocal,
        modelMatrixWorld: modelTransform.matrixWorld,
        camera,
        viewportWidth: format.width,
        viewportHeight: format.height,
        domWidth: domBoxW,
        domHeight: domBoxH,
        moving,
      }),
    [screenCornersLocal, modelTransform, camera, format.width, format.height, domBoxW, domBoxH, moving],
  );

  const screenIdx = activeScreenIndex(beat.screen, frame);
  const activeState = beat.screen[screenIdx];
  const screenPlan = resolveScreenPlan({
    state: activeState,
    beat,
    frame,
    project,
    mode,
    assetUrl,
    frameSources,
    showPlaceholderLabels,
  });

  // Reusable synchronous draw routine (shared by frame updates, async texture loads, and preview video seeks)
  const renderFrameRef = useRef<() => void>(() => {});
  renderFrameRef.current = () => {
    const slot = slotRef.current;
    if (!slot) return;

    const pixelRatio = mode === 'render' ? 2 : Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    slot.setSize(format.width, format.height, pixelRatio);

    // Sync active model (custom .glb if loaded, else procedural CAD titanium phone)
    const glbModel = glbUrl ? slot.getLoadedGlb(glbUrl, screenMeshName) : undefined;
    if (activeGlbRef.current && activeGlbRef.current !== glbModel) {
      slot.scene.remove(activeGlbRef.current.root);
      activeGlbRef.current = null;
    }

    let targetRoot: THREE.Group;
    if (glbModel) {
      slot.scene.remove(slot.proceduralPhone.root);
      if (glbModel.root.parent !== slot.scene) slot.scene.add(glbModel.root);
      activeGlbRef.current = glbModel;
      targetRoot = glbModel.root;
    } else {
      if (slot.proceduralPhone.root.parent !== slot.scene) slot.scene.add(slot.proceduralPhone.root);
      slot.proceduralPhone.setFinish(finish);
      targetRoot = slot.proceduralPhone.root;
    }

    // Apply exact pose
    targetRoot.rotation.order = 'YXZ';
    targetRoot.position.copy(modelTransform.position);
    targetRoot.rotation.copy(modelTransform.rotation);
    targetRoot.updateMatrixWorld(true);

    // Apply exact calibrated camera to slot.camera (overscanned during pull-out transitions)
    slot.camera.copy(renderCamera);
    if (renderCamera.view?.enabled) {
      slot.camera.setViewOffset(
        renderCamera.view.fullWidth,
        renderCamera.view.fullHeight,
        renderCamera.view.offsetX,
        renderCamera.view.offsetY,
        renderCamera.view.width,
        renderCamera.view.height,
      );
    } else {
      slot.camera.clearViewOffset();
    }
    slot.camera.updateProjectionMatrix();
    slot.camera.updateMatrixWorld(true);

    // Configure screen mode & texture
    const applyScreen = (
      modeToSet: 'texture' | 'dom-holdout',
      tex: THREE.Texture | null,
      fit?: ScreenImageFit,
      w?: number,
      h?: number,
    ) => {
      if (glbModel) {
        glbModel.setScreenMode(modeToSet);
        if (modeToSet === 'texture') glbModel.setScreenTexture(tex, fit, w, h);
      } else {
        slot.proceduralPhone.setScreenMode(modeToSet);
        if (modeToSet === 'texture') slot.proceduralPhone.setScreenTexture(tex, fit, w, h);
      }
    };

    if (screenPlan.mode === 'dom-holdout') {
      applyScreen('dom-holdout', null);
    } else if (screenPlan.kind === 'video-live') {
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        if (!videoTexRef.current || videoTexRef.current.video !== video) {
          videoTexRef.current?.texture.dispose();
          const vtex = new THREE.VideoTexture(video);
          vtex.colorSpace = THREE.SRGBColorSpace;
          vtex.anisotropy = slot.maxAnisotropy;
          vtex.minFilter = THREE.LinearFilter;
          vtex.magFilter = THREE.LinearFilter;
          videoTexRef.current = { video, texture: vtex };
        }
        videoTexRef.current.texture.needsUpdate = true;
        applyScreen('texture', videoTexRef.current.texture, screenPlan.fit, video.videoWidth || screenPlan.asset.width, video.videoHeight || screenPlan.asset.height);
      } else {
        applyScreen('texture', null);
      }
    } else if (screenPlan.src) {
      const cached = slot.getCachedTexture(screenPlan.src);
      if (cached) {
        applyScreen('texture', cached.texture, screenPlan.fit, cached.width, cached.height);
      } else {
        applyScreen('texture', null);
      }
    } else {
      applyScreen('texture', null);
    }

    slot.renderer.render(slot.scene, slot.camera);
  };

  // Mount/unmount: check out reusable WebGLRenderer from the pool (zero context leaks across beats!)
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const slot = acquireRendererSlot();
    slotRef.current = slot;
    if (slot) {
      host.appendChild(slot.renderer.domElement);
      renderFrameRef.current();
    }
    return () => {
      if (videoTexRef.current) {
        videoTexRef.current.texture.dispose();
        videoTexRef.current = null;
      }
      if (activeGlbRef.current && slotRef.current) {
        slotRef.current.scene.remove(activeGlbRef.current.root);
        activeGlbRef.current = null;
      }
      releaseRendererSlot(slotRef.current);
      slotRef.current = null;
    };
  }, []);

  // Load optional drop-in `.glb` model with delayRender / continueRender
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot || !glbUrl) return;
    if (slot.getLoadedGlb(glbUrl, screenMeshName)) {
      renderFrameRef.current();
      return;
    }

    let cancelled = false;
    const handle = mode === 'render' ? delayRender(`3d-glb:${glbUrl}`) : null;
    slot
      .getGlbModel(glbUrl, screenMeshName)
      .then(() => {
        if (cancelled) return;
        bumpGlbVersion((v) => v + 1);
        renderFrameRef.current();
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn(`[muse] 3D GLB model failed to load (${glbUrl}), falling back to procedural phone:`, err);
        reportMediaError({ kind: 'image', label: `3D model ${glbAsset?.id ?? glbUrl}`, src: glbUrl });
        renderFrameRef.current();
      })
      .finally(() => {
        if (handle !== null) continueRender(handle);
      });

    return () => {
      cancelled = true;
      if (handle !== null) continueRender(handle);
    };
  }, [glbUrl, screenMeshName, mode, glbAsset?.id]);

  // Synchronous render on every frame + async image/video-frame texture loading with readiness holds
  const texSrc = screenPlan.mode === 'texture' && screenPlan.kind !== 'video-live' ? screenPlan.src : undefined;
  const texKind = screenPlan.mode === 'texture' ? screenPlan.kind : undefined;
  const texAssetId = screenPlan.mode === 'texture' ? screenPlan.asset.id : undefined;

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;

    if (!texSrc) {
      renderFrameRef.current();
      return;
    }

    const cached = slot.getCachedTexture(texSrc);
    if (cached) {
      renderFrameRef.current();
      return;
    }

    let cancelled = false;
    const handle = mode === 'render' ? delayRender(`3d-screen:${texAssetId ?? texSrc}`) : null;

    loadImageElement(texSrc)
      .then((img) => {
        if (cancelled) return;
        const tex = configureScreenTexture(new THREE.Texture(img), slot.maxAnisotropy);
        slot.putCachedTexture(texSrc, tex, img.naturalWidth || img.width, img.naturalHeight || img.height);
        renderFrameRef.current();
      })
      .catch(() => {
        if (cancelled) return;
        reportMediaError({
          kind: texKind === 'video-frame' ? 'frame-source' : 'image',
          label: `3D screen ${texAssetId ?? texSrc}`,
          src: texSrc,
        });
        renderFrameRef.current();
      })
      .finally(() => {
        if (handle !== null) continueRender(handle);
      });

    return () => {
      cancelled = true;
      if (handle !== null) continueRender(handle);
    };
  }, [
    texSrc,
    texKind,
    texAssetId,
    mode,
    frame,
    finish,
    format.width,
    format.height,
    modelTransform,
    camera,
    renderCamera,
    screenPlan.mode,
  ]);

  // Preview-mode live <video> texture sync
  const previewVideoAsset = screenPlan.mode === 'texture' && screenPlan.kind === 'video-live' ? screenPlan.asset : undefined;
  const previewVideoFrame = screenPlan.mode === 'texture' && screenPlan.kind === 'video-live' ? (screenPlan.sourceFrame ?? 0) : 0;
  const previewVideoSrc = previewVideoAsset ? assetUrl(previewVideoAsset.proxyPath ?? previewVideoAsset.path) : undefined;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !previewVideoSrc) return;
    const target: SyncTarget = { time: (Math.max(0, previewVideoFrame) + 0.5) / fps, playing, fps };
    syncVideo(video, target);
    const redraw = () => renderFrameRef.current();
    video.addEventListener('seeked', redraw);
    video.addEventListener('loadeddata', redraw);
    video.addEventListener('timeupdate', redraw);
    return () => {
      video.removeEventListener('seeked', redraw);
      video.removeEventListener('loadeddata', redraw);
      video.removeEventListener('timeupdate', redraw);
    };
  }, [previewVideoSrc, previewVideoFrame, playing, fps]);

  const frameBox: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: format.width,
    height: format.height,
  };

  // Grounded studio contact/ambient shadow (only when beat.contactShadow is true)
  const shadowOpacity = beat.contactShadow
    ? clamp(pose.arrival * (1 - pose.departure), 0, 1) ** 2
    : 0;
  // Soft elevation drop shadow on the front hero phone whenever another phone is active behind it
  const elevationShadowOpacity = clamp(depthShadowStrength, 0, 1) * clamp(pose.arrival * (1 - pose.departure), 0, 1);

  return (
    <div style={frameBox} data-device-kind="webgl3d" data-device-finish={finish}>
      {beat.contactShadow && shadowOpacity > 0.002 && (
        <StudioShadow restRect={effectiveRestRect} opacity={shadowOpacity} />
      )}
      {elevationShadowOpacity > 0.002 && (
        <DepthSeparationShadow
          restRect={{
            x: effectiveRestRect.x + pose.txPx,
            y: effectiveRestRect.y + pose.tyPx,
            width: effectiveRestRect.width,
            height: effectiveRestRect.height,
          }}
          rollRad={pose.rollRad}
          opacity={elevationShadowOpacity}
        />
      )}

      {/* Layer 2: Live DOM screen locked sub-pixel-tight behind the WebGL depth-holdout aperture */}
      {screenPlan.mode === 'dom-holdout' && projection.frontFacing && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: domBoxW,
            height: domBoxH,
            transformOrigin: '0 0',
            transform: projection.cssTransform,
            overflow: 'visible',
          }}
        >
          {/* Thin #050507 collar tucked strictly under the opaque WebGL black bezel to seal MSAA edges */}
          <div
            style={{
              position: 'absolute',
              left: -domBleedPx,
              top: -domBleedPx,
              width: domBoxW + domBleedPx * 2,
              height: domBoxH + domBleedPx * 2,
              background: '#050507',
              clipPath: DOM_CLIP_POLYGON,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: domBleedPx,
                top: domBleedPx,
                width: domBoxW,
                height: domBoxH,
                overflow: 'hidden',
              }}
            >
              <ScreenStack beat={beat} frame={frame} width={domBoxW} height={domBoxH} />
            </div>
          </div>
        </div>
      )}

      {/* Layer 3: 2x supersampled WebGL canvas (titanium chassis, bezel, Dynamic Island, Fresnel cover glass) */}
      <div
        ref={hostRef}
        data-phone3d-canvas-host=""
        style={
          overscanRect
            ? {
                position: 'absolute',
                left: overscanRect.x,
                top: overscanRect.y,
                width: overscanRect.width,
                height: overscanRect.height,
                pointerEvents: 'none',
              }
            : { ...frameBox, pointerEvents: 'none' }
        }
      />

      {/* Crisp perspective-locked placeholder tag for unapproved image/video captures */}
      {screenPlan.mode === 'texture' && screenPlan.placeholderTag && projection.frontFacing && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: domBoxW,
            height: domBoxH,
            transformOrigin: '0 0',
            transform: projection.cssTransform,
            pointerEvents: 'none',
            overflow: 'hidden',
          }}
        >
          <PlaceholderAssetTag width={domBoxW} text={screenPlan.placeholderTag} />
        </div>
      )}

      {/* Hidden preview-mode video element feeding THREE.VideoTexture */}
      {previewVideoSrc && (
        <video
          key={previewVideoSrc}
          ref={videoRef}
          src={previewVideoSrc}
          muted
          playsInline
          preload="auto"
          crossOrigin="anonymous"
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
        />
      )}
    </div>
  );
}

/** Soft multi-layered studio contact + ambient grounding shadow under/behind the 3D phone. */
function StudioShadow({
  restRect,
  opacity,
}: {
  restRect: { x: number; y: number; width: number; height: number };
  opacity: number;
}) {
  const contactW = restRect.width * 0.94;
  const contactH = restRect.height * 0.042;
  const ambientW = restRect.width * 1.16;
  const ambientH = restRect.height * 0.088;

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}>
      {/* Broad soft ambient shadow */}
      <div
        style={{
          position: 'absolute',
          left: restRect.x + (restRect.width - ambientW) / 2,
          top: restRect.y + restRect.height - ambientH * 0.32,
          width: ambientW,
          height: ambientH,
          borderRadius: '50%',
          background:
            'radial-gradient(closest-side, rgba(12, 14, 18, 0.16), rgba(12, 14, 18, 0.06) 58%, rgba(12, 14, 18, 0) 100%)',
        }}
      />
      {/* Tight darker studio floor contact shadow */}
      <div
        style={{
          position: 'absolute',
          left: restRect.x + (restRect.width - contactW) / 2,
          top: restRect.y + restRect.height - contactH * 0.45,
          width: contactW,
          height: contactH,
          borderRadius: '50%',
          background:
            'radial-gradient(closest-side, rgba(8, 10, 14, 0.28), rgba(8, 10, 14, 0.11) 55%, rgba(8, 10, 14, 0) 100%)',
        }}
      />
    </div>
  );
}

/** Soft studio depth-separation drop shadow rendered behind the front phone when another phone sits recessed behind it. */
function DepthSeparationShadow({
  restRect,
  rollRad,
  opacity,
}: {
  restRect: { x: number; y: number; width: number; height: number };
  rollRad: number;
  opacity: number;
}) {
  const inset = Math.max(6, Math.round(restRect.width * 0.04));
  const width = Math.max(20, restRect.width - inset * 2);
  const height = Math.max(40, restRect.height - inset * 2);
  const radius = Math.round(width * 0.15);

  return (
    <div
      data-depth-shadow="true"
      aria-hidden
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}
    >
      <div
        style={{
          position: 'absolute',
          left: restRect.x + inset,
          top: restRect.y + inset,
          width,
          height,
          borderRadius: radius,
          transform: Math.abs(rollRad) > 1e-4 ? `rotate(${(-rollRad * 180) / Math.PI}deg)` : undefined,
          boxShadow: '0 24px 56px rgba(10, 14, 24, 0.22), 0 8px 20px rgba(10, 14, 24, 0.11)',
        }}
      />
    </div>
  );
}

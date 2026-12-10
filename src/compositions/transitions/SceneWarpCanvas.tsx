import { useEffect, useRef, type RefObject } from 'react';
import type { Rect } from '../../engine/schema';
import {
  MAX_OPTICAL_FOV_RAD,
  REFERENCE_HALF_DIAG_PX,
  STEREOGRAPHIC_BLEND,
  type OpticalShutterChord,
} from './lensWarp';

export interface SceneWarpCanvasProps {
  sourceContainerRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
  viewportHeight: number;
  plateRect: Rect;
  fillColor: string;
  chord: OpticalShutterChord;
  playing: boolean;
  frame: number;
  onReadyChange?: (ready: boolean) => void;
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uViewport;
uniform vec4 uPlateRect;
uniform vec2 uCoverScale;
uniform vec3 uFillLinear;
uniform vec2 uFocus;
uniform float uDirection;
uniform float uStartScale;
uniform float uEndScale;
uniform float uStartFovRad;
uniform float uEndFovRad;
uniform float uChromaticAbPx;

const float STEREO_BLEND = ${STEREOGRAPHIC_BLEND.toFixed(4)};
const float MAX_CLAMPED_FOV = ${(MAX_OPTICAL_FOV_RAD * 1.15).toFixed(6)};
const int TAPS = 16;

const float BAND_DISP[5] = float[5](1.0, 0.5, 0.0, -0.5, -1.0);
const vec3 BAND_W[5] = vec3[5](
  vec3(0.70, 0.00, 0.00),
  vec3(0.30, 0.35, 0.00),
  vec3(0.00, 0.40, 0.00),
  vec3(0.00, 0.25, 0.30),
  vec3(0.00, 0.00, 0.70)
);

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec2 mirrorUv(vec2 uv) {
  return 1.0 - abs(mod(uv, 2.0) - 1.0);
}

vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow(max((c + 0.055) / 1.055, vec3(0.0)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

vec2 opticalUv(vec2 uv, float scale, float fovRad, float halfDiag) {
  vec2 delta = uv - uFocus;
  float r = length(delta * uViewport) / halfDiag;
  float radialRatio = 1.0;
  if (fovRad > 1e-5 && r > 1e-6) {
    float k = tan(min(fovRad, MAX_CLAMPED_FOV) * 0.5);
    if (k > 1e-5) {
      float kr = k * r;
      float rIn = (1.0 - STEREO_BLEND) * (atan(kr) / k) + STEREO_BLEND * (2.0 * atan(0.5 * kr) / k);
      radialRatio = uDirection > 0.0 ? (rIn / r) : (r / rIn);
    }
  }
  return uFocus + delta * (radialRatio / max(scale, 1e-4));
}

vec3 sampleStageLinear(vec2 stageUv) {
  vec2 m = mirrorUv(stageUv);
  vec2 px = m * uViewport;
  vec2 pUv = (px - uPlateRect.xy) / uPlateRect.zw;
  if (pUv.x < 0.0 || pUv.x > 1.0 || pUv.y < 0.0 || pUv.y > 1.0) {
    return uFillLinear;
  }
  vec2 texUv = clamp((pUv - 0.5) * uCoverScale + 0.5, 0.0, 1.0);
  return srgbToLinear(texture(uTex, texUv).rgb);
}

void main() {
  float halfDiag = 0.5 * length(uViewport);
  vec2 uv0 = opticalUv(vUv, uStartScale, uStartFovRad, halfDiag);
  vec2 uv1 = opticalUv(vUv, uEndScale, uEndFovRad, halfDiag);
  vec2 delta = vUv - uFocus;
  float r = length(delta * uViewport) / halfDiag;
  float caFactor = uChromaticAbPx * (0.4 + 0.6 * r) / halfDiag;
  float jitter = ign(gl_FragCoord.xy);

  vec3 acc = vec3(0.0);
  vec3 wSum = vec3(0.0);
  bool useCa = uChromaticAbPx > 1e-4;

  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + jitter) / float(TAPS);
    vec2 baseUv = mix(uv0, uv1, t);
    if (useCa) {
      int b = i - (i / 5) * 5;
      vec2 caShift = delta * (BAND_DISP[b] * caFactor);
      vec3 s = sampleStageLinear(baseUv + caShift);
      vec3 w = BAND_W[b];
      acc += s * w;
      wSum += w;
    } else {
      acc += sampleStageLinear(baseUv);
      wSum += vec3(1.0);
    }
  }

  vec3 lin = acc / max(wSum, vec3(1e-6));
  fragColor = vec4(linearToSrgb(clamp(lin, 0.0, 1.0)), 1.0);
}
`;

function srgbByteToLinear(byte: number): number {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function parseHexToLinearRgb(cssColor: string): [number, number, number] {
  const m = cssColor.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return [1, 1, 1];
  const hex = m[1]!;
  const full = hex.length === 3 ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` : hex;
  return [
    srgbByteToLinear(parseInt(full.slice(0, 2), 16)),
    srgbByteToLinear(parseInt(full.slice(2, 4), 16)),
    srgbByteToLinear(parseInt(full.slice(4, 6), 16)),
  ];
}

interface GlResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  vao: WebGLVertexArrayObject;
  u: Record<string, WebGLUniformLocation | null>;
}

function createGlResources(canvas: HTMLCanvasElement): GlResources | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const texture = gl.createTexture();
  const vao = gl.createVertexArray();
  if (!texture || !vao) {
    if (texture) gl.deleteTexture(texture);
    if (vao) gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const names = [
    'uTex', 'uViewport', 'uPlateRect', 'uCoverScale', 'uFillLinear',
    'uFocus', 'uDirection', 'uStartScale', 'uEndScale', 'uStartFovRad', 'uEndFovRad', 'uChromaticAbPx',
  ];
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (const name of names) u[name] = gl.getUniformLocation(program, name);

  return { gl, program, texture, vao, u };
}

/**
 * Lightweight 60fps WebGL2 live preview canvas mounted ONLY during active `lens-warp` frames on ScenePlate.
 * Runs the exact same inverse-FOV Optics Compensation + 16-tap IGN radial zoom blur + 5-band spectral CA +
 * mirror-edge shader directly on the underlying `<video>`/`<img>` element, falling back to CSS scale if WebGL2 is absent.
 */
export function SceneWarpCanvas({
  sourceContainerRef,
  viewportWidth,
  viewportHeight,
  plateRect,
  fillColor,
  chord,
  playing,
  frame,
  onReadyChange,
}: SceneWarpCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resRef = useRef<GlResources | null>(null);
  const propsRef = useRef({ viewportWidth, viewportHeight, plateRect, fillColor, chord });
  propsRef.current = { viewportWidth, viewportHeight, plateRect, fillColor, chord };

  const drawRef = useRef<() => boolean>(() => false);
  drawRef.current = () => {
    const res = resRef.current;
    const canvas = canvasRef.current;
    const container = sourceContainerRef.current;
    if (!res || !canvas || !container) return false;

    const media = container.querySelector<HTMLVideoElement | HTMLImageElement>('video, img');
    if (!media) return false;

    let mediaW = 0;
    let mediaH = 0;
    if (media instanceof HTMLVideoElement) {
      if (media.readyState < 2 || media.videoWidth <= 0 || media.videoHeight <= 0) return false;
      mediaW = media.videoWidth;
      mediaH = media.videoHeight;
    } else {
      if (!media.complete || media.naturalWidth <= 0 || media.naturalHeight <= 0) return false;
      mediaW = media.naturalWidth;
      mediaH = media.naturalHeight;
    }

    const { viewportWidth: vw, viewportHeight: vh, plateRect: pr, fillColor: fc, chord: ch } = propsRef.current;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.5);
    const backingW = Math.max(1, Math.round(vw * dpr));
    const backingH = Math.max(1, Math.round(vh * dpr));
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const { gl, program, texture, vao, u } = res;
    gl.viewport(0, 0, backingW, backingH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media);
    } catch {
      return false;
    }

    const rectAspect = pr.width / Math.max(1, pr.height);
    const mediaAspect = mediaW / Math.max(1, mediaH);
    const coverX = mediaAspect > rectAspect ? rectAspect / mediaAspect : 1;
    const coverY = mediaAspect < rectAspect ? mediaAspect / rectAspect : 1;
    const fillLin = parseHexToLinearRgb(fc);
    const halfDiag = 0.5 * Math.hypot(vw, vh);
    const caScaled = ch.center.chromaticAbPx * (halfDiag / REFERENCE_HALF_DIAG_PX);

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform1i(u.uTex!, 0);
    gl.uniform2f(u.uViewport!, vw, vh);
    gl.uniform4f(u.uPlateRect!, pr.x, pr.y, Math.max(1, pr.width), Math.max(1, pr.height));
    gl.uniform2f(u.uCoverScale!, coverX, coverY);
    gl.uniform3f(u.uFillLinear!, fillLin[0], fillLin[1], fillLin[2]);
    gl.uniform2f(u.uFocus!, ch.center.focusX, ch.center.focusY);
    gl.uniform1f(u.uDirection!, ch.center.direction === 'in' ? 1 : -1);
    gl.uniform1f(u.uStartScale!, ch.start.scale);
    gl.uniform1f(u.uEndScale!, ch.end.scale);
    gl.uniform1f(u.uStartFovRad!, ch.start.fovRad);
    gl.uniform1f(u.uEndFovRad!, ch.end.fovRad);
    gl.uniform1f(u.uChromaticAbPx!, caScaled);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const res = createGlResources(canvas);
    resRef.current = res;
    if (!res) {
      onReadyChange?.(false);
      return;
    }

    const redraw = () => {
      const ok = drawRef.current();
      onReadyChange?.(ok);
    };
    redraw();

    const container = sourceContainerRef.current;
    const media = container?.querySelector<HTMLVideoElement | HTMLImageElement>('video, img');
    if (media instanceof HTMLVideoElement) {
      media.addEventListener('seeked', redraw);
      media.addEventListener('loadeddata', redraw);
      media.addEventListener('canplay', redraw);
    } else if (media instanceof HTMLImageElement) {
      media.addEventListener('load', redraw);
    }

    return () => {
      if (media instanceof HTMLVideoElement) {
        media.removeEventListener('seeked', redraw);
        media.removeEventListener('loadeddata', redraw);
        media.removeEventListener('canplay', redraw);
      } else if (media instanceof HTMLImageElement) {
        media.removeEventListener('load', redraw);
      }
      const { gl, program, texture, vao } = res;
      gl.deleteTexture(texture);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      resRef.current = null;
      onReadyChange?.(false);
    };
  }, [sourceContainerRef, onReadyChange]);

  useEffect(() => {
    const ok = drawRef.current();
    if (resRef.current) onReadyChange?.(ok);
  }, [
    frame,
    viewportWidth,
    viewportHeight,
    plateRect.x,
    plateRect.y,
    plateRect.width,
    plateRect.height,
    fillColor,
    chord.center.scale,
    chord.center.fovRad,
    chord.center.chromaticAbPx,
    chord.center.focusX,
    chord.center.focusY,
    chord.center.direction,
    chord.start.scale,
    chord.end.scale,
    onReadyChange,
  ]);

  useEffect(() => {
    if (!playing || !resRef.current) return;
    let raf = 0;
    const tick = () => {
      drawRef.current();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  return (
    <canvas
      ref={canvasRef}
      data-muse-scene-warp="webgl2"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: viewportWidth,
        height: viewportHeight,
        pointerEvents: 'none',
      }}
    />
  );
}

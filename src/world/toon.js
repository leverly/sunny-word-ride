import * as THREE from 'three';

export const LANE_X = [-3.3, 0, 3.3];
export const ROAD_WIDTH = 10.6;
export const LANE_COLORS = [0xff595e, 0xffb703, 0x38b6ff];
export const LANE_HEX = ['#ff595e', '#ffb703', '#38b6ff'];

// 3-step cartoon gradient ramp for crisp Pixar/Nintendo-like cel shading
let _rampTex = null;
export function getToonRamp() {
  if (_rampTex) return _rampTex;
  const data = new Uint8Array([
    135, 135, 145, 255,
    210, 210, 215, 255,
    255, 255, 255, 255,
  ]);
  _rampTex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  _rampTex.minFilter = THREE.NearestFilter;
  _rampTex.magFilter = THREE.NearestFilter;
  _rampTex.generateMipmaps = false;
  _rampTex.needsUpdate = true;
  return _rampTex;
}

export function toonMat(color, opts = {}) {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonRamp(),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    vertexColors: opts.vertexColors ?? false,
  });
}

export function glossMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.25,
    metalness: opts.metalness ?? 0.15,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

export function rrPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function makeCanvasTexture(w, h, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Track gentle visual curve (creates an exciting fairy-tale road illusion)
export function getCurveOffset(z, curveX, curveY) {
  const d = Math.max(0, -z);
  const f = (d * d) * 0.00055;
  return {
    x: f * curveX,
    y: f * curveY,
  };
}

export function damp(a, b, lambda, dt) {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

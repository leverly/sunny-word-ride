import * as THREE from 'three';

// 4 车道：每道 1 个选项，车道中心间距 2.9
export const LANE_COUNT = 4;
export const LANE_X = [-4.35, -1.45, 1.45, 4.35];
export const LANE_SPACING = 2.9;
export const ROAD_WIDTH = 12.4;
export const LANE_COLORS = [0xff595e, 0xffb703, 0x2ec46a, 0x38b6ff];
export const LANE_HEX = ['#ff595e', '#ffb703', '#2ec46a', '#38b6ff'];
// 车道形状：与底部选项按钮的角标一致，色觉障碍下也能区分是哪条道
export const LANE_MARKS = ['●', '▲', '■', '★'];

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

// ── 蜿蜒赛道中心线：骑手跟着弯道走 ────────────────────────────
//
// 上一版把路面偏移锚死在骑手脚下（x(0)=0、斜率=0），于是骑手永远直行，
// 弯道只是「路在左右滑」，看起来像骑手被钉在屏幕中间。
//
// 现在中心线是一条按「绝对里程 s」定义的路径 X(s)：玩家在 s = travel，
// 前方 d 米处的偏移 = X(travel+d) - X(travel)。玩家脚下的切线就是弯道的
// 切线，所以骑手、镜头都跟着弯道转 —— 真正的「跟着路面走」。
//
// 但答题停靠区必须是直线：停到栏前换道时，四块栏板要压在本车道上。
// 所以前 CURVE_STRAIGHT 米用玩家脚下的切线直线延伸，再用 CURVE_BLEND 米
// 平滑过渡到真实路径；停靠线 -9.5/-10.6 都落在这段直线里，
// 栏板与骑手、车道线严格对齐（数学上是精确的，见 world.js 的镜头）。
const CURVE_STRAIGHT = 14;
const CURVE_BLEND = 18;
const CURVE_CAP = 11;         // 相对偏移软上限（tanh 削顶）
// 弯道节奏：只保留三条「长波长」正弦，最陡的切线角约 8°。
//
// 上一版还有 60/42 米两条短波，三者叠加时切线角能到 23°，在 16–19 m/s
// 下每秒都要左右甩一次 —— 骑手和镜头跟着转，看起来像路面在抽搐。
// 现在把短波删掉、长波也放缓：一条 240 米的大弯慢慢拐过去，偶尔补一点
// 摆动，仍然是「顺着路走」，但不再是连续 S 弯。
const CURVE_WAVES = [
  { len: 240, amp: 2.6, phase: 0.6 },
  { len: 150, amp: 1.1, phase: 2.2 },
  { len: 88, amp: 0.3, phase: 4.3 },
];
// 纵向起伏（上坡/下坡）：比横向弯小得多，避免栏板和路肩脱节
const CURVE_LIFT = [
  { len: 132, amp: 0.55, phase: 1.3 },
  { len: 74, amp: 0.22, phase: 3.7 },
];

const TAU = Math.PI * 2;

function smoothstep01(t) {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
}

/** 绝对路径的横向中心（s = 累计里程） */
function centerX(s) {
  let v = 0;
  for (const w of CURVE_WAVES) v += w.amp * Math.sin((TAU / w.len) * s + w.phase);
  return v;
}

/** 绝对路径横向中心对 s 的导数（= 切线斜率） */
function centerXd(s) {
  let v = 0;
  for (const w of CURVE_WAVES) v += w.amp * (TAU / w.len) * Math.cos((TAU / w.len) * s + w.phase);
  return v;
}

function centerY(s) {
  let v = 0;
  for (const w of CURVE_LIFT) v += w.amp * Math.sin((TAU / w.len) * s + w.phase);
  return v;
}

/**
 * 采样路面中心线（相对玩家脚下）。
 *
 * @param {number} z       世界 z（负数 = 前方，正数 = 身后，可延伸）
 * @param {number} travel  玩家在绝对路径上的里程 s
 * @returns {{x:number, y:number, yaw:number, nx:number, nz:number}}
 *          x/y 是相对玩家脚下中心线的偏移；yaw 是切线角；
 *          (nx,nz) 是横向单位向量（把侧向距离换算成世界 x/z）。
 */
export function getCurveOffset(z, travel = 0) {
  // d 可以为负（身后的路面 = 切线向后延伸），这样路面前后无缝
  const d = -z;
  const s = travel + d;
  const slope0 = centerXd(travel);          // 玩家脚下的切线
  const line = slope0 * d;                  // 停靠区的直线延伸
  const abs = centerX(s) - centerX(travel); // 真实路径的偏移
  const t = (d - CURVE_STRAIGHT) / CURVE_BLEND;
  const w = smoothstep01(t);
  const wp = t <= 0 || t >= 1 ? 0 : (6 * t * (1 - t)) / CURVE_BLEND;

  const rawX = line + (abs - line) * w;
  const rawDx = slope0 + (centerXd(s) - slope0) * w + (abs - line) * wp;
  // 软削顶：几条正弦偶尔同相叠加时，别让远处路面甩出视野
  const th = Math.tanh(rawX / CURVE_CAP);
  const x = CURVE_CAP * th;
  const dx = rawDx * (1 - th * th);

  const y = centerY(s) - centerY(travel);

  const yaw = -Math.atan(dx);
  return {
    x,
    y,
    yaw,
    nx: Math.cos(yaw),
    nz: -Math.sin(yaw),
  };
}

export function damp(a, b, lambda, dt) {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

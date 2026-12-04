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

// ── 蜿蜒赛道中心线 ────────────────────────────────────────────
//
// 之前路面是一块块矩形沿 Z 轴平移，偏移量 = d² * 0.00055 * ±1.15，
// 在 100 米外才偏 5.8 个单位、而且整块平移不旋转 —— 看起来就是一条直路
// 稍微扭了一下。现在改成真正的蜿蜒中心线：
//
//   x(d) = ramp(u) * Σ Ai · [cos(ai) - cos(ai + ki·u)]
//
// u = d - CURVE_ANCHOR 是「停靠线再往前」的距离。ramp 是 24 米长的
// smoothstep，保证 u ≤ 0 时路面完全笔直 —— 这是玩法硬约束：
// 停到栏前换道时，四块栏板必须压在本车道上。四条不同波长的正弦叠加
// （160 / 92 / 58 / 40 米）既给大甩弯也给近处的小 S 弯；ai 里带 travel
// （骑行距离），所以弯道会像真实道路一样朝玩家流过来，不会在 235 米
// 循环里复读。振幅再经过 tanh 软削顶，避免同相时甩出画面。
//
// 同时提供切线角 yaw，路面带/车道线/路灯都按这个角度旋转，
// 不再出现「一块块平移的台阶」。
const CURVE_ANCHOR = 11;      // 停靠线 -9.5/-10.6 都在这条线以内 → 笔直
const CURVE_RAMP = 24;
const CURVE_CAP = 9.5;        // 侧向偏移软上限（tanh 削顶），避免几条波叠出大甩弯
const CURVE_WAVES = [
  { len: 160, amp: 3.8, phase: 0.6 },
  { len: 92, amp: 2.2, phase: 2.2 },
  { len: 58, amp: 1.7, phase: 4.3 },
  { len: 40, amp: 1.0, phase: 1.1 },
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

/**
 * 采样路面中心线。
 *
 * @param {number} z       世界 z（负数 = 前方）
 * @param {number} travel  累计骑行距离（相位），决定弯道走到哪一段
 * @returns {{x:number, y:number, yaw:number, nx:number, nz:number}}
 *          x/y 是相对玩家脚下中心线的偏移；yaw 是切线角；
 *          (nx,nz) 是横向单位向量（把侧向距离换算成世界 x/z）。
 */
export function getCurveOffset(z, travel = 0) {
  const d = Math.max(0, -z);
  const u = Math.max(0, d - CURVE_ANCHOR);
  const t = Math.min(1, u / CURVE_RAMP);
  const ramp = smoothstep01(t);
  const rampSlope = t >= 1 || t <= 0 ? 0 : (6 * t * (1 - t)) / CURVE_RAMP;

  let sum = 0;
  let sumSlope = 0;   // Σ 对 u 的导数
  for (const w of CURVE_WAVES) {
    const k = TAU / w.len;
    const a = k * travel + w.phase;
    const b = a + k * u;
    sum += w.amp * (Math.cos(a) - Math.cos(b));
    sumSlope += w.amp * k * Math.sin(b);
  }
  const rawX = ramp * sum;
  const rawDx = rampSlope * sum + ramp * sumSlope;
  // 软削顶：几条正弦偶尔同相叠加时，别让路面甩出视野
  const th = Math.tanh(rawX / CURVE_CAP);
  const x = CURVE_CAP * th;
  const dx = rawDx * (1 - th * th);

  let y = 0;
  for (const w of CURVE_LIFT) {
    const k = TAU / w.len;
    const a = k * travel + w.phase;
    const b = a + k * u;
    y += w.amp * (Math.cos(a) - Math.cos(b));
  }
  y = ramp * y;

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

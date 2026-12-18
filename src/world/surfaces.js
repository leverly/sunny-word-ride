import * as THREE from 'three';

// 程序化凹凸贴图（无色数据，不能标 sRGB）：织物细纹与兽毛短绒。
const _bumpCache = new Map();
function cachedBump(key, size, drawFn, repeat = 3) {
  if (_bumpCache.has(key)) return _bumpCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  _bumpCache.set(key, tex);
  return tex;
}
export function getWeaveBumpTex() {
  return cachedBump('weave_v1', 64, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      ctx.fillRect(0, y, w, 1.5);
    }
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.fillRect(x, 0, 1.5, h);
    }
  }, 3);
}
export function getFurBumpTex() {
  return cachedBump('fur_v1', 128, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 4 + rnd() * 7;
      ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 3, y + len);
      ctx.stroke();
    }
  }, 3);
}

// 发束沿放样网格的 V 轴生长。细丝首尾同相，弯曲处没有横向接缝。
export function getStrandBumpTex() {
  return cachedBump('strand', 128, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 84; i++) {
      ctx.strokeStyle = i % 3 ? '#ffffff44' : '#10060066';
      ctx.lineWidth = 0.7 + 0.5 * Math.cos(i * 2.4);
      ctx.beginPath();
      for (let y = 0; y <= h; y += 4) {
        const x = (i + 0.5) * w / 84 + 1.8 * Math.sin(y / h * Math.PI * 2 + i * 0.15);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, 1);
}

// 拉丝方向绕头盔横向延伸，灰度用于粗糙度，不改变金属底色。
export function getBrushedMetalTex() {
  return cachedBump('brushed', 256, (ctx, w, h) => {
    for (let y = 0; y < h; y++) {
      const level = Math.round(195 + 34 * Math.sin(y * 63.87) + 20 * Math.cos(y * 37.2));
      ctx.fillStyle = `rgb(${level},${level},${level})`;
      ctx.fillRect(0, y, w, 1);
    }
  }, 1);
}

// ── 程序化摄影棚环境反射贴图（IBL）─────────────────────────────
//
// 高金属度材质（奥特曼银甲、镀铬护目镜、眼眸、宝石）没有环境反射时会因为
// 缺少环境辐照而掉成深灰。这里画一张等距柱状投影的「摄影棚」：
// 上冷下暖的天空/地面渐变 + 两块柔光箱 + 地面暖色反弹。three 会在每个
// 渲染器（赛道 / 商店缩略图）里各自缓存一次 PMREM，互不干扰。
let _studioEnvMap = null;
export function getStudioEnvMap() {
  if (_studioEnvMap) return _studioEnvMap;
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#d6ecff');
  sky.addColorStop(0.34, '#f3f9ff');
  sky.addColorStop(0.5, '#fff4dc');
  // 地面用暖灰而不是绿色：草地绿反射到银甲/金发上会发青发绿
  sky.addColorStop(0.54, '#b8ae9a');
  sky.addColorStop(1.0, '#6b655c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 柔光箱：左前上方主光、右前方补光、地平线一条暖色轮廓光
  const softbox = (cx, cy, rx, ry, stops) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    stops.forEach(([t, c]) => g.addColorStop(t, c));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  softbox(w * 0.26, h * 0.24, w * 0.17, h * 0.20, [
    [0, 'rgba(255,255,255,0.98)'],
    [0.45, 'rgba(255,252,240,0.55)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  softbox(w * 0.74, h * 0.30, w * 0.12, h * 0.15, [
    [0, 'rgba(235,246,255,0.82)'],
    [0.5, 'rgba(220,240,255,0.34)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  softbox(w * 0.5, h * 0.50, w * 0.55, h * 0.055, [
    [0, 'rgba(255,236,200,0.55)'],
    [1, 'rgba(255,236,200,0)'],
  ]);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  _studioEnvMap = tex;
  return tex;
}

// 只给近景模型加反射，不改变远景和答题牌的亮度。
export function studioMat(color, opts = {}) {
  const { envMap = getStudioEnvMap(), ...material } = opts;
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.04,
    envMap: envMap === false ? null : envMap,
    envMapIntensity: 0.55,
    bumpScale: 0.012,
    ...material,
  });
}

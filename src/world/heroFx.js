import * as THREE from 'three';
import { makeCanvasTexture } from './toon.js';

/**
 * 明星骑手的「绝招」视觉素材库。
 *
 * 这里只做三件事：
 *   1. 共享粒子几何（闪电 / 香蕉 / 木屑 / 花瓣 / 蛛丝 / 冰晶），按形状缓存，
 *      每帧生成粒子时不再 new Geometry；
 *   2. 骑手身上的常驻气场（价格越高光点越多、还有光环），首页也看得到；
 *   3. 八套答对动作的手臂/头部角度表，交给 RiderRig 去插值。
 *
 * 绝招只卖排面，不卖数值：这里没有任何速度、星星、容错参数。
 */

const geoCache = new Map();

// 柔光贴图：所有发光粒子 / 冲击光晕 / 地面光环共用一张 128² 径向渐变，
// 加色混合后就是「能量感」，比单纯一个彩色多边形亮一个档次。
let glowTexture = null;
export function getGlowTexture() {
  if (glowTexture) return glowTexture;
  glowTexture = makeCanvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  return glowTexture;
}

function makeBoltGeometry() {
  // 2D 闪电剪影：外轮廓 + 内侧折角，挤出成薄片。相机在骑手背后，
  // 薄片双面渲染，转到任何角度都能看到一道亮黄色的折线。
  const s = new THREE.Shape();
  s.moveTo(-0.10, 0.52);
  s.lineTo(0.14, 0.52);
  s.lineTo(0.01, 0.06);
  s.lineTo(0.17, 0.06);
  s.lineTo(-0.14, -0.52);
  s.lineTo(-0.02, -0.06);
  s.lineTo(-0.17, -0.06);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

/**
 * 绝招粒子的共享几何。调用方只读，不要改 scale/rotation。
 * 所有形状都做了 center()，让粒子围绕自身中心旋转，不会甩出去。
 */
export function getFxGeometry(shape = 'spark') {
  if (geoCache.has(shape)) return geoCache.get(shape);
  let g;
  switch (shape) {
    case 'bolt':
      g = makeBoltGeometry();
      break;
    case 'banana':
      // 一段圆环弧 = 弯月香蕉；center() 之后弧心在粒子中心
      g = new THREE.TorusGeometry(0.21, 0.055, 6, 10, Math.PI * 0.92);
      break;
    case 'chip':
      g = new THREE.BoxGeometry(0.24, 0.05, 0.13);
      break;
    case 'petal':
      g = new THREE.CircleGeometry(0.125, 7);
      break;
    case 'web':
      g = new THREE.BoxGeometry(0.022, 0.022, 0.9);
      break;
    case 'streak':
      // 屏幕平面里拉长的能量划痕：比小方块更有「速度感」
      g = new THREE.BoxGeometry(0.5, 0.018, 0.016);
      break;
    case 'ice':
      g = new THREE.OctahedronGeometry(0.09, 0);
      g.scale(0.68, 1.7, 0.68);
      break;
    case 'ring':
      g = new THREE.RingGeometry(0.92, 1.0, 40);
      break;
    case 'beam':
      // 从原点沿 -Z 伸出的光柱：先把圆柱底面对齐原点，再转到 -Z
      g = new THREE.CylinderGeometry(0.13, 0.055, 1, 10, 1, true);
      g.translate(0, 0.5, 0);
      g.rotateX(-Math.PI / 2);
      break;
    case 'spark':
    default:
      g = new THREE.OctahedronGeometry(0.09, 0);
      break;
  }
  // beam 的起点必须留在原点，不能居中
  if (shape !== 'beam' && g.center) g.center();
  if (g.computeBoundingSphere) g.computeBoundingSphere();
  g.userData.sharedFx = true;
  geoCache.set(shape, g);
  return g;
}

/** 平片形状需要双面，否则从背后看会消失 */
export function needsDoubleSide(shape) {
  return shape === 'bolt' || shape === 'petal' || shape === 'ring' || shape === 'streak';
}

export function getGlowGeometry() {
  if (geoCache.has('glow')) return geoCache.get('glow');
  // 一个永远朝向镜头的方块，贴柔光贴图 → 头脑上的「光球」，加色混合后很亮
  const g = new THREE.PlaneGeometry(1, 1);
  g.userData.sharedFx = true;
  geoCache.set('glow', g);
  return g;
}

/** 能量翼/光雾用的细长柔光贴图：中间亮、边缘拉丝 */
let wispTexture = null;
export function getWispTexture() {
  if (wispTexture) return wispTexture;
  wispTexture = makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.5);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.5, h * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  return wispTexture;
}

export function getRingGeometry() {
  return getFxGeometry('ring');
}

/** 星级 → 常驻光点数（1 星 1 颗，5 星 6 颗 + 光环） */
function idleCount(tier) {
  return [1, 2, 3, 4, 6][Math.max(0, Math.min(4, (tier || 1) - 1))];
}

function idleMeta(idle, tier) {
  // 每个角色的常驻气场在「头部周围」之外再加一个小标志物。
  // 全部贴着骑手中轴，镜头从背后看不会被身体完全挡住。
  const base = { color: 0xffffff, y: 1.0, x: 0, z: 0, r: 0.42, scale: 1, shape: 'spark' };
  switch (idle) {
    case 'tail':
      return [
        { ...base, color: 0x68b845, x: 0.05, z: 0.42, y: 0.62, r: 0.28, scale: 0.9 },
        { ...base, color: 0xffd166, x: 0.12, z: 0.5, y: 0.42, r: 0.2, scale: 0.7 },
      ];
    case 'goggle':
      return [{ ...base, color: 0xffffff, x: 0.26, z: -0.06, y: 0.94, r: 0.16, scale: 1.15 }];
    case 'hat':
      return [{ ...base, color: 0xffd166, x: 0.0, z: 0.06, y: 1.32, r: 0.12, scale: 1.0 }];
    case 'crown':
      return [{ ...base, color: 0xffd43b, x: 0.0, z: 0.02, y: 1.36, r: 0.1, scale: 1.2 }];
    case 'timer':
      return [{ ...base, color: 0x2ec5ff, x: 0.0, z: 0.16, y: 0.86, r: 0.14, scale: 1.1 }];
    case 'snow':
      return [
        { ...base, shape: 'ice', color: 0x9ce2ff, x: 0.0, z: 0.02, y: 1.28, r: 0.3, scale: 0.85 },
        { ...base, shape: 'ice', color: 0xffffff, x: 0.0, z: 0.02, y: 1.28, r: 0.36, scale: 0.6 },
      ];
    case 'web':
      return [{ ...base, color: 0xffffff, x: 0.16, z: 0.14, y: 1.0, r: 0.26, scale: 0.8 }];
    case 'spark':
    default:
      return [
        { ...base, color: 0xffe94d, x: 0.24, z: 0.0, y: 1.06, r: 0.16, scale: 0.9 },
        { ...base, color: 0xfff8b5, x: -0.24, z: 0.0, y: 1.06, r: 0.16, scale: 0.8 },
      ];
  }
}

/**
 * 构建骑手身上那圈常驻气场。
 * 初始 visible=false：商店缩略图只渲染一帧、不调用 update，
 * 因此缩略图不会被光点污染。
 *
 * 价格越高，气场越「实」：
 *   1★ 只有几颗光点 → 2★ 加地面微光 + 2 条飘带 →
 *   3★ 加肩部光雾 → 4★ 加头顶光环 + 4 条飘带 →
 *   5★ 加一对能量翼 + 第二道竖环。
 * 这不是数值，是「一眼看出谁贵」的视觉资产。
 */
export function buildHeroFlair(cfg) {
  if (!cfg) return null;
  const tier = cfg.tier || 1;
  const group = new THREE.Group();
  group.visible = false;

  const palette = cfg.palette || [0xffffff];
  const glowTex = getGlowTexture();
  const sparkles = [];
  const n = idleCount(tier);

  // 每一颗「星火」= 一颗发光精灵（永远朝向镜头）+ 一片实体亮片，
  // 两层叠在一起才有「光点在发光」的层次，而不是彩色纸屑。
  for (let i = 0; i < n; i++) {
    const color = palette[i % palette.length];
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    const s = 0.42 + (tier >= 4 ? 0.06 : 0) + (i % 2) * 0.04;
    glow.scale.set(s, s, 1);
    group.add(glow);

    const shard = new THREE.Mesh(
      getFxGeometry('spark'),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    shard.scale.setScalar(s * 0.32);
    group.add(shard);

    sparkles.push({
      glow,
      shard,
      base: s,
      phase: (i / n) * Math.PI * 2 + i * 0.7,
      rx: 0.4 + (i % 3) * 0.06,
      rz: 0.34 + (i % 2) * 0.08,
      y: 0.94 + (i % 3) * 0.09,
      speed: 0.55 + tier * 0.12 + (i % 2) * 0.08,
    });
  }

  // 4 星起有淡光环；5 星再加一圈竖直光环。
  let halo = null;
  let halo2 = null;
  if (tier >= 4) {
    halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.012, 5, 36),
      new THREE.MeshBasicMaterial({
        color: cfg.accent,
        transparent: true,
        opacity: tier >= 5 ? 0.42 : 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    halo.position.y = 0.9;
    halo.rotation.x = Math.PI / 2;
    group.add(halo);
  }
  if (tier >= 5) {
    halo2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.01, 5, 30),
      new THREE.MeshBasicMaterial({
        color: cfg.palette?.[1] ?? cfg.accent,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    halo2.position.y = 1.0;
    halo2.rotation.y = Math.PI / 2;
    group.add(halo2);
  }

  // 飘带 / 光雾：2 星起 2 条，3 星起 3 条，4 星起 4 条，5 星 5 条。
  // 用柔光精灵拉成细长条，绕头部慢慢飘 —— 这是「高级角色」最直观的信号。
  const wisps = [];
  const wispCount = tier >= 5 ? 5 : tier >= 4 ? 4 : tier >= 3 ? 3 : tier >= 2 ? 2 : 0;
  const wispTex = getWispTexture();
  for (let i = 0; i < wispCount; i++) {
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: wispTex,
      color: palette[i % palette.length],
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    spr.scale.set(1.0, 0.28, 1);
    group.add(spr);
    wisps.push({
      spr,
      phase: (i / wispCount) * Math.PI * 2,
      y: 0.55 + (i % 3) * 0.22,
      r: 0.5 + (i % 2) * 0.1,
      speed: 0.25 + tier * 0.05,
    });
  }

  // 5 星：一对能量翼，从肩胛往后张开，轻轻扇动。
  let wings = null;
  if (tier >= 5) {
    wings = new THREE.Group();
    wings.position.set(0, 0.72, 0.16);
    group.add(wings);
    [-1, 1].forEach((side) => {
      const wing = new THREE.Sprite(new THREE.SpriteMaterial({
        map: wispTex,
        color: cfg.accent,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }));
      wing.position.set(side * 0.42, 0.02, 0.1);
      wing.scale.set(1.1, 0.5, 1);
      wing.material.rotation = side * -0.5;
      wings.add(wing);
    });
  }

  // 角色标志物：尾巴星火 / 护目镜反光 / 光头高光 / 皇冠光 / 计时器 / 雪花 / 蛛丝光
  const ambient = [];
  for (const item of idleMeta(cfg.idle, tier)) {
    const geo = getFxGeometry(item.shape);
    const mat = new THREE.MeshBasicMaterial({
      color: item.color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: needsDoubleSide(item.shape) ? THREE.DoubleSide : THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(item.x, item.y, item.z);
    mesh.scale.setScalar(item.scale);
    group.add(mesh);
    ambient.push({ mesh, item, phase: ambient.length * 1.7 });

    // 标志物外面再罩一层柔光，让它像在「发光」而不是贴上去的色块
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: item.color,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    glow.position.copy(mesh.position);
    glow.scale.setScalar(item.scale * 2.1);
    group.add(glow);
    ambient[ambient.length - 1].glow = glow;
  }

  return { group, sparkles, halo, halo2, ambient, wisps, wings, tier, cfg, pulse: 0 };
}

/**
 * 每帧更新常驻气场。reduced-motion 下保持静止（只显示，不绕圈）。
 */
export function updateHeroFlair(flair, dt, time, opts = {}) {
  if (!flair) return;
  const { reduced = false, fever = false } = opts;
  flair.pulse = Math.max(0, flair.pulse - dt * 2.2);
  const pulse = flair.pulse;
  flair.group.visible = true;

  for (const sp of flair.sparkles) {
    // 减弱动效模式下固定在各自的起始相位
    const a = sp.phase + (reduced ? 0 : time * sp.speed);
    const px = Math.cos(a) * sp.rx;
    const py = sp.y + (reduced ? 0 : Math.sin(a * 2.1) * 0.05);
    const pz = Math.sin(a) * sp.rz + 0.06;
    sp.glow.position.set(px, py, pz);
    sp.shard.position.set(px, py, pz);
    const sc = sp.base
      * (1 + (fever ? 0.14 : 0) + pulse * 0.75);
    // 光晕只比亮片大 2 倍左右。之前乘了 1.9 再乘 1.9，
    // 6 颗叠在一起就是直径 2.7 个世界单位的白球（整个角色被吃掉）。
    const gs = sc * (1.05 + pulse * .65);
    sp.glow.scale.set(gs, gs, 1);
    sp.shard.scale.setScalar(sc * (.20 + pulse*.12));
    sp.glow.material.opacity = .115 + (reduced ? 0 : Math.sin(a * 3.2) * .045) + pulse * .24;
    sp.shard.material.opacity = 0.7 + pulse * 0.3;
  }

  for (const w of flair.wisps) {
    const a = w.phase + (reduced ? 0 : time * w.speed);
    w.spr.position.set(
      Math.cos(a) * w.r,
      w.y + (reduced ? 0 : Math.sin(a * 1.6) * 0.12),
      Math.sin(a) * 0.24 + 0.08,
    );
    // 飘带朝向沿切线转：像绕着身体流动的光
    w.spr.material.rotation = (reduced ? 0 : time * 0.35 + a) * 0.9;
    w.spr.material.opacity = 0.22 + (reduced ? 0 : Math.sin(a * 2.4) * 0.1) + pulse * 0.25;
  }

  if (flair.wings) {
    const flap = reduced ? 0.6 : 0.72 + Math.sin(time * 2.4) * 0.16 + pulse * 0.2;
    flair.wings.children.forEach((w, i) => {
      w.scale.set(1.15 * flap, 0.5 * flap, 1);
      w.material.opacity = 0.2 + (reduced ? 0 : Math.sin(time * 3.1 + i) * 0.06) + pulse * 0.2;
    });
    flair.wings.rotation.z = (reduced ? 0 : Math.sin(time * 1.1) * 0.06);
  }

  if (flair.halo) {
    if (!reduced) flair.halo.rotation.z += dt * 0.5;
    flair.halo.material.opacity = (flair.tier >= 5 ? 0.4 : 0.22) + pulse * 0.25;
  }
  if (flair.halo2) {
    if (!reduced) flair.halo2.rotation.x += dt * 0.7;
    flair.halo2.material.opacity = 0.3 + pulse * 0.3;
  }

  for (const amb of flair.ambient) {
    const it = amb.item;
    const bob = reduced ? 0 : Math.sin(time * 3.4 + amb.phase) * 0.035;
    amb.mesh.position.set(it.x, it.y + bob, it.z);
    const s = it.scale * (1 + (reduced ? 0 : Math.sin(time * 4.2 + amb.phase) * 0.08) + pulse * 0.4);
    amb.mesh.scale.setScalar(s);
    amb.mesh.material.opacity = 0.75 + pulse * 0.25;
    if (amb.glow) {
      amb.glow.position.copy(amb.mesh.position);
      amb.glow.scale.setScalar(it.scale * 2.1 * (1 + pulse * 0.5));
      amb.glow.material.opacity = 0.3 + pulse * 0.35;
    }
  }
}

/**
 * 八套答对动作。
 * 数值是「手臂绕 X 抬起多少 / 绕 Z 张开多少」和头部倾角；
 * RiderRig.update 用 damp 追这些目标，动作不会一帧跳过去。
 * hop 只在首页展示或引擎已经触发欢呼时使用，不在这里改物理。
 */
export const ULT_POSES = {
  cheer: { armLX: -1.85, armRX: -1.85, armLZ: 0.16, armRZ: -0.16, headZ: 0.14, headY: 0.2, wave: 0.22 },
  oneUp: { armLX: -1.95, armRX: 0.06, armLZ: 0.2, armRZ: -0.05, headZ: 0.26, headY: 0.34, wave: 0.12 },
  toss: { armLX: -1.35, armRX: -1.35, armLZ: 0.4, armRZ: -0.4, headZ: -0.12, headY: 0, wave: 0.3 },
  chop: { armLX: 0.04, armRX: -2.1, armLZ: -0.1, armRZ: 0.12, headZ: 0.2, headY: -0.24, wave: 0.08 },
  curtsy: { armLX: -0.14, armRX: -0.14, armLZ: 0.3, armRZ: -0.3, headZ: 0.06, headY: 0.4, wave: 0.05 },
  web: { armLX: -1.02, armRX: -1.02, armLZ: -0.42, armRZ: 0.42, headZ: 0, headY: 0, wave: 0.1 },
  cross: { armLX: -1.24, armRX: -1.24, armLZ: 0.86, armRZ: -0.86, headZ: 0, headY: 0, wave: 0.06 },
  sweep: { armLX: -0.55, armRX: -0.55, armLZ: 0.92, armRZ: -0.92, headZ: -0.1, headY: 0, wave: 0.16 },
};

export function getUltPose(name) {
  return ULT_POSES[name] || ULT_POSES.cheer;
}

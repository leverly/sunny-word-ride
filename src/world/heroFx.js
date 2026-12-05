import * as THREE from 'three';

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
  geoCache.set(shape, g);
  return g;
}

/** 平片形状需要双面，否则从背后看会消失 */
export function needsDoubleSide(shape) {
  return shape === 'bolt' || shape === 'petal' || shape === 'ring';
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
 */
export function buildHeroFlair(cfg) {
  if (!cfg) return null;
  const tier = cfg.tier || 1;
  const group = new THREE.Group();
  group.visible = false;

  const palette = cfg.palette || [0xffffff];
  const sparkGeo = getFxGeometry('spark');
  const sparkles = [];
  const n = idleCount(tier);
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: palette[i % palette.length],
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    const s = 0.34 + (tier >= 4 ? 0.1 : 0) + (i % 2) * 0.06;
    mesh.scale.setScalar(s);
    group.add(mesh);
    sparkles.push({
      mesh,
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
    const haloGeo = new THREE.TorusGeometry(0.52, 0.012, 5, 36);
    halo = new THREE.Mesh(
      haloGeo,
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
    const haloGeo2 = new THREE.TorusGeometry(0.36, 0.01, 5, 30);
    halo2 = new THREE.Mesh(
      haloGeo2,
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
  }

  return { group, sparkles, halo, halo2, ambient, tier, cfg, pulse: 0 };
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
    sp.mesh.position.set(
      Math.cos(a) * sp.rx,
      sp.y + (reduced ? 0 : Math.sin(a * 2.1) * 0.05),
      Math.sin(a) * sp.rz + 0.06,
    );
    const sc = sp.base
      * (1 + (fever ? 0.14 : 0) + pulse * 0.75);
    sp.mesh.scale.setScalar(sc);
    sp.mesh.material.opacity = 0.62 + (reduced ? 0 : Math.sin(a * 3.2) * 0.18) + pulse * 0.2;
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

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMat, makeCanvasTexture } from './toon.js';

// ── PK 对手：悬浮摩托机器人 ──
//
// 为什么不用 RiderRig：一局要同时出现 4 个对手，RiderRig 每个有上百个网格，
// 四个就是几百个 draw call，手机上会明显掉帧。机器人本来就是「机器人」，
// 用低面数悬浮摩托反而比套用明星骑手更贴题，也解释了它们为什么能贴着
// 玩家的题板掠过而不产生碰撞。
//
// 设计目标（2026-12 重做）：
//   · 玩家在绝大多数时间只看到对手的背面 —— 所以重点做尾翼、喷口、背包灯、
//     车尾号码牌，而不是正面。
//   · 四个对手一眼能分清：车体、尾翼、头盔、喷口都按 style 变体。
//   · 静态零件按材质合并成 3–5 个网格，动画零件（喷焰/悬浮环/信标）单独保留；
//     每台约 20 个网格，四台同时可见也不会压垮手机。
//   · 全部关闭投影（低面数模型不值得开）。

const V3 = THREE.Vector3;

// ── 几何小工具：全部先把变换烘进几何，再按材质合并 ──

function pushGeo(parts, geo, mat) {
  parts.push({ geo, mat });
}

function xform(geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new THREE.Matrix4().compose(
    new V3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')),
    new V3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

function box(parts, mat, w, h, d, t) {
  pushGeo(parts, xform(new THREE.BoxGeometry(w, h, d), t), mat);
}

function cyl(parts, mat, rTop, rBot, h, seg, t) {
  pushGeo(parts, xform(new THREE.CylinderGeometry(rTop, rBot, h, seg), t), mat);
}

function sphere(parts, mat, r, ws, hs, t) {
  pushGeo(parts, xform(new THREE.SphereGeometry(r, ws, hs), t), mat);
}

function capsule(parts, mat, r, len, capSeg, radSeg, t) {
  pushGeo(parts, xform(new THREE.CapsuleGeometry(r, len, capSeg, radSeg), t), mat);
}

function cone(parts, mat, r, h, seg, t) {
  pushGeo(parts, xform(new THREE.ConeGeometry(r, h, seg), t), mat);
}

function torus(parts, mat, r, tube, radSeg, tubeSeg, t) {
  pushGeo(parts, xform(new THREE.TorusGeometry(r, tube, radSeg, tubeSeg), t), mat);
}

function tubeBetween(parts, mat, a, b, r, seg = 7) {
  const p1 = new V3(...a);
  const dir = new V3(...b).sub(p1);
  const geo = new THREE.CylinderGeometry(r, r, dir.length(), seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.clone().normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(
    p1.clone().addScaledVector(dir, 0.5),
    q,
    new V3(1, 1, 1),
  ));
  pushGeo(parts, geo, mat);
}

/** 把同一材质的静态几何合并成一个网格；失败时退回逐个网格（不影响正确性） */
function buildMerged(parts, parent) {
  const byMat = new Map();
  for (const { geo, mat } of parts) {
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(geo);
  }
  for (const [mat, geos] of byMat) {
    if (geos.length === 1) {
      parent.add(new THREE.Mesh(geos[0], mat));
      continue;
    }
    const merged = mergeGeometries(geos, false);
    if (merged) {
      parent.add(new THREE.Mesh(merged, mat));
      geos.forEach((g) => g.dispose());
    } else {
      for (const g of geos) parent.add(new THREE.Mesh(g, mat));
    }
  }
}

function makeNumberTexture(num, color) {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // 白色圆牌 + 队伍色描边，远处也读得清
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 54, 0, Math.PI * 2);
    ctx.fillStyle = '#f6fbff';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = '#20263d';
    ctx.font = 'bold 62px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), w / 2, h / 2 + 4);
  });
}

export class RivalRig {
  constructor(def) {
    this.def = def;
    this.style = def.style || 'bolt';
    this.color = def.colorHex ?? 0x38b6ff;
    this.group = new THREE.Group();
    this.spinner = new THREE.Group();
    this.group.add(this.spinner);

    const accent = this.color;
    // 每个机器人一套材质：静态零件合并时才能按材质收成几个网格
    const M = {
      frame: toonMat(0x262e49),
      frameLight: toonMat(0x3a4464),
      shell: toonMat(0xeaf2ff),
      shellShade: toonMat(0xc6d6ee),
      accent: toonMat(accent, { emissive: accent, emissiveIntensity: 0.26 }),
      accentSoft: toonMat(accent),
      glow: new THREE.MeshBasicMaterial({ color: accent }),
      glass: new THREE.MeshBasicMaterial({
        color: 0x9fdcff,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
      visor: new THREE.MeshBasicMaterial({ color: 0x5ef2ff }),
      boot: toonMat(0x1f2544),
    };
    this.mats = M;

    const body = [];
    this._buildChassis(body, M);
    this._buildRider(body, M);
    // 车体和骑手一起合并：低面数模型不值得为了一个几毫米的起伏多出
    // 7 个 draw call。整台车本来就会上下浮动，骑手跟着一起动就够了。
    buildMerged(body, this.spinner);

    this._buildAnimated(M);

    // 地面队伍色光环：一眼分辨谁是谁
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.24, 28),
      new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.group.add(this.ring);

    // 内圈细环：让地面标识更像赛车场的发车格，而不是一团光
    this.ringInner = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.66, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.ringInner.rotation.x = -Math.PI / 2;
    this.ringInner.position.y = 0.045;
    this.group.add(this.ringInner);

    // 地面软阴影：没有真实阴影时，脚下的暗斑让模型不飘
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.78, 18),
      new THREE.MeshBasicMaterial({ color: 0x0b1020, transparent: true, opacity: 0.17, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.035;
    this.group.add(shadow);

    // 冰冻罩：冻结时显示，半透明冰晶
    this.ice = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.12, 0),
      new THREE.MeshBasicMaterial({
        color: 0x9be7ff,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    this.ice.position.y = 1.12;
    this.ice.visible = false;
    this.spinner.add(this.ice);

    // 低面数模型不需要投影
    this.group.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });

    this.phase = Math.random() * Math.PI * 2;
    this.spin = 0;
    this.dtAcc = 0;
    this.bank = 0;
  }

  /** 车体：流线型悬浮摩托 + 尾翼 + 喷口 + 号码牌 */
  _buildChassis(parts, M) {
    const style = this.style;

    // 主船体：沿 z 拉长的胶囊，压扁一点更像悬浮艇
    capsule(parts, M.frame, 0.34, 1.02, 6, 12, { y: 0.48, z: 0.04, rx: Math.PI / 2, sz: 0.72 });

    // 上层甲板 / 座舱盖 + 队伍色中缝
    box(parts, M.shell, 0.5, 0.13, 0.96, { y: 0.66, z: 0.02 });
    box(parts, M.shellShade, 0.42, 0.06, 0.58, { y: 0.735, z: 0.12 });
    box(parts, M.accentSoft, 0.1, 0.025, 0.62, { y: 0.742, z: 0.0 });

    // 车头：白色锥形整流罩 + 队伍色鼻尖 + 车头灯
    cone(parts, M.shell, 0.27, 0.56, 12, { y: 0.5, z: -0.98, rx: -Math.PI / 2 });
    cone(parts, M.accent, 0.1, 0.16, 10, { y: 0.5, z: -1.27, rx: -Math.PI / 2 });
    sphere(parts, M.visor, 0.045, 10, 8, { y: 0.54, z: -1.3 });

    // 侧裙：两条队伍色浮筒
    for (const sx of [-1, 1]) {
      capsule(parts, M.accentSoft, 0.13, 0.82, 4, 10, {
        x: sx * 0.4, y: 0.46, z: 0.06, rx: Math.PI / 2, sz: 0.86,
      });
      // 侧裙上的发光散热缝
      box(parts, M.glow, 0.022, 0.035, 0.5, { x: sx * 0.522, y: 0.47, z: 0.08 });
    }

    // 前翼 / 后掠翼
    for (const sx of [-1, 1]) {
      box(parts, M.accent, 0.46, 0.045, 0.2, {
        x: sx * 0.37, y: 0.56, z: -0.58, ry: sx * 0.34, rz: sx * 0.08,
      });
    }

    // 尾部引擎舱
    box(parts, M.frameLight, 0.64, 0.34, 0.34, { y: 0.63, z: 0.72 });
    box(parts, M.accent, 0.5, 0.14, 0.08, { y: 0.68, z: 0.9 });
    box(parts, M.glow, 0.4, 0.035, 0.02, { y: 0.68, z: 0.945 });

    // 双喷口：静态部分并进车体，只有尾焰逐帧动
    const nozzleX = style === 'rocket' ? 0.21 : 0.17;
    for (const sx of [-1, 1]) {
      cyl(parts, M.frame, 0.105, 0.125, 0.16, 10, {
        x: sx * nozzleX, y: 0.6, z: 0.98, rx: Math.PI / 2,
      });
      pushGeo(parts, xform(new THREE.CircleGeometry(0.082, 12), {
        x: sx * nozzleX, y: 0.6, z: 1.065,
      }), M.glow);
    }

    // 尾部号码牌（玩家最常看到的一面）
    const plateMat = new THREE.MeshBasicMaterial({
      map: makeNumberTexture(this.def.num || '1', this.def.color || '#38b6ff'),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), plateMat);
    plate.position.set(0, 0.82, 0.9);
    plate.rotation.x = -0.18;
    this.plate = plate;
    this.spinner.add(plate);

    // 尾翼：不同跑法不同剪影
    if (style === 'rocket') {
      for (const sx of [-1, 1]) {
        box(parts, M.accent, 0.05, 0.4, 0.3, { x: sx * 0.27, y: 0.98, z: 0.74, rz: sx * 0.16 });
      }
      box(parts, M.frame, 0.72, 0.05, 0.24, { y: 0.82, z: 0.78 });
    } else if (style === 'hop') {
      box(parts, M.accent, 0.08, 0.34, 0.28, { y: 0.96, z: 0.7 });
      box(parts, M.glow, 0.045, 0.1, 0.08, { y: 1.14, z: 0.7 });
    } else if (style === 'whirl') {
      box(parts, M.accent, 0.62, 0.05, 0.22, { y: 0.9, z: 0.7, ry: 0.1 });
    } else {
      // bolt：两道后掠小翼
      for (const sx of [-1, 1]) {
        box(parts, M.accent, 0.34, 0.045, 0.24, {
          x: sx * 0.27, y: 0.86, z: 0.7, ry: sx * 0.42, rz: sx * 0.18,
        });
      }
    }

    // 前挡风：略倾斜的半透明片
    box(parts, M.glass, 0.38, 0.24, 0.025, { y: 0.97, z: -0.35, rx: -0.42 });

    // 车把
    cyl(parts, M.frame, 0.026, 0.026, 0.62, 8, { y: 0.92, z: -0.5, rz: Math.PI / 2 });
    for (const sx of [-1, 1]) {
      capsule(parts, M.accent, 0.045, 0.1, 3, 8, { x: sx * 0.32, y: 0.92, z: -0.5, rz: Math.PI / 2 });
    }

    // 底部悬浮条：朝下的队伍色光
    box(parts, M.glow, 0.36, 0.025, 0.94, { y: 0.26, z: 0.02 });
  }

  /** 机器人骑手：白壳 + 队伍色关节 + 背包核心 */
  _buildRider(parts, M) {
    const style = this.style;

    // 骨盆 / 腰部
    box(parts, M.boot, 0.28, 0.2, 0.24, { y: 0.87, z: 0.1 });
    box(parts, M.accent, 0.3, 0.06, 0.2, { y: 0.93, z: -0.02 });

    // 躯干：略前倾
    capsule(parts, M.shell, 0.19, 0.24, 6, 12, { y: 1.12, z: 0.1, rx: -0.12 });
    box(parts, M.accent, 0.28, 0.2, 0.12, { y: 1.13, z: -0.02, rx: -0.12 });
    box(parts, M.glow, 0.08, 0.08, 0.03, { y: 1.13, z: -0.095, rx: -0.12 });

    // 肩甲
    for (const sx of [-1, 1]) {
      sphere(parts, M.accent, 0.115, 12, 10, { x: sx * 0.245, y: 1.25, z: 0.08 });
      sphere(parts, M.frame, 0.055, 10, 8, { x: sx * 0.245, y: 1.25, z: 0.02 });
    }

    // 手臂 → 车把
    for (const sx of [-1, 1]) {
      tubeBetween(parts, M.shell, [sx * 0.245, 1.24, 0.06], [sx * 0.3, 0.98, -0.34], 0.055);
      sphere(parts, M.frame, 0.062, 10, 8, { x: sx * 0.3, y: 0.98, z: -0.34 });
      tubeBetween(parts, M.shell, [sx * 0.3, 0.98, -0.34], [sx * 0.32, 0.93, -0.5], 0.05);
      sphere(parts, M.accent, 0.06, 10, 8, { x: sx * 0.32, y: 0.92, z: -0.5 });
    }

    // 腿：短而向前，脚尖踩在浮筒上
    for (const sx of [-1, 1]) {
      box(parts, M.shellShade, 0.12, 0.12, 0.36, { x: sx * 0.16, y: 0.82, z: -0.08, rx: 0.2 });
      box(parts, M.boot, 0.13, 0.1, 0.16, { x: sx * 0.16, y: 0.76, z: -0.28 });
      box(parts, M.accent, 0.14, 0.03, 0.17, { x: sx * 0.16, y: 0.815, z: -0.28 });
    }

    // 背包：玩家从后面最常看到的识别点
    box(parts, M.frame, 0.3, 0.32, 0.16, { y: 1.13, z: 0.31 });
    box(parts, M.accent, 0.22, 0.22, 0.04, { y: 1.13, z: 0.4 });
    sphere(parts, M.glow, 0.07, 12, 10, { y: 1.14, z: 0.43 });

    // 脖子
    cyl(parts, M.frame, 0.065, 0.075, 0.12, 8, { y: 1.4, z: 0.02 });

    // ── 头部：四种剪影 ──
    const headY = 1.6;
    if (style === 'whirl') {
      // 独眼机：圆头 + 环形单眼 + 两侧涡轮耳
      sphere(parts, M.shell, 0.245, 16, 12, { y: headY, z: 0.0, sx: 1.02, sy: 0.98 });
      torus(parts, M.frame, 0.135, 0.035, 8, 18, { y: headY, z: -0.2 });
      sphere(parts, M.visor, 0.095, 12, 10, { y: headY, z: -0.215 });
      for (const sx of [-1, 1]) {
        torus(parts, M.accent, 0.075, 0.022, 6, 12, { x: sx * 0.24, y: headY, z: 0.02, ry: Math.PI / 2 });
      }
      box(parts, M.accent, 0.06, 0.16, 0.06, { y: headY + 0.3, z: 0.02 });
    } else if (style === 'hop') {
      // 方头 + 两只圆眼 + 弹簧天线
      box(parts, M.shell, 0.42, 0.36, 0.38, { y: headY, z: 0.0 });
      box(parts, M.shellShade, 0.44, 0.08, 0.4, { y: headY + 0.15, z: 0.0 });
      for (const sx of [-1, 1]) {
        sphere(parts, M.visor, 0.07, 10, 8, { x: sx * 0.1, y: headY + 0.03, z: -0.195 });
        torus(parts, M.frame, 0.075, 0.015, 6, 12, { x: sx * 0.1, y: headY + 0.03, z: -0.2 });
      }
      // 弹簧：三个小环叠起来
      for (let i = 0; i < 3; i++) {
        torus(parts, M.accent, 0.055 - i * 0.006, 0.014, 5, 10, {
          x: 0.06, y: headY + 0.28 + i * 0.075, z: 0.02, rx: Math.PI / 2,
        });
      }
      sphere(parts, M.glow, 0.045, 10, 8, { x: 0.06, y: headY + 0.52, z: 0.02 });
    } else if (style === 'rocket') {
      // 棱角头盔 + V 形眼缝 + 双角
      box(parts, M.shell, 0.42, 0.34, 0.4, { y: headY, z: 0.0 });
      box(parts, M.shellShade, 0.3, 0.1, 0.05, { y: headY + 0.14, z: -0.19 });
      for (const sx of [-1, 1]) {
        box(parts, M.visor, 0.16, 0.045, 0.035, { x: sx * 0.1, y: headY + 0.02, z: -0.205, rz: sx * 0.42 });
        box(parts, M.accent, 0.05, 0.24, 0.05, { x: sx * 0.24, y: headY + 0.1, z: 0.0, rz: sx * 0.3 });
      }
    } else {
      // bolt：圆盔 + 横条眼缝 + 后掠头冠
      sphere(parts, M.shell, 0.25, 16, 12, { y: headY, z: 0.0, sx: 1.0, sy: 0.96 });
      // 下巴护板：把「大圆球」压成一张有表情的机器人脸
      box(parts, M.shellShade, 0.3, 0.1, 0.12, { y: headY - 0.14, z: -0.14 });
      box(parts, M.frame, 0.2, 0.035, 0.03, { y: headY - 0.14, z: -0.205 });
      box(parts, M.visor, 0.38, 0.105, 0.05, { y: headY + 0.015, z: -0.215 });
      box(parts, M.frame, 0.42, 0.045, 0.06, { y: headY + 0.095, z: -0.185 });
      box(parts, M.accent, 0.055, 0.2, 0.3, { y: headY + 0.24, z: 0.04, rx: 0.35 });
    }

    // 头盔后方的队伍色尾带：从背面一眼认出
    box(parts, M.accent, 0.06, 0.2, 0.04, { y: headY + 0.02, z: 0.23 });
  }

  /** 需要逐帧动的零件：喷焰、悬浮环、信标、涡轮 */
  _buildAnimated(M) {
    const accent = this.color;
    this.flames = [];
    const flameMat = new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flameCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const nozzleX = this.style === 'rocket' ? 0.21 : 0.17;
    for (const sx of [-1, 1]) {
      // 尾焰：两种锥体叠出层次
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 8), flameMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(sx * nozzleX, 0.6, 1.24);
      this.spinner.add(flame);

      const core = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 8), flameCoreMat);
      core.rotation.x = Math.PI / 2;
      core.position.set(sx * nozzleX, 0.6, 1.19);
      this.spinner.add(core);

      this.flames.push({ flame, core });
    }

    // 底部悬浮涡轮环
    this.turbines = [];
    for (const tz of [-0.42, 0.48]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.17, 0.04, 6, 16),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.62, depthWrite: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.28, tz);
      this.spinner.add(ring);
      this.turbines.push(ring);
    }

    // 旋风专属：两侧涡轮，转到高速时几乎连成光环
    this.sideTurbines = [];
    if (this.style === 'whirl') {
      for (const sx of [-1, 1]) {
        const fan = new THREE.Mesh(
          new THREE.TorusGeometry(0.15, 0.04, 6, 16),
          new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.66, depthWrite: false }),
        );
        fan.rotation.y = Math.PI / 2;
        fan.position.set(sx * 0.56, 0.62, 0.26);
        this.spinner.add(fan);
        this.sideTurbines.push(fan);
      }
    }

    // 背包信标：从后方看最亮的一点
    this.beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    this.beacon.position.set(0, 1.14, 0.46);
    this.spinner.add(this.beacon);
  }

  update(dt, time, { frozen = false, slipping = false, speed = 0, bank = 0 } = {}) {
    this.dtAcc += dt;

    // 横移时车身侧倾：换道不再是平移，而是「压弯」
    const targetBank = Math.max(-0.34, Math.min(0.34, bank));
    this.bank += (targetBank - this.bank) * Math.min(1, dt * 9);

    if (frozen) {
      // 冻结：悬停停下、冰晶亮起、喷焰熄灭
      this.ice.visible = true;
      this.ice.rotation.y = time * 0.6;
      this.ice.material.opacity = 0.28 + Math.sin(time * 4) * 0.06;
      this.spinner.position.y = -0.05;
      this.spinner.rotation.z = 0;
      this.ring.material.opacity = 0.3;
      this.ringInner.material.opacity = 0.18;
      for (const f of this.flames) {
        f.flame.visible = false;
        f.core.visible = false;
      }
    } else {
      this.ice.visible = false;
      this.spinner.position.y = Math.sin(time * 3.2 + this.phase) * 0.05;
      this.spinner.rotation.z = this.bank;
      this.ring.material.opacity = 0.44 + Math.sin(time * 3 + this.phase) * 0.08;
      this.ringInner.material.opacity = 0.22 + Math.sin(time * 2.2 + this.phase) * 0.05;

      if (slipping) {
        // 滑倒：整台车打转，像踩到香蕉皮
        this.spin += dt * 11;
        this.spinner.rotation.y = this.spin;
        this.spinner.rotation.z = this.bank + Math.sin(time * 18) * 0.14;
      } else {
        // 缓慢回正，避免滑倒结束后瞬间弹回
        this.spin = 0;
        this.spinner.rotation.y *= Math.max(0, 1 - dt * 6);
      }

      // 尾焰：速度越快越长，并且高频抖动
      const spd = Math.max(0, speed || 0);
      const pulse = 0.86 + Math.sin(time * 26 + this.phase) * 0.14;
      for (const f of this.flames) {
        f.flame.visible = true;
        f.core.visible = true;
        const len = (0.72 + Math.min(1.5, spd / 18) * 0.55) * pulse;
        f.flame.scale.set(1, len, 1);
        f.flame.position.z = 1.1 + 0.12 * len;
        f.core.scale.set(1, 0.9 + len * 0.25, 1);
        f.core.position.z = 1.08 + 0.1 * len;
      }
    }

    // 涡轮转动
    for (const t of this.turbines) t.rotation.z += dt * (6 + speed * 0.35);
    for (const t of this.sideTurbines) t.rotation.x += dt * (10 + speed * 0.5);

    this.beacon.material.opacity = 0.55 + Math.sin(time * 5 + this.phase) * 0.28;

    // 队伍色环轻微缩放，远处也能看见
    const s = 1 + Math.sin(time * 2.4 + this.phase) * 0.04;
    this.ring.scale.setScalar(s);
    this.ringInner.scale.setScalar(1 + Math.sin(time * 2.4 + this.phase + 1.2) * 0.03);
  }

  dispose(scene) {
    scene?.remove(this.group);
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
        else o.material?.dispose?.();
      }
    });
    // 号码牌贴图是 CanvasTexture，必须单独释放
    this.plate?.material?.map?.dispose?.();
    this.plate?.material?.dispose?.();
  }
}

export function createRival(def) {
  return new RivalRig(def);
}

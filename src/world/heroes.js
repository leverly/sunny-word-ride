import * as THREE from 'three';
import { toonMat, glossMat } from './toon.js';

/**
 * 8 位经典动画明星骑手高精度 3D 建模工坊（脸朝 -Z，头中心在原点）
 * 涵盖：皮卡丘、尼克、小黄人、光头强、白雪公主、蜘蛛侠、奥特曼、艾莎
 * 每位角色严格提炼经典动画的轮廓剪影、五官神态、发型帽饰与标志性服装细节。
 */

function ball(parent, o) {
  const {
    r = 0.05,
    color = 0xffffff,
    pos = [0, 0, 0],
    scale = [1, 1, 1],
    rot = [0, 0, 0],
    seg = 16,
    gloss = null,
    emissive = null,
    emissiveIntensity = 0.45,
    transparent = false,
    opacity = 1,
  } = o;
  const mat = gloss
    ? glossMat(color, {
      ...gloss,
      emissive: emissive ?? 0x000000,
      emissiveIntensity: emissive != null ? emissiveIntensity : 0,
      transparent,
      opacity,
    })
    : toonMat(color, {
      emissive: emissive ?? 0x000000,
      emissiveIntensity: emissive != null ? emissiveIntensity : 0,
      transparent,
      opacity,
    });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(10, seg - 2)), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = !transparent;
  parent.add(m);
  return m;
}

function box(parent, size, color, pos, rot = [0, 0, 0], opts = {}) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    toonMat(color, opts),
  );
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

function rod(parent, p1, p2, radius, color, opts = {}) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, 8),
    toonMat(color, opts),
  );
  m.position.copy(v1).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(m);
  return m;
}

function addAnimeEye(parent, o) {
  const {
    x = 0,
    y = 0,
    z = -0.25,
    r = 0.075,
    scale = [0.92, 1.06, 0.58],
    base = 0xffffff,
    iris = null,
    irisScale = 0.68,
    pupil = null,
    pupilScale = 0.42,
    rotZ = 0,
    glint = true,
    lash = false,
    side = 1,
    halfLid = null,
  } = o;

  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.z = rotZ;
  parent.add(g);

  ball(g, { r, color: base, pos: [0, 0, 0], scale, gloss: { roughness: 0.14, metalness: 0 } });

  if (iris != null) {
    ball(g, {
      r, color: iris, pos: [0, -r * 0.04, -r * 0.36],
      scale: [scale[0] * irisScale, scale[1] * irisScale, 0.42],
      gloss: { roughness: 0.1, metalness: 0 },
    });
  }
  if (pupil != null) {
    ball(g, {
      r, color: pupil, pos: [0, -r * 0.04, -r * 0.48],
      scale: [scale[0] * pupilScale, scale[1] * pupilScale, 0.34],
      gloss: { roughness: 0.08, metalness: 0 },
    });
  }
  if (glint) {
    ball(g, {
      r: r * 0.24, color: 0xffffff,
      pos: [-r * 0.24, r * 0.30, -r * 0.62],
      scale: [1, 1, 0.45],
      emissive: 0xffffff, emissiveIntensity: 0.8,
    });
    ball(g, {
      r: r * 0.10, color: 0xffffff,
      pos: [r * 0.22, -r * 0.22, -r * 0.60],
      scale: [1, 1, 0.45],
      emissive: 0xffffff, emissiveIntensity: 0.7,
    });
  }
  // 尼克经典的半眯傲娇上眼皮
  if (halfLid != null) {
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.06, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.46),
      toonMat(halfLid),
    );
    lid.scale.set(scale[0], scale[1], scale[2] * 1.15);
    lid.position.set(0, r * 0.12, -r * 0.06);
    g.add(lid);
  }
  // 公主经典卷翘眼睫毛
  if (lash) {
    box(g, [r * 1.5, r * 0.16, r * 0.18], 0x1a1520, [0, r * 0.88, -r * 0.18], [0, 0, -side * 0.18]);
    box(g, [r * 0.55, r * 0.14, r * 0.16], 0x1a1520, [side * r * 0.92, r * 0.66, -r * 0.12], [0, 0, -side * 0.55]);
  }
  return g;
}

// ── 1. 皮卡丘（Pikachu）────────────────────────────────────
function buildPikachu(head, h, ears) {
  // 标志性圆润下宽脸颊轮廓
  ball(head, { r: 0.30, color: h.skin, scale: [1.06, 0.96, 0.96] });
  // 鼓鼓的两颊
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.155, color: h.skin, pos: [side * 0.18, -0.075, -0.10], scale: [0.95, 0.92, 0.85] });
  });

  // 经典大红腮红电囊（饱满鲜红圆饼）
  [-1, 1].forEach((side) => {
    ball(head, {
      r: 0.088, color: h.cheek,
      pos: [side * 0.225, -0.085, -0.195],
      scale: [1.0, 0.96, 0.36],
      rot: [0, -side * 0.45, 0],
    });
  });

  // 水灵大黑眼 + 超亮双高光
  [-1, 1].forEach((side) => {
    addAnimeEye(head, {
      x: side * 0.122, y: 0.055, z: -0.258, r: 0.062,
      base: 0x16161e, scale: [0.95, 1.06, 0.56],
    });
  });

  // 小巧倒三角黑鼻头
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.024, 3), toonMat(0x1b1b22));
  nose.rotation.x = Math.PI;
  nose.position.set(0, -0.018, -0.305);
  head.add(nose);

  // 经典萌笑「ω」嘴 + 小粉舌头
  [-1, 1].forEach((side) => {
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.032, 0.0085, 6, 12, Math.PI),
      toonMat(0x3a241b),
    );
    arc.position.set(side * 0.030, -0.062, -0.295);
    arc.rotation.z = Math.PI;
    head.add(arc);
  });
  ball(head, { r: 0.028, color: 0xff708a, pos: [0, -0.095, -0.285], scale: [1.1, 0.9, 0.45] });

  // 标志性修长尖耳 + 经典顶端 1/3 漆黑耳尖（外展 36°）
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.155, 0.225, -0.01);
    pivot.rotation.z = -side * 0.48;
    const baseEar = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.072, 0.24, 12), toonMat(h.skin));
    baseEar.position.y = 0.11;
    baseEar.castShadow = true;
    const blackTip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.17, 12), toonMat(h.tip));
    blackTip.position.y = 0.315;
    blackTip.castShadow = true;
    pivot.add(baseEar, blackTip);
    pivot.userData = { heroEar: true, baseX: 0.04, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 2. 尼克（Nick Wilde · 疯狂动物城）───────────────────────
function buildNick(head, h, ears) {
  // 狐狸头骨 + 蓬松两侧腮毛
  ball(head, { r: 0.29, color: h.skin, scale: [1.0, 0.98, 0.98] });
  [-1, 1].forEach((side) => {
    // 标志性外扩奶油色颊毛簇
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 6), toonMat(h.cream));
    tuft.position.set(side * 0.24, -0.07, -0.06);
    tuft.rotation.z = -side * 1.35;
    head.add(tuft);
  });

  // 经典前伸修长狐狸吻部（橘色鼻梁 + 奶油色下颌 + 黑亮鼻尖）
  const snoutTop = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.30, 12), toonMat(h.skin));
  snoutTop.rotation.x = -Math.PI / 2 - 0.12;
  snoutTop.scale.set(1.05, 1.0, 0.72);
  snoutTop.position.set(0, -0.035, -0.29);
  head.add(snoutTop);

  ball(head, { r: 0.155, color: h.cream, pos: [0, -0.10, -0.22], scale: [1.08, 0.72, 1.28] });
  ball(head, {
    r: 0.048, color: 0x1a181c, pos: [0, -0.028, -0.43],
    scale: [1.22, 0.88, 0.92], gloss: { roughness: 0.12, metalness: 0 },
  });
  // 招牌坏笑歪嘴
  box(head, [0.12, 0.016, 0.018], 0x4a2618, [0.015, -0.128, -0.355], [0, 0, 0.14]);

  // 标志性半眯翠绿傲娇狐狸眼 + 挑眉
  [-1, 1].forEach((side) => {
    addAnimeEye(head, {
      x: side * 0.115, y: 0.068, z: -0.245, r: 0.072,
      iris: h.eye, irisScale: 0.72, pupil: 0x12161c,
      halfLid: h.skin, rotZ: -side * 0.06,
    });
    box(head, [0.115, 0.024, 0.024], 0x3b2216, [side * 0.12, 0.165, -0.24], [0, 0, side * 0.18]);
  });

  // 标志性超大高耸狐狸尖耳（黑耳尖 + 奶油耳内）
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.165, 0.22, -0.01);
    pivot.rotation.z = -side * 0.28;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.34, 6), toonMat(h.skin));
    outer.position.y = 0.16;
    outer.scale.set(1.0, 1.0, 0.62);
    outer.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.14, 6), toonMat(h.tip));
    tip.position.y = 0.285;
    tip.scale.set(1.0, 1.0, 0.62);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.21, 6), toonMat(h.cream));
    inner.position.set(0, 0.13, -0.036);
    inner.scale.set(1.0, 1.0, 0.4);
    pivot.add(outer, tip, inner);
    pivot.userData = { heroEar: true, baseX: 0.05, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 3. 小黄人（Minion · 神偷奶爸）──────────────────────────
function buildMinion(head, h) {
  // 头部与身体共用 rider.js 的一体化胶囊！这里直接叠加五官、金属双环护目镜和呆毛
  // 顶部圆盖过渡（无缝衔接大胶囊）
  ball(head, { r: 0.285, color: h.skin, pos: [0, 0.01, 0.05], scale: [1.0, 1.02, 1.0] });

  // 绕头一整圈加粗黑色橡胶镜带（侧面、背面都清晰可见！）
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(0.282, 0.042, 10, 28),
    toonMat(h.strap),
  );
  strap.rotation.x = Math.PI / 2;
  strap.position.set(0, 0.05, 0.05);
  head.add(strap);

  // 经典大号银色金属护目镜（单眼 Stuart 款，轮廓超醒目！）
  const goggleOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.165, 0.10, 24, 1, true),
    toonMat(h.goggle),
  );
  goggleOuter.rotation.x = Math.PI / 2;
  goggleOuter.position.set(0, 0.05, -0.22);
  head.add(goggleOuter);

  const goggleRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.155, 0.034, 10, 26),
    toonMat(0xdbe4ee),
  );
  goggleRim.position.set(0, 0.05, -0.265);
  head.add(goggleRim);

  // 大眼白 + 暖棕虹膜 + 瞳孔 + 闪亮高光
  ball(head, { r: 0.14, color: 0xffffff, pos: [0, 0.05, -0.235], scale: [1, 1, 0.35], gloss: { roughness: 0.1, metalness: 0 } });
  ball(head, { r: 0.072, color: h.eye, pos: [0, 0.05, -0.275], scale: [1, 1, 0.42], gloss: { roughness: 0.1, metalness: 0 } });
  ball(head, { r: 0.038, color: 0x12141a, pos: [0, 0.05, -0.292], scale: [1, 1, 0.4] });
  ball(head, { r: 0.022, color: 0xffffff, pos: [-0.03, 0.082, -0.305], scale: [1, 1, 0.45], emissive: 0xffffff, emissiveIntensity: 0.8 });

  // 标志性憨厚露齿大笑
  ball(head, { r: 0.075, color: 0x54261c, pos: [0, -0.155, -0.215], scale: [1.85, 0.62, 0.35] });
  box(head, [0.14, 0.038, 0.028], 0xffffff, [0, -0.142, -0.238]);

  // 头顶标志性中分几撮黑发
  [[-0.06, -0.18], [-0.02, -0.08], [0.02, 0.08], [0.06, 0.18]].forEach(([x, dx]) => {
    rod(head, [x, 0.285, 0.04], [x + dx, 0.385, 0.05], 0.011, h.hair);
  });
}

// ── 4. 光头强（Qiqiang · 熊出没）───────────────────────────
function buildQiqiang(head, h) {
  // 脸型：略长带方下巴，还原熊出没经典光头强比例
  ball(head, { r: 0.285, color: h.skin, scale: [0.96, 1.08, 0.96] });

  // 经典红褐雷锋护耳棉帽（光头强最高辨识度标志！）
  const hatDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.305, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    toonMat(h.hat),
  );
  hatDome.position.set(0, 0.07, 0.01);
  hatDome.castShadow = true;
  head.add(hatDome);

  // 帽檐前翻蓬松奶黄毛绒翻边
  const furCuff = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.145, 0.13),
    toonMat(h.hatFur),
  );
  furCuff.position.set(0, 0.215, -0.225);
  furCuff.rotation.x = -0.18;
  head.add(furCuff);
  // 翻边圆角收边 + 前方小徽章
  [-0.18, 0.18].forEach((fx) => {
    ball(head, { r: 0.072, color: h.hatFur, pos: [fx, 0.215, -0.215], scale: [0.9, 1.0, 0.9] });
  });
  ball(head, { r: 0.032, color: 0xffd166, pos: [0, 0.22, -0.295], scale: [1, 1, 0.4] });

  // 两侧垂下来的经典护耳帽耳（带暖毛绒内衬）
  [-1, 1].forEach((side) => {
    const flap = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.20, 6, 10), toonMat(h.hat));
    flap.position.set(side * 0.295, -0.02, 0.01);
    flap.rotation.z = side * 0.18;
    flap.scale.set(0.55, 1.0, 1.05);
    head.add(flap);
    const flapFur = new THREE.Mesh(new THREE.CapsuleGeometry(0.060, 0.17, 6, 10), toonMat(h.hatFur));
    flapFur.position.set(side * 0.275, -0.02, -0.025);
    flapFur.rotation.z = side * 0.18;
    flapFur.scale.set(0.45, 0.96, 0.95);
    head.add(flapFur);
  });

  // 经典大红圆鼻头
  ball(head, { r: 0.076, color: h.nose, pos: [0, -0.025, -0.285], scale: [1.05, 0.92, 1.02] });

  // 标志性俏皮小八字胡（光头强灵魂！）
  [-1, 1].forEach((side) => {
    const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.07, 6, 8), toonMat(h.mustache));
    stache.position.set(side * 0.058, -0.105, -0.278);
    stache.rotation.z = Math.PI / 2 - side * 0.22;
    head.add(stache);
  });
  // 露齿憨笑大嘴
  ball(head, { r: 0.062, color: 0x6b2c22, pos: [0, -0.165, -0.258], scale: [1.45, 0.52, 0.35] });
  box(head, [0.11, 0.026, 0.022], 0xffffff, [0, -0.152, -0.278]);

  // 炯炯有神卡通大眼 + 浓密粗眉
  [-1, 1].forEach((side) => {
    addAnimeEye(head, {
      x: side * 0.102, y: 0.068, z: -0.258, r: 0.058,
      iris: 0x2a2420, irisScale: 0.56, pupil: 0x101014,
    });
    box(head, [0.12, 0.032, 0.028], h.brow, [side * 0.105, 0.138, -0.262], [0, 0, -side * 0.10]);
  });
}

// ── 5. 白雪公主（Snow White · 迪士尼经典）───────────────────
function buildSnowWhite(head, h) {
  // 精致白皙心形脸
  ball(head, { r: 0.275, color: h.skin, scale: [0.96, 1.03, 0.94] });

  // 经典乌黑蓬松波波头卷发（顶部圆润 + 脑后丰盈 + 两侧耳下外翻大波浪卷！）
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.295, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
    toonMat(h.hair),
  );
  hairCap.position.set(0, 0.04, 0.02);
  head.add(hairCap);
  // 脑后饱满圆卷发（背面视角优雅经典）
  ball(head, { r: 0.285, color: h.hair, pos: [0, -0.04, 0.105], scale: [1.10, 1.06, 0.85] });
  // 额前柔美弧形中分刘海
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.13, color: h.hair, pos: [side * 0.105, 0.17, -0.17], scale: [1.1, 0.52, 0.65], rot: [0, 0, -side * 0.35] });
    // 两侧标志性外翻波波卷发团
    ball(head, { r: 0.145, color: h.hair, pos: [side * 0.26, -0.115, 0.02], scale: [0.82, 1.08, 0.92] });
    ball(head, { r: 0.115, color: h.hair, pos: [side * 0.275, -0.20, 0.05], scale: [1.05, 0.78, 0.95] });
  });

  // 鲜红发带绕头顶 + 醒目立体红色大蝴蝶结！
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.292, 0.024, 8, 28, Math.PI * 1.15),
    toonMat(h.bow),
  );
  band.position.set(0, 0.055, -0.02);
  band.rotation.z = -Math.PI * 0.075;
  band.rotation.x = 0.25;
  head.add(band);

  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.315, -0.095);
  [-1, 1].forEach((side) => {
    const loop = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.165, 10), toonMat(h.bow));
    loop.position.set(side * 0.092, 0.035, 0);
    loop.rotation.z = side * 1.25;
    loop.scale.set(1.0, 1.0, 0.45);
    bowGroup.add(loop);
  });
  ball(bowGroup, { r: 0.042, color: h.bow, pos: [0, 0.02, -0.01] });
  head.add(bowGroup);

  // 迪士尼公主大眼（带精致弯睫毛 + 暖棕虹膜 + 甜美腮红 + 樱桃红唇）
  [-1, 1].forEach((side) => {
    addAnimeEye(head, {
      x: side * 0.108, y: 0.035, z: -0.238, r: 0.072,
      iris: h.eye, irisScale: 0.62, pupil: 0x161218,
      lash: true, side,
    });
    ball(head, { r: 0.052, color: 0xffa6b8, pos: [side * 0.185, -0.075, -0.195], scale: [1.1, 0.65, 0.28] });
  });
  // 樱桃红唇
  ball(head, { r: 0.044, color: h.lip, pos: [0, -0.135, -0.245], scale: [1.12, 0.58, 0.42] });
}

// ── 6. 蜘蛛侠（Spider-Man · 漫威经典）───────────────────────
function buildSpiderMan(head, h) {
  // 流线型红色面罩头
  ball(head, { r: 0.292, color: h.mask, scale: [0.96, 1.08, 0.98] });

  // 清晰高对比度黑色蛛网纹（3 道同心环 + 10 条放射蛛丝，正面与头顶都立体清晰！）
  const webMat = toonMat(h.web);
  [0.085, 0.165, 0.235].forEach((rad, idx) => {
    const zPos = -0.285 + idx * 0.035;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0075, 6, 28), webMat);
    ring.position.set(0, 0.02, zPos);
    ring.scale.set(1.0, 1.05, 0.4);
    head.add(ring);
  });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const x1 = Math.cos(a) * 0.03;
    const y1 = 0.02 + Math.sin(a) * 0.03;
    const x2 = Math.cos(a) * 0.255;
    const y2 = 0.02 + Math.sin(a) * 0.265;
    rod(head, [x1, y1, -0.286], [x2, y2, -0.175], 0.006, h.web);
  }
  // 背面也有几道标志性蛛网线（骑行背影视角帅气！）
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.38;
    rod(head, [0, 0.26, 0.14], [Math.sin(a) * 0.24, -0.16, Math.cos(a) * 0.26], 0.006, h.web);
  }

  // 经典锐利水滴形大白眼 + 加粗纯黑眼框（漫威最核心辨识度！）
  function makeSpideyEyeShape(scale = 1) {
    const s = new THREE.Shape();
    s.moveTo(-0.085 * scale, -0.055 * scale);
    s.quadraticCurveTo(0.01 * scale, -0.09 * scale, 0.11 * scale, 0.085 * scale);
    s.quadraticCurveTo(-0.02 * scale, 0.08 * scale, -0.085 * scale, -0.055 * scale);
    return s;
  }
  const frameGeo = new THREE.ExtrudeGeometry(makeSpideyEyeShape(1.18), { depth: 0.02, bevelEnabled: false });
  const lensGeo = new THREE.ExtrudeGeometry(makeSpideyEyeShape(0.86), { depth: 0.024, bevelEnabled: false });
  frameGeo.center();
  lensGeo.center();

  [-1, 1].forEach((side) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.115, 0.052, -0.272);
    eyeGroup.rotation.y = -side * 0.26;
    if (side === -1) eyeGroup.scale.x = -1;
    const frame = new THREE.Mesh(frameGeo, webMat);
    const lens = new THREE.Mesh(
      lensGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    lens.position.z = -0.006;
    eyeGroup.add(frame, lens);
    head.add(eyeGroup);
  });
}

// ── 7. 奥特曼（Ultraman · 光之巨人）─────────────────────────
function buildUltraman(head, h) {
  // 经典流线型银白椭圆面甲 + 顶光亮片
  ball(head, { r: 0.29, color: h.skin, scale: [0.95, 1.12, 1.02] });
  ball(head, { r: 0.18, color: 0xffffff, pos: [-0.05, 0.15, -0.18], scale: [0.95, 0.85, 0.3] });

  // 标志性贯通额头到后脑的立体银色中央头冠（带红饰边！）
  const crestShape = new THREE.Shape();
  crestShape.moveTo(-0.26, 0.0);
  crestShape.quadraticCurveTo(-0.06, 0.24, 0.22, 0.16);
  crestShape.lineTo(0.26, -0.08);
  crestShape.lineTo(-0.22, -0.04);
  crestShape.closePath();
  const crestGeo = new THREE.ExtrudeGeometry(crestShape, { depth: 0.044, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 });
  crestGeo.center();
  const crest = new THREE.Mesh(crestGeo, toonMat(h.skin));
  crest.rotation.y = Math.PI / 2;
  crest.position.set(0, 0.275, 0.02);
  head.add(crest);

  // 头冠红色边缘线 + 额头发光绿/青色光束灯（经典奥特曼灵魂！）
  box(head, [0.022, 0.11, 0.34], h.stripe, [0, 0.335, 0.03], [-0.15, 0, 0]);
  ball(head, {
    r: 0.036, color: h.beamLamp, pos: [0, 0.205, -0.258],
    scale: [0.85, 1.35, 0.45], emissive: h.beamLamp, emissiveIntensity: 0.9,
  });

  // 经典大面积发光金黄色「咸蛋超人」多面大眼！
  [-1, 1].forEach((side) => {
    const eyeWrap = new THREE.Group();
    eyeWrap.position.set(side * 0.118, 0.055, -0.265);
    eyeWrap.rotation.z = side * 0.14;
    eyeWrap.rotation.y = -side * 0.22;
    ball(eyeWrap, { r: 0.098, color: 0x8f98a6, pos: [0, 0, 0.012], scale: [1.05, 0.72, 0.22] });
    ball(eyeWrap, {
      r: 0.088, color: h.eye, pos: [0, 0, -0.005],
      scale: [1.02, 0.68, 0.25], emissive: h.eye, emissiveIntensity: 0.85,
    });
    head.add(eyeWrap);

    // 两侧立耳传感器
    box(head, [0.055, 0.13, 0.09], 0xcfd6e2, [side * 0.285, 0.01, 0.02], [0, 0, side * 0.08]);
  });

  // 经典银色硬朗嘴部线条
  box(head, [0.10, 0.016, 0.02], 0x5c6472, [0, -0.145, -0.288]);
}

// ── 8. 艾莎（Elsa · 冰雪奇缘）──────────────────────────────
function buildElsa(head, h) {
  // 精致暖桃色面庞（与铂金发形成鲜明对比，绝不糊脸！）
  ball(head, { r: 0.275, color: h.skin, scale: [0.95, 1.04, 0.95] });

  // 标志性铂金浅金色蓬松背梳高发髻 + 侧分大刘海！
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.295, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
    toonMat(h.hair),
  );
  hairCap.position.set(0, 0.045, 0.02);
  head.add(hairCap);
  // 蓬松高耸的头顶侧分波浪刘海（艾莎最经典的发型轮廓！）
  ball(head, { r: 0.175, color: h.hair, pos: [-0.06, 0.21, -0.14], scale: [1.18, 0.68, 0.88], rot: [0, 0, 0.22] });
  ball(head, { r: 0.145, color: h.hair, pos: [0.13, 0.18, -0.12], scale: [0.95, 0.62, 0.82], rot: [0, 0, -0.28] });
  // 脑后丰盈金发卷髻
  ball(head, { r: 0.285, color: h.hair, pos: [0, 0.01, 0.11], scale: [1.06, 1.08, 0.82] });
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.115, color: h.hair, pos: [side * 0.245, -0.04, 0.02], scale: [0.55, 1.12, 0.85] });
  });

  // 标志性粗铂金麻花长辫（从左肩优雅垂落至胸前 + 晶莹蓝雪花发饰！）
  const braid = new THREE.Group();
  braid.position.set(-0.23, -0.04, -0.02);
  head.add(braid);
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    ball(braid, {
      r: 0.078 - t * 0.030,
      color: i % 2 === 0 ? h.hair : h.hairDark,
      pos: [t * 0.04 + (i % 2 === 0 ? -0.012 : 0.012), -t * 0.44, -t * 0.12],
      scale: [1.05, 1.15, 0.95],
    });
    if (i === 2 || i === 5) {
      // 辫子上的晶莹冰雪花点缀
      const flake = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032, 0),
        new THREE.MeshBasicMaterial({ color: h.gem }),
      );
      flake.position.set(t * 0.04 - 0.04, -t * 0.44, -t * 0.12 - 0.04);
      braid.add(flake);
    }
  }

  // 剔透冰晶女王皇冠（带发光中央冰钻）
  const tiara = new THREE.Mesh(
    new THREE.TorusGeometry(0.185, 0.018, 8, 24, Math.PI * 1.1),
    glossMat(h.tiara, { emissive: h.gem, emissiveIntensity: 0.35 }),
  );
  tiara.position.set(0, 0.265, -0.055);
  tiara.rotation.x = Math.PI / 2 - 0.25;
  tiara.rotation.z = Math.PI * 0.45;
  head.add(tiara);
  [-0.085, 0, 0.085].forEach((x, i) => {
    const spike = new THREE.Mesh(
      new THREE.ConeGeometry(0.026, i === 1 ? 0.11 : 0.068, 4),
      glossMat(h.tiara, { emissive: h.gem, emissiveIntensity: 0.4 }),
    );
    spike.position.set(x, 0.31 + (i === 1 ? 0.018 : 0), -0.175);
    head.add(spike);
  });
  ball(head, { r: 0.034, color: h.gem, pos: [0, 0.32, -0.205], scale: [1, 1.4, 0.6], emissive: h.gem, emissiveIntensity: 0.9 });

  // 冰蓝闪亮大眼 + 翘睫毛 + 粉嫩玫瑰唇
  [-1, 1].forEach((side) => {
    addAnimeEye(head, {
      x: side * 0.108, y: 0.038, z: -0.238, r: 0.072,
      iris: h.eye, irisScale: 0.64, pupil: 0x162230,
      lash: true, side,
    });
    ball(head, { r: 0.048, color: 0xf7b2c4, pos: [side * 0.185, -0.072, -0.195], scale: [1.05, 0.6, 0.25] });
  });
  ball(head, { r: 0.042, color: h.lip, pos: [0, -0.135, -0.245], scale: [1.08, 0.52, 0.4] });
}

const HERO_HEADS = {
  pikachu: buildPikachu,
  nick: buildNick,
  minion: buildMinion,
  qiqiang: buildQiqiang,
  snowwhite: buildSnowWhite,
  spiderman: buildSpiderMan,
  ultraman: buildUltraman,
  elsa: buildElsa,
};

export function buildHeroHead(riderCfg) {
  const head = new THREE.Group();
  const ears = [];
  const build = HERO_HEADS[riderCfg.id];
  if (build) build(head, riderCfg.hero, ears);
  else ball(head, { r: 0.29, color: riderCfg.colors.body || 0xf2c99b });
  return { head, ears };
}

/**
 * 价格档的「精细度」：3 星起加金属扣，4 星加金色肩线与腰扣，
 * 5 星再加悬浮宝石和领口描边。只加小件、不改剪影，
 * 让贵角色的「做工」明显更细，而不是堆成圣诞树。
 */
export function buildHeroPremium(riderCfg, riderGroup) {
  const tier = riderCfg.fx?.tier || 1;
  if (tier < 3) return;

  const accent = riderCfg.fx?.accent ?? 0xffd166;
  const goldMat = glossMat(0xffd166, { metalness: 0.75, roughness: 0.22 });
  const silverMat = glossMat(0xdfe6f0, { metalness: 0.7, roughness: 0.25 });

  // 3★ 起：胸前一颗小宝石扣（不是大徽章，只是「做工」）
  ball(riderGroup, {
    r: 0.035, color: accent, pos: [0, 0.50, -0.30],
    scale: [1, 1.15, 0.45],
    gloss: { metalness: 0.5, roughness: 0.15 },
    emissive: accent, emissiveIntensity: 0.35,
  });

  // 4★ 起：双肩金色肩线 + 腰侧扣
  if (tier >= 4) {
    [-1, 1].forEach((side) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.014, 6, 18), goldMat);
      ring.position.set(side * 0.235, 0.455, -0.11);
      ring.rotation.set(0.4, side * 0.5, 0);
      ring.scale.set(1, 0.6, 1);
      riderGroup.add(ring);
      ball(riderGroup, {
        r: 0.022, color: 0xffd166, pos: [side * 0.19, 0.19, -0.26],
        scale: [1, 1, 0.5], gloss: { metalness: 0.8, roughness: 0.2 },
      });
    });
  }

  // 5★：悬浮宝石 + 领口描边
  if (tier >= 5) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), glossMat(accent, {
      metalness: 0.3, roughness: 0.08, emissive: accent, emissiveIntensity: 0.7,
    }));
    gem.position.set(0, 0.68, -0.12);
    gem.scale.set(0.8, 1.3, 0.5);
    riderGroup.add(gem);
    [-1, 1].forEach((side) => {
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.008, 5, 16, Math.PI * 1.1), silverMat);
      trim.position.set(side * 0.18, 0.54, -0.11);
      trim.rotation.set(0.5, side * 0.35, 0);
      riderGroup.add(trim);
    });
  }

  // 角色专属小件：把「这个角色」的做工再推一格
  switch (riderCfg.id) {
    case 'minion': {
      // 腰间香蕉挂坠
      const banana = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.016, 5, 10, Math.PI * 0.9),
        toonMat(0xffe14d, { emissive: 0xffe14d, emissiveIntensity: 0.15 }),
      );
      banana.position.set(0.2, 0.26, -0.17);
      banana.rotation.set(0.3, 0.2, 1.1);
      riderGroup.add(banana);
      break;
    }
    case 'qiqiang': {
      // 背上的小斧头：森林导游的身份符号
      rod(riderGroup, [0.18, 0.30, 0.24], [0.34, 0.62, 0.30], 0.018, 0x8a5a2b);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.03), silverMat);
      blade.position.set(0.35, 0.63, 0.31);
      blade.rotation.set(0.1, 0.35, 0.6);
      riderGroup.add(blade);
      break;
    }
    case 'snowwhite': {
      // 裙摆金边 + 红苹果胸针
      const hem = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.012, 5, 28), goldMat);
      hem.position.set(0, -0.25, 0.01);
      hem.rotation.x = Math.PI / 2;
      hem.scale.set(1, 1, 0.7);
      riderGroup.add(hem);
      ball(riderGroup, {
        r: 0.045, color: 0xd91c34, pos: [0.17, 0.50, -0.27],
        scale: [1, 1.1, 0.5], gloss: { metalness: 0.1, roughness: 0.15 },
      });
      break;
    }
    case 'spiderman': {
      // 腰带上的银色蛛丝弹匣
      [-0.14, 0.14].forEach((x) => {
        box(riderGroup, [0.075, 0.09, 0.05], 0xdbe4ee, [x, 0.14, -0.255]);
      });
      break;
    }
    case 'ultraman': {
      // 肩甲发光条：光之巨人的「能量线」
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.09, 0.02, 0.02], 0xbdfcff, [side * 0.23, 0.475, -0.19], [0.1, 0, side * 0.1], {
          emissive: 0x8ff8ff, emissiveIntensity: 0.8,
        });
      });
      break;
    }
    case 'elsa': {
      // 双肩冰晶饰件 + 裙摆冰蓝微光
      [-1, 1].forEach((side) => {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), glossMat(0xbef0ff, {
          metalness: 0.2, roughness: 0.08, emissive: 0x7ad7ff, emissiveIntensity: 0.55,
        }));
        shard.position.set(side * 0.235, 0.52, -0.08);
        shard.scale.set(0.7, 1.4, 0.5);
        shard.rotation.z = side * 0.35;
        riderGroup.add(shard);
      });
      const hem = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.01, 5, 30), glossMat(0x9ce2ff, {
        metalness: 0.1, roughness: 0.05, emissive: 0x38d9ff, emissiveIntensity: 0.4,
      }));
      hem.position.set(0, -0.25, 0.01);
      hem.rotation.x = Math.PI / 2;
      hem.scale.set(1, 1, 0.7);
      riderGroup.add(hem);
      break;
    }
    case 'nick': {
      // 腰带上的银色手铐圈（警察身份）
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 5, 12), silverMat);
      cuff.position.set(-0.19, 0.19, -0.16);
      cuff.rotation.set(0.4, 0.3, 0.8);
      riderGroup.add(cuff);
      break;
    }
    default:
      break;
  }
}

/**
 * 8 位经典明星的专属服饰、战甲与标志性背部/身侧配件
 * （正面商店 3/4 视图与骑行背面视图都同样惊艳！）
 */
export function buildHeroGear(riderCfg, riderGroup) {
  const h = riderCfg.hero;
  const TILT = -0.30;

  // 公主蓬蓬大裙摆（白雪公主明黄大裙 / 艾莎冰蓝闪耀长裙）
  if (h.skirt != null) {
    const skirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.46, 20, 1, true),
      toonMat(h.skirt, {
        side: THREE.DoubleSide,
        emissive: riderCfg.id === 'elsa' ? 0x38bdf8 : 0x000000,
        emissiveIntensity: riderCfg.id === 'elsa' ? 0.15 : 0,
      }),
    );
    skirt.position.set(0, -0.03, 0.01);
    skirt.castShadow = true;
    riderGroup.add(skirt);
  }

  switch (riderCfg.id) {
    case 'pikachu': {
      // 背部两条经典棕色横纹（骑行背影视角一眼认出皮卡丘！）
      [0.36, 0.23].forEach((y, i) => {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.34 - i * 0.03, 0.065, 0.06),
          toonMat(h.stripe),
        );
        stripe.position.set(0, y, 0.215 - i * 0.02);
        stripe.rotation.x = -0.26;
        riderGroup.add(stripe);
      });

      // 经典扁平锯齿大闪电尾巴（ExtrudeGeometry 精准剪影！）
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.lineTo(0.08, 0.02);
      s.lineTo(0.11, 0.14);
      s.lineTo(0.24, 0.17);
      s.lineTo(0.28, 0.34);
      s.lineTo(0.48, 0.40);
      s.lineTo(0.36, 0.62);
      s.lineTo(0.15, 0.50);
      s.lineTo(0.16, 0.36);
      s.lineTo(0.02, 0.32);
      s.lineTo(0.03, 0.16);
      s.lineTo(-0.04, 0.11);
      s.closePath();
      const tailGeo = new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 });
      const tail = new THREE.Mesh(tailGeo, toonMat(h.bolt));
      tail.position.set(0.02, 0.14, 0.22);
      tail.rotation.y = -Math.PI * 0.26;
      tail.castShadow = true;
      riderGroup.add(tail);

      // 尾根棕色区块
      box(riderGroup, [0.065, 0.11, 0.11], h.stripe, [0, 0.19, 0.24]);
      break;
    }

    case 'nick': {
      // 绿夏威夷花衬衫领口 + 招牌海军蓝粉条纹领带 + 金警徽
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.11, 0.06, 0.04], 0x529c34, [side * 0.10, 0.55, -0.22], [TILT, 0, side * 0.35]);
      });
      box(riderGroup, [0.065, 0.28, 0.035], h.tie, [0, 0.42, -0.285], [TILT, 0, 0]);
      // 领带上的粉红斜纹
      [0.48, 0.38].forEach((ty) => {
        box(riderGroup, [0.068, 0.028, 0.04], h.tieStripe, [0, ty, -0.29], [TILT, 0, 0.3]);
      });
      ball(riderGroup, { r: 0.048, color: h.badge, pos: [-0.12, 0.44, -0.285], scale: [1, 1.15, 0.3] });

      // 超级蓬松橘白大狐狸尾巴（骑行背影视角超有辨识度！）
      const foxTail = new THREE.Group();
      foxTail.position.set(0, 0.14, 0.22);
      const tBase = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), toonMat(h.fur));
      tBase.scale.set(0.9, 0.9, 1.45);
      tBase.position.set(0, 0.04, 0.14);
      const tMid = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), toonMat(h.fur));
      tMid.scale.set(0.95, 0.95, 1.3);
      tMid.position.set(0, 0.11, 0.30);
      const tTip = new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.24, 12), toonMat(h.cream));
      tTip.rotation.x = Math.PI / 2 - 0.35;
      tTip.position.set(0, 0.17, 0.47);
      foxTail.add(tBase, tMid, tTip);
      riderGroup.add(foxTail);
      break;
    }

    case 'minion': {
      // 经典贴合大胶囊的蓝色牛仔背带裤 + 胸前 G 徽章口袋 + 双肩带与纽扣！
      const jeansWrap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.298, 0.295, 0.26, 20),
        toonMat(h.overalls),
      );
      jeansWrap.position.set(0, 0.20, -0.04);
      jeansWrap.rotation.x = -0.20;
      riderGroup.add(jeansWrap);

      // 前胸背带裤胸兜 + 背面牛仔后片
      box(riderGroup, [0.32, 0.25, 0.06], h.overalls, [0, 0.36, -0.325], [-0.20, 0, 0]);
      box(riderGroup, [0.15, 0.11, 0.03], 0x1d4088, [0, 0.35, -0.355], [-0.20, 0, 0]);
      // 口袋中央标志性黑圆徽章
      ball(riderGroup, { r: 0.038, color: 0x181a22, pos: [0, 0.355, -0.372], scale: [1, 1, 0.3] });

      // 两侧牛仔肩带（从前绕到后）+ 黑色纽扣
      [-1, 1].forEach((side) => {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.032, 8, 20, Math.PI), toonMat(h.overalls));
        strap.position.set(side * 0.13, 0.38, -0.08);
        strap.rotation.y = Math.PI / 2;
        strap.rotation.z = -0.2;
        riderGroup.add(strap);
        ball(riderGroup, { r: 0.028, color: 0x181a22, pos: [side * 0.13, 0.455, -0.345], scale: [1, 1, 0.4] });
      });
      break;
    }

    case 'qiqiang': {
      // 经典亮黄反光安全背心 + 银色反光条 + 红格子衬衫领口
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.042, 0.36, 0.03], 0xeef3f8, [side * 0.11, 0.35, -0.285], [TILT, 0, 0]);
        // 背面也有反光条（骑行视角超清楚！）
        box(riderGroup, [0.042, 0.32, 0.03], 0xeef3f8, [side * 0.11, 0.35, 0.185], [TILT, 0, 0]);
      });
      box(riderGroup, [0.32, 0.045, 0.03], 0xeef3f8, [0, 0.24, 0.215], [TILT, 0, 0]);
      box(riderGroup, [0.045, 0.36, 0.032], h.plaid, [0, 0.36, -0.298], [TILT, 0, 0]);
      break;
    }

    case 'snowwhite': {
      // 白雪公主最经典的「高耸白色立领」！（正面背面都一眼认出！）
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.16, 0.18, 16, 1, true, -Math.PI * 0.65, Math.PI * 1.3),
        toonMat(0xffffff, { side: THREE.DoubleSide }),
      );
      collar.position.set(0, 0.60, -0.02);
      collar.rotation.x = 0.25;
      riderGroup.add(collar);

      // 蓝底红条纹蓬蓬泡泡袖！
      [-1, 1].forEach((side) => {
        ball(riderGroup, { r: 0.125, color: h.sleeve, pos: [side * 0.245, 0.49, -0.105], scale: [1.05, 0.92, 1.05] });
        box(riderGroup, [0.032, 0.10, 0.12], h.bow, [side * 0.31, 0.49, -0.105]);
      });
      // 红腰带与金饰边
      box(riderGroup, [0.38, 0.055, 0.04], h.bow, [0, 0.15, -0.245], [TILT, 0, 0]);
      box(riderGroup, [0.045, 0.28, 0.03], 0xffd43b, [0, 0.40, -0.278], [TILT, 0, 0]);
      break;
    }

    case 'spiderman': {
      // 高对比度红蓝战衣分区（两侧亮蓝腰腹 + 红色腰带）
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.09, 0.34, 0.22], h.blue, [side * 0.20, 0.29, -0.04], [TILT, 0, 0]);
      });
      // 醒目的胸前黑色蜘蛛标志 + 8 条蜘蛛腿！
      ball(riderGroup, { r: 0.052, color: 0x111118, pos: [0, 0.37, -0.295], scale: [0.85, 1.35, 0.3] });
      [-1, 1].forEach((side) => {
        [0.75, 0.25, -0.25, -0.75].forEach((tilt) => {
          rod(riderGroup, [0, 0.37, -0.30], [side * 0.12, 0.37 + tilt * 0.12, -0.285], 0.007, 0x111118);
        });
      });
      // 背面经典大号红/黑蜘蛛标志（骑行背影视角帅爆！）
      ball(riderGroup, { r: 0.072, color: 0x111118, pos: [0, 0.36, 0.195], scale: [0.9, 1.25, 0.3] });
      [-1, 1].forEach((side) => {
        [0.65, 0.2, -0.2, -0.65].forEach((tilt) => {
          rod(riderGroup, [0, 0.36, 0.20], [side * 0.145, 0.36 + tilt * 0.14, 0.185], 0.0085, 0x111118);
        });
      });
      break;
    }

    case 'ultraman': {
      // 经典奥特曼对称红色胸甲与肩甲条纹 + 背面红纹！
      [-1, 1].forEach((side) => {
        // 红色大肩甲
        ball(riderGroup, { r: 0.128, color: h.stripe, pos: [side * 0.23, 0.46, -0.11], scale: [0.82, 0.92, 0.95] });
        // 胸前经典对称红胸板
        box(riderGroup, [0.11, 0.28, 0.045], h.stripe, [side * 0.125, 0.38, -0.272], [TILT, 0, -side * 0.16]);
        // 背面经典红色双条纹
        box(riderGroup, [0.10, 0.34, 0.04], h.stripe, [side * 0.11, 0.35, 0.18], [TILT, 0, side * 0.1]);
      });
      // 胸口金属镶边 + 发光蓝水晶彩色计时器！
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.018, 8, 20), toonMat(0xb8c4d4));
      bezel.position.set(0, 0.36, -0.292);
      bezel.rotation.x = TILT;
      riderGroup.add(bezel);
      ball(riderGroup, {
        r: 0.064, color: h.timer, pos: [0, 0.36, -0.302],
        scale: [1, 1, 0.55], emissive: h.timer, emissiveIntensity: 0.95,
      });
      break;
    }

    case 'elsa': {
      // 冰雪女王抹胸水晶领口 + 闪耀冰蓝雪花胸饰 + 透明冰纱肩饰
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        glossMat(h.gem, { emissive: h.gem, emissiveIntensity: 0.7 }),
      );
      crystal.position.set(0, 0.43, -0.278);
      crystal.scale.set(0.85, 1.35, 0.45);
      riderGroup.add(crystal);

      [-1, 1].forEach((side) => {
        ball(riderGroup, {
          r: 0.075, color: h.cape, pos: [side * 0.22, 0.50, -0.10],
          scale: [1.0, 0.72, 0.95], transparent: true, opacity: 0.85,
        });
      });
      break;
    }

    default:
      break;
  }
}

import * as THREE from 'three';
import { toonMat, glossMat } from './toon.js';

/**
 * 明星骑手（kind: 'hero'）的建模。
 *
 * 和动物骑手共用同一套「骑在车上」的骨架（RiderRig 负责身体、四肢、车），
 * 这里只造两样动物版没有的东西：
 *   · buildHeroHead —— 头。每位角色靠发型 / 脸谱 / 耳角三样东西认人，
 *     所以每一笔都围绕「缩到 40px 还认得出是谁」来取舍。
 *   · buildHeroGear —— 身上的配件（裙摆、警徽、背带、胸口计时器、闪电尾巴）。
 *     披风要飘，交给 RiderRig 的 scarfSegs。
 *
 * 坐标约定全游戏一致：脸朝 -Z，头中心在原点，颅骨半径 0.30
 * （和兔子/猫骑手同一量级，换角色时车上的比例不会突然变）。
 *
 * 材质只用 toonMat。别在这里用高 metalness 的 glossMat ——
 * 缩略图与赛道都没有环境贴图，metalness 一高就掉成一块深灰：
 * 奥特曼的银头会变成炭黑色，「银红战甲」直接读不出来。
 * 想要金属感就用「浅色 toon + 一小块更亮的高光片」。
 */

/** 一颗贴上去的球：脸、腮、鼻子、耳朵、头发几乎全由它拼成 */
function ball(parent, o) {
  const {
    r = 0.05,
    color = 0xffffff,
    pos = [0, 0, 0],
    scale = [1, 1, 1],
    seg = 14,
    gloss = null,
    emissive = null,
  } = o;
  const mat = gloss
    ? glossMat(color, {
      ...gloss,
      emissive: emissive ?? 0x000000,
      emissiveIntensity: emissive != null ? 0.45 : 0,
    })
    : toonMat(color, {
      emissive: emissive ?? 0x000000,
      emissiveIntensity: emissive != null ? 0.55 : 0,
    });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2)), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** 一块扁平的方片：眉毛、嘴巴、眼镜带、背带 */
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

/** 两点之间的一根细杆：蛛网线、发丝 */
function rod(parent, p1, p2, radius, color, opts = {}) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, 6),
    toonMat(color, opts),
  );
  m.position.copy(v1).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(m);
  return m;
}

/**
 * 一只卡通眼。
 *
 * 眼睛是「这是谁」的第二强信号（第一是发型/轮廓），所以做成可配置的：
 * 白眼球 + 虹膜 + 瞳孔 + 高光四层，任何一层给 null 就不画。
 * 皮卡丘那种黑豆眼直接 base = 黑色、iris/pupil 都不给。
 *
 * z 的排布是这里唯一容易错的地方：眼球是压扁的球（z 半径 = r·0.62），
 * 虹膜如果也放在球心附近就会被整颗眼白吞掉 —— 正面看只剩一个白圆圈，
 * 角色立刻失去眼神。所以虹膜必须往外顶（-0.42r），瞳孔再往前一点（-0.5r），
 * 让它们从眼球表面凸出来。
 */
function addEye(parent, o) {
  const {
    x = 0,
    y = 0,
    z = -0.25,
    r = 0.075,
    scale = [0.92, 1.05, 0.62],
    base = 0xffffff,
    iris = null,
    irisScale = 0.66,
    pupil = null,
    pupilScale = 0.4,
    outline = null,
    glow = false,
    rotZ = 0,
    glint = true,
  } = o;

  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.z = rotZ;
  parent.add(g);

  // 外圈（蜘蛛侠/奥特曼的黑边）往后收一点，否则会从正面盖住整颗眼白
  if (outline != null) {
    ball(g, {
      r: r * 1.16,
      color: outline,
      pos: [0, 0, 0.016],
      scale: [scale[0] * 1.04, scale[1] * 1.04, 0.3],
    });
  }

  ball(g, { r, color: base, pos: [0, 0, 0], scale, gloss: { roughness: 0.16, metalness: 0 } });

  if (iris != null) {
    ball(g, {
      r,
      color: iris,
      pos: [0, 0, -r * 0.4],
      scale: [scale[0] * irisScale, scale[1] * irisScale, 0.42],
      gloss: { roughness: 0.12, metalness: 0 },
      emissive: glow ? iris : null,
    });
  }
  if (pupil != null) {
    ball(g, {
      r,
      color: pupil,
      pos: [0, 0, -r * 0.5],
      scale: [scale[0] * pupilScale, scale[1] * pupilScale, 0.34],
      gloss: { roughness: 0.1, metalness: 0 },
    });
  }
  if (glint) {
    ball(g, {
      r: r * 0.16,
      color: 0xffffff,
      pos: [-r * 0.26, r * 0.32, -r * 0.62],
      scale: [1, 1, 0.5],
      gloss: { roughness: 0.05, metalness: 0 },
    });
  }
  return g;
}

/** 一张「人类的嘴」：一小块深色弧面，够读出来是在笑 */
function addMouth(parent, { y = -0.13, z = -0.275, w = 0.075, color = 0x8a4a4a }) {
  ball(parent, { r: 0.05, color, pos: [0, y, z], scale: [w / 0.05, 0.28, 0.3] });
}

// ── 每位角色 ────────────────────────────────────────────────

/** 尼克（狐狸警官）：橙狐狸 + 大三角耳黑耳尖 + 绿眼睛 + 奶油口鼻 + 警服 */
function buildNick(head, h, ears) {
  ball(head, { r: 0.3, color: h.skin, scale: [0.95, 1.02, 0.95] });

  // 口鼻：狐狸的浅色下半张脸是它和普通猫最大的区别。
  // 做成一整块向前伸的奶油色鼓包，盖住下巴到鼻尖，
  // 不要再往两颊贴独立的小白球 —— 那会在脸上留下两个白线圈。
  ball(head, { r: 0.19, color: h.cream, pos: [0, -0.105, -0.155], scale: [1.06, 0.88, 1.12] });
  ball(head, { r: 0.125, color: h.cream, pos: [0, -0.055, -0.275], scale: [1.0, 0.8, 0.8] });
  ball(head, {
    r: 0.046, color: 0x1b1b22, pos: [0, -0.045, -0.37], scale: [1.3, 0.9, 0.8], gloss: { roughness: 0.16, metalness: 0 },
  });
  addMouth(head, { y: -0.135, z: -0.303, w: 0.05, color: 0x6d3a2a });

  [-1, 1].forEach((side) => {
    addEye(head, {
      x: side * 0.118, y: 0.055, z: -0.242, r: 0.075,
      iris: h.eye, pupil: 0x14161f, rotZ: -side * 0.08,
    });
    // 眉毛：两道斜挑的黑线，狐狸的「坏笑」全靠它
    box(head, [0.1, 0.022, 0.024], 0x2a2320, [side * 0.12, 0.155, -0.238], [0, 0, side * 0.22]);
    // 耳朵根部的位置留一点深色绒毛，把大耳朵和头连起来
    ball(head, { r: 0.07, color: h.skin, pos: [side * 0.19, 0.19, -0.05], scale: [0.8, 0.8, 0.7] });
  });

  // 耳朵：狐狸的立耳又大又尖，是全脸最大的剪影特征
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.185, 0.235, -0.005);
    pivot.rotation.z = -side * 0.3;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.108, 0.29, 5), toonMat(h.skin));
    outer.position.y = 0.14;
    outer.castShadow = true;
    pivot.add(outer);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.115, 5), toonMat(h.tip));
    tip.position.y = 0.25;
    pivot.add(tip);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.165, 5), toonMat(h.cream));
    inner.position.set(0, 0.105, -0.032);
    pivot.add(inner);
    pivot.userData = { heroEar: true, baseX: 0.06, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

/** 光头强：锃亮大脑袋 + 圆鼻头 + 一圈胡茬 + 反光背心 */
function buildQiqiang(head, h) {
  ball(head, { r: 0.305, color: h.skin, scale: [1.0, 1.06, 0.97] });
  // 光头的高光：头顶偏左上的一小片浅色，代替金属材质做出「亮」
  ball(head, { r: 0.2, color: 0xffe2c2, pos: [-0.06, 0.16, -0.16], scale: [1.0, 0.8, 0.35] });
  // 胡茬：很浅的一圈，只在下巴最底。
  //
  // 这一位不要做成络腮胡 —— 光头强的形象是「干净的光头 + 大红鼻头 + 黄马甲」，
  // 一圈深棕的胡子会把他读成另一个人（渲染图里就变成了一位戴草帽的大叔）。
  // 颜色压到接近肤色，只留一点点「没刮干净」的暗示。
  const jawY = -0.255;
  const jawR = Math.sqrt(0.305 * 0.305 - jawY * jawY);
  for (let i = 0; i < 5; i++) {
    const a = (i / 4 - 0.5) * 1.5;
    ball(head, {
      r: 0.068,
      color: 0xd8ab86,
      pos: [Math.sin(a) * jawR, jawY, -Math.cos(a) * jawR],
      scale: [1.0, 0.45, 1.0],
    });
  }
  // 鼻头：全脸第二个识别点，又圆又红
  ball(head, { r: 0.078, color: h.nose, pos: [0, -0.038, -0.28], scale: [1.05, 0.98, 1.0] });
  addMouth(head, { y: -0.145, z: -0.30, w: 0.055, color: 0x7a3b2e });

  [-1, 1].forEach((side) => {
    addEye(head, {
      x: side * 0.105, y: 0.085, z: -0.272, r: 0.05,
      base: h.eye, scale: [0.95, 1.0, 0.6],
    });
    // 粗眉毛：老实人的脸靠这两道压低的黑杠撑起来
    box(head, [0.115, 0.03, 0.028], h.brow, [side * 0.108, 0.155, -0.262], [0, 0, -side * 0.12]);
    // 耳朵
    ball(head, { r: 0.06, color: h.skin, pos: [side * 0.292, -0.012, 0.0], scale: [0.42, 0.8, 0.6] });
  });
}

/** 皮卡丘：黄身子 + 黑耳尖 + 红脸蛋 + 闪电尾巴（尾巴在 gear 里） */
function buildPikachu(head, h, ears) {
  ball(head, { r: 0.3, color: h.skin, scale: [1.0, 0.96, 0.94] });

  // 红脸蛋：压到嘴角两侧、稍微靠外，太高会像贴了两颗糖
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.082, color: h.cheek, pos: [side * 0.205, -0.098, -0.185], scale: [1, 0.9, 0.3] });
  });

  [-1, 1].forEach((side) => {
    addEye(head, {
      x: side * 0.112, y: 0.05, z: -0.258, r: 0.056,
      base: h.eye, scale: [0.9, 1.05, 0.55],
    });
  });
  ball(head, { r: 0.017, color: 0x1b1b22, pos: [0, -0.028, -0.297], scale: [1.4, 0.9, 0.7] });
  // 「w」嘴：两段小斜片拼出来，比一条横线更萌
  [-1, 1].forEach((side) => {
    box(head, [0.036, 0.013, 0.014], 0x3a2a22, [side * 0.021, -0.082, -0.288], [0, 0, side * 0.5]);
  });

  // 耳朵：长，黑尖占上端约三分之一 —— 黑尖短了就变成兔子。
  // 黑尖用一颗从耳尖往下扣的球，而不是再接一段同宽的胶囊：
  // 两根同宽胶囊对接会在交界处露出一圈深色的缝，看起来像耳朵上绑了黑胶带。
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.15, 0.235, 0.005);
    pivot.rotation.z = -side * 0.34;
    const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.26, 6, 10), toonMat(h.skin));
    outer.position.y = 0.16;
    outer.castShadow = true;
    pivot.add(outer);
    // 耳尖：一颗略粗的扁球扣在胶囊顶端，包住顶盖
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), toonMat(h.tip));
    tip.position.y = 0.3;
    tip.scale.set(1, 1.55, 1);
    pivot.add(tip);
    pivot.userData = { heroEar: true, baseX: 0.04, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

/** 小黄人：竖长脑袋 + 单只护目镜 + 背带裤 */
function buildMinion(head, h) {
  ball(head, { r: 0.3, color: h.skin, scale: [0.94, 1.12, 0.94] });

  // 护目镜：银色圆环 + 白镜片 + 棕色虹膜。
  // 环用 torus 正对 -Z —— 圆环的轮廓才是「护目镜」，用球拼不出来
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.125, 0.032, 10, 24),
    toonMat(h.goggle),
  );
  ring.position.set(0, 0.03, -0.243);
  head.add(ring);
  // 镜带：贴着脑袋两侧绕过去的一圈细带。
  // 别用一根长条横着插 —— 那会从侧面伸出一根黑棍子
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.135, color: h.strap, pos: [side * 0.16, 0.03, 0.02], scale: [0.42, 0.17, 0.9] });
  });
  ball(head, { r: 0.115, color: 0xffffff, pos: [0, 0.03, -0.252], scale: [1, 1, 0.3], gloss: { roughness: 0.1, metalness: 0 } });
  ball(head, { r: 0.058, color: h.eye, pos: [0, 0.03, -0.283], scale: [1, 1, 0.4], gloss: { roughness: 0.1, metalness: 0 } });
  ball(head, { r: 0.03, color: 0x14161f, pos: [0, 0.03, -0.293], scale: [1, 1, 0.4] });
  ball(head, { r: 0.016, color: 0xffffff, pos: [-0.024, 0.056, -0.302], scale: [1, 1, 0.5] });

  // 大嘴 + 两颗门牙
  ball(head, { r: 0.06, color: 0x5a3428, pos: [0, -0.168, -0.242], scale: [2.0, 0.5, 0.32] });
  box(head, [0.085, 0.034, 0.03], 0xfffdf3, [0, -0.158, -0.268]);

  // 头顶三根毛
  [-0.045, 0, 0.045].forEach((x, i) => {
    rod(head, [x, 0.325, 0.0], [x * 2.0, 0.4 - (i === 1 ? 0 : 0.03), 0.02], 0.006, h.hair);
  });
}

/** 白雪公主：黑发红蝴蝶结 + 白领 + 蓝胸衣 + 黄裙 */
function buildSnowWhite(head, h) {
  ball(head, { r: 0.3, color: h.skin, scale: [0.98, 1.04, 0.96] });

  // 头发：黑发。她的发色够深，不存在「糊成一片」的问题，
  // 但球冠的极角一样不能大：包到眼睛下方就成了黑头盔。
  // 收在 0.42π，只盖头顶到发际线；「长发」由刘海 + 两鬓两片发交代。
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.315, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.42),
    toonMat(h.hair),
  );
  cap.position.set(0, 0.02, 0.022);
  head.add(cap);
  ball(head, { r: 0.26, color: h.hair, pos: [0, 0.0, 0.1], scale: [0.98, 1.0, 0.72] });
  // 刘海：额前的黑发，中间低两侧高，形成「心形脸」的上缘
  ball(head, { r: 0.165, color: h.hair, pos: [0, 0.175, -0.155], scale: [1.0, 0.36, 0.68] });
  // 两鬓的发片：落到颧骨以下、耳朵的位置
  [-1, 1].forEach((side) => {
    ball(head, {
      r: 0.13, color: h.hair, pos: [side * 0.24, -0.115, 0.035], scale: [0.5, 1.35, 0.78],
    });
  });

  // 蝴蝶结：戴在头顶偏前，必须超出球冠表面，否则会被头发吞掉
  const bowY = 0.30;
  const bowZ = -0.135;
  [-1, 1].forEach((side) => {
    const wing = ball(head, {
      r: 0.082, color: h.bow, pos: [side * 0.082, bowY, bowZ], scale: [1.2, 0.66, 0.4],
    });
    wing.rotation.z = side * 0.32;
  });
  ball(head, { r: 0.034, color: h.bow, pos: [0, bowY, bowZ], scale: [1, 1, 0.8] });

  [-1, 1].forEach((side) => {
    addEye(head, {
      x: side * 0.115, y: 0.045, z: -0.248, r: 0.076,
      iris: h.eye, irisScale: 0.52, pupil: 0x181818, rotZ: -side * 0.06,
    });
    // 睫毛：眼尾两撮小黑片
    box(head, [0.046, 0.013, 0.013], 0x201a26, [side * 0.19, 0.082, -0.228], [0, 0, -side * 0.55]);
    box(head, [0.04, 0.012, 0.013], 0x201a26, [side * 0.198, 0.052, -0.224], [0, 0, -side * 0.35]);
    // 腮红
    ball(head, { r: 0.05, color: 0xffb3bd, pos: [side * 0.2, -0.085, -0.205], scale: [1, 0.6, 0.26] });
    ball(head, { r: 0.045, color: h.skin, pos: [side * 0.295, -0.012, 0.0], scale: [0.36, 0.8, 0.55] });
  });
  ball(head, { r: 0.05, color: h.lip, pos: [0, -0.152, -0.258], scale: [1.0, 0.55, 0.4] });
}

/** 蜘蛛侠：红面罩 + 蛛网 + 白色大眼 */
function buildSpiderMan(head, h) {
  ball(head, { r: 0.3, color: h.mask, scale: [0.98, 1.05, 0.96] });

  // 蛛网：两道环 + 八根辐条。
  // 环用压扁的 torus 贴在脸的弧面上；辐条只画八根，
  // 多了在 40px 上就只剩一团黑
  const ringZ = -0.262;
  [0.085, 0.158].forEach((rad) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0055, 6, 26), toonMat(h.web));
    ring.position.set(0, 0.0, ringZ);
    ring.scale.set(1, 1, 0.45);
    head.add(ring);
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r1 = 0.07;
    const r2 = 0.168;
    rod(
      head,
      [Math.cos(a) * r1, Math.sin(a) * r1, ringZ + 0.004],
      [Math.cos(a) * r2, Math.sin(a) * r2, ringZ + 0.004],
      0.0045,
      h.web,
    );
  }

  // 眼睛：白色大眼，一圈细黑边，整体向外上挑。
  //
  // 「上宽下尖」的意思是整只眼往外上翘，不是把椭圆做窄 ——
  // 窄椭圆 + 大角度旋转会变成两条斜着的细缝，看起来是一对生气的猫眼，
  // 不是蜘蛛侠的面罩眼。角度收到 0.3，椭圆给宽（0.66 × 0.82），
  // 才是「一对又大又白的眼睛，外眼角往上挑」。
  const eyeR = 0.1;
  [-1, 1].forEach((side) => {
    const g = new THREE.Group();
    g.position.set(side * 0.118, 0.045, -0.262);
    g.rotation.z = -side * 0.3;
    head.add(g);

    // 黑边：比眼白大一圈，只露出一圈轮廓
    ball(g, { r: eyeR, color: 0x101014, pos: [0, 0, 0.004], scale: [0.7, 0.9, 0.1] });
    // 眼白
    ball(g, {
      r: eyeR, color: h.eye, pos: [0, 0, -0.006], scale: [0.62, 0.8, 0.1],
      gloss: { roughness: 0.12, metalness: 0 }, emissive: 0xffffff,
    });
  });
}

/** 奥特曼：银头 + 红头镖 + 发光黄眼 + 腮红线 */
function buildUltraman(head, h) {
  // 银：浅灰 toon + 头顶一块更亮的高光片。
  // metalness 在这里会把头压成深灰（没有环境贴图），别用
  ball(head, { r: 0.3, color: h.skin, scale: [1.0, 1.06, 0.98] });
  ball(head, { r: 0.2, color: 0xffffff, pos: [-0.06, 0.15, -0.19], scale: [1.0, 0.85, 0.32] });

  // 头镖：头顶一柄红色中央鳍，从额头竖到脑后。
  // 用扁三棱锥（3 边、z 压扁），侧面是一道刃，正面是一条红线
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.34, 3), toonMat(h.crest));
  crest.position.set(0, 0.31, 0.01);
  crest.rotation.x = -0.2;
  crest.rotation.y = Math.PI / 2;
  crest.scale.set(1, 1, 0.36);
  crest.castShadow = true;
  head.add(crest);
  // 鳍的后根，把额头和头镖连成一体
  box(head, [0.032, 0.12, 0.2], h.crest, [0, 0.235, 0.11], [0.5, 0, 0]);

  [-1, 1].forEach((side) => {
    // 发光黄眼：压扁的杏仁形。奥特曼没有眼白和瞳孔，只有两个发光的椭圆。
    // 外面那圈深色底托的 z 半径要给小（0.2 → 实际 0.019），
    // 否则它自己的正面会盖到黄眼上，看起来是两只灰色的眼睛。
    ball(head, {
      r: 0.098, color: 0x6b7078, pos: [side * 0.12, 0.055, -0.268], scale: [0.94, 0.58, 0.16],
    });
    ball(head, {
      r: 0.086, color: h.eye, pos: [side * 0.12, 0.055, -0.276], scale: [0.92, 0.5, 0.16],
      emissive: h.eye,
    });
    // 颞部红线：一小段竖条，贴在太阳穴上（眼睛外上方的侧面）。
    //
    // 两个坐标都很敏感：x 太靠里它就成了腮红（跑进鼻翼和嘴角之间，
    // 正面看是两撇红胡子）；y 太长它会一路拖到下巴，像挂着两串红辣椒。
    // 所以 x 推到 0.275（贴住侧面），y 高度压到 ±0.05 的短条。
    ball(head, { r: 0.05, color: h.stripe, pos: [side * 0.275, 0.055, -0.095], scale: [0.3, 0.62, 0.4] });
    // 耳侧的小银片：必须贴到头的侧面靠后（z 为正），
    // 放到 z=-0.02 就会落在颧骨上，正面看是一块贴错位置的白斑
    ball(head, { r: 0.05, color: 0xf0f3f7, pos: [side * 0.29, -0.045, 0.06], scale: [0.38, 0.7, 0.56] });
  });
  // 嘴：一道细黑线。z 必须比脸表面更靠外（-0.30），
  // 放在 -0.272 会沉进颅骨里，正面完全看不见
  box(head, [0.085, 0.012, 0.016], 0x4a4f57, [0, -0.15, -0.302]);
}

/** 艾莎：银金辫子 + 冰晶皇冠 + 蓝眼睛 + 冰蓝裙 */
function buildElsa(head, h) {
  ball(head, { r: 0.3, color: h.skin, scale: [0.97, 1.04, 0.96] });

  // 头发：浅蓝球冠 + 额前刘海 + 两鬓长发 + 后脑长发。
  //
  // 这一位最容易做成「光头」或「戴了顶头盔」，两个原因都踩过：
  //   · 球冠极角给太大（0.52π ≈ 94°），它会包到眼睛下方，像一顶头盔；
  //   · 发色和肤色太近，整颗头糊成一个浅色球，读成光头。
  //
  // 所以球冠收到 0.40π（只盖住头顶到发际线），脸完整露出来；
  // 「有头发」靠刘海和两鬓来交代 —— 那是两片明确有边界的头发，
  // 而不是靠一颗把脸包起来的壳。发色也用偏冷的银蓝，和暖调肤色拉开。
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.315, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.4),
    toonMat(h.hair),
  );
  cap.position.set(0, 0.02, 0.028);
  head.add(cap);
  // 后脑与披在身后的长发
  ball(head, { r: 0.285, color: h.hair, pos: [0, -0.02, 0.1], scale: [1.02, 1.12, 0.76] });
  // 刘海：额前一整片，两道弧一高一低 —— 这是「她有头发」最直接的一句话，
  // 位置压在额头顶（y≈0.19）而不再往上，才不会和球冠重叠成一坨
  ball(head, { r: 0.17, color: h.hair, pos: [0, 0.175, -0.155], scale: [1.0, 0.36, 0.7] });
  ball(head, { r: 0.115, color: h.hair, pos: [-0.06, 0.205, -0.2], scale: [0.9, 0.28, 0.55] });
  // 两鬓长发，落到腮以下
  [-1, 1].forEach((side) => {
    ball(head, { r: 0.115, color: h.hair, pos: [side * 0.245, -0.09, 0.03], scale: [0.46, 1.25, 0.8] });
  });

  // 辫子：一串越往下越细的球，搭在左肩上。挂在头组里才会随头点动
  const braid = new THREE.Group();
  braid.position.set(-0.25, -0.06, -0.02);
  head.add(braid);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    ball(braid, {
      r: 0.068 - t * 0.028,
      color: i % 2 ? h.hair : h.hairDark,
      pos: [t * 0.04, -t * 0.36, t * 0.05],
      scale: [1, 1.2, 0.92],
    });
  }

  // 皇冠：一圈细环 + 三根尖 + 一颗冰晶，压在前额发际线上
  const tiara = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.016, 6, 22, Math.PI * 1.05),
    toonMat(h.tiara),
  );
  tiara.position.set(0, 0.235, -0.055);
  tiara.rotation.x = Math.PI / 2 - 0.3;
  tiara.rotation.z = Math.PI * 0.47;
  head.add(tiara);
  [-0.08, 0, 0.08].forEach((x, i) => {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, i === 1 ? 0.085 : 0.05, 4), toonMat(h.tiara));
    spike.position.set(x, 0.265 + (i === 1 ? 0.008 : 0), -0.175);
    head.add(spike);
  });
  ball(head, {
    r: 0.028, color: h.gem, pos: [0, 0.275, -0.2], scale: [1, 1.5, 0.8], emissive: h.gem,
  });

  [-1, 1].forEach((side) => {
    addEye(head, {
      x: side * 0.115, y: 0.045, z: -0.248, r: 0.074,
      iris: h.eye, irisScale: 0.6, pupil: 0x18202a, rotZ: -side * 0.05,
    });
    box(head, [0.04, 0.011, 0.012], 0xdcc99f, [side * 0.178, 0.088, -0.232], [0, 0, -side * 0.5]);
    ball(head, { r: 0.045, color: 0xf6c6c6, pos: [side * 0.2, -0.085, -0.202], scale: [1, 0.55, 0.24] });
  });
  ball(head, { r: 0.042, color: h.lip, pos: [0, -0.15, -0.256], scale: [1.0, 0.5, 0.4] });
}

const HERO_HEADS = {
  nick: buildNick,
  qiqiang: buildQiqiang,
  pikachu: buildPikachu,
  minion: buildMinion,
  snowwhite: buildSnowWhite,
  spiderman: buildSpiderMan,
  ultraman: buildUltraman,
  elsa: buildElsa,
};

/**
 * 造一颗明星骑手的头。
 * @returns {{head: THREE.Group, ears: THREE.Group[]}}
 *   ears 里的每一组都带 userData.heroEar，RiderRig.update 会用它换一套
 *   更轻的抖动（动物耳那套 0.24 的前倾角会把长耳朵甩成天线）。
 */
export function buildHeroHead(riderCfg) {
  const head = new THREE.Group();
  const ears = [];
  const build = HERO_HEADS[riderCfg.id];
  if (build) build(head, riderCfg.hero, ears);
  else ball(head, { r: 0.3, color: riderCfg.colors.body || 0xf2c99b });
  return { head, ears };
}

/**
 * 身上的配件。头在 buildHeroHead 里，这里是脖子以下。
 *
 * 坐标很关键：躯干是一颗半径 0.23 的胶囊，中心 (0, 0.30, -0.05)、
 * 绕 X 前倾 0.30 弧度，所以它正面在 y≈0.35 处的表面大约在 z = -0.31。
 * 配件如果按「看着差不多」放在 -0.24，就会整个陷进躯干里 ——
 * 渲染出来胸口什么都没有，还以为是材质问题。
 * 下面每一件都按前倾轴算过：胸口中线 z≈-0.30，肩部 z≈-0.29。
 *
 * 全部挂在 riderGroup 上（和躯干、四肢同一坐标），
 * 倾身与跳跃时它们才会跟着动，不会有配件「贴在空气里」。
 */
export function buildHeroGear(riderCfg, riderGroup) {
  const h = riderCfg.hero;
  // 躯干前倾 0.30 弧度，胸口的配件跟着转同样的角度才贴面
  const TILT = -0.3;

  // 裙摆（白雪公主 / 艾莎）：开口朝下的圆锥，罩住大腿根。
  // 骑姿下裙摆盖住座垫前方是对的，裙摆本来就该垂下来
  if (h.skirt != null) {
    const skirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.42, 16, 1, true),
      toonMat(h.skirt, { transparent: true, opacity: 0.97, side: THREE.DoubleSide }),
    );
    skirt.position.set(0, -0.02, 0.0);
    skirt.castShadow = true;
    riderGroup.add(skirt);
  }

  switch (riderCfg.id) {
    case 'nick': {
      // 警徽 + 领带：两件小东西就能把「橙色狐狸」变成「警长」
      ball(riderGroup, {
        r: 0.048, color: h.badge, pos: [-0.115, 0.42, -0.29], scale: [1, 1.15, 0.3],
      });
      box(riderGroup, [0.055, 0.22, 0.03], h.tie, [0, 0.5, -0.275], [TILT, 0, 0]);
      // 肩章：警服最好认的一处
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.11, 0.035, 0.1], h.badge, [side * 0.2, 0.53, -0.15], [TILT, 0, 0]);
      });
      break;
    }
    case 'qiqiang': {
      // 反光背心：躯干是黄色的，靠两条竖向反光条和中间的拉链区分出来
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.038, 0.34, 0.025], 0xe8ecf2, [side * 0.105, 0.36, -0.285], [TILT, 0, 0]);
      });
      box(riderGroup, [0.045, 0.36, 0.028], h.plaid, [0, 0.36, -0.30], [TILT, 0, 0]);
      // 背心领口：一圈橙色，把红衬衫和黄背心分开
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.05, 0.2, 0.03], h.vest, [side * 0.17, 0.42, -0.27], [TILT, 0, side * 0.18]);
      });
      break;
    }
    case 'pikachu': {
      // 闪电尾巴：从臀后一路往后上方折三次。
      //
      // 这里唯一不能出错的是「接在身体上」。尾巴根必须先埋进躯干后缘
      // （躯干半径 0.23、中心 z≈-0.05，后缘在 z≈+0.23），
      // 所以根的 z 起点定 0.16、第一个节块紧贴它，后面才往 0.3 / 0.45 爬。
      // 早先整组从 z=0.32 起步、节块之间又留了空隙，渲染出来是三四块
      // 悬在身体后面的黄色积木 —— 完全读不出是一条尾巴。
      const tail = new THREE.Group();
      tail.position.set(0, 0.2, 0.16);
      riderGroup.add(tail);
      const tailMat = toonMat(h.bolt);
      // [dx, 宽度, dz, 绕 y]
      [[0.0, 0.13, 0.02, 0], [-0.055, 0.16, 0.13, 0.5], [0.05, 0.13, 0.24, -0.45]].forEach(([x, w, z, ry], i) => {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, 0.13), tailMat);
        seg.position.set(x, i * 0.13, z);
        seg.rotation.y = ry;
        seg.rotation.z = 0.12;
        seg.castShadow = true;
        tail.add(seg);
      });
      // 尾巴根部的褐色带子，压在第一节点块上
      box(tail, [0.105, 0.075, 0.11], 0x8a5a2e, [0, 0.005, 0.015]);
      break;
    }
    case 'minion': {
      // 背带裤：前胸方片 + 两根肩带 + 口袋 + 两粒扣
      box(riderGroup, [0.30, 0.30, 0.055], h.overalls, [0, 0.33, -0.288], [TILT, 0, 0]);
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.068, 0.30, 0.05], h.overalls, [side * 0.145, 0.47, -0.245], [TILT, 0, side * 0.12]);
      });
      box(riderGroup, [0.135, 0.1, 0.022], 0x24437f, [0, 0.35, -0.315], [TILT, 0, 0]);
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.042, 0.042, 0.022], 0x1b1b22, [side * 0.125, 0.585, -0.235], [TILT, 0, 0]);
      });
      break;
    }
    case 'snowwhite': {
      // 白色泡泡袖 + 红腰带 + 胸衣的蓝白分界
      [-1, 1].forEach((side) => {
        ball(riderGroup, { r: 0.105, color: 0xffffff, pos: [side * 0.235, 0.5, -0.115], scale: [1, 0.8, 1] });
      });
      box(riderGroup, [0.40, 0.055, 0.03], h.bow, [0, 0.15, -0.255], [TILT, 0, 0]);
      // 胸前红色饰边（白雪的上衣是蓝底 + 红边）
      box(riderGroup, [0.05, 0.28, 0.03], h.bow, [0, 0.42, -0.29], [TILT, 0, 0]);
      break;
    }
    case 'spiderman': {
      // 胸口蜘蛛：一颗黑球 + 六条细腿
      ball(riderGroup, { r: 0.052, color: 0x121218, pos: [0, 0.36, -0.298], scale: [0.85, 1.3, 0.3] });
      [-1, 1].forEach((side) => {
        [0.55, 0.0, -0.55].forEach((tilt) => {
          rod(
            riderGroup,
            [0, 0.36, -0.305],
            [side * 0.105, 0.36 + tilt * 0.11, -0.29],
            0.006,
            0x121218,
          );
        });
      });
      // 胸口的蛛网：两道压扁的环，红底黑线
      [0.1, 0.16].forEach((rad) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.005, 6, 20), toonMat(0x121218));
        ring.position.set(0, 0.42, -0.272);
        ring.rotation.x = TILT;
        riderGroup.add(ring);
      });
      break;
    }
    case 'ultraman': {
      // 胸口的能量计时器：蓝色发光球，是全身上下唯一该亮的东西
      ball(riderGroup, {
        r: 0.07, color: h.timer, pos: [0, 0.3, -0.3], scale: [1, 1.15, 0.5], emissive: h.timer,
      });
      // 肩上的红色肩甲：红色应该落在「肩关节」这个拐角上。
      //
      // 早先做成胸口两道竖纹，正面看是两条红杠贴在锁骨下方 ——
      // 既不像胸甲，也不像披风，只是两块飘着的东西。
      // 奥特曼的红最认得出的是肩膀和手臂上那几道，所以套在肩球上。
      [-1, 1].forEach((side) => {
        ball(riderGroup, {
          r: 0.115, color: h.stripe, pos: [side * 0.225, 0.45, -0.12], scale: [0.7, 0.85, 0.85],
        });
      });
      break;
    }
    case 'elsa': {
      // 胸前的冰晶挂饰 + 肩上两片雪花
      ball(riderGroup, {
        r: 0.036, color: h.gem, pos: [0, 0.44, -0.295], scale: [1, 1.4, 0.4], emissive: h.gem,
      });
      [-1, 1].forEach((side) => {
        ball(riderGroup, { r: 0.065, color: h.cape, pos: [side * 0.225, 0.53, -0.1], scale: [1, 0.7, 0.9] });
      });
      break;
    }
    default:
      break;
  }
}

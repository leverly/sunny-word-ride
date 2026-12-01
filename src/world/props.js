import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMat, glossMat } from './toon.js';

// ── 路边道具工厂 ────────────────────────────────────────────────
//
// 上一版所有道具共用 `0.85 + Math.random() * 0.55` 一个缩放，于是 0.9 米高的
// 蘑菇和 4.4 米高的小屋在画面里体积相当，「近小远大」的层次完全消失 ——
// 这就是玩家看到「大小一模一样」的根因，不是错觉。
//
// 现在拆成两件事：
//   · 尺寸 = 种类 × 距离带 决定的「目标世界高度」，见 PROP_TYPES[type].size
//   · 细节 = 每个道具自己的建模，能做多细就做多细，不再用缩放去补救体量
//
// 几何与材质全部走缓存（同一种蘑菇在全场共用一套），但每个道具实例仍是
// 独立的 Group，方便各自摆位、缩放、回收后重新抽签。

// 距离带：离路中心的距离（世界单位）。路面半宽 6.2，所以 near 贴着路肩。
export const PROP_BANDS = {
  near: [7.2, 10.0],
  mid: [10.0, 15.5],
  far: [15.5, 24.5],
};

// ── 缓存 ──
const _mats = new Map();
const _geos = new Map();

/** 材质缓存：颜色 + 发光 + 光泽一起做键，全场景同规格的材质只建一次。 */
function M(color, o = {}) {
  const key = `m|${color}|${o.emissive ?? 0}|${o.ei ?? 0}|${o.gloss ? 1 : 0}|${o.rough ?? ''}|${o.metal ?? ''}|${o.transparent ? 1 : 0}|${o.opacity ?? 1}|${o.side ?? ''}`;
  let m = _mats.get(key);
  if (!m) {
    m = o.gloss
      ? glossMat(color, {
        emissive: o.emissive, emissiveIntensity: o.ei,
        roughness: o.rough, metalness: o.metal,
        transparent: o.transparent, opacity: o.opacity,
      })
      : toonMat(color, {
        emissive: o.emissive, emissiveIntensity: o.ei,
        transparent: o.transparent, opacity: o.opacity, side: o.side,
      });
    _mats.set(key, m);
  }
  return m;
}

/** 星球大气光晕：加色混合 + 只画背面，形成一圈柔和的边光。 */
function halo(color) {
  const key = `halo|${color}`;
  let m = _mats.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.2,
      side: THREE.BackSide, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    _mats.set(key, m);
  }
  return m;
}

const key3 = (a, b, c) => `${a}:${b}:${c}`;

const cone = (r, h, seg = 9) => keyed(`c:${key3(r, h, seg)}`, () => new THREE.ConeGeometry(r, h, seg));
const cyl = (rt, rb, h, seg = 8) => keyed(`y:${rt}:${rb}:${h}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const box = (w, h, d) => keyed(`b:${key3(w, h, d)}`, () => new THREE.BoxGeometry(w, h, d));
const sph = (r, ws = 10, hs = 8) => keyed(`s:${key3(r, ws, hs)}`, () => new THREE.SphereGeometry(r, ws, hs));
const sphHalf = (r, ws = 14, hs = 10) => keyed(`h:${key3(r, ws, hs)}`, () => new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, Math.PI * 0.56));
const torus = (r, tube, seg, arc) => keyed(`t:${r}:${tube}:${seg}:${arc}`, () => new THREE.TorusGeometry(r, tube, 8, seg, arc));
const octa = (r) => keyed(`o:${r}`, () => new THREE.OctahedronGeometry(r, 0));

function keyed(key, make) {
  let g = _geos.get(key);
  if (!g) { g = make(); _geos.set(key, g); }
  return g;
}

/** 往 group 里塞一个网格。pos / rot 是三元数组，scale 可以是数字或三元数组。 */
function add(g, geometry, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = null, shadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale !== null) {
    if (typeof scale === 'number') m.scale.setScalar(scale);
    else m.scale.set(scale[0], scale[1], scale[2]);
  }
  m.castShadow = shadow;
  g.add(m);
  return m;
}

function darken(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return c.getHex();
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ────────────────────────────────────────────────────────────────
// 静态合批：一件道具的所有不动部件 → 1 个 Mesh。
//
// 第一版按材质分组合并，但「每种颜色一个材质」= 每种颜色一次 draw，
// 一栋小屋十几个颜色就是十几条 draw call —— 等于没合。
// 改成顶点色：把每个部件的颜色烘进 position 旁的 color 属性，
// 整件道具共用一个 vertexColors 材质，所以真的只剩 1 条。
//
// 代价：石材/玻璃这两种「光泽材质」没法并进来（它们在 toon 之外走 Standard），
// 所以属性表里按「是否光泽」再分一次组，一栋小屋是 2 条、而不是 1 条。
//
// 约定：需要动的部分打成子 Group 并标 userData.dynamic = true，
// 且必须是道具 Group 的直接子节点（合批时整棵子树跳过，原样保留）。
// ────────────────────────────────────────────────────────────────
function bakeStatic(group) {
  group.updateMatrixWorld(true);
  const dynamic = new Set(group.children.filter((c) => c.userData.dynamic));
  if (!dynamic.size && group.children.length === 1 && group.children[0].isMesh) return;

  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const buckets = new Map();
  const doomed = [];

  group.traverse((o) => {
    if (!o.isMesh) return;
    for (let p = o; p && p !== group; p = p.parent) if (dynamic.has(p)) return;

    // 只合 toon 材质：它是场景的绝对主力，颜色可以安全转成顶点色。
    // gloss / basic / halo 各有自己的光照模型，单独按材质并。
    //
    // 带自发光的 toon（窗户、灯笼、晶体）必须按 emissive 单独成桶：
    // 它们的颜色走顶点色没问题，但发光只能挂在材质上，混进普通桶就全灭了。
    const isToon = o.material?.isMeshToonMaterial;
    const emissiveKey = isToon && o.material.emissiveIntensity > 0
      ? `|e${o.material.emissive.getHexString()}|${o.material.emissiveIntensity}`
      : '';
    const key = isToon ? `toon${emissiveKey}` : o.material.uuid;
    let b = buckets.get(key);
    if (!b) {
      b = { mat: o.material, isToon, geos: [], cast: false };
      buckets.set(key, b);
    }

    let gg = o.geometry;
    // 索引 / 非索引混在一起 mergeGeometries 会直接报错，统一转成非索引；
    // 已经是非索引的必须 clone —— 缓存里的几何是全场景共用的，绝不能就地改。
    gg = gg.index ? gg.toNonIndexed() : gg.clone();
    gg.applyMatrix4(rel.copy(inv).multiply(o.matrixWorld));

    if (isToon) {
      // 颜色 × 顶点色 = 最终颜色；材质本体设为白色，各种颜色全走顶点属性。
      //
      // Color.r/g/b 已经是线性工作空间的值（setHex 内部做过 sRGB→linear），
      // 顶点色属性不做色彩空间解码，所以直接塞进去就是对的口径。
      // 之前多标了一次 SRGBColorSpace，等于把线性值又当 sRGB 解了一遍，整体暗一档。
      const c = o.material.color;
      const n = gg.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
      }
      gg.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }

    b.geos.push(gg);
    b.cast = b.cast || o.castShadow;
    doomed.push(o);
  });

  doomed.forEach((o) => o.parent && o.parent.remove(o));

  buckets.forEach((b) => {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    b.geos.forEach((g2) => { if (g2 !== merged) g2.dispose(); });
    if (!merged) return;
    const mat = b.isToon
      ? (b.mat.emissiveIntensity > 0 ? mergedToonMat(b.mat.emissive, b.mat.emissiveIntensity) : mergedToonMat())
      : b.mat;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = b.cast;
    mesh.userData.owned = true;   // 这件几何是本实例独有的，切主题时要销毁
    group.add(mesh);
  });
}

// 顶点色合批后的共享材质：按「发光色 + 强度」复用，颜色全在顶点属性里。
const _mergedMats = new Map();
function mergedToonMat(emissive = 0x000000, ei = 0) {
  const key = `${emissive}|${ei}`;
  let m = _mergedMats.get(key);
  if (!m) {
    m = toonMat(0xffffff, { vertexColors: true, emissive, emissiveIntensity: ei });
    m.userData.shared = true;
    _mergedMats.set(key, m);
  }
  return m;
}

// ────────────────────────────────────────────────────────────────
// 松树（森林 / 星空雪松）
// 变体：纤细 slim、标准 full、矮胖 stout
// ────────────────────────────────────────────────────────────────
function makePine(snowy) {
  const variant = pick(snowy ? ['slim', 'full', 'full'] : ['slim', 'full', 'full', 'stout']);
  const slim = variant === 'slim';
  const stout = variant === 'stout';

  const g = new THREE.Group();
  const barkMat = M(snowy ? 0x6a4b39 : 0x8d5524);

  const trunkH = slim ? 1.9 : stout ? 1.15 : 1.5;
  const trunkR = slim ? 0.17 : stout ? 0.34 : 0.26;

  add(g, cyl(trunkR * 0.8, trunkR, trunkH, 7), barkMat, [0, trunkH / 2, 0]);

  // 断枝桩：两截斜插在树干上的枯枝，免得树干像个车床件
  [-1, 1].forEach((s, i) => {
    add(g, cyl(0.05, 0.09, 0.34, 6), barkMat,
      [s * trunkR * 0.85, trunkH * (0.45 + i * 0.2), 0], [0, 0, s * 1.15]);
  });

  const tiers = slim ? 4 : 3;
  const baseR = slim ? 1.45 : stout ? 2.2 : 1.85;
  const tierH = slim ? 1.5 : stout ? 1.35 : 1.45;
  const y0 = trunkH * 0.72;
  const cols = snowy ? [0x6fd0d8, 0xa9ecf6, 0xdff7ff] : [0x1f9e50, 0x2ec96b, 0x4be07e];

  let apex = 0;
  for (let i = 0; i < tiers; i++) {
    const t = i / Math.max(1, tiers - 1);
    const r = baseR * (1 - t * 0.52);
    const h = tierH * (1 - t * 0.14);
    const y = y0 + i * tierH * 0.8 + h / 2;
    const col = cols[Math.min(i, cols.length - 1)];
    add(g, cone(r, h, 9), M(col), [0, y, 0], [0, i % 2 ? 0.24 : -0.12, 0]);
    apex = y + h / 2;

    // 裙边：锥底一圈小锥，破掉「三个正圆锥叠罗汉」的死板
    const skirts = slim ? 3 : 4;
    for (let k = 0; k < skirts; k++) {
      const a = (k / skirts) * Math.PI * 2 + i * 1.3;
      add(g, cone(r * 0.3, h * 0.34, 6), M(col),
        [Math.cos(a) * r * 0.74, y - h * 0.38, Math.sin(a) * r * 0.74]);
    }

    if (snowy) {
      // 雪滴：每层垂下两三颗雪球，冬天才不像「蓝色的普通松树」
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + i * 0.8;
        add(g, sph(0.15 - i * 0.02, 8, 6), M(0xffffff),
          [Math.cos(a) * r * 0.8, y - h * 0.4, Math.sin(a) * r * 0.8]);
      }
    }
  }

  if (snowy) {
    add(g, cone(0.3, 0.34, 7), M(0xffffff), [0, apex + 0.02, 0]);
    add(g, sph(0.13, 8, 6), M(0xdcf6ff, { emissive: 0x8fe6ff, ei: 0.6 }), [0, apex + 0.34, 0]);
    apex += 0.55;
  } else {
    // 树顶红果：森林主题的一个小记忆点
    add(g, sph(0.15, 8, 6), M(0xe0413f), [0, apex + 0.06, 0]);
    apex += 0.28;
  }

  g.userData.height = apex;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 蘑菇：伞面压扁 + 菌褶 + 丛生小蘑菇
// ────────────────────────────────────────────────────────────────
function makeMushroom() {
  const g = new THREE.Group();
  const capCol = pick([0xff4d6d, 0xff8a3d, 0xf4468f, 0x7c5cff]);
  const capMat = M(capCol);
  const gillMat = M(0xe8cdb4);
  const stemMat = M(0xfff4e0);
  const dotMat = M(0xffffff);

  const one = (x, z, s, dots) => {
    const capY = 0.95 * s;
    const cap = add(g, sphHalf(0.54, 14, 10), capMat, [x, capY, z], [0, 0, 0], [s, s * 0.82, s]);
    cap.castShadow = true;
    add(g, cyl(0.5 * s, 0.5 * s, 0.05 * s, 14), gillMat, [x, capY - 0.02 * s, z]);
    add(g, cyl(0.17 * s, 0.23 * s, 0.92 * s, 10), stemMat, [x, 0.46 * s, z]);
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * Math.PI * 2 + 0.4;
      const rr = 0.55 * s * (0.4 + Math.random() * 0.5);
      add(g, sph(0.11 * s, 8, 6), dotMat,
        [x + Math.cos(a) * rr, capY + 0.3 * s, z + Math.sin(a) * rr]);
    }
  };

  one(0, 0, 1, 5);
  // 丛生：两颗小蘑菇挤在脚边，单棵蘑菇看着太像标本
  one(0.62, 0.24, 0.56, 3);
  one(-0.5, -0.3, 0.42, 2);

  g.userData.height = 1.32;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 棒棒糖：螺旋纹盘面 + 糖纸蝴蝶结
// ────────────────────────────────────────────────────────────────
function makeLollipop() {
  const g = new THREE.Group();
  const col = pick([0xff5d8f, 0xffbe0b, 0x38b6ff, 0x9b5de5, 0x00f5d4]);
  const stickMat = M(0xfffaf0);
  const candyMat = M(col, { gloss: true, rough: 0.22, metal: 0.1 });

  add(g, cyl(0.11, 0.11, 3.5, 8), stickMat, [0, 1.75, 0]);

  // 盘面：主体 + 三圈错位的白色螺旋（不用贴图，纯几何，近看也是立体的）
  add(g, cyl(1.22, 1.22, 0.4, 20), candyMat, [0, 3.75, 0], [Math.PI / 2, 0, 0]);
  const spiralMat = M(0xfffdf5);
  for (let i = 0; i < 3; i++) {
    add(g, torus(0.3 + i * 0.3, 0.075, 16, Math.PI * 1.55), spiralMat,
      [0, 3.75, 0.21], [0, 0, i * 2.1]);
    add(g, torus(0.3 + i * 0.3, 0.075, 16, Math.PI * 1.55), spiralMat,
      [0, 3.75, -0.21], [0, 0, i * 2.1 + 1.2]);
  }
  add(g, sph(0.14, 8, 6), spiralMat, [0, 3.75, 0.22]);

  // 糖纸蝴蝶结：棍子顶端两片拧起来的糖纸，一眼看出是「糖果」不是「路牌」
  [-1, 1].forEach((s) => {
    add(g, sph(0.2, 8, 6), M(0xfff0f5), [s * 0.26, 2.92, 0], [0, 0, s * 0.5], [1.25, 0.85, 0.8]);
  });
  add(g, cyl(0.07, 0.07, 0.3, 6), M(0xffd166), [0, 2.9, 0]);

  g.userData.height = 4.32;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 糖果树：拐杖糖条纹树干 + 三团树冠 + 挂着的糖粒
// ────────────────────────────────────────────────────────────────
function makeCandyTree() {
  const g = new THREE.Group();
  const trunkMat = M(0xfffaf0);
  const stripeMat = M(0xe0413f);
  const cols = [0xff85a1, 0xffd166, 0x72efdd, 0xc77dff];

  const trunkH = 2.2;
  add(g, cyl(0.26, 0.34, trunkH, 10), trunkMat, [0, trunkH / 2, 0]);
  // 拐杖糖条纹：四道略大半径的短环，比贴图便宜也比贴图清楚
  for (let i = 0; i < 4; i++) {
    add(g, cyl(0.3 - i * 0.014, 0.31 - i * 0.014, 0.16, 10), stripeMat,
      [0, 0.35 + i * 0.5, 0], [0, 0, 0.34]);
  }

  // 树冠：三团大小不一的球，主色 + 两团同色系，避免「一个圆球插在棍上」
  const mainCol = pick(cols);
  const blobs = [
    [0, 3.35, 0, 1.5],
    [-0.85, 2.85, 0.35, 0.92],
    [0.82, 2.95, -0.3, 0.8],
  ];
  blobs.forEach(([x, y, z, r], i) => {
    add(g, sph(r, 14, 12), M(i === 0 ? mainCol : darken(mainCol, 1.08)),
      [x, y, z], [0, 0, 0], [1, 0.94, 1]);
  });

  // 挂在树冠上的糖粒
  const candyMat = M(pick(cols));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.6;
    const rr = 1.35;
    const y = 2.4 + (i % 3) * 0.35;
    add(g, cyl(0.02, 0.02, 0.42, 4), M(0xffffff), [Math.cos(a) * rr, y + 0.2, Math.sin(a) * rr], [0, 0, 0], null, false);
    add(g, sph(0.17, 8, 6), candyMat, [Math.cos(a) * rr, y, Math.sin(a) * rr]);
  }

  // 树下两颗掉落的糖
  add(g, sph(0.17, 8, 6), candyMat, [0.55, 0.17, 0.5]);
  add(g, sph(0.13, 8, 6), M(cols[1]), [-0.5, 0.13, 0.42]);

  g.userData.height = 4.9;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 包装糖果：两头收口的糖纸 + 中间缠绳
// ────────────────────────────────────────────────────────────────
function makeWrappedCandy() {
  const g = new THREE.Group();
  const col = pick([0xff5d8f, 0x38b6ff, 0xffbe0b, 0x9b5de5, 0x2ec46a]);
  const bodyMat = M(col, { gloss: true, rough: 0.3, metal: 0.12 });
  const wrapMat = M(0xfff3f8);

  const body = add(g, sph(0.5, 14, 12), bodyMat, [0, 0.58, 0], [0, 0, Math.PI / 2], [1.45, 1, 1]);
  body.castShadow = true;

  // 两端糖纸：圆锥向外拧出去
  [-1, 1].forEach((s) => {
    add(g, cone(0.34, 0.62, 10), wrapMat, [s * 0.88, 0.58, 0], [0, 0, s * Math.PI / 2]);
    add(g, sph(0.1, 8, 6), M(0xffd166), [s * 1.16, 0.58, 0]);
  });

  // 中段缠绳 + 两道压痕
  add(g, cyl(0.52, 0.52, 0.1, 14), wrapMat, [0, 0.58, 0], [0, 0, Math.PI / 2]);
  [-0.3, 0.3].forEach((x) => {
    add(g, cyl(0.5, 0.5, 0.04, 14), M(0xffffff), [x, 0.58, 0], [0, 0, Math.PI / 2]);
  });

  g.userData.height = 1.18;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 小屋：出檐坡屋顶 + 烟囱炊烟 + 门窗花箱 + 门口篱笆
// 变体：平房 flat / 带阁楼 attic
// ────────────────────────────────────────────────────────────────
function makeCottage() {
  const g = new THREE.Group();
  const attic = Math.random() < 0.45;

  const wallCol = pick([0xfff3b0, 0xffcad4, 0xbde0fe, 0xcaffbf]);
  const roofCol = pick([0xff595e, 0x3a86ff, 0xff9f1c, 0x8338ec]);
  const wallMat = M(wallCol);
  const roofMat = M(roofCol);
  const trimMat = M(0xfffaf0);
  const woodMat = M(0x9c6644);
  const litMat = M(0xffe66d, { emissive: 0xffc300, ei: 0.42 });

  const wallH = attic ? 3.1 : 2.3;
  const wallW = 3.0;
  const wallD = 2.8;
  const roofH = attic ? 1.5 : 1.35;
  const over = 0.34;              // 出檐：屋顶比墙宽一圈，房子才有厚度
  const roofW = wallW + over * 2;
  const roofD = wallD + over * 2;

  add(g, box(wallW, wallH, wallD), wallMat, [0, wallH / 2, 0]);
  // 勒脚：墙根一圈深色，压住「悬空的盒子」感
  add(g, box(wallW + 0.08, 0.28, wallD + 0.08), M(darken(wallCol, 0.72)), [0, 0.14, 0]);

  // 坡屋顶：三棱柱（用 Shape 挤出），脊上再压一根脊梁
  const shape = new THREE.Shape();
  shape.moveTo(-roofW / 2, 0);
  shape.lineTo(roofW / 2, 0);
  shape.lineTo(0, roofH);
  shape.closePath();
  const roofGeo = keyed(`roof:${roofW}:${roofD}:${roofH}`, () => {
    const eg = new THREE.ExtrudeGeometry(shape, { depth: roofD, bevelEnabled: false });
    eg.translate(0, 0, -roofD / 2);
    return eg;
  });
  add(g, roofGeo, roofMat, [0, wallH, 0]);
  add(g, box(0.24, 0.16, roofD + 0.1), M(darken(roofCol, 0.8)), [0, wallH + roofH - 0.04, 0]);

  // 瓦条：两面各两道顺坡的窄条，屋顶不再是一块纯色斜面。
  // 必须沿坡面法线抬起来 —— 只加 +y 偏移的话，窄条的一半会戳出屋面，
  // 在屋脊附近看起来像一排台阶。
  const slope = Math.atan2(roofH, roofW / 2);
  const nx = Math.sin(slope) * 0.035;
  const ny = Math.cos(slope) * 0.035;
  [1, -1].forEach((side) => {
    [0.34, 0.68].forEach((t) => {
      add(g, box(0.1, 0.04, roofD - 0.06), M(darken(roofCol, 0.86)),
        [side * (roofW / 2) * (1 - t) + side * nx, wallH + roofH * t + ny, 0],
        [0, 0, -side * slope], null, false);
    });
  });

  // ── 正立面：门 + 门把手 + 两扇格子窗 + 窗台花箱 ──
  const fz = wallD / 2;
  add(g, box(0.66, 1.2, 0.1), woodMat, [0, 0.6, fz + 0.02]);
  add(g, sph(0.05, 8, 6), M(0xffd166, { emissive: 0xffaa00, ei: 0.5 }), [0.22, 0.68, fz + 0.09], [0, 0, 0], null, false);
  add(g, box(0.86, 0.1, 0.24), M(0xded2c4), [0, 0.05, fz + 0.14]);

  [-1.02, 1.02].forEach((x) => {
    add(g, box(0.62, 0.62, 0.08), trimMat, [x, 1.5, fz + 0.01]);
    add(g, box(0.46, 0.46, 0.1), litMat, [x, 1.5, fz + 0.04], [0, 0, 0], null, false);
    add(g, box(0.05, 0.46, 0.12), trimMat, [x, 1.5, fz + 0.05], [0, 0, 0], null, false);
    add(g, box(0.46, 0.05, 0.12), trimMat, [x, 1.5, fz + 0.05], [0, 0, 0], null, false);
    // 窗台花箱
    add(g, box(0.56, 0.14, 0.2), woodMat, [x, 1.16, fz + 0.1]);
    for (let i = 0; i < 3; i++) {
      add(g, sph(0.07, 6, 5), M([0xff7aa2, 0xffd166, 0xffffff][i]), [x - 0.17 + i * 0.17, 1.26, fz + 0.1], [0, 0, 0], null, false);
    }
  });

  // 侧面小圆窗
  add(g, cyl(0.2, 0.2, 0.1, 12), litMat, [wallW / 2 + 0.02, 1.7, 0.2], [0, 0, Math.PI / 2], null, false);
  add(g, torus(0.2, 0.045, 12, Math.PI * 2), trimMat, [wallW / 2 + 0.06, 1.7, 0.2], [0, Math.PI / 2, 0], null, false);

  // 门口篱笆：两根桩 + 一道横杆
  [-0.95, 0.95].forEach((x) => {
    add(g, cyl(0.06, 0.07, 0.62, 6), trimMat, [x, 0.31, fz + 0.62]);
  });
  add(g, box(1.9, 0.07, 0.07), trimMat, [0, 0.44, fz + 0.62]);

  // ── 烟囱 + 炊烟（炊烟是动态子树，合批时跳过）──
  //
  // 烟囱从坡面里长出来，所以底端要算在坡面上：横坐标 chimX 处的屋面高度
  // 是 wallH + roofH * (1 - |x| / (roofW/2))，忽略这一项烟囱就悬在半空里。
  const chimX = attic ? -0.9 : -0.86;
  const chimZ = -0.55;
  const slopeY = wallH + roofH * (1 - Math.abs(chimX) / (roofW / 2));
  const chimH = 1.15;
  const chimMid = slopeY - 0.18 + chimH / 2;
  const chimTop = slopeY - 0.18 + chimH;
  add(g, box(0.32, chimH, 0.32), M(0xd8cfc4), [chimX, chimMid, chimZ]);
  add(g, box(0.42, 0.1, 0.42), M(0xb9ada0), [chimX, chimTop + 0.05, chimZ]);

  const smoke = new THREE.Group();
  smoke.userData.dynamic = true;
  smoke.position.set(chimX, chimTop + 0.12, chimZ);
  const puffMat = M(0xffffff);
  const puffs = [];
  for (let i = 0; i < 3; i++) puffs.push(add(smoke, sph(0.2, 8, 6), puffMat));
  g.add(smoke);
  g.userData.animate = (t) => {
    puffs.forEach((p, i) => {
      const ph = (t * 0.5 + i / 3) % 1;
      const fade = ph > 0.78 ? Math.max(0, (1 - ph) / 0.22) : 1;
      p.position.set(Math.sin(ph * 4.2 + i) * 0.18, ph * 1.6, Math.cos(ph * 3.6) * 0.14);
      p.scale.setScalar((0.34 + ph * 1.05) * fade);
    });
  };

  // 高度取「屋脊」而不是烟囱顶：烟囱细，拿来定整体体量会让房子显矮。
  g.userData.height = wallH + roofH;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 风车：带框帆叶 + 塔身环廊 + 门窗
// ────────────────────────────────────────────────────────────────
function makeWindmill() {
  const g = new THREE.Group();
  const towerMat = M(0xfffaf0);
  const capMat = M(0xff595e);
  const woodMat = M(0xa8763f);
  const sailMat = M(0xfff6e0);

  const towerH = 5.0;
  add(g, cyl(0.62, 1.18, towerH, 12), towerMat, [0, towerH / 2, 0]);
  // 环廊：一圈外挑的木头平台，塔身立刻有了「能爬上去」的尺度感
  add(g, cyl(1.34, 1.34, 0.16, 14), woodMat, [0, towerH * 0.42, 0]);
  add(g, torus(1.3, 0.06, 16, Math.PI * 2), woodMat, [0, towerH * 0.42 + 0.12, 0], [Math.PI / 2, 0, 0], null, false);

  add(g, cone(0.92, 1.15, 12), capMat, [0, towerH + 0.5, 0]);
  add(g, sph(0.16, 8, 6), M(0xffd166, { emissive: 0xffaa00, ei: 0.4 }), [0, towerH + 1.14, 0]);

  // 门窗
  add(g, box(0.56, 1.0, 0.12), woodMat, [0, 0.5, 1.02], [-0.16, 0, 0]);
  [[1.35, 0.62], [2.6, 0.5]].forEach(([y, s]) => {
    add(g, box(s * 0.7, s * 0.7, 0.1), M(0xffe66d, { emissive: 0xffc300, ei: 0.42 }),
      [0, y, 0.95], [0, 0, 0], null, false);
  });

  // ── 帆叶（动态子树）──
  const hubY = towerH + 0.35;
  const blades = new THREE.Group();
  blades.userData.dynamic = true;
  blades.position.set(0, hubY, 0.78);
  add(blades, sph(0.24, 10, 8), woodMat);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    add(arm, box(0.1, 2.4, 0.1), woodMat, [0, 1.3, 0]);          // 主梁
    add(arm, box(0.56, 1.6, 0.05), sailMat, [0.34, 1.62, 0.02]);  // 帆布
    add(arm, box(0.6, 0.07, 0.07), woodMat, [0.34, 1.62, 0.06]);  // 横撑
    add(arm, box(0.07, 1.6, 0.07), woodMat, [0.34, 1.62, 0.06]);
    blades.add(arm);
  }
  g.add(blades);
  g.userData.animate = (t, dt) => { blades.rotation.z -= dt * 1.9; };

  g.userData.height = hubY + 2.6;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 水晶簇：主晶体 + 环绕碎晶
// ────────────────────────────────────────────────────────────────
function makeCrystal() {
  const g = new THREE.Group();
  const col = pick([0x5ef2ff, 0xc084fc, 0xff6bcb, 0x60a5fa]);
  const mat = M(col, { gloss: true, emissive: col, ei: 0.45, rough: 0.16, metal: 0.2 });

  const shards = [
    [0, 1.55, 0, 0.62, 3.1, 0],
    [-0.62, 1.05, 0.12, 0.4, 2.05, 0.26],
    [0.58, 0.92, -0.1, 0.36, 1.82, -0.22],
    [-0.2, 0.62, -0.5, 0.26, 1.2, 0.34],
    [0.28, 0.5, 0.52, 0.22, 0.95, -0.3],
  ];
  shards.forEach(([x, y, z, r, h, tilt], i) => {
    add(g, octa(r), mat, [x, y, z], [tilt, i * 0.7, tilt * 0.6], [1, h / (r * 2), 1]);
  });

  // 脚边碎晶：把「一簇晶体」的地面收口
  const chipMat = M(darken(col, 0.8), { gloss: true, emissive: col, ei: 0.3, rough: 0.25 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const rr = 0.85 + Math.random() * 0.35;
    add(g, octa(0.13 + Math.random() * 0.08), chipMat,
      [Math.cos(a) * rr, 0.14, Math.sin(a) * rr], [0, a, 0.3]);
  }

  g.userData.height = 3.1;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 星球：陨石坑 + 断环 + 绕行小卫星 + 大气光晕
// 悬浮物：几何以原点为中心，高度 = 直径，由 scenery 抬到空中。
// ────────────────────────────────────────────────────────────────
function makePlanet() {
  const g = new THREE.Group();
  const R = 1;
  const col = pick([0xff6b8b, 0x5ef2ff, 0xffd166, 0xa855f7]);

  // 光晕在自转子树之外：它是个球，跟着转看不出来，还白白多一次变换
  add(g, sph(R * 1.26, 14, 12), halo(col), [0, 0, 0], [0, 0, 0], null, false);

  const spin = new THREE.Group();
  spin.userData.dynamic = true;

  add(spin, sph(R, 20, 16), M(col, { emissive: col, ei: 0.24 }));
  // 陨石坑：压扁的深色小球贴在球面，边缘会自然消失在球体里。
  // 只压到 0.82：再深就成了纯黑圆点，夜间主题下像贴纸。
  const craterMat = M(darken(col, 0.82));
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * Math.PI * 2;
    const b = 0.3 + Math.random() * 1.1;
    const cr = new THREE.Mesh(sph(0.14 + Math.random() * 0.1, 8, 6), craterMat);
    cr.position.set(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)).multiplyScalar(R * 0.95);
    cr.lookAt(0, 0, 0);
    cr.scale.set(1, 1, 0.34);
    spin.add(cr);
  }
  g.add(spin);

  // 断环：三段弧错开，一块完整圆环看着像土星贴图，断开才有「碎屑」感
  const ring = new THREE.Group();
  ring.rotation.set(Math.PI * 0.44, 0.3, 0);
  const ringMat = M(0xfff3b0, { emissive: 0xffd166, ei: 0.32 });
  [[0, 2.1], [2.5, 1.7], [4.6, 1.4]].forEach(([start, len]) => {
    add(ring, torus(1.62, 0.1, 20, len), ringMat, [0, 0, 0], [0, 0, start]);
  });
  g.add(ring);

  // 绕行小卫星
  const pivots = [];
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Group();
    p.userData.dynamic = true;
    p.rotation.set(0.35 + i * 0.6, i * 2.1, 0.25);
    add(p, sph(0.15 - i * 0.04, 8, 6), M(i ? 0xdfe8ff : 0xffe9b0, { emissive: 0xffffff, ei: 0.15 }),
      [R * (1.95 + i * 0.55), 0, 0]);
    pivots.push(p);
    g.add(p);
  }

  g.userData.animate = (t, dt) => {
    spin.rotation.y += dt * 0.45;
    pivots.forEach((p, i) => { p.rotation.y += dt * (0.75 - i * 0.22); });
  };

  g.userData.height = R * 2;
  g.userData.airborne = true;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 类型表：尺寸规格 + 建造函数
// ────────────────────────────────────────────────────────────────
export const PROP_TYPES = {
  pine: {
    build: () => makePine(false),
    size: { near: [2.6, 3.8], mid: [4.8, 6.8], far: [6.5, 9.4] },
  },
  pineSnow: {
    build: () => makePine(true),
    size: { near: [2.8, 4.0], mid: [5.0, 7.0], far: [6.8, 9.6] },
  },
  mushroom: {
    build: makeMushroom,
    size: { near: [0.85, 1.35], mid: [1.15, 1.7] },
  },
  lollipop: {
    build: makeLollipop,
    size: { mid: [2.6, 3.6], far: [3.5, 4.8] },
  },
  candyTree: {
    build: makeCandyTree,
    size: { mid: [3.6, 5.0], far: [4.6, 6.4] },
  },
  wrappedCandy: {
    build: makeWrappedCandy,
    size: { near: [1.1, 1.7], mid: [1.6, 2.3] },
  },
  cottage: {
    build: makeCottage,
    size: { near: [3.4, 4.4], mid: [4.2, 5.8] },
  },
  windmill: {
    build: makeWindmill,
    size: { mid: [6.0, 7.6], far: [7.2, 9.6] },
  },
  crystal: {
    build: makeCrystal,
    size: { near: [1.8, 2.9], mid: [3.2, 4.8], far: [4.8, 7.0] },
  },
  planet: {
    build: makePlanet,
    // 直径 5.5–11 会让离路 12 的星球直径盖住半个天空（实测 8.85 就把词卡挡了），
    // 收到 4.2–8.0，靠「高度 + 数量」营造星空，而不是靠单个星球占满画面。
    size: { far: [4.2, 8.0] },
    airborne: true,
    altitude: [7.0, 13.5],
  },
};

// 每个主题、每个距离带里能出现哪些道具，权重决定疏密比例。
const THEME_POOLS = {
  forest: {
    near: [['mushroom', 3], ['pine', 1]],
    mid: [['pine', 4], ['mushroom', 1]],
    far: [['pine', 1]],
  },
  candy: {
    near: [['wrappedCandy', 3], ['mushroom', 1.4]],
    mid: [['lollipop', 2.2], ['candyTree', 2.2], ['wrappedCandy', 0.6]],
    far: [['candyTree', 1.4], ['lollipop', 0.6]],
  },
  town: {
    near: [['pine', 2], ['mushroom', 0.6]],
    mid: [['cottage', 2.4], ['pine', 1.2]],
    far: [['windmill', 1.1], ['cottage', 1], ['pine', 0.9]],
  },
  space: {
    near: [['crystal', 2], ['pineSnow', 0.5]],
    mid: [['crystal', 2], ['pineSnow', 1.6]],
    far: [['pineSnow', 1], ['crystal', 0.8], ['planet', 1.1]],
  },
};

/**
 * 抽一个道具并建好（已合批）。
 * 返回 { type, group }；group.userData 上带 height / animate / airborne。
 */
export function pickProp(style, band) {
  const pool = THEME_POOLS[style]?.[band] || THEME_POOLS.forest[band];
  const total = pool.reduce((s, e) => s + e[1], 0);
  let r = Math.random() * total;
  let type = pool[0][0];
  for (const [t, w] of pool) {
    if ((r -= w) <= 0) { type = t; break; }
  }

  const spec = PROP_TYPES[type];
  const group = spec.build();
  group.userData.type = type;
  group.userData.band = band;
  group.userData.height = group.userData.height || 1;
  group.userData.airborne = !!spec.airborne;
  bakeStatic(group);
  return { type, group };
}

/**
 * 按距离带重新抽一次尺寸 / 朝向。
 *
 * 回收时（道具跑到身后、绕回前方）也调用它：同一种道具不会以完全相同的大小
 * 和角度再出现一次，235 单位的循环周期就看不出来了。
 */
export function rerollPropSize(prop) {
  const spec = PROP_TYPES[prop.userData.type];
  if (!spec) return;
  const band = prop.userData.band;
  const range = spec.size[band] || Object.values(spec.size)[0];
  const target = range[0] + Math.random() * (range[1] - range[0]);
  const s = target / (prop.userData.height || 1);

  if (spec.airborne) {
    // 悬浮物不吃纵向抖动（球会被压扁），改抽高度
    prop.scale.setScalar(s);
    const [a0, a1] = spec.altitude || [6, 12];
    prop.userData.lift = a0 + Math.random() * (a1 - a0);
  } else {
    prop.scale.set(s, s * (0.9 + Math.random() * 0.24), s);
    prop.userData.lift = 0;
  }
  prop.rotation.y = Math.random() * Math.PI * 2;
  prop.userData.phase = Math.random() * Math.PI * 2;
}

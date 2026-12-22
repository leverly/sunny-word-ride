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
  const key = `m|${color}|${o.emissive ?? 0}|${o.ei ?? 0}|${o.gloss ? 1 : 0}|${o.rough ?? ''}|${o.metal ?? ''}|${o.transparent ? 1 : 0}|${o.opacity ?? 1}|${o.side ?? ''}|${!!o.vertexColors}`;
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
    m.vertexColors = !!o.vertexColors;
    m.userData.shared = true;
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
    m.userData.shared = true;
    _mats.set(key, m);
  }
  return m;
}

const key3 = (a, b, c) => `${a}:${b}:${c}`;

const cone = (r, h, seg = 9) => keyed(`c:${key3(r, h, seg)}`, () => new THREE.ConeGeometry(r, h, seg));
const cyl = (rt, rb, h, seg = 8) => keyed(`y:${rt}:${rb}:${h}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const box = (w, h, d) => keyed(`b:${key3(w, h, d)}`, () => new THREE.BoxGeometry(w, h, d));
const sph = (r, ws = 10, hs = 8) => keyed(`s:${key3(r, ws, hs)}`, () => new THREE.SphereGeometry(r, ws, hs));
const torus = (r, tube, seg, arc) => keyed(`t:${r}:${tube}:${seg}:${arc}`, () => new THREE.TorusGeometry(r, tube, 8, seg, arc));

function keyed(key, make) {
  let g = _geos.get(key);
  if (!g) { g = make(); _geos.set(key, g); }
  return g;
}

// 自下而上的截面：[半径, 高度, 颜色, 扭角]，也可按方位返回不同截面。
// 共用环上顶点以平滑法线；首尾零半径只生成一个极点，避免退化三角形。
function profile(segments, rings) {
  const xyz = [], colors = [], uv = [], indices = [];
  const color = new THREE.Color();
  let prev;
  rings.forEach((ring, row) => {
    const curr = [];
    const pole = Array.isArray(ring) && ring[0] === 0;
    for (let i = 0; i < (pole ? 1 : segments); i++) {
      const a = i * Math.PI * 2 / segments;
      const [r, y, tint, twist = 0] = typeof ring === 'function' ? ring(a, i) : ring;
      curr.push(xyz.length / 3);
      xyz.push(Math.sin(a + twist) * r, y, Math.cos(a + twist) * r);
      color.setHex(tint);
      colors.push(color.r, color.g, color.b);
      uv.push(i / segments, row / (rings.length - 1));
    }
    if (prev) {
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        if (prev.length > 1) indices.push(prev[i], prev[j], curr[i] ?? curr[0]);
        if (curr.length > 1) indices.push(prev[j] ?? prev[0], curr[j], curr[i]);
      }
    }
    prev = curr;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const painted = () => M(0xffffff, { vertexColors: true });
const sugar = () => M(0xffffff, { vertexColors: true, gloss: true, rough: 0.23, metal: 0.04 });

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

    // profile 已经在白色材质上画好渐变，保留其线性顶点色。
    if (isToon && !gg.hasAttribute('color')) {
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

  // Door and window pivots are construction guides only after their meshes are baked.
  for (const child of [...group.children]) {
    if (child.isGroup && !dynamic.has(child) && !child.children.length) group.remove(child);
  }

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
function pineTier(snowy, col, distant) {
  return keyed(`pine:${snowy}:${col}:${distant}`, () => {
    if (!snowy) {
      // Scalloped boughs with curled tips, a dark underside and lime-green new growth.
      const needles = (r, y, spread, tint) => a => {
        const tip = .5 + .5*Math.cos(6*a);
        const twist = .04 * Math.sin(3*a + .5);
        return [r + spread*(tip-.5) + twist*r, y + twist - .7*spread*tip,
          darken(tint, .76 + tip*.32), .1*y];
      };
      if (distant) return profile(12, [
        [0,.01,0x0a4a47], needles(.9,.15,.18,darken(col,.8)),
        needles(.55,.58,.09,col), [0,1.09,col],
      ]);
      return profile(18, [
        [0, .01, 0x0a4a47], needles(.76,.053,.18,darken(col,.46)),
        needles(.91,.15,.21,darken(col,.84)), needles(.895,.235,.20,darken(col,1.2)),
        needles(.59,.52,.105,col), needles(.3,.8,.05,darken(col,.83)), [0,1.09,col],
      ]);
    }
    const bough = (radius, y, depth, drop, tint) => (a, i) => {
      const tip = i % 2 === 0;
      const wave = Math.sin(3 * a + 0.5);
      return [radius * (1 + wave * 0.05) - (tip ? 0 : depth),
        y + 0.03 * wave - (tip ? drop : 0), tip ? tint : darken(tint, 0.8)];
    };
    const rings = [
      [0, -0.04, darken(col, 0.38)],
      bough(1, 0.1, 0.31, 0.19, darken(col, 0.75)),
    ];
    // 连成一片的雪檐翻卷包住枝头，下面留一条可辨认的深色针叶带。
    rings.push(bough(0.85, 0.2, 0.22, 0.14, col),
      bough(0.93, 0.21, 0.24, 0.14, 0xa4d9ed),
      bough(0.88, 0.3, 0.22, 0.14, 0xf5fcff),
      bough(0.54, 0.48, 0.09, 0.04, 0xffffff), [0, 1, 0xd9ecff]);
    return profile(16, rings);
  });
}

function makePine(snowy, distant = false) {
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
  const cols = snowy ? [0x277790, 0x3898ad, 0x57b9c3] : [0x16825c, 0x22ac67, 0x58cf72];

  let apex = 0;
  for (let i = 0; i < tiers; i++) {
    const t = i / Math.max(1, tiers - 1);
    const r = baseR * (1 - t * 0.52);
    const h = tierH * (1 - t * 0.14);
    const y = y0 + i * tierH * 0.8;
    const col = cols[Math.min(i, cols.length - 1)];
    add(g, pineTier(snowy, col, distant), painted(), [0, y, 0], [0, i * 1.17, 0], [r, h, r]);
    apex = y + h;
  }

  if (snowy) {
    add(g, cone(0.3, 0.34, 7), M(0xffffff), [0, apex + 0.02, 0]);
    add(g, sph(0.13, 8, 6), M(0xdcf6ff, { emissive: 0x8fe6ff, ei: 0.6 }), [0, apex + 0.34, 0]);
    apex += 0.55;
  } else {
    // Keep ground details on the two closest rows only.
    if (!distant) for (const side of [-1, 1]) {
      add(g, sph(1, 6, 4), M(side > 0 ? 0x55b444 : 0x87ce45),
        [side*trunkR*1.76,.1,.17], [0,0,side*.23], [.46,.32,.41]);
      add(g, sph(1, 6, 4), M(0xb55d2e),
        [side*baseR*.45,y0+.005,baseR*.49], [0,0,side*.16], [.097,.165,.097]);
    }
    apex += 0.28;
  }

  g.userData.height = apex;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 蘑菇：伞面压扁 + 菌褶 + 丛生小蘑菇
// ────────────────────────────────────────────────────────────────
// Roadside mushroom post office. Local +Z is the door, as on the timber cottages.
function mushroomPost() {
  const g = new THREE.Group();
  const paint = pick([0xeb5059, 0xde4468, 0xe96136]);
  const timber = M(0x784130);
  const cream = M(0xffefb2);
  const teal = M(0x138891);
  const roof = keyed(`post-roof:${paint}`, () => {
    const brim = (radius, y, tint) => a => [radius, y + .07*Math.sin(5*a), tint];
    return profile(24, [
      [0, -.28, 0x8a4229], [.95,-.25,0xefae63], brim(1.52,-.17,0xffebbc),
      brim(1.65,-.04,0xffce94), brim(1.67,.06,darken(paint,.65)),
      ...[1.35,1.1,.85,.6,.34].map(t => [1.66*Math.sin(t), 1.27*Math.cos(t), paint]),
      [0,1.27,darken(paint,1.23)],
    ]);
  });
  add(g, keyed('post-walls', () => profile(18, [
    [0,0,0xb66037], [1.04,0,0xa55735], [1.09,.21,0xe59255],
    [1.04,.25,0xffcd88], [.94,1.1,0xffefb3], [.93,1.67,0xffdb94], [1.08,1.92,0xb75730],
  ])), painted());
  add(g, roof, painted(), [0,2.09,0]);
  for (let i = 0; i < 12; i++) {
    const a = i*2.4, t = .32 + .91*Math.sqrt(i/12);
    const dx = Math.sin(a)*Math.sin(t), dz = Math.cos(a)*Math.sin(t);
    const r = i % 3 === 0 ? .198 : .128;
    const dot = add(g, sph(1,8,5), cream, [dx*1.63,2.09+Math.cos(t)*1.25,dz*1.63],
      [0,0,0], [r,.055,r]);
    dot.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),
      new THREE.Vector3(dx,Math.cos(t)*1.31,dz).normalize());
  }
  // The walls bulge at the foundation. Place all door pieces beyond that lip.
  const door = new THREE.Group();
  door.position.z = .045;
  g.add(door);
  add(door, box(.81,.96,.15), timber, [0,.5,.975]);
  add(door, cyl(.406,.406,.15,20), timber, [0,.98,.975], [Math.PI/2,0,0]);
  add(door, box(.66,.96,.09), teal, [0,.5,1.025]);
  add(door, cyl(.33,.33,.09,20), teal, [0,.98,1.025], [Math.PI/2,0,0]);
  add(door, torus(.145,.035,16), cream, [0,1,1.078]);
  add(door, cyl(.133,.133,.035,14), M(0xffbb31), [0,1,1.072], [Math.PI/2,0,0]);
  add(door, sph(.052,8,6), cream, [.21,.56,1.1]);
  add(door, box(1.06,.15,.46), timber, [0,.08,1.19]);
  for (const s of [-1,1]) {
    const window = new THREE.Group();
    g.add(window);
    window.rotation.y = s * 1.18;
    add(window, torus(.295,.065,16), timber,[0,1.04,.94]);
    add(window, cyl(.29,.29,.07,14), M(0xffb73e), [0,1.04,.93], [Math.PI/2,0,0]);
    add(window, box(.55,.05,.04), cream,[0,1.04,.99]);
    add(window, box(.05,.55,.04), cream,[0,1.04,.99]);
    add(window, box(.82,.14,.24), teal,[0,.65,.98]);
    for (let i=-1;i<=1;i++) {
      add(window, sph(.13,7,5), M(0x4baf53), [i*.22,.76,1.04]);
      add(window, sph(.082,7,5), i ? cream : M(0xff6385), [i*.23,.83,1.13]);
    }
  }
  // Two leaves sprout from the cap and lean toward the road.
  for (const s of [-1,1]) {
    add(g, sph(1,10,6), M(s>0 ? 0x8bcf45 : 0x37b363), [s*.21,3.47,0],
      [.2,0,-s*.98],[.17,.38,.09]);
  }
  g.userData.height = 3.77;
  return g;
}

function makeMushroom() {
  const g = new THREE.Group();
  const capCol = pick([0xff4d6d, 0xff8a3d, 0xf4468f, 0x7c5cff]);
  const cap = keyed(`cap:${capCol}`, () => {
    const rim = (r, y, tint) => (a) => [r + 0.015 * Math.sin(3 * a), y + 0.03 * Math.cos(4 * a), tint];
    return profile(20, [
      [0, -0.12, 0xa66444],
      (a, i) => [0.4, i % 2 ? -0.1 : -0.07, i % 2 ? 0xe0a979 : 0xffe4b7],
      rim(0.525, -0.055, 0xffebce), rim(0.56, -0.018, darken(capCol, 0.64)),
      ...[1.35, 1.1, 0.85, 0.6, 0.3].map(t => [0.56 * Math.sin(t), 0.42 * Math.cos(t), capCol]),
      [0, 0.42, darken(capCol, 1.2)],
    ]);
  });
  const stem = keyed('stem', () => profile(10, [
    [0, 0, 0xd39565], [0.2, 0, 0xe6b284], [0.25, 0.18, 0xffebca],
    [0.19, 0.45, 0xfff4df], [0.14, 0.74, 0xffe6c0], [0.2, 0.91, 0xc5885e],
  ]));
  const one = (x, z, s, dots) => {
    const hat = add(g, cap, painted(), [x, 0.9 * s, z], [0, 0, -0.22 * x - 0.05], s);
    add(g, stem, painted(), [x, 0, z], [0, 0, 0], s);
    // 斑点贴着菌盖的椭球切面，不在空中排一圈白球。
    for (let i = 0; i < dots; i++) {
      const a = i * 2.4 + x;
      const t = i === 0 ? 0.27 : 0.75 + (i % 2) * 0.32;
      const dir = new THREE.Vector3(Math.sin(a) * Math.sin(t), Math.cos(t), Math.cos(a) * Math.sin(t));
      const p = dir.clone().multiply(new THREE.Vector3(0.56, 0.42, 0.56));
      p.applyQuaternion(hat.quaternion).multiplyScalar(s).add(hat.position);
      dir.y *= 0.56 / 0.42;
      const r = (i % 2 ? 0.071 : 0.103) * s;
      const dot = add(g, sph(1, 7, 4), M(0xfff6da), p.toArray(), [0, 0, 0], [r, 0.032 * s, r]);
      dot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize().applyQuaternion(hat.quaternion));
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
  add(g, cyl(0.11, 0.11, 3.5, 8), stickMat, [0, 1.75, 0]);

  // 两面沿半径连续扭转，三股糖带在圆润的外沿汇合。浅浮雕让高光沿糖带走。
  const swirl = keyed(`swirl:${col}`, () => {
    const cream = 0xfff6e4;
    const face = (side) => Array.from({ length: 9 }, (_, k) => {
      const r = (k + 1) * 0.12;
      return (a, i) => [r, side * (0.31 - 0.093 * r * r + 0.016 * r * Math.cos(6 * a)),
        (i + 3) % 12 < 5 ? cream : col, 2.45 * r];
    });
    const rim = (y) => (a, i) => [y ? 1.185 : 1.22, y, (i + 3) % 12 < 5 ? cream : col, 2.72];
    return profile(36, [[0, -0.31, cream], ...face(-1), rim(-0.135), rim(0), rim(0.135),
      ...face(1).reverse(), [0, 0.31, cream]]);
  });
  add(g, swirl, sugar(), [0, 3.75, 0], [Math.PI / 2, 0, 0]);

  // 结扎在糖盘下方，而非藏在盘内。
  [-1, 1].forEach((s) => {
    add(g, sph(0.2, 8, 5), M(col), [s * 0.26, 2.39, 0], [0, 0, s * 0.46], [1.45, 0.85, 0.68]);
  });
  add(g, sph(0.16, 8, 5), M(0xffd166), [0, 2.34, 0]);

  g.userData.height = 4.32;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 糖果树：拐杖糖树干 + 三团覆有流动糖霜的树冠
// ────────────────────────────────────────────────────────────────
function makeCandyTree() {
  const g = new THREE.Group();
  const cane = keyed('cane', () => profile(16, Array.from({ length: 13 }, (_, k) =>
    (a, i) => [0.34 - k * 0.006, k * 0.18, i % 8 < 3 ? 0xe53357 : 0xfff9e9, k * 0.61])));
  add(g, cane, sugar());

  const [main, accent] = pick([[0xf65e94, 0xffb94c], [0xffac3f, 0xef6680],
    [0x42d5bc, 0xff859e], [0xa875ed, 0x54d8ce]]);
  const blobs = [
    [0, 3.35, 0, 1.5, main],
    [-0.93, 2.85, 0.36, 0.92, accent],
    [0.89, 2.95, -0.36, 0.85, accent],
  ];
  blobs.forEach(([x, y, z, r, col], i) => {
    const scoop = keyed(`scoop:${col}`, () => {
      const icing = (radius, h, tint) => (a) => [radius, h + 0.16 * Math.sin(5 * a) + 0.06 * Math.cos(3 * a), tint];
      return profile(20, [
        [0, -1, darken(col, 0.5)], [0.55, -0.84, darken(col, 0.75)], [0.88, -0.48, col],
        icing(0.98, 0.02, col), icing(1.02, 0.05, 0xffdfd3), icing(1.03, 0.14, 0xfffaf0),
        [0.87, 0.53, 0xfff5e6], [0.56, 0.83, 0xfffcf0], [0.3, 0.96, 0xfffcf0], [0, 1, 0xffffff],
      ]);
    });
    add(g, scoop, sugar(), [x, y, z], [0, i * 1.7, 0], [r, r * 0.94, r]);
  });

  g.userData.height = 4.9;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 包装糖果：圆鼓鼓的糖芯 + 拧紧后展开的褶纸
// ────────────────────────────────────────────────────────────────
function makeWrappedCandy() {
  const g = new THREE.Group();
  const col = pick([0xff5d8f, 0x38b6ff, 0xffbe0b, 0x9b5de5, 0x2ec46a]);
  const body = keyed(`bonbon:${col}`, () => {
    const rings = [[0.16, -0.67], [0.35, -0.57], [0.49, -0.42], [0.56, -0.22],
      [0.58, 0], [0.56, 0.22], [0.49, 0.42], [0.35, 0.57], [0.16, 0.67]];
    return profile(24, rings.map(([r, y]) => (a, i) => [r, y, i % 8 < 2 ? 0xfff6e3 : col, y * 1.25]));
  });
  add(g, body, sugar(), [0, 0.58, 0], [0, 0, Math.PI / 2]);
  const paper = keyed('wrapper', () => profile(14, [
    [0.2, 0.62, 0xffdfb1], [0.135, 0.7, 0xf1a036], [0.15, 0.77, 0xffdc6e],
    (a, i) => [i % 2 ? 0.22 : 0.36, i % 2 ? 1.13 : 1.21, i % 2 ? 0xffc6d5 : 0xfffaf3, 0.52],
    [0, 0.99, 0xf397b7],
  ]));
  [-1, 1].forEach(s => add(g, paper, sugar(), [0, 0.58, 0], [0, 0, s * Math.PI / 2]));

  g.userData.height = 1.18;
  return g;
}

// ────────────────────────────────────────────────────────────────
// 小屋：叠瓦坡屋顶 + 烟囱炊烟 + 门廊花箱 + 四面暖窗
// 变体：平房 flat / 带阁楼 attic
// ────────────────────────────────────────────────────────────────
function makeCottage() {
  const g = new THREE.Group();
  const attic = Math.random() < 0.45;

  const [wallCol, roofCol] = pick([[0xffdfac, 0xd35542], [0xffc6ac, 0x457c8b],
    [0xffedc5, 0xc86739], [0xffdaaf, 0x985274]]);
  const wallMat = M(wallCol);
  const trimMat = M(0xfff5dc);
  const woodMat = M(0x874635);
  const litMat = M(0xffd678, { emissive: 0xff9b31, ei: 0.48 });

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

  // 山墙与墙身齐平，只有瓦面挑出屋檐。每排瓦共用一块深色厚底，瓦片只需顶面。
  const gable = keyed(`gable:${wallH}`, () => {
    const shape = new THREE.Shape();
    shape.moveTo(-wallW / 2, 0);
    shape.lineTo(wallW / 2, 0);
    shape.lineTo(0, roofH);
    return new THREE.ExtrudeGeometry(shape, { depth: wallD, bevelEnabled: false }).translate(0, 0, -wallD / 2);
  });
  add(g, gable, wallMat, [0, wallH, 0]);
  const slope = Math.atan2(roofH, wallW / 2);
  const course = roofW / (8 * Math.cos(slope));
  const tile = keyed('tile', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const ridge = wallH + roofH;
  const edge = M(darken(roofCol, 0.54));
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      const d = (row + 0.5) * course;
      const x = side * d * Math.cos(slope);
      const y = ridge - d * Math.sin(slope);
      const rot = [0, 0, -side * (slope - 0.075)];
      add(g, box(course + 0.025, 0.12, roofD), edge, [x, y, 0], rot);
      const count = row % 2 ? 5 : 4;
      const w = roofD / count;
      for (let j = 0; j < count; j++) {
        const tint = darken(roofCol, [0.87, 1, 1.12][(row + j) % 3]);
        add(g, tile, M(tint), [x - 0.066 * Math.sin(rot[2]), y + 0.066 * Math.cos(rot[2]),
          (j + 0.5) * w - roofD / 2], rot, [course - 0.016, 1, w - 0.022], false);
      }
    }
  }
  add(g, box(0.26, 0.19, roofD + 0.1), M(roofCol), [0, ridge, 0]);

  const fz = wallD / 2;
  for (const side of [-1, 1]) {
    for (const z of [-fz, fz]) {
      add(g, box(0.13, wallH, 0.13), woodMat, [side * 1.46, wallH / 2, z]);
    }
  }
  add(g, box(0.91, 1.66, 0.16), trimMat, [0, 0.83, fz]);
  add(g, box(0.74, 1.55, 0.12), woodMat, [0, 0.775, fz + 0.06]);
  add(g, box(0.46, 0.34, 0.06), litMat, [0, 1.2, fz + 0.11]);
  add(g, sph(0.062, 6, 4), M(0xffc159), [0.22, 0.72, fz + 0.13]);
  add(g, box(1.08, 0.14, 0.46), M(0xd4af92), [0, 0.07, fz + 0.21]);

  // 道具会随机转向，侧墙和后墙也要有完整的窗框与挑出的窗台。
  function windowAt(x, z, yaw, front) {
    const y = attic ? 1.58 : 1.28;
    const panel = (w, h, d, dy, out, mat) => add(g, box(w, h, d), mat,
      [x + Math.sin(yaw) * out, y + dy, z + Math.cos(yaw) * out], [0, yaw, 0]);
    panel(0.78, 0.94, 0.1, 0, 0.01, woodMat);
    panel(0.62, 0.76, 0.08, 0, 0.055, litMat);
    panel(0.06, 0.78, 0.04, 0, 0.1, trimMat);
    panel(0.62, 0.06, 0.05, 0.06, 0.1, trimMat);
    panel(0.9, 0.12, 0.28, -0.49, 0.09, trimMat);
    if (front) {
      panel(0.73, 0.16, 0.2, -0.37, 0.2, M(0xb45c39));
      for (let i = -1; i <= 1; i++) {
        add(g, sph(0.105, 5, 3), M(i ? 0x58a04d : 0xed4354), [x + i * 0.21, y - 0.25, z + 0.21]);
      }
    } else {
      panel(1.22, 0.82, 0.05, 0, 0.026, M(0x4a8879));
    }
  }
  for (const side of [-1, 1]) {
    windowAt(side * 0.98, fz, 0, true);
    windowAt(side * wallW / 2, 0, side * Math.PI / 2, false);
  }
  windowAt(0, -fz, Math.PI, false);
  // 前后山墙共用贯通的圆窗。
  add(g, cyl(0.32, 0.32, wallD + 0.12, 12), woodMat, [0, wallH + 0.38, 0], [Math.PI / 2, 0, 0]);
  add(g, cyl(0.235, 0.235, wallD + 0.16, 12), litMat, [0, wallH + 0.38, 0], [Math.PI / 2, 0, 0]);

  // ── 烟囱 + 炊烟（炊烟是动态子树，合批时跳过）──
  //
  // 烟囱从坡面里长出来，所以底端要算在坡面上：横坐标 chimX 处的屋面高度
  // 是 wallH + roofH * (1 - |x| / (wallW/2))，忽略这一项烟囱就悬在半空里。
  const chimX = attic ? -0.9 : -0.86;
  const chimZ = -0.55;
  const slopeY = ridge - Math.abs(chimX) * Math.tan(slope);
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
  const mat = M(0xffffff, { vertexColors: true, gloss: true, emissive: col, ei: 0.16, rough: 0.15, metal: 0.12 });

  // 斜切肩面、暗色晶根和交替的高亮折面模拟内反射，不启用透射渲染或透明排序。
  function prism(sides) {
    return keyed(`prism:${col}:${sides}`, () => {
      const glint = new THREE.Color(col).lerp(new THREE.Color(0xeaffff), 0.68).getHex();
      const geo = profile(sides, [
        [0.74, -0.58, darken(col, 0.21)],
        (a, i) => [0.92, 0.22 + 0.075 * Math.sin(a), i % 2 ? glint : col],
        [0, 0.5, 0xf7ffff],
      ]).toNonIndexed();
      geo.computeVertexNormals();
      const colors = geo.attributes.color;
      for (let i = 0; i < colors.count; i++) {
        const k = [1, 0.58, 0.84, 1.12][Math.floor(i / 3) % 4];
        colors.setXYZ(i, colors.getX(i) * k, colors.getY(i) * k, colors.getZ(i) * k);
      }
      return geo;
    });
  }

  const shards = [
    [0, 1.55, 0, 0.62, 3.1, 0],
    [-0.62, 1.05, 0.12, 0.4, 2.05, 0.26],
    [0.58, 0.92, -0.1, 0.36, 1.82, -0.22],
    [-0.2, 0.62, -0.5, 0.26, 1.2, 0.34],
    [0.28, 0.5, 0.52, 0.22, 0.95, -0.3],
  ];
  shards.forEach(([x, y, z, r, h, tilt], i) => {
    add(g, prism(i < 3 ? 6 : 5), mat, [x, y, z], [tilt, i * 0.7, tilt * 0.6], [r, h, r]);
  });
  for (const side of [-1, 1]) {
    add(g, prism(4), mat, [side * 0.78, 0.17, side * 0.46], [0, 0.35, -side * 0.26], [0.2, 0.43, 0.2]);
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
    // 随机半径留在变换里，避免每次切场景都给几何缓存新增六个永久键。
    const radius = 0.14 + Math.random() * 0.1;
    const cr = new THREE.Mesh(sph(1, 8, 6), craterMat);
    cr.position.set(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)).multiplyScalar(R * 0.95);
    cr.lookAt(0, 0, 0);
    cr.scale.set(radius, radius, radius * 0.34);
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
    build: band => makePine(false, band === 'far'),
    size: { near: [2.6, 3.8], mid: [4.8, 6.8], far: [6.5, 9.4] },
  },
  pineSnow: {
    build: () => makePine(true),
    size: { near: [2.8, 4.0], mid: [5.0, 7.0], far: [6.8, 9.6] },
  },
  mushroomPost: {
    build: mushroomPost,
    size: { near: [2.9, 3.4], mid: [3.7, 4.6] },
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

/**
 * 按指定类型造一个道具（已合批）。
 *
 * 风景分段（scenery.js 的 THEME_ZONES）需要「这一段路只放小屋、下一段只放蘑菇」，
 * 所以类型由调用方决定，这里只负责把模型造好。
 */
export function makeProp(type, band) {
  const spec = PROP_TYPES[type];
  if (!spec) return null;
  const group = spec.build(band);
  group.userData.type = type;
  group.userData.height = group.userData.height || 1;
  group.userData.airborne = !!spec.airborne;
  bakeStatic(group);
  return group;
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
  // 路面会转弯：每帧再叠加赛道切线角，所以基础朝向单独存一份
  prop.userData.baseRot = prop.rotation.y;
  prop.userData.phase = Math.random() * Math.PI * 2;
}

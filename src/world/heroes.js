import * as THREE from 'three';
import { glossMat, makeCanvasTexture } from './toon.js';

/**
 * 8 位经典动画明星骑手 · 高拟真电影级 3D 建模工坊（脸朝 -Z，头中心在原点）
 * 涵盖：皮卡丘、尼克、小黄人、光头强、白雪公主、蜘蛛侠、奥特曼、艾莎
 *
 * 设计原则（告别低幼球体拼接）：
 * 1. 分层 PBR 材质（丝滑皮肤、微金属战甲、丝绒/丹宁/格纹/蛛网织物、清漆眼珠与冰晶）
 * 2. 雕塑轮廓（LatheGeometry 脸型/身形/头盔/礼裙、TubeGeometry 丝滑发束与卷发、ExtrudeGeometry 精准剪影）
 * 3. 高分辨率程序化 Canvas 纹理（蛛网织纹、奥特曼银红装甲线与菱形格栅金眼、尼克夏威夷叶纹、
 *    小黄人牛仔斜纹与虹膜纤维、光头强红黑格纹、白雪/艾莎多层高光虹膜与冰晶雪花薄纱）
 */

const _texCache = new Map();
function cachedTex(key, w, h, drawFn) {
  if (_texCache.has(key)) return _texCache.get(key);
  const tex = makeCanvasTexture(w, h, drawFn);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _texCache.set(key, tex);
  return tex;
}

/** 电影级 PBR 材质工厂：默认柔和缎面，比平涂 toonMat 更有体积光影与质感 */
function heroMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.44,
    metalness: opts.metalness ?? 0.05,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    map: opts.map ?? null,
    bumpMap: opts.bumpMap ?? null,
    bumpScale: opts.bumpScale ?? 0.015,
  });
}

function ball(parent, o) {
  const {
    r = 0.05,
    color = 0xffffff,
    pos = [0, 0, 0],
    scale = [1, 1, 1],
    rot = [0, 0, 0],
    seg = 24,
    roughness = 0.42,
    metalness = 0.05,
    emissive = 0x000000,
    emissiveIntensity = 0,
    transparent = false,
    opacity = 1,
    map = null,
  } = o;
  const mat = heroMat(color, {
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    transparent,
    opacity,
    map,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(14, seg - 4)), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = !transparent;
  parent.add(m);
  return m;
}

function lathe(parent, pts, mat, o = {}) {
  const vecs = pts.map(([x, y]) => new THREE.Vector2(Math.max(0.001, x), y));
  const geo = new THREE.LatheGeometry(vecs, o.seg ?? 28);
  const m = new THREE.Mesh(geo, mat);
  if (o.pos) m.position.set(o.pos[0], o.pos[1], o.pos[2]);
  if (o.scale) m.scale.set(o.scale[0], o.scale[1], o.scale[2]);
  if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  m.castShadow = o.castShadow ?? true;
  parent.add(m);
  return m;
}

function strand(parent, pts, radius, mat, seg = 16, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, seg, radius, radial, false);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function box(parent, size, color, pos, rot = [0, 0, 0], opts = {}) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    heroMat(color, opts),
  );
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = !opts.transparent;
  parent.add(m);
  return m;
}

function rod(parent, p1, p2, radius, color, opts = {}) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, 10),
    heroMat(color, opts),
  );
  m.position.copy(v1).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(m);
  return m;
}

// ── 高分辨率程序化虹膜纹理（迪士尼/皮克斯风格多层眼珠）──────────
function getIrisTexture(irisHex, rimHex, pupilHex = '#101218') {
  const key = `iris_${irisHex}_${rimHex}_${pupilHex}`;
  return cachedTex(key, 128, 128, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const g = ctx.createRadialGradient(cx, cy + 4, 8, cx, cy, 56);
    g.addColorStop(0, irisHex);
    g.addColorStop(0.7, irisHex);
    g.addColorStop(1, rimHex);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fill();

    // 放射状虹膜纤维
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 36; i++) {
      ctx.rotate((Math.PI * 2) / 36);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(52, 0);
      ctx.stroke();
    }
    ctx.restore();

    // 上方阴影弧（模拟上睫毛/眼睑投影）
    const sh = ctx.createLinearGradient(0, 8, 0, 54);
    sh.addColorStop(0, 'rgba(10,12,24,0.48)');
    sh.addColorStop(1, 'rgba(10,12,24,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fill();

    // 瞳孔
    ctx.fillStyle = pupilHex;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();

    // 下缘反光月牙
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 38, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();

    // 双高光星点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx - 17, cy - 17, 11, 9, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 15, cy + 16, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

function addCinemaEye(parent, o) {
  const {
    x = 0,
    y = 0,
    z = -0.24,
    r = 0.068,
    scale = [0.95, 1.05, 0.52],
    irisHex = '#4e3524',
    rimHex = '#23160e',
    rotZ = 0,
    rotY = 0,
    lash = false,
    side = 1,
    halfLid = null,
    lidColor = null,
    shadowColor = null,
    pureDark = false,
  } = o;

  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(0, rotY, rotZ);
  parent.add(g);

  if (pureDark) {
    // 萌系高光黑眸（皮卡丘专用，带深棕底层反光）
    const tex = getIrisTexture('#2c1d18', '#0c0c12', '#0b0b10');
    const irisDisc = new THREE.Mesh(
      new THREE.CircleGeometry(r * 0.96, 24),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.08, metalness: 0.05 }),
    );
    irisDisc.rotation.y = Math.PI;
    irisDisc.position.set(0, 0, -r * 0.45);
    irisDisc.scale.set(scale[0], scale[1], 1);
    ball(g, { r, color: 0x111118, scale, roughness: 0.08, metalness: 0.05 });
    g.add(irisDisc);
    return g;
  }

  // 眼白微带暖灰立体过渡
  ball(g, { r, color: 0xfbfbff, scale, roughness: 0.14, metalness: 0.02 });

  // 贴合角膜的程序化虹膜盘
  const tex = getIrisTexture(irisHex, rimHex);
  const irisMesh = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.72, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.45),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.08, metalness: 0.04 }),
  );
  irisMesh.rotation.x = -Math.PI / 2;
  irisMesh.position.set(0, -r * 0.04, -r * 0.12);
  irisMesh.scale.set(scale[0], scale[2] * 1.18, scale[1]);
  g.add(irisMesh);

  // 迪士尼眼影/柔和上眼睑
  if (shadowColor != null) {
    const sh = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.07, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
      heroMat(shadowColor, { roughness: 0.35 }),
    );
    sh.scale.set(scale[0] * 1.04, scale[1] * 1.04, scale[2] * 1.08);
    sh.position.set(0, r * 0.14, 0.002);
    g.add(sh);
  }

  // 半眯傲娇上眼皮（尼克标志神态）
  if (halfLid != null) {
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.08, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
      heroMat(lidColor ?? halfLid, { roughness: 0.5 }),
    );
    lid.scale.set(scale[0] * 1.05, scale[1] * 1.05, scale[2] * 1.18);
    lid.position.set(0, r * 0.13, -r * 0.04);
    g.add(lid);
  }

  // 精致弧形 3D 睫毛扇（白雪公主 / 艾莎）
  if (lash) {
    const lashMat = heroMat(0x16121c, { roughness: 0.35 });
    strand(g, [
      [-side * r * 0.78, r * 0.32, -r * 0.35],
      [0, r * 0.88, -r * 0.36],
      [side * r * 0.86, r * 0.62, -r * 0.22],
      [side * r * 1.18, r * 0.88, -r * 0.08],
    ], r * 0.11, lashMat, 14, 6);
  }
  return g;
}

// ── 角色专属程序化 PBR 织物 / 战甲纹理 ────────────────────────
function getSpiderWebTex(isHead = false) {
  return cachedTex(isHead ? 'spidey_head_web' : 'spidey_suit_web', 512, 512, (ctx, w, h) => {
    // 红底 + 微蜂窝科技布纹
    ctx.fillStyle = '#d91922';
    ctx.fillRect(0, 0, w, h);

    // 蜂窝织物暗格
    ctx.strokeStyle = 'rgba(80, 0, 8, 0.18)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < h; y += 16) {
      for (let x = 0; x < w; x += 16) {
        ctx.strokeRect(x + ((y / 16) % 2) * 8, y, 12, 12);
      }
    }

    if (!isHead) {
      // 战衣两侧经典深蓝战甲分区（包裹腰侧）
      ctx.fillStyle = '#183f9e';
      ctx.fillRect(0, h * 0.18, w * 0.22, h * 0.82);
      ctx.fillRect(w * 0.78, h * 0.18, w * 0.22, h * 0.82);
      // 红色腰带
      ctx.fillStyle = '#d91922';
      ctx.fillRect(0, h * 0.74, w, h * 0.11);
      // 蓝红接缝深蓝描边
      ctx.strokeStyle = '#0d1b44';
      ctx.lineWidth = 5;
      ctx.strokeRect(w * 0.22, h * 0.18, w * 0.56, h * 0.56);
    }

    // 高对比度黑色蛛网纹（同心弧 + 放射线）
    ctx.strokeStyle = '#14141c';
    ctx.lineWidth = isHead ? 4.2 : 3.2;
    const cx = w * 0.5;
    const cy = isHead ? h * 0.5 : h * 0.38;
    const rings = isHead ? 7 : 6;
    for (let i = 1; i <= rings; i++) {
      const r = i * (isHead ? 36 : 44);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    const spokes = isHead ? 16 : 14;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * w * 0.8, cy + Math.sin(a) * h * 0.8);
      ctx.stroke();
    }
  });
}

function getUltramanSuitTex() {
  return cachedTex('ultraman_suit', 512, 512, (ctx, w, h) => {
    // 拉丝钛银底色
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#cfd6e0');
    g.addColorStop(0.5, '#eef2f8');
    g.addColorStop(1, '#cfd6e0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 经典圆谷初代奥特曼对称红银曲线花纹
    ctx.fillStyle = '#d9202c';
    // 胸前大 V 翼红甲
    ctx.beginPath();
    ctx.moveTo(w * 0.22, h * 0.08);
    ctx.quadraticCurveTo(w * 0.36, h * 0.45, w * 0.43, h * 0.55);
    ctx.lineTo(w * 0.20, h * 0.50);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w * 0.78, h * 0.08);
    ctx.quadraticCurveTo(w * 0.64, h * 0.45, w * 0.57, h * 0.55);
    ctx.lineTo(w * 0.80, h * 0.50);
    ctx.closePath();
    ctx.fill();

    // 肩部与下腹红带
    ctx.fillRect(0, h * 0.04, w, h * 0.14);
    ctx.fillRect(0, h * 0.72, w, h * 0.16);

    // 银色胸甲勾边
    ctx.strokeStyle = '#8b95a5';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.50);
    ctx.quadraticCurveTo(w * 0.5, h * 0.64, w * 0.8, h * 0.50);
    ctx.stroke();
  });
}

function getUltramanEyeTex() {
  return cachedTex('ultraman_eye', 128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w * 0.48, h * 0.45, 6, w * 0.5, h * 0.5, 62);
    g.addColorStop(0, '#fff9c4');
    g.addColorStop(0.65, '#ffe04d');
    g.addColorStop(1, '#d99a16');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 标志性特摄多面菱形格栅纹
    ctx.strokeStyle = 'rgba(180, 110, 10, 0.32)';
    ctx.lineWidth = 2;
    for (let i = -w; i < w * 2; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - h, h);
      ctx.stroke();
    }
  });
}

function getNickShirtTex() {
  return cachedTex('nick_hawaii', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#5fb33d';
    ctx.fillRect(0, 0, w, h);
    // 经典疯狂动物城夏威夷深绿热带棕榈叶花纹
    ctx.fillStyle = '#3b7e24';
    const leaves = [
      [42, 50, 0.4], [140, 35, -0.5], [215, 78, 0.8],
      [78, 145, -0.3], [185, 160, 0.6], [35, 220, 0.2], [148, 225, -0.7],
    ];
    leaves.forEach(([x, y, rot]) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.ellipse(i * 7, 0, 5, 20, i * 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    // 点缀淡黄小花
    ctx.fillStyle = '#d4ef96';
    [[96, 70], [202, 128], [52, 175], [168, 205]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

function getDenimTex() {
  return cachedTex('minion_denim', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#244e9e';
    ctx.fillRect(0, 0, w, h);
    // 牛仔斜纹织线
    ctx.strokeStyle = 'rgba(130, 175, 255, 0.16)';
    ctx.lineWidth = 2;
    for (let i = -h; i < w + h; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    // 黄色双车缝线
    ctx.strokeStyle = '#f2b749';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(8, 14, w - 16, h - 28);
  });
}

function getPlaidTex() {
  return cachedTex('qiqiang_plaid', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c83430';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(35, 20, 22, 0.45)';
    for (let x = 0; x < w; x += 48) ctx.fillRect(x, 0, 18, h);
    for (let y = 0; y < h; y += 48) ctx.fillRect(0, y, w, 18);
    ctx.strokeStyle = 'rgba(255, 220, 150, 0.35)';
    ctx.lineWidth = 2;
    for (let x = 24; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  });
}

function getElsaBodiceTex() {
  return cachedTex('elsa_frost', 256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a6ecff');
    g.addColorStop(0.5, '#3ec7f5');
    g.addColorStop(1, '#1e88d6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 冰晶亮片钻石网格
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 24) {
      for (let x = 0; x < w; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x + 12, y + 2);
        ctx.lineTo(x + 22, y + 12);
        ctx.lineTo(x + 12, y + 22);
        ctx.lineTo(x + 2, y + 12);
        ctx.closePath();
        ctx.stroke();
      }
    }
    // 闪耀星芒点
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 35; i++) {
      const px = (i * 73) % w;
      const py = (i * 41) % h;
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function getElsaCapeTex() {
  return cachedTex('elsa_cape', 256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(175, 240, 255, 0.82)');
    g.addColorStop(1, 'rgba(120, 215, 255, 0.52)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 六角雪花印花
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2.4;
    [[64, 60, 22], [186, 95, 26], [118, 175, 30], [50, 210, 18], [202, 212, 20]].forEach(([x, y, r]) => {
      ctx.save();
      ctx.translate(x, y);
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(r * 0.26, -r * 0.78);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(-r * 0.26, -r * 0.78);
        ctx.stroke();
      }
      ctx.restore();
    });
  });
}

function getSnowDressTex() {
  return cachedTex('snow_dress', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffcf2e';
    ctx.fillRect(0, 0, w, h);
    // 丝绸垂直褶皱明暗
    for (let x = 0; x < w; x += 22) {
      const g = ctx.createLinearGradient(x, 0, x + 22, 0);
      g.addColorStop(0, 'rgba(215, 145, 0, 0.25)');
      g.addColorStop(0.5, 'rgba(255, 250, 205, 0.28)');
      g.addColorStop(1, 'rgba(215, 145, 0, 0.25)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 22, h);
    }
    // 裙摆精致金边花纹
    ctx.fillStyle = '#e5a000';
    ctx.fillRect(0, h - 22, w, 10);
  });
}

// ── 雕塑化躯干与材质（供 rider.js 调用，告别千篇一律的圆胶囊）──
export function buildHeroTorso(riderCfg) {
  const id = riderCfg.id;
  const h = riderCfg.hero || {};
  let geo;
  let mat;
  let pos = [0, 0.30, -0.05];
  let rotX = -0.22;

  if (id === 'minion') {
    // 标志性圆润胶囊一体身
    geo = new THREE.CapsuleGeometry(0.272, 0.34, 14, 24);
    mat = heroMat(h.skin, { roughness: 0.42 });
    pos = [0, 0.30, -0.06];
    rotX = -0.18;
  } else if (id === 'pikachu') {
    // 经典丰满梨形宝可梦身躯（上窄下圆，不是直筒）
    const pts = [
      [0.01, -0.26], [0.18, -0.24], [0.27, -0.12], [0.26, 0.04],
      [0.22, 0.19], [0.18, 0.30], [0.01, 0.34],
    ];
    geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28);
    mat = heroMat(h.skin, { roughness: 0.46 });
    pos = [0, 0.24, -0.04];
    rotX = -0.24;
  } else if (id === 'snowwhite' || id === 'elsa') {
    // 迪士尼公主修身束腰礼服上身
    const pts = [
      [0.01, -0.22], [0.17, -0.20], [0.145, -0.04], [0.175, 0.14],
      [0.21, 0.26], [0.13, 0.32], [0.01, 0.34],
    ];
    geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28);
    mat = id === 'elsa'
      ? heroMat(0xffffff, { map: getElsaBodiceTex(), roughness: 0.22, metalness: 0.18, emissive: 0x1a75b8, emissiveIntensity: 0.15 })
      : heroMat(0x1b458f, { roughness: 0.52 });
    pos = [0, 0.29, -0.05];
    rotX = -0.18;
  } else if (id === 'spiderman' || id === 'ultraman') {
    // 超级英雄倒三角运动健美胸肩轮廓！
    const pts = [
      [0.01, -0.24], [0.175, -0.22], [0.165, -0.04], [0.225, 0.15],
      [0.255, 0.27], [0.16, 0.33], [0.01, 0.35],
    ];
    geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28);
    mat = id === 'spiderman'
      ? heroMat(0xffffff, { map: getSpiderWebTex(false), roughness: 0.38, metalness: 0.08 })
      : heroMat(0xffffff, { map: getUltramanSuitTex(), roughness: 0.22, metalness: 0.32, emissive: 0x2c3648, emissiveIntensity: 0.32 });
    pos = [0, 0.30, -0.05];
    rotX = -0.24;
  } else if (id === 'nick') {
    // 修长干练的狐狸警官衬衫身形
    const pts = [
      [0.01, -0.23], [0.185, -0.21], [0.175, -0.02], [0.21, 0.18],
      [0.215, 0.28], [0.13, 0.33], [0.01, 0.35],
    ];
    geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 26);
    mat = heroMat(0xffffff, { map: getNickShirtTex(), roughness: 0.58 });
    pos = [0, 0.29, -0.05];
    rotX = -0.22;
  } else {
    // 光头强：黄马甲 + 红黑格纹衬衣层次感
    const pts = [
      [0.01, -0.23], [0.195, -0.21], [0.20, 0.0], [0.22, 0.20],
      [0.22, 0.29], [0.14, 0.33], [0.01, 0.35],
    ];
    geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 26);
    mat = heroMat(h.vest ?? 0xffb703, { roughness: 0.48 });
    pos = [0, 0.29, -0.05];
    rotX = -0.22;
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.x = rotX;
  mesh.castShadow = true;
  return mesh;
}

/** 英雄四肢与鞋靴专属高拟真材质（供 rider.js 使用） */
export function getHeroLimbMaterials(riderCfg) {
  const id = riderCfg.id;
  const h = riderCfg.hero || {};
  if (id === 'qiqiang') {
    return {
      armMat: heroMat(0xffffff, { map: getPlaidTex(), roughness: 0.62 }),
      legMat: heroMat(h.legs, { roughness: 0.58 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.45 }),
      handMat: heroMat(h.hand, { roughness: 0.48 }),
    };
  }
  if (id === 'ultraman') {
    const uSilver = heroMat(0xf2f6fc, { roughness: 0.22, metalness: 0.32, emissive: 0x3b485e, emissiveIntensity: 0.34 });
    return {
      armMat: uSilver,
      legMat: uSilver,
      shoeMat: heroMat(h.shoes, { roughness: 0.25, metalness: 0.35 }),
      handMat: uSilver,
    };
  }
  if (id === 'spiderman') {
    return {
      armMat: heroMat(0xffffff, { map: getSpiderWebTex(false), roughness: 0.38, metalness: 0.08 }),
      legMat: heroMat(h.blue, { roughness: 0.44, metalness: 0.06 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.36, metalness: 0.1 }),
      handMat: heroMat(h.hand, { roughness: 0.36 }),
    };
  }
  if (id === 'nick') {
    return {
      armMat: heroMat(0xffffff, { map: getNickShirtTex(), roughness: 0.58 }),
      legMat: heroMat(h.legs, { roughness: 0.6 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.42 }),
      handMat: heroMat(h.hand, { roughness: 0.5 }),
    };
  }
  if (id === 'minion') {
    return {
      armMat: heroMat(h.sleeve, { roughness: 0.42 }),
      legMat: heroMat(0xffffff, { map: getDenimTex(), roughness: 0.64 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.28, metalness: 0.12 }),
      handMat: heroMat(h.hand, { roughness: 0.34, metalness: 0.08 }),
    };
  }
  return {
    armMat: heroMat(h.sleeve ?? riderCfg.colors.shirt, { roughness: 0.42 }),
    legMat: heroMat(h.legs ?? riderCfg.colors.body, { roughness: 0.46 }),
    shoeMat: heroMat(h.shoes ?? 0x2b2d42, { roughness: 0.32, metalness: 0.12 }),
    handMat: heroMat(h.hand ?? h.skin ?? riderCfg.colors.body, { roughness: 0.44 }),
  };
}

// ── 1. 皮卡丘（Pikachu · 剧场版动画质感）─────────────────────
function buildPikachu(head, h, ears) {
  const furMat = heroMat(h.skin, { roughness: 0.48 });
  // 梨形雕塑脸型：额头收窄、双颊饱满立体
  lathe(head, [
    [0.01, -0.24], [0.16, -0.22], [0.285, -0.11], [0.305, -0.02],
    [0.275, 0.10], [0.22, 0.21], [0.12, 0.27], [0.01, 0.285],
  ], furMat, { scale: [1.04, 1.0, 0.96] });

  // 微微前凸的小巧吻部与饱满脸颊
  ball(head, { r: 0.12, color: h.skin, pos: [0, -0.055, -0.21], scale: [1.15, 0.78, 0.72], roughness: 0.48 });

  // 鲜红电囊腮红（紧贴双颊弧面）
  [-1, 1].forEach((side) => {
    ball(head, {
      r: 0.082, color: h.cheek,
      pos: [side * 0.22, -0.075, -0.195],
      scale: [1.0, 0.94, 0.32],
      rot: [0, -side * 0.48, 0],
      roughness: 0.38,
    });
  });

  // 剧场版水灵深棕黑眸 + 清晰高光
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.118, y: 0.052, z: -0.252, r: 0.060,
      scale: [0.96, 1.05, 0.55], pureDark: true,
    });
  });

  // 精致黑亮倒三角小鼻头
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.018, 0.020, 4),
    heroMat(0x16161e, { roughness: 0.15 }),
  );
  nose.rotation.x = Math.PI;
  nose.position.set(0, -0.018, -0.298);
  head.add(nose);

  // 招牌灵动微笑「ω」唇线 + 小粉口腔
  const mouthMat = heroMat(0x4a241a, { roughness: 0.4 });
  strand(head, [
    [-0.068, -0.058, -0.282],
    [-0.032, -0.078, -0.294],
    [0, -0.056, -0.298],
    [0.032, -0.078, -0.294],
    [0.068, -0.058, -0.282],
  ], 0.0075, mouthMat, 16, 6);
  ball(head, { r: 0.030, color: 0xe85a71, pos: [0, -0.095, -0.278], scale: [1.15, 0.85, 0.4] });

  // 流畅曲面尖耳（LatheGeometry 渐变自然收尖 + 顶部 1/3 漆黑耳尖）
  const earTex = cachedTex('pika_ear', 64, 128, (ctx, w, h2) => {
    ctx.fillStyle = '#ffd629';
    ctx.fillRect(0, 0, w, h2);
    ctx.fillStyle = '#1a1a22';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h2 * 0.36);
    ctx.quadraticCurveTo(w * 0.5, h2 * 0.44, 0, h2 * 0.34);
    ctx.closePath();
    ctx.fill();
  });
  const earMat = heroMat(0xffffff, { map: earTex, roughness: 0.46 });
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.145, 0.215, -0.01);
    pivot.rotation.z = -side * 0.52;
    lathe(pivot, [
      [0.048, 0.0], [0.066, 0.08], [0.064, 0.20], [0.048, 0.32], [0.022, 0.41], [0.002, 0.45],
    ], earMat, { seg: 18 });
    pivot.userData = { heroEar: true, baseX: 0.04, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 2. 尼克（Nick Wilde · 疯狂动物城电影质感）─────────────────
function buildNick(head, h, ears) {
  const furMat = heroMat(h.skin, { roughness: 0.56 });
  const creamMat = heroMat(h.cream, { roughness: 0.58 });

  // 雕塑狐狸头骨：额头修长、颧骨外扩、下颌利落
  lathe(head, [
    [0.01, -0.23], [0.14, -0.20], [0.27, -0.09], [0.275, 0.03],
    [0.24, 0.16], [0.16, 0.25], [0.01, 0.27],
  ], furMat, { scale: [1.02, 1.0, 0.96] });

  // 雕塑两侧蓬松颊毛簇（弧形叶片轮廓，告别圆锥体）
  const tuftShape = new THREE.Shape();
  tuftShape.moveTo(0, 0.09);
  tuftShape.quadraticCurveTo(0.14, 0.06, 0.21, -0.02);
  tuftShape.quadraticCurveTo(0.12, -0.05, 0.16, -0.10);
  tuftShape.quadraticCurveTo(0.05, -0.09, 0, -0.08);
  tuftShape.closePath();
  const tuftGeo = new THREE.ExtrudeGeometry(tuftShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2 });
  tuftGeo.center();
  [-1, 1].forEach((side) => {
    const t = new THREE.Mesh(tuftGeo, creamMat);
    t.position.set(side * 0.255, -0.075, -0.06);
    if (side === -1) t.scale.x = -1;
    t.rotation.y = -side * 0.25;
    head.add(t);
  });

  // 标志性修长前探狐狸吻部（LatheGeometry 流畅鼻梁 + 奶油下颌）
  lathe(head, [
    [0.01, 0.0], [0.052, 0.02], [0.082, 0.10], [0.115, 0.22], [0.135, 0.30], [0.01, 0.32],
  ], furMat, { pos: [0, -0.032, -0.44], rot: [Math.PI / 2 + 0.1, 0, 0], scale: [1.0, 1.0, 0.76] });
  ball(head, { r: 0.135, color: h.cream, pos: [0, -0.102, -0.255], scale: [1.02, 0.65, 1.38], roughness: 0.56 });

  // 湿润黑亮狐狸鼻头
  ball(head, {
    r: 0.044, color: 0x161418, pos: [0, -0.025, -0.455],
    scale: [1.26, 0.86, 0.88], roughness: 0.1, metalness: 0.08,
  });

  // 招牌自信坏笑曲线（弧形 TubeGeometry）
  strand(head, [
    [-0.085, -0.125, -0.34],
    [0, -0.132, -0.382],
    [0.095, -0.108, -0.345],
  ], 0.008, heroMat(0x3e1e12), 12, 6);

  // 招牌半眯翠绿傲娇狐狸眼 + 戏谑挑眉
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.108, y: 0.068, z: -0.238, r: 0.068,
      irisHex: '#4ec946', rimHex: '#1b5e1d',
      halfLid: true, lidColor: h.skin, rotZ: -side * 0.07,
    });
    strand(head, [
      [side * 0.045, 0.155, -0.242],
      [side * 0.115, 0.182 + (side === 1 ? 0.015 : 0), -0.232],
      [side * 0.185, 0.152, -0.205],
    ], 0.012, heroMat(0x3a2014), 10, 6);
  });

  // 高耸弧形狐狸大耳（外橘红 + 顶炭黑 + 内粉奶油凹槽）
  const earShape = new THREE.Shape();
  earShape.moveTo(-0.095, 0);
  earShape.quadraticCurveTo(-0.105, 0.18, 0, 0.36);
  earShape.quadraticCurveTo(0.105, 0.18, 0.095, 0);
  earShape.closePath();
  const outerGeo = new THREE.ExtrudeGeometry(earShape, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.015, bevelSegments: 3 });
  outerGeo.center();
  const tipMat = heroMat(h.tip, { roughness: 0.55 });
  const innerMat = heroMat(0xfde6cf, { roughness: 0.62 });

  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.155, 0.21, -0.01);
    pivot.rotation.z = -side * 0.28;
    const outer = new THREE.Mesh(outerGeo, furMat);
    outer.position.set(0, 0.16, 0);
    outer.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.13, 12), tipMat);
    tip.position.set(0, 0.305, 0);
    tip.scale.set(1.0, 1.0, 0.52);
    const inner = new THREE.Mesh(outerGeo, innerMat);
    inner.scale.set(0.62, 0.68, 0.4);
    inner.position.set(0, 0.13, -0.024);
    pivot.add(outer, tip, inner);
    pivot.userData = { heroEar: true, baseX: 0.05, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 3. 小黄人（Minion · 照明娱乐电影级质感）──────────────────
function buildMinion(head, h) {
  // 无缝衔接大胶囊的顶盖
  ball(head, { r: 0.276, color: h.skin, pos: [0, 0.01, 0.05], scale: [1.0, 1.02, 1.0], roughness: 0.42 });

  // 加粗哑光橡胶镜带 + 两侧金属卡扣
  const strapMat = heroMat(h.strap, { roughness: 0.72, metalness: 0.05 });
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.278, 0.044, 12, 32), strapMat);
  strap.rotation.x = Math.PI / 2;
  strap.position.set(0, 0.05, 0.05);
  head.add(strap);

  const chromeMat = heroMat(0xd5dee8, { roughness: 0.18, metalness: 0.85 });
  [-1, 1].forEach((side) => {
    box(head, [0.04, 0.095, 0.085], 0x262830, [side * 0.285, 0.05, 0.02], [0, 0, 0], { roughness: 0.6 });
    ball(head, { r: 0.018, color: 0xe6edf5, pos: [side * 0.305, 0.05, 0.02], roughness: 0.2, metalness: 0.85 });
  });

  // 车床级拉丝镀铬金属大护目镜（LatheGeometry 倒角镜筒 + 玻璃反光罩！）
  const goggle = new THREE.Group();
  goggle.position.set(0, 0.05, -0.22);
  head.add(goggle);
  lathe(goggle, [
    [0.135, -0.05], [0.168, -0.05], [0.172, 0.04], [0.152, 0.068], [0.132, 0.055], [0.132, -0.05],
  ], chromeMat, { rot: [-Math.PI / 2, 0, 0], seg: 32 });

  // 大号拟真棕眼（纤维纹理虹膜 + 半垂搞笑眼皮 + 弧形玻璃镜片）
  ball(goggle, { r: 0.132, color: 0xffffff, pos: [0, 0, -0.015], scale: [1, 1, 0.32], roughness: 0.12 });
  const irisTex = getIrisTexture('#8c5328', '#3c200c', '#100c0a');
  const iris = new THREE.Mesh(
    new THREE.CircleGeometry(0.072, 24),
    new THREE.MeshStandardMaterial({ map: irisTex, roughness: 0.08 }),
  );
  iris.rotation.y = Math.PI;
  iris.position.set(0, 0, -0.060);
  goggle.add(iris);

  // 经典半垂懒散黄色眼睑
  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.136, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.34),
    heroMat(h.skin, { roughness: 0.42 }),
  );
  lid.scale.set(1, 1, 0.42);
  lid.position.set(0, 0.02, -0.012);
  goggle.add(lid);

  // 透明反光护目镜玻璃
  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.138, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.38),
    glossMat(0xeef8ff, { roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.22 }),
  );
  lens.rotation.x = -Math.PI / 2;
  lens.position.set(0, 0, -0.03);
  goggle.add(lens);

  // 标志性俏皮露齿大笑（弧形口腔 + 分颗洁白上牙 + 小舌头）
  ball(head, { r: 0.078, color: 0x4d1d18, pos: [0, -0.155, -0.215], scale: [1.85, 0.65, 0.35] });
  for (let i = -2; i <= 2; i++) {
    ball(head, {
      r: 0.018, color: 0xffffff,
      pos: [i * 0.028, -0.135, -0.244 + Math.abs(i) * 0.005],
      scale: [0.95, 1.05, 0.55], roughness: 0.15,
    });
  }
  ball(head, { r: 0.042, color: 0xe86a7a, pos: [0, -0.185, -0.232], scale: [1.2, 0.45, 0.4] });

  // 头顶标志性中分弧形黑发丝（TubeGeometry）
  const hairMat = heroMat(h.hair, { roughness: 0.5 });
  [[-0.04, -0.16], [-0.015, -0.07], [0.015, 0.07], [0.04, 0.16]].forEach(([x, dx]) => {
    strand(head, [
      [x, 0.275, 0.04],
      [x + dx * 0.45, 0.355, 0.03],
      [x + dx, 0.34, 0.05],
    ], 0.009, hairMat, 10, 6);
  });
}

// ── 4. 光头强（Qiqiang · 熊出没电影质感）─────────────────────
function buildQiqiang(head, h) {
  const skinMat = heroMat(h.skin, { roughness: 0.48 });

  // 雕塑成年男性瘦长瓜子脸（颧骨略突出 + 清晰下巴，彻底告别圆球低幼脸！）
  lathe(head, [
    [0.01, -0.29], [0.095, -0.27], [0.175, -0.18], [0.245, -0.04],
    [0.258, 0.08], [0.245, 0.19], [0.165, 0.265], [0.01, 0.28],
  ], skinMat, { scale: [0.96, 1.02, 0.94] });

  // 立体眉骨与耳朵
  ball(head, { r: 0.08, color: h.skin, pos: [0, 0.12, -0.22], scale: [2.1, 0.42, 0.55], roughness: 0.48 });

  // 经典雷锋护耳棉帽（帆布帽顶 + 蓬松毛绒翻边 + 五角金徽 + 护耳绳）
  const hatMat = heroMat(h.hat, { roughness: 0.72 });
  const furMat = heroMat(h.hatFur, { roughness: 0.88 });
  const hatDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.278, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hatMat,
  );
  hatDome.position.set(0, 0.075, 0.01);
  hatDome.scale.set(1.02, 1.05, 1.04);
  hatDome.castShadow = true;
  head.add(hatDome);

  // 弧形毛绒帽檐（贴合额头曲线）
  const cuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.285, 0.285, 0.145, 24, 1, true, Math.PI * 0.65, Math.PI * 0.7),
    furMat,
  );
  cuff.position.set(0, 0.195, 0.005);
  cuff.rotation.x = -0.16;
  head.add(cuff);
  // 蓬松绒毛边缘点缀
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.24;
    ball(head, {
      r: 0.056, color: h.hatFur,
      pos: [Math.sin(a) * 0.265, 0.195, -Math.cos(a) * 0.265],
      scale: [1.0, 1.25, 0.65], roughness: 0.9,
    });
  }
  // 帽檐金红星徽章
  ball(head, { r: 0.032, color: 0xe63946, pos: [0, 0.205, -0.295], scale: [1, 1, 0.35], roughness: 0.25, metalness: 0.4 });
  ball(head, { r: 0.018, color: 0xffd166, pos: [0, 0.205, -0.306], scale: [1, 1, 0.35], roughness: 0.2, metalness: 0.7 });

  // 两侧垂坠护耳棉片 + 内衬长绒 + 系带
  [-1, 1].forEach((side) => {
    const flap = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.20, 8, 12), hatMat);
    flap.position.set(side * 0.272, -0.025, 0.01);
    flap.rotation.z = side * 0.16;
    flap.scale.set(0.52, 1.0, 1.08);
    head.add(flap);
    const flapFur = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.175, 8, 12), furMat);
    flapFur.position.set(side * 0.255, -0.025, -0.025);
    flapFur.rotation.z = side * 0.16;
    flapFur.scale.set(0.42, 0.96, 0.95);
    head.add(flapFur);
    strand(head, [
      [side * 0.285, -0.15, 0.01],
      [side * 0.30, -0.23, 0.03],
    ], 0.008, hatMat, 8, 5);
  });

  // 经典立体微红蒜头鼻
  ball(head, { r: 0.064, color: h.nose, pos: [0, -0.032, -0.275], scale: [1.02, 0.92, 1.12], roughness: 0.42 });

  // 雕塑八字胡（弯曲 TubeGeometry，更有神韵）
  const stacheMat = heroMat(h.mustache, { roughness: 0.65 });
  [-1, 1].forEach((side) => {
    strand(head, [
      [side * 0.012, -0.102, -0.268],
      [side * 0.065, -0.112, -0.258],
      [side * 0.115, -0.132, -0.228],
    ], 0.015, stacheMat, 10, 6);
  });

  // 爽朗露齿笑嘴
  ball(head, { r: 0.056, color: 0x6b2820, pos: [0, -0.172, -0.235], scale: [1.45, 0.52, 0.32] });
  box(head, [0.10, 0.024, 0.02], 0xffffff, [0, -0.158, -0.252], [0, 0, 0], { roughness: 0.15 });

  // 机灵大眼 + 浓密弧形粗眉
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.092, y: 0.058, z: -0.235, r: 0.054,
      irisHex: '#3c2e26', rimHex: '#121010',
    });
    strand(head, [
      [side * 0.035, 0.128, -0.244],
      [side * 0.098, 0.145, -0.235],
      [side * 0.158, 0.125, -0.208],
    ], 0.016, heroMat(h.brow, { roughness: 0.7 }), 10, 6);
  });
}

// ── 5. 白雪公主（Snow White · 迪士尼 3D 公主质感）──────────────
function buildSnowWhite(head, h) {
  const skinMat = heroMat(h.skin, { roughness: 0.34, emissive: 0x382018, emissiveIntensity: 0.16 });
  // 精致鹅蛋心形公主脸（下颌柔和收尖）
  lathe(head, [
    [0.01, -0.255], [0.095, -0.235], [0.185, -0.14], [0.245, -0.02],
    [0.255, 0.09], [0.235, 0.19], [0.15, 0.255], [0.01, 0.27],
  ], skinMat, { scale: [0.96, 1.02, 0.94] });

  // 秀气小鼻梁
  ball(head, { r: 0.024, color: 0xf9d8c6, pos: [0, -0.038, -0.255], scale: [0.85, 1.15, 1.1], roughness: 0.38 });

  // 乌黑丝滑波波卷发（顶发罩 + TubeGeometry 柔顺中分波浪卷，后移 +Z 彻底避免遮脸！）
  const hairMat = heroMat(h.hair, { roughness: 0.28, metalness: 0.1 });
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.268, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.46),
    hairMat,
  );
  hairCap.position.set(0, 0.048, 0.045);
  head.add(hairCap);

  // 脑后丝滑弧形齐耳短发壳（严格在脑后 +Z，绝不穿到脸前）
  lathe(head, [
    [0.01, -0.22], [0.22, -0.20], [0.28, -0.10], [0.265, 0.06], [0.21, 0.20], [0.01, 0.25],
  ], hairMat, { pos: [0, 0.0, 0.118], scale: [1.02, 1.0, 0.72] });

  // 两侧优雅波浪卷发丝束（TubeGeometry）
  [-1, 1].forEach((side) => {
    // 额前柔美 S 形刘海
    strand(head, [
      [0, 0.25, -0.12],
      [side * 0.11, 0.22, -0.20],
      [side * 0.22, 0.11, -0.17],
      [side * 0.26, -0.08, -0.06],
      [side * 0.29, -0.18, 0.02],
      [side * 0.22, -0.22, 0.09],
    ], 0.056, hairMat, 20, 10);
    // 外翻大波浪耳下卷
    strand(head, [
      [side * 0.18, 0.16, 0.04],
      [side * 0.27, 0.0, 0.04],
      [side * 0.31, -0.15, 0.06],
      [side * 0.24, -0.23, 0.12],
    ], 0.062, hairMat, 18, 10);
  });

  // 鲜红丝绒发带 + 立体折翼蝴蝶结
  const bowMat = heroMat(h.bow, { roughness: 0.32 });
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.275, 0.022, 10, 32, Math.PI * 1.15),
    bowMat,
  );
  band.position.set(0, 0.055, -0.025);
  band.rotation.z = -Math.PI * 0.075;
  band.rotation.x = 0.22;
  head.add(band);

  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.305, -0.085);
  const loopShape = new THREE.Shape();
  loopShape.moveTo(0, 0);
  loopShape.bezierCurveTo(0.08, 0.09, 0.18, 0.07, 0.16, -0.01);
  loopShape.bezierCurveTo(0.15, -0.08, 0.06, -0.06, 0, 0);
  const loopGeo = new THREE.ExtrudeGeometry(loopShape, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 });
  loopGeo.center();
  [-1, 1].forEach((side) => {
    const loop = new THREE.Mesh(loopGeo, bowMat);
    loop.position.set(side * 0.085, 0.025, 0);
    if (side === -1) loop.scale.x = -1;
    loop.rotation.z = side * 0.18;
    bowGroup.add(loop);
  });
  ball(bowGroup, { r: 0.036, color: h.bow, pos: [0, 0.015, -0.005], roughness: 0.28 });
  head.add(bowGroup);

  // 迪士尼公主水润大眼 + 弯翘 3D 睫毛 + 精致细眉 + 玫瑰唇
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.096, y: 0.032, z: -0.225, r: 0.066,
      irisHex: '#6e452b', rimHex: '#28150b',
      lash: true, side, shadowColor: 0xf4c4c8,
    });
    strand(head, [
      [side * 0.04, 0.125, -0.232],
      [side * 0.105, 0.142, -0.222],
      [side * 0.165, 0.118, -0.195],
    ], 0.008, heroMat(0x281c1a), 10, 6);
    ball(head, { r: 0.048, color: 0xffa0b4, pos: [side * 0.165, -0.075, -0.185], scale: [1.1, 0.6, 0.22], transparent: true, opacity: 0.55 });
  });
  // 立体樱桃红唇（丘比特弓形）
  strand(head, [
    [-0.045, -0.132, -0.23],
    [-0.018, -0.122, -0.242],
    [0, -0.130, -0.244],
    [0.018, -0.122, -0.242],
    [0.045, -0.132, -0.23],
  ], 0.012, heroMat(h.lip, { roughness: 0.22 }), 12, 6);
  ball(head, { r: 0.028, color: h.lip, pos: [0, -0.142, -0.236], scale: [1.35, 0.55, 0.45], roughness: 0.2 });
}

// ── 6. 蜘蛛侠（Spider-Man · 漫威电影战衣质感）──────────────────
function buildSpiderMan(head, h) {
  // 雕塑英雄头骨（流线额头 + 刚毅收紧下颌，全 360° 高清蛛网织纹贴图包裹！）
  const headMat = heroMat(0xffffff, { map: getSpiderWebTex(true), roughness: 0.36, metalness: 0.08 });
  lathe(head, [
    [0.01, -0.275], [0.11, -0.255], [0.20, -0.15], [0.258, -0.02],
    [0.268, 0.10], [0.245, 0.21], [0.155, 0.28], [0.01, 0.295],
  ], headMat, { scale: [0.96, 1.03, 0.99], rot: [0, Math.PI, 0], seg: 32 });

  // 经典漫威大白眼：立体流线黑色机械眼框 + 微微反光银白镜片
  function makeSpideyEyeShape(scale = 1) {
    const s = new THREE.Shape();
    s.moveTo(-0.088 * scale, -0.052 * scale);
    s.quadraticCurveTo(0.015 * scale, -0.092 * scale, 0.118 * scale, 0.088 * scale);
    s.quadraticCurveTo(-0.022 * scale, 0.084 * scale, -0.088 * scale, -0.052 * scale);
    return s;
  }
  const frameGeo = new THREE.ExtrudeGeometry(makeSpideyEyeShape(1.22), {
    depth: 0.018, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2,
  });
  const lensGeo = new THREE.ExtrudeGeometry(makeSpideyEyeShape(0.86), {
    depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2,
  });
  frameGeo.center();
  lensGeo.center();

  const frameMat = heroMat(0x111118, { roughness: 0.28, metalness: 0.25 });
  const lensMat = heroMat(0xf8fbff, { roughness: 0.08, metalness: 0.15, emissive: 0xdbeafe, emissiveIntensity: 0.22 });

  [-1, 1].forEach((side) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.106, 0.048, -0.258);
    eyeGroup.rotation.y = -side * 0.28;
    eyeGroup.rotation.x = -0.06;
    if (side === -1) eyeGroup.scale.x = -1;
    const frame = new THREE.Mesh(frameGeo, frameMat);
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.z = -0.006;
    eyeGroup.add(frame, lens);
    head.add(eyeGroup);
  });
}

// ── 7. 奥特曼（Ultraman · 圆谷电影级拉丝钛银光之巨人）──────────
function buildUltraman(head, h) {
  const silverMat = heroMat(0xf2f6fc, { roughness: 0.20, metalness: 0.32, emissive: 0x3b485e, emissiveIntensity: 0.36 });
  const darkSilverMat = heroMat(0xc4cfde, { roughness: 0.26, metalness: 0.36, emissive: 0x263042, emissiveIntensity: 0.25 });

  // 雕塑银白光之巨人头盔（颧骨利落、下巴收尖、流畅后脑）
  lathe(head, [
    [0.01, -0.285], [0.095, -0.265], [0.195, -0.15], [0.255, -0.01],
    [0.268, 0.12], [0.235, 0.23], [0.14, 0.29], [0.01, 0.305],
  ], silverMat, { scale: [0.95, 1.05, 1.02], seg: 32 });

  // 标志性贯通额头到后脑的立体拉丝钛银头冠
  const crestShape = new THREE.Shape();
  crestShape.moveTo(-0.27, -0.02);
  crestShape.quadraticCurveTo(-0.08, 0.26, 0.22, 0.17);
  crestShape.lineTo(0.27, -0.08);
  crestShape.lineTo(-0.22, -0.05);
  crestShape.closePath();
  const crestGeo = new THREE.ExtrudeGeometry(crestShape, {
    depth: 0.042, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 3,
  });
  crestGeo.center();
  const crest = new THREE.Mesh(crestGeo, silverMat);
  crest.rotation.y = Math.PI / 2;
  crest.position.set(0, 0.275, 0.02);
  crest.castShadow = true;
  head.add(crest);

  // 额头发光青绿能量光束灯
  ball(head, {
    r: 0.032, color: h.beamLamp, pos: [0, 0.195, -0.254],
    scale: [0.75, 1.4, 0.42], roughness: 0.1, metalness: 0.2,
    emissive: h.beamLamp, emissiveIntensity: 1.0,
  });

  // 标志性多面菱形格栅发光金黄「咸蛋大眼」
  const eyeTex = getUltramanEyeTex();
  const eyeMat = new THREE.MeshStandardMaterial({
    map: eyeTex,
    roughness: 0.15,
    metalness: 0.12,
    emissive: new THREE.Color(h.eye),
    emissiveIntensity: 0.55,
  });
  [-1, 1].forEach((side) => {
    const eyeWrap = new THREE.Group();
    eyeWrap.position.set(side * 0.112, 0.052, -0.252);
    eyeWrap.rotation.z = side * 0.16;
    eyeWrap.rotation.y = -side * 0.26;
    const rim = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 14), darkSilverMat);
    rim.scale.set(1.06, 0.72, 0.24);
    rim.position.z = 0.01;
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.086, 20, 16), eyeMat);
    lens.scale.set(1.02, 0.68, 0.30);
    lens.position.z = -0.004;
    eyeWrap.add(rim, lens);
    head.add(eyeWrap);

    // 雕塑金属侧耳传感器
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.135, 0.085), darkSilverMat);
    ear.position.set(side * 0.265, 0.01, 0.02);
    ear.rotation.z = side * 0.08;
    head.add(ear);
  });

  // 硬朗银灰下颌嘴线
  box(head, [0.095, 0.014, 0.018], 0x5c6472, [0, -0.145, -0.268], [0, 0, 0], { roughness: 0.35, metalness: 0.5 });
}

// ── 8. 艾莎（Elsa · 冰雪奇缘迪士尼 3D 电影质感）───────────────
function buildElsa(head, h) {
  const skinMat = heroMat(h.skin, { roughness: 0.34, emissive: 0x382218, emissiveIntensity: 0.16 });
  // 优雅清冷迪士尼公主鹅蛋脸
  lathe(head, [
    [0.01, -0.258], [0.092, -0.238], [0.182, -0.14], [0.242, -0.02],
    [0.252, 0.09], [0.232, 0.19], [0.148, 0.255], [0.01, 0.27],
  ], skinMat, { scale: [0.95, 1.03, 0.94] });

  ball(head, { r: 0.022, color: 0xf6d5c4, pos: [0, -0.036, -0.252], scale: [0.82, 1.15, 1.1], roughness: 0.38 });

  // 铂金丝滑背梳大波浪发丝（TubeGeometry 流动发束，彻底告别球体拼接！）
  const hairMat = heroMat(h.hair, { roughness: 0.28, metalness: 0.08 });
  const hairDarkMat = heroMat(h.hairDark, { roughness: 0.34, metalness: 0.06 });

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.268, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  hairCap.position.set(0, 0.038, 0.015);
  head.add(hairCap);

  // 标志性蓬松高耸侧分背梳刘海发束
  strand(head, [
    [-0.14, 0.16, -0.22],
    [-0.08, 0.28, -0.14],
    [0.02, 0.29, 0.02],
    [-0.06, 0.18, 0.20],
  ], 0.072, hairMat, 20, 10);
  strand(head, [
    [0.04, 0.22, -0.21],
    [0.16, 0.23, -0.12],
    [0.23, 0.10, 0.06],
    [0.12, -0.04, 0.22],
  ], 0.062, hairMat, 18, 10);
  strand(head, [
    [-0.18, 0.14, -0.16],
    [-0.25, 0.04, -0.02],
    [-0.22, -0.08, 0.14],
  ], 0.056, hairDarkMat, 16, 10);

  // 脑后丰盈金发卷髻
  lathe(head, [
    [0.01, -0.14], [0.22, -0.10], [0.265, 0.02], [0.23, 0.16], [0.01, 0.24],
  ], hairMat, { pos: [0, 0.02, 0.08], scale: [1.0, 1.0, 0.84] });

  // 标志性粗铂金交错麻花长辫（从左肩垂落胸前 + 发光六角雪花发饰！）
  const braid = new THREE.Group();
  braid.position.set(-0.22, -0.04, -0.02);
  head.add(braid);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const sideOff = i % 2 === 0 ? -0.018 : 0.018;
    const bx = t * 0.05 + sideOff;
    const by = -t * 0.48;
    const bz = -t * 0.14;
    const seg = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.052 - t * 0.020, 0.04, 8, 12),
      i % 2 === 0 ? hairMat : hairDarkMat,
    );
    seg.position.set(bx, by, bz);
    seg.rotation.z = i % 2 === 0 ? 0.42 : -0.42;
    seg.castShadow = true;
    braid.add(seg);
    if (i === 2 || i === 5) {
      const flake = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032, 0),
        glossMat(0xcaf4ff, { roughness: 0.08, metalness: 0.2, emissive: h.gem, emissiveIntensity: 0.85 }),
      );
      flake.position.set(bx - 0.035, by, bz - 0.035);
      braid.add(flake);
    }
  }

  // 精致银丝冰晶女王皇冠
  const tiaraMat = glossMat(0xe8f4ff, { roughness: 0.12, metalness: 0.82, emissive: h.gem, emissiveIntensity: 0.28 });
  const tiara = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.014, 10, 28, Math.PI * 1.1), tiaraMat);
  tiara.position.set(0, 0.265, -0.055);
  tiara.rotation.x = Math.PI / 2 - 0.25;
  tiara.rotation.z = Math.PI * 0.45;
  head.add(tiara);
  [-0.085, 0, 0.085].forEach((x, i) => {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, i === 1 ? 0.115 : 0.068, 4), tiaraMat);
    spike.position.set(x, 0.315 + (i === 1 ? 0.02 : 0), -0.17);
    head.add(spike);
  });
  ball(head, {
    r: 0.032, color: 0xbff2ff, pos: [0, 0.325, -0.195],
    scale: [0.9, 1.4, 0.55], roughness: 0.06, metalness: 0.2, emissive: h.gem, emissiveIntensity: 0.95,
  });

  // 冰蓝星眸 + 淡紫眼影 + 卷翘 3D 睫毛 + 粉嫩玫瑰唇
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.096, y: 0.035, z: -0.225, r: 0.066,
      irisHex: '#3fa9f5', rimHex: '#124c85',
      lash: true, side, shadowColor: 0xd8b4e2,
    });
    strand(head, [
      [side * 0.04, 0.128, -0.232],
      [side * 0.105, 0.146, -0.222],
      [side * 0.165, 0.122, -0.195],
    ], 0.008, heroMat(0xbfa98e), 10, 6);
    ball(head, { r: 0.045, color: 0xf7b2c4, pos: [side * 0.165, -0.072, -0.185], scale: [1.05, 0.55, 0.2], transparent: true, opacity: 0.5 });
  });
  strand(head, [
    [-0.042, -0.132, -0.228],
    [0, -0.126, -0.240],
    [0.042, -0.132, -0.228],
  ], 0.011, heroMat(h.lip, { roughness: 0.24 }), 10, 6);
  ball(head, { r: 0.026, color: h.lip, pos: [0, -0.142, -0.234], scale: [1.3, 0.52, 0.42], roughness: 0.22 });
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
  else ball(head, { r: 0.28, color: riderCfg.colors.body || 0xf2c99b });
  return { head, ears };
}

/**
 * 价格档的「精细度」：保留高星角色专属金属扣/肩饰/冰晶，不堆砌杂物
 */
export function buildHeroPremium(riderCfg, riderGroup) {
  const tier = riderCfg.fx?.tier || 1;
  if (tier < 3) return;

  const accent = riderCfg.fx?.accent ?? 0xffd166;
  const goldMat = glossMat(0xffd166, { metalness: 0.78, roughness: 0.2 });
  const silverMat = glossMat(0xdfe6f0, { metalness: 0.75, roughness: 0.22 });

  if (tier >= 4) {
    [-1, 1].forEach((side) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 20), goldMat);
      ring.position.set(side * 0.235, 0.455, -0.11);
      ring.rotation.set(0.4, side * 0.5, 0);
      ring.scale.set(1, 0.6, 1);
      riderGroup.add(ring);
    });
  }

  switch (riderCfg.id) {
    case 'minion': {
      const banana = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.016, 6, 12, Math.PI * 0.9),
        heroMat(0xffe14d, { roughness: 0.35 }),
      );
      banana.position.set(0.2, 0.26, -0.17);
      banana.rotation.set(0.3, 0.2, 1.1);
      riderGroup.add(banana);
      break;
    }
    case 'qiqiang': {
      // 精致钢刃木柄小斧头
      rod(riderGroup, [0.18, 0.30, 0.23], [0.34, 0.62, 0.29], 0.018, 0x7c4d25, { roughness: 0.7 });
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.028), silverMat);
      blade.position.set(0.35, 0.63, 0.30);
      blade.rotation.set(0.1, 0.35, 0.6);
      riderGroup.add(blade);
      break;
    }
    case 'snowwhite': {
      ball(riderGroup, {
        r: 0.042, color: 0xd91c34, pos: [0.16, 0.50, -0.24],
        scale: [1, 1.1, 0.5], roughness: 0.16, metalness: 0.1,
      });
      break;
    }
    case 'spiderman': {
      [-0.14, 0.14].forEach((x) => {
        box(riderGroup, [0.068, 0.08, 0.045], 0xdbe4ee, [x, 0.14, -0.23], [0, 0, 0], { roughness: 0.22, metalness: 0.72 });
      });
      break;
    }
    case 'ultraman': {
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.09, 0.02, 0.02], 0xbdfcff, [side * 0.23, 0.475, -0.19], [0.1, 0, side * 0.1], {
          emissive: 0x8ff8ff, emissiveIntensity: 0.9, roughness: 0.15,
        });
      });
      break;
    }
    case 'elsa': {
      [-1, 1].forEach((side) => {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 0), glossMat(0xbef0ff, {
          metalness: 0.22, roughness: 0.08, emissive: 0x7ad7ff, emissiveIntensity: 0.6,
        }));
        shard.position.set(side * 0.23, 0.52, -0.08);
        shard.scale.set(0.7, 1.4, 0.5);
        shard.rotation.z = side * 0.35;
        riderGroup.add(shard);
      });
      break;
    }
    case 'nick': {
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 6, 14), silverMat);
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
 * 8 位经典明星的专属服饰、战甲与标志性配件
 */
export function buildHeroGear(riderCfg, riderGroup) {
  const h = riderCfg.hero;
  const TILT = -0.24;

  // 雕塑流线公主裙摆（LatheGeometry 褶皱丝绸裙 / 冰晶长裙）
  if (h.skirt != null) {
    const isElsa = riderCfg.id === 'elsa';
    const skirtPts = [
      [0.39, -0.26], [0.35, -0.12], [0.27, 0.04], [0.175, 0.18], [0.15, 0.22],
    ];
    const skirtMat = isElsa
      ? heroMat(0xffffff, { map: getElsaBodiceTex(), side: THREE.DoubleSide, roughness: 0.22, metalness: 0.15, emissive: 0x38bdf8, emissiveIntensity: 0.16 })
      : heroMat(0xffffff, { map: getSnowDressTex(), side: THREE.DoubleSide, roughness: 0.38 });
    lathe(riderGroup, skirtPts, skirtMat, { pos: [0, -0.02, 0.0], seg: 32 });
  }

  switch (riderCfg.id) {
    case 'pikachu': {
      // 背部两条弧形棕色横纹
      [0.34, 0.21].forEach((y, i) => {
        const stripe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.245 - i * 0.01, 0.255 - i * 0.01, 0.06, 20, 1, true, -Math.PI * 0.32, Math.PI * 0.64),
          heroMat(h.stripe, { roughness: 0.55 }),
        );
        stripe.position.set(0, y, -0.03);
        stripe.rotation.x = -0.24;
        riderGroup.add(stripe);
      });

      // 经典精准倒角闪电大尾巴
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
      const tailGeo = new THREE.ExtrudeGeometry(s, { depth: 0.042, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 });
      const tail = new THREE.Mesh(tailGeo, heroMat(h.bolt, { roughness: 0.42 }));
      tail.position.set(0.02, 0.14, 0.22);
      tail.rotation.y = -Math.PI * 0.26;
      tail.castShadow = true;
      riderGroup.add(tail);
      box(riderGroup, [0.065, 0.11, 0.11], h.stripe, [0, 0.19, 0.24], [0, 0, 0], { roughness: 0.55 });
      break;
    }

    case 'nick': {
      // 夏威夷衬衫翻领 + 丝绸斜纹领带 + 金属警徽
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.11, 0.06, 0.035], 0x4b9930, [side * 0.10, 0.55, -0.20], [TILT, 0, side * 0.35], { roughness: 0.55 });
      });
      box(riderGroup, [0.062, 0.28, 0.028], h.tie, [0, 0.42, -0.255], [TILT, 0, 0], { roughness: 0.32 });
      [0.48, 0.38].forEach((ty) => {
        box(riderGroup, [0.065, 0.026, 0.032], h.tieStripe, [0, ty, -0.26], [TILT, 0, 0.3], { roughness: 0.32 });
      });
      ball(riderGroup, { r: 0.045, color: h.badge, pos: [-0.115, 0.44, -0.255], scale: [1, 1.15, 0.3], roughness: 0.18, metalness: 0.8 });

      // 雕塑流畅蓬松狐狸大尾巴（LatheGeometry + 白色尾尖）
      const tailTex = cachedTex('nick_tail', 64, 128, (ctx, w, h2) => {
        ctx.fillStyle = '#e6722a';
        ctx.fillRect(0, 0, w, h2);
        ctx.fillStyle = '#fdf2dc';
        ctx.fillRect(0, 0, w, h2 * 0.32);
      });
      lathe(riderGroup, [
        [0.01, 0.0], [0.09, 0.08], [0.145, 0.24], [0.155, 0.40], [0.10, 0.54], [0.01, 0.62],
      ], heroMat(0xffffff, { map: tailTex, roughness: 0.6 }), { pos: [0, 0.12, 0.20], rot: [Math.PI / 2 - 0.32, 0, 0] });
      break;
    }

    case 'minion': {
      // 高拟真丹宁牛仔背带裤（带斜纹纹理与缝线！）
      const denimMat = heroMat(0xffffff, { map: getDenimTex(), roughness: 0.66 });
      const jeansWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.288, 0.285, 0.26, 26), denimMat);
      jeansWrap.position.set(0, 0.19, -0.04);
      jeansWrap.rotation.x = -0.18;
      riderGroup.add(jeansWrap);

      box(riderGroup, [0.31, 0.24, 0.055], 0xffffff, [0, 0.35, -0.305], [-0.18, 0, 0], { map: getDenimTex(), roughness: 0.66 });
      box(riderGroup, [0.15, 0.11, 0.025], 0x1b3d82, [0, 0.34, -0.335], [-0.18, 0, 0], { roughness: 0.65 });
      ball(riderGroup, { r: 0.036, color: 0x181a22, pos: [0, 0.345, -0.35], scale: [1, 1, 0.3] });

      [-1, 1].forEach((side) => {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.030, 10, 24, Math.PI), denimMat);
        strap.position.set(side * 0.125, 0.37, -0.08);
        strap.rotation.y = Math.PI / 2;
        strap.rotation.z = -0.18;
        riderGroup.add(strap);
        ball(riderGroup, { r: 0.026, color: 0x181a22, pos: [side * 0.125, 0.445, -0.325], scale: [1, 1, 0.4], roughness: 0.25, metalness: 0.6 });
      });
      break;
    }

    case 'qiqiang': {
      // 安全马甲银色高反光条 + 金属拉链 + 红黑格纹衬衣内领
      [-1, 1].forEach((side) => {
        box(riderGroup, [0.04, 0.34, 0.024], 0xeef3f8, [side * 0.11, 0.34, -0.245], [TILT, 0, 0], { roughness: 0.2, metalness: 0.5 });
        box(riderGroup, [0.04, 0.30, 0.024], 0xeef3f8, [side * 0.11, 0.34, 0.165], [TILT, 0, 0], { roughness: 0.2, metalness: 0.5 });
      });
      box(riderGroup, [0.30, 0.042, 0.024], 0xeef3f8, [0, 0.23, 0.19], [TILT, 0, 0], { roughness: 0.2, metalness: 0.5 });
      box(riderGroup, [0.036, 0.36, 0.026], 0xffffff, [0, 0.35, -0.255], [TILT, 0, 0], { map: getPlaidTex(), roughness: 0.6 });
      break;
    }

    case 'snowwhite': {
      // 标志性高耸白色立体褶皱美第奇立领
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.255, 0.155, 0.18, 22, 1, true, -Math.PI * 0.65, Math.PI * 1.3),
        heroMat(0xffffff, { side: THREE.DoubleSide, roughness: 0.4 }),
      );
      collar.position.set(0, 0.58, -0.02);
      collar.rotation.x = 0.24;
      riderGroup.add(collar);

      // 经典蓝底红条纹蓬蓬泡泡袖
      [-1, 1].forEach((side) => {
        ball(riderGroup, { r: 0.12, color: h.sleeve, pos: [side * 0.24, 0.49, -0.10], scale: [1.05, 0.92, 1.05], roughness: 0.42 });
        box(riderGroup, [0.03, 0.095, 0.115], h.bow, [side * 0.30, 0.49, -0.10], [0, 0, 0], { roughness: 0.36 });
      });
      // 束腰金饰线与红腰带
      box(riderGroup, [0.34, 0.048, 0.032], h.bow, [0, 0.15, -0.21], [TILT, 0, 0], { roughness: 0.35 });
      box(riderGroup, [0.036, 0.26, 0.026], 0xffd43b, [0, 0.39, -0.235], [TILT, 0, 0], { roughness: 0.25, metalness: 0.6 });
      break;
    }

    case 'spiderman': {
      // 胸前与背部立体浮雕黑色蜘蛛徽标
      const spideyBlack = heroMat(0x111118, { roughness: 0.25, metalness: 0.3 });
      const frontBody = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 10), spideyBlack);
      frontBody.scale.set(0.8, 1.4, 0.3);
      frontBody.position.set(0, 0.37, -0.268);
      riderGroup.add(frontBody);
      [-1, 1].forEach((side) => {
        [0.75, 0.25, -0.25, -0.75].forEach((tilt) => {
          rod(riderGroup, [0, 0.37, -0.27], [side * 0.115, 0.37 + tilt * 0.115, -0.252], 0.0065, 0x111118);
        });
      });

      const backBody = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), spideyBlack);
      backBody.scale.set(0.9, 1.25, 0.3);
      backBody.position.set(0, 0.36, 0.175);
      riderGroup.add(backBody);
      [-1, 1].forEach((side) => {
        [0.65, 0.2, -0.2, -0.65].forEach((tilt) => {
          rod(riderGroup, [0, 0.36, 0.178], [side * 0.14, 0.36 + tilt * 0.135, 0.162], 0.008, 0x111118);
        });
      });
      break;
    }

    case 'ultraman': {
      // 雕塑红色流线肩甲 + 镀铬边框发光蓝色彩色计时器！
      [-1, 1].forEach((side) => {
        ball(riderGroup, {
          r: 0.125, color: h.stripe, pos: [side * 0.235, 0.47, -0.10],
          scale: [0.85, 0.92, 0.98], roughness: 0.25, metalness: 0.45,
        });
      });
      const bezel = new THREE.Mesh(
        new THREE.TorusGeometry(0.068, 0.016, 10, 24),
        glossMat(0xd5dee8, { roughness: 0.18, metalness: 0.85 }),
      );
      bezel.position.set(0, 0.36, -0.270);
      bezel.rotation.x = TILT;
      riderGroup.add(bezel);
      ball(riderGroup, {
        r: 0.058, color: h.timer, pos: [0, 0.36, -0.278],
        scale: [1, 1, 0.55], roughness: 0.08, metalness: 0.1,
        emissive: h.timer, emissiveIntensity: 1.0,
      });
      break;
    }

    case 'elsa': {
      // 冰雪女王水晶胸饰 + 透明冰蓝薄纱露肩袖
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.052, 0),
        glossMat(0xbef2ff, { roughness: 0.08, metalness: 0.2, emissive: h.gem, emissiveIntensity: 0.78 }),
      );
      crystal.position.set(0, 0.42, -0.245);
      crystal.scale.set(0.85, 1.35, 0.45);
      riderGroup.add(crystal);

      [-1, 1].forEach((side) => {
        ball(riderGroup, {
          r: 0.072, color: 0x9ce2ff, pos: [side * 0.215, 0.49, -0.09],
          scale: [1.0, 0.72, 0.95], transparent: true, opacity: 0.75, roughness: 0.15,
        });
      });
      break;
    }

    default:
      break;
  }
}

/** 供 rider.js 使用的艾莎雪花薄纱披风材质 */
export function getElsaCapeMaterial() {
  return heroMat(0xffffff, {
    map: getElsaCapeTex(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.86,
    roughness: 0.2,
    metalness: 0.1,
    emissive: 0x7ad7ff,
    emissiveIntensity: 0.22,
  });
}

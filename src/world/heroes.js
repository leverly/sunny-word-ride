import * as THREE from 'three';
import { glossMat, makeCanvasTexture } from './toon.js';
import {
  createSculptedHead,
  createLoftedSpine,
  createTaperedTube,
  gauss,
} from './sculpt.js';

/**
 * 8 位明星角色「电影级 3D 动画雕塑」建模模块（Pixar / Disney / 剧场版动画标准）：
 *  1. 彻底告别球体/方块/旋转花瓶拼接，全面采用：
 *     - createSculptedHead: 逐顶点 3D 解剖脸型雕刻（眼窝、颧骨、鼻梁、下颌线、狐狸吻部一体成形）
 *     - createLoftedSpine: 脊柱放样躯干/礼服/战甲/动物身躯（胸腰胯自然过渡）
 *     - createTaperedTube: 渐细丝滑发束/波浪卷发/麻花辫（发根丰盈、发梢收尖）
 *  2. 512×512 高清程序化 UV 纹理（人脸妆容/腮红/眉毛、蜘蛛侠鼻梁放射蛛网、奥特曼拉丝钛银战甲、
 *     尼克夏威夷叶纹衬衫、小黄人丹宁缝线、光头强红黑格纹、艾莎冰晶礼服与雪花薄纱）。
 *  3. 配合 World3D 的 RoomEnvironment IBL 工作室反射贴图，实现电影级金属/丝绸/眼眸高光质感。
 */

const _texCache = new Map();
function cachedTex(key, w, h, drawFn, repeatS = true) {
  if (_texCache.has(key)) return _texCache.get(key);
  const tex = makeCanvasTexture(w, h, drawFn);
  tex.wrapS = repeatS ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _texCache.set(key, tex);
  return tex;
}

function heroMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.04,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    map: opts.map ?? null,
    bumpMap: opts.bumpMap ?? null,
    bumpScale: opts.bumpScale ?? 0.012,
  });
}

function ball(parent, {
  r = 0.1, color = 0xffffff, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0],
  seg = 22, roughness = 0.42, metalness = 0.04, emissive = 0x000000, emissiveIntensity = 0,
  map = null,
} = {}) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(r, seg, Math.max(12, Math.round(seg * 0.78))),
    heroMat(color, { roughness, metalness, emissive, emissiveIntensity, map }),
  );
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function lock(parent, pts, radiusFn, mat, segU = 20, segV = 10) {
  const m = new THREE.Mesh(createTaperedTube(pts, radiusFn, segU, segV, true), mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// ── 高清程序化纹理集 ──────────────────────────────────────────

function getIrisTexture(irisHex, rimHex) {
  return cachedTex(`iris_v2_${irisHex}_${rimHex}`, 256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#fafcff';
    ctx.fillRect(0, 0, w, h);

    // 虹膜外圈深色边缘环（limbal ring）
    const outer = ctx.createRadialGradient(cx, cy, 16, cx, cy, 108);
    outer.addColorStop(0, '#0a0d16');
    outer.addColorStop(0.32, '#0a0d16');
    outer.addColorStop(0.36, irisHex);
    outer.addColorStop(0.74, irisHex);
    outer.addColorStop(0.92, rimHex);
    outer.addColorStop(1, '#101422');
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.fill();

    // 细密虹膜放射肌理
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 42; i++) {
      ctx.rotate((Math.PI * 2) / 42);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.24)' : 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(40, 0);
      ctx.lineTo(96, 0);
      ctx.stroke();
    }
    ctx.restore();

    // 底部电影级反光月牙（Pixar 眼眸通透感核心）
    const glow = ctx.createRadialGradient(cx, cy + 56, 6, cx, cy + 56, 60);
    glow.addColorStop(0, 'rgba(255,255,255,0.68)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy + 56, 60, 0, Math.PI * 2);
    ctx.fill();

    // 深邃瞳孔
    ctx.fillStyle = '#070910';
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();

    // 主高光 + 次高光
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx - 32, cy - 34, 24, 18, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 30, cy + 28, 10, 0, Math.PI * 2);
    ctx.fill();
  }, false);
}

/**
 * 迪士尼/皮克斯电影级立体眼眸：嵌入雕塑眼窝中，包含眼白、高清虹膜、清漆角膜高光、上下睫毛与眼睑
 */
function addCinemaEye(parent, {
  x, y, z, r = 0.056, irisHex = '#3c8ce7', rimHex = '#17386b',
  scale = [1, 1.06, 0.56], rotY = 0, eyelidRatio = 0, eyelidColor = null,
  lashes = false, pureDark = false,
}) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  if (pureDark) {
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(r, 24, 18),
      heroMat(0x11121a, { roughness: 0.06, metalness: 0.1 }),
    );
    eye.scale.set(scale[0], scale[1], scale[2]);
    g.add(eye);
    // 双重锐利电影高光
    const hi1 = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.34, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    hi1.position.set(r * 0.24, r * 0.28, -r * scale[2] * 0.94);
    const hi2 = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.14, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    hi2.position.set(-r * 0.24, -r * 0.26, -r * scale[2] * 0.92);
    g.add(hi1, hi2);
  } else {
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(r, 22, 16),
      heroMat(0xfcfdff, { roughness: 0.12, metalness: 0.02, emissive: 0x20242c, emissiveIntensity: 0.18 }),
    );
    sclera.scale.set(scale[0], scale[1], scale[2]);
    g.add(sclera);

    const irisTex = getIrisTexture(irisHex, rimHex);
    const iris = new THREE.Mesh(
      new THREE.CircleGeometry(r * 0.80, 28),
      new THREE.MeshStandardMaterial({
        map: irisTex, roughness: 0.06, metalness: 0.05,
        emissive: new THREE.Color(irisHex), emissiveIntensity: 0.16,
      }),
    );
    iris.rotation.y = Math.PI;
    iris.position.set(0, 0, -r * scale[2] - 0.0025);
    g.add(iris);
  }

  if (eyelidRatio > 0 && eyelidColor !== null) {
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.07, 22, 14, 0, Math.PI * 2, 0, Math.PI * eyelidRatio),
      heroMat(eyelidColor, { roughness: 0.44 }),
    );
    lid.scale.set(scale[0], scale[1], scale[2] * 1.06);
    lid.rotation.x = -0.14;
    g.add(lid);
  }

  if (lashes) {
    const side = x < 0 ? -1 : 1;
    const lashMat = heroMat(0x16111c, { roughness: 0.28 });
    // 上眼线弧 + 外挑翘睫毛
    lock(g, [
      [-side * r * 0.92, r * 0.24, -r * scale[2] * 0.72],
      [0, r * 0.94, -r * scale[2] * 0.86],
      [side * r * 0.96, r * 0.44, -r * scale[2] * 0.68],
      [side * r * 1.24, r * 0.72, -r * scale[2] * 0.42],
    ], (t) => 0.009 * (1 - 0.5 * t) + 0.004 * Math.sin(t * Math.PI), lashMat, 14, 6);
  }

  parent.add(g);
  return g;
}

/** 公主面部高清 UV 贴图（白雪公主 / 艾莎）：柔和颊红、眼影、肤色明暗，u=0.5 对齐正脸中轴 */
function getPrincessFaceTex(key, { skinHex, cheekHex, shadowHex, browHex, lipHex }) {
  return cachedTex(`face_${key}`, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = skinHex;
    ctx.fillRect(0, 0, w, h);

    // 柔和皮肤暖色立体底光（额头微亮、下颌微柔影）
    const g = ctx.createRadialGradient(w * 0.5, h * 0.44, 18, w * 0.5, h * 0.48, 175);
    g.addColorStop(0, 'rgba(255,252,248,0.34)');
    g.addColorStop(0.65, 'rgba(255,235,222,0.0)');
    g.addColorStop(1, 'rgba(205,145,125,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 双颊电影感空气感腮红
    [-1, 1].forEach((s) => {
      const cx = w * (0.5 + s * 0.115);
      const cy = h * 0.545;
      const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 34);
      bg.addColorStop(0, cheekHex);
      bg.addColorStop(1, 'rgba(255,150,165,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.fill();

      // 柔美眼影晕染
      const ex = w * (0.5 + s * 0.072);
      const ey = h * 0.452;
      const eg = ctx.createRadialGradient(ex, ey, 4, ex, ey, 26);
      eg.addColorStop(0, shadowHex);
      eg.addColorStop(1, 'rgba(180,140,210,0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 26, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // 纤细弯月柳叶眉
      ctx.strokeStyle = browHex;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * (0.5 + s * 0.036), h * 0.415);
      ctx.quadraticCurveTo(w * (0.5 + s * 0.078), h * 0.392, w * (0.5 + s * 0.115), h * 0.418);
      ctx.stroke();
    });

    // 迪士尼甜美微笑丘比特弓红唇（嘴角柔和上扬）
    const mx = w * 0.5;
    const my = h * 0.618;
    ctx.fillStyle = lipHex;
    ctx.beginPath();
    ctx.moveTo(mx - 24, my - 5);
    ctx.quadraticCurveTo(mx - 10, my - 10, mx, my - 4);
    ctx.quadraticCurveTo(mx + 10, my - 10, mx + 24, my - 5);
    ctx.quadraticCurveTo(mx, my + 16, mx - 24, my - 5);
    ctx.closePath();
    ctx.fill();
    // 柔美微笑唇缝线
    ctx.strokeStyle = 'rgba(130,22,42,0.45)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(mx - 22, my - 4);
    ctx.quadraticCurveTo(mx, my + 5, mx + 22, my - 4);
    ctx.stroke();
    // 唇面柔润高光
    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.beginPath();
    ctx.ellipse(mx, my + 4.5, 8, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }, false);
}

/** 蜘蛛侠高清面罩 UV 贴图（蛛网中心严格对齐正脸鼻梁 u=0.5, v=0.49） */
function getSpiderHeadTex() {
  return cachedTex('spider_head_v2', 512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ee1f2d');
    g.addColorStop(0.5, '#d61422');
    g.addColorStop(1, '#a90d1a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 细腻织物蜂窝纹理
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    for (let y = 0; y < h; y += 8) {
      for (let x = (y % 16 === 0 ? 0 : 4); x < w; x += 8) {
        ctx.fillRect(x, y, 3, 3);
      }
    }

    const cx = w * 0.5;
    const cy = h * 0.49;
    ctx.strokeStyle = '#14141d';
    ctx.lineWidth = 3.2;

    // 16 条从鼻梁向全头发射的精细蛛网线
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * 380, cy + Math.sin(ang) * 380);
      ctx.stroke();
    }

    // 弧形内凹同心蛛网环
    ctx.lineWidth = 2.6;
    for (const r of [24, 52, 86, 126, 172, 224, 282]) {
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a0 = (i / 16) * Math.PI * 2;
        const a1 = ((i + 1) / 16) * Math.PI * 2;
        const aM = (a0 + a1) * 0.5;
        const x0 = cx + Math.cos(a0) * r;
        const y0 = cy + Math.sin(a0) * r;
        const xm = cx + Math.cos(aM) * (r * 0.89);
        const ym = cy + Math.sin(aM) * (r * 0.89);
        const x1 = cx + Math.cos(a1) * r;
        const y1 = cy + Math.sin(a1) * r;
        if (i === 0) ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(xm, ym, x1, y1);
      }
      ctx.stroke();
    }
  }, false);
}

/** 蜘蛛侠躯干红蓝战衣贴图（胸前/背后经典蜘蛛标志 + 侧腰深蓝分区 + 精细蛛网） */
function getSpiderSuitTex() {
  return cachedTex('spider_suit_v2', 512, 512, (ctx, w, h) => {
    // 红底 + 两侧科技蓝分区
    ctx.fillStyle = '#d91624';
    ctx.fillRect(0, 0, w, h);

    // 左侧 & 右侧腰身蓝区（u=0.5 为正面中心，0/1 为后背中心）
    ctx.fillStyle = '#154496';
    ctx.fillRect(w * 0.14, h * 0.24, w * 0.20, h * 0.76);
    ctx.fillRect(w * 0.66, h * 0.24, w * 0.20, h * 0.76);

    // 科技黑描边分隔线
    ctx.strokeStyle = '#12151f';
    ctx.lineWidth = 4;
    ctx.strokeRect(w * 0.14, h * 0.24, w * 0.20, h * 0.76);
    ctx.strokeRect(w * 0.66, h * 0.24, w * 0.20, h * 0.76);

    // 红色区域精细蛛网
    ctx.strokeStyle = 'rgba(18,18,26,0.78)';
    ctx.lineWidth = 2.4;
    for (let y = 26; y < h; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // 胸前经典黑色蜘蛛标志（u=0.5, y=0.38）
    const sx = w * 0.5;
    const sy = h * 0.36;
    ctx.fillStyle = '#0e0f17';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 10, 9, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(sx, sy + 14, 13, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0e0f17';
    ctx.lineWidth = 4.5;
    [-1, 1].forEach((side) => {
      [[-18, -32, -34, -12], [-24, -10, -42, 4], [-24, 12, -40, 32], [-16, 26, -28, 48]].forEach(([x1, y1, x2, y2]) => {
        ctx.beginPath();
        ctx.moveTo(sx + side * 6, sy + y1 * 0.25);
        ctx.lineTo(sx + side * (-x1), sy + y1);
        ctx.lineTo(sx + side * (-x2), sy + y2);
        ctx.stroke();
      });
    });
  }, false);
}

/** 奥特曼红银战甲躯干纹理（经典流线胸甲红纹 + 拉丝钛银光泽） */
function getUltramanSuitTex() {
  return cachedTex('ultra_suit_v2', 512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#cdd6e3');
    g.addColorStop(0.25, '#eef3fa');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.75, '#eef3fa');
    g.addColorStop(1, '#cdd6e3');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 拉丝钛金属质感微纹
    ctx.strokeStyle = 'rgba(130, 148, 175, 0.22)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < h; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 经典初代/迪迦风格猩红胸甲与腰部几何流线纹
    ctx.fillStyle = '#dd1c28';
    // 顶部红肩环
    ctx.fillRect(0, 0, w, h * 0.16);
    // 正面胸口双 V 红色护胸纹（留出中间银色胸口放计时器）
    ctx.beginPath();
    ctx.moveTo(w * 0.24, h * 0.14);
    ctx.lineTo(w * 0.44, h * 0.56);
    ctx.lineTo(w * 0.36, h * 0.64);
    ctx.lineTo(w * 0.14, h * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.76, h * 0.14);
    ctx.lineTo(w * 0.56, h * 0.56);
    ctx.lineTo(w * 0.64, h * 0.64);
    ctx.lineTo(w * 0.86, h * 0.28);
    ctx.closePath();
    ctx.fill();

    // 腰部红色战甲带
    ctx.fillRect(0, h * 0.76, w, h * 0.24);
  }, false);
}

/** 奥特曼多面体格栅金眼贴图 */
function getUltramanEyeTex() {
  return cachedTex('ultra_eye_v2', 256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w * 0.46, h * 0.42, 10, w / 2, h / 2, w * 0.52);
    g.addColorStop(0, '#fffef0');
    g.addColorStop(0.45, '#ffea5c');
    g.addColorStop(0.85, '#f5b800');
    g.addColorStop(1, '#c98200');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(180, 115, 0, 0.34)';
    ctx.lineWidth = 2.4;
    for (let i = -h; i < w + h; i += 20) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.moveTo(i, h);
      ctx.lineTo(i + h, 0);
      ctx.stroke();
    }
  }, false);
}

/** 尼克夏威夷热带叶纹衬衫 */
function getNickShirtTex() {
  return cachedTex('nick_shirt_v2', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#5eb03e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7ed159';
    for (let y = 18; y < h; y += 44) {
      for (let x = 18; x < w; x += 48) {
        const ox = ((y / 44) % 2) * 20;
        ctx.save();
        ctx.translate(x + ox, y);
        ctx.rotate(0.42);
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.fillStyle = '#387624';
    for (let y = 36; y < h; y += 64) {
      for (let x = 36; x < w; x += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

/** 小黄人丹宁牛仔布纹理 */
function getDenimTex() {
  return cachedTex('denim_v2', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2059a8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    for (let i = -h; i < w + h; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f2b749';
    ctx.lineWidth = 4;
    ctx.setLineDash([9, 6]);
    ctx.strokeRect(10, 10, w - 20, h - 20);
  });
}

/** 光头强红黑格纹伐木衬衣 */
function getPlaidTex() {
  return cachedTex('plaid_v2', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c82020';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(18, 16, 24, 0.72)';
    for (let i = 0; i < w; i += 48) {
      ctx.fillRect(i, 0, 18, h);
      ctx.fillRect(0, i, w, 18);
    }
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.38)';
    ctx.lineWidth = 2;
    for (let i = 28; i < w; i += 48) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i, h);
      ctx.moveTo(0, i); ctx.lineTo(w, i);
      ctx.stroke();
    }
  });
}

/** 艾莎冰晶丝缎抹胸与礼服贴图（柔和冰蓝渐变 + 精致雪花暗纹 + 细闪珠光，告别渔网纹） */
function getElsaBodiceTex() {
  return cachedTex('elsa_bodice_v3', 512, 512, (ctx, w, h) => {
    // 柔美冰蓝丝缎渐变（肩颈浅雪白薄纱 → 胸腰清透水蓝 → 下摆冰川蓝）
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#eefcff');
    g.addColorStop(0.22, '#c8f5ff');
    g.addColorStop(0.45, '#7adff8');
    g.addColorStop(0.78, '#46bbe8');
    g.addColorStop(1, '#2d9ad6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 柔和纵向丝绸光泽褶皱（模拟真丝冰蓝长裙垂坠感）
    for (let x = 0; x < w; x += 32) {
      const pg = ctx.createLinearGradient(x, 0, x + 32, 0);
      pg.addColorStop(0, 'rgba(20, 95, 160, 0.10)');
      pg.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
      pg.addColorStop(1, 'rgba(20, 95, 160, 0.10)');
      ctx.fillStyle = pg;
      ctx.fillRect(x, 0, 32, h);
    }

    // 心形抹胸亮银冰霜滚边
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.24);
    ctx.quadraticCurveTo(w * 0.25, h * 0.18, w * 0.5, h * 0.27);
    ctx.quadraticCurveTo(w * 0.75, h * 0.18, w, h * 0.24);
    ctx.stroke();

    // 精致六角冰晶雪花暗纹
    const drawFlake = (cx, cy, r, alpha) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(r * 0.24, -r * 0.76);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(-r * 0.24, -r * 0.76);
        ctx.stroke();
      }
      ctx.restore();
    };
    [
      [w * 0.50, h * 0.44, 24, 0.75],
      [w * 0.22, h * 0.62, 20, 0.55],
      [w * 0.78, h * 0.62, 20, 0.55],
      [w * 0.36, h * 0.82, 26, 0.65],
      [w * 0.66, h * 0.84, 22, 0.60],
      [w * 0.12, h * 0.86, 18, 0.50],
      [w * 0.88, h * 0.86, 18, 0.50],
    ].forEach(([x, y, r, a]) => drawFlake(x, y, r, a));

    // 细腻冰晶星芒细闪
    for (let i = 0; i < 55; i++) {
      const sx = (i * 97 + 19) % w;
      const sy = (i * 61 + 31) % h;
      const sr = 1.5 + (i % 3) * 1.1;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.45 + (i % 4) * 0.14})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function getElsaCapeTex() {
  return cachedTex('elsa_cape_v2', 256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(185, 244, 255, 0.86)');
    g.addColorStop(1, 'rgba(120, 215, 255, 0.50)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2.5;
    [[64, 60, 22], [186, 95, 26], [118, 175, 30], [50, 210, 18], [202, 212, 20]].forEach(([x, y, r]) => {
      ctx.save();
      ctx.translate(x, y);
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(0, -r);
        ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.26, -r * 0.78);
        ctx.moveTo(0, -r * 0.55); ctx.lineTo(-r * 0.26, -r * 0.78);
        ctx.stroke();
      }
      ctx.restore();
    });
  }, false);
}

function getSnowDressTex() {
  return cachedTex('snow_dress_v2', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffd026';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 22) {
      const g = ctx.createLinearGradient(x, 0, x + 22, 0);
      g.addColorStop(0, 'rgba(215,140,0,0.28)');
      g.addColorStop(0.5, 'rgba(255,252,210,0.34)');
      g.addColorStop(1, 'rgba(215,140,0,0.28)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 22, h);
    }
    ctx.fillStyle = '#e09a00';
    ctx.fillRect(0, h - 22, w, 10);
  });
}

// ── 雕塑化连续躯干（脊柱放样，胸腰胯一体成形，供 rider.js 使用）──
export function buildHeroTorso(riderCfg) {
  const id = riderCfg.id;
  const h = riderCfg.hero || {};
  let geo;
  let mat;
  let pos = [0, 0.28, -0.04];
  let rotX = -0.18;

  if (id === 'minion') {
    geo = createLoftedSpine([
      { pos: [0, -0.25, 0], rx: 0.14, rz: 0.14 },
      { pos: [0, -0.18, 0], rx: 0.26, rz: 0.24 },
      { pos: [0, 0.0, 0], rx: 0.285, rz: 0.265, frontScale: 1.06 },
      { pos: [0, 0.22, 0], rx: 0.28, rz: 0.26 },
      { pos: [0, 0.34, 0], rx: 0.24, rz: 0.23 },
    ], 28, true);
    mat = heroMat(h.skin, { roughness: 0.40 });
    pos = [0, 0.27, -0.05];
    rotX = -0.14;
  } else if (id === 'pikachu') {
    // 丰满梨形宝可梦身躯（下圆上收，自带可爱小肚腩曲线）
    geo = createLoftedSpine([
      { pos: [0, -0.26, 0.02], rx: 0.14, rz: 0.14 },
      { pos: [0, -0.16, 0.01], rx: 0.28, rz: 0.26, frontScale: 1.12 },
      { pos: [0, 0.02, 0.0], rx: 0.27, rz: 0.25, frontScale: 1.08 },
      { pos: [0, 0.18, -0.02], rx: 0.22, rz: 0.20 },
      { pos: [0, 0.30, -0.03], rx: 0.16, rz: 0.15 },
    ], 28, true);
    mat = heroMat(h.skin, { roughness: 0.44 });
    pos = [0, 0.24, -0.04];
    rotX = -0.20;
  } else if (id === 'snowwhite' || id === 'elsa') {
    // 迪士尼公主修身束腰礼服上身（自然胸廓 + 纤细束腰 + 优雅肩线）
    geo = createLoftedSpine([
      { pos: [0, -0.22, 0], rx: 0.18, rz: 0.15 },
      { pos: [0, -0.06, -0.01], rx: 0.135, rz: 0.115 },
      { pos: [0, 0.11, -0.02], rx: 0.185, rz: 0.155, frontScale: 1.18 },
      { pos: [0, 0.24, -0.02], rx: 0.215, rz: 0.14 },
      { pos: [0, 0.31, -0.02], rx: 0.11, rz: 0.095 },
    ], 28, true);
    mat = id === 'elsa'
      ? heroMat(0xffffff, { map: getElsaBodiceTex(), roughness: 0.24, metalness: 0.12, emissive: 0x3ab8ec, emissiveIntensity: 0.14 })
      : heroMat(0x1b4594, { roughness: 0.48 });
    pos = [0, 0.28, -0.04];
    rotX = -0.14;
  } else if (id === 'spiderman' || id === 'ultraman') {
    // 超级英雄健美倒三角胸肩（雕塑胸肌、收腰、宽阔三角肌肩线）
    geo = createLoftedSpine([
      { pos: [0, -0.24, 0.01], rx: 0.175, rz: 0.145 },
      { pos: [0, -0.08, 0.0], rx: 0.162, rz: 0.135 },
      { pos: [0, 0.10, -0.02], rx: 0.228, rz: 0.175, frontScale: 1.22 },
      { pos: [0, 0.24, -0.02], rx: 0.265, rz: 0.168, frontScale: 1.12 },
      { pos: [0, 0.33, -0.02], rx: 0.135, rz: 0.115 },
    ], 30, true);
    mat = id === 'spiderman'
      ? heroMat(0xffffff, { map: getSpiderSuitTex(), roughness: 0.36, metalness: 0.08 })
      : heroMat(0xffffff, { map: getUltramanSuitTex(), roughness: 0.20, metalness: 0.72 });
    pos = [0, 0.29, -0.04];
    rotX = -0.20;
  } else if (id === 'nick') {
    // 修长干练狐狸警官合身衬衫身形
    geo = createLoftedSpine([
      { pos: [0, -0.23, 0], rx: 0.185, rz: 0.155 },
      { pos: [0, -0.04, 0], rx: 0.172, rz: 0.145 },
      { pos: [0, 0.15, -0.01], rx: 0.21, rz: 0.165, frontScale: 1.08 },
      { pos: [0, 0.27, -0.01], rx: 0.22, rz: 0.155 },
      { pos: [0, 0.33, -0.01], rx: 0.115, rz: 0.10 },
    ], 26, true);
    mat = heroMat(0xffffff, { map: getNickShirtTex(), roughness: 0.56 });
    pos = [0, 0.28, -0.04];
    rotX = -0.18;
  } else {
    // 光头强：羽绒黄马甲饱满廓形
    geo = createLoftedSpine([
      { pos: [0, -0.23, 0], rx: 0.195, rz: 0.17 },
      { pos: [0, 0.0, 0], rx: 0.215, rz: 0.185, frontScale: 1.1 },
      { pos: [0, 0.19, -0.01], rx: 0.225, rz: 0.18 },
      { pos: [0, 0.29, -0.01], rx: 0.215, rz: 0.165 },
      { pos: [0, 0.34, -0.01], rx: 0.125, rz: 0.11 },
    ], 26, true);
    mat = heroMat(h.vest ?? 0xffb703, { roughness: 0.44 });
    pos = [0, 0.28, -0.04];
    rotX = -0.18;
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.x = rotX;
  mesh.castShadow = true;
  return mesh;
}

export function getHeroLimbMaterials(riderCfg) {
  const id = riderCfg.id;
  const h = riderCfg.hero || {};
  if (id === 'qiqiang') {
    return {
      armMat: heroMat(0xffffff, { map: getPlaidTex(), roughness: 0.60 }),
      legMat: heroMat(h.legs, { roughness: 0.56 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.42 }),
      soleMat: heroMat(0x231b16, { roughness: 0.72 }),
      handMat: heroMat(h.hand, { roughness: 0.44 }),
    };
  }
  if (id === 'ultraman') {
    const uSilver = heroMat(0xeef4fc, { roughness: 0.20, metalness: 0.72 });
    return {
      armMat: uSilver,
      legMat: uSilver,
      shoeMat: heroMat(h.shoes, { roughness: 0.22, metalness: 0.55 }),
      soleMat: heroMat(0x9a1019, { roughness: 0.35, metalness: 0.35 }),
      handMat: uSilver,
    };
  }
  if (id === 'spiderman') {
    return {
      armMat: heroMat(0xffffff, { map: getSpiderHeadTex(), roughness: 0.36, metalness: 0.08 }),
      legMat: heroMat(h.blue, { roughness: 0.42, metalness: 0.08 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.34, metalness: 0.12 }),
      soleMat: heroMat(0x161822, { roughness: 0.65 }),
      handMat: heroMat(h.hand, { roughness: 0.36 }),
    };
  }
  if (id === 'nick') {
    return {
      armMat: heroMat(0xffffff, { map: getNickShirtTex(), roughness: 0.56 }),
      legMat: heroMat(h.legs, { roughness: 0.58 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.40 }),
      soleMat: heroMat(0x1a1512, { roughness: 0.7 }),
      handMat: heroMat(h.hand, { roughness: 0.48 }),
    };
  }
  if (id === 'minion') {
    return {
      armMat: heroMat(h.sleeve, { roughness: 0.40 }),
      legMat: heroMat(0xffffff, { map: getDenimTex(), roughness: 0.62 }),
      shoeMat: heroMat(h.shoes, { roughness: 0.24, metalness: 0.18 }),
      soleMat: heroMat(0x0c0e14, { roughness: 0.55 }),
      handMat: heroMat(h.hand, { roughness: 0.26, metalness: 0.16 }),
    };
  }
  if (id === 'elsa') {
    return {
      armMat: heroMat(0xc5f2ff, { roughness: 0.30, metalness: 0.04, emissive: 0x78dcfa, emissiveIntensity: 0.32 }),
      legMat: heroMat(0x9ce3fa, { roughness: 0.34, metalness: 0.06, emissive: 0x52c2ee, emissiveIntensity: 0.22 }),
      shoeMat: heroMat(0xb8f0ff, { roughness: 0.16, metalness: 0.22, emissive: 0x70dcff, emissiveIntensity: 0.36 }),
      soleMat: heroMat(0x52a8d8, { roughness: 0.35 }),
      handMat: heroMat(0xffece0, { roughness: 0.48, metalness: 0.0, emissive: 0xffdfd2, emissiveIntensity: 0.40 }),
    };
  }
  return {
    armMat: heroMat(h.sleeve ?? riderCfg.colors.shirt, { roughness: 0.40 }),
    legMat: heroMat(h.legs ?? riderCfg.colors.body, { roughness: 0.44 }),
    shoeMat: heroMat(h.shoes ?? 0x2b2d42, { roughness: 0.30, metalness: 0.14 }),
    soleMat: heroMat(0x1e2230, { roughness: 0.65 }),
    handMat: heroMat(h.hand ?? h.skin ?? riderCfg.colors.body, { roughness: 0.40 }),
  };
}

// ── 1. 皮卡丘（Pikachu · 剧场版动画质感）─────────────────────
function buildPikachu(head, h, ears) {
  const furMat = heroMat(h.skin, { roughness: 0.46 });
  // 3D 雕塑皮卡丘头型：额头微收、双颊丰满外鼓、吻部柔和前探、眼窝微微内凹
  const skullGeo = createSculptedHead({
    rx: 0.285, ry: 0.265, rz: 0.275,
    deform(p) {
      const front = Math.max(0, -p.nz);
      // 丰满双颊（下半张脸外扩）
      const cheekW = gauss(p.ny, -0.26, 0.32) * (0.4 + 0.6 * front);
      p.x *= 1 + cheekW * 0.18;
      p.z -= cheekW * 0.022;
      // 额头自然收窄
      if (p.ny > 0.25) {
        p.x *= 1 - (p.ny - 0.25) * 0.18;
      }
      // 柔和微凸小吻部
      const muzzle = gauss(p.nx, 0, 0.24) * gauss(p.ny, -0.18, 0.20) * Math.pow(front, 2);
      p.z -= muzzle * 0.048;
      // 轻微眼窝凹陷让水灵大眼更贴合
      const eyeL = gauss(p.nx, -0.40, 0.18) * gauss(p.ny, 0.16, 0.18) * front;
      const eyeR = gauss(p.nx, 0.40, 0.18) * gauss(p.ny, 0.16, 0.18) * front;
      p.z += (eyeL + eyeR) * 0.016;
    },
  });
  const skull = new THREE.Mesh(skullGeo, furMat);
  skull.castShadow = true;
  head.add(skull);

  // 鲜红电囊腮红（弧面紧贴双颊）
  [-1, 1].forEach((side) => {
    ball(head, {
      r: 0.080, color: h.cheek,
      pos: [side * 0.228, -0.072, -0.195],
      scale: [1.0, 0.94, 0.30],
      rot: [0, -side * 0.50, 0],
      roughness: 0.34,
    });
  });

  // 剧场版水灵深黑大眼 + 双重高光
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.118, y: 0.048, z: -0.248, r: 0.058,
      scale: [0.96, 1.06, 0.52], rotY: -side * 0.22, pureDark: true,
    });
  });

  // 精致黑亮倒三角小鼻头
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.017, 0.019, 4),
    heroMat(0x16161e, { roughness: 0.14 }),
  );
  nose.rotation.x = Math.PI;
  nose.position.set(0, -0.018, -0.304);
  head.add(nose);

  // 招牌灵动微笑「ω」唇线 + 粉色小舌
  const mouthMat = heroMat(0x4a241a, { roughness: 0.38 });
  lock(head, [
    [-0.066, -0.056, -0.285],
    [-0.032, -0.078, -0.300],
    [0, -0.056, -0.304],
    [0.032, -0.078, -0.300],
    [0.066, -0.056, -0.285],
  ], 0.007, mouthMat, 16, 6);
  ball(head, { r: 0.028, color: 0xec5a72, pos: [0, -0.094, -0.282], scale: [1.12, 0.85, 0.38] });

  // 脊柱放样弯曲尖耳 + 漆黑耳尖
  const earTex = cachedTex('pika_ear_v2', 64, 128, (ctx, w, h2) => {
    ctx.fillStyle = '#ffd629';
    ctx.fillRect(0, 0, w, h2);
    ctx.fillStyle = '#181820';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h2 * 0.36);
    ctx.quadraticCurveTo(w * 0.5, h2 * 0.44, 0, h2 * 0.34);
    ctx.closePath();
    ctx.fill();
  }, false);
  const earMat = heroMat(0xffffff, { map: earTex, roughness: 0.44 });
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.14, 0.21, -0.01);
    pivot.rotation.z = -side * 0.50;
    const earGeo = createLoftedSpine([
      { pos: [0, 0.0, 0], rx: 0.048, rz: 0.042 },
      { pos: [side * 0.01, 0.12, 0], rx: 0.066, rz: 0.052 },
      { pos: [side * 0.02, 0.25, 0.01], rx: 0.055, rz: 0.044 },
      { pos: [side * 0.03, 0.38, 0.02], rx: 0.028, rz: 0.024 },
      { pos: [side * 0.035, 0.45, 0.025], rx: 0.004, rz: 0.004 },
    ], 18, true);
    const earMesh = new THREE.Mesh(earGeo, earMat);
    earMesh.castShadow = true;
    pivot.add(earMesh);
    pivot.userData = { heroEar: true, baseX: 0.04, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 2. 尼克（Nick Wilde · 疯狂动物城电影质感）─────────────────
function buildNick(head, h, ears) {
  const furMat = heroMat(h.skin, { roughness: 0.52 });
  const creamMat = heroMat(h.cream, { roughness: 0.54 });

  // 3D 一体雕塑狐狸头骨：修长吻部直接从头骨自然拉伸，颧骨外展、眼窝深邃
  const skullGeo = createSculptedHead({
    rx: 0.255, ry: 0.265, rz: 0.25,
    deform(p) {
      const front = Math.max(0, -p.nz);
      // 狐狸修长前探吻部（无缝与鼻梁融合！）
      const snout = gauss(p.nx, 0, 0.30) * gauss(p.ny, -0.14, 0.26) * Math.pow(front, 1.8);
      p.z -= snout * 0.22;
      p.x *= 1 - snout * 0.26;
      // 颧骨与颊毛外展
      const cheek = gauss(Math.abs(p.nx), 0.85, 0.22) * gauss(p.ny, -0.22, 0.22);
      p.x += Math.sign(p.nx) * cheek * 0.065;
      // 眼窝微凹
      const eyeL = gauss(p.nx, -0.38, 0.18) * gauss(p.ny, 0.22, 0.18) * front;
      const eyeR = gauss(p.nx, 0.38, 0.18) * gauss(p.ny, 0.22, 0.18) * front;
      p.z += (eyeL + eyeR) * 0.026;
    },
  });
  const skull = new THREE.Mesh(skullGeo, furMat);
  skull.castShadow = true;
  head.add(skull);

  // 奶油色下颌与吻部底面贴合弧块
  ball(head, { r: 0.135, color: h.cream, pos: [0, -0.095, -0.27], scale: [0.96, 0.62, 1.48], roughness: 0.54 });

  // 两侧顺贴向后梳理的狐狸颊毛簇
  [-1, 1].forEach((side) => {
    lock(head, [
      [side * 0.20, -0.04, -0.05],
      [side * 0.27, -0.07, 0.02],
      [side * 0.31, -0.10, 0.09],
    ], (t) => [0.044 * (1 - t * 0.80), 0.026 * (1 - t * 0.80)], furMat, 12, 8);
    lock(head, [
      [side * 0.19, -0.10, -0.06],
      [side * 0.25, -0.13, 0.01],
      [side * 0.29, -0.15, 0.08],
    ], (t) => [0.036 * (1 - t * 0.82), 0.022 * (1 - t * 0.82)], creamMat, 12, 8);
  });

  // 湿润黑亮狐狸鼻头
  ball(head, { r: 0.046, color: 0x161214, pos: [0, -0.036, -0.472], scale: [1.18, 0.78, 0.92], roughness: 0.10, metalness: 0.18 });

  // 招牌慵懒半眯翡翠绿电影眼眸
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.098, y: 0.062, z: -0.228, r: 0.056,
      irisHex: '#3cb35e', rimHex: '#18542a',
      scale: [1.0, 1.04, 0.55], rotY: -side * 0.20,
      eyelidRatio: 0.50, eyelidColor: h.skin,
    });
  });

  // 标志性「一高一低」痞帅浓眉
  const browMat = heroMat(0x2a140a, { roughness: 0.45 });
  lock(head, [
    [-0.155, 0.145, -0.225],
    [-0.095, 0.188, -0.242],
    [-0.038, 0.158, -0.240],
  ], (t) => 0.013 * (1 - 0.35 * Math.abs(t - 0.5) * 2), browMat, 12, 6);
  lock(head, [
    [0.038, 0.152, -0.240],
    [0.098, 0.166, -0.242],
    [0.155, 0.138, -0.225],
  ], (t) => 0.013 * (1 - 0.35 * Math.abs(t - 0.5) * 2), browMat, 12, 6);

  // 狡黠歪嘴微笑（紧贴奶油吻部前表面）
  lock(head, [
    [-0.078, -0.102, -0.405],
    [-0.01, -0.118, -0.448],
    [0.058, -0.102, -0.422],
    [0.102, -0.078, -0.372],
  ], 0.009, browMat, 14, 6);

  // 高耸修长狐狸大耳（深棕耳尖 + 奶油内耳窝）
  const innerEarMat = heroMat(0xfbe0c4, { roughness: 0.55 });
  const tipMat = heroMat(0x522110, { roughness: 0.55 });
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.145, 0.215, 0.01);
    pivot.rotation.z = -side * 0.16;
    const outer = new THREE.Mesh(createLoftedSpine([
      { pos: [0, 0.0, 0], rx: 0.072, rz: 0.042 },
      { pos: [0, 0.15, 0], rx: 0.088, rz: 0.038 },
      { pos: [0, 0.30, 0.01], rx: 0.058, rz: 0.028 },
      { pos: [0, 0.42, 0.015], rx: 0.012, rz: 0.010 },
    ], 16, true), furMat);
    const inner = new THREE.Mesh(createLoftedSpine([
      { pos: [0, 0.04, -0.020], rx: 0.048, rz: 0.016 },
      { pos: [0, 0.18, -0.020], rx: 0.052, rz: 0.014 },
      { pos: [0, 0.32, -0.014], rx: 0.020, rz: 0.008 },
    ], 14, true), innerEarMat);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.10, 12), tipMat);
    tip.position.set(0, 0.41, 0.015);
    pivot.add(outer, inner, tip);
    pivot.userData = { heroEar: true, baseX: 0.05, side };
    head.add(pivot);
    ears.push(pivot);
  });
}

// ── 3. 小黄人（Minion · 神偷奶爸 3D 电影质感）──────────────────
function buildMinion(head, h) {
  const skinMat = heroMat(h.skin, { roughness: 0.38 });
  const domeGeo = createSculptedHead({
    rx: 0.285, ry: 0.30, rz: 0.275,
    deform(p) {
      // 上半圆润穹顶，下半顺滑过渡到胶囊身
      if (p.ny < 0) {
        p.x *= 1 + Math.abs(p.ny) * 0.04;
      }
    },
  });
  const dome = new THREE.Mesh(domeGeo, skinMat);
  dome.position.y = -0.02;
  dome.castShadow = true;
  head.add(dome);

  // 拉丝镜面镀铬护目镜（配合 RoomEnvironment IBL 真实金属反光！）
  const chromeMat = heroMat(0xe8eef6, { roughness: 0.12, metalness: 0.92 });
  const strapMat = heroMat(0x181a24, { roughness: 0.46 });
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.294, 0.294, 0.072, 32, 1, true), strapMat);
  strap.position.set(0, 0.032, 0);
  head.add(strap);

  // 两侧护目镜金属卡扣
  [-1, 1].forEach((side) => {
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.090, 0.068), chromeMat);
    buckle.position.set(side * 0.295, 0.032, -0.02);
    head.add(buckle);
  });

  // 巨型单眼立体护目镜框（筒身 + 倒角外圈 + 玻璃反光）
  const goggle = new THREE.Group();
  goggle.position.set(0, 0.032, -0.258);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.146, 0.088, 32, 1, true), chromeMat);
  barrel.rotation.x = Math.PI / 2;
  const frontRing = new THREE.Mesh(new THREE.TorusGeometry(0.144, 0.024, 16, 36), chromeMat);
  frontRing.position.z = -0.042;
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.011, 10, 32), heroMat(0x303644, { roughness: 0.3, metalness: 0.7 }));
  innerRim.position.z = -0.036;
  goggle.add(barrel, frontRing, innerRim);
  head.add(goggle);

  // 电影级琥珀棕大眼 + 上下微合眼皮
  addCinemaEye(head, {
    x: 0, y: 0.032, z: -0.264, r: 0.118,
    irisHex: '#9c5a20', rimHex: '#4a2608',
    scale: [1.0, 1.0, 0.45], eyelidRatio: 0.30, eyelidColor: h.skin,
  });

  // 经典咧嘴大笑（口腔 + 整齐白牙 + 红舌）
  const mouthWrap = new THREE.Group();
  mouthWrap.position.set(0, -0.158, -0.258);
  const cavity = new THREE.Mesh(new THREE.SphereGeometry(0.088, 18, 12), heroMat(0x52121a, { roughness: 0.38 }));
  cavity.scale.set(1.26, 0.54, 0.36);
  mouthWrap.add(cavity);
  for (let i = -2; i <= 2; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.016), heroMat(0xffffff, { roughness: 0.14 }));
    tooth.position.set(i * 0.031, 0.014, -0.026 + Math.abs(i) * 0.004);
    mouthWrap.add(tooth);
  }
  ball(mouthWrap, { r: 0.036, color: 0xe85a6e, pos: [0, -0.022, -0.016], scale: [1.3, 0.5, 0.4] });
  head.add(mouthWrap);

  // 渐细冲天俏皮发丝
  const hairMat = heroMat(0x14141c, { roughness: 0.32 });
  [
    [[0, 0.27, 0.01], [0.01, 0.36, -0.01], [0.05, 0.42, -0.03]],
    [[-0.05, 0.26, 0.01], [-0.09, 0.35, -0.02], [-0.15, 0.39, -0.04]],
    [[0.05, 0.26, 0.01], [0.10, 0.35, 0.0], [0.16, 0.38, -0.02]],
    [[-0.02, 0.26, 0.05], [-0.05, 0.36, 0.06], [-0.10, 0.40, 0.04]],
    [[0.03, 0.26, 0.05], [0.07, 0.35, 0.07], [0.12, 0.38, 0.05]],
  ].forEach((pts) => lock(head, pts, (t) => 0.011 * (1 - t * 0.72), hairMat, 12, 6));
}

// ── 4. 光头强（Qiqiang · 熊出没大电影质感）─────────────────────
function buildQiqiang(head, h) {
  const skinMat = heroMat(h.skin, { roughness: 0.40, emissive: 0x382012, emissiveIntensity: 0.16 });
  // 熊出没标志性雕塑长脸：颧骨清晰、下颌略长微收、眼窝立体
  const skullGeo = createSculptedHead({
    rx: 0.228, ry: 0.285, rz: 0.235,
    deform(p) {
      const front = Math.max(0, -p.nz);
      // 略窄长下巴
      if (p.ny < -0.15) {
        p.x *= 1 - (-p.ny - 0.15) * 0.22;
        p.y -= (-p.ny - 0.15) * 0.03;
      }
      // 颧骨与眉弓
      const cheek = gauss(Math.abs(p.nx), 0.55, 0.22) * gauss(p.ny, -0.10, 0.18) * front;
      p.z -= cheek * 0.018;
      const eyeL = gauss(p.nx, -0.35, 0.18) * gauss(p.ny, 0.14, 0.16) * front;
      const eyeR = gauss(p.nx, 0.35, 0.18) * gauss(p.ny, 0.14, 0.16) * front;
      p.z += (eyeL + eyeR) * 0.022;
    },
  });
  const skull = new THREE.Mesh(skullGeo, skinMat);
  skull.castShadow = true;
  head.add(skull);

  // 标志性圆润红润大蒜鼻头
  ball(head, { r: 0.062, color: 0xe89b72, pos: [0, -0.028, -0.258], scale: [1.05, 0.90, 1.05], roughness: 0.36 });

  // 机灵大眼
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.082, y: 0.048, z: -0.214, r: 0.046,
      irisHex: '#3a2a1e', rimHex: '#18100a',
      scale: [0.95, 1.08, 0.56], rotY: -side * 0.16,
    });
  });

  // 浓黑粗眉 + 招牌弯月小胡子
  const hairMat = heroMat(0x1c1410, { roughness: 0.44 });
  [-1, 1].forEach((side) => {
    lock(head, [
      [side * 0.032, 0.118, -0.222],
      [side * 0.088, 0.132, -0.220],
      [side * 0.140, 0.112, -0.200],
    ], (t) => 0.015 * (1 - 0.3 * t), hairMat, 10, 6);
  });
  lock(head, [
    [-0.102, -0.125, -0.218],
    [-0.045, -0.098, -0.246],
    [0, -0.094, -0.252],
    [0.045, -0.098, -0.246],
    [0.102, -0.125, -0.218],
  ], (t) => 0.016 * (0.65 + 0.35 * Math.sin(t * Math.PI)), hairMat, 16, 8);

  // 咧嘴笑白牙
  const smile = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.036, 0.022), heroMat(0xffffff, { roughness: 0.18 }));
  smile.position.set(0, -0.155, -0.228);
  head.add(smile);

  // 标志性厚实红棕毛绒雷锋帽（略微抬高帽檐，完整露出浓眉与机灵大眼！）
  const hatMat = heroMat(h.hat, { roughness: 0.56 });
  const furMat = heroMat(h.fur, { roughness: 0.78 });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.278, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
    hatMat,
  );
  dome.position.set(0, 0.118, 0.01);
  dome.castShadow = true;
  head.add(dome);

  // 蓬松毛绒前翻护额（多颗融合绒块）
  const brimGeo = createLoftedSpine([
    { pos: [-0.185, 0.222, -0.180], rx: 0.050, rz: 0.050 },
    { pos: [-0.095, 0.236, -0.235], rx: 0.066, rz: 0.064 },
    { pos: [0, 0.242, -0.250], rx: 0.072, rz: 0.068 },
    { pos: [0.095, 0.236, -0.235], rx: 0.066, rz: 0.064 },
    { pos: [0.185, 0.222, -0.180], rx: 0.050, rz: 0.050 },
  ], 18, true);
  const brim = new THREE.Mesh(brimGeo, furMat);
  brim.castShadow = true;
  head.add(brim);

  // 帽徽红星扣
  ball(head, { r: 0.030, color: 0xe02828, pos: [0, 0.244, -0.318], scale: [1, 1, 0.45], roughness: 0.22, metalness: 0.28 });
  ball(head, { r: 0.015, color: 0xffd166, pos: [0, 0.244, -0.332], scale: [1, 1, 0.45], roughness: 0.2, metalness: 0.5 });

  // 两侧下垂雷锋帽护耳 + 毛绒衬里 + 系带
  [-1, 1].forEach((side) => {
    const flap = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.20, 10, 14), hatMat);
    flap.scale.set(0.55, 1, 1.32);
    flap.position.set(side * 0.252, -0.025, 0.01);
    flap.rotation.z = side * 0.12;
    head.add(flap);
    const lining = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.18, 8, 12), furMat);
    lining.scale.set(0.42, 1, 1.18);
    lining.position.set(side * 0.232, -0.025, -0.008);
    lining.rotation.z = side * 0.12;
    head.add(lining);
    lock(head, [
      [side * 0.252, -0.15, 0.0],
      [side * 0.268, -0.22, -0.02],
      [side * 0.245, -0.29, -0.03],
    ], 0.007, hatMat, 8, 5);
  });
}

// ── 5. 白雪公主（Snow White · 迪士尼 3D 电影质感）──────────────
function buildSnowWhite(head, h) {
  const faceTex = getPrincessFaceTex('snowwhite_v2', {
    skinHex: '#ffe8da',
    cheekHex: 'rgba(255, 118, 142, 0.58)',
    shadowHex: 'rgba(215, 160, 175, 0.36)',
    browHex: '#1b141c',
    lipHex: '#e01b3d',
  });
  const skinMat = heroMat(0xffffff, {
    map: faceTex, roughness: 0.34,
    emissive: 0x3a2016, emissiveIntensity: 0.15,
  });

  // 3D 迪士尼公主演化鹅蛋心形脸：眼窝微凹、鼻梁秀气、下巴柔美收尖、苹果肌饱满
  const skullGeo = createSculptedHead({
    rx: 0.245, ry: 0.270, rz: 0.240,
    deform(p) {
      const front = Math.max(0, -p.nz);
      // 柔和心形下颌收尖
      if (p.ny < -0.15) {
        const t = (-p.ny - 0.15) / 0.85;
        p.x *= 1 - t * 0.36;
        p.z *= 1 - t * 0.10;
      }
      // 饱满苹果肌
      const cheek = gauss(Math.abs(p.nx), 0.48, 0.22) * gauss(p.ny, -0.16, 0.18) * front;
      p.z -= cheek * 0.018;
      // 秀气微翘小鼻梁
      const nose = gauss(p.nx, 0, 0.09) * gauss(p.ny, -0.06, 0.11) * Math.pow(front, 2.2);
      p.z -= nose * 0.032;
      // 眼窝微凹让 3D 大眼自然嵌入
      const eyeL = gauss(p.nx, -0.34, 0.16) * gauss(p.ny, 0.08, 0.15) * front;
      const eyeR = gauss(p.nx, 0.34, 0.16) * gauss(p.ny, 0.08, 0.15) * front;
      p.z += (eyeL + eyeR) * 0.022;
    },
  });
  const skull = new THREE.Mesh(skullGeo, skinMat);
  skull.castShadow = true;
  head.add(skull);

  // 迪士尼灵动大眼 + 翘睫毛
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.086, y: 0.022, z: -0.214, r: 0.058,
      irisHex: '#6a432b', rimHex: '#28170d',
      scale: [1.0, 1.08, 0.50], rotY: -side * 0.18, lashes: true,
    });
  });

  // 乌黑丝滑波波卷发（全部严格分布在头顶/两侧/脑后 +Z，绝不穿脸！）
  const hairMat = heroMat(0x161420, { roughness: 0.24, metalness: 0.16 });
  // 头顶与脑后饱满发壳（半球仅包住脑后 +Z）
  const backHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.275, 28, 22, -Math.PI * 0.12, Math.PI * 1.24, 0, Math.PI * 0.88),
    hairMat,
  );
  backHair.position.set(0, 0.015, 0.045);
  backHair.castShadow = true;
  head.add(backHair);

  // 12 缕渐细丝滑 S 形波浪发束（自然中分刘海 + 耳侧外翻波波大卷 + 脑后丰盈发尾）
  [-1, 1].forEach((side) => {
    // 额前柔美中分弧形刘海
    lock(head, [
      [0, 0.265, -0.09],
      [side * 0.12, 0.235, -0.175],
      [side * 0.225, 0.125, -0.145],
      [side * 0.275, -0.055, -0.045],
      [side * 0.305, -0.185, 0.015],
      [side * 0.225, -0.225, 0.085],
    ], (t) => [0.055 * (1 - 0.55 * t), 0.032 * (1 - 0.5 * t)], hairMat, 22, 10);

    // 侧颊第二层外翻波浪卷
    lock(head, [
      [side * 0.07, 0.270, -0.04],
      [side * 0.20, 0.205, -0.05],
      [side * 0.29, 0.04, 0.01],
      [side * 0.325, -0.14, 0.06],
      [side * 0.255, -0.23, 0.12],
    ], (t) => [0.062 * (0.85 - 0.45 * t), 0.036 * (0.85 - 0.45 * t)], hairMat, 20, 10);

    // 脑后齐耳内扣波波卷
    lock(head, [
      [side * 0.10, 0.25, 0.10],
      [side * 0.21, 0.08, 0.19],
      [side * 0.24, -0.13, 0.20],
      [side * 0.14, -0.22, 0.18],
    ], (t) => [0.065 * (0.9 - 0.45 * t), 0.040 * (0.9 - 0.45 * t)], hairMat, 16, 8);
  });

  // 鲜红丝绒发带 + 立体折翼蝴蝶结
  const bowMat = heroMat(h.bow, { roughness: 0.28, metalness: 0.08 });
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.272, 0.022, 12, 36, Math.PI * 1.12),
    bowMat,
  );
  band.position.set(0, 0.060, -0.015);
  band.rotation.z = -Math.PI * 0.06;
  band.rotation.x = 0.24;
  head.add(band);

  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.305, -0.075);
  const loopShape = new THREE.Shape();
  loopShape.moveTo(0, 0);
  loopShape.bezierCurveTo(0.06, 0.085, 0.16, 0.075, 0.165, 0.008);
  loopShape.bezierCurveTo(0.16, -0.065, 0.06, -0.065, 0, 0);
  const loopGeo = new THREE.ExtrudeGeometry(loopShape, {
    depth: 0.032, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.010, bevelSegments: 3,
  });
  loopGeo.center();
  [-1, 1].forEach((side) => {
    const lp = new THREE.Mesh(loopGeo, bowMat);
    lp.position.set(side * 0.076, 0.016, 0);
    if (side === -1) lp.scale.x = -1;
    lp.rotation.z = side * 0.16;
    bowGroup.add(lp);
  });
  ball(bowGroup, { r: 0.034, color: 0xb80e24, pos: [0, 0.005, 0], scale: [1.05, 1.15, 0.9] });
  head.add(bowGroup);
}

// ── 6. 蜘蛛侠（Spider-Man · 漫威 CG 战衣质感）──────────────────
function buildSpiderMan(head, h) {
  const webMat = heroMat(0xffffff, {
    map: getSpiderHeadTex(), roughness: 0.34, metalness: 0.08,
  });

  // 3D 健美超级英雄头雕：利落硬朗下颌线、雕塑颧骨与眉弓、流畅后脑
  const skullGeo = createSculptedHead({
    rx: 0.242, ry: 0.278, rz: 0.256,
    deform(p) {
      const front = Math.max(0, -p.nz);
      // 硬朗超级英雄下颌与收尖下巴
      if (p.ny < -0.15) {
        const t = (-p.ny - 0.15) / 0.85;
        p.x *= 1 - t * 0.34;
        p.z -= t * 0.014 * front;
      }
      // 眉弓与鼻梁微微隆起
      const brow = gauss(p.ny, 0.26, 0.12) * Math.pow(front, 1.5);
      p.z -= brow * 0.015;
      const nose = gauss(p.nx, 0, 0.11) * gauss(p.ny, -0.02, 0.16) * Math.pow(front, 2.2);
      p.z -= nose * 0.026;
    },
  });
  const skull = new THREE.Mesh(skullGeo, webMat);
  skull.castShadow = true;
  head.add(skull);

  // 标志性史塔克科技大眼罩：宽黑外框 + 亮白反光内镜，紧贴面部曲面弧度
  const eyeShape = new THREE.Shape();
  eyeShape.moveTo(0, -0.036);
  eyeShape.quadraticCurveTo(0.056, -0.048, 0.128, 0.010);
  eyeShape.quadraticCurveTo(0.148, 0.068, 0.120, 0.098);
  eyeShape.quadraticCurveTo(0.042, 0.072, -0.012, 0.008);
  eyeShape.closePath();

  const frameGeo = new THREE.ExtrudeGeometry(eyeShape, {
    depth: 0.018, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.009, bevelSegments: 3,
  });
  const lensGeo = new THREE.ExtrudeGeometry(eyeShape, {
    depth: 0.014, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2,
  });
  const frameMat = heroMat(0x11121a, { roughness: 0.22, metalness: 0.42 });
  const lensMat = heroMat(0xffffff, {
    roughness: 0.08, metalness: 0.12, emissive: 0xdceeff, emissiveIntensity: 0.34,
  });

  [-1, 1].forEach((side) => {
    const wrap = new THREE.Group();
    wrap.position.set(side * 0.022, 0.018, -0.252);
    wrap.rotation.y = -side * 0.32;
    const frame = new THREE.Mesh(frameGeo, frameMat);
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.scale.set(0.78, 0.76, 1.0);
    lens.position.set(0.013, 0.007, -0.006);
    if (side === -1) wrap.scale.x = -1;
    wrap.add(frame, lens);
    head.add(wrap);
  });
}

// ── 7. 奥特曼（Ultraman · 拉丝钛银光之巨人质感）────────────────
function buildUltraman(head, h) {
  // 配合 RoomEnvironment IBL，高金属度呈现真正 SHF 手办/特摄拉丝银辉！
  const silverMat = heroMat(0xf0f5fc, { roughness: 0.18, metalness: 0.78 });
  const darkSilverMat = heroMat(0xb8c4d6, { roughness: 0.26, metalness: 0.72 });

  // 3D 光之巨人雕塑头盔：高颧骨、锋利下颌线、后掠流线颅骨
  const skullGeo = createSculptedHead({
    rx: 0.246, ry: 0.290, rz: 0.268,
    deform(p) {
      const front = Math.max(0, -p.nz);
      if (p.ny < -0.10) {
        const t = (-p.ny - 0.10) / 0.90;
        p.x *= 1 - t * 0.38;
        p.z -= t * 0.015 * front;
      }
      // 额头中央棱线与颧骨锐面
      const ridge = gauss(p.nx, 0, 0.14) * gauss(p.ny, 0.22, 0.24) * front;
      p.z -= ridge * 0.022;
      const cheek = gauss(Math.abs(p.nx), 0.56, 0.18) * gauss(p.ny, -0.10, 0.18) * front;
      p.z -= cheek * 0.018;
    },
  });
  const skull = new THREE.Mesh(skullGeo, silverMat);
  skull.castShadow = true;
  head.add(skull);

  // 标志性贯通额头到后脑的立体拉丝钛银头冠
  const crestShape = new THREE.Shape();
  crestShape.moveTo(-0.27, -0.02);
  crestShape.quadraticCurveTo(-0.08, 0.27, 0.22, 0.18);
  crestShape.lineTo(0.28, -0.08);
  crestShape.lineTo(-0.22, -0.05);
  crestShape.closePath();
  const crestGeo = new THREE.ExtrudeGeometry(crestShape, {
    depth: 0.044, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 3,
  });
  crestGeo.center();
  const crest = new THREE.Mesh(crestGeo, silverMat);
  crest.rotation.y = Math.PI / 2;
  crest.position.set(0, 0.275, 0.02);
  crest.castShadow = true;
  head.add(crest);

  // 额头发光青绿能量光束灯
  ball(head, {
    r: 0.032, color: h.beamLamp, pos: [0, 0.195, -0.258],
    scale: [0.75, 1.45, 0.42], roughness: 0.08, metalness: 0.2,
    emissive: h.beamLamp, emissiveIntensity: 1.05,
  });

  // 标志性多面菱形格栅发光金黄「咸蛋大眼」
  const eyeTex = getUltramanEyeTex();
  const eyeMat = new THREE.MeshStandardMaterial({
    map: eyeTex,
    roughness: 0.12,
    metalness: 0.16,
    emissive: new THREE.Color(h.eye),
    emissiveIntensity: 0.62,
  });
  [-1, 1].forEach((side) => {
    const eyeWrap = new THREE.Group();
    eyeWrap.position.set(side * 0.108, 0.050, -0.246);
    eyeWrap.rotation.z = side * 0.16;
    eyeWrap.rotation.y = -side * 0.28;
    const rim = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 14), darkSilverMat);
    rim.scale.set(1.06, 0.70, 0.22);
    rim.position.z = 0.01;
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.086, 22, 16), eyeMat);
    lens.scale.set(1.02, 0.66, 0.30);
    lens.position.z = -0.004;
    eyeWrap.add(rim, lens);
    head.add(eyeWrap);

    // 雕塑金属侧耳传感器
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.135, 0.086), darkSilverMat);
    ear.position.set(side * 0.256, 0.01, 0.02);
    ear.rotation.z = side * 0.08;
    head.add(ear);
  });

  // 硬朗银灰下颌嘴线
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.014, 0.018), darkSilverMat);
  mouth.position.set(0, -0.145, -0.258);
  head.add(mouth);
}

// ── 8. 艾莎（Elsa · 冰雪奇缘柔美 3D 动画电影重塑）────────────
function getElsaFaceTex() {
  return cachedTex('elsa_face_v4', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#fff0e6';
    ctx.fillRect(0, 0, w, h);

    // 柔润瓷白暖肌立体光感
    const g = ctx.createRadialGradient(w * 0.5, h * 0.48, 22, w * 0.5, h * 0.50, 185);
    g.addColorStop(0, 'rgba(255,254,252,0.42)');
    g.addColorStop(0.68, 'rgba(255,236,225,0.0)');
    g.addColorStop(1, 'rgba(232,182,168,0.20)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 柔和樱花粉双颊腮红 + 淡紫丁香眼影 + 浅金棕纤细弯眉
    [-1, 1].forEach((s) => {
      const cx = w * (0.5 + s * 0.118);
      const cy = h * 0.565;
      const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 44);
      bg.addColorStop(0, 'rgba(255, 130, 162, 0.62)');
      bg.addColorStop(1, 'rgba(255, 130, 162, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, 44, 0, Math.PI * 2);
      ctx.fill();

      // 淡紫丁香眼影
      const ex = w * (0.5 + s * 0.078);
      const ey = h * 0.485;
      const eg = ctx.createRadialGradient(ex, ey, 4, ex, ey, 32);
      eg.addColorStop(0, 'rgba(196, 126, 224, 0.58)');
      eg.addColorStop(1, 'rgba(196, 126, 224, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 32, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // 柔美浅金棕拱形柳叶眉（精准位于眼睛上方）
      ctx.strokeStyle = '#9e7c4c';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * (0.5 + s * 0.036), h * 0.438);
      ctx.quadraticCurveTo(w * (0.5 + s * 0.078), h * 0.412, w * (0.5 + s * 0.118), h * 0.436);
      ctx.stroke();
    });

    // 甜美微笑玫瑰红唇（轻扬嘴角 + 柔和下唇高光）
    const mx = w * 0.5;
    const my = h * 0.635;
    ctx.fillStyle = '#e54d7c';
    ctx.beginPath();
    ctx.moveTo(mx - 28, my - 6);
    ctx.quadraticCurveTo(mx - 11, my - 11, mx, my - 4);
    ctx.quadraticCurveTo(mx + 11, my - 11, mx + 28, my - 6);
    ctx.quadraticCurveTo(mx, my + 18, mx - 28, my - 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 26, 65, 0.55)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(mx - 25, my - 5);
    ctx.quadraticCurveTo(mx, my + 6, mx + 25, my - 5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.beginPath();
    ctx.ellipse(mx, my + 4.5, 9, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }, false);
}

function buildElsa(head, h) {
  const elsaFaceTex = getElsaFaceTex();
  const skinMat = heroMat(0xffffff, {
    map: elsaFaceTex,
    roughness: 0.52,
    metalness: 0.0,
    // 使用 emissiveMap 同步贴图自发光：既彻底防绿光偏色，又 100% 保留红唇、腮红、眉眼妆容饱和度！
    emissive: 0xffffff,
    emissiveMap: elsaFaceTex,
    emissiveIntensity: 0.38,
  });

  // 柔和甜美迪士尼少女心形脸（协调饱满头身比例）
  const skullGeo = createSculptedHead({
    rx: 0.242, ry: 0.246, rz: 0.236,
    deform(p) {
      const front = Math.max(0, -p.nz);
      if (p.ny < -0.22) {
        const t = (-p.ny - 0.22) / 0.78;
        p.x *= 1 - t * 0.30;
        p.z *= 1 - t * 0.06;
      }
      const cheek = gauss(Math.abs(p.nx), 0.50, 0.24) * gauss(p.ny, -0.20, 0.20) * front;
      p.z -= cheek * 0.016;
      const nose = gauss(p.nx, 0, 0.08) * gauss(p.ny, -0.10, 0.10) * Math.pow(front, 2.2);
      p.z -= nose * 0.026;
      const eyeL = gauss(p.nx, -0.35, 0.17) * gauss(p.ny, -0.02, 0.16) * front;
      const eyeR = gauss(p.nx, 0.35, 0.17) * gauss(p.ny, -0.02, 0.16) * front;
      p.z += (eyeL + eyeR) * 0.026;
    },
  });
  const skull = new THREE.Mesh(skullGeo, skinMat);
  skull.castShadow = true;
  head.add(skull);

  // 温柔优雅的杏仁状冰蓝大眼（内嵌贴合眼窝绝不外凸，柔和紫粉上眼睑 + 纤翘睫毛）
  [-1, 1].forEach((side) => {
    addCinemaEye(head, {
      x: side * 0.084, y: -0.006, z: -0.202, r: 0.052,
      irisHex: '#4bc6f9', rimHex: '#1f649c',
      scale: [1.08, 0.96, 0.34], rotY: -side * 0.20,
      eyelidRatio: 0.38, eyelidColor: 0xe8bce0,
      lashes: true,
    });
  });

  // 冰雪奇缘标志性「月光雪白铂金」柔亮秀发（明亮自发光暖白金，任何角度都绝不发绿发灰！）
  const hairMat = heroMat(0xfef9e8, {
    roughness: 0.48,
    metalness: 0.0,
    emissive: 0xfff5d8,
    emissiveIntensity: 0.48,
  });

  // 完整饱满的后脑与头顶雕塑发壳（从前后左右看都饱满蓬松，绝不露秃脑勺！）
  const hairHelmetGeo = createSculptedHead({
    rx: 0.266, ry: 0.262, rz: 0.258,
    segU: 36, segV: 26,
    deform(p) {
      // 后脑微蓬松、头顶微高挑，正脸区域自然向后让出精致五官
      if (p.nz < -0.18 && p.ny < 0.42) {
        const mask = Math.min(1, (-p.nz - 0.18) * 1.45) * Math.min(1, (0.42 - p.ny) * 2.2);
        p.z += mask * 0.125;
      }
      if (p.ny > 0.25) {
        p.y += (p.ny - 0.25) * 0.048;
      }
      if (p.nz > 0.2 && p.ny < 0.15) {
        p.z += (p.nz - 0.2) * 0.035;
      }
    },
  });
  const hairHelmet = new THREE.Mesh(hairHelmetGeo, hairMat);
  hairHelmet.position.set(0, 0.022, 0.032);
  hairHelmet.castShadow = true;
  head.add(hairHelmet);

  // 标志性高蓬松优雅侧分大背头 + 柔美弧形斜刘海（厚实顺滑丝带包裹额角与双鬓）
  [
    // 1) 主侧分蓬松流线大刘海（丰盈遮盖发际线）
    [[-0.19, 0.15, -0.17], [-0.06, 0.23, -0.218], [0.10, 0.26, -0.16], [0.23, 0.17, -0.01], [0.24, 0.02, 0.15]],
    [[-0.14, 0.20, -0.16], [0.02, 0.29, -0.165], [0.16, 0.28, -0.06], [0.25, 0.14, 0.09], [0.20, -0.04, 0.19]],
    [[-0.04, 0.25, -0.11], [0.10, 0.31, -0.06], [0.21, 0.25, 0.07], [0.21, 0.05, 0.20]],
    // 2) 额前柔美弧形斜刘海
    [[-0.19, 0.13, -0.17], [-0.11, 0.14, -0.222], [0.00, 0.17, -0.228], [0.12, 0.19, -0.195]],
    // 3) 两侧蓬松耳鬓弧形发缕（修饰脸颊轮廓）
    [[-0.17, 0.18, -0.15], [-0.24, 0.08, -0.08], [-0.25, -0.05, 0.04], [-0.17, -0.15, 0.16]],
    [[0.15, 0.19, -0.14], [0.24, 0.09, -0.07], [0.26, -0.05, 0.05], [0.18, -0.15, 0.17]],
  ].forEach((pts, idx) => {
    const w0 = idx < 3 ? 0.068 : (idx === 3 ? 0.048 : 0.056);
    const h0 = idx < 3 ? 0.044 : 0.034;
    lock(head, pts, (t) => [w0 * (0.88 + 0.18 * Math.sin(t * Math.PI)) * (1 - 0.34 * t), h0 * (1 - 0.32 * t)], hairMat, 22, 10);
  });

  // 标志性丰盈雪白鱼骨麻花长辫（沿肩颈外侧优雅垂落，绝不穿模手臂与胸前）
  const braidPts = [
    [0.08, -0.11, 0.22],
    [0.19, -0.19, 0.16],
    [0.25, -0.31, 0.06],
    [0.26, -0.45, -0.03],
    [0.24, -0.59, -0.07],
    [0.21, -0.72, -0.08],
  ];
  const crystalMat = heroMat(0xe6fbff, {
    roughness: 0.10, metalness: 0.18, emissive: 0x7ce2ff, emissiveIntensity: 0.72,
  });
  // 连续丰盈编织主辫 + 立体交叉麻花瓣
  lock(
    head,
    braidPts,
    (t) => [
      (0.066 * (1 - 0.52 * t)) * (1 + 0.18 * Math.sin(t * Math.PI * 12)),
      (0.050 * (1 - 0.52 * t)) * (1 + 0.18 * Math.cos(t * Math.PI * 12)),
    ],
    hairMat,
    30,
    10,
  );
  lock(head, [
    [0.21, -0.70, -0.08],
    [0.20, -0.79, -0.07],
    [0.18, -0.86, -0.05],
  ], (t) => 0.036 * (1 - t * 0.85), hairMat, 10, 6);

  // 沿辫身点缀 3 枚精致冰晶雪花发饰
  [[0.258, -0.33, 0.04], [0.264, -0.49, -0.05], [0.230, -0.64, -0.09]].forEach(([fx, fy, fz]) => {
    const flake = new THREE.Mesh(new THREE.OctahedronGeometry(0.019, 0), crystalMat);
    flake.scale.set(1.1, 1.1, 0.45);
    flake.position.set(fx, fy, fz);
    head.add(flake);
  });

  // 精致冰雪女王发冠
  const tiara = new THREE.Group();
  tiara.position.set(0.02, 0.285, -0.105);
  tiara.rotation.x = -0.20;
  const tiaraBase = new THREE.Mesh(new THREE.TorusGeometry(0.120, 0.008, 10, 26, Math.PI * 0.82), crystalMat);
  tiaraBase.rotation.x = Math.PI / 2;
  tiaraBase.rotation.z = Math.PI * 0.09;
  tiara.add(tiaraBase);
  [[0, 0.048, -0.078, 0.048], [-0.045, 0.032, -0.068, 0.034], [0.045, 0.032, -0.068, 0.034]].forEach(([x, y, z, ht]) => {
    const sp = new THREE.Mesh(new THREE.OctahedronGeometry(ht * 0.40, 0), crystalMat);
    sp.scale.set(0.55, 1.45, 0.40);
    sp.position.set(x, y, z);
    tiara.add(sp);
  });
  head.add(tiara);
}

// ── 明星角色头部主入口 ────────────────────────────────────────
export function buildHeroHead(riderCfg) {
  const h = riderCfg.hero;
  const head = new THREE.Group();
  const ears = [];

  switch (riderCfg.id) {
    case 'pikachu':   buildPikachu(head, h, ears); break;
    case 'nick':      buildNick(head, h, ears); break;
    case 'minion':    buildMinion(head, h); break;
    case 'qiqiang':   buildQiqiang(head, h); break;
    case 'snowwhite': buildSnowWhite(head, h); break;
    case 'spiderman': buildSpiderMan(head, h); break;
    case 'ultraman':  buildUltraman(head, h); break;
    case 'elsa':      buildElsa(head, h); break;
    default:          buildPikachu(head, h, ears); break;
  }

  return { head, ears };
}

// ── 明星角色专属服饰与装备（高拟真细节）────────────────────────
export function buildHeroGear(riderCfg, riderGroup) {
  const h = riderCfg.hero;
  if (!h) return;

  if (riderCfg.id === 'pikachu') {
    const stripeMat = heroMat(h.stripe, { roughness: 0.56 });
    [0.24, 0.36].forEach((y) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.05), stripeMat);
      s.position.set(0, y, 0.215);
      s.rotation.x = -0.2;
      riderGroup.add(s);
    });
    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, 0);
    tailShape.lineTo(0.05, 0.14);
    tailShape.lineTo(-0.04, 0.18);
    tailShape.lineTo(0.03, 0.34);
    tailShape.lineTo(-0.06, 0.42);
    tailShape.lineTo(0.16, 0.64);
    tailShape.lineTo(0.28, 0.50);
    tailShape.lineTo(0.11, 0.34);
    tailShape.lineTo(0.16, 0.26);
    tailShape.lineTo(0.09, 0.14);
    tailShape.lineTo(0.12, 0.02);
    tailShape.closePath();
    const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
      depth: 0.038, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.010, bevelSegments: 2,
    });
    tailGeo.center();
    const tail = new THREE.Mesh(tailGeo, heroMat(h.tail, { roughness: 0.42 }));
    tail.position.set(0.06, 0.30, 0.38);
    tail.rotation.y = Math.PI / 2 - 0.15;
    tail.rotation.x = -0.25;
    tail.castShadow = true;
    riderGroup.add(tail);
    return;
  }

  if (riderCfg.id === 'nick') {
    // 衬衫翻领
    const collarMat = heroMat(0xffffff, { map: getNickShirtTex(), roughness: 0.56 });
    [-1, 1].forEach((side) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.075), collarMat);
      col.position.set(side * 0.075, 0.56, -0.14);
      col.rotation.set(0.3, side * 0.35, -side * 0.22);
      riderGroup.add(col);
    });
    // 深蓝红条纹领带
    const tieMat = heroMat(h.tie, { roughness: 0.38 });
    const knot = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 1), tieMat);
    knot.position.set(0, 0.52, -0.225);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.30, 4), tieMat);
    blade.rotation.x = Math.PI - 0.20;
    blade.scale.set(1, 1, 0.32);
    blade.position.set(0, 0.35, -0.220);
    riderGroup.add(knot, blade);
    // ZPD 金色警徽
    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.052, 0.018, 6),
      heroMat(h.badge, { roughness: 0.18, metalness: 0.85 }),
    );
    badge.rotation.x = Math.PI / 2 - 0.20;
    badge.position.set(0.125, 0.44, -0.215);
    riderGroup.add(badge);
    // 丰盈多层雕塑狐狸大尾巴
    const tail = new THREE.Mesh(createLoftedSpine([
      { pos: [0, 0, 0], rx: 0.06, rz: 0.06 },
      { pos: [0, 0.10, 0.16], rx: 0.13, rz: 0.13 },
      { pos: [0, 0.18, 0.32], rx: 0.14, rz: 0.14 },
      { pos: [0, 0.22, 0.46], rx: 0.09, rz: 0.09 },
    ], 18, true), heroMat(h.skin, { roughness: 0.54 }));
    tail.position.set(0, 0.06, 0.18);
    tail.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.18, 16), heroMat(h.cream, { roughness: 0.54 }));
    tip.position.set(0, 0.29, 0.72);
    tip.rotation.x = Math.PI * 0.42;
    riderGroup.add(tail, tip);
    return;
  }

  if (riderCfg.id === 'minion') {
    const denimMat = heroMat(0xffffff, { map: getDenimTex(), roughness: 0.62 });
    const btnMat = heroMat(0x161822, { roughness: 0.24, metalness: 0.65 });
    const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.296, 0.278, 0.29, 28), denimMat);
    bottom.position.set(0, 0.155, -0.025);
    bottom.rotation.x = -0.14;
    riderGroup.add(bottom);
    const bib = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.25, 0.048), denimMat);
    bib.position.set(0, 0.38, -0.275);
    bib.rotation.x = -0.14;
    riderGroup.add(bib);
    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.012, 20), btnMat);
    emblem.rotation.x = Math.PI / 2 - 0.14;
    emblem.position.set(0, 0.36, -0.305);
    riderGroup.add(emblem);
    [-1, 1].forEach((side) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.26, 0.032), denimMat);
      strap.position.set(side * 0.14, 0.47, -0.22);
      strap.rotation.set(-0.42, 0, -side * 0.18);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.016, 14), btnMat);
      btn.rotation.x = Math.PI / 2 - 0.14;
      btn.position.set(side * 0.132, 0.45, -0.295);
      riderGroup.add(strap, btn);
    });
    return;
  }

  if (riderCfg.id === 'qiqiang') {
    const trimMat = heroMat(0x284e82, { roughness: 0.56 });
    [-1, 1].forEach((side) => {
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.082, 0.022), trimMat);
      pocket.position.set(side * 0.11, 0.22, -0.215);
      pocket.rotation.x = -0.16;
      pocket.rotation.y = -side * 0.26;
      riderGroup.add(pocket);
    });
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.40, 0.020), heroMat(0xd4dae4, { roughness: 0.24, metalness: 0.72 }));
    zip.position.set(0, 0.30, -0.228);
    zip.rotation.x = -0.18;
    riderGroup.add(zip);
    // 标志性伐木小斧头斜背在身后
    const axe = new THREE.Group();
    axe.position.set(0.04, 0.36, 0.22);
    axe.rotation.z = -0.62;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.024, 0.62, 12), heroMat(0x8a5228, { roughness: 0.64 }));
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.135, 0.028), heroMat(0xdbe3ef, { roughness: 0.18, metalness: 0.85 }));
    blade.position.set(0.075, 0.24, 0);
    axe.add(handle, blade);
    riderGroup.add(axe);
    return;
  }

  if (riderCfg.id === 'snowwhite') {
    // 蓬松丝绸金裙（脊柱放样钟形褶皱长裙）
    const skirtMat = heroMat(0xffffff, { map: getSnowDressTex(), roughness: 0.36, metalness: 0.08 });
    const skirt = new THREE.Mesh(createLoftedSpine([
      { pos: [0, -0.22, 0], rx: 0.40, rz: 0.36 },
      { pos: [0, -0.06, 0], rx: 0.35, rz: 0.32 },
      { pos: [0, 0.10, 0], rx: 0.25, rz: 0.22 },
      { pos: [0, 0.19, 0], rx: 0.16, rz: 0.14 },
    ], 32, false), skirtMat);
    skirt.position.set(0, 0.0, -0.03);
    skirt.castShadow = true;
    riderGroup.add(skirt);

    // 宫廷白色扇形立领
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.145, 0.15, 22, 1, true, Math.PI * 0.18, Math.PI * 0.64),
      heroMat(0xffffff, { roughness: 0.32, side: THREE.DoubleSide }),
    );
    collar.position.set(0, 0.56, 0.04);
    collar.rotation.x = 0.26;
    riderGroup.add(collar);

    // 蓝底红条纹泡泡袖
    const sleeveMat = heroMat(0x2068cc, { roughness: 0.42 });
    const slashMat = heroMat(0xd91c34, { roughness: 0.36 });
    [-1, 1].forEach((side) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 14), sleeveMat);
      puff.position.set(side * 0.23, 0.48, -0.08);
      puff.scale.set(1.06, 0.96, 1.0);
      riderGroup.add(puff);
      for (const ang of [-0.45, 0, 0.45]) {
        const sl = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.056, 6, 8), slashMat);
        sl.position.set(side * (0.23 + Math.cos(ang) * 0.082), 0.48, -0.08 + Math.sin(ang) * 0.082);
        riderGroup.add(sl);
      }
    });
    // 红丝带腰封
    const sash = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 10, 28), slashMat);
    sash.rotation.x = Math.PI / 2;
    sash.position.set(0, 0.19, -0.03);
    riderGroup.add(sash);
    return;
  }

  if (riderCfg.id === 'spiderman') {
    // 背后立体蜘蛛标志 + 银色手腕蛛丝发射器
    const spiderMat = heroMat(0x0f1018, { roughness: 0.24, metalness: 0.38 });
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 10), spiderMat);
    back.scale.set(0.85, 1.25, 0.32);
    back.position.set(0, 0.34, 0.175);
    riderGroup.add(back);
    [-1, 1].forEach((side) => {
      [-0.7, -0.25, 0.25, 0.7].forEach((ang) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.016, 0.014), spiderMat);
        leg.position.set(side * 0.068, 0.34 + ang * 0.068, 0.178);
        leg.rotation.z = side * ang * 0.65;
        riderGroup.add(leg);
      });
    });
    return;
  }

  if (riderCfg.id === 'ultraman') {
    // 标志性金属环发光青蓝「彩色计时器」（精准贴合钛银胸甲前表面）
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.062, 0.015, 12, 24),
      heroMat(0xeef4fc, { roughness: 0.16, metalness: 0.88 }),
    );
    bezel.position.set(0, 0.38, -0.268);
    bezel.rotation.x = -0.20;
    const timer = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 18, 14),
      heroMat(h.timer, { roughness: 0.06, metalness: 0.1, emissive: h.timer, emissiveIntensity: 1.45 }),
    );
    timer.scale.set(1, 1, 0.42);
    timer.position.set(0, 0.38, -0.272);
    timer.rotation.x = -0.20;
    // 红银护肩
    [-1, 1].forEach((side) => {
      const paul = new THREE.Mesh(
        new THREE.SphereGeometry(0.106, 16, 12),
        heroMat(h.red, { roughness: 0.22, metalness: 0.48 }),
      );
      paul.scale.set(1.06, 0.80, 1.06);
      paul.position.set(side * 0.255, 0.49, -0.075);
      riderGroup.add(paul);
    });
    riderGroup.add(bezel, timer);
    return;
  }

  if (riderCfg.id === 'elsa') {
    const skirtMat = heroMat(0xffffff, {
      map: getElsaBodiceTex(), roughness: 0.24, metalness: 0.12,
      emissive: 0x3ab8ec, emissiveIntensity: 0.14,
    });
    // 修身优雅 A 字冰蓝丝缎礼服长裙（流畅自然垂坠，不僵硬鼓包）
    const skirt = new THREE.Mesh(createLoftedSpine([
      { pos: [0, -0.25, 0], rx: 0.36, rz: 0.32 },
      { pos: [0, -0.08, 0], rx: 0.29, rz: 0.26 },
      { pos: [0, 0.08, 0], rx: 0.21, rz: 0.19 },
      { pos: [0, 0.19, 0], rx: 0.145, rz: 0.125 },
    ], 32, false), skirtMat);
    skirt.position.set(0, 0.0, -0.03);
    skirt.castShadow = true;

    // 精致银白冰晶腰带 + 胸前小巧雪花冰晶胸针
    const frostMat = heroMat(0xe6fbff, {
      roughness: 0.12, metalness: 0.28, emissive: 0x72e0ff, emissiveIntensity: 0.65,
    });
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.016, 10, 28), frostMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 0.185, -0.03);

    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), frostMat);
    gem.scale.set(0.9, 1.35, 0.45);
    gem.position.set(0, 0.39, -0.195);
    riderGroup.add(skirt, belt, gem);
  }
}

export function getElsaCapeMaterial() {
  return heroMat(0xffffff, {
    map: getElsaCapeTex(),
    transparent: true,
    opacity: 0.82,
    roughness: 0.16,
    metalness: 0.20,
    emissive: 0x3ec8ff,
    emissiveIntensity: 0.24,
    side: THREE.DoubleSide,
  });
}

// ── 精致级角色专属 3D 华丽部件（保持接口兼容并增强金属/发光品质）──
export function buildHeroPremium(riderCfg, { head, riderGroup, root }) {
  const tier = riderCfg.fx?.tier ?? 1;
  if (tier < 2) return null;

  const h = riderCfg.hero || {};
  const animated = [];
  const starGeo = new THREE.OctahedronGeometry(0.062, 0);

  if (riderCfg.id === 'snowwhite') {
    const crownMat = heroMat(0xffd24c, { roughness: 0.16, metalness: 0.85, emissive: 0x8a5200, emissiveIntensity: 0.24 });
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.015, 10, 26), crownMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.31, -0.02);
    head.add(crown);
    const orbit = new THREE.Group();
    orbit.position.set(0, 0.55, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const g = new THREE.Mesh(starGeo, heroMat(i % 2 ? 0xff4d6d : 0xffd166, { emissive: i % 2 ? 0xff4d6d : 0xffd166, emissiveIntensity: 0.65 }));
      g.position.set(Math.cos(a) * 0.58, (i % 2) * 0.16, Math.sin(a) * 0.58);
      g.scale.setScalar(0.8);
      orbit.add(g);
    }
    riderGroup.add(orbit);
    animated.push({ type: 'orbit', obj: orbit, speed: 1.5 });
  } else if (riderCfg.id === 'spiderman') {
    const webGroup = new THREE.Group();
    const webMat = heroMat(0xffffff, { roughness: 0.22, emissive: 0xd0eaff, emissiveIntensity: 0.45 });
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.46 + i * 0.12, 0.012, 8, 28, Math.PI * 1.15), webMat);
      r.position.set(0, 0.55 + i * 0.08, 0.08);
      r.rotation.set(0.35 + i * 0.18, i * 0.9, 0.2);
      webGroup.add(r);
    }
    riderGroup.add(webGroup);
    animated.push({ type: 'orbit', obj: webGroup, speed: 1.9 });
  } else if (riderCfg.id === 'ultraman') {
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.022, 12, 36),
      heroMat(0x70f8ff, { roughness: 0.1, emissive: 0x38e8ff, emissiveIntensity: 0.95 }),
    );
    halo.position.set(0, 0.65, 0.18);
    halo.rotation.x = 0.25;
    riderGroup.add(halo);
    animated.push({ type: 'spin', obj: halo, speed: 2.2 });
    if (tier >= 4) {
      const beamRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.88, 0.018, 10, 40),
        heroMat(0xffea70, { emissive: 0xffd13b, emissiveIntensity: 0.85, transparent: true, opacity: 0.72 }),
      );
      beamRing.rotation.x = Math.PI / 2;
      beamRing.position.set(0, 0.06, 0);
      root.add(beamRing);
      animated.push({ type: 'pulse', obj: beamRing, speed: 3.4 });
    }
  } else if (riderCfg.id === 'elsa') {
    const flakeGroup = new THREE.Group();
    flakeGroup.position.set(0, 0.65, 0);
    const flakeMat = heroMat(0xcaf6ff, { roughness: 0.08, metalness: 0.3, emissive: 0x52dcff, emissiveIntensity: 0.8 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const f = new THREE.Mesh(starGeo, flakeMat);
      f.position.set(Math.cos(a) * 0.64, Math.sin(i * 1.4) * 0.22, Math.sin(a) * 0.64);
      f.scale.set(0.95, 1.35, 0.4);
      flakeGroup.add(f);
    }
    riderGroup.add(flakeGroup);
    animated.push({ type: 'orbit', obj: flakeGroup, speed: 1.4 });
    const iceRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.90, 0.020, 10, 44),
      heroMat(0x9beeff, { emissive: 0x45d6ff, emissiveIntensity: 0.85, transparent: true, opacity: 0.78 }),
    );
    iceRing.rotation.x = Math.PI / 2;
    iceRing.position.set(0, 0.05, 0);
    root.add(iceRing);
    animated.push({ type: 'pulse', obj: iceRing, speed: 2.8 });
  } else if (riderCfg.id === 'nick') {
    const glint = new THREE.Mesh(starGeo, heroMat(0xffe066, { emissive: 0xffb703, emissiveIntensity: 0.85 }));
    glint.position.set(0.14, 0.44, -0.25);
    glint.scale.setScalar(0.55);
    riderGroup.add(glint);
    animated.push({ type: 'pulse', obj: glint, speed: 3.0 });
  } else if (h.cheek) {
    const spark = new THREE.Mesh(starGeo, heroMat(0xffe14d, { emissive: 0xffc800, emissiveIntensity: 0.85 }));
    spark.position.set(0.32, 0.56, 0.16);
    spark.scale.setScalar(0.65);
    riderGroup.add(spark);
    animated.push({ type: 'pulse', obj: spark, speed: 4.0 });
  }

  return {
    update(dt, time, reduced = false) {
      if (reduced) return;
      for (const a of animated) {
        if (a.type === 'orbit') a.obj.rotation.y += dt * a.speed;
        else if (a.type === 'spin') a.obj.rotation.z += dt * a.speed;
        else if (a.type === 'pulse') {
          const s = 0.94 + Math.sin(time * a.speed) * 0.08;
          a.obj.scale.setScalar(s);
        }
      }
    },
  };
}

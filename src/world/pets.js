import * as THREE from 'three';
import { toonMat, glossMat } from './toon.js';

/** 统一添加水灵卡通眼睛 + 白色高光 + 粉红腮红（脸朝 -Z，兼容商店缩略图与赛道前视） */
function addCuteFace(parent, { y = 0.04, z = -0.22, eyeX = 0.095, eyeR = 0.042, cheekCol = 0xff85a1, smile = true } = {}) {
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x222536 });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cheekMat = toonMat(cheekCol, { emissive: cheekCol, emissiveIntensity: 0.15 });

  [-1, 1].forEach((s) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 10, 10), eyeMat);
    eye.position.set(s * eyeX, y, z);
    parent.add(eye);

    const shine = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.4, 8, 8), shineMat);
    shine.position.set(s * eyeX - s * eyeR * 0.25, y + eyeR * 0.28, z - eyeR * 0.8);
    parent.add(shine);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.78, 8, 8), cheekMat);
    cheek.scale.set(1.2, 0.72, 0.5);
    cheek.position.set(s * (eyeX + eyeR * 1.15), y - eyeR * 0.95, z + 0.015);
    parent.add(cheek);
  });

  if (smile) {
    const mouth = new THREE.Mesh(
      new THREE.TorusGeometry(eyeR * 0.75, eyeR * 0.22, 6, 12, Math.PI),
      eyeMat,
    );
    mouth.position.set(0, y - eyeR * 0.75, z - 0.01);
    mouth.rotation.z = Math.PI;
    parent.add(mouth);
  }
}

function makeStarGeo(outerR = 0.30, innerR = 0.15, depth = 0.13) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.032,
    bevelSegments: 3,
  });
  geo.center();
  return geo;
}

/**
 * 伴飞宠物 3D 建模工坊：全部 6 只萌宠均有完整角色造型、表情与动态组件
 * 模型默认朝 -Z（骑行前进方向，同时兼容商店 3/4 正面缩略图）。
 */
export function buildPet(petCfg) {
  const root = new THREE.Group();
  const wings = [];
  const orbiters = [];
  let tail = null;
  let flame = null;
  let antenna = null;

  // Fever 能量光环（平时隐藏，Fever / 冲刺时点亮）
  const aura = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.035, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.65 }),
  );
  aura.rotation.x = Math.PI / 2;
  aura.position.y = -0.18;
  aura.visible = false;
  root.add(aura);

  if (petCfg.id === 'star') {
    // ── 发光小星：圆润金星 + 迷你小皇冠 + 水灵大眼腮红 + 环绕星尘 ──
    const body = new THREE.Mesh(
      makeStarGeo(0.32, 0.16, 0.12),
      glossMat(petCfg.color, { emissive: 0xffb703, emissiveIntensity: 0.42, roughness: 0.22 }),
    );
    root.add(body);
    addCuteFace(root, { y: 0.01, z: -0.105, eyeX: 0.072, eyeR: 0.034 });

    // 迷你小皇冠
    const crown = new THREE.Group();
    crown.position.set(0, 0.29, 0);
    crown.rotation.z = -0.12;
    const cMat = glossMat(0xffd166, { emissive: 0xff9f1c, emissiveIntensity: 0.35, metalness: 0.25 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.06, 10), cMat);
    crown.add(base);
    [-0.06, 0, 0.06].forEach((cx, i) => {
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.028, i === 1 ? 0.09 : 0.065, 6), cMat);
      tip.position.set(cx, 0.05, 0);
      crown.add(tip);
    });
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4d8d }));
    gem.position.set(0, 0.01, -0.075);
    crown.add(gem);
    root.add(crown);

    // 3 颗环绕小星尘
    const orbGroup = new THREE.Group();
    const orbCols = [0xffffff, 0x72efdd, 0xff85b3];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshBasicMaterial({ color: orbCols[i] }),
      );
      orb.position.set(Math.cos(a) * 0.42, Math.sin(a * 2) * 0.1, Math.sin(a) * 0.42);
      orbGroup.add(orb);
    }
    root.add(orbGroup);
    orbiters.push(orbGroup);
  } else if (petCfg.id === 'bee') {
    // ── 糖果小蜜蜂：圆胖条纹蜜蜂 + 笑脸 + 弹性触角 + 半透明彩虹双翼 + 小尾针 ──
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), toonMat(0xffd22b));
    body.scale.set(0.96, 0.94, 1.24);
    root.add(body);

    // 两条饱满黑条纹
    const stripeMat = toonMat(0x2b2d42);
    [-0.01, 0.13].forEach((sz, idx) => {
      const r = idx === 0 ? 0.228 : 0.195;
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(r, 0.036, 8, 20), stripeMat);
      stripe.position.z = sz;
      root.add(stripe);
    });

    // 小尾针
    const stinger = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 8), stripeMat);
    stinger.rotation.x = Math.PI / 2;
    stinger.position.set(0, -0.02, 0.32);
    root.add(stinger);

    // 脸朝 -Z
    addCuteFace(root, { y: 0.02, z: -0.26, eyeX: 0.088, eyeR: 0.038 });

    // 两根可爱的弹性触角
    [-1, 1].forEach((s) => {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 6), stripeMat);
      stem.position.set(s * 0.07, 0.24, -0.14);
      stem.rotation.z = -s * 0.32;
      stem.rotation.x = -0.25;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), toonMat(0xff6b8b, { emissive: 0xff6b8b, emissiveIntensity: 0.2 }));
      tip.position.set(s * 0.11, 0.31, -0.17);
      root.add(stem, tip);
    });

    // 半透明发光双翼（前大后小）
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0xe6faff,
      emissive: 0x72efdd,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.78,
      roughness: 0.15,
    });
    [-1, 1].forEach((s) => {
      const wPivot = new THREE.Group();
      wPivot.position.set(s * 0.14, 0.15, 0.02);
      const wMain = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), wingMat);
      wMain.scale.set(1.35, 0.22, 0.82);
      wMain.position.set(s * 0.16, 0.04, 0);
      const wSub = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 8), wingMat);
      wSub.scale.set(1.15, 0.2, 0.75);
      wSub.position.set(s * 0.12, 0.01, 0.12);
      wPivot.add(wMain, wSub);
      root.add(wPivot);
      wings.push({ mesh: wPivot, side: s, speed: 32, amp: 0.65 });
    });
  } else if (petCfg.id === 'dragon') {
    // ── 迷你小飞龙：完整萌龙（圆龙头 + 小弯角 + 浅色肚皮 + 背鳍 + 龙翼 + 摆尾 + 喷火） ──
    const scaleMat = toonMat(0x38e4f5, { emissive: 0x22c7e8, emissiveIntensity: 0.14 });
    const bellyMat = toonMat(0xfff5c0);
    const accentMat = toonMat(0xa855f7, { emissive: 0x9333ea, emissiveIntensity: 0.18 });

    // 圆胖龙身 + 浅黄小肚皮
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), scaleMat);
    torso.scale.set(0.95, 0.92, 1.25);
    torso.position.set(0, -0.04, 0.08);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), bellyMat);
    belly.scale.set(0.92, 0.85, 1.05);
    belly.position.set(0, -0.08, 0.02);
    root.add(torso, belly);

    // 萌萌大龙头（朝 -Z）
    const head = new THREE.Group();
    head.position.set(0, 0.14, -0.16);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), scaleMat);
    skull.scale.set(1.04, 0.95, 1.08);
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), scaleMat);
    snout.scale.set(1.15, 0.75, 0.95);
    snout.position.set(0, -0.05, -0.14);
    head.add(skull, snout);
    addCuteFace(head, { y: 0.03, z: -0.175, eyeX: 0.085, eyeR: 0.038, smile: false });

    // 一对小金色龙角 + 小尖耳
    const hornMat = toonMat(0xffd166);
    [-1, 1].forEach((s) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.13, 8), hornMat);
      horn.position.set(s * 0.085, 0.19, 0.02);
      horn.rotation.z = -s * 0.35;
      horn.rotation.x = 0.25;
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 6), accentMat);
      ear.position.set(s * 0.17, 0.07, 0.05);
      ear.rotation.z = -s * 1.1;
      head.add(horn, ear);
    });
    root.add(head);

    // 背部紫色小锯齿鳍
    [0, 0.11, 0.22].forEach((sz, i) => {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.095 - i * 0.015, 6), accentMat);
      fin.position.set(0, 0.15 - i * 0.02, sz);
      fin.rotation.x = 0.35;
      root.add(fin);
    });

    // 小脚丫
    [-1, 1].forEach((s) => {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), scaleMat);
      foot.position.set(s * 0.11, -0.21, 0.06);
      root.add(foot);
    });

    // 紫色扇动龙翼
    [-1, 1].forEach((s) => {
      const wPivot = new THREE.Group();
      wPivot.position.set(s * 0.15, 0.05, 0.06);
      const wing = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.36, 4), accentMat);
      wing.scale.set(0.32, 1, 1.15);
      wing.rotation.z = -s * 1.25;
      wing.position.set(s * 0.16, 0.06, 0.02);
      wPivot.add(wing);
      root.add(wPivot);
      wings.push({ mesh: wPivot, side: s, speed: 18, amp: 0.55 });
    });

    // 摇摆龙尾 + 爱心紫色尾尖
    tail = new THREE.Group();
    tail.position.set(0, -0.05, 0.28);
    const tSeg = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.32, 8), scaleMat);
    tSeg.rotation.x = Math.PI / 2 + 0.15;
    tSeg.position.set(0, 0.02, 0.14);
    const tTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), accentMat);
    tTip.position.set(0, 0.05, 0.30);
    tail.add(tSeg, tTip);
    root.add(tail);

    // 冲刺/Fever 时嘴前喷出可爱彩虹小火苗
    flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.065, 0.22, 8),
      new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.9 }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0, 0.07, -0.42);
    flame.visible = false;
    root.add(flame);
  } else if (petCfg.id === 'unicorn') {
    // ── 彩虹独角兽：奶白小飞马 + 金色螺旋独角 + 七彩鬃毛 + 天使羽翼 ──
    const bodyMat = toonMat(0xffffff);
    const hoofMat = toonMat(0xff85b3);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 12), bodyMat);
    body.scale.set(0.9, 0.92, 1.25);
    body.position.set(0, -0.04, 0.08);
    root.add(body);

    const head = new THREE.Group();
    head.position.set(0, 0.15, -0.15);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), bodyMat);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 10), toonMat(0xffe5f0));
    muzzle.scale.set(1.1, 0.85, 0.95);
    muzzle.position.set(0, -0.055, -0.13);
    head.add(skull, muzzle);
    addCuteFace(head, { y: 0.03, z: -0.165, eyeX: 0.08, eyeR: 0.037, smile: false });

    // 发光金色独角
    const horn = new THREE.Mesh(
      new THREE.ConeGeometry(0.038, 0.21, 10),
      glossMat(0xffd166, { emissive: 0xffb703, emissiveIntensity: 0.45 }),
    );
    horn.position.set(0, 0.22, -0.08);
    horn.rotation.x = -0.35;
    head.add(horn);

    // 双尖耳
    [-1, 1].forEach((s) => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 8), bodyMat);
      ear.position.set(s * 0.105, 0.17, 0.02);
      ear.rotation.z = -s * 0.35;
      head.add(ear);
    });

    // 七彩小鬃毛球
    [0xff595e, 0xffd166, 0x4cd964, 0x4cc9f0, 0xa855f7].forEach((col, i) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 8), toonMat(col));
      puff.position.set(0, 0.14 - i * 0.055, 0.12 + i * 0.04);
      head.add(puff);
    });
    root.add(head);

    // 4 只粉蹄小脚
    [[-0.09, -0.02], [0.09, -0.02], [-0.09, 0.18], [0.09, 0.18]].forEach(([fx, fz]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.13, 8), hoofMat);
      leg.position.set(fx, -0.21, fz);
      root.add(leg);
    });

    // 奶白天使羽翼
    [-1, 1].forEach((s) => {
      const wPivot = new THREE.Group();
      wPivot.position.set(s * 0.15, 0.04, 0.06);
      const featherA = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), toonMat(0xfff5fa, { emissive: 0xffd6e7, emissiveIntensity: 0.2 }));
      featherA.scale.set(1.4, 0.24, 0.72);
      featherA.position.set(s * 0.15, 0.05, 0);
      wPivot.add(featherA);
      root.add(wPivot);
      wings.push({ mesh: wPivot, side: s, speed: 20, amp: 0.58 });
    });

    // 彩虹蓬松尾巴
    tail = new THREE.Group();
    tail.position.set(0, -0.02, 0.30);
    [0xff85b3, 0xffe66d, 0x72efdd].forEach((col, i) => {
      const tPuff = new THREE.Mesh(new THREE.SphereGeometry(0.075 - i * 0.01, 8, 8), toonMat(col));
      tPuff.position.set(0, -i * 0.03, 0.04 + i * 0.075);
      tail.add(tPuff);
    });
    root.add(tail);
  } else if (petCfg.id === 'cloud') {
    // ── 软糖云宝宝：多层蓬松白云 + 笑眼腮红 + 头顶迷你彩虹桥 + 环绕小金星 ──
    const cloudMat = toonMat(0xffffff, { emissive: 0xdff6ff, emissiveIntensity: 0.22 });
    const puffs = [
      [0, 0.02, 0, 0.23],
      [-0.17, -0.03, 0.02, 0.17],
      [0.17, -0.03, 0.02, 0.17],
      [-0.08, 0.13, 0.03, 0.15],
      [0.10, 0.12, 0.03, 0.14],
    ];
    puffs.forEach(([x, y, z, r]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), cloudMat);
      m.position.set(x, y, z);
      root.add(m);
    });
    addCuteFace(root, { y: -0.01, z: -0.22, eyeX: 0.085, eyeR: 0.036 });

    // 头顶迷你小彩虹桥
    [0xff595e, 0xffd166, 0x4cd964, 0x38b6ff].forEach((col, i) => {
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.22 - i * 0.026, 0.015, 6, 18, Math.PI),
        toonMat(col, { emissive: col, emissiveIntensity: 0.25 }),
      );
      arc.position.set(0, 0.18, 0.02);
      root.add(arc);
    });

    // 下方漂浮 2 颗小星星
    const orbGroup = new THREE.Group();
    [-1, 1].forEach((s) => {
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), new THREE.MeshBasicMaterial({ color: 0xffe66d }));
      st.position.set(s * 0.26, -0.24, 0);
      orbGroup.add(st);
    });
    root.add(orbGroup);
    orbiters.push(orbGroup);
  } else {
    // ── 波波小飞碟（robo）：圆润太空球 + 电子笑脸屏 + 旋转天线 + 悬浮离子环 ──
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 16, 14),
      glossMat(0x4cc9f0, { emissive: 0x38b6ff, emissiveIntensity: 0.18, roughness: 0.2 }),
    );
    root.add(body);

    // 太空面罩电子屏（朝 -Z）
    const screen = new THREE.Mesh(
      new THREE.SphereGeometry(0.185, 14, 12),
      glossMat(0x1b2238, { roughness: 0.15 }),
    );
    screen.scale.set(1.05, 0.78, 0.6);
    screen.position.set(0, 0.02, -0.145);
    root.add(screen);

    // 发光电子青色笑眼
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x5ef2ff });
    [-0.072, 0.072].forEach((ex) => {
      const ledEye = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.011, 6, 12, Math.PI), ledMat);
      ledEye.position.set(ex, 0.03, -0.252);
      root.add(ledEye);
    });

    // 两侧可爱小猫耳天线罩
    [-1, 1].forEach((s) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), toonMat(0xffd166));
      ear.scale.set(0.65, 1.0, 1.0);
      ear.position.set(s * 0.23, 0.02, 0);
      root.add(ear);
    });

    // 头顶旋转雷达小天线
    antenna = new THREE.Group();
    antenna.position.set(0, 0.23, 0);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.14, 6), toonMat(0xe2e8f0));
    rod.position.y = 0.07;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
    bulb.position.y = 0.16;
    antenna.add(rod, bulb);
    root.add(antenna);

    // 底部蓝色离子悬浮环
    const hoverRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.028, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0x5ef2ff, transparent: true, opacity: 0.85 }),
    );
    hoverRing.rotation.x = Math.PI / 2;
    hoverRing.position.y = -0.25;
    root.add(hoverRing);
    orbiters.push(hoverRing);
  }

  return { root, wings, tail, orbiters, aura, flame, antenna, id: petCfg.id };
}

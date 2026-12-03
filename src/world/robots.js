import * as THREE from 'three';
import { toonMat, glossMat, damp } from './toon.js';
import { buildVehicle } from './vehicles.js';
import { getBikeCfg } from '../data/customization.js';

/**
 * 3 位高颜值卡通机甲 AI 竞速机器人配置
 * 每位拥有专属配色、头盔廓形、座驾类型和竞赛性格！
 */
export const AI_RACERS = [
  {
    id: 'volt',
    name: '闪电智械',
    shortName: '闪电',
    title: '浮板疾风王',
    colorHex: '#00bbf9',
    armor: 0xf4f8ff,
    primary: 0x00bbf9,
    accent: 0xffd166,
    glow: 0x5ef2ff,
    helmetStyle: 'vfin',
    vehicleId: 'hoverboard',
    baseLane: 0,
    // 性格：起步凶猛，玩家犹豫时最爱抢先反超
    aggressiveness: 1.05,
    rubberBand: 1.0,
    sprintPower: 1.04,
  },
  {
    id: 'blaze',
    name: '赤焰战神',
    shortName: '赤焰',
    title: '涡轮摩托手',
    colorHex: '#ff4d4d',
    armor: 0x262d42,
    primary: 0xff3b3b,
    accent: 0xffbe0b,
    glow: 0xff9f1c,
    helmetStyle: 'horns',
    vehicleId: 'moto',
    baseLane: 3,
    // 性格：中后段发力稳健，极少失误
    aggressiveness: 0.98,
    rubberBand: 1.06,
    sprintPower: 1.08,
  },
  {
    id: 'nova',
    name: '星核领航',
    shortName: '星核',
    title: '星际飞梭王',
    colorHex: '#8338ec',
    armor: 0xf0ebff,
    primary: 0x7b2cbf,
    accent: 0x4cc9f0,
    glow: 0xe0aaff,
    helmetStyle: 'halo',
    vehicleId: 'cosmic',
    baseLane: 2,
    // 性格：技术流，最后 4 关开启末段涡轮狂飙
    aggressiveness: 0.94,
    rubberBand: 1.12,
    sprintPower: 1.18,
  },
];

function makeBotBadge(name, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 76;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const draw = (rank, boosting) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Pill background
    ctx.fillStyle = boosting ? 'rgba(255, 59, 92, 0.94)' : 'rgba(18, 25, 48, 0.86)';
    ctx.strokeStyle = boosting ? '#ffd166' : colorHex;
    ctx.lineWidth = 5;
    const x = 10;
    const y = 10;
    const w = canvas.width - 20;
    const h = canvas.height - 20;
    const r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rank badge circle
    ctx.fillStyle = rank === 1 ? '#ffd166' : colorHex;
    ctx.beginPath();
    ctx.arc(42, 38, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#12182b';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${rank}`, 42, 39);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(boosting ? `${name} ⚡` : name, 74, 39);
    tex.needsUpdate = true;
  };

  draw(2, false);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(2.35, 0.64, 1);
  sprite.renderOrder = 10;
  return { sprite, draw };
}

/**
 * 构建高精度卡通机甲驾驶员模型（分层胸甲 + 能量反应核 + 护肩 + 特色头盔 + 发光电子面罩 + 双离子喷射背包）
 */
function buildMechaPilot(cfg, stance) {
  const pilot = new THREE.Group();
  const armorMat = glossMat(cfg.armor, { roughness: 0.2, metalness: 0.28 });
  const primaryMat = glossMat(cfg.primary, {
    roughness: 0.22,
    metalness: 0.25,
    emissive: cfg.primary,
    emissiveIntensity: 0.14,
  });
  const accentMat = glossMat(cfg.accent, {
    roughness: 0.2,
    metalness: 0.35,
    emissive: cfg.accent,
    emissiveIntensity: 0.18,
  });
  const jointMat = toonMat(0x22293e);
  const visorMat = glossMat(0x0d1324, { roughness: 0.06, metalness: 0.35 });
  const glowMat = new THREE.MeshBasicMaterial({ color: cfg.glow });

  // ── 分层机甲胸甲 ──
  const torsoCore = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.56, 12), jointMat);
  torsoCore.position.set(0, 0.36, 0);
  torsoCore.castShadow = true;
  pilot.add(torsoCore);

  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.34), armorMat);
  chestPlate.position.set(0, 0.44, -0.02);
  chestPlate.castShadow = true;
  pilot.add(chestPlate);

  // V 型装甲胸饰 + 发光能量反应堆核心
  const chestTrim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.36), primaryMat);
  chestTrim.position.set(0, 0.50, -0.02);
  pilot.add(chestTrim);

  const reactorRim = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 8, 16), accentMat);
  reactorRim.position.set(0, 0.44, -0.195);
  const reactorCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), glowMat);
  reactorCore.position.set(0, 0.44, -0.20);
  pilot.add(reactorRim, reactorCore);

  // 高领护颈
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 8, 16), primaryMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.65, 0);
  pilot.add(collar);

  // ── 机甲头盔（3 种专属高辨识度轮廓）──
  const head = new THREE.Group();
  head.position.set(0, 0.90, -0.02);
  pilot.add(head);

  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 16), armorMat);
  helm.scale.set(1.06, 0.98, 1.08);
  helm.castShadow = true;
  head.add(helm);

  // 头顶流线装甲脊
  const helmCrest = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.42), primaryMat);
  helmCrest.position.set(0, 0.24, 0.02);
  head.add(helmCrest);

  // 曲面黑曜石电子面罩 + 发光锐利护目眼
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), visorMat);
  visor.scale.set(1.05, 0.62, 0.56);
  visor.position.set(0, 0.02, -0.155);
  head.add(visor);

  const eyeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.04), glowMat);
  eyeStrip.position.set(0, 0.03, -0.28);
  head.add(eyeStrip);

  // 两侧机甲耳罩通讯器
  [-1, 1].forEach((s) => {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 12), primaryMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(s * 0.28, 0.02, 0);
    const earDot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), glowMat);
    earDot.position.set(s * 0.31, 0.02, 0);
    head.add(ear, earDot);
  });

  // 专属头饰：V型高达天线 / 双火焰战角 / 星际光环
  if (cfg.helmetStyle === 'vfin') {
    [-1, 1].forEach((s) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.03), accentMat);
      fin.position.set(s * 0.13, 0.26, -0.18);
      fin.rotation.z = s * 0.48;
      fin.rotation.y = -s * 0.25;
      head.add(fin);
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), glowMat);
    gem.position.set(0, 0.20, -0.22);
    head.add(gem);
  } else if (cfg.helmetStyle === 'horns') {
    [-1, 1].forEach((s) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.26, 8), accentMat);
      horn.position.set(s * 0.20, 0.26, -0.05);
      horn.rotation.z = -s * 0.45;
      horn.rotation.x = -0.3;
      head.add(horn);
    });
  } else {
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.26, 0.024, 8, 22),
      new THREE.MeshBasicMaterial({ color: cfg.glow }),
    );
    halo.rotation.x = Math.PI / 2 - 0.18;
    halo.position.set(0, 0.36, 0.03);
    head.add(halo);
  }

  // ── 机甲大护肩 + 机械臂 ──
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  [-1, 1].forEach((s) => {
    const arm = s < 0 ? armL : armR;
    arm.position.set(s * 0.31, 0.56, 0);

    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), primaryMat);
    pauldron.scale.set(1.15, 0.92, 1.05);
    arm.add(pauldron);

    const pauldronTrim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.18), accentMat);
    pauldronTrim.position.set(s * 0.04, 0.08, 0);
    arm.add(pauldronTrim);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.22, 6, 10), armorMat);
    upper.position.set(0, -0.16, -0.14);
    upper.rotation.x = 0.78;
    arm.add(upper);

    const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.14), primaryMat);
    gauntlet.position.set(0, -0.26, -0.32);
    arm.add(gauntlet);

    pilot.add(arm);
  });

  // ── 机械腿（飞行器座舱内自动隐藏防穿模）──
  if (stance !== 'cockpit') {
    [-1, 1].forEach((s) => {
      const leg = new THREE.Group();
      if (stance === 'skate') {
        leg.position.set(s * 0.16, 0.06, s * 0.22);
        leg.rotation.x = -s * 0.12;
      } else {
        leg.position.set(s * 0.22, 0.06, 0.05);
        leg.rotation.x = 0.32;
      }
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.42, 6, 10), armorMat);
      thigh.position.y = -0.24;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.24), primaryMat);
      boot.position.set(0, -0.49, -0.05);
      leg.add(thigh, boot);
      pilot.add(leg);
    });
  }

  // ── 背后双涡轮机甲推进背包（背后视角最帅！）──
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.18), primaryMat);
  pack.position.set(0, 0.46, 0.24);
  pack.castShadow = true;
  pilot.add(pack);

  const packCore = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.05), glowMat);
  packCore.position.set(0, 0.48, 0.34);
  pilot.add(packCore);

  const jetFlames = [];
  [-0.12, 0.12].forEach((jx) => {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.20, 10), jointMat);
    pod.position.set(jx, 0.34, 0.28);
    pod.rotation.x = 0.25;
    pilot.add(pod);

    const fl = new THREE.Mesh(
      new THREE.ConeGeometry(0.068, 0.48, 10),
      new THREE.MeshBasicMaterial({ color: cfg.glow, transparent: true, opacity: 0.92 }),
    );
    fl.rotation.x = Math.PI / 2 + 0.25;
    fl.position.set(jx, 0.24, 0.50);
    pilot.add(fl);
    jetFlames.push(fl);
  });

  if (stance === 'skate') {
    armL.rotation.z = 0.45;
    armR.rotation.z = -0.45;
  }

  return { pilot, head, reactorCore, jetFlames };
}

export class RivalBot {
  constructor(cfg) {
    this.cfg = cfg;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);

    // 地面柔影
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 20),
      new THREE.MeshBasicMaterial({ color: 0x162447, transparent: true, opacity: 0.26, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    this.shadow = shadow;
    this.group.add(shadow);

    // 专属载具
    const bikeCfg = getBikeCfg(cfg.vehicleId);
    this.vehicle = buildVehicle(bikeCfg);
    this.body.add(this.vehicle.root);

    // 高精机甲驾驶员
    const mount = this.vehicle.riderMount || { pos: [0, 1.12, 0.2], stance: 'sit', rotY: 0 };
    const mech = buildMechaPilot(cfg, mount.stance);
    this.mech = mech;
    mech.pilot.position.set(mount.pos[0], mount.pos[1], mount.pos[2]);
    mech.pilot.rotation.y = mount.rotY || 0;
    this.body.add(mech.pilot);

    // 漂浮头顶名牌
    this.badge = makeBotBadge(cfg.shortName, cfg.colorHex);
    this.badge.sprite.position.set(0, 3.05, 0);
    this.group.add(this.badge.sprite);

    this.x = 0;
    this.z = 0;
    this.lean = 0;
    this.wheelAngle = 0;
    this.lastBadgeRank = -1;
    this.lastBadgeBoost = false;
  }

  update(dt, time, state, laneXArray) {
    if (!state) {
      this.group.visible = false;
      return;
    }
    this.group.visible = state.visible !== false;
    if (!this.group.visible) return;

    const targetX = laneXArray[state.lane] ?? 0;
    const prevX = this.x;
    this.x = damp(this.x, targetX, 8, dt);
    const latVel = dt > 0 ? (this.x - prevX) / dt : 0;

    // z: 负值在玩家前方，正值在玩家后方
    this.z = damp(this.z, state.relZ, 9, dt);
    this.group.position.set(this.x, 0, this.z);

    // 倾斜压弯 + 悬浮起伏 + 跨栏跳跃
    const targetLean = THREE.MathUtils.clamp(-latVel * 0.048, -0.38, 0.38);
    this.lean = damp(this.lean, targetLean, 10, dt);

    const hoverH = this.vehicle.hoverHeight || 0;
    const hoverAmp = this.vehicle.hoverAmp || 0.04;
    const hoverBob = hoverH > 0 ? hoverH + Math.sin(time * 4.8 + this.cfg.baseLane) * hoverAmp : 0;
    const jumpY = state.jumpY || 0;

    this.body.position.y = hoverBob + jumpY;
    this.body.rotation.z = this.lean;
    this.body.rotation.x = state.boosting ? -0.10 : 0;

    // 轮子、螺旋桨、尾焰旋转
    const speed = state.speed || 20;
    this.wheelAngle += speed * 0.42 * dt;
    for (const w of this.vehicle.wheels || []) {
      w.rotation.x = -this.wheelAngle;
    }
    for (const p of this.vehicle.propellers || []) {
      p.mesh.rotation[p.axis || 'z'] += p.speed * dt;
    }
    const thrust = state.boosting ? 1.55 : 0.85;
    for (const th of this.vehicle.thrusters || []) {
      const f = thrust * (0.85 + Math.sin(time * 36 + this.cfg.baseLane) * 0.22);
      th.scale.set(0.95, 0.95, f);
    }
    for (const jf of this.mech.jetFlames) {
      const jfScale = state.boosting ? 1.4 + Math.sin(time * 40) * 0.35 : 0.55 + Math.sin(time * 24) * 0.15;
      jf.scale.set(1, 1, jfScale);
    }

    // 能量核自转 + 轻微机甲动态
    this.mech.reactorCore.rotation.y += dt * 4;
    this.mech.head.rotation.y = Math.sin(time * 2.2 + this.cfg.baseLane) * 0.08;

    // 更新名牌（仅在排名或加速状态变化时重绘 Canvas，零性能开销）
    const rank = state.rank || 2;
    const boosting = !!state.boosting;
    if (rank !== this.lastBadgeRank || boosting !== this.lastBadgeBoost) {
      this.lastBadgeRank = rank;
      this.lastBadgeBoost = boosting;
      this.badge.draw(rank, boosting);
    }
    this.badge.sprite.position.y = 2.95 + hoverBob + jumpY;
  }
}

export class RivalBotManager {
  constructor() {
    this.group = new THREE.Group();
    this.bots = new Map();
    for (const cfg of AI_RACERS) {
      const bot = new RivalBot(cfg);
      bot.group.visible = false;
      this.bots.set(cfg.id, bot);
      this.group.add(bot.group);
    }
  }

  hideAll() {
    for (const bot of this.bots.values()) {
      bot.group.visible = false;
    }
  }

  update(dt, time, botStates, laneXArray) {
    if (!botStates || botStates.length === 0) {
      this.hideAll();
      return;
    }
    for (const st of botStates) {
      const bot = this.bots.get(st.id);
      if (bot) bot.update(dt, time, st, laneXArray);
    }
  }
}

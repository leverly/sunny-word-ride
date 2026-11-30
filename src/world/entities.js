import * as THREE from 'three';
import {
  toonMat, glossMat, makeCanvasTexture, rrPath,
  LANE_X, LANE_COLORS, LANE_HEX, getCurveOffset,
} from './toon.js';

export const POWERUP_META = {
  magnet: { id: 'magnet', name: '星星磁铁', icon: '🧲', color: 0xff5d8f, hex: '#ff5d8f', kind: 'auto', desc: '8秒自动吸全屏星星' },
  shield: { id: 'shield', name: '泡泡护盾', icon: '🛡️', color: 0x38b6ff, hex: '#38b6ff', kind: 'auto', desc: '抵挡一次答错保连击' },
  wand:   { id: 'wand',   name: '魔法排除棒', icon: '✨', color: 0xa855f7, hex: '#a855f7', kind: 'active', desc: '按E消除一个错误门' },
  rocket: { id: 'rocket', name: '火箭冲刺', icon: '🚀', color: 0xff9f1c, hex: '#ff9f1c', kind: 'active', desc: '按E喷射并自动找对门' },
};


/**
 * 在门牌上绘制自适应文本：
 * 先尝试单行缩放，仍放不下就按字符折成两行（中文友好），再逐级缩小。
 */
function drawFittedText(ctx, text, cx, cy, maxWidth, maxSize = 96, minSize = 34) {
  const FONT = (fs) => `900 ${fs}px system-ui, -apple-system, "PingFang SC", "Noto Sans SC", sans-serif`;

  // 1) 单行能放下就直接缩放
  let fs = maxSize;
  while (fs >= minSize) {
    ctx.font = FONT(fs);
    if (ctx.measureText(text).width <= maxWidth) {
      ctx.fillText(text, cx, cy);
      return;
    }
    fs -= 4;
  }

  // 2) 折成两行（按中点切，避开首尾空白）
  const mid = Math.ceil(text.length / 2);
  let cut = mid;
  // 尽量在分隔符附近断开，读起来更自然
  const seps = ['；', ';', '，', ',', '、', ' '];
  for (let d = 0; d < Math.floor(text.length / 2); d++) {
    const l = mid - d, r = mid + d;
    if (l > 0 && seps.includes(text[l - 1])) { cut = l; break; }
    if (r < text.length && seps.includes(text[r - 1])) { cut = r; break; }
  }
  const line1 = text.slice(0, cut).trim();
  const line2 = text.slice(cut).trim();

  fs = maxSize;
  while (fs >= minSize) {
    ctx.font = FONT(fs);
    if (ctx.measureText(line1).width <= maxWidth && ctx.measureText(line2).width <= maxWidth) {
      ctx.fillText(line1, cx, cy - fs * 0.56);
      ctx.fillText(line2, cx, cy + fs * 0.56);
      return;
    }
    fs -= 4;
  }
  // 3) 兜底：最小字号两行硬画
  ctx.font = FONT(minSize);
  ctx.fillText(line1, cx, cy - minSize * 0.56);
  ctx.fillText(line2, cx, cy + minSize * 0.56);
}

function drawOptionCard(option, laneIdx, state = 'idle') {
  return makeCanvasTexture(512, 300, (ctx, w, h) => {
    const laneHex = LANE_HEX[laneIdx];

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (state === 'correct') {
      bg.addColorStop(0, '#caffbf');
      bg.addColorStop(1, '#70e000');
    } else if (state === 'wrong') {
      bg.addColorStop(0, '#ffd6d6');
      bg.addColorStop(1, '#ff9aa2');
    } else if (state === 'eliminated') {
      bg.addColorStop(0, '#cbd5e1');
      bg.addColorStop(1, '#94a3b8');
    } else if (state === 'selected') {
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#fff5cc');
    } else {
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#f4f8ff');
    }

    rrPath(ctx, 10, 10, w - 20, h - 20, 36);
    ctx.fillStyle = bg;
    ctx.fill();

    // Top ribbon
    ctx.save();
    rrPath(ctx, 10, 10, w - 20, h - 20, 36);
    ctx.clip();
    ctx.fillStyle =
      state === 'correct' ? '#2ec46a' :
      state === 'wrong' ? '#ff595e' :
      state === 'eliminated' ? '#64748b' : laneHex;
    ctx.fillRect(10, 10, w - 20, 34);
    ctx.restore();

    // Border
    rrPath(ctx, 10, 10, w - 20, h - 20, 36);
    ctx.lineWidth = state === 'selected' ? 16 : 10;
    ctx.strokeStyle = state === 'selected' ? '#ffd166' : state === 'eliminated' ? '#64748b' : laneHex;
    ctx.stroke();

    // Lane number badge
    ctx.fillStyle = state === 'eliminated' ? '#64748b' : laneHex;
    ctx.beginPath();
    ctx.arc(58, 76, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(laneIdx + 1), 58, 78);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (option.style === 'pic') {
      ctx.font = '112px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      ctx.fillText(option.emoji, w / 2, 138);
      ctx.fillStyle = state === 'eliminated' ? '#475569' : '#252a40';
      ctx.font = '900 50px system-ui, -apple-system, sans-serif';
      ctx.fillText(option.label, w / 2, 236);
    } else if (option.style === 'phonics') {
      ctx.fillStyle = state === 'eliminated' ? '#475569' : '#252a40';
      ctx.font = '900 132px system-ui, -apple-system, sans-serif';
      ctx.fillText(option.label, w / 2, 174);
    } else {
      ctx.fillStyle = state === 'eliminated' ? '#475569' : '#1f2544';
      drawFittedText(ctx, option.label, w / 2, 172, w - 70, 96, 34);
    }

    // Big red cross if eliminated by Magic Wand!
    if (state === 'eliminated') {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(120, 75);
      ctx.lineTo(w - 120, h - 55);
      ctx.moveTo(w - 120, 75);
      ctx.lineTo(120, h - 55);
      ctx.stroke();
    }
  });
}

function makeTreasureChest() {
  const g = new THREE.Group();
  const wood = toonMat(0xc96f16);
  const gold = glossMat(0xffd166, { emissive: 0xffaa00, emissiveIntensity: 0.4, metalness: 0.4, roughness: 0.22 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.05, 1.1), wood);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.72, 12, 1, false, 0, Math.PI), wood);
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.52;
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 1.18), gold);
  band.position.y = 0.35;
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.2), gold);
  lock.position.set(0, 0.25, 0.58);
  g.add(base, lid, band, lock);
  return g;
}

// ── 3-Lane Rainbow Word Gate (supports Boss Golden Treasure Gate + Magic Wand!) ──
export class WordGate {
  constructor(question, z, isBoss = false) {
    this.question = question;
    this.z = z;
    this.isBoss = isBoss;
    this.resolved = false;
    this.selectedLane = -1;
    this.eliminatedLanes = new Set();
    this.group = new THREE.Group();
    this.panels = [];

    const pillarMat = toonMat(isBoss ? 0xffd166 : 0xffffff, isBoss ? { emissive: 0xffaa00, emissiveIntensity: 0.25 } : {});
    const goldMat = toonMat(0xffd166, { emissive: 0xffb703, emissiveIntensity: 0.3 });

    [-5.45, 5.45].forEach((px) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.40, 5.5, 12), pillarMat);
      p.position.set(px, 2.75, 0);
      p.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 10), goldMat);
      cap.position.set(px, 5.55, 0);
      this.group.add(p, cap);
    });

    const archCols = isBoss
      ? [0xffd166, 0xfff3b0, 0xff9f1c, 0xffd166, 0xfff3b0]
      : [0xff595e, 0xff9f1c, 0xffd166, 0x2ec46a, 0x38b6ff, 0x9b5de5];
    archCols.forEach((col, i) => {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(5.65 - i * 0.17, 0.095, 8, 28, Math.PI),
        toonMat(col, { emissive: col, emissiveIntensity: isBoss ? 0.42 : 0.25 }),
      );
      arch.position.set(0, 4.3, 0);
      this.group.add(arch);
    });

    // Boss Golden Treasure Chest floating atop the arch!
    if (isBoss) {
      this.bossChest = makeTreasureChest();
      this.bossChest.position.set(0, 6.2, 0.4);
      this.group.add(this.bossChest);
    }

    question.options.forEach((opt, i) => {
      const holder = new THREE.Group();
      holder.position.set(LANE_X[i], 2.55, 0);

      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(2.96, 1.78, 0.22),
        toonMat(isBoss ? 0xffd166 : LANE_COLORS[i], { emissive: isBoss ? 0xffaa00 : LANE_COLORS[i], emissiveIntensity: 0.2 }),
      );
      frame.castShadow = true;
      holder.add(frame);

      const tex = drawOptionCard(opt, i, 'idle');
      const cardMat = new THREE.MeshBasicMaterial({ map: tex });
      const card = new THREE.Mesh(new THREE.PlaneGeometry(2.82, 1.65), cardMat);
      card.position.z = 0.125;
      holder.add(card);

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.06, 0.8),
        new THREE.MeshBasicMaterial({ color: LANE_COLORS[i], transparent: true, opacity: 0.55 }),
      );
      pad.position.set(0, -2.51, 0);
      holder.add(pad);

      this.group.add(holder);
      this.panels.push({ holder, card, cardMat, option: opt, laneIdx: i, state: 'idle' });
    });
  }

  eliminateOneWrong() {
    if (this.resolved) return -1;
    const candidates = this.panels.filter(
      (p) => p.laneIdx !== this.question.answerIndex && !this.eliminatedLanes.has(p.laneIdx),
    );
    if (!candidates.length) return -1;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    this.eliminatedLanes.add(pick.laneIdx);
    pick.state = 'eliminated';
    pick.cardMat.map?.dispose();
    pick.cardMat.map = drawOptionCard(pick.option, pick.laneIdx, 'eliminated');
    pick.cardMat.needsUpdate = true;
    return pick.laneIdx;
  }

  setHighlight(laneIdx) {
    if (this.resolved || this.selectedLane === laneIdx) return;
    this.selectedLane = laneIdx;
    this.panels.forEach((p, i) => {
      if (this.eliminatedLanes.has(i)) return;
      const nextState = i === laneIdx ? 'selected' : 'idle';
      if (p.state !== nextState) {
        p.state = nextState;
        p.cardMat.map?.dispose();
        p.cardMat.map = drawOptionCard(p.option, i, nextState);
        p.cardMat.needsUpdate = true;
      }
    });
  }

  reveal(chosenLane) {
    this.resolved = true;
    const ans = this.question.answerIndex;
    this.panels.forEach((p, i) => {
      const st = i === ans ? 'correct' : i === chosenLane ? 'wrong' : this.eliminatedLanes.has(i) ? 'eliminated' : 'idle';
      p.state = st;
      p.cardMat.map?.dispose();
      p.cardMat.map = drawOptionCard(p.option, i, st);
      p.cardMat.needsUpdate = true;
    });
  }

  update(dt, time, speed, curveX, curveY) {
    this.z += speed * dt;
    const off = getCurveOffset(this.z, curveX, curveY);
    this.group.position.set(off.x, off.y, this.z);

    if (this.bossChest) {
      this.bossChest.rotation.y = time * 2.1;
      this.bossChest.position.y = 6.2 + Math.sin(time * 4) * 0.22;
    }

    this.panels.forEach((p, i) => {
      if (this.resolved) {
        if (p.state === 'correct') {
          p.holder.scale.lerp(new THREE.Vector3(1.22, 1.22, 1.22), Math.min(1, dt * 12));
          p.holder.position.y += 3.2 * dt;
        } else {
          p.holder.scale.lerp(new THREE.Vector3(0.45, 0.45, 0.45), Math.min(1, dt * 9));
          p.holder.position.x += (i - 1) * 4.5 * dt;
        }
      } else {
        const activeScale = p.state === 'eliminated' ? 0.84 : p.state === 'selected' ? 1.09 : 1.0;
        p.holder.scale.lerp(new THREE.Vector3(activeScale, activeScale, activeScale), Math.min(1, dt * 11));
        p.holder.position.y = 2.55 + Math.sin(time * 3.5 + i * 1.1) * 0.08;
      }
    });

    if (this.z > 2.2) {
      this.group.visible = false;
    }
  }

  dispose(scene) {
    scene.remove(this.group);
    this.panels.forEach((p) => p.cardMat.map?.dispose());
  }
}

// ── Track Extras: Stars, Ramps, Powerups, Boost Pads, Jumpable Cones, Letter Balloons ──
function makeStarGeo() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.44 : 0.21;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
  geo.center();
  return geo;
}

function makePowerupBadgeTex(meta) {
  return makeCanvasTexture(192, 192, (ctx, w, h) => {
    ctx.fillStyle = meta.hex;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '88px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillText(meta.icon, w / 2, h / 2 + 4);
  });
}

function makeBalloonLetterTex(letter, bgHex) {
  return makeCanvasTexture(192, 192, (ctx, w, h) => {
    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 108px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter.toUpperCase(), w / 2, h / 2 + 6);
  });
}

export class TrackExtras {
  constructor(scene) {
    this.scene = scene;
    this.stars = [];
    this.ramps = [];
    this.powerups = [];
    this.boostPads = [];
    this.cones = [];
    this.balloons = [];

    this.starGeo = makeStarGeo();
    this.starMat = toonMat(0xffd93d, { emissive: 0xffaa00, emissiveIntensity: 0.45 });
  }

  clear() {
    this.stars.forEach((s) => this.scene.remove(s.mesh));
    this.ramps.forEach((r) => this.scene.remove(r.mesh));
    this.powerups.forEach((p) => { this.scene.remove(p.mesh); p.tex?.dispose(); });
    this.boostPads.forEach((b) => this.scene.remove(b.mesh));
    this.cones.forEach((c) => this.scene.remove(c.mesh));
    this.balloons.forEach((b) => { this.scene.remove(b.mesh); b.tex?.dispose(); });
    this.stars = [];
    this.ramps = [];
    this.powerups = [];
    this.boostPads = [];
    this.cones = [];
    this.balloons = [];
  }

  spawnStarLine(laneIdx, startZ, count = 4, arcHigh = false) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.starGeo, this.starMat);
      mesh.castShadow = true;
      const z = startZ - i * 4.2;
      const y = arcHigh ? 1.1 + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 2.2 : 1.05;
      this.scene.add(mesh);
      this.stars.push({ mesh, laneIdx, x: LANE_X[laneIdx], baseX: LANE_X[laneIdx], y, baseY: y, z, collected: false });
    }
  }

  spawnRamp(laneIdx, z) {
    const group = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(3.8, 0);
    shape.lineTo(3.8, 0.92);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.3, bevelEnabled: false });
    geo.translate(-1.9, 0, -1.15);
    geo.rotateY(Math.PI / 2);

    const rampMesh = new THREE.Mesh(
      geo,
      toonMat(0xff6b8b, { emissive: 0xff2a85, emissiveIntensity: 0.25 }),
    );
    group.add(rampMesh);

    for (let i = 0; i < 3; i++) {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 0.06, 0.28),
        new THREE.MeshBasicMaterial({ color: 0xffe66d }),
      );
      bar.position.set(0, 0.22 + i * 0.26, 0.9 - i * 0.95);
      bar.rotation.x = 0.23;
      group.add(bar);
    }

    this.scene.add(group);
    this.ramps.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, triggered: false });
  }

  spawnPowerup(type, laneIdx, z) {
    const meta = POWERUP_META[type] || POWERUP_META.magnet;
    const group = new THREE.Group();

    // Glowing halo ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.08, 10, 24),
      toonMat(meta.color, { emissive: meta.color, emissiveIntensity: 0.6 }),
    );
    group.add(ring);

    // Front icon disc
    const tex = makePowerupBadgeTex(meta);
    const badge = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 20),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    group.add(badge);

    // Subtle ground beacon
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(0.85, 16),
      new THREE.MeshBasicMaterial({ color: meta.color, transparent: true, opacity: 0.35 }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -1.25;
    group.add(glow);

    this.scene.add(group);
    this.powerups.push({ mesh: group, ring, tex, type, laneIdx, baseX: LANE_X[laneIdx], z, collected: false });
  }

  spawnBoostPad(laneIdx, z) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.05, 5.2),
      new THREE.MeshBasicMaterial({ color: 0x00f5d4, transparent: true, opacity: 0.72 }),
    );
    base.position.y = 0.03;
    group.add(base);
    for (let i = 0; i < 3; i++) {
      const chev = new THREE.Mesh(
        new THREE.ConeGeometry(0.58, 0.85, 3),
        new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
      );
      chev.rotation.x = -Math.PI / 2;
      chev.position.set(0, 0.09, 1.5 - i * 1.5);
      group.add(chev);
    }
    this.scene.add(group);
    this.boostPads.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, triggered: false });
  }

  spawnCone(laneIdx, z) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.95), toonMat(0xff6d00));
    base.position.y = 0.06;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 12), toonMat(0xff7b00));
    cone.position.y = 0.56;
    cone.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.30, 0.22, 12), toonMat(0xffffff));
    stripe.position.y = 0.58;
    group.add(base, cone, stripe);
    this.scene.add(group);
    this.cones.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, resolved: false });
  }

  spawnLetterBalloon(letter, isTarget, laneIdx, z, waveIdx = 0) {
    const lanePalette = ['#ff595e', '#ff9f1c', '#38b6ff'];
    const bgHex = lanePalette[laneIdx % 3];
    const group = new THREE.Group();

    const balloon = new THREE.Mesh(
      new THREE.SphereGeometry(0.88, 16, 14),
      glossMat(new THREE.Color(bgHex), { roughness: 0.22, emissive: new THREE.Color(bgHex), emissiveIntensity: 0.18 }),
    );
    balloon.scale.set(1.0, 1.12, 0.95);
    balloon.castShadow = true;
    group.add(balloon);

    // String hanging down
    const string = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    string.position.y = -1.3;
    group.add(string);

    // Front letter disc
    const tex = makeBalloonLetterTex(letter, bgHex);
    const badge = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 20),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    badge.position.z = 0.86;
    group.add(badge);

    this.scene.add(group);
    this.balloons.push({
      mesh: group,
      tex,
      letter: letter.toLowerCase(),
      isTarget,
      waveIdx,
      laneIdx,
      baseX: LANE_X[laneIdx],
      z,
      popped: false,
    });
  }

  update(dt, time, speed, curveX, curveY, riderX, riderY, opts) {
    const {
      magnet = false,
      onStar = () => {},
      onRamp = () => {},
      onPowerup = () => {},
      onBoostPad = () => {},
      onConeJump = () => {},
      onConeBump = () => {},
      onBalloon = () => {},
      onBalloonWavePassed = () => {},
    } = opts;
    const dz = speed * dt;

    // 1. Stars (with Magnet attraction!)
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.z += dz;

      if (magnet && s.z > -22 && s.z < 3) {
        s.x += (riderX - s.x) * Math.min(1, dt * 11);
        s.y += (riderY + 1.0 - s.y) * Math.min(1, dt * 11);
      }

      const off = getCurveOffset(s.z, curveX, curveY);
      s.mesh.position.set(s.x + off.x, s.y + off.y + Math.sin(time * 5 + i) * 0.16, s.z);
      s.mesh.rotation.y = time * 3.2 + i * 0.5;

      const pickupRange = magnet ? 2.4 : 1.45;
      if (!s.collected && Math.abs(s.z) < 1.8 && Math.abs(s.x - riderX) < pickupRange && Math.abs(s.y - (riderY + 0.9)) < 2.2) {
        s.collected = true;
        this.scene.remove(s.mesh);
        this.stars.splice(i, 1);
        onStar(s.x, s.y);
        continue;
      }

      if (s.z > 8) {
        this.scene.remove(s.mesh);
        this.stars.splice(i, 1);
      }
    }

    // 2. Jump Ramps
    for (let i = this.ramps.length - 1; i >= 0; i--) {
      const r = this.ramps[i];
      r.z += dz;
      const off = getCurveOffset(r.z, curveX, curveY);
      r.mesh.position.set(r.baseX + off.x, off.y, r.z);

      if (!r.triggered && Math.abs(r.z) < 1.6 && Math.abs(r.baseX - riderX) < 1.35 && riderY < 0.7) {
        r.triggered = true;
        onRamp();
      }
      if (r.z > 10) {
        this.scene.remove(r.mesh);
        this.ramps.splice(i, 1);
      }
    }

    // 3. Collectible Powerups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const p = this.powerups[i];
      p.z += dz;
      const off = getCurveOffset(p.z, curveX, curveY);
      p.mesh.position.set(p.baseX + off.x, 1.32 + off.y + Math.sin(time * 4.2 + i) * 0.18, p.z);
      p.ring.rotation.y = time * 3.5;
      p.ring.rotation.x = Math.sin(time * 2.5) * 0.4;

      if (!p.collected && Math.abs(p.z) < 1.6 && Math.abs(p.baseX - riderX) < 1.55) {
        p.collected = true;
        this.scene.remove(p.mesh);
        p.tex?.dispose();
        this.powerups.splice(i, 1);
        onPowerup(p.type, p.baseX);
        continue;
      }
      if (p.z > 8) {
        this.scene.remove(p.mesh);
        p.tex?.dispose();
        this.powerups.splice(i, 1);
      }
    }

    // 4. Glowing Boost Pads
    for (let i = this.boostPads.length - 1; i >= 0; i--) {
      const b = this.boostPads[i];
      b.z += dz;
      const off = getCurveOffset(b.z, curveX, curveY);
      b.mesh.position.set(b.baseX + off.x, off.y, b.z);

      if (!b.triggered && Math.abs(b.z) < 2.1 && Math.abs(b.baseX - riderX) < 1.35 && riderY < 0.6) {
        b.triggered = true;
        onBoostPad();
      }
      if (b.z > 10) {
        this.scene.remove(b.mesh);
        this.boostPads.splice(i, 1);
      }
    }

    // 5. Jumpable Cute Cones
    for (let i = this.cones.length - 1; i >= 0; i--) {
      const c = this.cones[i];
      c.z += dz;
      const off = getCurveOffset(c.z, curveX, curveY);
      c.mesh.position.set(c.baseX + off.x, off.y, c.z);

      if (!c.resolved && Math.abs(c.z) < 1.0 && Math.abs(c.baseX - riderX) < 1.15) {
        c.resolved = true;
        if (riderY > 0.62) {
          onConeJump(c.baseX);
        } else {
          onConeBump(c.baseX);
        }
      }
      if (c.z > 8) {
        this.scene.remove(c.mesh);
        this.cones.splice(i, 1);
      }
    }

    // 6. Floating Letter Balloons (Letter Balloon Dash!)
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const b = this.balloons[i];
      b.z += dz;
      const off = getCurveOffset(b.z, curveX, curveY);
      b.mesh.position.set(b.baseX + off.x, 1.9 + off.y + Math.sin(time * 3.8 + i) * 0.24, b.z);

      if (!b.popped && Math.abs(b.z) < 1.65 && Math.abs(b.baseX - riderX) < 1.65) {
        b.popped = true;
        this.scene.remove(b.mesh);
        b.tex?.dispose();
        this.balloons.splice(i, 1);
        onBalloon(b.letter, b.baseX, b.waveIdx);
        continue;
      }
      if (b.z > 3.2) {
        const passedWave = b.waveIdx;
        this.scene.remove(b.mesh);
        b.tex?.dispose();
        this.balloons.splice(i, 1);
        onBalloonWavePassed(passedWave);
      }
    }
  }
}

// ── 3D Confetti Bursts & Rainbow Fever Trail ──
export class VfxSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.pGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

    this.trailSegs = [];
    const trailCols = [0xff595e, 0xff9f1c, 0xffd166, 0x2ec46a, 0x38b6ff, 0x9b5de5];
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.08, 0.75),
        new THREE.MeshBasicMaterial({
          color: trailCols[i % trailCols.length],
          transparent: true,
          opacity: 0.75,
        }),
      );
      m.visible = false;
      scene.add(m);
      this.trailSegs.push({ mesh: m, age: 99 });
    }
    this.trailCursor = 0;
    this.trailTimer = 0;
  }

  burst(x, y, z, count = 28, palette = [0xffd166, 0xff595e, 0x2ec46a, 0x38b6ff, 0xc77dff]) {
    for (let i = 0; i < count; i++) {
      const col = palette[i % palette.length];
      const mesh = new THREE.Mesh(this.pGeo, new THREE.MeshBasicMaterial({ color: col }));
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 3.5 + Math.random() * 6.5,
        vz: Math.sin(angle) * spd - 2,
        life: 0.75 + Math.random() * 0.45,
        maxLife: 1.0,
      });
    }
  }

  update(dt, speed, riderX, riderY, fever) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += (p.vz + speed * 0.35) * dt;
      p.mesh.rotation.x += 8 * dt;
      p.mesh.rotation.y += 6 * dt;
      const s = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }

    this.trailTimer += dt;
    if ((fever || riderY > 0.35) && this.trailTimer > 0.032) {
      this.trailTimer = 0;
      const seg = this.trailSegs[this.trailCursor];
      this.trailCursor = (this.trailCursor + 1) % this.trailSegs.length;
      seg.mesh.position.set(riderX, Math.max(0.15, riderY + 0.28), 0.9);
      seg.mesh.visible = true;
      seg.age = 0;
    }

    for (const seg of this.trailSegs) {
      if (!seg.mesh.visible) continue;
      seg.age += dt;
      seg.mesh.position.z += speed * dt;
      const t = 1 - seg.age / 0.55;
      if (t <= 0) {
        seg.mesh.visible = false;
      } else {
        seg.mesh.scale.set(t * 1.1, 1, 1);
        seg.mesh.material.opacity = t * 0.8;
      }
    }
  }
}

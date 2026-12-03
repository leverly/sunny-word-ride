import * as THREE from 'three';
import {
  toonMat, glossMat, makeCanvasTexture, rrPath,
  LANE_X, LANE_COLORS, LANE_HEX, LANE_MARKS, getCurveOffset,
} from './toon.js';

// 路牌贴图的字号下限。释义最长是「（警报）响起；（食物）变质」这类多义项，
// 牌面只有 2.4 个世界单位宽，靠缩字号换行放下，绝不允许裁字。
const ANSWER_MIN_FS = 26;
// 艺术字只有 400 一档，字号小时比系统黑体细；同色描边把视觉重量补回来。
const ANSWER_FONT = '"ZCOOL KuaiLe", "Baloo 2", "PingFang SC", system-ui, sans-serif';

/**
 * 把一段中文按可用宽度折行（逐字量宽，中文没有空格可断）。
 * 返回行数组；单字宽于整行时也强行放一个，避免死循环。
 */
function wrapCJK(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const ch of text) {
    const next = line + ch;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * 选项路牌贴图：中文释义直接画在牌面上。
 *
 * 与上一版的区别：那时牌面只画车道形状，释义全靠底部 HTML 按钮。
 * 现在答案就长在这块牌上 —— 它是玩家唯一要看的东西，所以必须自己写清楚。
 */
function drawOptionCard(option, laneIdx, state = 'idle', standing = false) {
  return makeCanvasTexture(512, 360, (ctx, w, h) => {
    const laneHex = LANE_HEX[laneIdx];

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (state === 'correct') {
      bg.addColorStop(0, '#d7ffd0');
      bg.addColorStop(1, '#6ee07a');
    } else if (state === 'wrong') {
      bg.addColorStop(0, '#ffe2e2');
      bg.addColorStop(1, '#ffa8ae');
    } else if (state === 'crashed') {
      // 撞过了但还没判定：比 wrong 淡一档，也不打勾打叉 ——
      // 这只是「这道不行」，不是「这题结束了」。
      bg.addColorStop(0, '#f2e4e4');
      bg.addColorStop(1, '#d8bcbc');
    } else if (state === 'eliminated') {
      bg.addColorStop(0, '#d7dde7');
      bg.addColorStop(1, '#9aa7b8');
    } else if (state === 'selected') {
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#fff1bf');
    } else {
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#eef5ff');
    }

    rrPath(ctx, 12, 12, w - 24, h - 24, 40);
    ctx.fillStyle = bg;
    ctx.fill();

    // 顶部车道色条：四条路各一个颜色，配合形状徽标做双重身份
    ctx.save();
    rrPath(ctx, 12, 12, w - 24, h - 24, 40);
    ctx.clip();
    ctx.fillStyle =
      state === 'correct' ? '#2ec46a' :
      state === 'wrong' ? '#ff595e' :
      state === 'crashed' ? '#a86565' :
      state === 'eliminated' ? '#64748b' : laneHex;
    ctx.fillRect(12, 12, w - 24, 26);
    ctx.restore();

    // 边框：选中时加粗成金色，远处也能看出「这是我现在站的路」。
    // standing：玩家正站在这条道上但它是撞痕态 —— 保留撞痕配色，但用
    // 金色粗边补回「我在这儿」，否则两条信息只剩一条。
    rrPath(ctx, 12, 12, w - 24, h - 24, 40);
    ctx.lineWidth = (state === 'selected' || standing) ? 18 : 12;
    ctx.strokeStyle =
      standing && state === 'crashed' ? '#ffb703' :
      state === 'selected' ? '#ffb703' :
      state === 'correct' ? '#1a8a4f' :
      state === 'wrong' ? '#c2410c' :
      state === 'crashed' ? '#a86565' :
      state === 'eliminated' ? '#64748b' : laneHex;
    ctx.stroke();

    // 左上角：形状 + 序号。形状是色觉障碍下的第二通道，序号对应键盘 1–4。
    const bx = 62;
    const by = 74;
    ctx.fillStyle = state === 'eliminated' ? '#64748b' : laneHex;
    ctx.beginPath();
    ctx.arc(bx, by, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${LANE_MARKS[laneIdx] || '●'}`, bx, by + 1);
    ctx.font = '900 21px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = state === 'eliminated' ? '#8b98a9' : '#8794a8';
    ctx.fillText(String(laneIdx + 1), bx + 38, by + 1);

    // 释义 / 拼写字母块：英文拼写选项用粗圆体居中大字，中文用艺术字折行
    const text = String(option?.label ?? '');
    const isEn = option?.style === 'en';
    const availW = w - 108;
    const availH = h - 150;
    const maxRows = isEn ? 1 : 3;

    let fs = isEn ? 108 : 74;
    let lines = [];
    if (isEn) {
      for (; fs >= 42; fs -= 4) {
        ctx.font = `800 ${fs}px "Baloo 2", system-ui, -apple-system, sans-serif`;
        if (ctx.measureText(text).width <= availW) break;
      }
      ctx.font = `800 ${fs}px "Baloo 2", system-ui, -apple-system, sans-serif`;
      lines = [text];
    } else {
      for (; fs >= ANSWER_MIN_FS; fs -= 2) {
        ctx.font = `400 ${fs}px ${ANSWER_FONT}`;
        lines = wrapCJK(ctx, text, availW);
        if (lines.length <= maxRows && lines.length * fs * 1.18 <= availH + fs * 0.3) break;
      }
      ctx.font = `400 ${fs}px ${ANSWER_FONT}`;
      lines = wrapCJK(ctx, text, availW);
    }

    ctx.fillStyle = state === 'eliminated' ? '#5b6779' : '#1f2544';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineH = fs * 1.18;
    const blockTop = by + 46 + Math.max(0, (availH - lines.length * lineH) / 2);
    lines.forEach((ln, i) => {
      const cy = blockTop + lineH * (i + 0.5);
      // 描边先画：同色 0.9px，抵消艺术字偏细的笔画
      ctx.lineWidth = isEn ? 1.2 : 0.9;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.strokeText(ln, w / 2, cy);
      ctx.fillText(ln, w / 2, cy);
    });

    // 判定徽标：色觉障碍友好，形状 + 颜色双通道
    if (state === 'correct' || state === 'wrong') {
      const ok = state === 'correct';
      const cx = w - 66;
      const cy = h - 66;
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.fillStyle = ok ? '#1a8a4f' : '#c2410c';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (ok) {
        ctx.moveTo(cx - 15, cy + 1);
        ctx.lineTo(cx - 5, cy + 13);
        ctx.lineTo(cx + 16, cy - 13);
      } else {
        ctx.moveTo(cx - 13, cy - 13);
        ctx.lineTo(cx + 13, cy + 13);
        ctx.moveTo(cx + 13, cy - 13);
        ctx.lineTo(cx - 13, cy + 13);
      }
      ctx.stroke();
    }

    // 被魔法棒排除：盖一个大叉
    if (state === 'eliminated') {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
      ctx.lineWidth = 20;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(120, 110);
      ctx.lineTo(w - 120, h - 70);
      ctx.moveTo(w - 120, 110);
      ctx.lineTo(120, h - 70);
      ctx.stroke();
    }

    // 撞过了：右下角一个裂纹圆章，写「撞」而不是打叉。
    // 用✗会和判定后的错误态混淆 —— 孩子会以为这题已经结算完了。
    if (state === 'crashed') {
      const cx = w - 68;
      const cy = h - 68;
      ctx.beginPath();
      ctx.arc(cx, cy, 36, 0, Math.PI * 2);
      ctx.fillStyle = '#a86565';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      // 一道折线裂纹
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy - 16);
      ctx.lineTo(cx - 2, cy - 4);
      ctx.lineTo(cx - 11, cy + 5);
      ctx.lineTo(cx + 2, cy + 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 4, cy - 14);
      ctx.lineTo(cx + 14, cy - 2);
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

// ── 过栏淡出 ──
//
// 玩家跳起来之后，整道栏不是「被甩在身后」，而是继续朝镜头扑过来：
// 判定点 z = -2.2 时栏板刚到骑手身上，而相机在骑手身后 5.85 个单位，
// 所以栏板还要在镜头前飞完这 5.8 个单位。四块栏板都接近白/浅色
// （#fff → #eef5ff，正解 #d7ffd0），越近越大，最后被 visible = false 硬切。
// 这就是「跳过单词卡之后白光闪一下」。
//
// 一个窗口就够了，整道栏一起连续淡出：
//   · 起点 -9.2 晚于停靠线（-9.5 / 矮屏 -10.6），停在栏前读题时仍是全亮；
//   · 起跳后栏越过停靠线才开始收，到掠过镜头前淡完；
//   · 全程只减不增，中间没有任何一帧会突然变亮。
//
// **判定那一刻绝不能把正解板重新弹亮**。上一版让正解板在 reveal 时 alpha
// 从 0.02 跳回 1.0 来「让人看见答对了」—— 但它的底色 #d7ffd0 是极浅绿，
// 在一帧之内凭空出现一大块浅色卡，本身就是一次白闪，而且是在跳跃最需要的
// 那几帧里。颜色（绿 + ✓）已经足以说明答对，不需要再靠亮度喊一次。
//
// 撞栏跳错时 gate.returnToStop 把栏送回停靠线，z 退回起点之外，
// alpha 自动回到 1，玩家能重新读选项 —— 不需要任何复位代码。
//
// 单位是世界 z（19 m/s 下 1 个单位 ≈ 0.05s）。
const GATE_FADE_START = -9.2;
const GATE_FADE_END = 1.6;

/** 过栏淡出 alpha：起点之前 1，终点之后 0，中间线性 */
function gateFadeAlpha(z) {
  const t = Math.min(1, Math.max(0, (z - GATE_FADE_START) / (GATE_FADE_END - GATE_FADE_START)));
  return 1 - t;
}

// ── Rainbow Word Gate: one option card per lane (supports Boss Golden Treasure Gate + Magic Wand!) ──
export class WordGate {
  constructor(question, z, isBoss = false, curveX = 0, curveY = 0) {
    this.question = question;
    this.z = z;
    this.isBoss = isBoss;
    this.resolved = false;
    this.selectedLane = -1;
    this.eliminatedLanes = new Set();
    // 撞栏失败过的车道：保留红色痕迹，撞栏重选时不再判定为「可选」
    this.crashedLanes = new Set();
    // 撞栏后要平滑退回的 z（null = 不退回）
    this.returnToStop = null;
    // 本题是否已因撞栏记过错题（一题只记一次）
    this.crashPenalized = false;
    this.group = new THREE.Group();
    // 构造时立刻摆到目标位置：新题常在 world3d.update 之后、render 之前生成，
    // 否则首帧会留在世界原点 (0,0,0)——栏板正好贴在镜头前形成一帧白闪。
    const initOff = getCurveOffset(z, curveX, curveY);
    this.group.position.set(initOff.x, initOff.y, z);
    this.panels = [];

    const pillarMat = toonMat(isBoss ? 0xffd166 : 0xffffff, isBoss ? { emissive: 0xffaa00, emissiveIntensity: 0.25 } : {});
    const goldMat = toonMat(0xffd166, { emissive: 0xffb703, emissiveIntensity: 0.3 });

    [-6.6, 6.6].forEach((px) => {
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
        new THREE.TorusGeometry(6.8 - i * 0.18, 0.095, 8, 32, Math.PI),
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
      // ── 跨栏：两根立柱 + 上下横杆 + 悬空的栏板 ──
      //
      // 之前是「贴地后仰 40° 的广告板 + 细支柱」，读起来像路边广告，不像路上的东西。
      // 改成跨栏后：栏板悬空、底下留出可以骑过去的净空，和「换道冲线」这件事同构，
      // 而且栏板接近垂直时正对相机，字最清楚（不用再为可读性牺牲角度）。
      //
      // 栏板必须窄于车道间距（2.9）：相邻两道的栏板一旦在三维里相交，
      // 看上去就是两块板叠在一起，比看不清更糟。
      const holder = new THREE.Group();
      holder.position.set(LANE_X[i], 0, 0);

      const vpH = typeof document !== 'undefined'
        ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--vp-h')) || 390)
        : 390;
      // 矮屏靠「停得更近」放大，不靠加宽栏板 —— 加宽必然撞上隔壁车道
      const isShort = vpH < 430;

      // 栏板比立柱间距窄一点，两侧露出柱子 —— 这是「栏」而不是「板」的关键
      const POST_SPAN = 2.62;
      const CARD_W = POST_SPAN - 0.26;
      // 贴图是 512×360，保持同比例才不会被横向拉伸
      const CARD_H = CARD_W / (512 / 360);
      const BOTTOM_RAIL_Y = 0.72;                 // 下横杆：栏板悬空，底下能骑过去
      const CARD_BOTTOM = BOTTOM_RAIL_Y + 0.10;   // 栏板再抬一点，和下横杆之间留缝
      const POST_TOP = CARD_BOTTOM + CARD_H + 0.22;
      const SIGN_Z = 2.2;                         // 排在拱门靠玩家一侧
      const LEAN = (8 * Math.PI) / 180;           // 轻微后仰，保留「插在地上」的实感

      // 矮屏靠停得更近放大（engine.js stopLine 已按高度收了距离），
      // 再把整道栏在自身原点缩放一档 —— 只缩几何，不动车道位置，
      // 所以不会和隔壁车道撞上。
      const baseScale = isShort ? 1.28 : 1;
      if (isShort) holder.scale.setScalar(baseScale);

      const tex = drawOptionCard(opt, i, 'idle');
      // 贴图是圆角矩形，四个角外是透明像素。不开 transparent 的话，
      // WebGL 会把 alpha=0 的部分当黑色画出来 —— 栏板四角就会出现黑框。
      const cardMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const card = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), cardMat);
      card.rotation.x = -LEAN;
      card.position.set(0, CARD_BOTTOM + (CARD_H / 2) * Math.cos(LEAN), SIGN_Z + (CARD_H / 2) * Math.sin(LEAN));
      holder.add(card);

      // 立柱 + 横杆：跨栏的结构感全靠这四根杆，去掉就退化成一块悬空的牌子
      const frameMat = toonMat(isBoss ? 0xffd166 : LANE_COLORS[i], {
        emissive: LANE_COLORS[i],
        emissiveIntensity: 0.16,
      });
      const halfW = POST_SPAN / 2;
      [-halfW, halfW].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, POST_TOP, 8), frameMat);
        post.position.set(px, POST_TOP / 2, SIGN_Z);
        post.castShadow = true;
        holder.add(post);
      });

      // 上横杆（顶端）+ 下横杆（栏板下沿）：两道水平杆把「栏」立起来
      [POST_TOP, BOTTOM_RAIL_Y].forEach((ry) => {
        const bar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.075, POST_SPAN + 0.16, 8),
          frameMat,
        );
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, ry, SIGN_Z);
        bar.castShadow = true;
        holder.add(bar);
      });

      // 地面色块：把「这条路 = 这个选项」画在沥青上，贴地配方与车道导引光一致
      const roadGeo = new THREE.PlaneGeometry(CARD_W + 0.1, 2.6);
      roadGeo.rotateX(-Math.PI / 2);
      const roadMat = new THREE.MeshBasicMaterial({
        color: LANE_COLORS[i],
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const roadPatch = new THREE.Mesh(roadGeo, roadMat);
      roadPatch.position.set(0, 0.045, SIGN_Z - 0.55);
      holder.add(roadPatch);

      this.group.add(holder);
      this.panels.push({
        holder, card, cardMat, roadMat, roadPatch, option: opt, laneIdx: i, state: 'idle',
        baseY: 0, cardY: card.position.y, cardZ: card.position.z, isShort, baseScale,
        // 地面色块的当前不透明度：它自己会呼吸/衰减，过栏淡出时再统一乘 alpha，
        // 所以先记在这里，不直接写进材质（否则淡出会被下一帧的呼吸覆盖）
        roadOpacity: 0.42,
      });
    });

    // 过栏淡出要用的材质表（见 update 里的 GATE_FADE_*）。
    //
    // 整道栏一起淡，不再分「正解 / 其余」两组：正解板的底色 #d7ffd0 同样是
    // 浅色，分开处理只会让它在判定那一刻单独弹亮，反而制造一次白闪。
    //
    // transparent 在这里一次性打开，而不是等到淡出那一刻再切：
    // 切换 transparent 会改掉 WebGLProgram 的缓存键，触发着色器重编译 ——
    // 那一帧正好落在「过栏」，等于用一个卡顿换掉一次白闪。
    // 常开的话 opacity 一直是 1，混合结果与不透明完全一致。
    this.fadeMats = [];
    const seen = new Set();
    this.group.traverse((o) => {
      const m = o.material;
      if (!m || seen.has(m)) return;
      // 地面色块不进来：它的不透明度还要叠加呼吸/衰减（roadOpacity），
      // 由 update 末尾的 panels.forEach 统一算，混进来会被写两遍。
      if (this.panels.some((p) => p.roadMat === m)) return;
      seen.add(m);
      m.transparent = true;
      m.needsUpdate = true;
      this.fadeMats.push({ mat: m, base: m.opacity ?? 1 });
    });

    // 立即放到目标 z，防止生成当帧渲染在世界原点 (0,0,0) 造成镜头前白板一闪而过
    this.group.position.set(0, 0, z);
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

  /**
   * 标记某条道「撞过了」：跳错时用。
   *
   * 与 reveal 的关键区别是不揭示正解 —— 撞栏后玩家还要重新选，
   * 这时把正确答案画出来等于直接送分。所以只把撞上的那一条画成灰败状态，
   * 其余三条保持原样，正解仍然要自己判断。
   */
  markCrashed(laneIdx) {
    if (this.resolved) return;
    const p = this.panels[laneIdx];
    if (!p) return;
    this.crashedLanes.add(laneIdx);
    p.state = 'crashed';
    p.cardMat.map?.dispose();
    // 撞的就是玩家脚下这条，所以带 standing：撞痕配色 + 金色粗边
    p.cardMat.map = drawOptionCard(p.option, laneIdx, 'crashed', true);
    p.cardMat.needsUpdate = true;
  }

  /**
   * 撞栏后重新开始作答。
   *
   * 撞过的道保留红色痕迹：那是「这条我试过了」的唯一线索。
   * 如果一并清掉，孩子换道后会忘记刚才撞的是哪条，只能瞎撞。
   *
   * @param {number} standingLane 玩家当前所在车道（撞栏后仍站在这儿）
   */
  resetForRetry(standingLane = -1) {
    this.resolved = false;
    // 保留当前车道，否则下一次 setHighlight 会因为「没变化」而不重绘
    this.selectedLane = standingLane;
    this.panels.forEach((p, i) => {
      if (this.crashedLanes.has(i)) return;   // 撞痕留着
      p.state = 'idle';
      p.cardMat.map?.dispose();
      p.cardMat.map = drawOptionCard(p.option, i, 'idle');
      p.cardMat.needsUpdate = true;
      p.popT = 0;
    });
  }

  setHighlight(laneIdx) {
    if (this.resolved || this.selectedLane === laneIdx) return;
    this.selectedLane = laneIdx;
    this.panels.forEach((p, i) => {
      if (this.eliminatedLanes.has(i)) return;
      // 撞过的道优先显示撞痕，压过「选中」的金色：
      // 玩家撞完还站在这条道上，若显示成选中态，就像在说「这条可以选」。
      // 他站在哪里本来就看得到（骑手就在那儿），撞痕才是新的信息。
      const nextState = this.crashedLanes.has(i) ? 'crashed'
        : i === laneIdx ? 'selected' : 'idle';
      if (p.state !== nextState) {
        p.state = nextState;
        p.cardMat.map?.dispose();
        p.cardMat.map = drawOptionCard(p.option, i, nextState, i === laneIdx);
        p.cardMat.needsUpdate = true;
      }
    });
  }

  reveal(chosenLane) {
    this.resolved = true;
    const ans = this.question.answerIndex;
    this.panels.forEach((p, i) => {
      // 撞过的错道在结算时也显示为 wrong：它确实是「选错了的」那一条，
      // 保留 crashed 的灰色反而看不出「这条是错的」。
      const st = i === ans ? 'correct'
        : (i === chosenLane || this.crashedLanes.has(i)) ? 'wrong'
          : this.eliminatedLanes.has(i) ? 'eliminated' : 'idle';
      p.state = st;
      p.cardMat.map?.dispose();
      p.cardMat.map = drawOptionCard(p.option, i, st);
      p.cardMat.needsUpdate = true;
    });
  }

  update(dt, time, speed, curveX, curveY) {
    // 撞栏后平滑退回停靠线（见 RideEngine._crashGate）。
    // 这一步必须在累加 speed 之前做：世界在 await 阶段是冻结的，
    // 全靠这里把栏送回玩家能看清的位置。
    if (this.returnToStop !== null && this.returnToStop !== undefined) {
      const k = Math.min(1, dt * 7.5);   // 约 0.35s 到位
      this.z += (this.returnToStop - this.z) * k;
      if (Math.abs(this.returnToStop - this.z) < 0.02) {
        this.z = this.returnToStop;
        this.returnToStop = null;
      }
    }

    this.z += speed * dt;
    const off = getCurveOffset(this.z, curveX, curveY);
    this.group.position.set(off.x, off.y, this.z);

    if (this.bossChest) {
      this.bossChest.rotation.y = time * 2.1;
      this.bossChest.position.y = 6.2 + Math.sin(time * 4) * 0.22;
    }

    this.panels.forEach((p, i) => {
      // 矮屏整道栏有一档基础放大（见构造器），交互缩放必须乘在它上面，
      // 直接 lerp 到绝对值会把基础放大每帧抹掉。
      const base = p.baseScale || 1;
      if (this.resolved) {
        if (p.state === 'correct') {
          // 正解：原地弹一下 + 发光。栏是立在地上的，不能整块往上飞，
          // 否则会飘在空中、和路面脱节。
          p.holder.position.y = Math.max(0, Math.sin(Math.min(1, p.popT || 0) * Math.PI) * 0.34);
          p.popT = Math.min(1, (p.popT || 0) + dt * 2.2);
          const s = 1.18 * base;
          p.holder.scale.lerp(new THREE.Vector3(s, s, s), Math.min(1, dt * 12));
          // 只写「目标不透明度」：过栏淡出会在本函数末尾统一乘 alpha 再落到材质上。
          // 直接写 p.roadMat.opacity 会被淡出覆盖，或者反过来把淡出抹掉。
          p.roadOpacity = 0.42 + Math.sin(time * 8) * 0.18;
        } else {
          const s = 0.9 * base;
          p.holder.scale.lerp(new THREE.Vector3(s, s, s), Math.min(1, dt * 9));
          p.roadOpacity = Math.max(0.08, p.roadOpacity - dt * 0.6);
        }
      } else {
        // 撞过的道略缩一点（0.94）：不改变可读性，但一眼能看出这条试过、不行
        const activeScale = (p.state === 'eliminated' ? 0.88
          : p.state === 'crashed' ? 0.94
            : p.state === 'selected' ? 1.07 : 1.0) * base;
        p.holder.scale.lerp(new THREE.Vector3(activeScale, activeScale, activeScale), Math.min(1, dt * 11));
        // 整道栏立在地面上，只让栏板轻微起伏，保持「插在地上」的观感。
        // 撞过的道不晃动 —— 那是「已经试过」的死物，晃动会显得它还有反应。
        p.holder.position.y = 0;
        p.card.position.y = p.cardY
          + (p.state === 'crashed' ? 0 : Math.sin(time * 2.6 + i * 1.1) * 0.035);
        p.roadOpacity = 0.42;
      }
    });

    if (this.z > 2.2) {
      this.group.visible = false;
    }

    // 过栏淡出（见 GATE_FADE_*）。
    //
    // 跳过栏之后整道栏会继续朝镜头扑过来，栏板都是浅色的，越近越大，
    // 最后被 visible = false 硬切 —— 那一瞬间就是一记白光。
    // 整道栏一起连续淡掉，全程只减不增，所以中途没有任何一帧会突然变亮。
    //
    // 不看 resolved：撞栏退回时 z 会回到起点之外，alpha 自动回到 1。
    {
      const alpha = gateFadeAlpha(this.z);
      for (const { mat, base } of this.fadeMats) mat.opacity = base * alpha;
      // 地面色块：呼吸/衰减已经写进 p.roadOpacity，这里再乘淡出
      for (const p of this.panels) p.roadMat.opacity = p.roadOpacity * alpha;
    }
  }

  dispose(scene) {
    scene.remove(this.group);
    this.panels.forEach((p) => {
      p.cardMat.map?.dispose();
      p.cardMat.dispose();
      p.roadMat.dispose();
      p.roadPatch.geometry.dispose();
    });
    this.group.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  }
}

// ── Track Extras: Stars, Ramps, Boost Pads, Jumpable Cones, Roadblocks ──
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

/**
 * 道具箱的「?」贴图：六个面共用一张。
 *
 * 画成蓝紫渐变底 + 白色问号，孩子一眼就知道「这是能捡的东西」；
 * 与星星（黄色）和锥桶（橙色）在色相上分开，不会读混。
 */
function makeItemBoxTexture() {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#7b5cff');
    bg.addColorStop(1, '#38b6ff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 16;
    rrPath(ctx, 14, 14, w - 28, h - 28, 44);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 156px "Baloo 2", system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', w / 2, h / 2 + 8);
  });
}

function makeBananaPeel() {
  const group = new THREE.Group();
  const peelMat = toonMat(0xffd93d, { emissive: 0xffaa00, emissiveIntensity: 0.2 });
  const peel = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.065, 8, 16, Math.PI * 1.15), peelMat);
  peel.rotation.x = Math.PI / 2;
  peel.position.y = 0.18;
  group.add(peel);

  // 第二片皮 + 褐色蒂：单一条弧线容易被读成「圈」，两片才像香蕉皮
  const peel2 = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.055, 8, 14, Math.PI * 1.0), peelMat);
  peel2.rotation.x = Math.PI / 2;
  peel2.rotation.z = 0.7;
  peel2.position.set(0.06, 0.2, 0.02);
  group.add(peel2);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.2, 6), toonMat(0x8a5a2b));
  stem.position.set(0.2, 0.24, 0.05);
  stem.rotation.z = Math.PI / 2.6;
  group.add(stem);

  return group;
}

export class TrackExtras {
  constructor(scene, getCurve = () => ({ x: 0, y: 0 })) {
    this.scene = scene;
    this.getCurve = getCurve;
    this.stars = [];
    this.ramps = [];
    this.boostPads = [];
    this.cones = [];
    this.barriers = [];
    this.itemBoxes = [];
    this.bananas = [];

    this.starGeo = makeStarGeo();
    this.starMat = toonMat(0xffd93d, { emissive: 0xffaa00, emissiveIntensity: 0.45 });

    // 道具箱资源复用：一局最多出现 34 个，贴图/几何只需要一份。
    // 每个盒子只 new 一个 mesh + 独立的光环材质（光环要单独呼吸）。
    this.itemBoxGeo = new THREE.BoxGeometry(0.82, 0.82, 0.82);
    this.itemBoxMat = new THREE.MeshBasicMaterial({ map: makeItemBoxTexture() });
    this.itemRingGeo = new THREE.RingGeometry(0.52, 0.72, 20);
  }

  _place(obj, x, y, z) {
    const { x: cx, y: cy } = this.getCurve();
    const off = getCurveOffset(z, cx, cy);
    obj.position.set(x + off.x, y + off.y, z);
  }

  clear() {
    this.stars.forEach((s) => this.scene.remove(s.mesh));
    this.ramps.forEach((r) => this.scene.remove(r.mesh));
    this.boostPads.forEach((b) => this.scene.remove(b.mesh));
    this.cones.forEach((c) => this.scene.remove(c.mesh));
    this.barriers.forEach((b) => this.scene.remove(b.mesh));
    this.itemBoxes.forEach((b) => this.scene.remove(b.mesh));
    this.bananas.forEach((b) => this.scene.remove(b.mesh));
    this.stars = [];
    this.ramps = [];
    this.boostPads = [];
    this.cones = [];
    this.barriers = [];
    this.itemBoxes = [];
    this.bananas = [];
  }

  spawnStarLine(laneIdx, startZ, count = 4, arcHigh = false) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.starGeo, this.starMat);
      mesh.castShadow = true;
      const z = startZ - i * 4.2;
      const y = arcHigh ? 1.1 + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 2.2 : 1.05;
      this._place(mesh, LANE_X[laneIdx], y, z);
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

    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.ramps.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, triggered: false });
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
    this._place(group, LANE_X[laneIdx], 0, z);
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
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.cones.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, resolved: false });
  }

  /**
   * 路障：横在整条道上、跳不过去的长挡板。
   *
   * 与锥桶的分工要说清：锥桶能跳过（躲开就是奖励），路障跳不过 ——
   * 唯一躲法是换道。这样「障碍」就有两种，孩子读到形状就知道该怎么应对。
   * 跳不过靠 height + 碰撞判定实现：水平撞上就减速，垂直位置再高也躲不掉。
   */
  spawnBarrier(laneIdx, z) {
    const group = new THREE.Group();
    // 横杆：黄黑相间的施工挡板，视觉上明确「不能通过」
    const plank = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.62, 0.28),
      toonMat(0xffc02a),
    );
    plank.position.y = 1.05;
    plank.castShadow = true;
    group.add(plank);

    for (let i = 0; i < 3; i++) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.64, 0.3),
        toonMat(0x2b2d42),
      );
      stripe.position.set(-0.75 + i * 0.75, 1.05, 0);
      group.add(stripe);
    }

    // 两条支腿：让挡板看起来是立在地上的，而不是飘着
    for (const sx of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), toonMat(0x9aa7b8));
      leg.position.set(sx, 0.52, 0);
      group.add(leg);
    }

    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.barriers.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, resolved: false });
  }

  /**
   * 道具箱：悬浮的「?」方块，压到即拾取。
   * 与星星不同，它只在 PK 模式出现，且一局最多持有一个道具。
   */
  spawnItemBox(laneIdx, z) {
    const group = new THREE.Group();
    const box = new THREE.Mesh(this.itemBoxGeo, this.itemBoxMat);
    box.position.y = 1.05;
    group.add(box);

    const ring = new THREE.Mesh(
      this.itemRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0x9b5de5,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);

    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.itemBoxes.push({
      mesh: group,
      box,
      ring,
      laneIdx,
      baseX: LANE_X[laneIdx],
      z,
      collected: false,
    });
  }

  /**
   * 香蕉皮：机器人丢下的会真实挡在赛道上（可换道躲开），
   * 玩家自己丢出去的是 harmless，只做视觉，不会砸到自己。
   */
  spawnBanana(laneIdx, z, { harmless = false } = {}) {
    const group = makeBananaPeel();
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.bananas.push({
      mesh: group,
      laneIdx,
      baseX: LANE_X[laneIdx],
      z,
      harmless,
      hit: false,
    });
  }

  update(dt, time, speed, curveX, curveY, riderX, riderY, opts) {
    const {
      targetLane = 1,
      onStar = () => {},
      onRamp = () => {},
      onBoostPad = () => {},
      onConeJump = () => {},
      onConeBump = () => {},
      onBarrierHit = () => {},
      onItemBox = () => {},
      onBananaHit = () => {},
    } = opts;
    const dz = speed * dt;

    // 1. Stars (with Magnet attraction!)
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.z += dz;

      const off = getCurveOffset(s.z, curveX, curveY);
      s.mesh.position.set(s.x + off.x, s.y + off.y + Math.sin(time * 5 + i) * 0.16, s.z);
      s.mesh.rotation.y = time * 3.2 + i * 0.5;

      const pickupRange = 1.45;
      if (!s.collected && Math.abs(s.z) < 1.8 && Math.abs(s.x - riderX) < pickupRange && Math.abs(s.y - (riderY + 0.9)) < 2.2) {
        s.collected = true;
        this.scene.remove(s.mesh);
        this.stars.splice(i, 1);
        onStar(s.x, s.y);
        continue;
      }

      if (s.z > 3.5) {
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
      if (r.z > 4.2) {
        this.scene.remove(r.mesh);
        this.ramps.splice(i, 1);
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
      if (b.z > 4.2) {
        this.scene.remove(b.mesh);
        this.boostPads.splice(i, 1);
      }
    }

    // 5. Jumpable Cute Cones：跳过给奖励；撞上则挡路不能通行，必须换道绕开
    for (let i = this.cones.length - 1; i >= 0; i--) {
      const c = this.cones[i];
      c.z += dz;

      const inContact = !c.resolved && c.z >= -1.6 && c.z <= 0.8 && Math.abs(c.baseX - riderX) < 1.35;
      const escaping = c.blocking && c.laneIdx !== targetLane;
      if (inContact && !escaping) {
        if (riderY > 0.62) {
          c.resolved = true;
          c.blocking = false;
          onConeJump(c.baseX);
        } else {
          c.blocking = true;
          c.z = Math.min(c.z, -1.25);
          onConeBump(c.baseX, c.laneIdx);
        }
      } else if (!inContact) {
        c.blocking = false;
      }

      const off = getCurveOffset(c.z, curveX, curveY);
      c.mesh.position.set(c.baseX + off.x, off.y, c.z);

      if (c.z > 3.5) {
        this.scene.remove(c.mesh);
        this.cones.splice(i, 1);
      }
    }

    // 6. Roadblocks: 跳不过去，撞上后挡路无法通行，必须换道绕开
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      b.z += dz;

      const inContact = !b.resolved && b.z >= -1.8 && b.z <= 0.8 && Math.abs(b.baseX - riderX) < 1.45;
      const escaping = b.blocking && b.laneIdx !== targetLane;
      if (inContact && !escaping) {
        b.blocking = true;
        b.z = Math.min(b.z, -1.45);
        onBarrierHit(b.baseX, b.laneIdx);
      } else if (!inContact) {
        b.blocking = false;
      }

      const off = getCurveOffset(b.z, curveX, curveY);
      b.mesh.position.set(b.baseX + off.x, off.y, b.z);

      if (b.z > 3.5) {
        this.scene.remove(b.mesh);
        this.barriers.splice(i, 1);
      }
    }

    // 7. 道具箱：旋转 + 上下浮动，压到即拾取
    for (let i = this.itemBoxes.length - 1; i >= 0; i--) {
      const it = this.itemBoxes[i];
      it.z += dz;
      const off = getCurveOffset(it.z, curveX, curveY);
      it.mesh.position.set(it.baseX + off.x, off.y, it.z);
      it.box.rotation.y = time * 2.4;
      it.box.rotation.x = Math.sin(time * 1.6) * 0.2;
      it.box.position.y = 1.05 + Math.sin(time * 3.4 + it.z * 0.1) * 0.12;
      it.ring.material.opacity = 0.45 + Math.sin(time * 4) * 0.12;

      if (!it.collected && Math.abs(it.z) < 1.9 && Math.abs(it.baseX - riderX) < 1.45) {
        it.collected = true;
        this.scene.remove(it.mesh);
        this.itemBoxes.splice(i, 1);
        onItemBox(it.laneIdx);
        continue;
      }

      if (it.z > 3.5) {
        this.scene.remove(it.mesh);
        this.itemBoxes.splice(i, 1);
      }
    }

    // 8. 香蕉皮：机器人丢下的会真实滑倒玩家（可换道躲开）；玩家丢的只做视觉
    for (let i = this.bananas.length - 1; i >= 0; i--) {
      const bn = this.bananas[i];
      bn.z += dz;
      const off = getCurveOffset(bn.z, curveX, curveY);
      bn.mesh.position.set(bn.baseX + off.x, off.y, bn.z);
      bn.mesh.rotation.y = time * 1.4 + i * 0.9;

      if (!bn.hit && !bn.harmless && Math.abs(bn.z) < 1.5 && Math.abs(bn.baseX - riderX) < 1.3) {
        bn.hit = true;
        this.scene.remove(bn.mesh);
        this.bananas.splice(i, 1);
        onBananaHit(bn.laneIdx);
        continue;
      }

      if (bn.z > 3.5) {
        this.scene.remove(bn.mesh);
        this.bananas.splice(i, 1);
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
      if (p.mesh.position.z > 3.5) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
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
      if (t <= 0 || seg.mesh.position.z > 3.8) {
        seg.mesh.visible = false;
      } else {
        seg.mesh.scale.set(t * 1.1, 1, 1);
        seg.mesh.material.opacity = t * 0.8;
      }
    }
  }
}

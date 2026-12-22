import { wings } from './starFlight.js';
import * as THREE from 'three';
import { trackModel } from './trackModels.js';
import {
  toonMat, glossMat, makeCanvasTexture, rrPath,
  LANE_X, LANE_COLORS, LANE_HEX, LANE_MARKS, getCurveOffset,
} from './toon.js';
import { getFxGeometry, getRingGeometry, needsDoubleSide, getGlowTexture } from './heroFx.js';

// 路牌贴图的字号下限。释义最长是「（警报）响起；（食物）变质」这类多义项，
// 牌面只有 2.4 个世界单位宽，靠缩字号换行放下，绝不允许裁字。
const ANSWER_MIN_FS = 26;
// 牌面字号上限：短释义（「未来」「谁的」）必须撑满牌面，而不是固定 74px。
// 字的屏幕大小只取决于字号：牌宽固定后，字的宽度 = 字号 × 牌宽 / 贴图宽，
// 和贴图高度无关。所以放大字只能靠字号，不能靠把牌做高。
const ANSWER_MAX_FS_ZH = 186;
// 英文字块没有折行，只能用单行高度兜底：190 是「不压到牌框」的上限。
const ANSWER_MAX_FS_EN = 190;
// 贴图尺寸。高度保持 360：牌高 = 牌宽 × 贴图高 / 贴图宽，
// 而牌顶必须在 2.48 左右 —— jump 的峰值 2.56 是按这个高度标定的
// （见 jump-to-answer-mode）。贴图一加高，牌也会变高，人就从牌里穿过去。
const CARD_TEX_W = 512;
const CARD_TEX_H = 360;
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
function drawOptionCard(option, laneIdx, state = 'idle', standing = false, stampChar = '撞') {
  return makeCanvasTexture(CARD_TEX_W, CARD_TEX_H, (ctx, w, h) => {
    const laneHex = LANE_HEX[laneIdx];

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (state === 'correct') {
      bg.addColorStop(0, '#d7ffd0');
      bg.addColorStop(1, '#6ee07a');
    } else if (state === 'wrong') {
      bg.addColorStop(0, '#ffe2e2');
      bg.addColorStop(1, '#ffa8ae');
    } else if (state === 'crashed') {
      // 撞过了但还没判定：比 wrong 更"疼"一档，也不打勾打叉 ——
      // 这只是「这道不行」，不是「这题结束了」。
      // 用高对比暗红而不是灰粉：灰粉和 eliminated 几乎同族，读起来像「禁用」，
      // 孩子看不出这是刚刚撞上去的。
      bg.addColorStop(0, '#c8453a');
      bg.addColorStop(1, '#7d211a');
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
      state === 'crashed' ? '#5f1510' :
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
      state === 'crashed' ? '#ffb3a8' :
      state === 'eliminated' ? '#64748b' : laneHex;
    ctx.stroke();

    // 内阴影：撞痕卡叠一层「上下暗、中间亮」的渐变，看起来是凹进去的
    if (state === 'crashed') {
      ctx.save();
      rrPath(ctx, 12, 12, w - 24, h - 24, 40);
      ctx.clip();
      const shade = ctx.createLinearGradient(0, 0, 0, h);
      shade.addColorStop(0, 'rgba(255,255,255,0.22)');
      shade.addColorStop(0.30, 'rgba(255,255,255,0)');
      shade.addColorStop(1, 'rgba(40,0,0,0.42)');
      ctx.fillStyle = shade;
      ctx.fillRect(12, 12, w - 24, h - 24);
      ctx.restore();
    }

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
    ctx.fillStyle = state === 'eliminated' ? '#8b98a9'
      : state === 'crashed' ? '#ffd6cc' : '#8794a8';
    ctx.fillText(String(laneIdx + 1), bx + 38, by + 1);

    // 释义 / 拼写字母块：英文拼写选项用粗圆体居中大字，中文用艺术字折行
    const text = String(option?.label ?? '');
    const isEn = option?.style === 'en';
    const availW = w - 108;
    const availH = h - 150;
    const maxRows = isEn ? 1 : 3;

    // 字号：从「尽量大」往下试，而不是从 74px 开始只缩不放。
    // 短释义（「未来」「谁的」）应该撑满牌面；只有多义项长释义才逐档缩小换行。
    // 二分找到最大放得下的字号，再把最终折行算出来。
    const fitsAt = (fs) => {
      ctx.font = isEn
        ? `800 ${fs}px "Baloo 2", system-ui, -apple-system, sans-serif`
        : `400 ${fs}px ${ANSWER_FONT}`;
      if (isEn) return ctx.measureText(text).width <= availW;
      const ls = wrapCJK(ctx, text, availW);
      return ls.length <= maxRows && ls.length * fs * 1.18 <= availH + fs * 0.3;
    };
    const maxFs = isEn ? ANSWER_MAX_FS_EN : ANSWER_MAX_FS_ZH;
    let fs = maxFs;
    if (!fitsAt(fs)) {
      let lo = ANSWER_MIN_FS;
      let hi = maxFs;
      while (hi - lo > 4) {
        const mid = Math.floor((lo + hi) / 2);
        if (fitsAt(mid)) lo = mid; else hi = mid;
      }
      fs = lo;
    }
    ctx.font = isEn
      ? `800 ${fs}px "Baloo 2", system-ui, -apple-system, sans-serif`
      : `400 ${fs}px ${ANSWER_FONT}`;
    const lines = isEn ? [text] : wrapCJK(ctx, text, availW);

    ctx.fillStyle = state === 'eliminated' ? '#5b6779'
      : state === 'crashed' ? '#ffffff' : '#1f2544';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineH = fs * 1.18;
    const blockTop = by + 46 + Math.max(0, (availH - lines.length * lineH) / 2);
    lines.forEach((ln, i) => {
      const cy = blockTop + lineH * (i + 0.5);
      // 描边先画：同色 0.9px，抵消艺术字偏细的笔画。
      // 撞痕卡是深红底 + 白字，描边改成暗红才不糊。
      ctx.lineWidth = state === 'crashed' ? 1.4 : (isEn ? 1.2 : 0.9);
      ctx.strokeStyle = state === 'crashed' ? 'rgba(70,10,6,0.85)' : ctx.fillStyle;
      ctx.strokeText(ln, w / 2, cy, availW);
      ctx.fillText(ln, w / 2, cy, availW);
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

    // 撞过了：右下角一个浅底「撞」字圆章，而不是打叉。
    // 用✗会和判定后的错误态混淆 —— 孩子会以为这题已经结算完了。
    // 暗红牌面上，浅底圆章 + 深红字对比最高；裂纹图形在这个尺寸下读不出含义。
    if (state === 'crashed') {
      const cx = w - 72;
      const cy = h - 72;
      ctx.beginPath();
      ctx.arc(cx, cy, 44, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd6cc';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#7d211a';
      ctx.stroke();

      ctx.fillStyle = '#7d211a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `400 44px ${ANSWER_FONT}`;
      ctx.fillText(stampChar, cx, cy + 2);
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
// 撞栏回弹的时间轴（秒）：栏板先后退再弹回，超过这个时长就完全复位
const RECOIL_DUR = 0.45;

/** 过栏淡出 alpha：起点之前 1，终点之后 0，中间线性 */
function gateFadeAlpha(z) {
  const t = Math.min(1, Math.max(0, (z - GATE_FADE_START) / (GATE_FADE_END - GATE_FADE_START)));
  return 1 - t;
}

// ── Rainbow Word Gate: one option card per lane (supports Boss Golden Treasure Gate + Magic Wand!) ──
export class WordGate {
  constructor(question, z, isBoss = false, travel = 0) {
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
    const initOff = getCurveOffset(z, travel);
    this.group.position.set(initOff.x, initOff.y, z);
    // 整道栏跟着路面切线转：栏板、立柱和画在地上的车道线保持同一个方向
    this.group.rotation.y = initOff.yaw;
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
      // 贴图和 CARD_TEX_W/H 同比例，才不会被拉伸。
      // 牌高由贴图比例决定；不要为了「多放几个字」加高贴图 ——
      // 牌顶一抬，跳起来就会从牌里穿过去（见 CARD_TEX_H 的说明）。
      const CARD_H = CARD_W / (CARD_TEX_W / CARD_TEX_H);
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
        baseY: 0, cardY: card.position.y, cardZ: card.position.z, cardRotX: card.rotation.x, isShort, baseScale,
        // 撞栏回弹的时间轴（markCrashed 从 0 开始，> RECOIL_DUR 表示静止）
        recoilAge: 99,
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
   * 这时把正确答案画出来等于直接送分。所以只把撞上的那一条画成失败状态，
   * 其余三条保持原样，正解仍然要自己判断。
   *
   * @param {number} laneIdx 撞上的车道
   * @param {string} [stampChar] 圆章里的字：撞栏「撞」，超时「超」
   */
  markCrashed(laneIdx, stampChar = '撞') {
    if (this.resolved) return;
    const p = this.panels[laneIdx];
    if (!p) return;
    this.crashedLanes.add(laneIdx);
    p.state = 'crashed';
    p.stampChar = stampChar;
    // 回弹从这一帧开始：栏板向后退 + 后仰 + 压扁，再弹回原位。
    // 纯换贴图读不出「撞」，动一下才读得出。超时不是撞击，不回弹。
    if (stampChar === '撞') p.recoilAge = 0;
    p.cardMat.map?.dispose();
    // 撞的就是玩家脚下这条，所以带 standing：撞痕配色 + 金色粗边
    p.cardMat.map = drawOptionCard(p.option, laneIdx, 'crashed', true, stampChar);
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
        p.cardMat.map = drawOptionCard(p.option, i, nextState, i === laneIdx, p.stampChar || '撞');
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
      // 撞栏回弹可能还没走完题就被重跳通过了：结算前必须把栏板摆回原位，
      // 否则判定后的卡会永远歪着。
      p.recoilAge = 99;
      p.card.position.z = p.cardZ;
      p.card.rotation.x = p.cardRotX;
      p.card.scale.set(1, 1, 1);
      p.cardMat.map?.dispose();
      p.cardMat.map = drawOptionCard(p.option, i, st);
      p.cardMat.needsUpdate = true;
    });
  }

  update(dt, time, speed, travel = 0) {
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
    const off = getCurveOffset(this.z, travel);
    this.group.position.set(off.x, off.y, this.z);
    this.group.rotation.y = off.yaw;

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

        // 撞栏回弹：栏板先沿法线后退、后仰、压扁，再带一点过冲弹回原位。
        // 阻尼正弦（衰减 + 振荡）比线性回位更像「被撞了一下」。
        if (p.recoilAge < RECOIL_DUR) {
          p.recoilAge += dt;
          const a = Math.min(RECOIL_DUR, p.recoilAge);
          const k = Math.exp(-a * 9) * Math.cos(a * 26);   // 1 → 0，一次过冲
          p.card.position.z = p.cardZ - 0.34 * k;
          p.card.rotation.x = p.cardRotX + 0.09 * k;
          p.card.scale.set(1 + 0.05 * k, 1 - 0.10 * Math.max(0, k), 1);
          if (p.recoilAge >= RECOIL_DUR) {
            p.card.position.z = p.cardZ;
            p.card.rotation.x = p.cardRotX;
            p.card.scale.set(1, 1, 1);
          }
        }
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
export class TrackExtras {
  constructor(scene, getTravel = () => 0) {
    this.scene = scene;
    this.getTravel = getTravel;
    this.stars = [];
    this.ramps = [];
    this.boostPads = [];
    this.cones = [];
    this.barriers = [];
    this.hearts = [];
    this.itemBoxes = [];
    this.bombs = [];
  }

  _place(obj, x, y, z) {
    const off = getCurveOffset(z, this.getTravel());
    obj.position.set(off.x + x * off.nx, y + off.y, z + x * off.nz);
    obj.rotation.y = off.yaw;
  }

  clear() {
    this.stars.forEach((s) => this.scene.remove(s.mesh));
    this.ramps.forEach((r) => this.scene.remove(r.mesh));
    this.boostPads.forEach((b) => this.scene.remove(b.mesh));
    this.cones.forEach((c) => this.scene.remove(c.mesh));
    this.barriers.forEach((b) => this.scene.remove(b.mesh));
    this.hearts.forEach((h) => this.scene.remove(h.mesh));
    this.itemBoxes.forEach((i) => this.scene.remove(i.mesh));
    this.bombs.forEach((b) => this.scene.remove(b.mesh));
    this.stars = [];
    this.ramps = [];
    this.boostPads = [];
    this.cones = [];
    this.barriers = [];
    this.hearts = [];
    this.itemBoxes = [];
    this.bombs = [];
  }

  spawnStarLine(laneIdx, startZ, count = 4, arcHigh = false) {
    const line = { remaining: count };
    for (let i = 0; i < count; i++) {
      const mesh = trackModel('star');
      const prize = count === 2 && i === 1 ? wings(.52) : null;
      if (prize) mesh.add(prize);
      const z = startZ - i * 4.2;
      // 坡道上的星按抛物线取点：用 (i+0.5)/count 采样而不是 i/(count-1)，
      // 这样 2 颗星也能落在腾空高度附近 —— 否则首尾都贴地，骑手跳起来反而吃不到。
      const y = arcHigh
        ? 1.1 + Math.sin(((i + 0.5) / count) * Math.PI) * 2.2
        : 1.05;
      this._place(mesh, LANE_X[laneIdx], y, z);
      this.scene.add(mesh);
      this.stars.push({ mesh, line, prize, phase: i * .8, laneIdx, x: LANE_X[laneIdx], baseX: LANE_X[laneIdx], y, baseY: y, z, collected: false });
    }
  }

  /**
   * 挑战模式的生命道具：粉心 + 光环，悬在车道中央。
   * 碰到就 +1 条命（见 TrackExtras.update 的 onHeart）。
   */
  spawnHeart(laneIdx, z) {
    const group = trackModel('heart');
    this._place(group, LANE_X[laneIdx], 1.15, z);
    this.scene.add(group);
    this.hearts.push({
      mesh: group, laneIdx,
      x: LANE_X[laneIdx], baseX: LANE_X[laneIdx],
      y: 1.15, baseY: 1.15, z, collected: false,
    });
  }

  spawnRamp(laneIdx, z) {
    const group = trackModel('ramp');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.ramps.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, triggered: false });
  }

  spawnBoostPad(laneIdx, z) {
    const group = trackModel('boost');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.boostPads.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, triggered: false });
  }

  spawnCone(laneIdx, z) {
    const group = trackModel('cone');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.cones.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, resolved: false });
  }

  /**
   * 路障：比锥桶更高的挡板。
   *
   * 两种障碍现在都有两条解法：换道躲开，或者提前按跳越过去。
   * 路障更高，判定高度也更严（见 update 里的 riderY 门槛），
   * 跳得太晚仍会撞上 —— 形状仍然告诉孩子「这个更沉」。
   */
  spawnBarrier(laneIdx, z) {
    const group = trackModel('barrier');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.barriers.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, resolved: false });
  }

  spawnItemBox(laneIdx, z) {
    const group = trackModel('itemBox');
    const box = group.getObjectByName('core');
    const shell = group.getObjectByName('shell');
    const ring = group.getObjectByName('ring');
    const glow = group.getObjectByName('glow');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.itemBoxes.push({ mesh: group, box, shell, ring, glow, laneIdx, baseX: LANE_X[laneIdx], z, collected: false });
  }

  spawnBomb(laneIdx, z) {
    const group = trackModel('bomb');
    this._place(group, LANE_X[laneIdx], 0, z);
    this.scene.add(group);
    this.bombs.push({ mesh: group, laneIdx, baseX: LANE_X[laneIdx], z, hit: false });
  }

  /**
   * 正前方是否有可跳过的障碍（判定窗口见 engine.jump）。
   *
   * 太远跳了会提前落地（慢速 15m/s 时，从 -16 起跳要 0.95 秒才碰到，
   * 而滞空只有 0.88 秒），太近又来不及离地，所以只报 [-12, -4.5] 这一段。
   * 已被撞停 / 已 resolved 的不算 —— 那种情况只能换道。
   */
  hasObstacleAhead(laneIdx, minZ = -12, maxZ = -4.5) {
    for (const c of this.cones) {
      if (!c.resolved && !c.blocking && c.laneIdx === laneIdx && c.z >= minZ && c.z <= maxZ) return true;
    }
    for (const b of this.barriers) {
      if (!b.resolved && !b.blocking && b.laneIdx === laneIdx && b.z >= minZ && b.z <= maxZ) return true;
    }
    return false;
  }

  update(dt, time, speed, travel, riderX, riderY, opts) {
    const {
      targetLane = 1,
      onStar = () => {},
      onHeart = () => {},
      onRamp = () => {},
      onBoostPad = () => {},
      onConeJump = () => {},
      onConeBump = () => {},
      onBarrierHit = () => {},
      onBarrierJump = () => {},
      onItemBox = () => {},
      onBombHit = () => {},
    } = opts;
    const dz = speed * dt;

    // 1. Stars (with Magnet attraction!)
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.z += dz;

      const off = getCurveOffset(s.z, travel);
      s.mesh.position.set(
        off.x + s.x * off.nx,
        s.y + off.y + (opts.reduced ? 0 : Math.sin(time * 5 + s.phase) * 0.16),
        s.z + s.x * off.nz,
      );
      // Keep the silhouette readable even at the edge of a bend.
      s.mesh.rotation.y = off.yaw + (opts.reduced ? 0 : Math.sin(time*4+s.phase)*.66);
      if (s.prize && !opts.reduced) {
        const flap = Math.sin(time*10)*.38;
        s.prize.children[0].rotation.z = -flap;
        s.prize.children[1].rotation.z = flap;
      }

      const pickupRange = 1.45;
      if (!s.collected && Math.abs(s.z) < 1.8 && Math.abs(s.x - riderX) < pickupRange && Math.abs(s.y - (riderY + 0.9)) < 2.2) {
        s.collected = true;
        this.scene.remove(s.mesh);
        this.stars.splice(i, 1);
        s.line.remaining--;
        onStar(s.mesh.position.x, s.mesh.position.y, s.line.remaining === 0 && !!s.prize);
        continue;
      }

      if (s.z > 3.5) {
        this.scene.remove(s.mesh);
        this.stars.splice(i, 1);
      }
    }

    // 1b. Life hearts（挑战模式）：和星星一样的拾取窗口，但悬得更高一点，
    // 老远就能看见这局还有没有续命机会。
    for (let i = this.hearts.length - 1; i >= 0; i--) {
      const h = this.hearts[i];
      h.z += dz;

      const off = getCurveOffset(h.z, travel);
      h.mesh.position.set(
        off.x + h.x * off.nx,
        h.y + off.y + Math.sin(time * 4 + i) * 0.2,
        h.z + h.x * off.nz,
      );
      h.mesh.rotation.y = time * 2.4 + i * 0.4;

      if (!h.collected && Math.abs(h.z) < 1.9 && Math.abs(h.x - riderX) < 1.55 && Math.abs(h.y - (riderY + 0.9)) < 2.4) {
        h.collected = true;
        this.scene.remove(h.mesh);
        this.hearts.splice(i, 1);
        onHeart(h.x, h.y);
        continue;
      }

      if (h.z > 3.5) {
        this.scene.remove(h.mesh);
        this.hearts.splice(i, 1);
      }
    }

    // 1.5 Item boxes: a single-use PK pickup.
    for (let i = this.itemBoxes.length - 1; i >= 0; i--) {
      const item = this.itemBoxes[i];
      item.z += dz;
      const off = getCurveOffset(item.z, travel);
      item.mesh.position.set(off.x + item.baseX * off.nx, off.y, item.z + item.baseX * off.nz);
      item.mesh.rotation.y = off.yaw;
      const bob = Math.sin(time * 3.4 + item.z * 0.1) * 0.12;
      item.box.rotation.y = time * 2.4;
      item.box.rotation.x = Math.sin(time * 1.7) * 0.12;
      item.box.position.y = 1.12 + bob;
      item.shell.position.y = 1.12 + bob;
      item.glow.position.y = 1.12 + bob;
      item.ring.material.opacity = 0.52 + Math.sin(time * 4) * 0.18;
      item.ring.scale.setScalar(1 + Math.sin(time * 3.2) * 0.08);
      item.glow.material.opacity = 0.1 + Math.max(0, Math.sin(time * 4.6)) * 0.16;
      if (!item.collected && !item.denied && Math.abs(item.z) < 1.9 && Math.abs(item.baseX - riderX) < 1.45) {
        const worldX = off.x + item.baseX * off.nx;
        const worldZ = item.z + item.baseX * off.nz;
        const accepted = onItemBox(item.laneIdx, { x: worldX, y: 1.12 + bob, z: worldZ });
        if (accepted === false) {
          item.denied = true;
          continue;
        }
        item.collected = true;
        this.scene.remove(item.mesh);
        this.itemBoxes.splice(i, 1);
        continue;
      }
      if (item.z > 3.5) {
        this.scene.remove(item.mesh);
        this.itemBoxes.splice(i, 1);
      }
    }

    // 1.6 Bombs: lane-bound, one-shot interference. Jumping or changing lane avoids it.
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const bomb = this.bombs[i];
      bomb.z += dz;
      const off = getCurveOffset(bomb.z, travel);
      bomb.mesh.position.set(off.x + bomb.baseX * off.nx, off.y, bomb.z + bomb.baseX * off.nz);
      bomb.mesh.rotation.y = off.yaw + time * 1.6;
      // 炸弹的判定比星星略宽：它是对手主动投来的惩罚，不能因为一帧掉帧就
      // 从骑手脚下穿过去。跳到半空或已经换道仍然可以躲开。
      const inContact = !bomb.hit && bomb.z >= -1.9 && bomb.z <= 1.05
        && Math.abs(bomb.baseX - riderX) < 1.5;
      if (inContact && riderY < 0.9) {
        bomb.hit = true;
        const hitX = off.x + bomb.baseX * off.nx;
        const hitZ = bomb.z + bomb.baseX * off.nz;
        this.scene.remove(bomb.mesh);
        this.bombs.splice(i, 1);
        onBombHit(hitX, bomb.laneIdx, { x: hitX, y: 0.82, z: hitZ });
        continue;
      }
      if (bomb.z > 3.5) {
        this.scene.remove(bomb.mesh);
        this.bombs.splice(i, 1);
      }
    }

    // 2. Jump Ramps
    for (let i = this.ramps.length - 1; i >= 0; i--) {
      const r = this.ramps[i];
      r.z += dz;
      const off = getCurveOffset(r.z, travel);
      r.mesh.position.set(off.x + r.baseX * off.nx, off.y, r.z + r.baseX * off.nz);
      r.mesh.rotation.y = off.yaw;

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
      const off = getCurveOffset(b.z, travel);
      b.mesh.position.set(off.x + b.baseX * off.nx, off.y, b.z + b.baseX * off.nz);
      b.mesh.rotation.y = off.yaw;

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

      const off = getCurveOffset(c.z, travel);
      c.mesh.position.set(off.x + c.baseX * off.nx, off.y, c.z + c.baseX * off.nz);
      c.mesh.rotation.y = off.yaw;

      if (c.z > 3.5) {
        this.scene.remove(c.mesh);
        this.cones.splice(i, 1);
      }
    }

    // 6. Roadblocks: 更高，但跳得够高照样过得去；换道同样能绕开
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      b.z += dz;

      const inContact = !b.resolved && b.z >= -1.8 && b.z <= 0.8 && Math.abs(b.baseX - riderX) < 1.45;
      const escaping = b.blocking && b.laneIdx !== targetLane;
      if (inContact && !escaping) {
        // 路障比锥桶高：离地不够就撞上，逼玩家更早决定「跳还是换道」
        if (riderY > 1.0) {
          b.resolved = true;
          b.blocking = false;
          onBarrierJump(b.baseX);
        } else {
          b.blocking = true;
          b.z = Math.min(b.z, -1.45);
          onBarrierHit(b.baseX, b.laneIdx);
        }
      } else if (!inContact) {
        b.blocking = false;
      }

      const off = getCurveOffset(b.z, travel);
      b.mesh.position.set(off.x + b.baseX * off.nx, off.y, b.z + b.baseX * off.nz);
      b.mesh.rotation.y = off.yaw;

      if (b.z > 3.5) {
        this.scene.remove(b.mesh);
        this.barriers.splice(i, 1);
      }
    }

  }
}

// ── 3D Confetti Bursts & Rainbow Fever Trail ──
// 绝招粒子上限按星级给：数值只影响「排面」，不参与速度/星星/容错。
const MINI_COUNTS = [10, 15, 20, 27, 34];
const ULT_COUNTS = [28, 42, 58, 80, 100];

export class VfxSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.overlays = [];
    this.pGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    this.ringGeo = getRingGeometry();
    // 光柱几何：无盖圆柱，单位高 1，用 scale.y 拉伸
    this.pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    this.pillarGeo.translate(0, 0.5, 0);

    this.trailSegs = [];
    this.itemThrows = [];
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

  /**
   * 粒子爆发。默认是「答对彩纸」——向上喷射、越远越好。
   *
   * 撞击要的是反过来的东西：贴地、短命、带一点重力下沉的尘土。
   * opts 就是为了这个（也顺便让彩纸的初速/大小可调）。
   *
   * @param {object} [opts]
   * @param {number} [opts.up=3.5]        初始向上速度
   * @param {number} [opts.upSpread=6.5]  向上速度的随机增量
   * @param {number} [opts.out=6.5]       水平散射速度
   * @param {number} [opts.vz=-2]         初始前后速度
   * @param {number} [opts.size=1]        粒子大小倍率
   * @param {number} [opts.life=1]        寿命（秒）
   */
  burst(x, y, z, count = 28, palette = [0xffd166, 0xff595e, 0x2ec46a, 0x38b6ff, 0xc77dff], opts = {}) {
    const {
      up = 3.5, upSpread = 6.5, out = 6.5, vz = -2, size = 1, life = 1,
    } = opts;
    for (let i = 0; i < count; i++) {
      const col = palette[i % palette.length];
      const mesh = new THREE.Mesh(this.pGeo, new THREE.MeshBasicMaterial({ color: col }));
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const spd = (out * 0.38) + Math.random() * out;
      const ttl = life * (0.75 + Math.random() * 0.45);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: up + Math.random() * upSpread,
        vz: Math.sin(angle) * spd + vz,
        life: ttl,
        maxLife: ttl,
        size,
      });
    }
  }

  /** 生成一颗本命形状的绝招粒子（几何共享，材质每次单独 fade） */
  _spawnFx(x, y, z, shape, color, opts = {}) {
    const {
      size = 1, vx = 0, vy = 0, vz = 0, life = 0.8,
      spin = 8, gravity = 14, drift = 0.35, rot = null,
    } = opts;
    const geo = getFxGeometry(shape);
    // 能量类形状用加色混合：在路面/草地上会「发光」；
    // 实心物件（香蕉、木屑、花瓣）保持普通混合，避免变成一团白。
    // 只有闪电 / 划痕走加色。火花数量最多（5 星 100+ 颗），
    // 全部加色叠加会在中心烧出一个球，把角色的脸整个吃掉 —— 这是实测过的。
    const glowShape = shape === 'bolt' || shape === 'streak';
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      side: needsDoubleSide(shape) ? THREE.DoubleSide : THREE.FrontSide,
      blending: glowShape ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    else {
      mesh.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
      );
    }
    mesh.scale.setScalar(size);
    this.scene.add(mesh);
    const ttl = life * (0.82 + Math.random() * 0.36);
    this.particles.push({
      mesh,
      vx, vy, vz,
      life: ttl,
      maxLife: ttl,
      size,
      spin,
      gravity,
      drift,
      shape,
    });
  }

  /** 本命形状向四周炸开：答对的小绝招，也是完整绝招的第一拍 */
  _shapeBurst(cx, cy, cz, count, fx, opts = {}) {
    const { spread = 1, life = 0.7, size = 0.9 } = opts;
    const palette = fx.palette || [0xffffff];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = (3.2 + Math.random() * 5.2) * spread;
      const a = angle;
      // 蛛丝是长条：让它呈放射状摊在镜头平面里，而不是全部朝一个方向
      const rot = fx.shape === 'web' ? [Math.PI / 2, 0, a] : null;
      // 出生点离中心至少 0.42：贴着中心生成时 20+ 颗白/浅色片会叠成一团，
      // 从背后看就是一个把角色吃掉的白色光球（5 星艾莎实测）。
      const r0 = 0.42 + Math.random() * 0.42;
      this._spawnFx(
        cx + Math.cos(angle) * r0,
        cy + Math.sin(angle) * r0 * 0.6,
        cz + Math.sin(angle) * 0.16,
        fx.shape,
        palette[i % palette.length],
        {
          vx: Math.cos(angle) * spd,
          vy: 1.4 + Math.random() * 4.4,
          vz: Math.sin(angle) * spd * 0.55 - 1.1,
          life,
          size: size * (0.7 + Math.random() * 0.45),
          spin: 5 + Math.random() * 9,
          gravity: 9,
          rot,
        },
      );
    }
  }

  /** 花瓣 / 香蕉从头顶落下：慢、软、有飘移 */
  _shapeRain(cx, cy, cz, count, fx, opts = {}) {
    const { spread = 1, life = 1.2, size = 1 } = opts;
    const palette = fx.palette || [0xffffff];
    for (let i = 0; i < count; i++) {
      const px = cx + (Math.random() - 0.5) * 2.6 * spread;
      const pz = cz + (Math.random() - 0.5) * 1.2;
      this._spawnFx(px, cy + 2.4 + Math.random() * 2.6, pz, fx.shape, palette[i % palette.length], {
        vx: (Math.random() - 0.5) * 1.4,
        vy: -(2.4 + Math.random() * 3.2),
        vz: (Math.random() - 0.5) * 0.7,
        life: life * (0.85 + Math.random() * 0.4),
        size: size * (0.75 + Math.random() * 0.4),
        spin: 2 + Math.random() * 4,
        gravity: 2.4,
        drift: 0.28,
      });
    }
  }

  /** 木屑 / 冰晶 / 星火绕着骑手转：切向速度让粒子形成旋涡 */
  _shapeSwirl(cx, cy, cz, count, fx, opts = {}) {
    const { spread = 1, life = 1, size = 1 } = opts;
    const palette = fx.palette || [0xffffff];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = (0.72 + Math.random() * 0.8) * spread;
      const spd = 1.8 + Math.random() * 2.4;
      const dir = Math.random() < 0.5 ? -1 : 1;
      this._spawnFx(
        cx + Math.cos(a) * r,
        cy - 0.2 + Math.random() * 1.4,
        cz + Math.sin(a) * r,
        fx.shape,
        palette[i % palette.length],
        {
          vx: -Math.sin(a) * spd * dir,
          vy: 0.8 + Math.random() * 2.8,
          vz: Math.cos(a) * spd * 0.8 * dir,
          life: life * (0.8 + Math.random() * 0.5),
          size: size * (0.7 + Math.random() * 0.5),
          spin: 6 + Math.random() * 10,
          gravity: 2.8,
          drift: 0.3,
        },
      );
    }
  }

  /** 扩散光环（面向镜头，不挡题板：半径小、寿命短） */
  _spawnRing(x, y, z, color, from, to, dur, opacity, delay = 0) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(from, from, 1);
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: -delay, dur, kind: 'ring', from, to, opacity });
  }

  /** 地面冲击波：贴地扩散的一圈光，比竖着的环更有「砸下来」的重量 */
  _spawnGroundRing(x, z, color, from, to, dur, opacity, delay = 0) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, 0.06, z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(from);
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: -delay, dur, kind: 'ground', from, to, opacity });
  }

  /** 中心爆闪：柔光精灵，比任何几何体都更能表达「能量在聚集/炸开」 */
  _spawnFlare(x, y, z, color, size, opacity, dur, delay = 0) {
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    spr.position.set(x, y, z);
    const s0 = size * 0.35;
    spr.scale.set(s0, s0, 1);
    this.scene.add(spr);
    this.overlays.push({ mesh: spr, t: -delay, dur, kind: 'flare', size, opacity });
  }

  /** 径向划痕：从骑手向外飞出的细长光条，屏幕平面里摊开 */
  _spawnStreaks(cx, cy, cz, count, palette, spread = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      // 出生点要离镜头足够远：贴着镜头的划痕会变成横贯全屏的白杠
      const r = 1.3 + Math.random() * 0.7;
      const spd = (2.4 + Math.random() * 3.0) * spread;
      this._spawnFx(
        cx + Math.cos(a) * r,
        cy + Math.sin(a) * r * 0.75,
        cz - 0.25,
        'streak',
        palette[i % palette.length],
        {
          size: 0.5 + Math.random() * 0.3,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd * 0.75,
          vz: 0,
          life: 0.42,
          gravity: 0,
          drift: 0,
          spin: 0,
          rot: [0, 0, a],
        },
      );
    }
  }

  /** 光柱：从地面升起的一道能量柱，4/5 星的大件之一 */
  _spawnPillar(x, y, z, color, height, radius, opacity, dur, delay = 0) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.pillarGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(radius, height, radius);
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: -delay, dur, kind: 'pillar', height, radius, opacity });
  }

  /** 奥特曼光束：从骑手胸前沿 -Z 射向远方 */
  _spawnBeam(x, y, z, color, len, width, opacity, yaw = 0) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(getFxGeometry('beam'), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.scale.set(width, width, len);
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: 0, dur: 0.42, kind: 'beam', len, width, opacity });
  }

  /** 艾莎的极光带：两条半透明光带在头顶飘过 */
  _spawnAurora(x, y, z, color, dx) {
    const geo = new THREE.PlaneGeometry(1, 0.34);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(5.2, 0.8, 1);
    mesh.rotation.z = -0.18;
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: 0, dur: 1.1, kind: 'aurora', opacity: 0.22, driftX: dx, ownGeo: true });
  }

  /** 把材质设成可淡入淡出；Group 要递归处理（金冠是多块拼的） */
  _makeFadable(obj, opacity = 0) {
    obj.traverse?.((o) => {
      if (!o.material) return;
      o.material.transparent = true;
      o.material.opacity = opacity;
      o.material.depthWrite = false;
    });
    if (obj.material) {
      obj.material.transparent = true;
      obj.material.opacity = opacity;
      obj.material.depthWrite = false;
    }
  }

  /** 短暂闪现的实体（闪电 / 徽章 / 光环片），peak 后自动淡出 */
  _spawnFlashMesh(mesh, dur, peakOpacity, delay = 0) {
    this._makeFadable(mesh);
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: -delay, dur, kind: 'flash', peak: peakOpacity });
  }

  /** 从地面长出来的实体（冰刺 / 尖刺），先拔高再熄灭 */
  _spawnGrowMesh(mesh, targetScaleY, dur, peakOpacity, delay = 0) {
    this._makeFadable(mesh);
    mesh.scale.y = 0.001;
    this.scene.add(mesh);
    this.overlays.push({ mesh, t: -delay, dur, kind: 'grow', targetScaleY, peak: peakOpacity });
  }

  /**
   * 角色专属的大件：闪电从天劈下 / 冰刺破土而出 / 金冠悬空。
   * 这些只在 3 星以上出现，是「贵」最直观的证据。
   */
  _signature(x, y, z, fx, tier, palette) {
    if (!fx) return;
    const accent = fx.accent ?? palette[0];
    if (fx.idle === 'spark') {
      // 皮卡丘：三道天雷劈在骑手周围
      const geo = getFxGeometry('bolt');
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffffff : 0xffe94d });
        const mesh = new THREE.Mesh(geo, mat);
        const side = i - 1;
        mesh.position.set(x + side * 1.15 + (Math.random() - 0.5) * 0.3, 2.2, z + (Math.random() - 0.5) * 0.8);
        mesh.scale.set(1.3, 2.2, 1.3);
        mesh.rotation.z = (Math.random() - 0.5) * 0.4;
        this._spawnFlashMesh(mesh, 0.5, 0.85, i * 0.05);
      }
    } else if (fx.idle === 'snow') {
      // 艾莎：一圈冰刺从地面炸起
      const spikeGeo = new THREE.ConeGeometry(0.18, 1, 7);
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const mesh = new THREE.Mesh(spikeGeo, new THREE.MeshBasicMaterial({
          color: i % 2 ? palette[1] : palette[0],
        }));
        mesh.position.set(x + Math.cos(a) * 1.05, 0.02, z + Math.sin(a) * 0.62);
        mesh.rotation.set(0.06, a, 0.08);
        mesh.scale.set(0.9, 0, 0.9);
        this._spawnGrowMesh(mesh, 1.1 + Math.random() * 0.6, 0.75, 0.75, i * 0.02);
      }
    } else if (fx.idle === 'crown') {
      // 白雪公主：头顶悬一顶金冠（圆环 + 三颗尖）
      const crown = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.016, 6, 22),
        new THREE.MeshBasicMaterial({ color: 0xffd43b }),
      );
      ring.rotation.x = Math.PI / 2;
      crown.add(ring);
      [-0.16, 0, 0.16].forEach((cx, i) => {
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.045, i === 1 ? 0.2 : 0.13, 4),
          new THREE.MeshBasicMaterial({ color: 0xffe27a }),
        );
        spike.position.set(cx, 0.1, 0);
        crown.add(spike);
      });
      crown.position.set(x, 2.45, z);
      this._spawnFlashMesh(crown, 0.8, 0.9);
    } else if (fx.idle === 'timer') {
      // 奥特曼：胸口十字光刃（两片薄光带交叉）
      const bladeGeo = new THREE.PlaneGeometry(2.2, 0.075);
      [-1, 1].forEach((side) => {
        const blade = new THREE.Mesh(bladeGeo, new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          blending: THREE.AdditiveBlending,
        }));
        blade.position.set(x, 1.35, z - 0.1);
        blade.rotation.z = side * 0.7;
        this._spawnFlashMesh(blade, 0.5, 0.3, side < 0 ? 0.06 : 0);
      });
    }
    // 3 星以上：角色标志物再加一层同类色光
    if (tier >= 4) {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.5, 0.014, 5, 24),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, blending: THREE.AdditiveBlending }),
      );
      halo.position.set(x, 0.08, z + 0.35);
      halo.rotation.x = Math.PI / 2;
      halo.scale.set(1, 1, 0.5);
      this._spawnFlashMesh(halo, 0.7, 0.5);
    }
  }

  /**
   * 小绝招：每次首次答对都放，短促、只在本命色里炸一圈，不抢题板。
   * @param {number} scale 对战 / 减弱动效时缩小用量
   */
  mini(x, y, z, fx, opts = {}) {
    if (!fx) return;
    const tier = Math.max(1, Math.min(5, fx.tier || 1));
    const scale = opts.scale ?? 1;
    const count = Math.max(1, Math.round(MINI_COUNTS[tier - 1] * scale));
    const cy = y + 1.25;
    // 小绝招也带一记很小的中心爆闪：没有它，粒子像「凭空出现」的碎纸
    this._spawnFlare(x, cy, z, fx.accent ?? fx.palette?.[0] ?? 0xffffff, 0.5 + tier * 0.05, 0.16, 0.26);
    this._shapeBurst(x, cy, z, count, fx, { spread: 0.65, life: 0.5, size: 0.65 });
    if (fx.motion === 'rain') {
      // 香蕉/花瓣的「小雨点」从上方落下来，而不是全部向上冲
      this._shapeRain(x, cy - 0.4, z, Math.ceil(count / 2), fx, { spread: 0.6, life: 0.8, size: 0.7 });
    }
  }

  /**
   * 完整绝招：连击 3/6/9/12、冲刺门、或商店买完后的首页展示。
   * 星级越高：粒子更多、光环更多、还多一记专属大件（光束 / 冰暴）。
   */
  ultimate(x, y, z, fx, opts = {}) {
    if (!fx) return;
    const tier = Math.max(1, Math.min(5, fx.tier || 1));
    const scale = opts.scale ?? 1;
    const reduced = Boolean(opts.reduced);
    const count = Math.max(2, Math.round(ULT_COUNTS[tier - 1] * scale));
    const cy = y + 1.28;
    const z0 = z + 0.1;
    const palette = fx.palette || [0xffffff];
    const accent = fx.accent ?? palette[0];

    // ── 五层递进 ──
    // 1) 起手爆闪（所有档都有，越高越亮越大）
    // 2) 本命粒子（雨 / 旋涡 / 光束 / 炸开）
    // 3) 径向划痕：2 星起，越多越像「能量外溢」
    // 4) 贴地冲击波 + 光柱：4 星起
    // 5) 专属大件：竖环、极光、三重光束

    // 起手爆闪只留一层、只用本命色、透明度也低：
    // 加色叠在密集粒子上会直接烧成一个白球（5 星艾莎实测整张脸被吃掉）。
    // 亮核放到骑手**前方**（z 更小 = 离镜头更远），让人挡住它：
    // 放在头/胸位置时，加色光球会把整张脸烧成白色剪影（实测 5 星）。
    this._spawnFlare(x, cy, z0 - 1.4, fx.accent ?? palette[0], 0.55, 0.2, 0.24);

    if (fx.motion === 'rain') {
      this._shapeRain(x, cy, z0, count, fx, { spread: 1 + tier * 0.08 });
      // 雨类也要有第一拍：只落雨会显得「慢半拍」，先炸一圈再落
      this._shapeBurst(x, cy, z0, Math.round(count * 0.34), fx, { spread: 0.75, life: 0.8 });
    } else if (fx.motion === 'swirl') {
      this._shapeSwirl(x, cy, z0, count, fx, { spread: 1 + tier * 0.1 });
      this._shapeBurst(x, cy, z0, Math.round(count * 0.3), fx, { spread: 0.8, life: 0.85 });
    } else if (fx.motion === 'beam') {
      if (reduced) {
        // 减弱动效：不放横贯画面的大光束，只留胸口火花
        this._shapeBurst(x, cy, z0 - 0.4, count, fx, { spread: 0.8, life: 0.7 });
      } else {
        // 斯派修姆光线：主光束 + 胸口火花；5 星再补两道斜向光刃。
        // 圆柱几何半径只有 0.13，width 必须给到 4~7 才是「一束光」，
        // 给 1.x 只会是一条细细的线（第一版就是这个问题）。
        const beamCount = tier >= 5 ? 3 : 1;
        for (let b = 0; b < beamCount; b++) {
          const yaw = (b - (beamCount - 1) / 2) * 0.26;
          const col = b === 0 ? palette[0] : palette[(b + 1) % palette.length];
          this._spawnBeam(x, cy, z0 - 0.15, col, 6.5 + tier * 0.7, 3.2 + tier * 0.26, 0.26, yaw);
          this._spawnBeam(x, cy, z0 - 0.15, 0xffffff, 6.2 + tier * 0.7, 1.3, 0.45, yaw);
        }
        // 枪口光斑：从背后看也在胸口爆一下，不然光束是「背对镜头」的
        this._spawnRing(x, cy, z0 - 0.1, 0xffffff, 0.25, 1.15 + tier * 0.08, 0.3, 0.55);
        // 沿光束方向撒一串亮点，让「射出去」这件事在屏幕上读得出来
        for (let i = 0; i < 14; i++) {
          this._spawnFx(
            x + (Math.random() - 0.5) * 0.5,
            cy + (Math.random() - 0.5) * 0.5,
            z0 - 0.8 - i * 0.62,
            'spark',
            palette[i % palette.length],
            {
              size: 0.5 + Math.random() * 0.2,
              vx: (Math.random() - 0.5) * 0.3,
              vy: (Math.random() - 0.5) * 0.3,
              vz: -4.5,
              life: 0.45,
              gravity: 0,
              drift: 0,
              spin: 2,
            },
          );
        }
        this._shapeBurst(x, cy, z0 - 0.4, count, fx, { spread: 0.85, life: 0.75 });
      }
    } else {
      this._shapeBurst(x, cy, z0, count, fx, { spread: 1 + tier * 0.06 });
      // 蜘蛛侠再补一张蛛网环
      if (fx.shape === 'web') {
        this._spawnRing(x, cy, z0 + 0.15, 0xffffff, 0.4, 1.5 + tier * 0.1, 0.5, 0.5);
      }
    }

    // 3) 径向划痕：2 星 8 条 → 5 星 26 条，向外飞出去
    if (!reduced) {
      this._spawnStreaks(x, cy, z0 - 0.2, Math.round((tier - 1) * 5), palette, 1 + tier * 0.05);
    }

    // 4) 贴地冲击波 + 光柱
    if (!reduced && tier >= 3) {
      this._spawnGroundRing(x, z0 + 0.35, accent, 0.5, (1.5 + tier * 0.22) * scale, 0.6, 0.5);
      if (tier >= 5) {
        this._spawnGroundRing(x, z0 + 0.35, 0xffffff, 0.4, (2.0 + tier * 0.22) * scale, 0.72, 0.32, 0.08);
      }
    }
    if (!reduced && tier >= 4) {
      // 光柱放在骑手前方（z 更小 = 离镜头更远），不要夹在镜头与角色之间，
      // 否则加色柱会把整个人罩成半透明。
      this._spawnPillar(
        x, 0.02, z0 - 1.05,
        accent,
        3.0 + tier * 0.3,
        0.34 + tier * 0.02,
        0.085,
        0.7,
      );
      if (tier >= 5) {
        this._spawnPillar(x, 0.02, z0 - 1.05, 0xffffff, 2.8 + tier * 0.3, 0.11, 0.1, 0.65, 0.06);
      }
    }

    // 屏幕层：3 星起有一圈，4 星两圈，5 星三圈。
    // 半径刻意压小（1.6~2.0）：再大就会变成糊满屏幕的白环，看不出是「绕身的冲击波」。
    if (!reduced && tier >= 3) {
      const rings = tier >= 5 ? 3 : tier >= 4 ? 2 : 1;
      const ringCols = [fx.accent, ...palette.filter((c) => c !== 0xffffff)];
      for (let r = 0; r < rings; r++) {
        const col = ringCols[r % ringCols.length];
        this._spawnRing(
          x, cy - r * 0.12, z0 + 0.18 + r * 0.05,
          col,
          0.45,
          (1.2 + tier * 0.16) * (1 + r * 0.12),
          0.46 + r * 0.07,
          0.26 - r * 0.05,
          r * 0.06,
        );
      }
    }

    // 5) 专属大件：3 星起，角色自己的标志性大件（天雷 / 冰刺 / 金冠 / 十字光刃）
    if (!reduced && tier >= 3) {
      this._signature(x, y, z0, fx, tier, palette);
    }

    // 5b) 通用大件
    if (!reduced) {
      // 艾莎：极光带 + 冰晶竖环
      if (fx.idle === 'snow' && tier >= 5) {
        this._spawnAurora(x, cy + 1.15, z0 - 0.2, palette[0], 0.9);
        this._spawnAurora(x, cy + 1.45, z0 - 0.35, palette[2] || 0xffffff, -0.7);
        this._spawnRing(x, cy, z0 - 0.1, palette[1] || palette[0], 0.5, 2.2, 0.66, 0.4);
      }
      // 奥特曼：胸口再补一圈计时器式的白色脉冲
      if (fx.motion === 'beam') {
        this._spawnRing(x, cy, z0 - 0.12, palette[2] || 0xffffff, 0.3, 1.7, 0.4, 0.6, 0.1);
      }
    }
  }

  clearItemThrows() {
    for (const shot of this.itemThrows) this.scene.remove(shot.mesh);
    this.itemThrows = [];
  }

  /**
   * PK 道具施法时的可见投掷轨迹。真正的碰撞物稍后在对手世界落地，
   * 这里的副本只负责告诉玩家「我已经扔出去了」，不会参与玩法判定。
   */
  itemThrow(type, fromX, fromY, fromZ, targetX) {
    const mesh = trackModel(type === 'roadblock' ? 'barrier' : 'bomb');
    const scale = type === 'roadblock' ? 0.42 : 0.62;
    mesh.scale.setScalar(scale);
    mesh.position.set(fromX, fromY, fromZ);
    mesh.userData.throwType = type;
    this.scene.add(mesh);
    this.itemThrows.push({
      mesh, type, t: 0, dur: 0.48,
      fromX, fromY, fromZ, targetX,
      spin: type === 'bomb' ? 8 : 5,
    });
  }

  update(dt, speed, riderX, riderY, fever) {
    for (let i = this.itemThrows.length - 1; i >= 0; i--) {
      const shot = this.itemThrows[i];
      shot.t += dt;
      const k = Math.min(1, shot.t / shot.dur);
      const ease = 1 - Math.pow(1 - k, 2);
      shot.mesh.position.x = shot.fromX + (shot.targetX - shot.fromX) * ease;
      shot.mesh.position.z = shot.fromZ - 7.2 * ease;
      shot.mesh.position.y = shot.fromY + Math.sin(Math.PI * k) * 1.25 - k * 0.35;
      shot.mesh.rotation.x += shot.spin * dt;
      shot.mesh.rotation.y += shot.spin * 0.7 * dt;
      if (k >= 1) {
        this.scene.remove(shot.mesh);
        this.itemThrows.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= (p.gravity ?? 14) * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += (p.vz + speed * (p.drift ?? 0.35)) * dt;
      if (p.mesh.position.z > 3.5) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const spin = p.spin ?? 8;
      p.mesh.rotation.x += spin * dt;
      p.mesh.rotation.y += spin * 0.75 * dt;
      const s = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.setScalar(s * (p.size || 1));
      if (p.mesh.material.transparent) p.mesh.material.opacity = Math.min(1, s * 1.6);
    }

    // 光环 / 光束 / 极光 / 光柱：只做视觉层，不参与玩法
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const o = this.overlays[i];
      o.t += dt;
      const k = o.t / o.dur;
      if (k < 0) continue;                    // 还没到出场时刻
      if (k >= 1) {
        this.scene.remove(o.mesh);
        o.mesh.traverse?.((m) => {
          if (m.material) m.material.dispose();
        });
        if (o.mesh.material) o.mesh.material.dispose();
        if (o.ownGeo) o.mesh.geometry.dispose();
        this.overlays.splice(i, 1);
        continue;
      }
      if (o.kind === 'ring') {
        const e = 1 - Math.pow(1 - k, 2);
        const sc = o.from + (o.to - o.from) * e;
        o.mesh.scale.set(sc, sc, 1);
        o.mesh.material.opacity = o.opacity * (1 - k);
        o.mesh.rotation.z += dt * 0.3;
      } else if (o.kind === 'ground') {
        // 贴地冲击波：先快后慢，边缘一亮就淡出
        const e = 1 - Math.pow(1 - k, 2.4);
        o.mesh.scale.setScalar(o.from + (o.to - o.from) * e);
        o.mesh.material.opacity = o.opacity * Math.pow(1 - k, 1.4);
      } else if (o.kind === 'flare') {
        // 爆闪：0.18 撑到最大，然后快速熄灭
        const grow = Math.min(1, k / 0.18);
        const sc = o.size * (0.35 + 0.65 * grow) * (1 + k * 0.3);
        o.mesh.scale.set(sc, sc, 1);
        o.mesh.material.opacity = o.opacity * Math.sin(Math.PI * Math.min(1, k * 1.15));
      } else if (o.kind === 'pillar') {
        // 光柱：猛地升起 → 稳住 → 收掉
        const rise = Math.min(1, k / 0.22);
        o.mesh.scale.set(o.radius * (1 - k * 0.25), o.height * rise, o.radius * (1 - k * 0.25));
        o.mesh.material.opacity = o.opacity * (rise * (1 - Math.max(0, (k - 0.6) / 0.4)));
      } else if (o.kind === 'beam') {
        const grow = Math.min(1, k * 4);
        o.mesh.scale.set(o.width, o.width, o.len * (0.35 + 0.65 * grow));
        o.mesh.material.opacity = o.opacity * Math.max(0, 1 - k * 1.25);
      } else if (o.kind === 'flash') {
        // 实体闪现：透明度按 sin 曲线，中段最亮
        const op = o.peak * Math.sin(Math.PI * Math.min(1, k));
        this._makeFadable(o.mesh, op);
      } else if (o.kind === 'grow') {
        // 冰刺：先快速拔高，最后 30% 淡出
        const rise = Math.min(1, k / 0.32);
        o.mesh.scale.y = o.targetScaleY * rise;
        this._makeFadable(o.mesh, o.peak * (k < 0.55 ? 1 : (1 - (k - 0.55) / 0.45)));
      } else if (o.kind === 'aurora') {
        o.mesh.position.x += o.driftX * dt;
        o.mesh.rotation.z += dt * 0.16;
        o.mesh.material.opacity = o.opacity * Math.sin(Math.PI * Math.min(1, k));
      }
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

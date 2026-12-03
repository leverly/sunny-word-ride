import { GameStore } from './data/store.js';
import { SoundManager } from './audio/sound.js';
import { World3D } from './world/world.js';
import { RideEngine } from './game/engine.js';
import { UIController } from './ui/ui.js';
import { viewport, syncLayoutFlags } from './ui/viewport.js';
import { LANE_COUNT } from './world/toon.js';

function main() {
  // 逻辑视口标记（紧凑布局 / 旋转适配都依赖它）
  syncLayoutFlags();
  window.addEventListener('resize', syncLayoutFlags);
  window.addEventListener('orientationchange', () => setTimeout(syncLayoutFlags, 120));

  const canvas = document.getElementById('game-canvas');
  const store = new GameStore();
  const sound = new SoundManager(store.soundOn, store.volumes);
  const world3d = new World3D(canvas, store.equipped);

  let ui = null;

  const engine = new RideEngine({
    world3d,
    store,
    sound,
    callbacks: {
      onCountdown: (txt) => ui?.showCountdown(txt),
      onQuestionChange: (q, num, total, isBoss) => ui?.setQuestion(q, num, total, isBoss),
      onHudUpdate: (hud) => ui?.updateHud(hud),
      onFeedback: (fb) => ui?.showFeedback(fb),
      onAnswerPhase: (phase) => ui?.setAnswerPhase(phase),
      onFloatingText: (text, color) => ui?.showFloatingText(text, color),
      onResult: (res) => {
        ui?.showResult(res);
        // 护眼节律：局间才提示，绝不打断对局
        if (breakDue) ui?.showBreakTip();
      },
    },
  });

  // 累计游玩时长只在「骑行中」计（暂停/结算页不计入）
  let playAccum = 0;
  let breakDue = false;

  ui = new UIController({
    store,
    sound,
    world3d,
    onStartWorld: (worldCfg, opts = {}) => {
      ui.showScreen('hud');
      ui.showRideTip(Boolean(opts.pk));
      ui.hideBreakTip();
      breakDue = false;
      playAccum = 0;
      document.getElementById('feedback-banner').classList.add('hidden');
      engine.startWorld(worldCfg, opts);
    },
    onLanePick: (laneIdx) => engine.setLane(laneIdx, true),
    onReplayAudio: () => engine.replayAudio(),
    onPause: () => engine.pause(),
    onResume: () => engine.resume(),
    onRestart: () => {
      if (engine.worldCfg) {
        ui.showScreen('hud');
        ui.hideBreakTip();
        // 重开上一局：PK 局必须保留 100 题与机器人，不能退回普通 15 题
        engine.restart();
      }
    },
    onUseItem: () => engine.useItem(),
    onQuitToMap: () => engine.stop(),
  });

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (ui.currentScreen !== 'hud') return;
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') {
      engine.moveLane(-1);
      e.preventDefault();
    } else if (k === 'arrowright' || k === 'd') {
      engine.moveLane(1);
      e.preventDefault();
    } else if (k === ' ' || k === 'arrowup' || k === 'w' || k === 'enter') {
      // 空格 / 上 / 回车都等于「跳」—— 跳跃就是提交，没有单独的确认键。
      // 骑行途中跳不起来（engine.jump 只在停在栏前生效），所以乱按也不会跳过题目。
      engine.jump();
      e.preventDefault();
    } else if (k === '1' || k === '2' || k === '3' || k === '4') {
      engine.setLane(Number(k) - 1, true);
      e.preventDefault();
    } else if (k === 'x' || k === 'e') {
      // PK 道具：X / E 都能用；普通局没有道具，调用是空操作
      engine.useItem();
      e.preventDefault();
    } else if (k === 'arrowdown' || k === 's') {
      e.preventDefault();
    } else if (k === 'r') {
      engine.replayAudio();
      e.preventDefault();
    } else if (k === 'escape' || k === 'p') {
      if (engine.state === 'riding') {
        engine.pause();
        ui.showPause();
      } else if (engine.state === 'paused') {
        document.getElementById('pause-overlay').classList.add('hidden');
        engine.resume();
      }
      e.preventDefault();
    }
  });

  // Direct 3D Track Pointer Controls (Click/Tap lane, tap again to Dash, Drag to steer/jump!)
  //
  // 竖屏时画面整体旋转了 90°，所以屏幕坐标要先换算回「逻辑横屏坐标」，
  // 否则点左边会被判成点下边。
  function toLogical(clientX, clientY) {
    const { w, h, portrait } = viewport();
    if (!portrait) return { x: clientX, y: clientY };
    // 画面顺时针转了 90°：布局 +x 落在屏幕「向下」方向
    // 屏幕 (cx, cy) → 逻辑 (cy, 视口宽 - cx)
    return { x: clientY, y: window.innerWidth - clientX };
  }

  let ptrStartX = null;
  let ptrStartY = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (ui.currentScreen !== 'hud' || e.button === 2) return;
    const p0 = toLogical(e.clientX, e.clientY);
    ptrStartX = p0.x;
    ptrStartY = p0.y;
  });

  canvas.addEventListener('pointerup', (e) => {
    if (ptrStartX === null || ui.currentScreen !== 'hud') return;
    const p1 = toLogical(e.clientX, e.clientY);
    const dx = p1.x - ptrStartX;
    const dy = p1.y - ptrStartY;
    ptrStartX = null;
    ptrStartY = null;

    const { w } = viewport();

    if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      engine.moveLane(dx > 0 ? 1 : -1);
    } else if (dy < -32 && Math.abs(dy) > Math.abs(dx) * 1.15) {
      // 上滑 = 跳过这道栏（跳跃即作答）
      engine.jump();
    } else if (Math.hypot(dx, dy) < 22) {
      // 点某条道 = 站过去；点自己已站的道 = 直接跳过去
      // （触屏上没有键盘，所以「再点一次」就是「我选这条，跳！」）
      const ratio = p1.x / w;
      const laneIdx = Math.max(0, Math.min(LANE_COUNT - 1, Math.floor(ratio * LANE_COUNT)));
      engine.setLane(laneIdx, true);
    }
  });

  // 路牌上的释义是用 canvas 画出来再贴到 3D 上的，字体必须已经在内存里，
  // 否则第一次出题会画成系统黑体，之后再也不会重画（贴图只生成一次）。
  document.fonts?.load?.('40px "ZCOOL KuaiLe"').catch(() => {});

  // Main animation loop
  let prev = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    // 下限同样是必需的：rAF 的 now 与 performance.now() 不保证同一时间基准
    // （无头 Chrome 实测首帧 raf=2885ms 而 perf=25519ms），首帧会算出 -22.6s。
    // 负 dt 喂进 damp() 的 1-exp(-λ·dt) 会直接炸到 1e14，整条赛道歪出屏幕，
    // 而且要靠几千帧才衰减回来。
    const dt = Math.min(Math.max((now - prev) / 1000, 0), 0.05);
    prev = now;
    const time = now / 1000;

    // 护眼节律：只在真正骑行时累计时长（暂停 / 卡顿不计入）
    if (engine.state === 'riding') {
      playAccum += dt;
      if (playAccum >= 1) {
        playAccum -= 1;
        if (store.addPlayTime(1)) breakDue = true;
      }
    }

    engine.update(dt, time);
    world3d.render();
  }
  requestAnimationFrame(frame);

  // Debug hook for automated visual verification
  window.__sunnyRide = { store, world3d, engine, ui };
}

main();

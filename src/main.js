import { GameStore } from './data/store.js';
import { SoundManager } from './audio/sound.js';
import { World3D } from './world/world.js';
import { getRiderCfg } from './data/customization.js';
import { preloadRider } from './world/ember.js';
import { RideEngine } from './game/engine.js';
import { DuelMatch } from './game/duel.js';
import { DuelUI } from './ui/duelUi.js';
import { UIController } from './ui/ui.js';
import { viewport, syncLayoutFlags } from './ui/viewport.js';
import { LANE_COUNT } from './world/toon.js';

/**
 * 启动失败的兜底提示。
 *
 * THREE 建 WebGL 上下文失败时会直接抛错，整个 main() 就停在那里 ——
 * 页面只剩天空蓝背景、0/0 的空数字和点不动的按钮，看起来像「游戏坏了」，
 * 用户根本不知道要去开硬件加速。把原因写进启动占位里。
 */
function showBootFailure(err) {
  const box = document.getElementById('boot-status');
  const retry = document.getElementById('boot-retry');
  if (retry) {
    retry.classList.add('is-shown');
    retry.onclick = () => location.reload();
  }
  const msg = String((err && err.message) || err || '');
  console.error('[boot]', err);
  if (!box) return;
  box.classList.add('is-error');
  const title = box.querySelector('.boot-status-title');
  const detail = box.querySelector('.boot-status-detail');
  const isWebgl = /webgl/i.test(msg);
  if (title) {
    title.textContent = isWebgl ? '这台浏览器无法创建 3D 画面' : '游戏启动失败';
  }
  if (detail) {
    detail.textContent = isWebgl
      ? '游戏需要 WebGL2。请在浏览器设置里打开「使用图形加速」（Chrome：设置 → 系统 → 使用图形加速），完全退出并重开浏览器后再刷新本页。仍然不行时更新显卡驱动，或换用较新的 Chrome / Edge / Safari。'
      : `启动时出错：${msg || '未知错误'}。刷新页面可以再试一次。`;
  }
}

// 按实际完成的启动步骤更新。让浏览器在同步构建场景、编译着色器前先绘制进度。
const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

function progress(value, label) {
  const box = document.getElementById('boot-status');
  box.style.setProperty('--progress', value + '%');
  box.querySelector('.boot-track').setAttribute('aria-valuenow', value);
  box.querySelector('#boot-percent').textContent = value + '%';
  box.querySelector('.boot-track').setAttribute('aria-valuetext', value + '% ' + label);
}

async function main() {
  // 逻辑视口标记（紧凑布局 / 旋转适配都依赖它）
  syncLayoutFlags();
  window.addEventListener('resize', syncLayoutFlags);
  window.addEventListener('orientationchange', () => setTimeout(syncLayoutFlags, 120));

  const canvas = document.getElementById('game-canvas');
  const store = new GameStore();
  progress(12, '正在加载骑手模型…');
  const slow = setTimeout(() => {
    const box = document.getElementById('boot-status');
    if (box && !box.classList.contains('is-error')) {
      box.querySelector('.boot-track').setAttribute('aria-valuetext', '准备时间较长，请稍候…');
      const retry = document.getElementById('boot-retry');
      retry.classList.add('is-shown');
      retry.onclick = () => location.reload();
    }
  }, 12000);
  const fonts = Promise.allSettled([
    document.fonts.load('800 40px "Baloo 2"'),
    document.fonts.load('40px "ZCOOL KuaiLe"', '单词'),
  ]);
  await paint();
  // 未传试骑参数时尊重存档。明星模型离线时保留同角色的内置造型。
  const requestedId = new URLSearchParams(location.search).get('rider');
  const trial = getRiderCfg(requestedId);
  const rider = trial.id === requestedId && trial.model ? trial : getRiderCfg(store.equipped.rider);
  if (rider.model) {
    let ready = await preloadRider(rider.id);
    if (!ready && navigator.onLine) {
      progress(20, '正在重新加载骑手模型…');
      ready = await preloadRider(rider.id);
    }
    const activeId = ready || rider.model === 'star' ? rider.id : getRiderCfg(null).id;
    if (activeId !== store.equipped.rider) store.previewRider = activeId;
  }
  progress(45, '正在搭建赛道和风景…');
  await paint();
  const sound = new SoundManager(store.soundOn, store.volumes);
  let world3d;
  try {
    world3d = new World3D(canvas, store.equipped);
  } catch (err) {
    // 浏览器关了硬件加速 / 显卡在黑名单里：这里没法继续，先告诉用户为什么
    showBootFailure(err);
    return;
  }

  progress(70, '正在准备复习界面…');
  await paint();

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
      onUltimate: (fx, isBoss) => ui?.onUltimate(fx, isBoss),
      onResult: (res) => {
        ui?.showResult(res);
        // 护眼节律：局间才提示，绝不打断对局
        if (breakDue) ui?.showBreakTip();
      },
    },
  });

  // ── 双人对战（懒初始化）──
  //
  // 两套完整的 3D 世界（各占半屏）+ 两个 RideEngine。只在第一次进入对战
  // 时创建：开局就建会多出两个 WebGL 上下文和一整套场景，拖慢首页。
  const duelCanvases = [
    document.getElementById('duel-canvas-1'),
    document.getElementById('duel-canvas-2'),
  ];
  const halfSize = () => {
    const { w, h } = viewport();
    return { w: Math.max(1, Math.floor(w / 2)), h };
  };

  let duelWorlds = null;
  let duelUi = null;
  let duel = null;

  function ensureDuel() {
    if (duel) return duel;
    duelWorlds = duelCanvases.map((c) => new World3D(c, store.equipped, {
      sizeFn: halfSize,
      splitView: true,
    }));
    duelUi = new DuelUI();
    duel = new DuelMatch({
      store,
      sound,
      worlds: duelWorlds,
      hud: duelUi,
      onFinish: (result) => {
        ui.showDuelResult(result);
        if (breakDue) ui.showBreakTip();
      },
    });
    return duel;
  }

  /** 进入对战：切屏、显示双画布、重置两侧世界 */
  function enterDuel(worldCfg, opts = {}) {
    ensureDuel();
    document.body.classList.add('is-duel');
    document.getElementById('duel-stage')?.classList.remove('hidden');
    ui.showScreen('duel');
    duelWorlds.forEach((w) => w.setEquipped(store.equipped));
    duel.start(worldCfg, opts);
  }

  function exitDuel() {
    duel?.stop();
    document.body.classList.remove('is-duel');
    document.getElementById('duel-stage')?.classList.add('hidden');
  }

  // 累计游玩时长只在「骑行中」计（暂停/结算页不计入）
  let playAccum = 0;
  let breakDue = false;

  ui = new UIController({
    store,
    sound,
    world3d,
    onStartWorld: (worldCfg, opts = {}) => {
      ui.hideBreakTip();
      breakDue = false;
      playAccum = 0;
      document.getElementById('feedback-banner').classList.add('hidden');

      if (opts.duel) {
        enterDuel(worldCfg, opts);
        return;
      }

      // 单人局：从对战里退出（如果刚才是对战），回到单人 3D 舞台
      if (duel?.active) exitDuel();
      ui.showScreen('hud');
      // 挑战模式的规则要在开局就说清楚：100 题、三条命、答错扣命、路上捡生命
      ui.showRideTip(opts.endless
        ? '挑战模式：100 题 · 初始 3 条命 · 答错扣 1 条 · 路上捡到心 +1 条 · ← → 换道 · 空格/上滑跳过 · R 重听'
        : undefined);
      engine.startWorld(worldCfg, opts);
    },
    onLanePick: (laneIdx) => engine.setLane(laneIdx, true),
    onReplayAudio: () => engine.replayAudio(),
    onPause: () => {
      if (duel?.active) {
        duel.pause();
        return;
      }
      engine.pause();
    },
    onResume: () => {
      if (duel?.active) {
        duel.resume();
        return;
      }
      engine.resume();
    },
    onRestart: () => {
      if (duel?.active) {
        ui.showScreen('duel');
        ui.hideBreakTip();
        duel.restart();
        return;
      }
      if (engine.worldCfg) {
        ui.showScreen('hud');
        ui.hideBreakTip();
        engine.restart();
      }
    },
    onQuitToMap: () => {
      if (duel?.active) exitDuel();
      engine.stop();
    },
  });

  // ── 键盘 ──
  //
  // 单人局：← → / A D 换道，空格/↑/W/回车跳。
  // 对战局：玩家 1 用字母区左半边的 A / D + W 或空格，玩家 2 用右侧小键盘的
  // 4 / 6 + 8（方向键 / 回车也兼容）—— 两套键位互不重叠，一台键盘两人各按一半。
  // 开局前先停在键位说明卡上，按键或点按钮才进倒数。
  const duelEngine = (side) => duel?.engines?.[side] || null;

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();

    if (ui.currentScreen === 'duel') {
      if (!duel) return;

      // 键位说明卡：空格 / 回车开局，Esc 直接退出（这时还没发车，不需要暂停）
      if (duel.state === 'ready') {
        if (k === ' ' || k === 'enter') duel.begin();
        else if (k === 'escape') {
          exitDuel();
          ui.showScreen('home');
        }
        e.preventDefault();
        return;
      }

      if (k === 'escape' || k === 'p') {
        if (duel.state === 'paused') {
          document.getElementById('pause-overlay').classList.add('hidden');
          duel.resume();
        } else if (duel.state === 'racing' || duel.state === 'countdown') {
          duel.pause();
          ui.showPause({ duel: true });
        }
        e.preventDefault();
        return;
      }

      // 玩家 1：A / D 换道，W 或空格跳，S 使用道具
      const p1 = duelEngine(0);
      const p2 = duelEngine(1);
      if (k === 'a') { p1?.moveLane(-1); e.preventDefault(); return; }
      if (k === 'd') { p1?.moveLane(1); e.preventDefault(); return; }
      if (k === 'w' || k === ' ') { p1?.jump(); e.preventDefault(); return; }
      if (k === 's' && !e.repeat) { duel.useItem(0); e.preventDefault(); return; }

      // 玩家 2：小键盘 4 / 6 换道，8 跳。
      // NumLock 开着时 key 是 "4"/"6"/"8"，关着时是方向键，但 e.code 始终是
      // Numpad4 / Numpad6 / Numpad8 —— 所以按 e.code 判断，两种状态都认。
      // 方向键 / 回车仍然可用：笔记本没有小键盘时总得有个替代。
      if (e.code === 'Numpad4') { p2?.moveLane(-1); e.preventDefault(); return; }
      if (e.code === 'Numpad6') { p2?.moveLane(1); e.preventDefault(); return; }
      if (e.code === 'Numpad8') { p2?.jump(); e.preventDefault(); return; }
      if (e.code === 'Numpad5' && !e.repeat) { duel.useItem(1); e.preventDefault(); return; }

      if (k === 'arrowleft') { p2?.moveLane(-1); e.preventDefault(); return; }
      if (k === 'arrowright') { p2?.moveLane(1); e.preventDefault(); return; }
      if (k === 'arrowup' || k === 'enter') { p2?.jump(); e.preventDefault(); return; }
      if (k === 'arrowdown' && !e.repeat) { duel.useItem(1); e.preventDefault(); return; }
      return;
    }

    if (ui.currentScreen !== 'hud') return;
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
    const { portrait } = viewport();
    if (!portrait) return { x: clientX, y: clientY };
    // 画面顺时针转了 90°：布局 +x 落在屏幕「向下」方向
    // 屏幕 (cx, cy) → 逻辑 (cy, 视口宽 - cx)
    return { x: clientY, y: window.innerWidth - clientX };
  }

  /**
   * 单人局触屏：拖动换道 / 上滑跳过 / 点某条道。
   * 对战局每个画布只覆盖自己那一半，所以按逻辑横坐标的一半算车道。
   */
  function bindPointer(target, duelSide = null) {
    let startX = null;
    let startY = null;

    target.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      if (ui.currentScreen !== 'hud' && ui.currentScreen !== 'duel') return;
      const p0 = toLogical(e.clientX, e.clientY);
      startX = p0.x;
      startY = p0.y;
    });

    target.addEventListener('pointerup', (e) => {
      if (startX === null) return;
      if (ui.currentScreen !== 'hud' && ui.currentScreen !== 'duel') {
        startX = null;
        return;
      }
      const p1 = toLogical(e.clientX, e.clientY);
      const dx = p1.x - startX;
      const dy = p1.y - startY;
      startX = null;
      startY = null;

      const eng = duelSide == null ? engine : duelEngine(duelSide);
      if (!eng) return;

      if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        eng.moveLane(dx > 0 ? 1 : -1);
      } else if (dy < -32 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        // 上滑 = 跳过这道栏（跳跃即作答）
        eng.jump();
      } else if (Math.hypot(dx, dy) < 22) {
        // 点某条道 = 站过去；点自己已站的道 = 直接跳过去。
        // 对战局用逻辑横坐标：每半屏是 [0, W/2] 或 [W/2, W]，
        // 不能用 getBoundingClientRect —— 竖屏下画布被旋转过，物理宽高是反的。
        const { w } = viewport();
        const half = Math.max(1, w / 2);
        const ratio = duelSide == null
          ? p1.x / w
          : duelSide === 0
            ? p1.x / half
            : (p1.x - half) / half;
        const laneIdx = Math.max(0, Math.min(LANE_COUNT - 1, Math.floor(ratio * LANE_COUNT)));
        eng.setLane(laneIdx, true);
      }
    });
  }

  bindPointer(canvas);
  bindPointer(duelCanvases[0], 0);
  bindPointer(duelCanvases[1], 1);
  document.querySelectorAll('.duel-item').forEach((button, side) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      duel?.useItem(side);
    });
  });

  // 对战里的暂停键（中线上的小按钮）
  document.getElementById('btn-duel-pause')?.addEventListener('click', () => {
    if (!duel) return;
    sound.playClick();
    if (duel.state === 'paused') {
      document.getElementById('pause-overlay').classList.add('hidden');
      duel.resume();
      return;
    }
    if (duel.pause()) ui.showPause({ duel: true });
  });

  // 键位说明卡上的「开始对决」
  document.getElementById('btn-duel-start')?.addEventListener('click', () => {
    if (!duel) return;
    sound.playClick();
    duel.begin();
  });

  progress(85, '正在准备文字和路牌…');
  // 网络慢时仍可用系统字体启动。
  await Promise.race([fonts, new Promise(resolve => setTimeout(resolve, 2500))]);
  await paint();
  progress(92, '正在绘制首页…');
  await paint();
  engine.update(0, performance.now() / 1000);
  world3d.render();
  await paint();
  clearTimeout(slow);
  progress(100, '准备好了！');
  await new Promise(resolve => setTimeout(resolve, 220));
  const boot = document.getElementById('boot-status');
  boot.classList.add('is-ready');
  document.getElementById('ui-root').inert = false;
  setTimeout(() => {
    document.getElementById('boot-scenery').remove();
    boot.remove();
  }, 260);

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

    if (duel?.active) {
      // 对战：两侧世界与题目都由 DuelMatch 驱动，护眼时长按「比赛进行中」累计
      if (duel.state === 'racing') {
        playAccum += dt;
        if (playAccum >= 1) {
          playAccum -= 1;
          if (store.addPlayTime(1)) breakDue = true;
        }
      }
      duel.update(dt, time);
      return;
    }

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
  window.__sunnyRide = { store, world3d, engine, ui, get duel() { return duel; } };


}

main().catch(showBootFailure);

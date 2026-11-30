import { GameStore } from './data/store.js';
import { SoundManager } from './audio/sound.js';
import { World3D } from './world/world.js';
import { RideEngine } from './game/engine.js';
import { UIController } from './ui/ui.js';

// 本游戏仅支持横屏：能锁就锁，锁不了就靠 CSS 竖屏遮罩提示
function tryLockLandscape() {
  const so = screen.orientation;
  if (so?.lock) {
    so.lock('landscape').catch(() => {
      // 多数浏览器要求在用户手势中调用；失败时由遮罩兜底
    });
  }
}

function main() {
  // 首次交互时尝试锁定横屏（浏览器要求用户手势）
  const lockOnce = () => {
    tryLockLandscape();
    window.removeEventListener('pointerdown', lockOnce);
    window.removeEventListener('keydown', lockOnce);
  };
  window.addEventListener('pointerdown', lockOnce, { once: false });
  window.addEventListener('keydown', lockOnce, { once: false });

  const canvas = document.getElementById('game-canvas');
  const store = new GameStore();
  const sound = new SoundManager(store.soundOn);
  const world3d = new World3D(canvas, store.equipped);

  let ui = null;

  const engine = new RideEngine({
    world3d,
    store,
    sound,
    callbacks: {
      onCountdown: (txt) => ui?.showCountdown(txt),
      onQuestionChange: (q, num, total, isBoss) => ui?.setQuestion(q, num, total, isBoss),
      onBalloonDashUpdate: (dash) => ui?.updateBalloonDash(dash),
      onLaneChange: (lane) => ui?.highlightLaneBtn(lane),
      onHudUpdate: (hud) => ui?.updateHud(hud),
      onFeedback: (fb) => ui?.showFeedback(fb),
      onFloatingText: (text, color) => ui?.showFloatingText(text, color),
      onResult: (res) => ui?.showResult(res),
    },
  });

  ui = new UIController({
    store,
    sound,
    world3d,
    onStartWorld: (worldCfg) => {
      ui.showScreen('hud');
      ui.showRideTip();
      document.getElementById('feedback-banner').classList.add('hidden');
      engine.startWorld(worldCfg);
    },
    onLanePick: (laneIdx) => engine.setLane(laneIdx, true),
    onDash: () => engine.dashToGate(),
    onJump: () => engine.jump(),
    onUseItem: () => engine.useActiveItem(),
    onReplayAudio: () => engine.replayAudio(),
    onPause: () => engine.pause(),
    onResume: () => engine.resume(),
    onRestart: () => {
      if (engine.worldCfg) {
        ui.showScreen('hud');
        engine.startWorld(engine.worldCfg);
      }
    },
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
    } else if (k === ' ' || k === 'arrowup' || k === 'w') {
      engine.jump();
      e.preventDefault();
    } else if (k === '1' || k === '2' || k === '3' || k === '4') {
      engine.setLane(Number(k) - 1, true);
      e.preventDefault();
    } else if (k === 'enter' || k === 'arrowdown' || k === 's') {
      engine.dashToGate();
      e.preventDefault();
    } else if (k === 'e' || k === 'q' || k === 'shift') {
      engine.useActiveItem();
      e.preventDefault();
    } else if (k === 'r') {
      engine.replayAudio();
      e.preventDefault();
    } else if (k === 'escape' || k === 'p') {
      if (engine.state === 'riding') {
        engine.pause();
        document.getElementById('pause-overlay').classList.remove('hidden');
      } else if (engine.state === 'paused') {
        document.getElementById('pause-overlay').classList.add('hidden');
        engine.resume();
      }
      e.preventDefault();
    }
  });

  // Direct 3D Track Pointer Controls (Click/Tap left/mid/right lane, tap current lane to Dash, Drag to steer/jump!)
  let ptrStartX = null;
  let ptrStartY = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (ui.currentScreen !== 'hud' || e.button === 2) return;
    ptrStartX = e.clientX;
    ptrStartY = e.clientY;
  });

  canvas.addEventListener('pointerup', (e) => {
    if (ptrStartX === null || ui.currentScreen !== 'hud') return;
    const dx = e.clientX - ptrStartX;
    const dy = e.clientY - ptrStartY;
    ptrStartX = null;
    ptrStartY = null;

    if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      engine.moveLane(dx > 0 ? 1 : -1);
    } else if (dy < -32 && Math.abs(dy) > Math.abs(dx) * 1.15) {
      engine.jump();
    } else if (Math.hypot(dx, dy) < 22) {
      // Direct tap/click on 3D lane! Tap same lane again -> Quick Dash!
      // 屏幕横向均分 4 段，对应 4 条车道
      const ratio = e.clientX / window.innerWidth;
      const laneIdx = Math.max(0, Math.min(3, Math.floor(ratio * 4)));
      engine.setLane(laneIdx, true);
    }
  });

  // Right-click anywhere on canvas to trigger active powerup
  canvas.addEventListener('contextmenu', (e) => {
    if (ui.currentScreen === 'hud') {
      e.preventDefault();
      engine.useActiveItem();
    }
  });

  // Main animation loop
  let prev = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - prev) / 1000, 0.05);
    prev = now;
    const time = now / 1000;

    engine.update(dt, time);
    world3d.render();
  }
  requestAnimationFrame(frame);

  // Debug hook for automated visual verification
  window.__sunnyRide = { store, world3d, engine, ui };
}

main();

// 双人对战（同屏分屏）
//
// ── 玩法 ──
//
// 一台设备、左右两块屏幕，两个人各控自己那一半：
//   · 题目完全相同，但两人的出题顺序不同 —— 看到对手的题板也抄不到答案；
//   · 谁先答完自己那一份，谁就赢（「计时完成早的胜利」）；
//   · 先冲线的一刻比赛立即结束，另一侧冻结在当前进度。
//
// ── 结构 ──
//
// 每个玩家是一个完整的 RideEngine + World3D：自己的骑手、自己的题板、
// 自己的进度与时钟。这里只做「同一套题、不同顺序」和「先完成者胜」的裁判，
// 不碰任何渲染细节 —— 两侧世界由 main.js 的两个画布分别承载。
//
// 音效：两侧共用一个 SoundManager（短促的换道/答对声同时响没问题），
// 但自动朗读被关掉（两道题同时念两个词只会互相干扰），
// BGM 也只由本模块起停一次，引擎侧用 noBgm 关掉自己的那一份。

import { RideEngine } from './engine.js';
import { generateRoundQuestions } from '../data/questions.js';

// 一局每人多少题：30 题让 PK 更像一场完整竞速，仍控制在孩子能坚持的长度内。
export const DUEL_QUESTIONS = 30;

// ── PK 道具 ──
//
// 答对（首次命中）给宠物蓄一枚冰环，蓄满获得一个可主动使用的冰冻道具。
// 赛道上每隔几题还会出现道具箱，可捡到路障或炸弹。每侧只持有一个道具，
// 避免操作变成背包管理；道具只干扰对手，不写入单人星星经济。
export const FREEZE_CHARGE_NEED = 4;
export const FREEZE_SECONDS = 2;
export const ITEM_TYPES = Object.freeze({ freeze: 'freeze', roadblock: 'roadblock', bomb: 'bomb' });
const FREEZE_FLIGHT = 0.62;
const ITEM_THROW_FLIGHT = 0.48;

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sameOrder(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.wordItem?.id !== b[i]?.wordItem?.id) return false;
  }
  return true;
}

/**
 * 同一套题、两种顺序。绝大多数情况下两次洗牌就不同；万一撞上，
 * 把第二份整体左移一位，保证「顺序不同」这条规则永远成立。
 */
function twoOrders(base) {
  const a = shuffle(base);
  let b = shuffle(base);
  for (let i = 0; i < 8 && sameOrder(a, b); i++) b = shuffle(base);
  if (sameOrder(a, b) && b.length > 1) b = [...b.slice(1), b[0]];
  return [a, b];
}

export class DuelMatch {
  /**
   * @param {object} opts
   * @param {object} opts.store
   * @param {object} opts.sound        共享的 SoundManager
   * @param {Array}  opts.worlds       [World3D, World3D]，左右两侧
   * @param {object} opts.hud          DuelUI：每侧的题卡 / 进度 / 计时
   * @param {(result:object)=>void} [opts.onFinish] 比赛结束（两侧冻结后）回调
   */
  constructor({ store, sound, worlds, hud, onFinish }) {
    this.store = store;
    this.sound = sound;
    this.worlds = worlds;
    this.hud = hud;
    this.onFinish = onFinish;

    this.engines = [];
    this.worldCfg = null;
    this.count = DUEL_QUESTIONS;
    // 'idle' | 'ready'（键位说明卡）| 'countdown' | 'racing' | 'paused' | 'over' | 'done'
    this.state = 'idle';
    this.countdownTimer = 0;
    this.countdownNum = 0;
    this.results = [null, null];
    this.result = null;
    this.endTimer = 0;
    // 每人的宠物充能（0..FREEZE_CHARGE_NEED）：满格转成可主动使用的冰冻道具
    this.charge = [0, 0];
    // 每侧只持有一个道具：freeze / roadblock / bomb
    this.items = [null, null];
    // 飞行中的冰环：{ from, to, t } —— t 从 0 飞到 1 就命中
    this.projectiles = [];
    // 路障 / 炸弹先飞出，再在对手世界落地，避免「按键后凭空出现」
    this.itemThrows = [];
  }

  get active() {
    return this.state !== 'idle';
  }

  /** 开始（或重开）一局：同一套题，两边各自打乱 */
  start(worldCfg, opts = {}) {
    this.stop();
    this.worldCfg = worldCfg;
    this.count = Math.max(4, Math.floor(opts.count) || DUEL_QUESTIONS);

    // 题目只生成一次：两侧拿到的是同一批题（选项顺序也一致），
    // 只有出场次序不同 —— 这是「题目相同、顺序不同」的字面要求。
    // 难度用 'duel' 这一条独立的档位，不和单人对局混用。
    //
    // 题型强制成 word_zh（看词识义）：分屏时两侧不自动朗读，
    // 听音题会变成「看得见题目却听不到词」，对两个人都不公平；
    // 拼写题在双人同屏下也只是一堆字母，不如统一成一眼可读的释义题。
    const base = generateRoundQuestions(
      this.store.currentBank.words,
      this.store,
      this.count,
      { forceMode: 'word_zh', difficulty: this.store.getDifficulty?.('duel') ?? 0.4 },
    );
    const orders = twoOrders(base);
    this.orders = orders;
    // 实际题数以生成结果为准：词库不足时可能凑不满 count
    this.count = orders[0]?.length || 0;

    // 倒计时：先把两侧世界切到骑行视角、静止展示赛道，再同时开跑。
    this.worlds.forEach((w) => {
      w.setWorldTheme(worldCfg);
      w.setMode('ride');
      w.clearEntities();
      w.resize();
    });

    this.engines = orders.map((questions, side) => new RideEngine({
      world3d: this.worlds[side],
      store: this.store,
      sound: this.sound,
      callbacks: this._callbacks(side),
    }));

    this.results = [null, null];
    this.result = null;
    this.endTimer = 0;
    this.charge = [0, 0];
    this.items = [null, null];
    this.projectiles = [];
    this.itemThrows = [];
    this.countdownTimer = 0;
    this.countdownNum = 0;
    this.state = 'ready';
    this.hud.reset?.(this.count);
    // 双方冰环充能从 0 开始：第一发必须靠答对攒出来，不能白送
    this.hud.setFreezeCharge?.(0, 0, FREEZE_CHARGE_NEED);
    this.hud.setFreezeCharge?.(1, 0, FREEZE_CHARGE_NEED);

    // 从首页进来先停在这张键位说明卡上（不发车、不倒数、不放 BGM），
    // 两人看清各自那半边键盘后点「开始对决」，才进 3-2-1。
    // 重开一局（暂停里点重新开始）已经知道键位，opts.ready === false 直接倒数。
    if (opts.ready === false) this.begin();
    else this.hud.showReady?.();
  }

  /** 键位说明卡上的「开始对决」：收起说明并进 3-2-1 倒数 */
  begin() {
    if (this.state !== 'ready') return false;
    this.state = 'countdown';
    // 3 秒倒数：3.0 让「3」完整显示 1 秒（ceil(3.0)=3），再 2、1、GO!
    this.countdownTimer = 3.0;
    this.countdownNum = 4;
    this.hud.hideReady?.();
    this.hud.showCountdown?.('3');
    this.sound.startBgm(false);
    return true;
  }

  _callbacks(side) {
    return {
      onCountdown: (txt) => {
        // 只有左侧驱动那一个共享倒计时；两侧引擎在 autoStart 下本来不倒数。
        if (side === 0) this.hud.showCountdown?.(txt);
      },
      onQuestionChange: (q, num, total, isBoss) => this.hud.setQuestion(side, q, num, total, isBoss),
      onHudUpdate: (hud) => {
        this.hud.updateHud(side, hud);
        // 冰霜层 / 倒计时由引擎的 hud.frozen 驱动：引擎说冻几秒，屏幕就显示几秒，
        // 不需要 UI 自己再跑一个计时器（两边各算一份迟早对不上）。
        this.hud.setFrozen?.(side, hud.frozen || 0, hud.frozenTotal || 0);
      },
      onFeedback: (fb) => this.hud.showFeedback(side, fb),
      onAnswerPhase: (phase) => this.hud.setAnswerPhase(side, phase),
      onFloatingText: (text, color) => this.hud.showFloating(side, text, color),
      onLaneChange: () => {},
      onItemBox: (lane, position) => this._pickupItem(side, lane, position),
      // 首次答对 = 宠物蓄一枚冰环；蓄满后由玩家主动发射
      onPerfect: () => this._chargeFreeze(side),
      onResult: (res) => this._onEngineResult(side, res),
    };
  }

  /** 答对蓄能：蓄满后转成一个可主动使用的冰冻道具。 */
  _chargeFreeze(side) {
    if (this.state !== 'racing') return;
    this.charge[side] = Math.min(FREEZE_CHARGE_NEED, this.charge[side] + 1);
    this._promoteFreeze(side);
    this.hud.setFreezeCharge?.(side, this.charge[side], FREEZE_CHARGE_NEED);
  }

  _promoteFreeze(side) {
    if (this.charge[side] < FREEZE_CHARGE_NEED || this.items[side]) return false;
    this.charge[side] = 0;
    this.items[side] = ITEM_TYPES.freeze;
    this.hud.setFreezeCharge?.(side, 0, FREEZE_CHARGE_NEED);
    this.hud.setItem?.(side, ITEM_TYPES.freeze);
    this.hud.showFloating?.(side, '获得冰冻道具 · 按键使用', '#0d7fa3');
    return true;
  }

  _canAttack(side) {
    const target = 1 - side;
    const victim = this.engines[target];
    if (!victim || this.results[target] || victim.qIndex >= victim.questions.length) return false;
    return true;
  }

  _pickupItem(side, lane, position) {
    if (this.state !== 'racing') return false;
    if (this.items[side]) {
      this.hud.showFloating?.(side, '道具槽已满', '#5b6b82');
      return false;
    }
    const item = Math.random() < 0.5 ? ITEM_TYPES.roadblock : ITEM_TYPES.bomb;
    this.items[side] = item;
    this.sound.playItemPickup?.();
    const x = position?.x ?? 0;
    const y = position?.y ?? 1.1;
    const z = position?.z ?? -0.4;
    this.worlds[side]?.vfx?.burst?.(x, y, z, 22, [0x7b5cff, 0x38b6ff, 0xffffff], {
      up: 2.8, upSpread: 3.8, out: 4.6, size: 0.72, life: 0.62,
    });
    this.hud.setItem?.(side, item);
    this.hud.showFloating?.(side, item === ITEM_TYPES.roadblock ? '获得路障道具' : '获得炸弹道具', '#7b5cff');
    return true;
  }

  /** 由键盘或 HUD 按钮触发；成功使用后才消耗道具。 */
  useItem(side) {
    if (this.state !== 'racing' || !this.items[side] || !this._canAttack(side)) return false;
    const target = 1 - side;
    const item = this.items[side];
    const victim = this.engines[target];
    const lane = victim.lane;

    if (item === ITEM_TYPES.freeze) {
      if (victim.isFrozen || victim.phase === 'clearing' || this.projectiles.some((p) => p.from === side)) return false;
      this.items[side] = null;
      this.hud.clearItem?.(side);
      this.projectiles.push({ from: side, to: target, t: 0 });
      this.worlds[side]?.playPetCast?.();
      this.hud.launchFreezeRing?.(side, target);
      this.sound.playFreezeCast?.();
      this.hud.showFloating?.(side, '冰冻光圈已发射', '#0d7fa3');
    } else if (item === ITEM_TYPES.roadblock) {
      this.items[side] = null;
      this.hud.clearItem?.(side);
      this.worlds[side]?.playItemCast?.(item, lane);
      this.itemThrows.push({ from: side, to: target, item, lane, z: -28, t: 0 });
      this.sound.playRoadblock?.();
      this.hud.showFloating?.(side, '扔出路障！', '#ffb703');
      this.hud.showFloating?.(target, '路障飞来！', '#ff7b00');
    } else if (item === ITEM_TYPES.bomb) {
      this.items[side] = null;
      this.hud.clearItem?.(side);
      this.worlds[side]?.playItemCast?.(item, lane);
      this.itemThrows.push({ from: side, to: target, item, lane, z: -24, t: 0 });
      this.sound.playBombDrop?.();
      this.hud.showFloating?.(side, '扔出炸弹！', '#e11d48');
      this.hud.showFloating?.(target, '炸弹飞来！', '#e11d48');
    } else {
      return false;
    }

    this._promoteFreeze(side);
    return true;
  }

  _onEngineResult(side, res) {
    if (this.state !== 'racing' || this.results[side]) return;
    this.results[side] = { side, res };
  }

  update(dt, time) {
    if (this.state === 'ready') {
      // 键位说明卡还盖在上面：赛道静止展示，镜头已经是骑行视角，
      // 点开始的那一帧画面不会跳。
      for (const w of this.worlds) {
        w.update(dt, time, { targetLane: 1, speed: 0, fever: false });
      }
    } else if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const num = Math.ceil(this.countdownTimer);
      if (num !== this.countdownNum) {
        this.countdownNum = num;
        if (num >= 1) {
          this.sound.playCountdown(false);
          this.hud.showCountdown?.(String(num));
        } else {
          this.sound.playCountdown(true);
          this.hud.showCountdown?.('GO!');
        }
      }
      // 倒计时里赛道静止，但镜头已经在骑行视角，开跑瞬间不会跳一下。
      for (const w of this.worlds) {
        w.update(dt, time, { targetLane: 1, speed: 0, fever: false });
      }
      // GO! 要在屏幕上停约三分之一秒再收：和单人局一样在 -0.35 秒才真正开跑，
      // 否则「0」和「收掉遮罩」落在同一帧，孩子根本看不到 GO。
      if (this.countdownTimer <= -0.35) {
        this.state = 'racing';
        this.hud.showCountdown?.(null);
        this._startEngines();
      }
    } else if (this.state === 'racing') {
      for (const e of this.engines) e.update(dt, time);
      this._advanceProjectiles(dt);
      this._advanceItemThrows(dt);
      this._settle();
    } else if (this.state === 'over') {
      // 比赛已分胜负：两侧画面冻结，等「获胜」提示停一会儿再出结算。
      for (const e of this.engines) {
        e.world3d.update(dt, time, { targetLane: e.lane, speed: 0, fever: false });
      }
      this.endTimer -= dt;
      if (this.endTimer <= 0) {
        this.state = 'done';
        this.onFinish?.(this.result);
      }
    } else if (this.state === 'paused' || this.state === 'done') {
      // 静止画面：不推进题目，只保持渲染。
      // 倒计时阶段暂停时 engines 还没建，两侧世界直接按静止状态更新。
      if (this.engines.length) {
        for (const e of this.engines) {
          e.world3d.update(dt, time, { targetLane: e.lane, speed: 0, fever: false });
        }
      } else {
        for (const w of this.worlds) {
          w.update(dt, time, { targetLane: 1, speed: 0, fever: false });
        }
      }
    }

    for (const w of this.worlds) w.render();
  }

  _startEngines() {
    this.engines.forEach((engine, side) => {
      engine.startWorld(this.worldCfg, {
        questions: this.orders[side],
        count: this.orders[side].length,
        duel: true,
        silent: true,
        noBgm: true,
        autoStart: true,
        // 不传 dda：引擎自己按 store.getDifficulty('duel') 起步，
        // 和单人局同一套初始化逻辑，避免两处各写一份换算。
      });
      this.hud.setSideReady?.(side);
    });
  }

  _advanceItemThrows(dt) {
    if (!this.itemThrows.length) return;
    const keep = [];
    for (const shot of this.itemThrows) {
      shot.t += dt / ITEM_THROW_FLIGHT;
      if (shot.t < 1) {
        keep.push(shot);
        continue;
      }
      const targetWorld = this.worlds[shot.to];
      if (shot.item === ITEM_TYPES.roadblock) targetWorld?.extras?.spawnBarrier?.(shot.lane, shot.z);
      else targetWorld?.extras?.spawnBomb?.(shot.lane, shot.z);
      targetWorld?.vfx?.burst?.(0, 0.35, shot.z, 12,
        shot.item === ITEM_TYPES.bomb ? [0xff595e, 0xffc02a, 0x2b2d42] : [0xffc02a, 0xffeaa0, 0x2b2d42],
        { up: 1.6, upSpread: 2.2, out: 3.5, size: 0.5, life: 0.45 });
      this.hud.showFloating?.(shot.to, shot.item === ITEM_TYPES.bomb ? '炸弹已落地' : '路障已落地',
        shot.item === ITEM_TYPES.bomb ? '#e11d48' : '#ff7b00');
    }
    this.itemThrows = keep;
  }

  /**
   * 冰冻道具的光环飞行：t 走完 1 就命中对手（冻结 FREEZE_SECONDS 秒）。
   *
   * 命中判定放在飞行动画结束，而不是发射即判定 —— 对手看得见那圈冰过来，
   * 就不会觉得「莫名其妙被定住」。反过来，飞行途中对手冲线了，这一发作废。
   */
  _advanceProjectiles(dt) {
    if (!this.projectiles.length) return;
    const keep = [];
    for (const p of this.projectiles) {
      p.t += dt / FREEZE_FLIGHT;
      if (p.t < 1) {
        keep.push(p);
        continue;
      }
      const victim = this.engines[p.to];
      // 对手正处于「跨栏中」：这一帧不能按暂停（栏会从落地的骑手身上穿过去）。
      // 冰环停在他门前等一拍，落地那一刻再结算 —— 不吞掉这一发。
      if (victim && victim.phase === 'clearing') {
        p.t = 1;
        keep.push(p);
        continue;
      }
      if (victim && this.state === 'racing' && !this.results[p.to] && victim.freeze(FREEZE_SECONDS)) {
        this.hud.showFrozenHit?.(p.to);
        this.sound.playFreezeHit?.();
      }
      // 冰环落地（命中或作废）之后才把发射方的充能格清零。
      // 若他在这 0.6 秒里又答对一题，_chargeFreeze 已经写进新值，这里按真实值刷新。
      this.hud.setFreezeCharge?.(p.from, this.charge[p.from], FREEZE_CHARGE_NEED);
    }
    this.projectiles = keep;
  }

  _settle() {
    const done = this.results.filter(Boolean);
    if (!done.length || this.state !== 'racing') return;

    // 先冲线者胜；同一帧都冲线时按用时更短的一方胜。
    done.sort((a, b) => (a.res.timeMs || 0) - (b.res.timeMs || 0));
    const winner = done[0];
    const winnerSide = winner.side;
    const loserSide = 1 - winnerSide;

    // 输的一方立即冻结（先冲线的一刻比赛就结束了）
    this.engines[loserSide]?.pause();
    // 还在飞的那圈冰环也一并作废：比赛已经分胜负，别再往冻结的画面上砸东西
    this.projectiles = [];

    this.state = 'over';
    this.endTimer = 1.5;
    this.sound.stopBgm();
    this.sound.playWin();

    const players = [0, 1].map((side) => {
      const engine = this.engines[side];
      const fin = this.results[side];
      return {
        side,
        name: side === 0 ? '玩家 1' : '玩家 2',
        finished: Boolean(fin),
        // 未完赛者没有「完赛耗时」：给 null，结算行显示进度而不是一个
        // 和胜者一模一样的时钟（两人时钟本来就是同步的，看着像并列）。
        timeMs: fin ? fin.res.timeMs : null,
        correct: fin ? fin.res.correctCount : (engine?.correctCount || 0),
        total: engine?.questions.length || this.count,
        progress: Math.min(engine?.qIndex || 0, engine?.questions.length || this.count),
      };
    });

    // 自适应难度：用两人「已答题」的综合首次答对率调下一局。
    // 只算答过的题（输的一方可能中途冻结），避免把没答的题算成错。
    const answered = this.engines.reduce((n, e) => n + Math.max(0, Math.min(e.qIndex, e.questions.length)), 0);
    const correct = this.engines.reduce((n, e) => n + (e.correctCount || 0), 0);
    if (answered >= 4) {
      this.store.noteRoundAccuracy?.(correct / answered, 'duel');
    }

    this.result = {
      mode: 'duel',
      winner: winnerSide,
      count: this.count,
      players,
    };
    this.hud.showWinner?.(winnerSide);
  }

  pause() {
    if (this.state !== 'racing' && this.state !== 'countdown') return false;
    this._prevState = this.state;
    this.state = 'paused';
    this.engines.forEach((e) => e.pause());
    this.sound.stopBgm();
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = this._prevState || 'racing';
    this.engines.forEach((e) => e.resume());
    this.sound.startBgm(false);
    return true;
  }

  /** 重开：保留场景与题量，重新发题（顺序重新洗牌）；键位已经会了，跳过说明卡 */
  restart() {
    if (this.worldCfg) this.start(this.worldCfg, { count: this.count, ready: false });
  }

  stop() {
    for (const e of this.engines) e.stop();
    this.engines = [];
    this.projectiles = [];
    this.charge = [0, 0];
    this.items = [null, null];
    this.itemThrows = [];
    this.worlds.forEach((w) => w.clearEntities());
    this.state = 'idle';
    this.sound.stopBgm();
    this.hud.reset?.();
  }
}

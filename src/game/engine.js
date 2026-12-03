import { generateRoundQuestions, generateRoundQuestionsFromWords, buildQuestion, pickStudyWords } from '../data/questions.js';
import { LANE_X, LANE_COUNT } from '../world/toon.js';
import { PkRace, PK_ROUND_SIZE } from './pkRace.js';

const SPEED_MAP = {
  easy: 15.0,
  normal: 19.0,
  fast: 23.5,
};

const GATE_SPAWN_Z = -74;

// ── 停靠式答题 ──
//
// 玩法改成：路牌迎着玩家驶来 → 车停在牌前 → 换道选好 → 回车提交 → 才继续骑。
// 所以不再需要「边骑边挤出读题时间」那套减速逻辑（THINK_BASE / holdSlow 已删除）：
// 读题时间是玩家自己掌握的，引擎只需要一个明确的停靠点和超时兜底。
//
// 停靠线 -9.5：约在屏幕 60% 高度处，四块牌完整可见、又不被底部按钮压住。
//
// 矮屏（手机横屏，逻辑高 < 430）垂直视野小，同一块牌子在屏幕上反而更大，
// 骑手相对更"高"，中间那条道会被身体压住 20%。所以矮屏停得更远（-11.5），
// 让骑手在屏幕上缩下去，四块牌都在他头顶以上。
const GATE_STOP_Z = -9.5;
const GATE_STOP_Z_SHORT = -10.6;

function stopLine() {
  const vpH = typeof document !== 'undefined'
    ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--vp-h')) || 390)
    : 390;
  return vpH < 430 ? GATE_STOP_Z_SHORT : GATE_STOP_Z;
}

// 每题作答上限（秒）。超时按「当前所在车道」判定 —— 孩子手慢不该白丢分，
// 停在哪条道就当他选了哪条。连错时 DDA 会放宽这个上限（见 timeLimit）。
const TIME_LIMIT = 12;

// 判定后继续骑行多久再出下一题：留出看清正解/错选反馈的时间
const RIDE_OUT = 1.25;

// ── 跳跃跨栏作答 ──
//
// 作答方式改成「停在栏前 → 换到想选的那条道 → 向上跳过去」：
// 骑手跃起后，栏从脚下掠过，跨过的那一刻就等于提交了这条道。
// 于是没有提交按钮，也没有单独的「跳跃键」—— 跳跃本身就是作答。
//
// 起跳必须真的越过栏板顶，否则看起来是穿模而不是跨栏。
// 栏板在 world/entities.js 里，栏顶约 2.48（0.82 下横杆 + 1.66 栏板），
// 人体再加约 1.6 才算「人过去了」。抛物线的最高点 h = v²/(2g)，
// 这里 g = 30（rider.js），取 v = 12.4 得 h ≈ 2.56 —— 刚好高过栏顶。
// 起跳必须真的越过栏板顶，否则看起来是穿模而不是跨栏。
// 栏板在 world/entities.js 里，栏顶约 2.48（0.82 下横杆 + 1.66 栏板），
// 人体再加约 1.6 才算「人过去了」。抛物线的最高点 h = v²/(2g)，
// 这里 g = 30（rider.js），取 v = 12.4 得 h ≈ 2.56 —— 刚好高过栏顶。
const GATE_CLEAR_POWER = 12.4;

// 选错道时的起跳力度：跳得起来、但**跳不过栏**。
//
// 这是「撞栏」这件事的视觉来源。以前不论对错都用满力跳，人实实在在从栏上
// 越过去了，只是事后飘一句「撞上了」—— 画面和判定互相打脸，孩子当然读成
// 「我跳过去了，为什么说错」。现在错的这条道跳不过去：起跳后被栏板挡住，
// 与判定同时发生，因果当场就能看见。
// h = v²/(2g)，v = 6.4 → h ≈ 0.68，拦在下横杆高度以下，越不过栏板。
const GATE_BUMP_POWER = 6.4;

// 起跳后多久判定：必须等栏完全从脚下掠过。
//
// 栏停在 -9.5，栏板本身还在门前 2.2 处，所以整道栏要走完需要约 12 个单位；
// 19 m/s 下是 0.63s。短于这个值，判定发生时栏板还在骑手身下。
// 物理滞空时间 2v/g ≈ 0.83（满跳），0.62s 判定时人还在空中，衔接自然。
const CLEAR_WINDOW = 0.62;

// 栏板在 gate 组内的前移量（world/entities.js 的 SIGN_Z）。
// 栏板真正掠过骑手的条件是 group.z + BOARD_Z >= 0，即 group.z >= -BOARD_Z。
// 判定跟着这个位置走，撞栏才会发生在「栏就在眼前」的那一刻。
const GATE_BOARD_Z = 2.2;

// 预跳：行驶中提前按跳，等到这个位置自动起跳。
//
// 停稳再跳，读题和思考的时间全记进本局耗时 —— 而耗时就是成绩。
// 于是「想得快」并不能变成「跑得快」，只要你敢提前按跳，车就不用停。
//
// 起跳点必须让满力跳的峰值刚好发生在栏板到达骑手时（见 CLEAR_WINDOW 的推导）：
// 满力 12.4 / g=30，峰值在 0.41s；19 m/s 下这 0.41s 车走 7.8 个单位。
// 栏板在 gate 原点前 2.2，所以起跳时 gate.z ≈ -10.0 时峰值正好落在栏板上。
// 取 -9.5（就是原来的停靠线）：比完美点早半米，任何车速下都跳得过去，
// 车也不会因为「怕跳早」而白白停一下。
const PREJUMP_Z = -9.5;

// 预跳窗口：进到这道线之前，提前按跳都算「排队起跳」。
// 再远就按，说明孩子还没想好，先不收 —— 否则一路狂按就能无脑冲过每道栏。
// 从 -9.5 往回留 26 个单位，19 m/s 下约 1.4s：够读完一道题再按下。
const PREJUMP_MAX_Z = -35;

// 每局单词数：一局固定 15 个词（约 2–3 分钟，契合小学生注意力甜蜜点）
export const ROUND_SIZE = 15;

// ── 比赛本位：耗时 ──
//
// 现在一局的成绩就是「完成 30 题一共花了多少秒」，越短越强。
// 答对不再给分、答错也不扣分 —— 它们只决定这题要花多久：
//   · 撞栏 / 超时会退回或跳过这题，白花的时间自己记在表里
//   · 路上撞到障碍会减速，把时间烧掉
// 星星退化为纯货币（路上收集，用于后续换道具），完全不参与排名。
//
// 撞上障碍后的减速：速度乘 SLOW_FACTOR，持续 HIT_SLOW_SECONDS。
// 不用「冻结」而用「减速」，因为冻结看起来像卡了；减速看得见、还能继续骑。
const HIT_SLOW_FACTOR = 0.45;
const HIT_SLOW_SECONDS = 1.6;

export class RideEngine {
  constructor({ world3d, store, sound, callbacks }) {
    this.world3d = world3d;
    this.store = store;
    this.sound = sound;
    this.cb = callbacks;

    this.state = 'idle'; // 'idle' | 'countdown' | 'riding' | 'paused' | 'result'
    this.worldCfg = null;
    this.lastOpts = {};
    this.questions = [];
    this.qIndex = 0;
    this.activeGate = null;
    this.crashCount = 0;

    // ── PK 竞速（幽灵同场）──
    // 机器人只有进度与耗时，没有自己的题板；玩家世界里只有自己的 WordGate。
    this.isPk = false;
    this.pk = null;
    this.pkResult = null;
    this.heldItem = null; // 'freeze' | 'banana' | null
    // 机器人丢下的香蕉皮最多同时两块：太多会把赛道变成雷区
    this.maxRoadBananas = 2;

    this.lane = 1; // 0..LANE_COUNT-1
    this.baseSpeed = SPEED_MAP.normal;
    this.slowmoTimer = 0;
    this.feverTimer = 0;
    this.feverCharge = 0; // 0..3

    // ── 停靠式答题的状态机 ──
    // 'approach' 路牌驶来 → 'await' 停在牌前等待作答 → 'resolved' 已判定、继续骑
    this.phase = 'approach';
    this.qTimer = 0;        // 本题已用时（只在 await 期间累加）
    this.lastAnswerMs = 0;  // 本题真实作答耗时，用于结算与调试
    this.roundElapsed = 0;  // 本局总用时（秒）
    this.camHold = 0;       // 判定后镜头保持在「抬头看栏」位置的剩余秒数

    // Track boosts
    this.boostPadTimer = 0;

    this.combo = 0;
    this.maxCombo = 0;
    this.correctCount = 0;
    this.roundStars = 0;
    this.answerStars = 0;
    this.roadStars = 0;
    this.history = [];

    // 撞上障碍后的减速剩余秒数（见 HIT_SLOW_*）
    this.obstacleSlow = 0;
    // 当前被障碍物挡住的车道信息（null = 通畅；非 null 时停止前进，必须换道才能通行）
    this.blockedObstacle = null;
    // 预跳排队：行驶中提前按了跳，到起跳线自动起跳（见 jump()）
    this.pendingJump = false;

    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.nextGateDelay = 0;

    // ── DDA 动态难度（ZPD 75%–85%）──
    this.recent = [];      // 最近的作答结果
    this.dda = 0;          // -1 .. +1，0 = 标称难度

    // ── 当场救赎：答错的词 3 题后重现 ──
    this.redemptions = []; // [{ wordItem, at }]

    // ── 单词自动重读的定时器（换题/暂停/结束时必须清掉）──
    this._speakTimers = [];
    // 补读轮次令牌：清定时器时自增，作废还挂在 Promise 链上的后续补读
    this._speakGen = 0;
  }

  startWorld(worldCfg, opts = {}) {
    this.worldCfg = worldCfg;
    this.lastOpts = { ...opts };
    this.isPk = Boolean(opts.pk);
    this.world3d.setWorldTheme(worldCfg);
    this.world3d.setMode('ride');
    this.world3d.clearEntities();
    this._clearSpeakTimers();

    // 题目来自当前选中的词库，与场景主题解耦。普通局 15 词，PK 局 100 词。
    this.bank = this.store.currentBank;
    const count = opts.count || ROUND_SIZE;
    if (opts.drillMistakes) {
      // 错题专练：只练错题本里的词。
      // 错题本是「这场考试」的；错题不足时用整本词库按记忆曲线补齐，
      // 保证「专练」永远可进入（按钮不会点了没反应）。
      const wrongIds = this.store.getMistakeIds();
      const examWords = this.store.examWords;
      const drillWords = examWords.filter((w) => wrongIds.has(w.id));
      // 专练一局最多 10 个词：正式局是 30 词，但连续练 30 个错词太累，
      // 这里保留原来的专练长度，不跟着正式局一起放大。
      const DRILL_MAX = 10;
      const target = Math.max(4, Math.min(DRILL_MAX, count, Math.max(drillWords.length, 4)));
      let chosen;
      if (drillWords.length >= 4) {
        chosen = drillWords.slice(0, target);
      } else {
        // 少于此数：先放错题，再按记忆曲线补足
        const filler = pickStudyWords(this.bank.words, this.store, target)
          .filter((w) => !wrongIds.has(w.id));
        chosen = [...drillWords, ...filler].slice(0, target);
      }
      // 干扰项也取自整场考试，避免专练词库凑不齐选项
      this.questions = generateRoundQuestionsFromWords(chosen, examWords, this.store, chosen.length);
      this.isDrill = true;
    } else {
      this.questions = generateRoundQuestions(this.bank.words, this.store, count);
      this.isDrill = false;
    }

    this.qIndex = 0;
    this.activeGate = null;
    this.crashCount = 0;

    this.lane = 1;
    this.baseSpeed = SPEED_MAP[this.store.speed] || SPEED_MAP.normal;

    // ── PK：四个机器人与玩家同场（幽灵赛）──
    // 机器人不生成 WordGate，只按进度在共享赛道上投影；答案永远只有本人可见。
    //
    // 机器人的节奏以玩家为锚，所以要把「当前车速下零思考全预跳的每题秒数」
    // 交给它：这样 easy / normal / fast 三种车速下，机器人都是同一档强度，
    // 不会出现「选简单车速却被机器人套圈」。
    this.pkResult = null;
    this.heldItem = null;
    this.pk = null;
    this._lastPkPlace = null;
    this._pkNoticeAt = -99;
    this._sprintNoticed = false;
    if (this.isPk) {
      const racers = Math.max(1, this.questions.length || count);
      const straightRun = Math.max(1, stopLine() - GATE_SPAWN_Z);
      const refPace = RIDE_OUT + straightRun / Math.max(1, this.baseSpeed) + CLEAR_WINDOW;
      this.pk = new PkRace({ count: racers, laneCount: LANE_COUNT, refPace });
      this.world3d.setRacers(this.pk.getRacers());
      // 倒计时阶段 world 也要有数据，否则四台机器人会叠在世界原点
      this.world3d.rivalData = {
        playerProgress: 0,
        playerLane: this.lane,
        racers: this.pk.getRacers(),
      };
    }
    this.slowmoTimer = 0;
    this.feverTimer = 0;
    this.feverCharge = 0;
    this.boostPadTimer = 0;
    this.camHold = 0;

    this.combo = 0;
    this.maxCombo = 0;
    this.correctCount = 0;
    this.roundStars = 0;
    this.answerStars = 0;
    this.roadStars = 0;
    this.obstacleSlow = 0;
    this.blockedObstacle = null;
    this.pendingJump = false;
    this.history = [];
    this.nextGateDelay = 0;

    this.recent = [];
    this.dda = opts.dda ?? 0;
    this.redemptions = [];

    this.phase = 'approach';
    this.qTimer = 0;
    this.lastAnswerMs = 0;
    this.roundElapsed = 0;

    this.state = 'countdown';
    this.countdownTimer = 1.85;
    this.lastCountdownNum = 4;

    this.cb.onHudUpdate(this.getHudState());
  }

  pause() {
    if (this.state === 'riding') {
      this.state = 'paused';
      this._clearSpeakTimers();
      this.sound.stopBgm();
    }
  }

  resume() {
    if (this.state === 'paused') {
      this.state = 'riding';
      this.sound.startBgm(this.isFever);
      // 暂停期间可能已经忘了题面，回来后立刻重读一遍
      if (this.activeGate && !this.activeGate.resolved) this._speakCurrentWord();
    }
  }

  stop() {
    this.state = 'idle';
    this._clearSpeakTimers();
    this.sound.stopBgm();
    this.world3d.clearEntities();
    this.activeGate = null;
    this.pk = null;
    this.heldItem = null;
  }

  /** 重开上一局（暂停页 / 结算页的「再骑一局」）：保留 PK 配置与题量 */
  restart() {
    if (this.worldCfg) this.startWorld(this.worldCfg, this.lastOpts);
  }

  /**
   * 玩家当前进度（题数，含当前题的小数部分）。
   *
   * 与机器人使用同一把尺子：qIndex 是已完成题数，再按当前阶段补 0–1。
   * 驶来阶段走得最远（0–0.6），停靠答题按剩余时间推进，跨栏/已判定接近 1。
   */
  get playerProgress() {
    const base = Math.min(this.qIndex, this.questions.length || PK_ROUND_SIZE);
    const gate = this.activeGate;
    if (!gate || this.phase === 'resolved') return base;

    if (this.phase === 'approach') {
      const stopZ = stopLine();
      const span = Math.max(1, stopZ - GATE_SPAWN_Z);
      const done = Math.min(1, Math.max(0, (gate.z - GATE_SPAWN_Z) / span));
      return base + done * 0.6;
    }
    if (this.phase === 'await') {
      const limit = Math.max(0.1, this.timeLimit);
      return base + 0.6 + Math.min(1, this.qTimer / limit) * 0.25;
    }
    if (this.phase === 'clearing') return base + 0.88;
    return base + 0.95;
  }

  get isFever() {
    return this.feverTimer > 0;
  }

  /**
   * DDA 系数：连续全对时提速加速，连续出错时放缓给脚手架。
   * 目标把正确率稳定在 75%–85%。
   */
  get ddaSpeedMul() {
    return 1 + this.dda * 0.07;
  }

  get ddaThinkMul() {
    // 出错多 → 窗口更长（脚手架）；全对 → 略收紧保持挑战
    return 1 - this.dda * 0.18;
  }

  get currentSpeed() {
    if (this.state !== 'riding') return 0;
    // 停在栏前或撞上障碍物挡路：世界冻结（必须换道绕开障碍，或选对车道才能通行）。
    // 判定后也不立刻起步：camHold 期间保持静止，让正解栏板留在画面里看清，
    // 否则骑手会边冲边把变绿的那一块压住。
    if (this.phase === 'await' || this.camHold > 0 || this.blockedObstacle) return 0;

    let spd = this.baseSpeed * this.ddaSpeedMul;
    if (this.isFever) spd *= 1.18;
    if (this.boostPadTimer > 0) spd *= 1.25;
    // 撞到障碍：一段可见的减速。比减速更狠的惩罚（冻结）看起来像卡顿，
    // 而且会让孩子以为游戏坏了；减速既拖慢耗时又读得懂。
    if (this.obstacleSlow > 0) spd *= HIT_SLOW_FACTOR;

    // 跨越中不带慢放：栏必须在这一个跳跃里从脚下掠过。
    // 慢放会把栏的到达时间拖到落地之后，看起来就是人从栏里穿过去。
    if (this.phase === 'clearing') return spd;

    if (this.slowmoTimer > 0) spd *= 0.38;
    return spd;
  }

  moveLane(dir) {
    if (this.state !== 'riding' && this.state !== 'countdown') return;
    // 已经在跨栏中：这时候换道就等于「跳起来还能改选」，判定车道会飘
    if (this.phase === 'clearing') return;
    const next = Math.max(0, Math.min(LANE_COUNT - 1, this.lane + dir));
    if (next !== this.lane) {
      this.lane = next;
      if (this.blockedObstacle && next !== this.blockedObstacle.lane) {
        this.blockedObstacle = null;
      }
      this.sound.playLane();
      this.cb.onLaneChange?.(this.lane);
    }
  }

  setLane(idx, submitIfSame = false) {
    if (this.state !== 'riding' && this.state !== 'countdown') return;
    if (this.phase === 'clearing') return;
    const next = Math.max(0, Math.min(LANE_COUNT - 1, idx));
    if (next !== this.lane) {
      this.lane = next;
      if (this.blockedObstacle && next !== this.blockedObstacle.lane) {
        this.blockedObstacle = null;
      }
      this.sound.playLane();
      this.cb.onLaneChange?.(this.lane);
    } else if (submitIfSame) {
      // 点自己已经站的那条道：起跳跨过去（跳跃即作答）
      this.jump();
    }
  }

  /**
   * 提交当前作答：按所在车道判定。
   *
   * 现在只有超时会走到这里（jump() 才是正常作答路径）。
   * 保留这个方法是因为超时兜底和「按当前车道判」共用同一段判定逻辑，
   * 拆成两份迟早会写出不一致的计分。
   */
  submitAnswer(fromTimeout = false) {
    if (this.state !== 'riding') return false;
    if (this.phase !== 'await') return false;
    const gate = this.activeGate;
    if (!gate) return false;
    if (this.lane === gate.question.answerIndex) {
      this._resolveGate(gate, { timedOut: fromTimeout });
    } else {
      // 错误车道绝不能推着题目往前走：原地记错并提示换道，直到选对车道
      this._crashGate(gate, { timedOut: fromTimeout });
    }
    return true;
  }

  /**
   * 跨越完成：栏已经从脚下掠过，按所在车道判定。
   *
   * 与超时走同一条判定路径，区别只在 phase 是 'clearing' 而非 'await'，
   * 以及此时骑手在空中、判定后要等落地再恢复常态。
   */
  /**
   * 跨越完成：按所在车道判定。
   *
   * 跳对了 → 正常判定，进下一题。
   * 跳错了 → 不是判定为错，而是「撞上了」：撞栏失败，题目不解算，
   *   栏退回停靠位置重新等玩家选，同时在错题本里记一笔。
   *   这样一次答错不会直接丢一题，孩子能当场改选、当场记住。
   */
  submitAnswerFromClear() {
    if (this.state !== 'riding' || this.phase !== 'clearing') return false;

    const gate = this.activeGate;
    if (!gate) return false;

    if (this.lane === gate.question.answerIndex) {
      this._resolveGate(gate, { timedOut: false, fromClear: true });
    } else {
      this._crashGate(gate);
    }
    return true;
  }

  /**
   * 撞栏：跳到了错的那条道上。
   *
   * 三件事必须同时做对：
   *   1. 不 reveal 正解。撞栏后还要重新选，把答案画出来等于送分，
   *      所以只标红撞上的那一条（WordGate.markCrashed）。
   *   2. 题不解算：qIndex 不动，栏退回停靠线，世界重新冻结等下一次跳。
   *   3. 错题只记一次：同一条道反复撞不能把 wrong 计数刷爆，
   *      也不能反复触发 DDA 与救赎队列。
   *
   * 计分上撞栏不扣分也不给分 —— 它只是「这次没跳过去」，
   * 真正的对错由最后那次成功的跳跃结算。
   */
  _crashGate(gate, opts = {}) {
    const laneIdx = this.lane;
    gate.markCrashed(laneIdx);

    // 错题只记一次：第一次撞进错题本，之后再撞同题不重复记。
    if (!gate.crashPenalized) {
      gate.crashPenalized = true;
      gate.firstCrashPicked = gate.question.options[laneIdx]?.label || '';
      this.store.recordWordResult(gate.question.wordItem.id, false);
      this._scheduleRedemption(gate.question.wordItem);
      this.crashCount++;
      this.combo = 0;
      this.feverCharge = 0;
    }

    // 题不解算，也不往前推：保持停靠线位置，世界冻结，直到玩家换到正确车道
    const stopZ = stopLine();
    if (gate.z > stopZ + 0.05) {
      gate.returnToStop = stopZ;
    } else {
      gate.z = stopZ;
      gate.returnToStop = null;
    }

    this.phase = 'await';
    this.qTimer = 0;
    this.clearTimer = 0;
    this.pendingJump = false;
    this.world3d.rider.landNow();
    this.world3d.rider.triggerWobble();
    this.world3d.shake(0.2);
    this.sound.playWrong();
    if (opts.timedOut) {
      this._speakCurrentWord();
      this.cb.onFloatingText('时间到啦！换条道找到正确答案', '#e11d48');
    } else {
      this.cb.onFloatingText('答错啦！停在原地，换条道再试', '#e11d48');
    }
    this.cb.onAnswerPhase?.('await');
  }

  /** 本题作答上限：连错时 DDA 放宽，避免越错越急 */
  get timeLimit() {
    return TIME_LIMIT * (1 - Math.min(0, this.dda) * 0.25);
  }

  /**
   * 跳 = 作答。
   *
   * 两条路径，都能作答，区别只在于要不要为「想」付出时间：
   *
   *   1. 停在栏前（await）按下 → 立刻起跳。稳妥，但停下来思考的那些秒
   *      全记进本局耗时 —— 耗时就是成绩，所以这是慢的那条路。
   *   2. 还在驶来（approach）就按下 → 预跳：车不停，一直骑到起跳线
   *      （PREJUMP_Z）再自动起跳，栏板照样在最佳位置从脚下掠过。
   *      敢提前按，读题时间就不白等，这是快的那条路。
   *
   * 预跳只在栏进入 PREJUMP_MAX_Z 之后才收，否则一路狂按就能无脑冲过每道栏。
   *
   * 起跳的瞬间就进入 'clearing'：世界保持滚动，栏朝玩家掠过来，
   * 栏板到达骑手时判定（见 update 里的 boardPassed）。
   *
   * 力度按「这条道对不对」分档：跳对了才有足够高度越过栏板；
   * 跳错只能蹦一下，被栏挡回来。这样「撞栏」在起跳那一帧就写进了物理，
   * 而不是人从栏上飞过去之后再补一句「你撞上了」。
   */
  jump() {
    if (this.state !== 'riding' || !this.activeGate) return false;

    if (this.blockedObstacle) {
      this.world3d.rider.triggerWobble();
      this.sound.playWrong();
      this.cb.onFloatingText('前方有障碍，请先换道！', '#ff7b00');
      return false;
    }

    // 停稳了：立刻跳
    if (this.phase === 'await') return this._launchJump();

    // 还在驶来：只有进到预跳窗口才收，排进队，到起跳线自动起跳
    if (this.phase === 'approach') {
      if (this.activeGate.z < PREJUMP_MAX_Z) return false;
      this.pendingJump = true;
      this.cb.onFloatingText('提前跳过！车不停', '#5ef2ff');
      this.cb.onAnswerPhase?.('approach');
      return true;
    }

    return false;
  }

  /** 真正起跳：由 await 直接触发，或 approach 排队后到点触发 */
  _launchJump() {
    const gate = this.activeGate;
    if (!gate) return false;

    const willClear = this.lane === gate.question.answerIndex;
    if (!willClear) {
      // 选错车道：绝不进入 clearing 往前推题目，直接停在停靠线原地提示换道
      if (gate.z > stopLine()) gate.z = stopLine();
      this._crashGate(gate);
      return true;
    }

    if (!this.world3d.rider.triggerJump(GATE_CLEAR_POWER)) return false;

    this.sound.playJump();
    this.phase = 'clearing';
    this.clearTimer = 0;
    this.pendingJump = false;
    this.cb.onAnswerPhase?.('clearing');
    return true;
  }

  /**
   * 使用手上的道具（PK 专用）。
   *
   *   冰冻：冻住前方最近的机器人 3 秒；
   *   香蕉皮：扔在身后，让后方最近的机器人滑倒 1.8 秒。
   *
   * 没有目标时不消耗道具 —— 孩子不会因为「前面暂时没人」白扔一个。
   */
  useItem() {
    if (!this.isPk || this.state !== 'riding' || !this.heldItem || !this.pk) return false;
    const progress = this.playerProgress;

    if (this.heldItem === 'freeze') {
      const target = this.pk.freezeAhead(progress);
      if (!target) {
        this.cb.onFloatingText('前面暂时没人，道具先留着', '#5b6b82');
        return false;
      }
      this.heldItem = null;
      this.sound.playFreeze?.();
      this.world3d.vfx.burst(LANE_X[this.lane], 1.5, -0.4, 20, [0x9be7ff, 0xffffff, 0x38b6ff]);
      this.cb.onFloatingText(`冻住 ${target.name} 3 秒！`, '#38b6ff');
      return true;
    }

    if (this.heldItem === 'banana') {
      const target = this.pk.slipBehind(progress);
      if (!target) {
        this.cb.onFloatingText('后面暂时没人，道具先留着', '#5b6b82');
        return false;
      }
      this.heldItem = null;
      // 视觉上真的丢出去一块（harmless = 不会砸到自己）
      this.world3d.extras.spawnBanana(this.lane, 3.4, { harmless: true });
      this.sound.playBanana?.();
      this.cb.onFloatingText(`${target.name} 踩到香蕉皮！`, '#ffb703');
      return true;
    }

    return false;
  }

  /**
   * PK 名次播报：被超 / 反超 / 最后冲刺。
   *
   * 贴身缠斗时名次会频繁易手，所以只在名次真的变化时说话，并且 4 秒内
   * 最多一条 —— 否则整局都在刷「超过了你」，反而听不见。
   */
  _announcePkRace() {
    if (!this.pk) return;
    const now = this.roundElapsed;
    const place = this.pk.getPlayerPlace(this.playerProgress);

    // 最后 12 题：提醒一次冲刺，和机器人的冲刺加速同步
    const sprintAt = Math.max(1, this.questions.length - 12);
    if (!this._sprintNoticed && this.qIndex >= sprintAt) {
      this._sprintNoticed = true;
      this.cb.onFloatingText('最后 12 题，冲刺！', '#ff6bcb');
    }

    if (this._lastPkPlace == null) {
      this._lastPkPlace = place;
      return;
    }
    if (place === this._lastPkPlace) return;

    const previous = this._lastPkPlace;
    this._lastPkPlace = place;
    if (now < 6 || now - this._pkNoticeAt < 4) return;

    const list = this.pk.getStandings(this.playerProgress, false, null);
    // 名次升高（数字变小）= 超过了原第一名；降低 = 被身后的人超过
    const passedRank = place < previous ? place + 1 : place - 1;
    const other = list.find((e) => e.rank === passedRank && !e.isPlayer);
    if (!other) return;

    this._pkNoticeAt = now;
    if (place < previous) {
      this.cb.onFloatingText(`你超过了「${other.name}」！`, '#2ec46a');
    } else {
      this.cb.onFloatingText(`「${other.name}」超过了你！`, '#ff7b00');
    }
  }

  replayAudio() {
    // 手动重播只念一遍，但要先把还没到点的自动补读清掉 ——
    // 否则补读的定时器会在这遍念到一半时把它掐断，听感正是「卡带」。
    this._clearSpeakTimers();
    this._speakCurrentWord();
  }

  /** 朗读当前题目的单词（点喇叭 / R 键 / 自动重播都走这里） */
  _speakCurrentWord() {
    const q = this.activeGate?.question;
    if (!q?.speakText) return Promise.resolve();
    return this.sound.speak(q.speakText, q.wordItem?.audio);
  }

  /**
   * 每题朗读三次：题目出现时一次，之后间隔再补两次。
   *
   * 只听一遍对小学生（尤其非母语）远远不够：孩子可能正在换道/跳跃分了神，
   * 或者第一遍没反应过来。多读几遍相当于「自带回放」，而且不打断骑行。
   *
   * 补读不能写死成 1.5s / 3.4s：录音里有 2.2 秒的短语
   * （tourist information centre），固定间隔会在半句话上把录音掐断再从头上，
   * 听感像卡带。这里改成「上一遍真正播完 → 再等一段空档 → 下一遍」，
   * 每个词都完整念完，长短语只是把整轮循环拉长。
   */
  _autoSpeak(q) {
    this._clearSpeakTimers();
    const REPEATS = 3;
    const GAPS = [1500, 1400]; // 第 2、3 遍之前的空档（毫秒）
    // 这一轮补读的身份。清定时器只会清「已经排上的 setTimeout」，
    // 还挂在播完 Promise 上的那一步不受影响 —— 没有令牌的话，它会在
    // 手动重播之后又往队列里塞一遍，把新念的那遍从中间掐断。
    const gen = this._speakGen;

    const stillCurrent = () =>
      this._speakGen === gen &&
      this.state === 'riding' &&
      this.activeGate?.question === q &&
      !this.activeGate.resolved;

    const round = (index) => {
      if (index >= REPEATS) return;
      if (!stillCurrent()) return;

      const spoken = this._speakCurrentWord();

      const entry = { timer: null };
      const schedule = () => {
        if (index + 1 >= REPEATS) return;
        if (!stillCurrent()) return;
        const gap = GAPS[index] ?? 1400;
        entry.timer = setTimeout(() => {
          this._speakTimers = this._speakTimers.filter((x) => x !== entry);
          round(index + 1);
        }, gap);
        this._speakTimers.push(entry);
      };

      Promise.resolve(spoken).then(schedule);
    };

    round(0);
  }

  _clearSpeakTimers() {
    // 换一轮身份：作废所有还在 Promise 链上等待的补读
    this._speakGen = (this._speakGen || 0) + 1;
    for (const entry of this._speakTimers) clearTimeout(entry?.timer ?? entry);
    this._speakTimers = [];
  }

  /**
   * 换车道没有次数限制，但作答期间不许再「冲刺跳过题目」——
   * 旧版的冲刺是给边骑边答挤出读题时间用的，现在车会停下等，用不上了。
   */
  _spawnNextGate() {
    if (this.qIndex >= this.questions.length) {
      this._finishRound();
      return;
    }

    const q = this.questions[this.qIndex];
    const isBoss = this.qIndex === this.questions.length - 1;
    const gate = this.world3d.spawnGate(q, GATE_SPAWN_Z, isBoss);
    this.activeGate = gate;

    if (isBoss) {
      this.cb.onFloatingText('🏆 终点冲刺门！', '#ffd166');
    }

    // Spawn rich track elements along the approach (tighter & livelier!)
    // 路上道具：星星是辅助奖励，锥桶可跳过，路障跳不过只能换道。
    const starLane = Math.floor(Math.random() * LANE_COUNT);
    const otherLane = (starLane + 1 + Math.floor(Math.random() * (LANE_COUNT - 1))) % LANE_COUNT;

    const roll = Math.random();
    if (roll < 0.34) {
      this.world3d.extras.spawnRamp(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 3, true);
    } else if (roll < 0.64) {
      this.world3d.extras.spawnBoostPad(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 3, false);
    } else {
      this.world3d.extras.spawnStarLine(starLane, -22, 3, false);
      // 风险道：跳得过就白拿一颗星，跳不过（或路障）就减速
      if (roll < 0.84) this.world3d.extras.spawnCone(otherLane, -28);
      else this.world3d.extras.spawnBarrier(otherLane, -28);
    }

    // PK 道具箱：每 3 题一个，放在题板之前，捡到后按 X / 点道具槽使用。
    // 与星星/锥桶错开距离（-40），避免同一个位置叠两样东西看不清。
    if (this.isPk && this.qIndex % 3 === 0) {
      this.world3d.extras.spawnItemBox(Math.floor(Math.random() * LANE_COUNT), -40);
    }

    // 第一题开始时说清楚 PK 的规则：题板是私有的，看到对手也抄不到答案
    if (this.isPk && this.qIndex === 0) {
      this.cb.onFloatingText('PK：题板各自私有，看不到对手答案', '#5b6b82');
    }

    // 新题：从头开始计时，进入「驶来」阶段
    this.phase = 'approach';
    this.qTimer = 0;
    this.lastAnswerMs = 0;
    // 上一题的预跳不能带到新题上：那等于帮孩子白跳一次
    this.pendingJump = false;

    this._autoSpeak(q);
    this.cb.onQuestionChange(q, this.qIndex + 1, this.questions.length, isBoss);
    this.cb.onAnswerPhase?.('approach');
  }

  /** 把答错的词排进「当场救赎」队列：3 题后以同一题型重现 */
  _scheduleRedemption(wordItem) {
    if (this.redemptions.some((r) => r.wordItem.id === wordItem.id)) return;

    // 找一个「还没被任何救赎占用、且不是 Boss 门」的后续槽位
    const lastUsable = this.questions.length - 2;
    if (this.qIndex + 2 > lastUsable) return; // 后面没空间了

    let slot = -1;
    for (let d = 2; d <= 4; d++) {
      const i = this.qIndex + d;
      if (i > lastUsable) break;
      const taken = this.redemptions.some((r) => r.at === i);
      const victim = this.questions[i];
      if (taken || !victim) continue;
      if (victim.wordItem.id === wordItem.id) continue; // 后面本来就要考这个词
      slot = i;
      break;
    }
    if (slot === -1) return;

    // 当场救赎强制回到「看词识义」，给足脚手架让孩子当场记住。
    // 干扰项池用整场考试：错题专练可能混着不同档位的词。
    this.questions[slot] = buildQuestion(wordItem, this.store.examWords, this.store, { forceMode: 'word_zh' });
    this.redemptions.push({ wordItem, at: slot });
  }

  /**
   * 判定这一题。
   *
   * @param {object} gate     当前路牌
   * @param {{timedOut?: boolean, fromClear?: boolean}} opts
   *   timedOut  超时兜底（按当前车道判）
   *   fromClear 跳跃跨栏判定：世界在滚动、骑手在空中，反馈方式要跟着变
   */
  _resolveGate(gate, opts = {}) {
    const timedOut = Boolean(opts.timedOut);
    // 本题已判定：停掉还没到点的补读，别再念上一题的词
    this._clearSpeakTimers();
    const q = gate.question;
    const correct = this.lane === q.answerIndex;
    const crashedBefore = Boolean(gate.crashPenalized);
    const firstTryCorrect = correct && !crashedBefore;

    // 本题真实作答耗时：从「停稳」到「提交」，不含驶来的那段路
    const answerTime = Math.min(this.qTimer, this.timeLimit);
    this.lastAnswerMs = Math.round(answerTime * 1000);

    gate.reveal(this.lane);

    // 关键闭环修复：如果这道题之前撞过栏，重跳选对只算「当场纠错放行」，
    // 不再把 Leitner 盒子拉回 1、不计入首次答对数，并如实写入错题历史。
    if (!crashedBefore) {
      this.store.recordWordResult(q.wordItem.id, correct);
    }
    this.history.push({
      wordItem: q.wordItem,
      correct: firstTryCorrect,
      picked: crashedBefore ? gate.firstCrashPicked : q.options[this.lane]?.label,
      ms: this.lastAnswerMs,
      mode: q.mode,
    });

    // ── DDA：滚动正确率 → 难度档位（按首次作答准确率算）──
    this.recent.push(firstTryCorrect ? 1 : 0);
    if (this.recent.length > 8) this.recent.shift();
    if (this.recent.length >= 4) {
      const acc = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
      if (acc >= 0.9) this.dda = Math.min(1, this.dda + 0.25);
      else if (acc <= 0.65) this.dda = Math.max(-1, this.dda - 0.3);
      else this.dda *= 0.85;
    }

    if (firstTryCorrect) {
      this.correctCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;

      const isBoss = Boolean(gate.isBoss);

      // P1 核心激励：首次一击命中直接奖励星星（题型越深、连击/Fever/终点门奖励越高）
      const tierStars = q.mode === 'spell_gap' ? 4 : q.mode === 'listen_zh' ? 3 : 2;
      const earnedStars = tierStars + (this.isFever ? 1 : 0) + (isBoss ? 3 : 0);
      this.answerStars += earnedStars;
      this.roundStars += earnedStars;

      if (!this.isFever) {
        this.feverCharge++;
        if (this.feverCharge >= 3) {
          this.feverTimer = 10.0;
          this.feverCharge = 0;
          this.sound.playFever();
          this.sound.setBgmFever(true);
          this.cb.onFloatingText('🌈 彩虹狂热！', '#ff6bcb');
        }
      }

      this.world3d.rider.triggerCheer();
      this.world3d.shake(isBoss ? 0.22 : 0.08);
      this.world3d.vfx.burst(LANE_X[this.lane], 2.2, -0.5, isBoss ? 68 : 36);
      this.sound.playCorrect(this.combo);

      this.cb.onFloatingText(isBoss ? `🏆 冲线！+${earnedStars} ⭐` : `✓ +${earnedStars} ⭐`, '#2ec46a');
      this.nextGateDelay = isBoss ? 1.5 : RIDE_OUT;
    } else if (correct && crashedBefore) {
      // 撞栏后换道重跳通过：给予温和正向放行，但不发首次答对星星
      this.world3d.rider.triggerCheer();
      this.world3d.vfx.burst(LANE_X[this.lane], 2.0, -0.5, 22);
      this.sound.playCorrect(1);
      this.cb.onFloatingText('记住啦！继续前进', '#38b6ff');
      this.nextGateDelay = RIDE_OUT;
    } else {
      this.combo = 0;
      this.feverCharge = 0;
      if (this.phase !== 'clearing') this.slowmoTimer = 1.45;
      this.world3d.rider.triggerWobble();
      this.world3d.shake(0.18);
      this.sound.playWrong();
      setTimeout(() => {
        if (this.state === 'riding') this.sound.speak(q.wordItem.word, q.wordItem.audio);
      }, 280);

      if (timedOut) {
        this.cb.onFeedback({
          correct: false,
          title: '时间到啦！',
          detail: `${q.wordItem.word} · ${q.wordItem.zh}`,
        });
      }

      if (!crashedBefore) {
        this._scheduleRedemption(q.wordItem);
      }

      this.nextGateDelay = 1.85;
    }

    this.phase = 'resolved';
    // 判定后镜头在「抬头看栏」的位置多停一会儿：正解栏板刚变绿，
    // 这时镜头落回骑乘高度就会让骑手挡住它。
    //
    // 跳跃跨栏时这个停留要取消：判定的那一刻栏已经从脚下过去了，
    // 再冻结世界只会让画面上什么都没有地僵住一下（骑手还悬在半空）。
    // 此时镜头本来就抬着，正解也已经在身后掠过，直接继续骑更连贯。
    this.camHold = opts.fromClear ? 0 : Math.max(0.9, this.nextGateDelay - 0.15);
    this.cb.onAnswerPhase?.('resolved');
    this.qIndex++;
    this.cb.onHudUpdate(this.getHudState());
  }

  _finishRound() {
    this.state = 'result';
    this._clearSpeakTimers();
    // 结算前清掉可能还挂着的倒计时/暂停遮罩，避免盖住结算卡
    this.cb.onCountdown(null);
    document.getElementById('pause-overlay')?.classList.add('hidden');
    this.sound.stopBgm();
    this.sound.playWin();

    const total = this.questions.length;
    // 星级按正确率换算：题量变成 30 后，「9/10」这类绝对门槛会失真
    const ratingStars =
      this.correctCount >= Math.ceil(total * 0.9) ? 3
        : this.correctCount >= Math.ceil(total * 0.6) ? 2
          : 1;
    // 路上的星星直接入账（货币）：后续用来换道具。
    // 一局的星级 + 收集的星星只影响钱包和场景最佳，不参与排名。
    const collectedStars = this.roundStars;

    this.store.recordWorldResult(this.worldCfg.id, ratingStars, collectedStars);

    const timeMs = Math.round(this.roundElapsed * 1000);

    // PK：把未完成的机器人快进到终点，按各自的完赛耗时排 5 人名次。
    // 这是表演赛，不写入个人 15 题速通榜，避免两种赛制混在一起。
    let pkResult = null;
    if (this.isPk && this.pk) {
      pkResult = this.pk.finalize(timeMs);
      this.pkResult = pkResult;
    }

    // 记进个人排行榜，名次按「本局耗时」算，越短越强。
    // 错题专练是练习模式（题量随错题数变化），PK 是另一套赛制，都不参与。
    const rank = this.isDrill || this.isPk
      ? null
      : this.store.recordRun({
        timeMs,
        correct: this.correctCount,
        total,
        stars: collectedStars,
        worldId: this.worldCfg.id,
        bankId: this.bank?.id,
      });

    this.world3d.rider.triggerCheer();
    this.world3d.vfx.burst(0, 2.8, -1.5, 65);

    this.cb.onResult({
      worldCfg: this.worldCfg,
      ratingStars,
      correctCount: this.correctCount,
      totalQuestions: this.questions.length,
      collectedStars,
      answerStars: this.answerStars,
      roadStars: this.roadStars,
      maxCombo: this.maxCombo,
      history: this.history,
      dda: this.dda,
      rank,
      elapsedSec: this.roundElapsed,
      timeMs,
      isPk: this.isPk,
      pk: pkResult,
    });
  }

  getHudState() {
    // 倒计时条：只有在「停在牌前」时才有意义，其余阶段留空
    const limit = this.timeLimit;
    const timeLeft = this.phase === 'await' ? Math.max(0, limit - this.qTimer) : limit;

    // PK 名次：每帧算一次 standings，UI 只在数值变化时写 DOM
    let pk = null;
    if (this.isPk && this.pk) {
      const progress = this.playerProgress;
      const standings = this.pk.getStandings(progress, false, null);
      pk = {
        place: standings.find((e) => e.isPlayer)?.rank || 1,
        total: standings.length,
        count: this.pk.count,
        standings,
        progress,
        item: this.heldItem,
      };
    }

    return {
      qNum: Math.min(this.qIndex + 1, this.questions.length || ROUND_SIZE),
      qTotal: this.questions.length || ROUND_SIZE,
      stars: this.roundStars,
      combo: this.combo,
      lane: this.lane,
      fever: this.isFever,
      feverRatio: this.isFever ? this.feverTimer / 10.0 : this.feverCharge / 3.0,
      phase: this.phase,
      // 本局比赛时钟：这就是排名依据，HUD 上要一直看得见
      elapsedSec: this.roundElapsed,
      timeLeft,
      timeLimit: limit,
      timeRatio: limit > 0 ? timeLeft / limit : 1,
      boosted: this.isFever || this.boostPadTimer > 0,
      // 撞到障碍减速中：HUD 用来提示「正在被拖慢」，与加速线正好相反，不能共用 boosted
      slowed: this.obstacleSlow > 0,
      // 预跳已排队：题卡换成「就要跳过」的提示，孩子才知道按下去生效了
      pendingJump: this.pendingJump,
      // PK 名次板 / 道具槽的数据源（普通局为 null）
      pk,
    };
  }

  update(dt, time) {
    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const num = Math.ceil(this.countdownTimer);
      if (num !== this.lastCountdownNum) {
        this.lastCountdownNum = num;
        if (num >= 1) {
          this.sound.playCountdown(false);
          this.cb.onCountdown(String(num));
        } else {
          this.sound.playCountdown(true);
          this.cb.onCountdown('GO!');
        }
      }
      if (this.countdownTimer <= -0.35) {
        this.state = 'riding';
        this.cb.onCountdown(null);
        this.sound.startBgm(false);
        this._spawnNextGate();
      }
      this.world3d.update(dt, time, { targetLane: this.lane, speed: 6, fever: false });
      return;
    }

    if (this.state === 'riding') {
      if (this.slowmoTimer > 0) this.slowmoTimer = Math.max(0, this.slowmoTimer - dt);
      if (this.boostPadTimer > 0) this.boostPadTimer = Math.max(0, this.boostPadTimer - dt);
      if (this.obstacleSlow > 0) this.obstacleSlow = Math.max(0, this.obstacleSlow - dt);
      if (this.camHold > 0) this.camHold = Math.max(0, this.camHold - dt);
      if (this.feverTimer > 0) {
        this.feverTimer = Math.max(0, this.feverTimer - dt);
        if (this.feverTimer === 0) this.sound.setBgmFever(false);
      }

      this.roundElapsed += dt;

      // ── PK：机器人推进（幽灵赛，不生成题板）──
      if (this.pk) {
        this.pk.update(dt, this.playerProgress, this.lane);

        // 机器人丢香蕉皮：最多同时两块，避免赛道变雷区
        while (this.pk.hasPendingBanana()) {
          const drop = this.pk.takeBananaDrop();
          if (!drop) break;
          if (this.world3d.extras.bananas.length >= this.maxRoadBananas) continue;
          this.world3d.extras.spawnBanana(drop.lane, -27);
        }

        // World3D 用「进度差」摆对手位置；对手没有自己的题板可渲染
        this.world3d.rivalData = {
          playerProgress: this.playerProgress,
          playerLane: this.lane,
          racers: this.pk.getRacers(),
        };

        this._announcePkRace();
      }

      // ── 停在牌前作答：世界冻结，只推进题目计时 ──
      if (this.phase === 'await') {
        this.qTimer += dt;
        if (this.qTimer >= this.timeLimit) {
          // 超时：按当前所在车道判定。孩子停在哪儿就当他想选哪儿，
          // 手慢不该白丢分；同时给一句 "Time's up!" 说明原因。
          this.submitAnswer(true);
        }
      }

      // ── 跨越中：世界重新滚动，栏朝玩家掠过来 ──
      //
      // 判定压在栏板真的到达骑手那一刻，而不是一个写死的时间：
      //   起跳瞬间栏还在两米开外，这时就判等于「没跳也算」；
      //   等太久，栏已经跑到骑手身后（z > 2.2 就被 visible=false 隐藏），
      //   撞栏这件事发生时画面上什么都没有 —— 看起来就是「我明明跳过去了」。
      // 所以按栏的实际位置判：栏板掠过骑手（z 到 0）即结算，
      // 同时用 CLEAR_WINDOW 兜底，防止某帧掉帧或速度异常导致永远等不到。
      if (this.phase === 'clearing') {
        this.clearTimer += dt;
        const gate = this.activeGate;
        const boardPassed = gate && gate.z >= -GATE_BOARD_Z;
        if ((boardPassed || this.clearTimer >= CLEAR_WINDOW)) {
          this.submitAnswerFromClear();
        }
      }

      const spd = this.currentSpeed;

      this.world3d.update(dt, time, {
        targetLane: this.lane,
        speed: spd,
        fever: this.isFever,
        dashing: false,
        // 停稳作答时把镜头抬高后撤，否则骑手会挡住中间两条道的选项。
        // 判定后也要多保持一会儿（holdCam）：镜头一落回骑乘高度，
        // 骑手就会盖住刚变绿的正解栏板，孩子根本看不到正确答案。
        //
        // clearing 期间同样抬着：这一刻栏正从脚下掠过，镜头落回去
        // 会把「跨过去」这个动作整个挡掉，只剩地面。
        inspect: this.phase === 'await' || this.phase === 'clearing' || this.camHold > 0,
        onStar: (sx, sy) => {
          const val = this.isFever ? 2 : 1;
          this.roadStars += val;
          this.roundStars += val;
          this.sound.playStar();
          this.world3d.vfx.burst(sx, sy, 0, 8, [0xffd93d, 0xffffff, 0xff9f1c]);
          this.cb.onFloatingText(`+${val}`, '#ffe66d');
        },
        onRamp: () => {
          this.world3d.rider.triggerRampLaunch();
          this.sound.playRamp();
          this.world3d.vfx.burst(LANE_X[this.lane], 0.8, 0, 20, [0xff6b8b, 0xffe66d, 0x38b6ff]);
          this.cb.onFloatingText('🚀 腾空飞跃！', '#5ef2ff');
        },
        onBoostPad: () => {
          this.boostPadTimer = 1.6;
          this.sound.playBoostPad();
          this.world3d.vfx.burst(LANE_X[this.lane], 0.5, 0, 16, [0x00f5d4, 0xfff3b0]);
          this.cb.onFloatingText('⚡ 疾风加速！', '#00f5d4');
        },
        onConeJump: (cx) => {
          this.roadStars += 1;
          this.roundStars += 1;
          this.sound.playConeJump();
          this.world3d.vfx.burst(cx, 1.2, 0, 14, [0xffd166, 0x5ef2ff]);
          this.cb.onFloatingText('跳过障碍！+1 ⭐', '#5ef2ff');
        },
        onConeBump: (cx, laneIdx) => {
          const lane = laneIdx ?? this.lane;
          if (this.lane !== lane) {
            this.lane = lane;
            this.cb.onLaneChange?.(this.lane);
          }
          if (!this.blockedObstacle || this.blockedObstacle.lane !== lane) {
            this.blockedObstacle = { type: 'cone', lane };
            this.world3d.rider.triggerWobble();
            this.world3d.shake(0.16);
            this.sound.playWrong();
            if (cx != null) this.world3d.vfx.burst(cx, 0.9, 0, 10, [0xff7b00, 0xffd166]);
            this.cb.onFloatingText('撞到障碍！请换道绕开', '#ff7b00');
          }
        },
        onBarrierHit: (cx, laneIdx) => {
          const lane = laneIdx ?? this.lane;
          if (this.lane !== lane) {
            this.lane = lane;
            this.cb.onLaneChange?.(this.lane);
          }
          if (!this.blockedObstacle || this.blockedObstacle.lane !== lane) {
            this.blockedObstacle = { type: 'barrier', lane };
            this.world3d.rider.triggerWobble();
            this.world3d.shake(0.2);
            this.sound.playWrong();
            if (cx != null) this.world3d.vfx.burst(cx, 1.1, 0, 14, [0xffc02a, 0x2b2d42]);
            this.cb.onFloatingText('路障挡路！请换道绕开', '#ffc02a');
          }
        },
        // ── PK 道具 ──
        onItemBox: (laneIdx) => {
          if (!this.isPk) return;
          if (this.heldItem) {
            // 已经拿着一个：给 1 颗星，不让孩子觉得白捡
            this.roadStars += 1;
            this.roundStars += 1;
            this.sound.playStar();
            this.cb.onFloatingText('道具满了，+1 ⭐', '#ffe66d');
            return;
          }
          this.heldItem = Math.random() < 0.5 ? 'freeze' : 'banana';
          this.sound.playItemPickup?.();
          this.world3d.vfx.burst(LANE_X[laneIdx], 1.1, -0.4, 18, [0x7b5cff, 0x38b6ff, 0xffffff]);
          this.cb.onFloatingText(
            this.heldItem === 'freeze'
              ? '❄ 冰冻！点右下角或按 X 使用'
              : '🍌 香蕉皮！点右下角或按 X 使用',
            '#7b5cff',
          );
        },
        onBananaHit: () => {
          // 踩到机器人丢的香蕉皮：一段可见的打滑减速，和撞锥桶同一套体感
          this.obstacleSlow = Math.max(this.obstacleSlow, 2.0);
          this.world3d.rider.triggerWobble();
          this.world3d.shake(0.18);
          this.sound.playWrong();
          this.cb.onFloatingText('踩到香蕉皮！', '#ff7b00');
        },
      });

      if (this.activeGate) {
        if (!this.activeGate.resolved) {
          this.activeGate.setHighlight(this.lane);

          // 预跳排队中：车不减速、不停车，到起跳线自动起跳。
          // 注意这里必须早于下面的「停靠」判断 —— 否则车会先被刹在栏前，
          // 预跳就退化成「还是得停一下」，白等的时间一分没省。
          if (this.phase === 'approach' && this.pendingJump && this.activeGate.z >= PREJUMP_Z) {
            this._launchJump();
          }

          // 驶到停靠线就停住，等玩家按下跳（见 jump()）。
          // 没排队预跳才会走到这里：停了 = 用时间换确定的判断。
          const stopZ = stopLine();
          if (this.phase === 'approach' && this.activeGate.z >= stopZ) {
            this.activeGate.z = stopZ;
            this.phase = 'await';
            this.qTimer = 0;
            this.cb.onAnswerPhase?.('await');
          }
        } else if (this.activeGate.z > 3.2) {
          this.world3d.removeGate(this.activeGate);
          this.activeGate = null;
        }
      }

      if ((!this.activeGate || this.activeGate.resolved) && this.nextGateDelay > 0) {
        this.nextGateDelay -= dt;
        if (this.nextGateDelay <= 0) {
          this._spawnNextGate();
        }
      }

      this.cb.onHudUpdate(this.getHudState());
    } else if (this.state === 'idle' || this.state === 'result') {
      this.world3d.update(dt, time, { targetLane: 1, speed: 0, fever: false });
    }
  }
}

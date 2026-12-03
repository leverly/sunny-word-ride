import { generateRoundQuestions, generateRoundQuestionsFromWords, buildQuestion, pickStudyWords } from '../data/questions.js';
import { LANE_X, LANE_COUNT } from '../world/toon.js';
import { AI_RACERS } from '../world/robots.js';
import { getBikeCfg } from '../data/customization.js';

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
    this.questions = [];
    this.qIndex = 0;
    this.activeGate = null;
    this.crashCount = 0;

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

    // ── 4 人同场竞速大赛状态 ──
    this.raceActive = false;
    this.aiRacers = [];
    this.playerRaceProgress = 0;
    this.playerFinishTimeMs = null;
    this.lastPlayerRank = 1;
    this.overtakeCount = 0;
    this.raceAlertCooldown = 0;
  }

  startWorld(worldCfg, opts = {}) {
    this.worldCfg = worldCfg;
    this.world3d.setWorldTheme(worldCfg);
    this.world3d.setMode('ride');
    this.world3d.clearEntities();
    this._clearSpeakTimers();

    // 题目来自当前选中的词库，与场景主题解耦。一局固定 30 个词。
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

    // 初始化竞速大赛 AI 机器人对手
    this.raceActive = !this.isDrill && (opts.raceMode ?? this.store.raceMode) === 'race';
    this.playerRaceProgress = 0;
    this.playerFinishTimeMs = null;
    this.lastPlayerRank = 1;
    this.overtakeCount = 0;
    this.raceAlertCooldown = 0;
    this.aiRacers = this.raceActive
      ? AI_RACERS.map((cfg, idx) => ({
        id: cfg.id,
        cfg,
        progress: -0.02 - idx * 0.015,
        lane: cfg.baseLane,
        speed: this.baseSpeed,
        boosting: false,
        jumpY: 0,
        jumpVy: 0,
        lastGateInt: 0,
        laneTimer: 1.8 + idx * 0.9,
        finished: false,
        finishTimeMs: null,
        rank: idx + 2,
        relZ: 1.2 + idx * 1.4,
      }))
      : [];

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
    if (this.qIndex >= this.questions.length && this.playerFinishTimeMs == null) {
      this.playerFinishTimeMs = Math.round(this.roundElapsed * 1000);
      this.playerRaceProgress = this.questions.length;
    }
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

    const timeMs = Math.round(this.roundElapsed * 1000);

    // 竞速大赛领奖台结算与冠军奖金
    let racePodium = null;
    let playerRank = null;
    let raceBonusStars = 0;
    if (this.raceActive && this.aiRacers.length) {
      const totalQ = this.questions.length || ROUND_SIZE;
      const basePace = this._raceBasePace();
      const playerBike = getBikeCfg(this.store.equipped.bike);
      const playerFinishMs = this.playerFinishTimeMs ?? timeMs;
      const entries = [
        {
          id: 'player',
          name: '你',
          shortName: '你',
          colorHex: '#ffd166',
          isPlayer: true,
          finished: true,
          finishTimeMs: playerFinishMs,
          progress: totalQ,
          vehicleName: playerBike?.name || '阳光橙',
        },
        ...this.aiRacers.map((b) => {
          const remain = Math.max(0, totalQ - b.progress);
          const estMs = b.finished
            ? b.finishTimeMs
            : Math.max(timeMs, playerFinishMs) + Math.max(350, Math.round((remain / (basePace * b.cfg.aggressiveness)) * 1000));
          const bBike = getBikeCfg(b.cfg.vehicleId);
          return {
            id: b.id,
            name: b.cfg.name,
            shortName: b.cfg.shortName,
            colorHex: b.cfg.colorHex,
            isPlayer: false,
            finished: b.finished,
            finishTimeMs: estMs,
            progress: b.progress,
            vehicleName: bBike?.name || b.cfg.title,
          };
        }),
      ];
      entries.sort((a, b) => a.finishTimeMs - b.finishTimeMs);
      racePodium = entries.map((e, i) => ({ ...e, rank: i + 1 }));
      const me = racePodium.find((e) => e.isPlayer);
      playerRank = me ? me.rank : 1;
      raceBonusStars = playerRank === 1 ? 25 : playerRank === 2 ? 12 : playerRank === 3 ? 5 : 0;
      if (playerRank === 1) this.store.recordRaceWin();
    }

    const totalCollectedStars = collectedStars + raceBonusStars;
    this.store.recordWorldResult(this.worldCfg.id, ratingStars, totalCollectedStars);

    const rank = this.isDrill
      ? null
      : this.store.recordRun({
        timeMs,
        correct: this.correctCount,
        total,
        stars: totalCollectedStars,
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
      collectedStars: totalCollectedStars,
      answerStars: this.answerStars,
      roadStars: this.roadStars,
      raceBonusStars,
      maxCombo: this.maxCombo,
      history: this.history,
      dda: this.dda,
      rank,
      racePodium,
      playerRank,
      overtakeCount: this.overtakeCount,
      elapsedSec: this.roundElapsed,
      timeMs,
    });
  }

  _raceBasePace() {
    if (this.store.speed === 'easy') return 0.148;
    if (this.store.speed === 'fast') return 0.235;
    return 0.188;
  }

  _getRaceStandings() {
    const total = this.questions.length || ROUND_SIZE;
    const list = [
      {
        id: 'player',
        name: '你',
        shortName: '你',
        colorHex: '#ffd166',
        isPlayer: true,
        progress: this.playerRaceProgress,
        ratio: Math.min(1, Math.max(0, this.playerRaceProgress / total)),
        finished: this.playerFinishTimeMs != null,
        finishTimeMs: this.playerFinishTimeMs,
        boosting: this.isFever || this.boostPadTimer > 0,
      },
      ...this.aiRacers.map((b) => ({
        id: b.id,
        name: b.cfg.name,
        shortName: b.cfg.shortName,
        colorHex: b.cfg.colorHex,
        isPlayer: false,
        progress: b.progress,
        ratio: Math.min(1, Math.max(0, b.progress / total)),
        finished: b.finished,
        finishTimeMs: b.finishTimeMs,
        boosting: b.boosting,
      })),
    ];
    list.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    list.forEach((r, i) => { r.rank = i + 1; });
    return list;
  }

  _updateRaceBots(dt) {
    if (!this.raceActive || !this.aiRacers.length) return null;
    if (this.raceAlertCooldown > 0) this.raceAlertCooldown = Math.max(0, this.raceAlertCooldown - dt);

    const total = this.questions.length || ROUND_SIZE;
    const stopZ = stopLine();
    let gateFrac = 0;
    if (this.activeGate) {
      if (this.activeGate.resolved) {
        gateFrac = 0.94;
      } else {
        gateFrac = Math.min(0.84, Math.max(0, (this.activeGate.z - GATE_SPAWN_Z) / (stopZ - GATE_SPAWN_Z)));
      }
    }
    const targetPlayerProg = Math.min(total, this.qIndex + gateFrac);
    this.playerRaceProgress = Math.max(this.playerRaceProgress, targetPlayerProg);

    const basePace = this._raceBasePace();
    const playerHesitating = (this.phase === 'await' && this.qTimer > 2.2) || !!this.blockedObstacle;

    this.aiRacers.forEach((bot, idx) => {
      if (!bot.finished) {
        const gap = this.playerRaceProgress - bot.progress; // >0 玩家领先
        let mul = bot.cfg.aggressiveness;
        let boosting = false;

        // 动态橡皮筋缠斗：领先太多对手开启涡轮猛追；落后太多对手微降速留出翻盘机会
        if (gap > 0.65) {
          mul *= 1 + Math.min(0.46, gap * 0.25) * bot.cfg.rubberBand;
          boosting = true;
        } else if (gap < -1.15) {
          mul *= Math.max(0.66, 1 + gap * 0.14);
        }

        // 玩家犹豫/撞路障时，机器人加速抢超！
        if (playerHesitating) {
          mul *= 1.18;
          boosting = true;
        }

        // 末段 4 关决战冲刺！
        if (bot.progress >= total - 4) {
          mul *= bot.cfg.sprintPower;
          boosting = true;
        }

        // 自然波浪节奏，让机器人之间也互相缠斗
        mul *= 1 + Math.sin(this.roundElapsed * 0.95 + idx * 2.2) * 0.08;

        const pace = basePace * mul;
        bot.progress = Math.min(total, bot.progress + pace * dt);
        bot.boosting = boosting;
        bot.speed = this.baseSpeed * (boosting ? 1.25 : 0.98);

        // 过整关里程碑时帅气起跳跨栏
        const curInt = Math.floor(bot.progress);
        if (curInt > bot.lastGateInt) {
          bot.lastGateInt = curInt;
          bot.jumpVy = 11.2;
        }

        if (bot.progress >= total) {
          bot.finished = true;
          bot.finishTimeMs = Math.round(this.roundElapsed * 1000);
        }
      } else {
        bot.boosting = true;
      }

      // 简易重力跳跃弧线
      if (bot.jumpY > 0 || bot.jumpVy > 0) {
        bot.jumpY += bot.jumpVy * dt;
        bot.jumpVy -= 30 * dt;
        if (bot.jumpY <= 0) {
          bot.jumpY = 0;
          bot.jumpVy = 0;
        }
      }

      // 与玩家的 3D 赛道相对 Z（负值在前方，正值在后方）
      const relZ = (this.playerRaceProgress - bot.progress) * 26;
      bot.relZ = Math.max(-52, Math.min(18, relZ));

      // 智能变道：并行超车时自动避开玩家车道，形成超燃并排飙车感！
      bot.laneTimer -= dt;
      if (Math.abs(bot.relZ) < 5.5 && bot.lane === this.lane) {
        const candidates = [0, 1, 2, 3].filter((l) => l !== this.lane);
        bot.lane = candidates[(idx + Math.floor(this.roundElapsed)) % candidates.length];
        bot.laneTimer = 2.0;
      } else if (bot.laneTimer <= 0) {
        const candidates = [0, 1, 2, 3].filter((l) => l !== this.lane || Math.abs(bot.relZ) > 7);
        bot.lane = candidates[Math.floor(Math.random() * candidates.length)];
        bot.laneTimer = 2.6 + Math.random() * 2.4;
      }
    });

    const standings = this._getRaceStandings();
    const rankMap = new Map(standings.map((s) => [s.id, s.rank]));
    this.aiRacers.forEach((b) => { b.rank = rankMap.get(b.id) || 2; });

    const newRank = rankMap.get('player') || 1;
    if (this.roundElapsed > 1.2 && newRank !== this.lastPlayerRank) {
      if (newRank < this.lastPlayerRank) {
        this.overtakeCount++;
        this.roadStars += 3;
        this.roundStars += 3;
        this.sound.playBoostPad();
        this.world3d.vfx.burst(LANE_X[this.lane], 1.5, -1.2, 20, [0xffd166, 0x5ef2ff, 0xff5d8f]);
        this.cb.onFloatingText(`🔥 反超！升至第 ${newRank} 名！+3★`, '#ffd166');
      } else if (newRank > this.lastPlayerRank && this.raceAlertCooldown <= 0) {
        this.raceAlertCooldown = 2.8;
        const ahead = standings.find((s) => s.rank === newRank - 1 && !s.isPlayer);
        if (ahead) {
          this.cb.onFloatingText(`⚡ ${ahead.name} 超越了你！快答题加速！`, '#ff5d8f');
        }
      }
    }
    this.lastPlayerRank = newRank;

    return this.aiRacers.map((b) => ({
      id: b.id,
      lane: b.lane,
      relZ: b.relZ,
      jumpY: b.jumpY,
      speed: b.speed,
      boosting: b.boosting,
      rank: b.rank,
      visible: b.relZ > -48 && b.relZ < 14,
    }));
  }

  getHudState() {
    // 倒计时条：只有在「停在牌前」时才有意义，其余阶段留空
    const limit = this.timeLimit;
    const timeLeft = this.phase === 'await' ? Math.max(0, limit - this.qTimer) : limit;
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
      race: this.raceActive && this.aiRacers.length
        ? {
          rank: this.lastPlayerRank,
          totalRacers: this.aiRacers.length + 1,
          finalSprint: this.qIndex >= (this.questions.length || ROUND_SIZE) - 4,
          racers: this._getRaceStandings(),
        }
        : null,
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
      const botStates = this.raceActive
        ? this.aiRacers.map((b, i) => ({
          id: b.id,
          lane: b.lane,
          relZ: -1.6 - i * 0.9,
          jumpY: 0,
          speed: 6,
          boosting: false,
          rank: i + 2,
          visible: true,
        }))
        : null;
      this.world3d.update(dt, time, { targetLane: this.lane, speed: 6, fever: false, botStates });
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
      const botStates = this._updateRaceBots(dt);

      this.world3d.update(dt, time, {
        targetLane: this.lane,
        speed: spd,
        fever: this.isFever,
        dashing: false,
        botStates,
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

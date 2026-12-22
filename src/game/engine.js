import { generateRoundQuestions, generateRoundQuestionsFromWords, buildQuestion, pickStudyWords } from '../data/questions.js';
import { LANE_X, LANE_COUNT } from '../world/toon.js';
import { SPEED_MAP, DEFAULT_SPEED_ID } from '../data/speeds.js';

// 单人骑行速度（世界单位/秒）由 data/speeds.js 给出：1 档 12.5 / 2 档 16 / 3 档 19。
// 赛道改成蜿蜒曲线后，19 在短波弯上甩得厉害，所以默认落在 1 档慢骑。
// 双人对战固定 2 档标准：两人同屏，速度必须一致才公平。
const DUEL_SPEED_ID = 'normal';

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

// 越过路上障碍（锥桶 / 路障）的起跳力度。
// 比栏高：h = v²/(2g)，v = 13.2、g = 30 → 约 2.9 米，路障顶才 1.36 米，
// 只要在窗口内起跳就能干净地飞过去；跳晚了仍然会撞上。
const OBSTACLE_JUMP_POWER = 13.2;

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

// 每局单词数：普通局固定 20 个词（约 3–4 分钟）。
// 早先是 15 词，一局偏短，孩子刚热起来就到站了；20 词仍然落在
// 小学生注意力的可控范围内，又让「这一局学到了什么」有实感。
export const ROUND_SIZE = 20;

// ── 挑战模式（原「无限模式」，2026-12-06 改名并定长 100 题）──
//
// 一局 100 题，默认 3 条命：答错一次扣一条，命耗尽这局提前结束。
// 路面偶尔摆一颗心，捡到 +1 条命（有上限，避免无限续命）。
// 题目从整本词库连续出题，**本局内不重复**：直到整本都出过才开新一轮。
// 走完 100 题 = 通关。
export const ENDLESS_START_LIVES = 3;
export const ENDLESS_QUESTIONS = 100;  // 挑战模式一局的题量上限
const ENDLESS_MAX_LIVES = 9;
const ENDLESS_BATCH = 40;             // 一次补多长的出题队列
// 整本词库出完之后开新一轮时，保留最近这么多词作黑名单，
// 免得「最后一个词」和「新一轮第一个词」又是同一批。
const ENDLESS_RECENT = 40;
// 续命机会的节奏：每 60 秒游戏时间才摆一颗心（开局先给一次），
// 而不是每道题都掷骰子 —— 按题给的时候大约十几秒就一颗，命根本不值钱。
const ENDLESS_HEART_INTERVAL = 60;
const ENDLESS_END_DELAY = 1.9;        // 命耗尽后停多久再弹结算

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

    // ── 双人对战（左右分屏）──
    // 每人一个独立引擎：各自的题序、进度与骑手。胜负由 DuelMatch 判定，
    // 这里只负责「把这一半的题跑完」。silent 用来关掉本题朗读：
    // 两人同屏时同时念两个词只会互相干扰，题面本身已经显示单词。
    this.isDuel = false;
    this.silent = false;
    this.recordLearning = true; // startWorld 会按模式重设（分屏对战不写进度）

    // ── 双人对战的「冰冻光圈」命中状态 ──
    //
    // 对手的宠物蓄满后会朝这边发射一枚冰环（见 duel.js）。命中后：
    //   · 车停住、世界不走、所有操作失效；
    //   · 但本局计时照走 —— 2 秒白给就是这一下攻击的全部代价；
    //   · 本题作答计时不走 —— 被冻住不该再被判超时。
    this.frozen = 0;      // 剩余冻结秒数
    this.frozenTotal = 0; // 本次冻结的总时长（HUD 画倒计时用）

    this.lane = 1; // 0..LANE_COUNT-1
    // 本局速度档：开局时定下，局中改设置不会影响已经开始的这一局
    this.speedId = DEFAULT_SPEED_ID;
    this.baseSpeed = SPEED_MAP[this.speedId];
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

    // ── 撞击的「第一拍」──
    //
    // impactStop > 0 时世界几乎停住（0.06×），让撞击真正被看见：先有动能，
    // 再冻结/退回。撞栏的栏板退回动作也推迟到这一拍结束（pendingGateReturn），
    // 否则「撞上」和「牌被抽走」是同一帧，看起来像没撞到东西。
    this.impactStop = 0;
    this.pendingGateReturn = null;
    // 本局是否已经讲过「撞栏了怎么办」：教学只说一次，之后只报事件。
    this.crashTaught = false;

    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.nextGateDelay = 0;

    // ── DDA：局内节奏（目标准确率 85%–95%，与出题难度同一区间）──
    //
    // 注意分工：局内 DDA 只调「车开多快 / 答题时间多长」，不改题目本身；
    // 题目难度由 store.getDifficulty() 跨局调整（见 questions.js）。
    // 两者共用同一个目标区间，才不会一个往东一个往西。
    this.recent = [];      // 最近的作答结果
    this.dda = 0;          // -1 .. +1，0 = 标称难度

    // ── 挑战模式 ──
    this.endless = false;
    this.lives = ENDLESS_START_LIVES;
    this.maxLives = ENDLESS_MAX_LIVES;
    this.endlessQueue = [];     // 还没出题的词
    this._endlessSeen = new Set(); // 本局已经出过的词 id（整局不重复）
    this._endlessRecent = [];   // 最近出过的词 id（新一轮开头的黑名单）
    this.endlessEndTimer = 0;   // > 0：命已耗尽，正在等待结算
    this.endlessFatal = false;  // 本局是否结束在「致命的那一题」上
    this.nextHeartAt = 0;       // 下一次允许摆生命道具的局内时间（秒）
    this.difficulty = 0.45;     // 本局出题难度（挑战模式逐题出题时要用）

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
    this.isDuel = Boolean(opts.duel);
    // 挑战模式与分屏对战互斥：对战要两边同题同量，挑战模式是单人长局。
    this.endless = Boolean(opts.endless) && !this.isDuel;
    this.silent = Boolean(opts.silent);
    // 分屏对战不写共享学习进度：两个玩家同时答同一批词，
    // 会把同一个词的 Leitner 盒子推两次、错题也按两人叠加，进度会失真。
    // 星星同理（钱包是同一个），所以只保留本局计数用于界面显示。
    this.recordLearning = !this.isDuel;
    this.world3d.setWorldTheme(worldCfg);
    this.world3d.setMode('ride');
    this.world3d.clearEntities();
    this._clearSpeakTimers();
    // 结算页点过「重听」后马上再开一局：上一条录音/朗读还在响，
    // 先掐掉，别让它拖到第一题。
    this.sound.cancelSpeak?.();

    // 题目来自当前选中的词库，与场景主题解耦。普通局 20 词。
    this.bank = this.store.currentBank;
    const count = opts.count || ROUND_SIZE;
    // 跨局自适应难度：单人 / 分屏对战 / 挑战模式各用各的（见 store.getDifficulty）。
    // 挑战模式单独一档：它有命数兜底、长度 100 题，准确率尺度和固定 20 题不同，
    // 混进 'solo' 会让一局早死把普通局的难度也拉低。
    const modeKey = this.isDuel ? 'duel' : this.endless ? 'endless' : 'solo';
    const difficulty = typeof opts.difficulty === 'number'
      ? Math.max(0, Math.min(1, opts.difficulty))
      : (this.store.getDifficulty?.(modeKey) ?? 0.45);
    this.difficulty = difficulty;

    if (this.endless) {
      // 挑战模式：不预生成题单，开局后逐题从队列里取（见 _nextEndlessQuestion）。
      this.questions = [];
      this.isDrill = false;
      this.endlessQueue = [];
      this._endlessSeen = new Set();
      this._endlessRecent = [];
    } else if (Array.isArray(opts.questions) && opts.questions.length) {
      // 双人对战：题目由 DuelMatch 统一生成，这里只接自己那一份次序。
      // 每个引擎必须拿独立的数组 —— 局内救赎会替换数组槽位。
      this.questions = opts.questions.slice();
      this.isDrill = false;
    } else if (opts.drillMistakes) {
      // 按结算卡顺序精确复练，不用历史词或新词凑数。
      const examWords = this.store.examWords;
      const byId = new Map(examWords.map(w => [w.id, w]));
      const ids = opts.drillIds || this.store.getMistakeIds();
      const chosen = [...new Set(ids)].map(id => byId.get(id)).filter(Boolean);
      this.questions = generateRoundQuestionsFromWords(chosen, examWords, this.store, chosen.length, { difficulty });
      this.isDrill = true;
    } else {
      this.questions = generateRoundQuestions(this.bank.words, this.store, count, { difficulty, daily: true });
      this.isDrill = false;
    }

    this.qIndex = 0;
    this.activeGate = null;
    this.crashCount = 0;
    // 开局就把前几题的录音拉下来：倒计时那 1.85 秒正好用来下载
    this._preloadUpcomingAudio();

    this.lane = 1;
    // 双人对战固定标准档：两人同屏，速度一致才公平；单人（含挑战）用玩家选的档
    this.speedId = this.isDuel
      ? DUEL_SPEED_ID
      : (SPEED_MAP[this.store.speed] ? this.store.speed : DEFAULT_SPEED_ID);
    this.baseSpeed = SPEED_MAP[this.speedId] || SPEED_MAP[DEFAULT_SPEED_ID];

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
    this.impactStop = 0;
    this.pendingGateReturn = null;
    this.crashTaught = false;
    this.frozen = 0;
    this.frozenTotal = 0;
    this.history = [];
    this.nextGateDelay = 0;

    // 挑战模式：生命从 ENDLESS_START_LIVES 条重新开始，等待结算的计时也要清掉
    this.lives = ENDLESS_START_LIVES;
    this.endlessEndTimer = 0;
    this.endlessFatal = false;
    // 开局先给一次续命机会（t = 0），之后每 60 秒一次
    this.nextHeartAt = 0;

    this.recent = [];
    // 局内节奏从「上一局学到的难度」出发，而不是每次都从 0 开始：
    // 否则每局前 5 题都要重新摸索一遍孩子的水平，开局总是过难或过易。
    this.dda = opts.dda ?? (difficulty - 0.45) * 1.2;
    this.redemptions = [];

    this.phase = 'approach';
    this.qTimer = 0;
    this.lastAnswerMs = 0;
    this.roundElapsed = 0;

    this.state = 'countdown';
    this.countdownTimer = 1.85;
    this.lastCountdownNum = 4;
    this.noBgm = Boolean(opts.noBgm);

    if (opts.autoStart) {
      // 双人对战：倒计时由 DuelMatch 统一驱动，两个引擎在同一帧开跑。
      this.state = 'riding';
      this._spawnNextGate();
    } else {
      this.state = 'countdown';
    }

    this.cb.onHudUpdate(this.getHudState());
  }

  pause() {
    if (this.state === 'riding') {
      // 生命耗尽后的结算等待不接受暂停：马上就要弹结算，暂停只会多一层遮罩
      if (this.endlessEndTimer > 0) return;
      this.state = 'paused';
      this._clearSpeakTimers();
      // 正在念的那一遍也要掐掉：不掐的话暂停遮罩后面还在念，回来后
      // resume() 又念一遍，两遍叠在一起，等回到题面时听到的是半句。
      this.sound.cancelSpeak?.();
      if (!this.noBgm) this.sound.stopBgm();
    }
  }

  resume() {
    if (this.state === 'paused') {
      this.state = 'riding';
      if (!this.noBgm) this.sound.startBgm(this.isFever);
      // 暂停期间可能已经忘了题面，回来后立刻重读一遍
      if (this.activeGate && !this.activeGate.resolved) this._speakCurrentWord();
    }
  }

  stop() {
    this.state = 'idle';
    this._clearSpeakTimers();
    this.sound.cancelSpeak?.();
    if (!this.noBgm) this.sound.stopBgm();
    this.world3d.clearEntities();
    this.activeGate = null;
    this.impactStop = 0;
    this.pendingGateReturn = null;
    this.frozen = 0;
    this.frozenTotal = 0;
  }

  /** 重开上一局（暂停页 / 结算页的「再骑一局」）：保留题量与对战配置 */
  restart() {
    if (this.worldCfg) this.startWorld(this.worldCfg, this.lastOpts);
  }

  get isFrozen() {
    return this.frozen > 0;
  }

  /**
   * 被对手的宠物冰冻光圈命中（只有分屏对战会调用）。
   *
   * 冻结不是「扣分」而是「烧时间」：这 2 秒里比赛时钟照走，车却一步没动，
   * 所以它作为攻击道具才成立。已经冻着时只取更长的那一段，不叠加。
   *
   * @param {number} seconds 冻结秒数
   * @returns {boolean} 是否生效
   */
  freeze(seconds = 2) {
    if (!this.isDuel || this.state !== 'riding') return false;
    // 正在跨栏（人在空中、栏正从脚下掠过）时不冻：这一刻把世界按住，
    // 解冻后栏会从落地的骑手身上穿过去。这一发退回给发射方，下一帧再打。
    if (this.phase === 'clearing') return false;
    const sec = Math.max(0.4, Math.min(5, Number(seconds) || 2));
    this.frozen = Math.max(this.frozen, sec);
    this.frozenTotal = Math.max(this.frozenTotal, this.frozen);
    this.pendingJump = false;
    // 冰环砸中的那一拍：轻微震动 + 骑手发抖，很轻 —— 大震留给撞栏
    this.world3d.shake(0.12, { duration: 0.26, roll: 0.02 });
    this.world3d.rider.triggerWobble();
    this.world3d.vfx.burst(LANE_X[this.lane], 1.4, -1.2, 30,
      [0xd8f6ff, 0x9fe8ff, 0xffffff, 0x6fd8ff],
      { up: 1.6, upSpread: 3.0, out: 4.4, vz: -1.0, size: 0.65, life: 0.8 });
    this.cb.onFloatingText?.('❄ 被冻住了！', '#0d7fa3');
    return true;
  }

  /**
   * 当前进度（题数，含当前题的小数部分）。
   *
   * qIndex 是已完成题数，再按当前阶段补 0–1：驶来阶段走得最远（0–0.6），
   * 停靠答题按剩余时间推进，跨栏/已判定接近 1。分屏时两侧进度条共用这把尺子。
   */
  get playerProgress() {
    const base = Math.min(this.qIndex, this.questions.length || ROUND_SIZE);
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

  /**
   * 撞击用镜头震动：开了「减弱动效」时只保留 20% 幅度（WCAG 2.3.3）。
   * 答对的小震动不走这里，它本来就只有 0.08。
   */
  _impactShake(amount, opts) {
    const scale = this.store?.reducedMotion ? 0.2 : 1;
    this.world3d.shake(amount * scale, opts);
  }

  get currentSpeed() {
    if (this.state !== 'riding') return 0;
    // 挑战模式生命耗尽：结算前的最后一两秒原地停住，让正解留在画面里。
    if (this.endlessEndTimer > 0) return 0;
    // 被对手冻住：车完全停下，屏幕上的冰霜层在倒数（见 duelUi / styles.css）。
    // 排在 impactStop 之前：冰冻的「停住」要比撞击的那 0.1 秒更彻底。
    if (this.frozen > 0) return 0;
    // 撞击顿帧：撞上那一瞬世界几乎停住（约 0.1 秒），先让「撞」被看见，
    // 再进入冻结（答题）或减速。必须排在 await 判断之前，否则冻结会吃掉这一拍。
    if (this.impactStop > 0) return this.baseSpeed * 0.06;
    // 停在栏前或撞上障碍物挡路：世界冻结（必须换道绕开障碍，或选对车道才能通行）。
    // 判定后也不立刻起步：camHold 期间保持静止，让正解栏板留在画面里看清。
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
    // 冻住了：方向键也不认，否则「被控制住」这件事只停留在画面上
    if (this.frozen > 0) return;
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
    if (this.frozen > 0) return;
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
    const timedOut = Boolean(opts.timedOut);
    const firstCrashOfRound = !this.crashTaught;
    const attemptSec = Math.min(this.qTimer, this.timeLimit);
    this.crashTaught = true;
    gate.markCrashed(laneIdx, timedOut ? '超' : '撞');

    // 错题只记一次：第一次撞进错题本，之后再撞同题不重复记。
    if (!gate.crashPenalized) {
      gate.crashPenalized = true;
      gate.firstCrashPicked = gate.question.options[laneIdx]?.label || '';
      if (this.recordLearning) this.store.recordWordResult(gate.question.wordItem.id, false, gate.question.mode);
      this._scheduleRedemption(gate.question.wordItem);
      this.crashCount++;
      this.combo = 0;
      this.feverCharge = 0;
    }

    // 挑战模式：每一次撞栏 / 超时都扣一条命。不是「每道题扣一次」——
    // 同一道题反复猜，每次猜错都要付出代价，这才对得上「一条命一次机会」。
    if (this.endless) this.lives = Math.max(0, this.lives - 1);
    const outOfLives = this.endless && this.lives <= 0;

    // 题不解算，也不往前推：世界冻结，直到玩家换到正确车道。
    this.phase = 'await';
    this.qTimer = 0;
    this.clearTimer = 0;
    this.pendingJump = false;
    this.world3d.rider.landNow();
    this.world3d.rider.triggerWobble();

    if (timedOut) {
      // 超时不是物理撞击：不抖镜头、不扬尘、不顿帧，也不会有栏板被「撞退」
      // 的那一拍。只用琥珀色胶囊 + 秒表说清楚发生了什么。
      this.sound.playWrong();
      this._speakCurrentWord();
    } else {
      // 撞栏：三拍。
      //   拍 1 顿帧 + 强震动 + 方向翻滚 + 贴地尘土；
      //   拍 2 栏板回弹（由 WordGate.markCrashed 启动）；
      //   拍 3 短句胶囊（一次性教学）。
      // 退回停靠线要等顿帧结束才执行（见 update 的 impactStop），
      // 否则「撞上」和「牌被抽走」是同一帧，看起来像没撞到东西。
      this.pendingGateReturn = { gate, stopZ: stopLine() };
      this.impactStop = Math.max(this.impactStop, 0.13);

      // 翻滚方向 = 从当前车道往正解方向歪，身体能感觉到「撞偏了哪边」。
      const dir = Math.sign(gate.question.answerIndex - laneIdx) || 1;
      this._impactShake(0.5, { duration: 0.42, roll: -dir * 0.05 });
      this.world3d.vfx.burst(LANE_X[laneIdx], 1.1, -2.2, 16,
        [0xefe6d6, 0xd8c7ac, 0xa9554b, 0x7a3e36],
        { up: 0.6, upSpread: 1.8, out: 3.4, vz: -1.2, size: 0.55, life: 0.5 });
      this.sound.playWrong();
    }

    // 文字退成第二通道：短句 + 一次性教学。
    // 之前是一整句「答错啦！停在原地，换条道再试」压在屏幕下方 —— 玩家
    // 这时眼睛在路面选新道，根本不会去读。长解释只在本局第一次出现。
    let feedback;
    if (this.endless) {
      feedback = {
        correct: false,
        tone: timedOut ? 'time' : 'hit',
        icon: timedOut ? 'ic-stopwatch' : 'ic-heart',
        title: outOfLives ? '生命耗尽' : '生命 -1',
        // 还有命：告诉他剩几条、继续换道；没命了：把正解写清楚再结算
        detail: outOfLives
          ? `正解 ${gate.question.options[gate.question.answerIndex].label}`
          : `${this.lives} 条命 · 换条道再跳`,
      };
      this.cb.onFloatingText?.('生命 -1', '#ff5c8a');
    } else if (timedOut) {
      feedback = {
        correct: false,
        tone: 'time',
        icon: 'ic-stopwatch',
        title: '超时了',
        detail: firstCrashOfRound ? '换条道找到正确答案' : '',
      };
    } else {
      feedback = {
        correct: false,
        tone: 'hit',
        icon: 'ic-bolt',
        title: '撞上了',
        detail: firstCrashOfRound ? '换条道，再跳一次' : '',
      };
    }
    this.cb.onFeedback?.(feedback);

    if (outOfLives) {
      // 最后一撞：把正解亮出来（结算前还能看一眼答案），这一题计入本局，
      // 然后原地停住等结算 —— 别让世界继续滚，那会像什么都没发生。
      gate.reveal(laneIdx);
      this.phase = 'resolved';
      this.pendingGateReturn = null;
      this.impactStop = Math.max(this.impactStop, 0.1);
      this.camHold = Math.max(this.camHold, ENDLESS_END_DELAY * 0.8);
      this.history.push({
        wordItem: gate.question.wordItem,
        correct: false,
        picked: gate.firstCrashPicked || gate.question.options[laneIdx]?.label,
        ms: Math.round(attemptSec * 1000),
        mode: gate.question.mode,
      });
      this.endlessFatal = true;
      this.endlessEndTimer = ENDLESS_END_DELAY;
      this.nextGateDelay = 0;
      this.cb.onAnswerPhase?.('resolved');
      this.cb.onHudUpdate(this.getHudState());
      return;
    }

    this.cb.onAnswerPhase?.('await');
  }

  /** 本题作答上限：连错时 DDA 放宽，避免越错越急 */
  get timeLimit() {
    // 跟不上时放宽作答时限（最多 +40%），给「想清楚」留时间；
    // 这是准确率兜底：卡在 12 秒边界上的孩子，多几秒就能答对。
    return TIME_LIMIT * (1 - Math.min(0, this.dda) * 0.4);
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
    // 冻住了：按键不认，等解冻后世界恢复再操作
    if (this.frozen > 0) return false;

    // 撞击顿帧是表演时间：这 0.1 秒不接输入，否则玩家会以为「按了没反应」
    // 再连按，撞栏提示就变成噪音。
    if (this.impactStop > 0) return false;

    if (this.blockedObstacle) {
      this.world3d.rider.triggerWobble();
      this.sound.playWrong();
      this.cb.onFloatingText('前方有障碍，请先换道！', '#ff7b00');
      return false;
    }

    // 停稳了：立刻跳
    if (this.phase === 'await') return this._launchJump();

    // 障碍在正前方：按跳直接起跳越过它（不是给栏排预跳）。
    // 换道同样能躲开 —— 「跳过」和「躲避」两条路都留给玩家当场选。
    if (this.phase === 'approach' && this.world3d.extras?.hasObstacleAhead?.(this.lane)) {
      if (this.world3d.rider.triggerJump(OBSTACLE_JUMP_POWER)) {
        this.sound.playJump();
        this.cb.onFloatingText('跳过障碍！', '#5ef2ff');
        return true;
      }
      return false;
    }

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
    // 分屏对战不自动朗读：两人同时念两个词只会互相干扰，题面已显示单词。
    if (this.silent) return Promise.resolve();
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
   * 提前把接下来几题的录音拉下来。
   *
   * 不预载的话，第一遍朗读要等 mp3 下载 + 解码完成才开口，题面已经出现
   * 半秒了声音才来；孩子会以为「这题没声音」，然后按重听键，又多等一次。
   */
  _preloadUpcomingAudio() {
    if (this.silent) return;
    const paths = [];
    for (let i = this.qIndex; i < Math.min(this.questions.length, this.qIndex + 3); i++) {
      const p = this.questions[i]?.wordItem?.audio;
      if (p) paths.push(p);
    }
    // 挑战模式的题面是逐题现取的，队列里只有词条；录音路径同样可以先拉。
    if (this.endless && Array.isArray(this.endlessQueue)) {
      for (let i = 0; i < Math.min(3, this.endlessQueue.length); i++) {
        const p = this.endlessQueue[i]?.audio;
        if (p) paths.push(p);
      }
    }
    this.sound.preloadAudio?.(paths);
  }

  /**
   * 挑战模式：补一批候选词进队列。
   *
   * 出题队列不是「把整本词库一次性排好」：那样每个孩子都会从同一个词开始。
   * 这里按记忆曲线和难度取一批（pickStudyWords），并跳过**本局已经出过**的词，
   * 队列见底再补 —— 于是整本词库会被一轮轮轮着考，一局之内不会重复。
   */
  _refillEndlessQueue() {
    const words = this.bank?.words?.length ? this.bank.words : this.store.examWords;
    if (!words.length) return;

    // 本局出过的词在选词阶段就排除，而不是先挑再过滤：过滤会把「到期复习」
    // 的名额浪费在刚出过的词上，队列随即见底。
    // 也排除还在队列里、等待出题的那批，免得补一批时和上一批撞车。
    let taken = new Set([...this._endlessSeen, ...this.endlessQueue.map((w) => w.id)]);

    // 整本词库本局都快出完了 → 开新一轮。只保留最近 ENDLESS_RECENT 个词作
    // 黑名单，避免「上一个词」紧跟着再来一次。1716/3109 词，正常一局打不到这里。
    if (words.length - taken.size < ENDLESS_BATCH) {
      this._endlessSeen = new Set(this._endlessRecent);
      taken = new Set([...this._endlessSeen, ...this.endlessQueue.map((w) => w.id)]);
    }

    let picked = pickStudyWords(words, this.store, ENDLESS_BATCH, 8, this.difficulty, taken);

    // 挑战模式要求「题目永远接得上」：排除窗口一收紧，可用词可能一次不足。
    // 这时按记忆曲线放回「在学但已出过」的词，仍然跳过已掌握且未到期的词；
    // 只有整本词库都被掌握时（极罕见）才退回全量随机，保证队列不卡住。
    if (picked.length < ENDLESS_BATCH) {
      const now = Date.now();
      const have = new Set(picked.map((w) => w.id));
      const free = words.filter((w) => !taken.has(w.id) && !have.has(w.id));
      const notMastered = free.filter((w) => {
        if (!this.store.isMastered?.(w.id)) return true;
        const sc = this.store.getSched?.(w.id);
        return (Number(sc?.due) || 0) <= now; // 到期的熟词允许复习
      });
      const pool = notMastered.length ? notMastered : free;
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      picked = picked.concat(pool.slice(0, ENDLESS_BATCH - picked.length));
    }

    this.endlessQueue.push(...picked);
  }

  /** 取下一道挑战模式的题（字典序/队列都空了就返回 null，由调用方收尾） */
  _nextEndlessQuestion() {
    for (let tries = 0; tries < 12; tries++) {
      if (this.endlessQueue.length < 4) this._refillEndlessQueue();
      const item = this.endlessQueue.shift();
      if (!item) return null;

      // 本局出过的词整局不再出（见 _refillEndlessQueue）；最近 40 个留作
      // 整本出完、开新一轮时的黑名单。
      this._endlessSeen.add(item.id);
      this._endlessRecent.push(item.id);
      if (this._endlessRecent.length > ENDLESS_RECENT) {
        this._endlessRecent.splice(0, this._endlessRecent.length - ENDLESS_RECENT);
      }

      // 干扰项池用整场考试：挑战模式不限定在小词表里，选项不能越出这套词
      const q = buildQuestion(item, this.store.examWords, this.store, { difficulty: this.difficulty });
      if (q && q.options?.length >= 2) return q;
      // 极少数词凑不齐选项（如短语的拼写题）：跳过，别让这一帧卡住
    }
    return null;
  }

  /**
   * 换车道没有次数限制，但作答期间不许再「冲刺跳过题目」——
   * 旧版的冲刺是给边骑边答挤出读题时间用的，现在车会停下等，用不上了。
   */
  _spawnNextGate() {
    if (this.endless) {
      // 挑战模式：每一题都是现取的，最多出到 ENDLESS_QUESTIONS 题。
      // 走满就按「通关」收尾，而不是等生命耗尽。
      if (this.qIndex >= ENDLESS_QUESTIONS) {
        this._finishRound();
        return;
      }
      const next = this._nextEndlessQuestion();
      if (!next) {
        this._finishRound();
        return;
      }
      this.questions.push(next);
    } else if (this.qIndex >= this.questions.length) {
      this._finishRound();
      return;
    }

    const q = this.questions[this.qIndex];
    // 挑战模式的第 100 题也是终点门：走完它才算通关
    const isBoss = this.endless
      ? this.qIndex === ENDLESS_QUESTIONS - 1
      : this.qIndex === this.questions.length - 1;
    const gate = this.world3d.spawnGate(q, GATE_SPAWN_Z, isBoss);
    this.activeGate = gate;

    if (isBoss) {
      this.cb.onFloatingText('🏆 终点冲刺门！', '#ffd166');
    }

    // Spawn rich track elements along the approach (tighter & livelier!)
    // 路上道具：星线只占一条道，障碍落在其它道 —— 跳过 / 换道躲开都由玩家选。
    const starLane = Math.floor(Math.random() * LANE_COUNT);

    const roll = Math.random();
    // 每条星线 2 颗（原来 3 颗）：一局 20 题共 40 颗，单颗打底 5 星，
    // 每对另加 5 星，非狂热满额 300 星；拾取率直接决定收入高低 —— 星星要「抢」到才值钱。
    if (roll < 0.34) {
      this.world3d.extras.spawnRamp(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 2, true);
    } else if (roll < 0.64) {
      this.world3d.extras.spawnBoostPad(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 2, false);
    } else {
      this.world3d.extras.spawnStarLine(starLane, -22, 2, false);
    }

    // 障碍：80% 的路牌前有 1 个，其中 22% 再补 1 个（两条不同的道）。
    // 一律避开星线所在道：抢星和躲障碍各占一条路，不互相抢注意力。
    // 锥桶 / 路障按 55 / 45 出，两种都能跳过，也都能换道躲开。
    const obstacleLanes = [];
    if (Math.random() < 0.8) {
      const lanes = [0, 1, 2, 3].filter((l) => l !== starLane);
      const first = lanes[Math.floor(Math.random() * lanes.length)];
      const picks = [first];
      if (Math.random() < 0.22) {
        const rest = lanes.filter((l) => l !== first);
        picks.push(rest[Math.floor(Math.random() * rest.length)]);
      }
      picks.forEach((lane, i) => {
        const z = i === 0 ? -28 : -37;
        obstacleLanes.push(lane);
        if (Math.random() < 0.55) this.world3d.extras.spawnCone(lane, z);
        else this.world3d.extras.spawnBarrier(lane, z);
      });
    }

    // 挑战模式：每 60 秒游戏时间才摆一颗生命（开局先给一次），
    // 不再按「每道题掷骰子」—— 那样十几秒就一颗，命太不值钱。
    // 生命要落在没有障碍的道上：捡命是好事，不该因为同一道前面有个路障
    // 变成「看得见、吃不到」。
    if (this.endless && this.roundElapsed >= this.nextHeartAt) {
      const freeLanes = [0, 1, 2, 3].filter((l) => l !== starLane && !obstacleLanes.includes(l));
      // 不管这一颗有没有真的摆出来（命满 / 四道都被占），都把下一次推后一分钟，
      // 否则命满时攒下的「欠账」会在掉命后立刻补刷一颗。
      this.nextHeartAt = this.roundElapsed + ENDLESS_HEART_INTERVAL;
      if (this.lives < this.maxLives && freeLanes.length) {
        const heartLane = freeLanes[Math.floor(Math.random() * freeLanes.length)];
        this.world3d.extras.spawnHeart(heartLane, -33);
      }
    }

    // PK 道具箱：每 3 题出现一次，捡到后按 S / 小键盘 5 使用。
    // 道具箱与星线/障碍错开，避免同一段路上叠太多视觉焦点。
    if (this.isDuel && this.qIndex > 0 && this.qIndex % 3 === 0) {
      this.world3d.extras.spawnItemBox(Math.floor(Math.random() * LANE_COUNT), -40);
    }

    // 新题：从头开始计时，进入「驶来」阶段
    this.phase = 'approach';
    this.qTimer = 0;
    this.lastAnswerMs = 0;
    // 上一题的预跳不能带到新题上：那等于帮孩子白跳一次
    this.pendingJump = false;

    // 分屏对战不朗读：两人同时念两个词只会互相干扰（题面已显示单词）
    if (!this.silent) {
      // 先把下一两题的录音挂上加载，题面出现时才能几乎立刻开口
      this._preloadUpcomingAudio();
      if (q.speakText) this._autoSpeak(q);
    }
    this.cb.onQuestionChange(q, this.qIndex + 1, this.endless ? ENDLESS_QUESTIONS : this.questions.length, isBoss);
    this.cb.onAnswerPhase?.('approach');
  }

  /**
   * 把答错的词排进「当场救赎」队列：3 题后以同一题型重现。
   *
   * 双人对战不做救赎：它会替换掉本局后面的某一道题，两个人的题单就会
   * 分叉 —— 而这一模式的规则是「同一套题，只有顺序不同」。
   */
  _scheduleRedemption(wordItem) {
    // 挑战模式也不做救赎：题单是逐题现取的，没有「后面第 3 题」可以替换；
    // 答错的词本来就会被记忆曲线排到后面。
    if (this.isDuel || this.endless || this.isDrill) return;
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
      if (taken || !victim || victim.mode === 'zh_word') continue;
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
    const unverified = timedOut && !crashedBefore && this.recordLearning;
    const firstTryCorrect = correct && !crashedBefore && !unverified;

    // 本题真实作答耗时：从「停稳」到「提交」，不含驶来的那段路
    const answerTime = Math.min(this.qTimer, this.timeLimit);
    this.lastAnswerMs = Math.round(answerTime * 1000);

    gate.reveal(this.lane);
    if (q.mode === 'zh_word' && !this.silent && !unverified) this.sound.speak(q.wordItem.word, q.wordItem.audio);

    // 关键闭环修复：如果这道题之前撞过栏，重跳选对只算「当场纠错放行」，
    // 不再把 Leitner 盒子拉回 1、不计入首次答对数，并如实写入错题历史。
    if (!crashedBefore && !unverified && this.recordLearning) {
      const practice = this.history.some(h => h.wordItem.id === q.wordItem.id);
      this.store.recordWordResult(q.wordItem.id, correct, q.mode, { practice });
    }
    this.history.push({
      wordItem: q.wordItem,
      correct: firstTryCorrect,
      unverified,
      picked: crashedBefore ? gate.firstCrashPicked : q.options[this.lane]?.label,
      ms: this.lastAnswerMs,
      mode: q.mode,
    });

    // ── DDA：滚动正确率 → 局内节奏（按首次作答准确率算）──
    //
    // 目标区间 85%–95%：高于 95% 才提速（加难），低于 85% 就放慢（给脚手架）。
    // 之前的目标是 75%–85%，和新的出题难度区间对不上 —— 会出现
    // 「题目在降难，车速却在提速」的互相抵消。
    this.recent.push(firstTryCorrect ? 1 : 0);
    if (this.recent.length > 10) this.recent.shift();
    if (this.recent.length >= 5) {
      const acc = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
      if (acc > 0.95) this.dda = Math.min(1, this.dda + 0.2);
      else if (acc < 0.85) this.dda = Math.max(-1, this.dda - 0.1);
      else this.dda *= 0.9;
    }

    if (firstTryCorrect) {
      this.correctCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      // 分屏对战：宠物冰冻光圈的充能（充多少、什么时候发由 duel.js 管）。
      // 只有「首次答对」算数 —— 撞栏后再改对本来就不计入连击。
      this.cb.onPerfect?.();

      const isBoss = Boolean(gate.isBoss);

      // P1 核心激励：首次一击命中直接奖励星星（题型越深、连击/Fever/终点门奖励越高）
      // 数值整体 ×5：一局收入约 300 颗，商店价格按「局」定价（见 data/customization.js）
      const tierStars = q.mode === 'spell_gap' ? 20 : q.mode === 'listen_zh' ? 15 : 10;
      const earnedStars = tierStars + (this.isFever ? 5 : 0) + (isBoss ? 15 : 0);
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

      // 连击 3/6/9/12 或冲刺门：放完整绝招（专属动作 + 名字横幅 + 屏幕层）。
      // 其余首次答对只放小绝招 —— 常驻有小反馈，大场面留给连击。
      const fx = this.world3d.rider.fx;
      const fullUlt = Boolean(fx) && ((this.combo % 3 === 0) || isBoss);

      this.world3d.rider.triggerCheer();
      this.world3d.shake(isBoss ? 0.22 : 0.08);
      if (fullUlt) {
        this.world3d.playUltimate();
        this.sound.playUltimate(fx?.tier || 1);
        this.cb.onUltimate?.(fx, isBoss);
      } else if (fx) {
        this.world3d.playMini();
      } else {
        // 没有绝招配置的骑手（历史动物角色）保留原来的彩纸
        this.world3d.vfx.burst(LANE_X[this.lane], 2.2, -0.5, isBoss ? 68 : 36);
      }
      this.sound.playCorrect(this.combo);

      this.cb.onFloatingText(isBoss ? `🏆 冲线！+${earnedStars} ⭐` : `✓ +${earnedStars} ⭐`, '#2ec46a');
      this.nextGateDelay = isBoss ? 1.5 : RIDE_OUT;
    } else if (unverified) {
      this.cb.onFloatingText('超时通过 · 下次再试', '#38b6ff');
      this.nextGateDelay = RIDE_OUT;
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
      if (!this.silent) {
        // 答错后补念一遍正解。必须挂进 _speakTimers：暂停 / 换题 / 结算
        // 时能一起清掉，不会在下一题出现后再冒出上一题的词。
        const entry = { timer: null };
        entry.timer = setTimeout(() => {
          this._speakTimers = this._speakTimers.filter((x) => x !== entry);
          if (this.state === 'riding') this.sound.speak(q.wordItem.word, q.wordItem.audio);
        }, 280);
        this._speakTimers.push(entry);
      }

      if (timedOut) {
        this.cb.onFeedback({
          correct: false,
          tone: 'time',
          icon: 'ic-stopwatch',
          title: '超时了',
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
    // 结算卡出现时别再念题：上一题的最后一遍可能还没播完
    this.sound.cancelSpeak?.();
    // 结算前清掉可能还挂着的倒计时/暂停遮罩，避免盖住结算卡
    this.cb.onCountdown(null);
    document.getElementById('pause-overlay')?.classList.add('hidden');
    // 挑战模式走满 100 题 = 通关，这是真正的胜利，值得号角与撒花
    const challengeClear = this.endless && !this.endlessFatal && this.qIndex >= ENDLESS_QUESTIONS;
    if (!this.noBgm) {
      this.sound.stopBgm();
      // 命耗尽提前结束不放通关号角；普通局 / 挑战通关都庆祝
      if (!this.endless || challengeClear) this.sound.playWin();
    }

    // 挑战模式：题目是逐题现取的，questions.length 只等于已出过的题数；
    // 若结束在「致命的那一题」上，qIndex 还没往前推，要手工补 1。
    const total = this.endless
      ? Math.min(this.qIndex + (this.endlessFatal ? 1 : 0), ENDLESS_QUESTIONS)
      : this.questions.length;
    // 星级：普通局按正确率换算；挑战局按「走到第几题」，
    // 100 题走满才算 3 星，过半 2 星 —— 有命数兜底，正确率天然偏高，
    // 按比例算人人 3 星就没有意义了。
    const ratingStars = this.endless
      ? (challengeClear ? 3 : total >= ENDLESS_QUESTIONS / 2 ? 2 : 1)
      : (this.correctCount >= Math.ceil(total * 0.9) ? 3
        : this.correctCount >= Math.ceil(total * 0.6) ? 2
          : 1);
    // 路上的星星直接入账（货币）：后续用来换道具。
    // 一局的星级 + 收集的星星只影响钱包和场景最佳，不参与排名。
    const collectedStars = this.roundStars;

    if (this.recordLearning) {
      this.store.recordWorldResult(this.worldCfg.id, ratingStars, collectedStars);
    }

    // 自适应难度：各模式各调各的（错题专练不调：全是错题，准确率天然低）。
    // 双人模式由 DuelMatch 用两人的综合准确率单独调。
    if (!this.isDrill && !this.isDuel) {
      this.store.noteRoundAccuracy?.(
        this.correctCount / Math.max(1, total),
        this.endless ? 'endless' : 'solo',
      );
    }

    const timeMs = Math.round(this.roundElapsed * 1000);

    // 普通局按首答正确数排名，同分再比较用时。
    // 错题专练 / 分屏对战 / 挑战模式都不参与耗时榜：
    // 前两者题量不固定或双人同机，挑战模式则是「命越多走得越远」，比耗时没有意义。
    let rank = null;
    let endlessBest = null;
    if (this.endless) {
      endlessBest = this.store.recordEndlessRun?.({
        questions: total,
        correct: this.correctCount,
      }) || null;
    } else if (!this.isDrill && !this.isDuel) {
      if (this.history.length === ROUND_SIZE && this.history.every(h => !h.unverified)) {
        this.store.completeDaily();
      }
      rank = this.store.recordRun({
        timeMs,
        correct: this.correctCount,
        total,
        stars: collectedStars,
        worldId: this.worldCfg.id,
        bankId: this.bank?.id,
        speed: this.speedId,
      });
    }

    // 通关才撒花；生命耗尽只是「这局结束了」，别用庆祝动画盖住挫败感
    if (!this.endless || challengeClear) {
      this.world3d.rider.triggerCheer();
      this.world3d.vfx.burst(0, 2.8, -1.5, 65);
    }

    this.cb.onResult({
      worldCfg: this.worldCfg,
      ratingStars,
      correctCount: this.correctCount,
      totalQuestions: total,
      collectedStars,
      answerStars: this.answerStars,
      roadStars: this.roadStars,
      maxCombo: this.maxCombo,
      history: this.history,
      drill: this.isDrill,
      dda: this.dda,
      rank,
      elapsedSec: this.roundElapsed,
      timeMs,
      isDuel: this.isDuel,
      endless: this.endless,
      endlessBest,
      challengeClear,
      lives: this.lives,
      finished: true,
    });
  }

  getHudState() {
    // 倒计时条：只有在「停在牌前」时才有意义，其余阶段留空
    const limit = this.timeLimit;
    const timeLeft = this.phase === 'await' ? Math.max(0, limit - this.qTimer) : limit;

    return {
      // 挑战模式：qTotal 是固定的 100 题上限，HUD 照常显示「第 N / 100 题」
      qNum: this.endless
        ? Math.min(this.qIndex + 1, ENDLESS_QUESTIONS)
        : Math.min(this.qIndex + 1, this.questions.length || ROUND_SIZE),
      qTotal: this.endless ? ENDLESS_QUESTIONS : (this.questions.length || ROUND_SIZE),
      // 挑战模式的生命：HUD 用它画心形徽章，其余模式不显示
      endless: this.endless,
      lives: this.lives,
      maxLives: this.maxLives,
      stars: this.roundStars,
      combo: this.combo,
      lane: this.lane,
      fever: this.isFever,
      feverRatio: this.isFever ? this.feverTimer / 10.0 : this.feverCharge / 3.0,
      phase: this.phase,
      // 被对手冻住时：HUD 画冰霜层并倒数（只有分屏对战会出现）
      frozen: this.frozen,
      frozenTotal: this.frozenTotal,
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
        if (!this.noBgm) this.sound.startBgm(false);
        this._spawnNextGate();
      }
      this.world3d.update(dt, time, {
        targetLane: this.lane,
        speed: 6,
        fever: false,
        countdown: this.countdownTimer > 0.15,
      });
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

      // 撞击顿帧结束：这时才把被撞的栏送回停靠线，让「撞上」和「退回」
      // 分成两拍，而不是同一帧完成。
      if (this.impactStop > 0) {
        this.impactStop = Math.max(0, this.impactStop - dt);
        if (this.impactStop === 0 && this.pendingGateReturn) {
          const { gate, stopZ } = this.pendingGateReturn;
          this.pendingGateReturn = null;
          if (gate && !gate.resolved) {
            if (gate.z > stopZ + 0.05) gate.returnToStop = stopZ;
            else {
              gate.z = stopZ;
              gate.returnToStop = null;
            }
          }
        }
      }

      // 挑战模式生命耗尽：原地停住等正解被看清，时间一到弹出结算
      if (this.endlessEndTimer > 0) {
        this.endlessEndTimer = Math.max(0, this.endlessEndTimer - dt);
        if (this.endlessEndTimer === 0) {
          this._finishRound();
          return;
        }
      }

      this.roundElapsed += dt;

      // ── 被对手的冰冻光圈命中：世界停住、操作失效，比赛时钟照走 ──
      //
      // 结论必须写清楚：这 2 秒不能停表，否则这道具毫无代价；
      // 但本题作答计时（qTimer）要停，不然被冻着还会被判超时，等于双重惩罚。
      if (this.frozen > 0) {
        const wasFrozen = this.frozen;
        this.frozen = Math.max(0, this.frozen - dt);
        this.world3d.update(dt, time, {
          targetLane: this.lane,
          speed: 0,
          fever: false,
          inspect: this.phase === 'await' || this.camHold > 0,
        });
        if (wasFrozen > 0 && this.frozen === 0) {
          this.frozenTotal = 0;
          this.cb.onFloatingText?.('解冻！', '#5ef2ff');
        }
        this.cb.onHudUpdate(this.getHudState());
        return;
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
        onStar: (sx, sy, pair) => {
          const val = (this.isFever ? 10 : 5) + (pair ? 5 : 0);
          if (pair) this.world3d.flight.collectPair();
          this.roadStars += val;
          this.roundStars += val;
          this.sound.playStar(pair);
          this.world3d.vfx.burst(sx, sy, 0, pair ? 16 : 8, [0xffd93d, 0xffffff, pair ? 0x54faff : 0xff9f1c]);
          this.cb.onFloatingText(pair ? `双星展翼！+${val}` : `+${val}`, '#ffe66d');
        },
        onHeart: (hx, hy) => {
          // 挑战模式的生命道具：捡到 +1 条命（有上限，避免无限续命）
          const before = this.lives;
          this.lives = Math.min(this.maxLives, this.lives + 1);
          if (this.lives > before) {
            this.sound.playLife?.();
            this.world3d.vfx.burst(hx, hy, 0, 16, [0xff5c8a, 0xffd166, 0xffffff]);
            this.cb.onFloatingText('+1 生命', '#ff5c8a');
          }
        },
        onItemBox: (lane, position) => {
          if (this.isDuel) return this.cb.onItemBox?.(lane, position) !== false;
          return true;
        },
        onBombHit: (cx, laneIdx, position) => {
          if (!this.isDuel) return;
          this.obstacleSlow = Math.max(this.obstacleSlow, 1.8);
          this.impactStop = Math.max(this.impactStop, 0.12);
          this.world3d.rider.triggerWobble();
          this._impactShake(0.38, { duration: 0.34, roll: 0.05 });
          this.sound.playBombHit?.();
          if (cx != null) {
            const x = position?.x ?? cx;
            const y = position?.y ?? 1.0;
            const z = position?.z ?? 0;
            this.world3d.vfx.burst(x, y, z, 28, [0xff595e, 0xff9f1c, 0xffd166, 0x2b2d42], {
              up: 2.8, out: 6.2, size: 1.05, life: 0.72,
            });
            this.world3d.vfx._spawnGroundRing?.(x, z, 0xff595e, 0.42, 2.15, 0.5, 0.55);
          }
          this.cb.onFloatingText('炸弹爆炸！减速 1.8 秒', '#e11d48');
          this.cb.onFeedback?.({
            correct: false, tone: 'hit', icon: 'ic-bomb', title: '炸弹爆炸', detail: '减速 1.8 秒',
          });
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
          this.roadStars += 5;
          this.roundStars += 5;
          this.sound.playConeJump();
          this.world3d.vfx.burst(cx, 1.2, 0, 14, [0xffd166, 0x5ef2ff]);
          this.cb.onFloatingText('跳过障碍！+5 ⭐', '#5ef2ff');
        },
        onConeBump: (cx, laneIdx) => {
          const lane = laneIdx ?? this.lane;
          if (this.lane !== lane) {
            this.lane = lane;
            this.cb.onLaneChange?.(this.lane);
          }
          if (!this.blockedObstacle || this.blockedObstacle.lane !== lane) {
            this.blockedObstacle = { type: 'cone', lane };
            // 先冲一小段再停住：撞击有动能，不是瞬移到静止
            this.impactStop = Math.max(this.impactStop, 0.1);
            this.world3d.rider.triggerWobble();
            this._impactShake(0.36, { duration: 0.32, roll: 0.03 });
            this.sound.playWrong();
            if (cx != null) {
              this.world3d.vfx.burst(cx, 0.9, 0, 18, [0xff7b00, 0xffd166], { up: 2.2, out: 5.5, size: 0.9 });
              this.world3d.vfx.burst(cx, 0.25, 0, 10, [0xd8c7ac, 0x9c8a74], { up: 0.4, upSpread: 1.4, out: 3, size: 0.6, life: 0.45 });
            }
            this.cb.onFeedback?.({
              correct: false, tone: 'hit', icon: 'ic-bolt', title: '撞到锥桶', detail: '换道绕开',
            });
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
            this.impactStop = Math.max(this.impactStop, 0.1);
            this.world3d.rider.triggerWobble();
            this._impactShake(0.46, { duration: 0.36, roll: 0.04 });
            this.sound.playWrong();
            if (cx != null) {
              this.world3d.vfx.burst(cx, 1.1, 0, 22, [0xffc02a, 0x2b2d42], { up: 2.6, out: 6, size: 0.95 });
              this.world3d.vfx.burst(cx, 0.3, 0, 12, [0xd8c7ac, 0x8d7a63], { up: 0.5, upSpread: 1.6, out: 3.4, size: 0.6, life: 0.5 });
            }
            this.cb.onFeedback?.({
              correct: false, tone: 'hit', icon: 'ic-bolt', title: '路障挡路', detail: '换道绕开',
            });
          }
        },
        onBarrierJump: (cx) => {
          // 与锥桶同价：跳过去是玩家的操作奖励，不只是「没被撞」
          this.roadStars += 5;
          this.roundStars += 5;
          this.sound.playConeJump();
          this.world3d.vfx.burst(cx, 1.4, 0, 18, [0xffc02a, 0x5ef2ff]);
          this.cb.onFloatingText('越过路障！+5 ⭐', '#5ef2ff');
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

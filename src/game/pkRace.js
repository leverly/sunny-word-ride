// PK 竞速的机器人模拟（纯逻辑，不碰 DOM / Three）
//
// 设计要点：这是「幽灵同场」——所有选手共享同一条赛道与风景，但题目栏板
// 是每个选手私有的。机器人在这里只有进度和耗时，不生成任何 WordGate，
// 所以它们永远看不到、也不会渲染玩家的答案，反之亦然。
//
// ── 强度：贴身缠斗（2026-12 重做）──
//
// 旧版给每台机器人一个固定的「6.0–9.3 秒/题」节奏，而玩家预跳最快只要
// 4.7–5.3 秒/题，于是 100 题跑下来机器人落后好几分钟，名次板从第一题就
// 失去悬念。现在改成「以玩家实测节奏为锚」：
//
//   1. 记录玩家最近几题的完成耗时，取中位数当作 playerPace；
//   2. 每台机器人有自己的「巡航位置」（在玩家前/后多少题）和缓慢摆动的
//      目标位，误差越大，下一题跑得越快/越慢；
//   3. 落后超过一题会明显提速追赶，领先时也会收着跑，不会一骑绝尘；
//   4. 最后 12 题全员进入冲刺，谁想把名次让出来都不行。
//
// 结果：5 个人始终挤在 1–2 题的范围内，名次会来回易手，冲线常常只差几秒；
// 同时玩家的速度设置（easy/normal/fast）不会影响公平性——机器人跟的是
// 玩家的真实节奏，而不是一个写死的绝对秒数。

export const PK_ROUND_SIZE = 100;
export const BOT_COUNT = 4;
export const FREEZE_SECONDS = 3;
export const SLIP_SECONDS = 1.8;
const SLIP_SPEED_MUL = 0.35;

// 每完成一题后换道的概率：换道只是视觉上的走位，不影响速度
const LANE_SWITCH_CHANCE = 0.45;

// 一题里「骑行段」占的时长比例
const RIDE_SHARE = 0.38;

// 最后多少题进入冲刺
const SPRINT_LAST = 12;

// 机器人模板。四个人的跑法要能一眼说出区别：
//   paceMul  自己的绝对实力（<1 更快），只在巡航误差上体现
//   bias     默认巡航位置（正数 = 喜欢跑在玩家前面）
//   swingAmp 巡航位置的摆动幅度：让名次来回易手
//   burst    每隔十几题来一次 1–3 题的加速，制造「追上来了」的压迫感
const BOT_DEFS = [
  {
    id: 'bolt',
    name: '闪电',
    color: '#38b6ff',
    colorHex: 0x38b6ff,
    style: 'bolt',
    num: '01',
    paceMul: 1.0,
    bias: -0.05,
    swingAmp: 0.85,
    swingSpeed: 0.085,
    burstMin: 11,
    burstMax: 22,
    startOffset: 2.6,
  },
  {
    id: 'whirl',
    name: '旋风',
    color: '#ff9f1c',
    colorHex: 0xff9f1c,
    style: 'whirl',
    num: '07',
    paceMul: 1.0,
    bias: -0.35,
    swingAmp: 0.95,
    swingSpeed: 0.062,
    burstMin: 9,
    burstMax: 18,
    startOffset: 5.0,
  },
  {
    id: 'hop',
    name: '跳跳',
    color: '#2ec46a',
    colorHex: 0x2ec46a,
    style: 'hop',
    num: '12',
    paceMul: 1.03,
    bias: -0.65,
    swingAmp: 1.05,
    swingSpeed: 0.11,
    burstMin: 8,
    burstMax: 16,
    startOffset: 7.4,
  },
  {
    id: 'rocket',
    name: '火箭',
    color: '#9b5de5',
    colorHex: 0x9b5de5,
    style: 'rocket',
    num: '99',
    paceMul: 1.05,
    bias: -0.85,
    swingAmp: 0.85,
    swingSpeed: 0.048,
    burstMin: 14,
    burstMax: 26,
    startOffset: 9.8,
  },
];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export class PkRace {
  /**
   * @param {object} opts
   * @param {number} [opts.count=100] 每人要完成的题数
   * @param {number} [opts.laneCount=4] 赛道数
   * @param {number} [opts.refPace=6.2] 当前车速下「零思考全预跳」的每题秒数
   */
  constructor({ count = PK_ROUND_SIZE, laneCount = 4, refPace = 6.2 } = {}) {
    this.count = count;
    this.laneCount = laneCount;
    this.refPace = clamp(Number(refPace) || 6.2, 3.2, 14);
    this.elapsed = 0; // 比赛时钟（秒），与玩家的 roundElapsed 同一起点
    this.bananaDrops = []; // 机器人丢下的香蕉皮 { lane }

    // 玩家节奏采样：最近几题的耗时（秒/题）
    this.playerSplits = [];
    this.playerPace = null; // 中位数；没有样本时机器人用自己的绝对基准
    this._lastQ = 0;
    this._splitAt = 0;
    this._paceLocked = false; // finalize 快进期间冻结采样
    this._playerProgress = 0;

    this.bots = BOT_DEFS.map((def, i) => ({
      ...def,
      index: i,
      completed: 0,
      progress: 0,
      phase: 'ride',
      phaseTotal: 0,
      remaining: 0,
      qTotal: 0,
      rideShare: RIDE_SHARE,
      frozen: 0,
      slipping: 0,
      finished: false,
      finishTime: null,
      lane: 0,
      bananaTimer: rand(7, 13),
      burst: 0,
      burstTimer: Math.round(rand(def.burstMin, def.burstMax)),
      swingPhase: rand(0, Math.PI * 2),
      // 每局的状态起伏：今天谁手感好，谁就会被玩家甩开
      form: rand(0.96, 1.06),
    }));

    // 起跑排位：四条道尽量错开（第 0 位跑 0 道、第 2 位跑 2 道……）
    const lanes = [0, 2, 1, 3];
    this.bots.forEach((b, i) => {
      b.lane = (lanes[i] ?? i) % Math.max(1, laneCount);
      b.qTotal = this.refPace * (0.97 + i * 0.045) * b.paceMul;
      b.rideShare = rand(RIDE_SHARE - 0.03, RIDE_SHARE + 0.03);
      b.phaseTotal = b.qTotal * b.rideShare;
      b.remaining = b.phaseTotal;
    });
  }

  /** 引擎每帧调用；只应在玩家真正骑行时调用（暂停/结算不推进） */
  update(dt, playerProgress = 0, playerLane = 1) {
    if (!(dt > 0)) return;
    this.elapsed += dt;
    this._playerProgress = playerProgress;

    if (!this._paceLocked) this._trackPlayerPace(playerProgress);

    for (const bot of this.bots) {
      if (bot.finished) continue;

      if (bot.frozen > 0) {
        bot.frozen = Math.max(0, bot.frozen - dt);
        continue;
      }

      let scale = 1;
      if (bot.slipping > 0) {
        bot.slipping = Math.max(0, bot.slipping - dt);
        scale = SLIP_SPEED_MUL;
      }

      if (!this._paceLocked) this._maybeDropBanana(bot, dt, playerProgress, playerLane);

      this._advance(bot, dt * scale, playerProgress);
    }
  }

  /**
   * 玩家节奏：progress 每跨过一道整数就记一次分段时间。
   * 取中位数而不是平均，避免某一道题卡住（超时 12 秒）把机器人整体拖慢。
   */
  _trackPlayerPace(progress) {
    const idx = Math.floor(progress + 1e-6);
    if (idx <= this._lastQ) return;

    const jump = idx - this._lastQ;
    const split = this.elapsed - this._splitAt;

    // 只接受「正常完成 1–2 题」的样本；快进/追帧造成的巨大跳跃不能污染节奏
    if (jump <= 2 && split > 1.2 && split < 42) {
      this.playerSplits.push(split / jump);
      if (this.playerSplits.length > 6) this.playerSplits.shift();
      this.playerPace = median(this.playerSplits);
    }

    this._lastQ = idx;
    this._splitAt = this.elapsed;
  }

  /**
   * 香蕉皮：只由「正在玩家前方不远处」的机器人丢，落点偏向玩家当前车道，
   * 让玩家必须换道躲；太远或太近都没有意义，所以直接跳过。
   */
  _maybeDropBanana(bot, dt, playerProgress, playerLane) {
    bot.bananaTimer -= dt;
    if (bot.bananaTimer > 0) return;
    bot.bananaTimer = rand(15, 26);

    const lead = bot.progress - playerProgress;
    if (lead < 0.15 || lead > 4) return;
    if (Math.random() > 0.55) return;

    const lane = Math.random() < 0.65
      ? playerLane
      : Math.floor(Math.random() * this.laneCount);
    this.bananaDrops.push({
      lane: clamp(Math.floor(lane), 0, Math.max(0, this.laneCount - 1)),
    });
  }

  /** 推进单个机器人的状态机（已处理冻结/滑倒的时间缩放） */
  _advance(bot, dt, playerProgress) {
    let left = dt;
    while (left > 0 && !bot.finished) {
      if (bot.remaining > left) {
        bot.remaining -= left;
        left = 0;
      } else {
        left -= Math.max(0, bot.remaining);
        bot.remaining = 0;
        this._finishPhase(bot, playerProgress);
      }
    }
    bot.progress = this._progressOf(bot);
  }

  _finishPhase(bot, playerProgress) {
    // 先把这个阶段的真实进度算出来：下一题的追赶强度要看「现在」差多少
    bot.progress = this._progressOf(bot);

    if (bot.phase === 'ride') {
      bot.phase = 'answer';
      bot.phaseTotal = Math.max(0.6, bot.qTotal * (1 - bot.rideShare));
      bot.remaining = bot.phaseTotal;
      return;
    }

    // 答完一题
    bot.completed++;
    if (bot.completed >= this.count) {
      bot.completed = this.count;
      bot.finished = true;
      bot.finishTime = this.elapsed;
      bot.progress = this.count;
      bot.remaining = 0;
      return;
    }

    if (Math.random() < LANE_SWITCH_CHANCE) bot.lane = Math.floor(Math.random() * this.laneCount);

    const qTotal = this._nextQuestionTime(bot, playerProgress);
    bot.qTotal = qTotal;
    bot.rideShare = rand(RIDE_SHARE - 0.035, RIDE_SHARE + 0.035);
    bot.phase = 'ride';
    bot.phaseTotal = qTotal * bot.rideShare;
    bot.remaining = bot.phaseTotal;
  }

  /**
   * 下一题要跑多少秒。
   *
   * 核心是「巡航位置」：每台车想在玩家前/后多少题处待着，实际位置与它的
   * 差值决定下一题的快慢。摆动项让目标位缓慢漂移，于是名次会自然地来回
   * 易手，而不是四台车像火车一样排成一列。
   */
  _nextQuestionTime(bot, playerProgress) {
    const gap = bot.progress - playerProgress;
    const desired = bot.bias
      + Math.sin(this.elapsed * bot.swingSpeed + bot.swingPhase) * bot.swingAmp;
    const err = gap - desired;

    // 玩家还没有节奏样本时（第一题），用一个略慢于满速的起点
    const pace = this.playerPace ?? this.refPace * 1.08;

    // 落后 desired 一题 → 下一题快 14%；领先一题 → 慢 14%
    let factor = 1 + err * 0.14;
    factor = clamp(factor, 0.8, 1.3);

    // 最后冲刺：只给「确实落后」的车加速 —— 领先或贴身的车保持自己的
    // 节奏，这样玩家一路领先时能真的守住，而不是被全员冲刺硬生生追掉。
    if (playerProgress >= this.count - SPRINT_LAST && gap < -0.4) factor *= 0.93;

    // 爆发：每隔十几题来一次 1–3 题的加速，像突然站起来摇车
    if (bot.burst > 0) {
      bot.burst--;
      factor *= 0.9;
    } else {
      bot.burstTimer--;
      if (bot.burstTimer <= 0) {
        bot.burstTimer = Math.round(rand(bot.burstMin, bot.burstMax));
        bot.burst = Math.round(rand(1, 3));
      }
    }

    // 以玩家节奏为主、自身实力微调；再用 refPace 兜底，避免玩家挂机时
    // 机器人被「追」到无限快或无限慢。
    let dur = pace * bot.paceMul * bot.form * factor;
    dur = clamp(dur, this.refPace * 0.7, this.refPace * 2.6);
    return dur * rand(0.965, 1.035);
  }

  _progressOf(bot) {
    if (bot.finished) return this.count;
    const t = bot.phaseTotal > 0 ? 1 - Math.max(0, bot.remaining) / bot.phaseTotal : 1;
    const frac = bot.phase === 'ride' ? 0.55 * t : 0.55 + 0.43 * t;
    return Math.min(this.count, bot.completed + frac);
  }

  /** 冻住玩家前方最近的一个机器人；没有目标返回 null（道具保留） */
  freezeAhead(playerProgress) {
    let target = null;
    for (const bot of this.bots) {
      if (bot.finished) continue;
      if (bot.progress <= playerProgress + 0.02) continue;
      if (!target || bot.progress < target.progress) target = bot;
    }
    if (!target) return null;
    target.frozen = Math.max(target.frozen, FREEZE_SECONDS);
    return target;
  }

  /** 让玩家后方最近的一个机器人滑倒；没有目标返回 null（道具保留） */
  slipBehind(playerProgress) {
    let target = null;
    for (const bot of this.bots) {
      if (bot.finished) continue;
      if (bot.progress >= playerProgress - 0.02) continue;
      if (!target || bot.progress > target.progress) target = bot;
    }
    if (!target) return null;
    target.slipping = Math.max(target.slipping, SLIP_SECONDS);
    return target;
  }

  /** 取走机器人刚丢下的香蕉皮（引擎负责生成到赛道上） */
  takeBananaDrop() {
    return this.bananaDrops.shift() || null;
  }

  hasPendingBanana() {
    return this.bananaDrops.length > 0;
  }

  /** 内部数组快照：World3D 用它摆位置，UI 用它画名次板 */
  getRacers() {
    return this.bots;
  }

  /**
   * 实时名次：完赛者按完赛时间排前面，其余按进度从高到低。
   * @param {number} playerProgress 玩家当前进度（0..count）
   * @param {boolean} playerFinished 玩家是否已冲线
   * @param {number|null} playerTimeMs 玩家完赛耗时
   */
  getStandings(playerProgress, playerFinished = false, playerTimeMs = null) {
    // 玩家先入列：起跑时所有人进度都是 0，稳定排序会把玩家排在并列第一，
    // 而不是一开局就显示「第 5 名」让孩子以为已经落后了。
    const entries = [{
      id: 'player',
      name: '我',
      color: '#ffd166',
      isPlayer: true,
      progress: playerFinished ? this.count : Math.min(this.count, playerProgress),
      finished: playerFinished,
      timeMs: playerFinished ? Math.round(playerTimeMs || 0) : null,
      frozen: false,
      slipping: false,
    }];
    for (const bot of this.bots) {
      entries.push({
        id: bot.id,
        name: bot.name,
        color: bot.color,
        isPlayer: false,
        progress: bot.finished ? this.count : bot.progress,
        finished: bot.finished,
        timeMs: bot.finishTime != null ? Math.round(bot.finishTime * 1000) : null,
        frozen: bot.frozen > 0,
        slipping: bot.slipping > 0,
      });
    }

    entries.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return (a.timeMs || 0) - (b.timeMs || 0);
      return b.progress - a.progress;
    });
    entries.forEach((e, i) => { e.rank = i + 1; });
    return entries;
  }

  getPlayerPlace(playerProgress) {
    const list = this.getStandings(playerProgress, false, null);
    return list.find((e) => e.isPlayer)?.rank || 1;
  }

  /**
   * 玩家冲线：把还没跑完的机器人快进到终点，再按完赛耗时排出 5 人名次。
   * 快进是纯数学推进，不渲染、不产生香蕉皮，最多模拟 10 分钟。
   *
   * @param {number} playerTimeMs 玩家本局耗时（毫秒）
   */
  finalize(playerTimeMs) {
    // 玩家已经冲线：冻结节奏采样，避免快进时把「剩余题量」当成一道题来学
    this._paceLocked = true;

    const playerSec = Math.max(0, Number(playerTimeMs) || 0) / 1000;

    // 1) 机器人时钟对齐到玩家冲线时刻（正常情况下两者只差一帧）
    if (this.elapsed < playerSec) this.elapsed = playerSec;

    // 2) 快进未完成者。playerProgress 传 count，避免快进期间再触发丢香蕉皮。
    const hardCap = playerSec + 600;
    let guard = 0;
    while (this.bots.some((b) => !b.finished) && this.elapsed < hardCap && guard < 12000) {
      this.update(0.1, this.count);
      guard++;
    }

    // 3) 极少数情况下仍未完赛（理论上不会）：按剩余题量估一个耗时，
    //    让榜单永远完整，不会出现没有时间的空行。
    for (const bot of this.bots) {
      if (!bot.finished) {
        const remaining = Math.max(0, this.count - bot.progress);
        bot.finishTime = this.elapsed + remaining * this.refPace * 1.2;
      }
    }

    const entries = this.bots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      color: bot.color,
      isPlayer: false,
      finished: true,
      progress: this.count,
      timeMs: Math.round(bot.finishTime * 1000),
      frozen: false,
      slipping: false,
    }));
    entries.push({
      id: 'player',
      name: '我',
      color: '#ffd166',
      isPlayer: true,
      finished: true,
      progress: this.count,
      timeMs: Math.round(playerTimeMs || 0),
      frozen: false,
      slipping: false,
    });

    entries.sort((a, b) => a.timeMs - b.timeMs);
    entries.forEach((e, i) => { e.rank = i + 1; });

    return {
      count: this.count,
      playerTimeMs: Math.round(playerTimeMs || 0),
      position: entries.find((e) => e.isPlayer)?.rank || entries.length,
      racers: entries,
    };
  }
}

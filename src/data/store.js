// 本地持久化：星星、关卡星级、单词熟练度、已解锁与穿戴的 3D 装扮、当前词库与场景
//
// 两套考试词库（KET / PET）的进度完全隔离：
//   · 词 id 自带考试前缀（`ket:apple`），记忆曲线表与错题本天然按词库分开
//   · 个人排行榜按考试各存一份，KET 的分不和 PET 的比
//   · 当前档位按考试各记一份，来回切换不会丢失上次练到哪一档
import {
  DEFAULT_EXAM_ID,
  EXAM_WORDS,
  getBankById,
  getDefaultBankId,
  getExamBanks,
  getExamById,
  getExamIdOfBank,
} from './wordbanks.js';
import { getCompanionLevelInfo } from './customization.js';

const STORAGE_KEY = 'sunny-word-ride:v1';

// 每 15 个推进词为一个冒险站点，让小学生每 1–2 局都能点亮一个新站
export const STAGE_SIZE = 15;

// 个人排行榜最多保留的局数：再多也只是一串数字，还会把存档撑大
const MAX_RUNS = 60;

// 结算页展示的前 N 名
const TOP_RUNS = 5;

function defaultState() {
  return {
    stars: 30, // 新手赠送 30 颗星，方便孩子很快体验车库换装！
    soundOn: true,
    // 三路独立音量（0..1）：语音朗读 / 交互音效 / 背景音乐
    volumes: { voice: 1, sfx: 1, bgm: 1 },
    // 无障碍：跟随系统 prefers-reduced-motion
    reducedMotion: false,
    // 护眼节律：累计游玩秒数（每次会话累加，跨局保留）
    playSeconds: 0,
    lastBreakPromptAt: 0,
    speed: 'normal', // easy | normal | fast
    equipped: {
      rider: 'pikachu',
      bike: 'sunny',
      pet: 'star',
    },
    unlocked: {
      riders: ['pikachu'],
      bikes: ['sunny'],
      pets: ['star'],
    },
    worldBestStars: {
      forest: 0,
      candy: 0,
      town: 0,
      space: 0,
    },
    // 记忆曲线调度表：{ [wordId]: { box, due, seen, right, wrong, last } }
    //   wordId 形如 'ket:apple' / 'pet:apple' —— 同一个英文词在两套词库里各记一条
    //   box   0..5 熟练盒子（间隔递增）
    //   due   下次该复习的时间戳（ms）
    //   seen  累计作答次数
    //   right 累计答对
    //   wrong 累计答错
    //   last  上次作答时间戳（ms）
    wordSched: {},
    // 错题本：答错的词 id 集合（答对两次后移出），同样带考试前缀
    mistakes: {},
    // 个人排行榜：按考试各一张榜，每局结束记一条 { at, timeMs, correct, total, stars, worldId, bankId }
    //   本局成绩 = 完成整局的耗时 timeMs，越短越强，排名按它从小到大算
    //   stars 是本局路上捡到的星星数（只做货币，不参与排名）
    runsByExam: { ket: [], pet: [] },
    // 当前词库：examId 决定用哪套词，bankByExam 记住每套考试上次练到哪一档
    examId: DEFAULT_EXAM_ID,
    bankByExam: {
      ket: getDefaultBankId('ket'),
      pet: getDefaultBankId('pet'),
    },
    worldId: 'forest', // 当前选择的 3D 场景（世界维度）
    // 伙伴亲密度经验：按骑手与宠物 id 分别累计，随学习成长升级
    companionXp: { riders: {}, pets: {} },
  };
}

/** 旧存档里的词 id 没有考试前缀（全部来自 PET），补上 'pet:' */
function migrateWordKeys(map) {
  const out = {};
  for (const [id, v] of Object.entries(map || {})) {
    out[id.includes(':') ? id : `pet:${id}`] = v;
  }
  return out;
}

// 曾经作为「伴飞宠物」出售、现在是「骑手」的 id。
// 加新猫时把 id 补在这里，老存档才会跟着迁移。
const CAT_RIDER_IDS = new Set([
  'cat-orange', 'cat-cow', 'cat-black',
  'cat-calico', 'cat-siamese', 'cat-persian',
]);

/**
 * 把老存档里买过的猫从 pets 挪到 riders。
 *
 * 这是纯数据搬迁，不动钱包：孩子已经付过星星，只是这只猫换了站位
 * （从「跟在后面飞」改成「骑在车上」）。已解锁集合、装备槽各搬一次；
 * 如果当时正戴着某只猫当宠物，改成把它骑上车，宠物槽退回默认的小星星。
 *
 * 幂等：迁移后再读一次存档不会有任何变化，因为 pets 里已经没有 cat-* 了。
 */
// 下架的兔子/动物/猫咪骑手原价：迁移移除时把已花星星全额退还给玩家
const RETIRED_RIDER_COSTS = {
  panda: 25,
  dino: 50,
  'cat-orange': 15,
  'cat-cow': 30,
  'cat-black': 45,
  'cat-calico': 60,
  'cat-siamese': 80,
  'cat-persian': 100,
  'bunny-lop': 60,
  'bunny-rex': 75,
  'bunny-dwarf': 90,
  'bunny-dutch': 110,
  'bunny-lion': 135,
  'bunny-snow': 160,
};

function migrateCatSlots(parsed) {
  const base = defaultState();
  const riders = [...(parsed.unlocked?.riders || base.unlocked.riders)];
  const pets = [...(parsed.unlocked?.pets || base.unlocked.pets)];

  const newRiders = [];
  const newPets = [];
  for (const id of riders) newRiders.push(id);
  for (const id of pets) {
    if (CAT_RIDER_IDS.has(id)) newRiders.push(id); // 猫升格为骑手
    else newPets.push(id);
  }

  const equipped = { ...base.equipped, ...(parsed.equipped || {}) };
  // 之前把猫当宠物戴着 → 改成骑上车，宠物槽退回小星星
  if (CAT_RIDER_IDS.has(equipped.pet)) {
    equipped.rider = equipped.pet;
    equipped.pet = 'star';
  }

  const VALID_HERO_IDS = new Set([
    'pikachu', 'nick', 'minion', 'qiqiang',
    'snowwhite', 'spiderman', 'ultraman', 'elsa',
  ]);
  const uniqueRiders = [...new Set(newRiders)];
  let refundStars = 0;
  const filteredRiders = [];
  for (const id of uniqueRiders) {
    if (VALID_HERO_IDS.has(id)) {
      filteredRiders.push(id);
    } else if (RETIRED_RIDER_COSTS[id]) {
      refundStars += RETIRED_RIDER_COSTS[id];
    }
  }
  if (!filteredRiders.includes('pikachu')) filteredRiders.unshift('pikachu');
  if (!VALID_HERO_IDS.has(equipped.rider)) equipped.rider = 'pikachu';

  return {
    unlocked: {
      riders: filteredRiders,
      bikes: parsed.unlocked?.bikes || base.unlocked.bikes,
      pets: [...new Set(newPets)],
    },
    equipped,
    refundStars,
  };
}

// 排行榜只收「有耗时」的局：计时本位的榜上，一条没有耗时的成绩无法排序。
// 旧版按得分记的局（只有 score）在这里被丢掉 —— 见 _load 里的说明。
function sanitizeRuns(list) {
  return Array.isArray(list)
    ? list
      .filter((r) => r && Number.isFinite(Number(r.timeMs)) && Number(r.timeMs) > 0)
      .map((r) => ({
        at: Number(r.at) || 0,
        timeMs: Math.round(Number(r.timeMs)),
        correct: Math.max(0, Math.round(Number(r.correct) || 0)),
        total: Math.max(0, Math.round(Number(r.total) || 0)),
        stars: Math.max(0, Math.round(Number(r.stars) || 0)),
        worldId: r.worldId,
        bankId: r.bankId,
      }))
    : [];
}

export class GameStore {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();

      // 当前词库：新存档是 examId + bankByExam；旧存档只有 wordBankId（'b1'/'b2'/'b3'）
      const bankByExam = { ...base.bankByExam };
      if (parsed.bankByExam && typeof parsed.bankByExam === 'object') {
        for (const exam of Object.keys(base.bankByExam)) {
          if (parsed.bankByExam[exam]) {
            bankByExam[exam] = getBankById(parsed.bankByExam[exam]).id;
          }
        }
      }
      const legacyBank = parsed.wordBankId ? getBankById(parsed.wordBankId) : null;
      if (legacyBank && !parsed.bankByExam) {
        // 旧存档：把当时用的那一档记到它所属的考试下（旧档位全部来自 PET）
        bankByExam[legacyBank.examId] = legacyBank.id;
      }
      const examId = getExamById(parsed.examId || legacyBank?.examId || base.examId).id;

      // 排行榜：新存档按考试分开；旧存档是一条扁平 runs，归入 PET。
      // 旧的「按得分」局没有 timeMs，会被 sanitizeRuns 丢掉 —— 计时本位的榜
      // 无法给一条没有耗时的成绩排序，保留它只会让名次算错。
      const runsByExam = { ...base.runsByExam };
      if (parsed.runsByExam && typeof parsed.runsByExam === 'object') {
        for (const exam of Object.keys(base.runsByExam)) {
          runsByExam[exam] = sanitizeRuns(parsed.runsByExam[exam]);
        }
      } else if (Array.isArray(parsed.runs)) {
        runsByExam.pet = sanitizeRuns(parsed.runs);
      }

      // 猫咪从「伴飞宠物」改成「骑手」：老存档里买过的 cat-* 在 pets 下，
      // 而新的 RIDERS 才是它们的归属。不迁移的话，孩子会看到自己付过星星
      // 买的猫又变回「未解锁」，要再付一次钱 —— 这是最不该出现的回归。
      const migrated = migrateCatSlots(parsed);
      const data = {
        ...base,
        ...parsed,
        stars: (Number(parsed.stars) || 0) + (migrated.refundStars || 0),
        equipped: { ...base.equipped, ...(migrated.equipped || {}) },
        unlocked: {
          riders: migrated.unlocked.riders,
          bikes: migrated.unlocked.bikes,
          pets: migrated.unlocked.pets,
        },
        worldBestStars: { ...base.worldBestStars, ...(parsed.worldBestStars || {}) },
        volumes: { ...base.volumes, ...(parsed.volumes || {}) },
        // 旧词 id 补上考试前缀，否则老用户的记忆曲线会整份失效
        wordSched: migrateWordKeys(parsed.wordSched),
        mistakes: migrateWordKeys(parsed.mistakes),
        runsByExam,
        examId,
        bankByExam,
        worldId: parsed.worldId || base.worldId,
        companionXp: {
          riders: { ...(parsed.companionXp?.riders || {}) },
          pets: { ...(parsed.companionXp?.pets || {}) },
        },
      };
      // 旧字段不再使用，避免和新的两套结构并存造成歧义
      delete data.runs;
      delete data.wordBankId;
      return data;
    } catch {
      return defaultState();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore quota errors
    }
  }

  get stars() { return this.data.stars; }
  get soundOn() { return this.data.soundOn; }
  get volumes() { return this.data.volumes; }
  get reducedMotion() { return Boolean(this.data.reducedMotion); }
  get speed() { return this.data.speed; }
  get equipped() { return this.data.equipped; }
  get worldId() { return this.data.worldId; }

  // ── 词库：考试（KET/PET）与档位 ─────────────────────────────
  get examId() { return this.data.examId; }

  get currentExam() { return getExamById(this.data.examId); }

  /** 当前档位词库 id，如 'ket-b1' */
  get wordBankId() { return this.data.bankByExam[this.data.examId]; }

  get currentBank() { return getBankById(this.wordBankId); }

  get currentWords() { return this.currentBank.words; }

  /** 当前考试的全部词（三档合并）：首页统计与干扰项兜底用 */
  get examWords() { return EXAM_WORDS[this.data.examId] || []; }

  get examBanks() { return getExamBanks(this.data.examId); }

  setWorldId(worldId) {
    if (!worldId || worldId === this.data.worldId) return;
    this.data.worldId = worldId;
    this.save();
  }

  /** 切换考试（KET ↔ PET）：回到该考试上次练的那一档 */
  setExam(examId) {
    const id = getExamById(examId).id;
    if (id === this.data.examId) return;
    this.data.examId = id;
    if (!this.data.bankByExam[id]) this.data.bankByExam[id] = getDefaultBankId(id);
    this.save();
  }

  /** 切换档位；传入其他考试的档位时顺带切换考试 */
  setWordBank(bankId) {
    if (!bankId) return;
    const bank = getBankById(bankId);
    this.data.examId = bank.examId;
    this.data.bankByExam[bank.examId] = bank.id;
    this.save();
  }

  setSoundOn(on) {
    this.data.soundOn = !!on;
    this.save();
  }

  setVolume(channel, value) {
    if (!(channel in this.data.volumes)) return;
    this.data.volumes[channel] = Math.max(0, Math.min(1, Number(value) || 0));
    this.save();
  }

  setReducedMotion(on) {
    this.data.reducedMotion = !!on;
    this.save();
  }

  /**
   * 累加游玩时长，返回「是否该提示护眼休息」。
   * 每满 15 分钟提醒一次，且不会连续重复提醒（避免说教感）。
   */
  addPlayTime(seconds) {
    this.data.playSeconds = (this.data.playSeconds || 0) + seconds;
    const interval = 15 * 60;
    const due = Math.floor(this.data.playSeconds / interval);
    if (due > 0 && due > (this.data.lastBreakPromptAt || 0)) {
      this.data.lastBreakPromptAt = due;
      this.save();
      return true;
    }
    return false;
  }

  setSpeed(speed) {
    this.data.speed = speed;
    this.save();
  }

  addStars(n) {
    this.data.stars = Math.max(0, this.data.stars + n);
    this.save();
  }

  // ── 记忆曲线（Leitner 间隔重复）────────────────────────────────
  // 盒子越大间隔越长；答错立即掉回盒 0，下次必现。
  static BOX_INTERVALS = [0, 1, 2, 4, 8, 16]; // 天数

  /** 取某词的调度记录（不存在则返回默认值，不写库） */
  getSched(wordId) {
    return this.data.wordSched[wordId] || null;
  }

  /**
   * 记录一次作答，按记忆曲线推进或回退。
   * @param {string} wordId 单词 id
   * @param {boolean} correct 是否答对
   */
  recordWordResult(wordId, correct) {
    const now = Date.now();
    const prev = this.data.wordSched[wordId] || { box: 0, due: 0, seen: 0, right: 0, wrong: 0, last: 0 };

    const next = { ...prev, seen: prev.seen + 1, last: now };

    if (correct) {
      next.right = prev.right + 1;
      next.box = Math.min(GameStore.BOX_INTERVALS.length - 1, prev.box + 1);
      // 错题本：连续答对 2 次才移出
      if (this.data.mistakes[wordId]) {
        const streak = (this.data.mistakes[wordId].streak || 0) + 1;
        if (streak >= 2) delete this.data.mistakes[wordId];
        else this.data.mistakes[wordId] = { streak, at: now };
      }
    } else {
      next.wrong = prev.wrong + 1;
      next.box = 0; // 答错回到最短间隔
      // 进错题本（记录连对计数用于出本）
      this.data.mistakes[wordId] = { streak: 0, at: now };
    }

    const days = GameStore.BOX_INTERVALS[next.box];
    // 盒 0 用「马上再来」的短间隔（10 分钟），避免同局重复刷同一个词
    next.due = now + (days === 0 ? 10 * 60 * 1000 : days * 24 * 60 * 60 * 1000);

    this.data.wordSched[wordId] = next;
    this.save();
  }

  /** 兼容旧接口：把盒子映射成 0..3 的熟练度（用于星级显示） */
  getWordMastery(wordId) {
    const sc = this.data.wordSched[wordId];
    if (!sc) return 0;
    return Math.min(3, Math.floor(sc.box / 2));
  }

  /** 是否在错题本里 */
  isMistake(wordId) {
    return Boolean(this.data.mistakes[wordId]);
  }

  /**
   * 错题数量。默认统计当前考试的全部档位——
   * 错题本是「这场考试的错题」，不会因为切了一档就看不见。
   */
  getMistakeCount(bankId) {
    const ids = new Set(Object.keys(this.data.mistakes));
    if (!ids.size) return 0;
    if (!bankId) return this.examWords.filter((w) => ids.has(w.id)).length;
    return getBankById(bankId).words.filter((w) => ids.has(w.id)).length;
  }

  /** 错题本里的词 id 集合（默认当前考试的全部档位） */
  getMistakeIds(bankId) {
    const all = new Set(Object.keys(this.data.mistakes));
    if (!bankId) {
      const inExam = new Set(this.examWords.map((w) => w.id));
      return new Set([...all].filter((id) => inExam.has(id)));
    }
    const inBank = new Set(getBankById(bankId).words.map((w) => w.id));
    return new Set([...all].filter((id) => inBank.has(id)));
  }

  /**
   * 已掌握 = 盒子 >= 3（连续答对 3 次以上），且不在错题本里。
   * 默认只统计当前考试，否则首页会出现「KET 练了 30 + PET 练了 20 = 50」的假进度。
   */
  getMasteredCount(bankId) {
    const words = bankId ? getBankById(bankId).words : this.examWords;
    return words.filter((w) => {
      const sc = this.data.wordSched[w.id];
      return sc && sc.box >= 3 && !this.data.mistakes[w.id];
    }).length;
  }

  /** 已学 / 认识中 = 至少首次答对过（box >= 1）且不在错题本里 */
  getProgressedCount(bankId) {
    const words = bankId ? getBankById(bankId).words : this.examWords;
    return words.filter((w) => {
      const sc = this.data.wordSched[w.id];
      return sc && sc.box >= 1 && !this.data.mistakes[w.id];
    }).length;
  }

  /**
   * 当前档位的冒险站点微目标进度：每 STAGE_SIZE (15) 个推进词为 1 站。
   * 把庞大的词库分母拆成触手可及的小站，孩子每局都能看到进度条明显推进。
   */
  getStageProgress(bankId = this.wordBankId) {
    const bank = getBankById(bankId);
    const totalWords = bank.words.length;
    const progressed = this.getProgressedCount(bank.id);
    const totalStages = Math.max(1, Math.ceil(totalWords / STAGE_SIZE));
    const clearedStages = Math.min(totalStages, Math.floor(progressed / STAGE_SIZE));
    const allCleared = progressed >= totalWords && totalWords > 0;
    const stageIndex = allCleared ? totalStages : clearedStages + 1;
    const stageCap = allCleared
      ? STAGE_SIZE
      : Math.min(STAGE_SIZE, totalWords - clearedStages * STAGE_SIZE);
    const inStage = allCleared ? stageCap : progressed - clearedStages * STAGE_SIZE;
    return {
      bankName: bank.name,
      progressed,
      totalWords,
      stageIndex,
      totalStages,
      inStage,
      stageCap,
      clearedStages,
      allCleared,
    };
  }

  /** 伙伴亲密度经验（slot: 'riders' | 'pets'） */
  getCompanionXp(slot, id) {
    return Number(this.data.companionXp?.[slot]?.[id]) || 0;
  }

  /** 当前出战骑手与伴飞宠物的等级信息 */
  getActiveCompanionLevels() {
    const riderId = this.data.equipped.rider;
    const petId = this.data.equipped.pet;
    return {
      rider: getCompanionLevelInfo(this.getCompanionXp('riders', riderId)),
      pet: getCompanionLevelInfo(this.getCompanionXp('pets', petId)),
    };
  }

  /** 结算时给当前出战骑手与伴飞宠物增加亲密度经验 */
  addCompanionXp(amount) {
    const gain = Math.max(0, Math.round(Number(amount) || 0));
    const riderId = this.data.equipped.rider;
    const petId = this.data.equipped.pet;
    if (!this.data.companionXp) this.data.companionXp = { riders: {}, pets: {} };
    if (!this.data.companionXp.riders) this.data.companionXp.riders = {};
    if (!this.data.companionXp.pets) this.data.companionXp.pets = {};

    const riderBefore = getCompanionLevelInfo(this.getCompanionXp('riders', riderId));
    const petBefore = getCompanionLevelInfo(this.getCompanionXp('pets', petId));

    this.data.companionXp.riders[riderId] = riderBefore.xp + gain;
    this.data.companionXp.pets[petId] = petBefore.xp + gain;
    this.save();

    const riderAfter = getCompanionLevelInfo(this.data.companionXp.riders[riderId]);
    const petAfter = getCompanionLevelInfo(this.data.companionXp.pets[petId]);
    return {
      gain,
      riderId,
      petId,
      riderBefore,
      riderAfter,
      riderLeveledUp: riderAfter.lv > riderBefore.lv,
      petBefore,
      petAfter,
      petLeveledUp: petAfter.lv > petBefore.lv,
    };
  }

  getWorldBestStars(worldId) {
    return this.data.worldBestStars[worldId] || 0;
  }

  recordWorldResult(worldId, earnedRatingStars, collectedStars) {
    const prev = this.data.worldBestStars[worldId] || 0;
    if (earnedRatingStars > prev) {
      this.data.worldBestStars[worldId] = earnedRatingStars;
    }
    this.data.stars += collectedStars;
    this.save();
  }

  // ── 个人排行榜（按考试各一张）──────────────────────────────
  /**
   * 记一局成绩，并算出它在个人排行榜上的名次。
   *
   * 成绩 = 本局耗时（timeMs），越短越强。同一场考试内跨档位、跨场景统一记一张榜：
   * 孩子关心的是「这次比我自己以前所有局快多少」。
   * KET 与 PET 的榜分开——两套词难度不同，混在一起比没有意义。
   * 同耗时并列（再比答对数，都相同则共享同一名次）。
   *
   * @returns {{rank:number, total:number, best:number|null, isBest:boolean, top:Array}}
   *   best 是最佳耗时（ms），榜上空着时为 null；
   *   top 是榜上最快的几局（含本局标记 isThis），结算页直接列出
   */
  recordRun({ timeMs, correct = 0, total = 0, stars = 0, worldId, bankId }) {
    const bank = bankId ? getBankById(bankId) : this.currentBank;
    const run = {
      at: Date.now(),
      timeMs: Math.max(0, Math.round(Number(timeMs) || 0)),
      correct: Math.max(0, Math.round(Number(correct) || 0)),
      total: Math.max(0, Math.round(Number(total) || 0)),
      stars: Math.max(0, Math.round(Number(stars) || 0)),
      worldId: worldId || this.data.worldId,
      bankId: bank.id,
    };
    const runs = this._runsOf(bank.examId);
    runs.push(run);
    // 只留最近的 MAX_RUNS 局，避免存档无限膨胀
    if (runs.length > MAX_RUNS) runs.splice(0, runs.length - MAX_RUNS);
    this.save();
    return this.getRunRank(run, bank.examId);
  }

  _runsOf(examId) {
    if (!this.data.runsByExam[examId]) this.data.runsByExam[examId] = [];
    return this.data.runsByExam[examId];
  }

  /** 某场考试的历史局数 */
  getRunCount(examId = this.data.examId) {
    return this._runsOf(examId).length;
  }

  /**
   * 某一局在榜上的名次：比我快的局数 + 1（只在同一场考试内比）。
   *
   * 计时本位的排名，比较方向与旧版按得分排名相反：耗时短的排在前面。
   * 完全同耗时（到毫秒）再比答对数——答对数多的算更「干净」的一局，
   * 但额外给的星星不影响名次。
   *
   * 返回值里带上榜上最快的 TOP_RUNS 局，结算页直接把它列出来：
   * 孩子看到「这次排在谁后面、差多少」比只看一个名次更有实感。
   */
  getRunRank(run, examId = getExamIdOfBank(run.bankId)) {
    // 只和同题量的历史局比耗时（15 题新局不和旧版 30 题混排，避免少做一半题误报破纪录）
    const runTotal = Number(run.total) || 15;
    const runs = this._runsOf(examId).filter((r) => (Number(r.total) || 30) === runTotal);
    const rt = Number(run.timeMs) || 0;
    const rc = Number(run.correct) || 0;
    let ahead = 0;
    let tied = false;
    let best = null; // 最快耗时（ms）
    for (const r of runs) {
      const t = Number(r.timeMs) || 0;
      if (t > 0 && (best === null || t < best)) best = t;
      if (r === run) continue;
      const c = Number(r.correct) || 0;
      if (t < rt || (t === rt && c > rc)) ahead++;
      else if (t === rt && c === rc) tied = true;
    }
    // isBest 只认「严格快过以前的每一局」：同耗时同名次也算 #1，
    // 但不能把平纪录说成「新纪录」，烟花也不该为平局放。
    return {
      rank: ahead + 1,
      total: runs.length,
      best,
      isBest: ahead === 0 && !tied,
      top: this._topRuns(run, runs),
    };
  }

  /**
   * 榜上最快的前 TOP_RUNS 局，标记出本局那一条。
   *
   * 名次与 getRunRank 同一口径：严格比我快的局数 + 1，所以同耗时的局
   * 共享名次（榜上会出现两个 #2），不会为了好看硬造一个假顺序。
   * 本局大概率在榜上（刚跑完的局通常不慢），但也可能掉出前 5 —— 那时
   * 列表里没有标记项，结算页顶部的 #N 仍然说得清它排在哪。
   */
  _topRuns(run, runs) {
    const better = (a, b) => {
      const ta = Number(a.timeMs) || 0;
      const tb = Number(b.timeMs) || 0;
      if (ta !== tb) return ta < tb;
      return (Number(a.correct) || 0) > (Number(b.correct) || 0);
    };
    // 先按同一口径排序：耗时短的在前，同耗时答对多的在前。
    // 再按「严格更好的局数」算名次，保证和 getRunRank 的 ahead+1 一致。
    const sorted = [...runs].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
    return sorted.slice(0, TOP_RUNS).map((r) => {
      let ahead = 0;
      for (const o of runs) if (o !== r && better(o, r)) ahead++;
      return {
        rank: ahead + 1,
        timeMs: Number(r.timeMs) || 0,
        correct: Number(r.correct) || 0,
        total: Number(r.total) || 0,
        at: Number(r.at) || 0,
        isThis: r === run && run != null,
      };
    });
  }

  isUnlocked(category, id) {
    return (this.data.unlocked[category] || []).includes(id);
  }

  unlockAndEquip(category, equipKey, id, cost) {
    if (this.isUnlocked(category, id)) {
      this.data.equipped[equipKey] = id;
      this.save();
      return { ok: true, newlyUnlocked: false };
    }
    if (this.data.stars < cost) {
      return { ok: false, reason: 'not_enough_stars' };
    }
    this.data.stars -= cost;
    this.data.unlocked[category].push(id);
    this.data.equipped[equipKey] = id;
    this.save();
    return { ok: true, newlyUnlocked: true };
  }
}

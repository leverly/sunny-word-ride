// 本地持久化：星星、关卡星级、单词熟练度、已解锁与穿戴的 3D 装扮、当前词库与场景
//
// 两套考试词库（KET / PET）的进度完全隔离：
//   · 词 id 自带考试前缀（`ket:apple`），记忆曲线表与错题本天然按词库分开
//   · 个人排行榜按考试各存一份，KET 的分不和 PET 的比
//   · 每套考试一本词库（原先把词表按频段拆成三档给玩家选，现已合并）
import {
  DEFAULT_EXAM_ID,
  EXAM_WORDS,
  getBankById,
  getExamById,
  getExamIdOfBank,
} from './wordbanks.js';
import { DEFAULT_SPEED_ID, SPEED_KEYS } from './speeds.js';

const STORAGE_KEY = 'sunny-word-ride:v1';

// 个人排行榜最多保留的局数：再多也只是一串数字，还会把存档撑大
const MAX_RUNS = 60;

// 结算页展示的前 N 名
const TOP_RUNS = 5;

// 加速道具一次最多囤几张：再往上就只是数字，卡片上也不好读
export const BOOST_MAX_STOCK = 9;

// 单人骑行速度档的合法值来自 data/speeds.js（1/2/3 档），存档里只存 id。

function defaultState() {
  return {
    // 新手赠送 1500 颗星：按新经济（1 局 ≈ 300 星）刚好兑换一件起手档商品
    stars: 1500,
    // 星星经济版本：单局收入 ×5、商店按「局」重定价（见 data/customization.js）。
    // 老存档没有这个字段 → 读档时把余额同比例折算一次（见 _load）。
    economyVersion: 2,
    soundOn: true,
    // 三路独立音量（0..1）：语音朗读 / 交互音效 / 背景音乐
    volumes: { voice: 1, sfx: 1, bgm: 1 },
    // 无障碍：跟随系统 prefers-reduced-motion
    reducedMotion: false,
    // 护眼节律：累计游玩秒数（每次会话累加，跨局保留）
    playSeconds: 0,
    lastBreakPromptAt: 0,
    speed: DEFAULT_SPEED_ID, // 单人骑行速度：easy=1档慢 / normal=2档标准 / fast=3档快
    // 速度档迁移标记：旧存档（没有这个字段）从未有过速度 UI，统一落到 1 档
    speedVersion: 1,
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
    // 加速道具库存：{ [boostId]: 张数 }，可反复兑换、用一张少一张
    boostStock: {},
    // 正在生效的加速：{ id, mul, until }；until 是真实时间戳，
    // 到点自动清空（见 getActiveBoost）。同一时间只允许一张生效。
    activeBoost: null,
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
    // 出题难度（0..1），由上一局的首次答对率驱动：
    //   目标区间 85%–95%：高于区间就加难，低于就降难，区间内不动。
    //   键是 `${examId}:${mode}`，mode = solo | duel —— 分屏对战只有看词识义，
    //   和单人对局不是一个难度尺度，混用会让一边的表现把另一边调歪。
    //   无限模式单独一档：它没有固定题量，一局出错就结束，准确率尺度和普通局不同。
    difficultyByMode: {
      'ket:solo': 0.45, 'ket:duel': 0.45, 'ket:endless': 0.45,
      'pet:solo': 0.45, 'pet:duel': 0.45, 'pet:endless': 0.45,
    },
    // 无限模式最佳纪录：按考试各存一份，记「这一局坚持到第几题」。
    // 无限局的题量不固定，没法和固定 15 题的耗时排行榜混排，所以单独存。
    endlessBest: {
      ket: { questions: 0, correct: 0 },
      pet: { questions: 0, correct: 0 },
    },
    // 个人排行榜：按考试各一张榜，每局结束记一条 { at, timeMs, correct, total, stars, worldId, bankId }
    //   本局成绩 = 完成整局的耗时 timeMs，越短越强，排名按它从小到大算
    //   stars 是本局路上捡到的星星数（只做货币，不参与排名）
    runsByExam: { ket: [], pet: [] },
    // 当前词库：examId 决定用哪套词（每套考试一本词库，不再分档）
    examId: DEFAULT_EXAM_ID,
    worldId: 'forest', // 当前选择的 3D 场景（世界维度）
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
/** 难度地图清洗：只接受 0..1 的有限数，缺项补默认值 */
const DEFAULT_DIFFICULTY = 0.45;
function sanitizeDifficultyMap(map) {
  const out = {};
  const modes = ['solo', 'duel', 'endless'];
  for (const exam of ['ket', 'pet']) for (const mode of modes) {
    const key = `${exam}:${mode}`;
    const v = Number(map?.[key]);
    out[key] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_DIFFICULTY;
    const b = Number(map?.[`${key}:bias`]);
    if (Number.isFinite(b)) out[`${key}:bias`] = Math.max(-3, Math.min(3, b));
  }
  return out;
}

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
        // 速度档：老存档没有这个字段 → 留在 undefined，成为独立的「旧纪录」组，
        // 不和任何新档位混排（旧纪录跑在 19/16 的固定速度上）
        speed: SPEED_KEYS.has(r.speed) ? r.speed : undefined,
      }))
    : [];
}

/** 加速库存清洗：只留 0..上限的整数，0 张的条目直接丢掉 */
function sanitizeBoostStock(map) {
  const out = {};
  for (const [id, n] of Object.entries(map || {})) {
    const v = Math.max(0, Math.min(BOOST_MAX_STOCK, Math.round(Number(n) || 0)));
    if (v > 0) out[id] = v;
  }
  return out;
}

/** 生效中的加速清洗：字段不对或已经过期都当作没有 */
function sanitizeActiveBoost(b) {
  if (!b || typeof b !== 'object') return null;
  const mul = Number(b.mul);
  const until = Number(b.until);
  if (!Number.isFinite(mul) || mul <= 1 || mul > 4) return null;
  if (!Number.isFinite(until) || until <= Date.now()) return null;
  return { id: String(b.id || ''), mul, until };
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

      // 当前词库：合并后词库 id 就是考试 id。
      // 旧存档里的档位 id（'b1'/'b2'/'b3'、'ket-b2'）统一解析回所属考试：
      // 记忆盒子按词 id 存，所以「练过一半的档位」并进整本词库后进度照旧接得上。
      const legacyBankId = parsed.wordBankId
        || (parsed.bankByExam?.[parsed.examId]);
      const examId = getExamById(
        parsed.examId || (legacyBankId ? getExamIdOfBank(legacyBankId) : base.examId)
      ).id;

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
        difficultyByMode: sanitizeDifficultyMap(parsed.difficultyByMode),
        // 加速道具：库存清洗一次；生效区间过期就由 sanitizeActiveBoost 丢掉
        boostStock: sanitizeBoostStock(parsed.boostStock),
        activeBoost: sanitizeActiveBoost(parsed.activeBoost),
        // 老存档没有无限模式记录，用默认空表补齐；已存的记录原样保留
        endlessBest: { ...base.endlessBest, ...(parsed.endlessBest || {}) },
        runsByExam,
        examId,
        worldId: parsed.worldId || base.worldId,
        // 速度档：只认三档合法值，老存档/脏数据一律回到 1 档
        speed: SPEED_KEYS.has(parsed.speed) ? parsed.speed : base.speed,
      };
      // 旧字段不再使用，避免和新结构并存造成歧义
      delete data.runs;
      delete data.wordBankId;
      delete data.bankByExam;

      // 速度档 v1：引入速度选择 UI 之前，存档里的 speed 字段从未被玩家改过
      // （旧默认 normal），所以老存档统一落到 1 档慢骑；之后由首页药丸显式保存。
      if ((Number(parsed.speedVersion) || 0) < 1) {
        data.speed = DEFAULT_SPEED_ID;
        data.speedVersion = 1;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch {
          // 写回失败不阻断启动，本次会话仍按 1 档工作
        }
      }

      // 星星经济 v2：单局收入 ×5、商店改按「局」定价（见 customization.js）。
      // 老存档余额同比例折算，否则已攒的星星会被价格通胀吃掉大半购买力。
      // 这一步必须立刻写回：存档里没有版本标记就会每次读档都命中，
      // 只靠内存迁移会在刷新后重复 ×5。
      if ((Number(parsed.economyVersion) || 1) < 2) {
        data.stars = Math.round(data.stars * 5);
        data.economyVersion = 2;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch {
          // 写回失败不阻断启动：本次会话仍按折算后的余额工作
        }
      }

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

  // ── 词库：考试（KET / PET） ─────────────────────────────────
  get examId() { return this.data.examId; }

  get currentExam() { return getExamById(this.data.examId); }

  /**
   * 当前词库 id，等于考试 id（'ket' / 'pet'）。
   * 保留这个名字是因为排行榜记录、结算卡片都在用它；值本身不再带档位。
   */
  get wordBankId() { return this.data.examId; }

  get currentBank() { return getBankById(this.wordBankId); }

  get currentWords() { return this.currentBank.words; }

  /** 当前考试的全部词：首页统计、出题与干扰项都用它 */
  get examWords() { return EXAM_WORDS[this.data.examId] || []; }

  setWorldId(worldId) {
    if (!worldId || worldId === this.data.worldId) return;
    this.data.worldId = worldId;
    this.save();
  }

  /** 切换考试（KET ↔ PET）：两套词的进度、错题本、排行榜各自独立 */
  setExam(examId) {
    const id = getExamById(examId).id;
    if (id === this.data.examId) return;
    this.data.examId = id;
    this.save();
  }

  /** 按词库 id 切词库；词库 id 即考试 id，等同于 setExam（保留给旧调用点） */
  setWordBank(bankId) {
    if (!bankId) return;
    this.setExam(getBankById(bankId).examId);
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
    // 只接受三档合法值：UI 传错时不要让存档里留下一个引擎认不出的档位
    if (!SPEED_KEYS.has(speed)) return;
    if (this.data.speed === speed) return;
    this.data.speed = speed;
    this.save();
  }

  addStars(n) {
    this.data.stars = Math.max(0, this.data.stars + n);
    this.save();
  }

  // ── 加速道具（可重复兑换的消耗品）──────────────────────────
  //
  // 模型：库存按 id 计数，用一张少一张；生效中的加速单独一条 activeBoost，
  // 同一时间只允许一张（1.5 倍和 2 倍不会叠加）。
  // 计时走真实时间（Date.now），所以暂停、退出、关掉页面都照常流逝，
  // 到点后 getActiveBoost 自动把 activeBoost 清掉 —— 这就是「过期自动消失」。

  get boostMaxStock() { return BOOST_MAX_STOCK; }

  getBoostStock(id) {
    return Math.max(0, Math.round(Number(this.data.boostStock?.[id]) || 0));
  }

  /** 所有加速道具的库存总数（商店标签上的「×N」） */
  getBoostStockTotal() {
    let total = 0;
    for (const n of Object.values(this.data.boostStock || {})) {
      total += Math.max(0, Math.round(Number(n) || 0));
    }
    return total;
  }

  /**
   * 当前生效的加速；没有或已过期返回 null。
   * 过期时会顺手清掉并存盘，保证下次读档不会再看到它。
   */
  getActiveBoost(now = Date.now()) {
    const b = this.data.activeBoost;
    if (!b) return null;
    const until = Number(b.until);
    if (!Number.isFinite(until) || now >= until) {
      this.data.activeBoost = null;
      this.save();
      return null;
    }
    return {
      id: b.id,
      mul: Number(b.mul) || 1,
      until,
      remainMs: until - now,
    };
  }

  /** 兑换一张：扣星、库存 +1。item 形如 SPEED_BOOSTS 的一项。 */
  buyBoost(item) {
    if (!item || !item.id) return { ok: false, reason: 'invalid' };
    const cost = Number(item.cost);
    if (!Number.isFinite(cost) || cost < 0) return { ok: false, reason: 'invalid' };
    if (this.data.stars < cost) return { ok: false, reason: 'not_enough_stars' };
    const stock = this.getBoostStock(item.id);
    if (stock >= BOOST_MAX_STOCK) return { ok: false, reason: 'full' };
    this.data.stars -= cost;
    this.data.boostStock = { ...(this.data.boostStock || {}), [item.id]: stock + 1 };
    this.save();
    return { ok: true, stock: stock + 1 };
  }

  /**
   * 使用一张：库存 -1，开始 15 分钟生效（可跨局）。
   * 已有加速在生效时拒绝 —— 两种倍率不叠加，也避免误烧第二张。
   */
  useBoost(item) {
    if (!item || !item.id) return { ok: false, reason: 'invalid' };
    const stock = this.getBoostStock(item.id);
    if (stock <= 0) return { ok: false, reason: 'no_stock' };
    const active = this.getActiveBoost();
    if (active) return { ok: false, reason: 'active', active };
    const minutes = Math.max(1, Number(item.minutes) || 15);
    const until = Date.now() + minutes * 60 * 1000;
    this.data.boostStock = { ...(this.data.boostStock || {}), [item.id]: stock - 1 };
    this.data.activeBoost = { id: item.id, mul: Number(item.mul) || 1, until };
    this.save();
    return { ok: true, until };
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
   * 错题数量。默认统计当前考试——错题本本来就是「这场考试的错题」。
   */
  getMistakeCount(bankId) {
    const ids = new Set(Object.keys(this.data.mistakes));
    if (!ids.size) return 0;
    if (!bankId) return this.examWords.filter((w) => ids.has(w.id)).length;
    return getBankById(bankId).words.filter((w) => ids.has(w.id)).length;
  }

  /** 错题本里的词 id 集合（默认当前考试） */
  getMistakeIds(bankId) {
    const all = new Set(Object.keys(this.data.mistakes));
    if (!bankId) {
      const inExam = new Set(this.examWords.map((w) => w.id));
      return new Set([...all].filter((id) => inExam.has(id)));
    }
    const inBank = new Set(getBankById(bankId).words.map((w) => w.id));
    return new Set([...all].filter((id) => inBank.has(id)));
  }

  // ── 自适应难度（跨局）──────────────────────────────────────
  //
  // 难度是「出题」层面的旋钮，不是单词本身的进度：
  //   · 低难度：题型偏看词识义、干扰项差异更大、到期词先挑熟的
  //   · 高难度：题型更早进听音/拼写、干扰项更同质、到期词先挑逾期最久的
  // 出哪几个词由记忆曲线决定（错题 → 到期复习 → 新词，已掌握的不再出现），
  // 见 questions.js 的 pickStudyWords；难度只调题型与干扰项，不改变这个顺序。
  // 每局结束按「首次答对率」调一格，目标把准确率压在 85%–95%。
  //
  // 为什么要跨局而不是局内改题：题单在开局时就定好了，局内换题会破坏
  // 「同一套题」的公平性（双人模式尤其），也会让孩子觉得题目在跳。

  /** 出题难度（0..1）。mode = 'solo' | 'duel' | 'endless'，默认单人。 */
  getDifficulty(mode = 'solo') {
    const key = `${this.data.examId}:${mode}`;
    const v = Number(this.data.difficultyByMode?.[key]);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_DIFFICULTY;
  }

  // ── 无限模式纪录（按考试各一份）────────────────────────────
  //
  // 无限局没有「完成」这个终点：生命耗尽才结束。题量随机，不能和固定
  // 题量的耗时榜一起排，所以单独记「坚持到第几题」，只和自己比。

  /** 当前考试（或指定考试）无限模式的最佳坚持题数；没有纪录时返回 0 */
  getEndlessBest(examId = this.data.examId) {
    const rec = this.data.endlessBest?.[examId];
    return Math.max(0, Math.round(Number(rec?.questions) || 0));
  }

  /** 这一局的最佳答对数（仅用于展示纪录细节） */
  getEndlessBestDetail(examId = this.data.examId) {
    const rec = this.data.endlessBest?.[examId];
    return {
      questions: Math.max(0, Math.round(Number(rec?.questions) || 0)),
      correct: Math.max(0, Math.round(Number(rec?.correct) || 0)),
    };
  }

  /**
   * 记一局无限模式成绩。只有「比旧纪录坚持得更久」才写入。
   * @returns {{prevBest:number, best:number, isBest:boolean, bestCorrect:number}}
   */
  recordEndlessRun({ questions = 0, correct = 0 } = {}) {
    const examId = this.data.examId;
    const q = Math.max(0, Math.round(Number(questions) || 0));
    const c = Math.max(0, Math.round(Number(correct) || 0));
    const rec = this.data.endlessBest?.[examId];
    const prevBest = Math.max(0, Math.round(Number(rec?.questions) || 0));
    const isBest = q > prevBest;
    if (isBest) {
      this.data.endlessBest = { ...(this.data.endlessBest || {}) };
      this.data.endlessBest[examId] = { questions: q, correct: c };
      this.save();
    }
    return {
      prevBest,
      best: isBest ? q : prevBest,
      isBest,
      bestCorrect: isBest ? c : Math.max(0, Math.round(Number(rec?.correct) || 0)),
    };
  }

  /**
   * 用一局的「首次答对率」调整下一局难度。
   *
   * 目标带 85%–95%，中心 90%。控制律是「比例 + 积分」：
   *   每局误差 e = 0.90 - acc，难度按 e × 增益 移动。
   * 纯比例控制会在带里来回抖（15 题噪声 ≈ ±7%），所以：
   *   1. 带内把步子减半（只做微调，不越过带）
   *   2. 连续同向偏差时累积（accum），让小样本也能慢慢推到位
   *   3. 单步封顶 0.10，避免一局把难度甩到极端
   * 上调比下调更保守：太难比太简单更挫伤人。
   */
  noteRoundAccuracy(accuracy, mode = 'solo') {
    const acc = Number(accuracy);
    if (!Number.isFinite(acc)) return this.getDifficulty(mode);

    const key = `${this.data.examId}:${mode}`;
    const cur = this.getDifficulty(mode);

    const TARGET = 0.90;
    // 正 = 答得太好 → 加难；负 = 跟不上 → 降难
    const err = acc - TARGET;

    // 积分项：同一方向连续偏就攒，反向立刻清零
    const accs = this.data.difficultyByMode;
    const biasKey = `${key}:bias`;
    const prevBias = Number(accs?.[biasKey]) || 0;
    const sameSign = Math.sign(err) === Math.sign(prevBias) && prevBias !== 0;
    const bias = Math.max(-3, Math.min(3, (sameSign ? prevBias : 0) + Math.sign(err)));

    // 带内（85%–95%）：只微调，且不越过带
    const inBand = acc >= 0.85 && acc <= 0.95;
    let step;
    if (inBand) step = err * 0.25;
    else step = err * (0.55 + Math.abs(bias) * 0.12);

    step = Math.max(-0.10, Math.min(0.10, step));
    // 上调更保守（减半），下调保持
    if (step > 0) step *= 0.7;

    let next = Math.max(0, Math.min(1, cur + step));
    if (next !== cur || bias !== prevBias) {
      this.data.difficultyByMode = { ...(accs || {}) };
      this.data.difficultyByMode[key] = next;
      this.data.difficultyByMode[biasKey] = bias;
      this.save();
    }
    return next;
  }

  /**
   * 单个词是否已掌握 = 盒子 >= 3（连续答对 3 次以上），且不在错题本里。
   *
   * 出题（pickStudyWords）用同一口径排除熟词，所以必须只有一处定义：
   * 两处阈值一旦走散，就会出现「首页说已掌握、开一局又考它」的矛盾。
   */
  isMastered(wordId) {
    const sc = this.data.wordSched[wordId];
    return Boolean(sc) && (sc.box || 0) >= 3 && !this.data.mistakes[wordId];
  }

  /**
   * 已掌握的词数（口径同 isMastered）。
   * 默认只统计当前考试，否则首页会出现「KET 练了 30 + PET 练了 20 = 50」的假进度。
   */
  getMasteredCount(bankId) {
    const words = bankId ? getBankById(bankId).words : this.examWords;
    return words.filter((w) => this.isMastered(w.id)).length;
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
  recordRun({ timeMs, correct = 0, total = 0, stars = 0, worldId, bankId, speed }) {
    const bank = bankId ? getBankById(bankId) : this.currentBank;
    const run = {
      at: Date.now(),
      timeMs: Math.max(0, Math.round(Number(timeMs) || 0)),
      correct: Math.max(0, Math.round(Number(correct) || 0)),
      total: Math.max(0, Math.round(Number(total) || 0)),
      stars: Math.max(0, Math.round(Number(stars) || 0)),
      worldId: worldId || this.data.worldId,
      bankId: bank.id,
      // 速度档：不同档的耗时不可比，排行榜按档分开（见 getRunRank）
      speed: SPEED_KEYS.has(speed) ? speed : this.data.speed,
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
    // 只和同题量、同速度档的历史局比耗时。
    // 15 题新局不和旧版 30 题混排；1 档慢骑也不和 3 档快骑混排，
    // 旧存档没有 speed 字段的局单独归为 legacy，不再和新档位比较。
    const runTotal = Number(run.total) || 15;
    const runSpeed = run.speed || 'legacy';
    const runs = this._runsOf(examId).filter((r) => (
      (Number(r.total) || 30) === runTotal && (r.speed || 'legacy') === runSpeed
    ));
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
      speed: run.speed || 'legacy',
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

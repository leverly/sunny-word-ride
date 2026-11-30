// 本地持久化：星星、关卡星级、单词熟练度、已解锁与穿戴的 3D 装扮、当前词库与场景
import { ALL_WORDS, DEFAULT_BANK_ID, getBankById } from './wordbanks.js';

const STORAGE_KEY = 'sunny-word-ride:v1';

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
      rider: 'bunny',
      bike: 'sunny',
      pet: 'star',
    },
    unlocked: {
      riders: ['bunny'],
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
    //   box   0..5 熟练盒子（间隔递增）
    //   due   下次该复习的时间戳（ms）
    //   seen  累计作答次数
    //   right 累计答对
    //   wrong 累计答错
    //   last  上次作答时间戳（ms）
    wordSched: {},
    // 错题本：答错的词 id 集合（答对两次后移出）
    mistakes: {},
    wordBankId: DEFAULT_BANK_ID, // 当前练习词库（难度维度）
    worldId: 'forest', // 当前选择的 3D 场景（世界维度）
  };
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
      return {
        ...base,
        ...parsed,
        equipped: { ...base.equipped, ...(parsed.equipped || {}) },
        unlocked: {
          riders: parsed.unlocked?.riders || base.unlocked.riders,
          bikes: parsed.unlocked?.bikes || base.unlocked.bikes,
          pets: parsed.unlocked?.pets || base.unlocked.pets,
        },
        worldBestStars: { ...base.worldBestStars, ...(parsed.worldBestStars || {}) },
        volumes: { ...base.volumes, ...(parsed.volumes || {}) },
        wordSched: { ...(parsed.wordSched || {}) },
        mistakes: { ...(parsed.mistakes || {}) },
        // 旧版本可能残留已废弃的词库/场景 id，失效则回退默认
        wordBankId: getBankById(parsed.wordBankId || base.wordBankId).id,
        worldId: parsed.worldId || base.worldId,
      };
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
  get wordBankId() { return this.data.wordBankId; }
  get currentBank() { return getBankById(this.data.wordBankId); }
  get currentWords() { return this.currentBank.words; }
  get worldId() { return this.data.worldId; }

  setWorldId(worldId) {
    if (!worldId || worldId === this.data.worldId) return;
    this.data.worldId = worldId;
    this.save();
  }

  setWordBank(bankId) {
    if (!bankId || bankId === this.data.wordBankId) return;
    this.data.wordBankId = getBankById(bankId).id;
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

  /** 当前错题数量（可限定词库） */
  getMistakeCount(bankId) {
    const ids = new Set(Object.keys(this.data.mistakes));
    if (!bankId) return ids.size;
    return getBankById(bankId).words.filter((w) => ids.has(w.id)).length;
  }

  /** 错题本里的词 id 集合（可限定词库） */
  getMistakeIds(bankId) {
    const all = new Set(Object.keys(this.data.mistakes));
    if (!bankId) return all;
    const inBank = new Set(getBankById(bankId).words.map((w) => w.id));
    return new Set([...all].filter((id) => inBank.has(id)));
  }

  /** 已掌握 = 盒子 >= 3（连续答对 3 次以上），且不在错题本里 */
  getMasteredCount(bankId) {
    const words = bankId ? getBankById(bankId).words : ALL_WORDS;
    return words.filter((w) => {
      const sc = this.data.wordSched[w.id];
      return sc && sc.box >= 3 && !this.data.mistakes[w.id];
    }).length;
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

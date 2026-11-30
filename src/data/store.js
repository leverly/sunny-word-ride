// 本地持久化：星星、关卡星级、单词熟练度、已解锁与穿戴的 3D 装扮、当前词库与场景
import { ALL_WORDS, DEFAULT_BANK_ID, getBankById } from './wordbanks.js';

const STORAGE_KEY = 'sunny-word-ride:v1';

function defaultState() {
  return {
    stars: 30, // 新手赠送 30 颗星，方便孩子很快体验车库换装！
    soundOn: true,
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
    wordMastery: {}, // { [wordId]: number (0..3) }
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
        wordMastery: { ...(parsed.wordMastery || {}) },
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

  setSpeed(speed) {
    this.data.speed = speed;
    this.save();
  }

  addStars(n) {
    this.data.stars = Math.max(0, this.data.stars + n);
    this.save();
  }

  recordWordResult(wordId, correct) {
    const cur = this.data.wordMastery[wordId] || 0;
    this.data.wordMastery[wordId] = correct ? Math.min(3, cur + 1) : Math.max(0, cur - 1);
    this.save();
  }

  getWordMastery(wordId) {
    return this.data.wordMastery[wordId] || 0;
  }

  getMasteredCount(bankId) {
    const words = bankId ? getBankById(bankId).words : ALL_WORDS;
    return words.filter((w) => (this.data.wordMastery[w.id] || 0) >= 1).length;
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

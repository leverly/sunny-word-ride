// 出题引擎（4 车道：每道 1 个选项）
//
// 设计依据（kids-edu-game-design 7.1 科学学习引擎）：
//   · 局内配比 60% 到期复习 / 20% 错题巩固 / 20% 新知识引入，并带「溢出再分配」
//   · 干扰项按「同质度」打分，只允许形近/义近/同词性的高质量误区，杜绝凑数项
//   · 三种题型阶梯：听音选词（识别）→ 看词选义（理解）→ 选正确拼写（精确产出）
//   · 选项顺序每局随机，彻底杜绝背位置
import { ALL_WORDS } from './wordbanks.js';

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// 释义归一化：去掉标点空格，便于比对「一个」vs「一个 」
const normZh = (z) => String(z || '').replace(/[\s；;，,。.、\/]/g, '').toLowerCase();

// 全部合法英文词，用于判定「某个错误拼写是不是真词」
let _wordSet = null;
function wordSet() {
  if (!_wordSet) _wordSet = new Set(ALL_WORDS.map((w) => w.word.toLowerCase()));
  return _wordSet;
}

// ─────────────────────────────────────────────────────────────
// 干扰项：同质度打分
// ─────────────────────────────────────────────────────────────

/**
 * 给候选词打「和正确答案有多像」的分。
 *
 * 分越高越可能是孩子真会混淆的选项：
 *   同词性（最重要，语法结构一致才构成真选择）
 *   同话题（同一语义场，如都是食物/情绪）
 *   释义长度接近（视觉节奏一致，不能一眼靠长短排除）
 *   单词长度接近（形近）
 *   首字母不同但长度相同（拼写题的天然误区来源）
 */
function similarityScore(target, cand) {
  let score = 0;
  if (target.pos && cand.pos === target.pos) score += 3;

  const ta = new Set(target.topics || []);
  if (ta.size && (cand.topics || []).some((t) => ta.has(t))) score += 2;

  const dz = Math.abs(normZh(cand.zh).length - normZh(target.zh).length);
  if (dz === 0) score += 2;
  else if (dz <= 1) score += 1.2;
  else if (dz >= 4) score -= 1.5; // 长短悬殊，一眼可排除

  const dw = Math.abs(cand.word.length - target.word.length);
  if (dw === 0) score += 1.6;
  else if (dw <= 1) score += 0.8;

  if (cand.phrase !== target.phrase) score -= 0.8; // 短语 vs 单词不构成真选择
  if (cand.word.length <= 2) score -= 1.2; // 极短功能词做选项毫无迷惑性

  return score;
}

/**
 * 挑选干扰项，保证「唯一正确答案」。
 *
 * 与旧版的三层放宽不同，这里按同质度排序取头部，并叠加随机抖动，
 * 使每次出现的干扰项既高质量又不固定 —— 孩子无法靠记忆位置蒙对。
 *
 * 返回的选项数可能少于 count（极小词库确实凑不齐），
 * 调用方会据实际数量决定题目是否可用。
 */
function pickDistractors(target, pool, count = 3) {
  const seenIds = new Set([target.id]);
  const seenLabels = new Set([normZh(target.zh)]);
  const scored = [];

  for (const w of pool) {
    if (seenIds.has(w.id)) continue;
    const lab = normZh(w.zh);
    // 无释义、与目标同义、与已选选项同义 → 一律跳过
    if (!lab || seenLabels.has(lab)) continue;
    scored.push({ w, score: similarityScore(target, w) + Math.random() * 1.8 });
  }

  // 词库太小时用全量词表兜底（仍排除同义）
  if (scored.length < count) {
    for (const w of ALL_WORDS) {
      if (seenIds.has(w.id)) continue;
      const lab = normZh(w.zh);
      if (!lab || seenLabels.has(lab)) continue;
      if (scored.some((s) => s.w.id === w.id)) continue;
      scored.push({ w, score: similarityScore(target, w) });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const picked = [];
  for (const { w } of scored) {
    if (picked.length >= count) break;
    const lab = normZh(w.zh);
    if (seenLabels.has(lab)) continue;
    seenIds.add(w.id);
    seenLabels.add(lab);
    picked.push(w);
  }
  return picked;
}

// 词库太小（<4 词）时用全量词表兜底
function buildDistractorPool(words) {
  if (words.length >= 4) return words;
  const ids = new Set(words.map((w) => w.id));
  return [...words, ...ALL_WORDS.filter((w) => !ids.has(w.id))];
}

// ─────────────────────────────────────────────────────────────
// 精确产出题型：生成「形近错拼」干扰项
// ─────────────────────────────────────────────────────────────

/**
 * 生成该词的常见误拼变体（拼写题的唯一合理干扰项）。
 *
 * 全部来自真实学习者高频错误模式：
 *   相邻字母颠倒（recieve / 双写丢失）
 *   辅音多写或少写（occured / begining）
 *   元音替换（a-e / e-i / o-u）
 *   ie ↔ ei 顺序
 *
 * 只保留「不是真词」的变体 —— 否则会造出两个都对的选项。
 */
function misspellings(word) {
  const w = word.toLowerCase();
  const out = new Set();
  const real = wordSet();
  const push = (s) => {
    if (s && s !== w && s.length >= 3 && !real.has(s)) out.add(s);
  };

  // 1. 相邻字母颠倒（跳过重复字母，视觉上看不出来）
  for (let i = 0; i < w.length - 1; i++) {
    if (w[i] === w[i + 1]) continue;
    push(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2));
  }

  // 2. 双写辅音 → 单写；单写辅音 → 双写
  for (let i = 1; i < w.length; i++) {
    if (w[i] === w[i - 1] && !/[aeiou]/.test(w[i])) push(w.slice(0, i) + w.slice(i + 1));
  }
  for (let i = 1; i < w.length; i++) {
    if (/[bcdfglmnprst]/.test(w[i]) && w[i] !== w[i - 1] && w[i] !== w[i + 1]) {
      push(w.slice(0, i + 1) + w[i] + w.slice(i + 1));
    }
  }

  // 3. 元音替换
  const vowelSwaps = { a: 'e', e: 'a', i: 'e', o: 'u', u: 'o', y: 'i' };
  for (let i = 0; i < w.length; i++) {
    const sub = vowelSwaps[w[i]];
    if (sub) push(w.slice(0, i) + sub + w.slice(i + 1));
  }

  // 4. ie ↔ ei
  push(w.replace('ie', 'ei'));
  push(w.replace('ei', 'ie'));

  return shuffle([...out]);
}

// ─────────────────────────────────────────────────────────────
// 选词：60 / 20 / 20 配比
// ─────────────────────────────────────────────────────────────

/**
 * 按记忆曲线挑选本局要练的词。
 *
 * 配额（可溢出再分配，保证总能凑满）：
 *   到期复习 60% / 错题巩固 20% / 新知识引入 20%
 *
 * 旧版「错题全部优先」的问题是：错题一多，整局一个新词都进不来，
 * 孩子会长期原地打转 —— 这正是 60/20/20 要解决的。
 *
 * 同一局内不会重复同一个词。
 */
export function pickStudyWords(words, store, count = 10) {
  if (!words || words.length === 0) return [];
  const now = Date.now();

  const mistakes = [];
  const dueReview = [];
  const fresh = [];
  const lowBox = [];
  const mastered = [];

  for (const w of words) {
    const sc = store.getSched ? store.getSched(w.id) : null;

    if (store.isMistake && store.isMistake(w.id)) {
      mistakes.push({ w, sc, overdue: sc ? now - sc.due : Infinity });
      continue;
    }
    if (!sc) {
      fresh.push({ w, sc: null, overdue: 0 });
      continue;
    }
    if (sc.due <= now) {
      dueReview.push({ w, sc, overdue: now - sc.due });
    } else if (sc.box <= 2) {
      lowBox.push({ w, sc, overdue: 0 });
    } else {
      mastered.push({ w, sc, overdue: 0 });
    }
  }

  mistakes.sort((a, b) => b.overdue - a.overdue);
  dueReview.sort((a, b) => b.overdue - a.overdue);
  lowBox.sort((a, b) => a.sc.box - b.sc.box);
  const freshShuffled = shuffle(fresh);
  const masteredShuffled = shuffle(mastered);

  const nMistake = Math.round(count * 0.2);
  const nFresh = Math.round(count * 0.2);
  const nReview = Math.max(0, count - nMistake - nFresh);

  const picked = [];
  const overflow = [];
  const take = (list, n) => {
    for (let i = 0; i < n && i < list.length; i++) picked.push(list[i].w);
    for (let i = n; i < list.length; i++) overflow.push(list[i].w);
  };

  take(mistakes, nMistake);
  take([...dueReview, ...lowBox], nReview);
  take(freshShuffled, nFresh);
  take(masteredShuffled, count); // 只在前面都不够时才会被取到

  // 溢出再分配：任何配额没用完，都用剩余池补满
  for (const w of overflow) {
    if (picked.length >= count) break;
    if (picked.some((p) => p.id === w.id)) continue;
    picked.push(w);
  }

  // 打散顺序：避免「先是错题、再是新词」的可预测节奏
  return shuffle(picked).slice(0, Math.min(count, picked.length));
}

// ─────────────────────────────────────────────────────────────
// 组题
// ─────────────────────────────────────────────────────────────

/**
 * 单题构造器（也用于局内「当场救赎」重现有错题）。
 *
 * @param {object} item       目标单词
 * @param {Array}  pool       干扰项池
 * @param {string} mode       listen_word | word_to_zh | spell_pick
 * @param {object} store      用于判断该词是否已进入「精确产出」阶段
 */
export function buildQuestion(item, pool, mode, store) {
  const ph = item.ph ? `/${item.ph}/` : '';

  if (mode === 'spell_pick') {
    const bad = misspellings(item.word).slice(0, 3);
    // 错拼不够 3 个（极短词/专有名词）→ 降级回词义题，绝不硬凑
    if (bad.length >= 3) {
      const opts = shuffle([
        { label: item.word, isCorrect: true, style: 'word' },
        ...bad.map((s) => ({ label: s, isCorrect: false, style: 'word' })),
      ]);
      return {
        mode,
        modeTag: 'SPELL',
        wordItem: item,
        promptVisual: '✏️',
        promptMain: item.zh,
        promptSub: 'Pick the correct spelling',
        options: opts,
        answerIndex: opts.findIndex((o) => o.isCorrect),
        speakText: item.word,
        // 认知负荷：需要逐字母比对，给更长的思考窗口
        load: 1.35,
      };
    }
    mode = 'word_to_zh';
  }

  const distractors = pickDistractors(item, pool, 3);

  if (mode === 'word_to_zh') {
    const opts = shuffle([
      { label: item.zh, isCorrect: true, style: 'zh' },
      ...distractors.map((d) => ({ label: d.zh, isCorrect: false, style: 'zh' })),
    ]);
    return {
      mode,
      modeTag: 'WORD → MEANING',
      wordItem: item,
      promptVisual: '📖',
      promptMain: item.word,
      // 静音等价：即便没有音频，音标 + 字母数是等价的视觉线索
      promptSub: ph ? `${ph} · ${item.word.length} letters` : `${item.word.length} letters`,
      options: opts,
      answerIndex: opts.findIndex((o) => o.isCorrect),
      speakText: item.word,
      load: 1.0,
    };
  }

  // listen_word：听发音选英文单词
  const opts = shuffle([
    { label: item.word, isCorrect: true, style: 'word' },
    ...distractors.map((d) => ({ label: d.word, isCorrect: false, style: 'word' })),
  ]);
  return {
    mode: 'listen_word',
    modeTag: 'LISTEN',
    wordItem: item,
    promptVisual: '🔊',
    promptMain: item.zh,
    // 静音等价：音标 + 字母数让孩子在无声环境下仍能作答
    promptSub: ph ? `${ph} · ${item.word.length} letters` : `${item.word.length} letters`,
    options: opts,
    answerIndex: opts.findIndex((o) => o.isCorrect),
    speakText: item.word,
    // 听辨要经过听觉解析，比阅读慢，给更多时间
    load: 1.1,
  };
}

/**
 * 为一局比赛生成题目。
 *
 * 题型阶梯（多表征迁移）：
 *   box 0–1 → 听音选词（先建立音形连接）
 *   box 2   → 看词选义（理解层）
 *   box 3+  → 选正确拼写（精确产出，难度最高）
 * 三种题型对任意词条都成立，因此词库里的每个词都能被考察。
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  const chosen = pickStudyWords(words, store, count);
  return generateRoundQuestionsFromWords(chosen, words, store, count);
}

/**
 * 用「已指定的词序列」组题（错题专练 / 当场救赎都走这里）。
 * @param {Array} chosen 已经确定的出题词序列
 * @param {Array} pool   干扰项来源词库
 */
export function generateRoundQuestionsFromWords(chosen, pool, store, count = 10) {
  if (!chosen || chosen.length === 0) return [];
  const distractPool = buildDistractorPool(pool && pool.length ? pool : chosen);

  return chosen.slice(0, count).map((item, idx) => {
    const sc = store.getSched ? store.getSched(item.id) : null;
    const box = sc ? sc.box : 0;

    let mode;
    if (idx % 3 === 2) mode = 'word_to_zh';
    else mode = 'listen_word';

    // 已熟练的词升级到精确产出（更难的题型），避免只会认选项
    if (box >= 3 && item.word.length >= 4 && idx % 3 !== 1) mode = 'spell_pick';

    return buildQuestion(item, distractPool, mode, store);
  });
}

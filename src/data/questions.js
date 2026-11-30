// 出题引擎（4 车道：每道 1 个选项）
//
// 单一题型：听英文单词 → 选中文意思
//   · 题面只给发音（单词自动朗读，可重复听），选项全是中文释义
//   · 不在题面显示英文拼写，逼孩子真的用耳朵分辨（看词选义、选拼写都已移除）
//   · 干扰项按「同质度」打分，只允许词性/话题/长度接近的高质量误区，杜绝凑数项
//   · 选项顺序每局随机，彻底杜绝背位置
import { ALL_WORDS, cleanZh } from './wordbanks.js';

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

// 释义还有个显示层问题：词库里有 "冷静点=calm down" 这种中英混排，
// 孩子在听写不出英文时等于被剧透。显示时只保留中文部分。
const displayZh = (z) => cleanZh(z).replace(/[=＝]\s*[A-Za-z][A-Za-z\s'’-]*/g, '').trim() || cleanZh(z);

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
 *   单词长度接近（音节数接近，听感容易混）
 */
function similarityScore(target, cand) {
  let score = 0;
  if (target.pos && cand.pos === target.pos) score += 3;

  const ta = new Set(target.topics || []);
  if (ta.size && (cand.topics || []).some((t) => ta.has(t))) score += 2;

  const dz = Math.abs(cleanZh(cand.zh).length - cleanZh(target.zh).length);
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
 * 按同质度排序取头部，并叠加随机抖动，使每次出现的干扰项既高质量又不固定。
 * 返回的选项数可能少于 count（极小词库确实凑不齐）。
 */
function pickDistractors(target, pool, count = 3) {
  const seenIds = new Set([target.id]);
  const targetZh = cleanZh(target.zh);
  const seenLabels = new Set([targetZh]);
  const scored = [];

  for (const w of pool) {
    if (seenIds.has(w.id)) continue;
    const lab = cleanZh(w.zh);
    // 无释义、与目标同义、与已选选项同义 → 一律跳过
    if (!lab || seenLabels.has(lab)) continue;
    scored.push({ w, score: similarityScore(target, w) + Math.random() * 1.8 });
  }

  // 词库太小时用全量词表兜底（仍排除同义）
  if (scored.length < count) {
    for (const w of ALL_WORDS) {
      if (seenIds.has(w.id)) continue;
      const lab = cleanZh(w.zh);
      if (!lab || seenLabels.has(lab)) continue;
      if (scored.some((s) => s.w.id === w.id)) continue;
      scored.push({ w, score: similarityScore(target, w) });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const picked = [];
  for (const { w } of scored) {
    if (picked.length >= count) break;
    const lab = cleanZh(w.zh);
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
// 选词：60 / 20 / 20 配比
// ─────────────────────────────────────────────────────────────

/**
 * 按记忆曲线挑选本局要练的词。
 *
 * 配额（可溢出再分配，保证总能凑满）：
 *   到期复习 60% / 错题巩固 20% / 新知识引入 20%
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
// 组题：唯一题型「听英文 → 选中文意思」
// ─────────────────────────────────────────────────────────────

/**
 * 单题构造器（也用于局内「当场救赎」重现答错的词）。
 *
 * 选项永远是中文释义；英文单词不出现在题面上，只靠朗读传达。
 *
 * @param {object} item  目标单词
 * @param {Array}  pool  干扰项池
 */
export function buildQuestion(item, pool) {
  const distractors = pickDistractors(item, pool, 3);
  const correct = displayZh(item.zh);
  const opts = shuffle([
    { label: correct, isCorrect: true, style: 'zh' },
    ...distractors.map((d) => ({ label: displayZh(d.zh), isCorrect: false, style: 'zh' })),
  ]);

  // 题面绝不出现英文拼写：能给的只有音标（约 9 成词条有），
  // 没有音标的短语就只留一句提示，孩子只能靠耳朵。
  return {
    mode: 'listen_zh',
    // 标签与题面图标都由 UI 层用矢量图标渲染，这里只给语义 id
    modeTag: 'LISTEN',
    wordItem: item,
    promptIcon: 'ic-ear',
    promptMain: item.ph ? `/${item.ph}/` : 'Listen…',
    promptSub: 'Listen, then pick the Chinese meaning',
    options: opts,
    answerIndex: opts.findIndex((o) => o.isCorrect),
    // 引擎在题目出现时朗读这个词（并可重复听）
    speakText: item.word,
    // 听辨要经过听觉解析，比阅读慢，给更长的思考窗口
    load: 1.15,
  };
}

/**
 * 为一局比赛生成题目。
 * 所有题目都是「听英文 → 选中文意思」，难度差异只来自词库与记忆曲线选词。
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  // 多选几个候选词：万一个别词凑不齐干扰项被跳过，也能补满本局题数
  const chosen = pickStudyWords(words, store, count + 3);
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

  // 先全部组题、滤掉凑不齐选项的坏题，再截到 count 题：
  // 反过来的话一旦中间有坏题，本局题数就会悄悄变少、进度条也对不上。
  const built = [];
  for (const item of chosen) {
    if (built.length >= count) break;
    const q = buildQuestion(item, distractPool);
    // 干扰项被去重到只剩 1 个选项就没法作答，跳过该词
    if (q.options.length >= 2) built.push(q);
  }
  return built;
}

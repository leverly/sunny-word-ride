// 出题引擎（4 车道：每道 1 个选项）
//
// 单一题型：听英文单词 → 选中文意思
//   · 题面只给发音（单词自动朗读，可重复听），选项全是中文释义
//   · 不在题面显示英文拼写，逼孩子真的用耳朵分辨（看词选义、选拼写都已移除）
//   · 干扰项按「同质度」打分，只允许词性/话题/长度接近的高质量误区，杜绝凑数项
//   · 选项顺序每局随机，彻底杜绝背位置
import { EXAM_WORDS, cleanZh } from './wordbanks.js';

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

/**
 * 选项显示用的释义：只保留第一个义项，再剥掉括号里的补充说明。
 *
 * 词库里有 1001 个词带多个义项（「警察；警察当局」「超过；在那一边」），
 * 全放出来会撑成两三行、把车道按钮顶得很高，四个选项一眼扫过去很难比较。
 *
 * 括号里多是词性/语感备注（「花费（时间/钱）」「他（宾格）」），
 * 对选义没有帮助却特别占宽，一并去掉；只保留括号本身是主干的
 * （「（警报）响起」这类）才留。
 *
 * 顺带解决中英混排：`冷静点=calm down` 里的英文会剧透答案，一并去掉。
 */
const displayZh = (z) => {
  const full = cleanZh(z).replace(/[=＝]\s*[A-Za-z][A-Za-z\s'’-]*/g, '').trim() || cleanZh(z);
  let first = full.split(/[；;]/)[0].trim() || full;
  // 去掉括号注释，但括号若在前面（「（警报）响起」）保留原文，否则会只剩动词
  const stripped = first.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (stripped && !/^[（(]/.test(first)) first = stripped;
  return first;
};

/**
 * 一个词条的全部义项（已归一化）。
 *
 * 题目只展示首义项，但「正确」并不只限于首义项 —— fall 的释义是
 * 「落下；摔倒；秋天」，若选项里冒出「秋天」（autumn 的首义项），
 * 孩子选它其实也没错，这道题就废了。
 *
 * 光比对「显示文字相同」不够：目标显示「落下」、干扰项显示「秋天」，
 * 文字不同却都对。所以必须拿干扰项的显示文字去撞目标词的全部义项。
 */
const sensesOf = (zh) =>
  cleanZh(zh)
    .split(/[；;，,。、\/]/)
    .map((s) => normZh(s.replace(/[（(][^）)]*[）)]/g, '')))
    .filter(Boolean);

// ─────────────────────────────────────────────────────────────
// 干扰项：同质度打分
// ─────────────────────────────────────────────────────────────

/**
 * 词性拆成集合。
 *
 * 源词表的复合词性顺序不固定：`over` 是 `prep, adv`，同义的 `above` 却是
 * `adv, prep`。整串比较会把这两个「同为介词兼副词」的词判成不同词性，
 * 全库 29% 的同词性词对都会这样被漏掉（实测 over 的干扰项有 35% 词性不符，
 * 拉来 club / ready / dark 这些名词形容词，一眼就能排除，等于没考）。
 *
 * `n pl`（复数名词）归到 `n`：中文释义不分单复数，
 * 「people 人们」和「person 人」在牌面上就是同一个语法位。
 */
function posSet(pos) {
  const out = new Set();
  for (const raw of String(pos || '').split(',')) {
    const p = raw.trim();
    if (!p) continue;
    out.add(p === 'n pl' ? 'n' : p);
  }
  return out;
}

/** 两个词条是否共享至少一个词性（语法结构一致才构成真选择） */
function sharePos(a, b) {
  const A = posSet(a);
  const B = posSet(b);
  if (!A.size || !B.size) return false;
  for (const p of A) if (B.has(p)) return true;
  return false;
}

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
  if (sharePos(target.pos, cand.pos)) score += 3;

  const ta = new Set(target.topics || []);
  if (ta.size && (cand.topics || []).some((t) => ta.has(t))) score += 2;

  // 释义长度用「首义项」比：选项上显示的就是首义项，
  // 拿完整释义打分会让「该配多长的选项」判断和实际看到的对不上。
  const dz = Math.abs(displayZh(cand.zh).length - displayZh(target.zh).length);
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
  // 去重必须用「首义项」而不是完整释义：
  // 显示层只展示第一个义项，若按完整释义判重，两个首义项相同的词
  // （leave / off / depart 都是「离开」）会同时出现在选项里 ——
  // 孩子看到两个都对的选项，这道题就废了。
  const targetLabel = displayZh(target.zh);
  const seenLabels = new Set([targetLabel]);
  // 目标词的全部义项：干扰项的显示文字撞上任何一个都算「两个答案都对」。
  // 例：fall 是「落下；摔倒；秋天」，选项里出现「秋天」孩子选它也不算错。
  const targetSenses = new Set(sensesOf(target.zh));
  const scored = [];

  // 统一判定：这个候选词能不能做干扰项
  const usable = (w) => {
    // 防御：池子里混进缺字段的条目会直接崩掉整局（reader 读 undefined.length），
    // 宁可跳过也不能让一道题的脏数据毁掉整场骑行。
    if (!w || typeof w.word !== 'string' || typeof w.zh !== 'string') return null;
    if (seenIds.has(w.id)) return null;
    const lab = displayZh(w.zh);
    if (!lab) return null;
    // 显示文字与目标/已选选项相同 → 重复选项
    if (seenLabels.has(lab)) return null;
    // 显示文字是目标词的另一个义项 → 两个答案都对
    if (targetSenses.has(normZh(lab))) return null;
    return lab;
  };

  for (const w of pool) {
    const lab = usable(w);
    if (!lab) continue;
    scored.push({ w, score: similarityScore(target, w) + Math.random() * 1.8 });
  }

  // 词库太小时用同一套考试的全量词表兜底（仍排除同义）。
  // 不能跨考试兜底：KET 的题不该冒出 PET 才有的难词选项。
  if (scored.length < count) {
    for (const w of examPool(target, pool)) {
      if (!usable(w)) continue;
      if (scored.some((s) => s.w.id === w.id)) continue;
      scored.push({ w, score: similarityScore(target, w) });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const picked = [];
  for (const { w } of scored) {
    if (picked.length >= count) break;
    const lab = displayZh(w.zh);
    if (seenLabels.has(lab)) continue;
    if (targetSenses.has(normZh(lab))) continue;
    seenIds.add(w.id);
    seenLabels.add(lab);
    picked.push(w);
  }
  return picked;
}

// 同一套考试的全量词表：干扰项兜底与「词库太小」时用
function examPool(target, pool) {
  const examId = target.examId || pool.find((w) => w.examId)?.examId;
  return EXAM_WORDS[examId] || pool;
}

// 词库太小（<4 词）时用同一套考试的全量词表兜底
function buildDistractorPool(words) {
  if (words.length >= 4) return words;
  const ids = new Set(words.map((w) => w.id));
  const examId = words.find((w) => w.examId)?.examId;
  const extra = EXAM_WORDS[examId] || [];
  return [...words, ...extra.filter((w) => !ids.has(w.id))];
}

// ─────────────────────────────────────────────────────────────
// 选词：复习封顶 30%，其余全部上新词
// ─────────────────────────────────────────────────────────────

/**
 * 复习位占比上限：错题 + 到期复习 + 低盒词**合计**不超过 30%。
 *
 * 记忆曲线只决定「哪些词该复习」，不该决定「一局里复习占多少」。
 * 早期按 80% 复习 / 20% 新词排，实测一天一局只推 4–6 个新词，
 * 907 词的 PET 核心词库要练 200 天以上才能见完；一旦错题本积到 26 个，
 * 每局就是「26 个老错题 + 4 个新词」，孩子看到的一直是同一批词。
 *
 * 现在的规则：
 *   1. 有该复习的就先复习，但最多占 30%
 *   2. 剩下 70% 全部上新词
 *   3. 没有需要巩固的词 → 整局都是新词
 *   4. 新词用完了（整本词库都练过）→ 才让复习词超出 30% 补满
 *   5. 复习也耗尽 → 才拿已掌握的词兜底
 */
const REVIEW_MAX_RATIO = 0.3;

/**
 * 按记忆曲线挑选本局要练的词，并按「学习优先级」排序。
 *
 * 顺序（不再整局打乱）：
 *   紧迫错题 → 到期复习 → 低盒词 → 新词 → 已掌握兜底
 * 复习内部按遗忘紧迫度排，新词内部随机（避免总从词表开头取）。
 *
 * @param {Array}  words  候选词库
 * @param {object} store  存档（读记忆曲线与错题本）
 * @param {number} count  本局题数
 * @param {number} buffer 额外备选词数：多挑几个新词，万一某个词凑不齐
 *                        干扰项被跳过，也能补满本局题数。备选位只从新词里出，
 *                        不占复习配额。
 */
export function pickStudyWords(words, store, count = 10, buffer = 0) {
  if (!words || words.length === 0) return [];
  const now = Date.now();
  const total = count + Math.max(0, buffer);

  const mistakes = [];
  const dueReview = [];
  const lowBox = [];
  const fresh = [];
  const mastered = [];

  for (const w of words) {
    const sc = store.getSched ? store.getSched(w.id) : null;

    if (store.isMistake && store.isMistake(w.id)) {
      mistakes.push({ w, overdue: sc ? now - sc.due : Number.MAX_SAFE_INTEGER, last: sc ? sc.last : 0 });
      continue;
    }
    if (!sc) {
      fresh.push(w);
      continue;
    }
    if (sc.due <= now) {
      dueReview.push({ w, overdue: now - sc.due, last: sc.last || 0 });
    } else if (sc.box <= 2) {
      // 注意：这里必须推词本身，不能推 { w } 包装对象 ——
      // 下游 reviewPool 直接当词用（读 .id/.word），包装对象会让
      // similarityScore 读 undefined.length 直接崩掉整局。
      lowBox.push({ w, last: sc.last || 0 });
    } else {
      mastered.push(w);
    }
  }

  // 越久没复习的越靠前；同逾期时取更久没碰过的，
  // 避免每次都在同一批词上打转。
  const byUrgency = (a, b) => b.overdue - a.overdue || a.last - b.last;
  mistakes.sort(byUrgency);
  dueReview.sort(byUrgency);
  // 低盒词还没到期，没有「逾期」可比，纯按上次练习时间轮转：
  // 不排序的话取用的永远是词表里字母序靠前的那几个（实测每局固定 4 个）。
  lowBox.sort((a, b) => a.last - b.last);

  // 复习材料 = 错题（最紧急）→ 到期复习 → 低盒词，合计受 30% 封顶。
  const reviewPool = [
    ...mistakes.map((x) => x.w),
    ...dueReview.map((x) => x.w),
    ...lowBox.map((x) => x.w),
  ];

  // 封顶按「本局真实题数」算，备选位不计入，否则 30 题会变成 10 个复习位。
  const reviewCap = Math.round(count * REVIEW_MAX_RATIO);
  const reviewTake = Math.min(reviewCap, reviewPool.length);
  const takenReview = reviewPool.slice(0, reviewTake);

  const freshShuffled = shuffle(fresh);
  const takenFresh = freshShuffled.slice(0, Math.min(total - takenReview.length, freshShuffled.length));

  const used = new Set([...takenReview, ...takenFresh].map((w) => w.id));
  const spillReview = [];

  // 新词不够（整本词库都练过了）→ 才让复习词超出 30% 封顶补满
  if (takenReview.length + takenFresh.length < total) {
    for (const w of reviewPool) {
      if (takenReview.length + takenFresh.length + spillReview.length >= total) break;
      if (used.has(w.id)) continue;
      used.add(w.id);
      spillReview.push(w);
    }
  }

  // 出题顺序：复习（错题→到期→低盒）在前，新词在后
  const ordered = [...takenReview, ...takenFresh, ...spillReview];

  // 仍不满（复习与新词都耗尽，只剩已掌握的词）才用已掌握兜底
  if (ordered.length < total) {
    for (const w of shuffle(mastered)) {
      if (ordered.length >= total) break;
      if (used.has(w.id)) continue;
      used.add(w.id);
      ordered.push(w);
    }
  }
  return ordered.slice(0, Math.min(total, ordered.length));
}

// ─────────────────────────────────────────────────────────────
// 组题：唯一题型「听英文 → 选中文意思」
// ─────────────────────────────────────────────────────────────

/**
 * 单题构造器（也用于局内「当场救赎」重现答错的词）。
 *
 * 题型：题干是英文单词本身，选项是中文意思，同时朗读该单词。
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

  return {
    mode: 'word_zh',
    modeTag: 'WORD',
    wordItem: item,
    // 题干只有英文单词本身；读音由引擎朗读补充。
    // 音标与「怎么答」的提示都不再上屏，题卡只保留一个视觉焦点。
    promptMain: item.word,
    options: opts,
    answerIndex: opts.findIndex((o) => o.isCorrect),
    // 引擎在题目出现时朗读这个词（并可重复听）
    speakText: item.word,
    // 读词 + 四个中文选项都要过一遍眼，比纯听辨稍缓
    load: 1.05,
  };
}

/**
 * 为一局比赛生成题目。
 * 所有题目都是「听英文 → 选中文意思」，难度差异只来自词库与记忆曲线选词。
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  // 多选几个候选词：万一个别词凑不齐干扰项被跳过，也能补满本局题数。
  // 备选位走 buffer 参数而不是直接放大 count —— 放大 count 会把 30% 复习
  // 封顶一起抬高（33 题的 30% = 10 个复习位），且返回顺序是「复习在前、
  // 新词在后」，截到 30 题时多出来的备选位反而先把新词挤掉。
  const chosen = pickStudyWords(words, store, count, 3);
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

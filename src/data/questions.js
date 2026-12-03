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
 * 新词的出词顺序：先高频（b1），再中频（b2），最后短语/拓展（b3）。
 * 同频段内随机。档位开关已经去掉，这条顺序就是原来的「先学核心词」，
 * 区别是它不再挡住后面的词——高频词练完自动往下一段走。
 */
const BAND_ORDER = { b1: 0, b2: 1, b3: 2 };

function shuffleFresh(fresh) {
  // 先打乱再稳定排序：每个频段内随机，频段之间按 b1 → b2 → b3 排
  return shuffle(fresh).sort((a, b) => (BAND_ORDER[a.band] ?? 1) - (BAND_ORDER[b.band] ?? 1));
}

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

  const freshShuffled = shuffleFresh(fresh);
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
// 组题：按 Leitner 盒子三阶分层出题（P2 渐进提取）
//   · 盒 0–1（初学）：word_zh   看英文 + 听发音 → 选中文释义
//   · 盒 2–3（巩固）：listen_zh 纯听发音（隐藏拼写）→ 选中文释义
//   · 盒 4–5（精通）：spell_gap 看中文 + 听发音 + 挖空拼写 → 选缺失字母
// ─────────────────────────────────────────────────────────────

const LETTER_CONFUSIONS = {
  a: ['e', 'o', 'u', 'i'],
  e: ['a', 'i', 'o', 'u'],
  i: ['e', 'y', 'a', 'u'],
  o: ['u', 'a', 'e', 'i'],
  u: ['o', 'a', 'e', 'i'],
  y: ['i', 'e', 'u', 'a'],
  b: ['p', 'd', 'v', 't'],
  p: ['b', 't', 'd', 'f'],
  d: ['t', 'b', 'g', 'p'],
  t: ['d', 'p', 'k', 'c'],
  c: ['k', 's', 'g', 't'],
  k: ['c', 'g', 't', 'q'],
  g: ['k', 'j', 'd', 'c'],
  f: ['v', 'p', 'h', 't'],
  v: ['f', 'w', 'b', 'u'],
  m: ['n', 'w', 'l', 'r'],
  n: ['m', 'r', 'l', 'u'],
  l: ['r', 'n', 't', 'i'],
  r: ['l', 'n', 'w', 't'],
  s: ['c', 'z', 'x', 't'],
  z: ['s', 'c', 'x', 'r'],
  w: ['v', 'u', 'm', 'r'],
  h: ['n', 'f', 'w', 'k'],
  j: ['g', 'y', 'z', 'c'],
  q: ['k', 'g', 'c', 'p'],
  x: ['s', 'z', 'k', 'c'],
};

const DIGRAPH_CONFUSIONS = {
  ea: ['ee', 'ie', 'ei', 'ai'],
  ee: ['ea', 'ie', 'ei', 'oo'],
  ie: ['ei', 'ea', 'ee', 'ai'],
  ei: ['ie', 'ea', 'ai', 'ee'],
  ai: ['ay', 'ea', 'ei', 'oa'],
  ou: ['ow', 'oo', 'au', 'oa'],
  oo: ['ou', 'ue', 'ee', 'oa'],
  ar: ['er', 'or', 'ir', 'ur'],
  er: ['ar', 'or', 'ir', 'ur'],
  or: ['ar', 'er', 'ur', 'oo'],
  ir: ['er', 'ur', 'ar', 'or'],
  ur: ['er', 'ir', 'or', 'ar'],
  ch: ['sh', 'th', 'ck', 'gh'],
  sh: ['ch', 'th', 'ph', 'wh'],
  th: ['sh', 'ch', 'ph', 'wh'],
  ck: ['ch', 'ct', 'ke', 'sk'],
  ng: ['nk', 'nd', 'nt', 'mp'],
};

function makeLetterDistractors(answerChunk) {
  const lower = answerChunk.toLowerCase();
  const cands = new Set();

  if (lower.length === 2 && DIGRAPH_CONFUSIONS[lower]) {
    for (const d of DIGRAPH_CONFUSIONS[lower]) {
      if (d !== lower) cands.add(d);
    }
  }

  if (lower.length === 1) {
    for (const d of (LETTER_CONFUSIONS[lower] || ['a', 'e', 'i', 'o'])) {
      if (d !== lower) cands.add(d);
    }
  } else {
    // 2-letter chunk: swap first or second letter with plausible confusion
    const [a, b] = [lower[0], lower[1]];
    const altA = LETTER_CONFUSIONS[a] || ['e', 'a', 'r', 'n'];
    const altB = LETTER_CONFUSIONS[b] || ['e', 'a', 't', 's'];
    for (const x of altA) {
      const s = x + b;
      if (s !== lower) cands.add(s);
    }
    for (const y of altB) {
      const s = a + y;
      if (s !== lower) cands.add(s);
    }
    if (b + a !== lower) cands.add(b + a);
  }

  // Fallback alphabet pool
  const fallback = lower.length === 1
    ? ['a', 'e', 'i', 'o', 'u', 'n', 'r', 't', 's']
    : ['ea', 'er', 'in', 'on', 'an', 'ou', 'st', 'ch', 'ar'];
  for (const f of fallback) {
    if (cands.size >= 6) break;
    if (f !== lower) cands.add(f);
  }

  return shuffle([...cands]).slice(0, 3);
}

function buildSpellGapQuestion(item) {
  const word = item.word;
  const gapLen = word.length >= 6 ? 2 : 1;
  // 尽量避开首尾字母，保留首字母作为拼读锚点
  const maxStart = Math.max(1, word.length - gapLen - 1);
  const start = 1 + Math.floor(Math.random() * maxStart);
  const answerChunk = word.slice(start, start + gapLen);
  const distractors = makeLetterDistractors(answerChunk);
  if (distractors.length < 3) return null;

  const blanks = '_'.repeat(gapLen);
  const masked = `${word.slice(0, start)} ${blanks} ${word.slice(start + gapLen)}`.trim();
  const opts = shuffle([
    { label: answerChunk.toLowerCase(), isCorrect: true, style: 'en' },
    ...distractors.map((d) => ({ label: d, isCorrect: false, style: 'en' })),
  ]);

  return {
    mode: 'spell_gap',
    modeTag: '拼写冲刺',
    wordItem: item,
    promptMain: masked,
    promptSub: displayZh(item.zh),
    options: opts,
    answerIndex: opts.findIndex((o) => o.isCorrect),
    speakText: item.word,
    load: 1.15,
  };
}

function normalizePh(ph) {
  return String(ph || '')
    .replace(/^\/|\/$/g, '')
    .replace(/[ˈˌ.\s]/g, '')
    .toLowerCase();
}

/**
 * 依据记忆曲线盒子决定题型：
 *   box 0..1 → 看词识义（word_zh）
 *   box 2..3 → 听音辨义（listen_zh；关闭单词朗读时退回 word_zh）
 *   box 4..5 → 拼写冲刺（spell_gap，短语或过短词退回 listen_zh / word_zh）
 */
function pickQuestionMode(item, store, opts = {}) {
  if (opts.forceMode) return opts.forceMode;
  const sc = store?.getSched ? store.getSched(item.id) : null;
  const box = sc ? Number(sc.box) || 0 : 0;
  const isMistake = store?.isMistake ? store.isMistake(item.id) : false;
  if (isMistake || box <= 1) return 'word_zh';
  if (box >= 4 && !item.phrase && /^[a-zA-Z]{4,14}$/.test(item.word)) {
    return 'spell_gap';
  }
  const voiceOn = store?.volumes ? Number(store.volumes.voice) > 0 : true;
  return item.audio && voiceOn ? 'listen_zh' : 'word_zh';
}

/**
 * 单题构造器（也用于局内「当场救赎」重现答错的词）。
 *
 * @param {object} item  目标单词
 * @param {Array}  pool  干扰项池
 * @param {object} [store] 存档（读取 Leitner 盒子分层出题）
 * @param {object} [opts]  可选项（如 { forceMode: 'word_zh' }）
 */
export function buildQuestion(item, pool, store = null, opts = {}) {
  const mode = pickQuestionMode(item, store, opts);

  if (mode === 'spell_gap') {
    const q = buildSpellGapQuestion(item);
    if (q) return q;
  }

  // 听音题隐藏拼写，排除相同音标的同音词以免选到合理同音义却被判错
  let distractPool = pool;
  if (mode === 'listen_zh') {
    const targetPh = normalizePh(item.ph);
    if (targetPh) {
      const filtered = pool.filter((w) => w.id === item.id || normalizePh(w.ph) !== targetPh);
      if (filtered.length >= 4) distractPool = filtered;
    }
  }

  const distractors = pickDistractors(item, distractPool, 3);
  const correct = displayZh(item.zh);
  const options = shuffle([
    { label: correct, isCorrect: true, style: 'zh' },
    ...distractors.map((d) => ({ label: displayZh(d.zh), isCorrect: false, style: 'zh' })),
  ]);

  if (mode === 'listen_zh') {
    return {
      mode: 'listen_zh',
      modeTag: '听音辨义',
      wordItem: item,
      promptMain: '听发音，选中文',
      promptSub: '点击喇叭或按 R 可重听',
      hideWord: true,
      options,
      answerIndex: options.findIndex((o) => o.isCorrect),
      speakText: item.word,
      load: 1.1,
    };
  }

  return {
    mode: 'word_zh',
    modeTag: '看词识义',
    wordItem: item,
    promptMain: item.word,
    promptSub: '',
    options,
    answerIndex: options.findIndex((o) => o.isCorrect),
    speakText: item.word,
    load: 1.05,
  };
}

/**
 * 为一局比赛生成题目。
 * 根据每个词的 Leitner 熟练盒子自动匹配三阶题型。
 * @param {object} [opts] 透传给 buildQuestion（如 { forceMode: 'word_zh' }）
 */
export function generateRoundQuestions(words, store, count = 15, opts = {}) {
  if (!words || words.length === 0) return [];

  const chosen = pickStudyWords(words, store, count, 3);
  return generateRoundQuestionsFromWords(chosen, words, store, count, opts);
}

/**
 * 用「已指定的词序列」组题（错题专练 / 当场救赎 / 双人对战都走这里）。
 * @param {Array} chosen 已经确定的出题词序列
 * @param {Array} pool   干扰项来源词库
 * @param {object} [opts] 透传给 buildQuestion
 */
export function generateRoundQuestionsFromWords(chosen, pool, store, count = 15, opts = {}) {
  if (!chosen || chosen.length === 0) return [];
  const distractPool = buildDistractorPool(pool && pool.length ? pool : chosen);

  const built = [];
  for (const item of chosen) {
    if (built.length >= count) break;
    const q = buildQuestion(item, distractPool, store, opts);
    if (q.options.length >= 2) built.push(q);
  }
  return built;
}

// 出题引擎（4 车道：每道 1 个选项）
//
// 认读、听辨、中文回忆和拼写共用同一套车道。
import { EXAM_WORDS, cleanZh } from './wordbanks.js';

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// 题面保留宾格、可数性、原料等辨义信息，去掉含英文答案的注释。
const firstMeaning = (zh) => cleanZh(zh).split(/[；;]/)[0]
  .replace(/[（(][^）)]*[a-zA-Z][^）)]*[）)]/g, '')
  .replace(/[=＝].*$/, '').trim();

const normZh = z => z.replace(/[（(][^）)]*[）)]/g, '')
  .replace(/[\s；;，,。.、/…]/g, '').toLowerCase();
const wordKey = word => word.toLowerCase().replace(/['’\s-]/g, '');
const sensesOf = zh => cleanZh(zh).replace(/[（(][^）)]*[）)]/g, '')
  .split(/[；;，,。、/]/).map(normZh).filter(Boolean);

// 同一个词在不同考试里收录的义项不全。只共享排除依据，不跨库出题。
const knownSenses = new Map();
const labels = new Map();
const displayZh = zh => labels.get(zh) ?? firstMeaning(zh);
const indexed = new WeakSet();
for (const item of Object.values(EXAM_WORDS).flat()) {
  indexed.add(item);
  labels.set(item.zh, firstMeaning(item.zh));
  const key = wordKey(item.word);
  if (!knownSenses.has(key)) knownSenses.set(key, new Set());
  for (const sense of sensesOf(item.zh)) knownSenses.get(key).add(sense);
}

// 部分音标缺失或同时列出多种读法。
const homophones = new Map();
for (const group of [
  'to too two', 'there their', 'here hear', 'see sea', 'one won', 'four for',
  'right write', 'know no', 'sun son', 'week weak', 'by buy bye', 'wear where',
  'meet meat', 'new knew', 'read red', 'read reed', 'flower flour', 'our hour',
  'which witch', 'peace piece', 'plane plain', 'night knight', 'pair pear',
  'wait weight', 'break brake', 'eye i', 'be bee', 'hi high', 'wood would',
]) {
  for (const word of group.split(' ')) {
    if (!homophones.has(word)) homophones.set(word, new Set());
    for (const other of group.split(' ')) homophones.get(word).add(other);
  }
}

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
function pickDistractors(target, pool, count = 3, difficulty = 0.45, mode = 'word_zh') {
  const key = wordKey(target.word);
  const ph = normalizePh(target.ph);
  const seenKeys = new Set([key]);
  const targetSenses = new Set([...(knownSenses.get(key) || []), ...sensesOf(target.zh)]);
  const seenLabels = new Set([normZh(displayZh(target.zh))]);
  const scored = [];
  const ids = new Set([target.id]);
  const available = new Set();
  const availableKeys = new Set();

  // 主池与同考试补选共用规则，两个方向都排除次义重合。
  function score(w) {
    if (typeof w?.word !== 'string' || typeof w.zh !== 'string' || ids.has(w.id)) return;
    const k = wordKey(w.word);
    const label = normZh(displayZh(w.zh));
    if (!k || !label || seenKeys.has(k) || seenLabels.has(label)) return;
    if (mode === 'listen_zh' && ((ph && normalizePh(w.ph) === ph)
      || homophones.get(key)?.has(k))) return;
    if (targetSenses.has(label) || (!indexed.has(w) && sensesOf(w.zh).some(s => targetSenses.has(s)))) return;
    for (const sense of knownSenses.get(k) || []) {
      if (targetSenses.has(sense)) return;
    }
    ids.add(w.id);
    available.add(label);
    availableKeys.add(k);
    scored.push({ w, k, label, score: similarityScore(target, w) + Math.random() * jitter });
  }

  // 难度在这里是一个「方向」而不是抖动幅度 —— 这是控制准确率最有效的杠杆：
  //
  //   低难度：从最**不**相似的候选里挑 → 错项词性不同、话题无关、长短悬殊，
  //           孩子靠排除法就能选中，生词也能答对（85% 以上靠它）
  //   高难度：从最相似的候选里挑 → 同词性、同话题、同长度，
  //           必须真的认识这个词才分得清（95% 以下靠它）
  //
  // 只靠「多复习少上新」是压不住准确率的：新词库一个词都没学过，
  // 怎么排都是第一次见，答对率只能靠选项本身的可排除性。
  const dd = Math.max(0, Math.min(1, Number(difficulty) || 0));
  // 轻微抖动仍然保留：同一难度下每次出现的错项不完全固定
  const jitter = 0.9;

  for (const w of pool) score(w);
  if (available.size < count || availableKeys.size < count) {
    for (const w of examPool(target, pool)) score(w);
  }

  // 从高分（最像）到低分（最不像）排
  scored.sort((a, b) => b.score - a.score);

  // 难度决定从排序的哪一端取：
  //   d=1 → 从头部取（最像）；d=0 → 从尾部取（最不像）。
  // 取一个占总长 40% 的窗口，再在窗口内随机 —— 既服从难度方向，
  // 又不会每次都是同一批错项。
  const n = scored.length;
  if (!n) return [];
  const windowSize = Math.max(count, Math.round(n * 0.4));
  const maxStart = Math.max(0, n - windowSize);
  const start = Math.round((1 - dd) * maxStart);
  const window = scored.slice(start, start + windowSize);
  // 窗口内随机顺序
  for (let i = window.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [window[i], window[j]] = [window[j], window[i]];
  }

  const picked = [];
  function take(candidates) {
    for (const { w, k, label } of candidates) {
      if (picked.length >= count) break;
      if (seenLabels.has(label) || seenKeys.has(k)) continue;
      seenLabels.add(label);
      seenKeys.add(k);
      picked.push(w);
    }
  }
  take(window);
  if (picked.length < count) take(dd >= 0.5 ? scored : scored.reverse());
  return picked;
}

// 同一套考试的全量词表：干扰项兜底与「词库太小」时用
function examPool(target, pool) {
  const examId = target.examId || pool.find((w) => w?.examId)?.examId;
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
// 选词：只出「该复习的」和「还没学过的」
// ─────────────────────────────────────────────────────────────
//
// 规则（2026-12-05）：
//   · 已掌握的词（盒子 ≥ 3 且不在错题本）本局不再出现；
//   · 例外只有两个——错题本里的词，和遗忘曲线判定「到期该复习」的词；
//   · 练过但还没到期的词也留在库里等它到期，同一段学习里不刷第二遍。
//
// 旧版有个「巩固窗口」：低难度时反复练「答对次数最多的那一批词」，
// 想用掌握学习把准确率拉上去。结果熟词被焊死在题单里，孩子每局都在做
// 同几道题，真正的生词永远排不上队——这正是要修掉的行为。
const MASTERED_BOX = 3;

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
 * 挑选本局要练的词。
 *
 * 出题顺序 = 错题 → 到期复习 → 新词。都不够（整本练完了）才借用
 * 在学的、最久没碰的熟词兜底，保证题单永远填写得满。
 *
 * @param {Array}  words      候选词库
 * @param {object} store      存档（读记忆曲线与错题本）
 * @param {number} count      本局题数
 * @param {number} buffer     额外备选词数：多挑几个，万一某个词凑不齐干扰项
 *                            被跳过，也能补满本局题数
 * @param {number} difficulty 0..1，只影响「到期词」先挑哪些：低难度先挑熟的，
 *                            高难度先挑最久没碰的
 * @param {Set}    [excludeIds] 这些词 id 本局不出（挑战模式的「最近出过」窗口）
 */
export function pickStudyWords(words, store, count = 10, buffer = 0, difficulty = 0.45, excludeIds = null) {
  if (!words || words.length === 0) return [];
  const now = Date.now();
  const total = count + Math.max(0, buffer);
  const d = Math.max(0, Math.min(1, Number(difficulty) || 0));
  const skip = excludeIds instanceof Set ? excludeIds : null;

  // ── 分桶 ──────────────────────────────────────────────
  const mistakes = []; // 错题本：必练
  const due = [];      // 到期该复习（含已掌握但间隔已满的词）
  const fresh = [];    // 从没见过的词
  const held = [];     // 练过、没到期：本局不出，只作兜底
  const mastered = []; // 已掌握、没到期：本局不出，只在最后兜底

  for (const w of words) {
    if (skip && skip.has(w.id)) continue;
    const sc = store?.getSched ? store.getSched(w.id) : null;
    if (!sc) {
      fresh.push(w);
      continue;
    }
    const entry = {
      w,
      box: Number(sc.box) || 0,
      right: Number(sc.right) || 0,
      last: Number(sc.last) || 0,
      overdue: now - (Number(sc.due) || 0),
    };
    const isMistake = store?.isMistake ? store.isMistake(w.id) : false;
    const isMastered = store?.isMastered
      ? store.isMastered(w.id)
      : (entry.box >= MASTERED_BOX && !isMistake);

    if (isMistake && entry.overdue >= 0) mistakes.push(entry);
    else if (entry.overdue >= 0) due.push(entry);
    else if (isMastered) mastered.push(entry);
    else held.push(entry);
  }

  // 错题先啃最生的；到期词低难度先挑熟的（准确率不至于崩），高难度先挑逾期最久的
  const byCold = (a, b) => (a.box - b.box) || (a.right - b.right) || (a.last - b.last);
  const byWarm = (a, b) => (b.right - a.right) || (b.last - a.last) || (b.box - a.box);
  const byOverdue = (a, b) => b.overdue - a.overdue;
  mistakes.sort(byCold);
  due.sort(d < 0.5 ? byWarm : byOverdue);

  const ordered = [];
  const used = new Set();
  const push = (w) => {
    if (ordered.length >= total || used.has(w.id)) return;
    used.add(w.id);
    ordered.push(w);
  };

  for (const e of mistakes) push(e.w);
  for (const e of due) push(e.w);
  for (const w of shuffleFresh(fresh)) push(w);

  // ── 兜底 ──────────────────────────────────────────────
  // 该复习的和新词都用完了（整本练完 / 题单比可用词还长），才借用
  // 在学的词，再不行才借最久没碰的熟词。兜底也遵守 excludeIds。
  if (ordered.length < total) {
    held.sort(byOverdue);
    for (const e of held) push(e.w);
  }
  if (ordered.length < total) {
    mastered.sort(byOverdue);
    for (const e of mastered) push(e.w);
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
  if (isMistake) {
    const audible = item.audio && (!store.volumes || store.volumes.voice > 0);
    return store.pendingModes?.(item.id).find(m => m !== 'listen_zh' || audible) || 'word_zh';
  }

  // 难度把「进阶题型」的门槛整体前移/后移。
  //
  // 关键：最低难度必须**连熟词也只出看词识义**。否则 box≥3 的熟词
  // 会被分到听音题，越简单的档反而越难 —— 准确率会卡在 87% 上不去。
  //
  //   d=0    → 听音门槛 6、拼写门槛 6（全部看词识义）
  //   d=0.45 → 听音 box≥2、拼写 box≥4（原来的标称节奏）
  //   d=1    → 听音 box≥1、拼写 box≥2（能听就听、能拼就拼）
  const d = Math.max(0, Math.min(1, Number(opts.difficulty ?? 0.45) || 0));
  const ramp = (easy, mid, hard) => {
    if (d <= 0.45) return Math.round(easy + (mid - easy) * (d / 0.45));
    return Math.round(mid + (hard - mid) * ((d - 0.45) / 0.55));
  };
  const listenMinBox = ramp(6, 2, 1);
  const spellMinBox = ramp(6, 4, 2);

  if (box <= 0) return 'word_zh';
  if (box === 3 && opts.daily) return 'zh_word';
  if (box >= spellMinBox && !item.phrase && /^[a-zA-Z]{4,14}$/.test(item.word)) {
    return 'spell_gap';
  }
  const voiceOn = store?.volumes ? Number(store.volumes.voice) > 0 : true;
  if (box >= listenMinBox && item.audio && voiceOn) return 'listen_zh';
  return 'word_zh';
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

  if (mode === 'spell_gap' && !item.phrase && /^[a-zA-Z]{4,14}$/.test(item.word)) {
    const q = buildSpellGapQuestion(item);
    if (q) return q;
  }

  const distractors = pickDistractors(item, pool, 3, opts.difficulty, mode);
  if (mode === 'zh_word') {
    const meaning = displayZh(item.zh);
    const others = distractors;
    const options = shuffle([item, ...others].map(w => ({
      label: w.word, isCorrect: w.id === item.id, style: 'en',
    })));
    if (new Set(options.map(o => o.label.toLowerCase())).size === 4) {
      return {
        mode, modeTag: '中文想英文', wordItem: item, promptMain: meaning,
        promptSub: '选出对应的英文', options, answerIndex: options.findIndex(o => o.isCorrect),
        speakText: '', load: 1.15,
      };
    }
  }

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

  const difficulty = Math.max(0, Math.min(1, Number(opts.difficulty ?? 0.45) || 0));
  if (opts.daily) {
    const plan = dailyPlan(words, store, count);
    const pool = buildDistractorPool(words);
    return plan.map(({ word, recall }) => buildQuestion(word, pool, store, {
      difficulty, daily: true, forceMode: recall ? 'zh_word' : undefined,
    }));
  }
  const chosen = pickStudyWords(words, store, count, 3, difficulty);
  return generateRoundQuestionsFromWords(chosen, words, store, count, { ...opts, difficulty });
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

// 首页和开局共用配比。未练过的词直接看词选义，隔几题换方向复习。
// 到期词多时减少新词；冷启动时 10 个新词各出现两次。
export function dailyPlan(words, store, count = 20) {
  const now = Date.now();
  const fresh = [], weak = [], due = [], held = [];
  for (const w of words) {
    const sc = store.getSched(w.id);
    if (!sc) fresh.push(w);
    else if (sc.due > now) held.push(w);
    else (store.isMistake(w.id) ? weak : due).push(w);
  }
  const byDue = (a,b) => store.getSched(a.id).due - store.getSched(b.id).due;
  due.sort(byDue);
  weak.sort(byDue);
  const backlog = due.length + weak.length;
  const target = backlog >= count ? 2 : Math.max(3, Math.floor((count - backlog) / 2));
  const newWords = shuffleFresh(fresh).slice(0, Math.min(target, Math.ceil(count / 2)));
  const slots = Math.max(0, count - newWords.length * 2);
  const reviews = [];
  // 先用到期的普通词热身，再穿插薄弱词，避免连续遇到困难题。
  while (reviews.length < slots && (due.length || weak.length)) {
    const preferWeak = reviews.length % 3 === 2;
    reviews.push((weak.length && (preferWeak || !due.length) ? weak : due).shift());
  }
  if (reviews.length < slots) reviews.push(...held.sort(byDue).slice(0, slots - reviews.length));
  const plan = reviews.map(word => ({word}));
  if (reviews.length < slots && fresh.length > newWords.length) {
    plan.unshift({word: fresh.find(w => !newWords.includes(w))});
  }
  const half = Math.floor(plan.length / 2);
  plan.splice(half, 0, ...newWords.map(word => ({word})));
  plan.push(...newWords.map(word => ({word, recall:true})));
  return plan.slice(0,count);
}

// PET 两模式出题引擎（4 车道：每道 1 个选项）
// 题型：听音选词（听读音选英文）/ 看词选义（看英文选中文）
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

/**
 * 挑选干扰项，保证「唯一正确答案」。
 *
 * 三层优先级，逐层放宽，但任何一层都不得引入与目标同义的词：
 *   1. 同词性 + 释义不同
 *   2. 任意词性 + 释义不同
 *   3. 全量词表兜底（词库太小时）
 *
 * 返回的选项数可能少于 count（极小词库确实凑不齐），
 * 调用方会据实际数量决定题目是否可用。
 */
function pickDistractors(target, pool, count = 3) {
  const seenIds = new Set([target.id]);
  const seenLabels = new Set([normZh(target.zh)]);
  const picked = [];

  const tryTake = (candidates) => {
    for (const w of shuffle(candidates)) {
      if (picked.length >= count) return;
      if (seenIds.has(w.id)) continue;
      const lab = normZh(w.zh);
      // 无释义、与目标同义、与已选选项同义 → 一律跳过
      if (!lab || seenLabels.has(lab)) continue;
      seenIds.add(w.id);
      seenLabels.add(lab);
      picked.push(w);
    }
  };

  const others = pool.filter((w) => w.id !== target.id);

  // 1) 同词性优先
  tryTake(others.filter((w) => w.pos && w.pos === target.pos));
  // 2) 其他词性
  tryTake(others.filter((w) => !w.pos || w.pos !== target.pos));

  // 3) 词库太小时用全量词表兜底（仍排除同义）
  if (picked.length < count) {
    tryTake(ALL_WORDS.filter((w) => !seenIds.has(w.id)));
  }

  return picked;
}

// 词库太小（<3 词）时用全量词表兜底
function buildDistractorPool(words) {
  if (words.length >= 4) return words;
  const ids = new Set(words.map((w) => w.id));
  return [...words, ...ALL_WORDS.filter((w) => !ids.has(w.id))];
}

/**
 * 按记忆曲线挑选本局要练的词。
 *
 * 优先级（高 → 低）：
 *   1. 错题本里的词（答错过的，必须重练）
 *   2. 到期该复习的词（due <= now，按逾期时长降序）
 *   3. 没学过的新词
 *   4. 还没到期、但盒子较低的词（巩固）
 *   5. 已掌握且未到期的词（只在词库太小时兜底）
 *
 * 同一局内不会重复同一个词。
 *
 * @param {Array} words 词库单词
 * @param {object} store GameStore
 * @param {number} count 需要多少题
 * @returns {Array} 选中的单词（保持优先级顺序）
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

  // 错题：逾期越久越优先
  mistakes.sort((a, b) => b.overdue - a.overdue);
  // 到期复习：逾期越久越优先
  dueReview.sort((a, b) => b.overdue - a.overdue);
  // 低盒子：盒子小的优先
  lowBox.sort((a, b) => a.sc.box - b.sc.box);
  // 新词 / 已掌握：随机打散（shuffle 返回新数组，必须接住）
  const freshShuffled = shuffle(fresh);
  const masteredShuffled = shuffle(mastered);

  const ordered = [
    ...mistakes,
    ...dueReview,
    ...freshShuffled,
    ...lowBox,
    ...masteredShuffled,
  ].map((it) => it.w);

  return ordered.slice(0, Math.min(count, ordered.length));
}

/**
 * 为一局比赛生成题目（4 车道：每道 1 个选项）
 *
 * 只保留两种题型，交替出现，保证每个词都有题可考：
 *   - listen_word  听读音选英文（题面给中文 + 发音）
 *   - word_to_zh   看单词选中文（题面给英文 + 音标）
 *
 * 这两种题型对任意词条都成立（不依赖 emoji、拼读切分或例句），
 * 因此词库里的每个词都能被考察。
 *
 * @param {Array} words 本局使用的词库单词（来自 store.currentWords）
 * @param {object} store 用于读取记忆曲线与错题本
 * @param {number} count 题目数
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  // 按记忆曲线 + 错题优先选词
  const chosen = pickStudyWords(words, store, count);
  const pool = buildDistractorPool(words);

  return chosen.map((item, idx) => {
    // 两种题型交替：偶数题听音选词，奇数题看词选义
    const mode = idx % 2 === 0 ? 'listen_word' : 'word_to_zh';
    const distractors = pickDistractors(item, pool, 3);

    if (mode === 'word_to_zh') {
      // 看英文，选中文释义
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
        promptSub: item.ph ? `/${item.ph}/` : 'Pick the meaning',
        options: opts,
        answerIndex: opts.findIndex((o) => o.isCorrect),
        speakText: item.word,
      };
    }

    // 听发音选英文单词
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
      promptSub: 'Listen and pick the word',
      options: opts,
      answerIndex: opts.findIndex((o) => o.isCorrect),
      speakText: item.word,
    };
  });
}

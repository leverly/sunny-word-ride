// PET 三模式出题引擎（3 车道：每道 1 个选项）
// 题型：听音选词 / 看词选义 / 例句填空
import { ALL_WORDS } from './wordbanks.js';

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// 干扰项优先取同词性，保证难度合理；释义相同的词不能当干扰项
function pickDistractors(target, pool, count = 3) {
  const others = pool.filter((w) => w.id !== target.id);
  const samePos = others.filter((w) => w.pos && w.pos === target.pos);
  const rest = others.filter((w) => !w.pos || w.pos !== target.pos);
  const picked = [];
  const used = new Set([target.id]);

  for (const bucket of [samePos, rest]) {
    for (const w of shuffle(bucket)) {
      if (picked.length >= count) break;
      if (used.has(w.id) || w.zh === target.zh) continue;
      used.add(w.id);
      picked.push(w);
    }
  }
  return picked;
}

// 词库太小（<3 词）时用全量词表兜底
function buildDistractorPool(words) {
  if (words.length >= 4) return words;
  const ids = new Set(words.map((w) => w.id));
  return [...words, ...ALL_WORDS.filter((w) => !ids.has(w.id))];
}

// 把例句里的目标词挖空，大小写不敏感，只替换第一次出现
function blankOutSentence(sentence, word) {
  const idx = sentence.toLowerCase().indexOf(word.toLowerCase());
  if (idx === -1) return null;
  return sentence.slice(0, idx) + '_____' + sentence.slice(idx + word.length);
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
  // 新词：随机打散
  shuffle(fresh);
  // 低盒子：盒子小的优先
  lowBox.sort((a, b) => a.sc.box - b.sc.box);
  shuffle(mastered);

  const ordered = [
    ...mistakes,
    ...dueReview,
    ...fresh,
    ...lowBox,
    ...mastered,
  ].map((it) => it.w);

  return ordered.slice(0, Math.min(count, ordered.length));
}

/**
 * 为一局比赛生成题目（4 车道：每道 1 个选项）
 * @param {Array} words 本局使用的词库单词（来自 store.currentWords）
 * @param {object} store 用于读取记忆曲线与错题本
 * @param {number} count 题目数
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  // 按记忆曲线 + 错题优先选词
  const chosen = pickStudyWords(words, store, count);
  const pool = buildDistractorPool(words);

  const modes = ['listen_word', 'word_to_zh', 'listen_word', 'sentence_fill', 'word_to_zh'];

  return chosen.map((item, idx) => {
    let mode = modes[idx % modes.length];

    // 例句填空需要例句且能挖空，否则回退到听音选词
    let blank = null;
    if (mode === 'sentence_fill') {
      const ex = item.ex && item.ex[0];
      if (ex) blank = blankOutSentence(ex, item.word);
      if (!blank) mode = 'listen_word';
    }

    if (mode === 'word_to_zh') {
      // 看英文，选中文释义
      const distractors = pickDistractors(item, pool, 3);
      const opts = shuffle([
        { label: item.zh, isCorrect: true, style: 'zh' },
        ...distractors.map((d) => ({ label: d.zh, isCorrect: false, style: 'zh' })),
      ]);
      return {
        mode,
        modeTag: '看词选义',
        wordItem: item,
        promptVisual: '📖',
        promptMain: item.word,
        promptSub: item.ph ? `/${item.ph}/ · 选出正确的中文意思` : '选出正确的中文意思',
        options: opts,
        answerIndex: opts.findIndex((o) => o.isCorrect),
        speakText: item.word,
      };
    }

    if (mode === 'sentence_fill') {
      // 例句挖空，选正确的英文单词
      const distractors = pickDistractors(item, pool, 3);
      const opts = shuffle([
        { label: item.word, isCorrect: true, style: 'word' },
        ...distractors.map((d) => ({ label: d.word, isCorrect: false, style: 'word' })),
      ]);
      return {
        mode,
        modeTag: '例句填空',
        wordItem: item,
        promptVisual: '✏️',
        promptMain: blank,
        promptSub: `${item.zh} · 选出填入空格的单词`,
        options: opts,
        answerIndex: opts.findIndex((o) => o.isCorrect),
        speakText: item.word,
      };
    }

    // 默认：listen_word（听发音选英文单词）
    const distractors = pickDistractors(item, pool, 3);
    const opts = shuffle([
      { label: item.word, isCorrect: true, style: 'word' },
      ...distractors.map((d) => ({ label: d.word, isCorrect: false, style: 'word' })),
    ]);
    return {
      mode: 'listen_word',
      modeTag: '听音选词',
      wordItem: item,
      promptVisual: '🔊',
      promptMain: item.zh,
      promptSub: item.posZh ? `${item.posZh} · 听发音，骑进对应的英文门！` : '听发音，骑进对应的英文门！',
      options: opts,
      answerIndex: opts.findIndex((o) => o.isCorrect),
      speakText: item.word,
    };
  });
}

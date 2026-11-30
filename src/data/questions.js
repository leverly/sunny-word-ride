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
 * 为一局比赛生成题目（3 车道：每道 1 个选项）
 * @param {Array} words 本局使用的词库单词（来自 store.currentWords）
 * @param {object} store 用于读取熟练度做加权
 * @param {number} count 题目数
 */
export function generateRoundQuestions(words, store, count = 10) {
  if (!words || words.length === 0) return [];

  // 优先抽熟练度低的词，保证学习有效
  const weighted = [...words].sort((a, b) => {
    const ma = store.getWordMastery(a.id);
    const mb = store.getWordMastery(b.id);
    return ma - mb + (Math.random() - 0.5) * 1.8;
  });
  const chosen = shuffle(weighted.slice(0, Math.min(count, words.length)));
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

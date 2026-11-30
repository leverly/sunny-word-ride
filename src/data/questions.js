// 面向小学生的三模式出题引擎（3 车道：更宽、更易读、反应更舒适）
const CONFUSE_SINGLE = {
  a: ['e', 'o', 'u', 'i'],
  e: ['a', 'i', 'o', 'u'],
  i: ['e', 'a', 'y', 'o'],
  o: ['a', 'u', 'e', 'i'],
  u: ['o', 'a', 'e', 'i'],
  y: ['i', 'e', 'a'],
  b: ['p', 'd'],
  p: ['b', 'q'],
  c: ['k', 's'],
  k: ['c', 't'],
  d: ['b', 't'],
  t: ['d', 'p'],
  g: ['j', 'k'],
  m: ['n', 'w'],
  n: ['m', 'r'],
  r: ['l', 'n'],
  l: ['r', 't'],
  s: ['c', 'z'],
};

const CONFUSE_PAIR = {
  ea: ['ee', 'oo', 'ai', 'oa'],
  ee: ['ea', 'oo', 'ie', 'ai'],
  oo: ['ee', 'ou', 'ea', 'oa'],
  ou: ['ow', 'oo', 'ea', 'au'],
  ow: ['ou', 'oa', 'aw', 'oo'],
  ai: ['ay', 'ea', 'ee', 'oi'],
  ie: ['ei', 'ee', 'ea', 'ai'],
  ui: ['ue', 'oo', 'ea', 'ie'],
  ue: ['ui', 'oo', 'ew', 'ea'],
  ir: ['er', 'ur', 'ar', 'or'],
  or: ['ar', 'er', 'ir', 'ur'],
  ar: ['or', 'er', 'ir', 'ur'],
  ur: ['er', 'ir', 'or', 'ar'],
  er: ['ar', 'or', 'ir', 'ur'],
  sh: ['ch', 'th', 'ck'],
  ch: ['sh', 'th', 'ck'],
  ck: ['ch', 'sh', 'ng'],
  ng: ['nk', 'ck', 'nd'],
  pp: ['bb', 'tt', 'll'],
  ll: ['rr', 'tt', 'ss'],
  gg: ['dd', 'bb', 'tt'],
  zz: ['ss', 'tt', 'll'],
  ph: ['gh', 'sh', 'ch'],
  an: ['en', 'on', 'in'],
};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickDistractors(target, pool, count = 2) {
  const others = shuffle(pool.filter((w) => w.id !== target.id));
  return others.slice(0, count);
}

function makePhonicsDistractors(seg) {
  const lower = seg.toLowerCase();
  const table = lower.length === 2 ? CONFUSE_PAIR : CONFUSE_SINGLE;
  const base = table[lower] || (lower.length === 2 ? ['ea', 'oo', 'ar', 'ee'] : ['a', 'e', 'i', 'o', 'u']);
  const filtered = shuffle(base.filter((x) => x !== lower));
  return filtered.slice(0, 2);
}

/**
 * 为指定世界生成一局 10 题（3 车道：每道 1 个选项）
 * 模式轮换：听音找词 -> 看词选图 -> 自然拼读填空，保持新鲜感
 */
export function generateRoundQuestions(world, store, count = 10) {
  const words = world.words;
  // 优先抽复习词 & 熟练度低的词，保证学习有效
  const weighted = [...words].sort((a, b) => {
    const ma = store.getWordMastery(a.id);
    const mb = store.getWordMastery(b.id);
    return ma - mb + (Math.random() - 0.5) * 1.8;
  });
  const chosen = shuffle(weighted.slice(0, Math.min(count, words.length)));

  const modes = ['listen_word', 'word_picture', 'listen_word', 'phonics_fill', 'word_picture'];

  return chosen.map((item, idx) => {
    const mode = modes[idx % modes.length];
    if (mode === 'word_picture') {
      const distractors = pickDistractors(item, words, 2);
      const opts = shuffle([
        { label: item.zh, emoji: item.emoji, isCorrect: true, style: 'pic' },
        ...distractors.map((d) => ({ label: d.zh, emoji: d.emoji, isCorrect: false, style: 'pic' })),
      ]);
      const answerIndex = opts.findIndex((o) => o.isCorrect);
      return {
        mode,
        modeTag: '看词找图',
        wordItem: item,
        promptVisual: '🔊',
        promptMain: item.word,
        promptSub: `拼读：${item.phonics}`,
        options: opts,
        answerIndex,
        speakText: item.word,
      };
    }

    if (mode === 'phonics_fill' && item.hole) {
      const [start, len] = item.hole;
      const seg = item.word.slice(start, start + len);
      const pre = item.word.slice(0, start);
      const post = item.word.slice(start + len);
      const distractors = makePhonicsDistractors(seg);
      const opts = shuffle([
        { label: seg, emoji: '✨', isCorrect: true, style: 'phonics' },
        ...distractors.map((d) => ({ label: d, emoji: '🔤', isCorrect: false, style: 'phonics' })),
      ]);
      const answerIndex = opts.findIndex((o) => o.isCorrect);
      return {
        mode,
        modeTag: '自然拼读',
        wordItem: item,
        promptVisual: item.emoji,
        promptMain: `${pre}${'_'.repeat(len)}${post}`,
        promptSub: `${item.zh} · 选出缺少的字母`,
        options: opts,
        answerIndex,
        speakText: item.word,
      };
    }

    // 默认：listen_word（看图听音找英文单词）
    const distractors = pickDistractors(item, words, 2);
    const opts = shuffle([
      { label: item.word, emoji: '', isCorrect: true, style: 'word' },
      ...distractors.map((d) => ({ label: d.word, emoji: '', isCorrect: false, style: 'word' })),
    ]);
    const answerIndex = opts.findIndex((o) => o.isCorrect);
    return {
      mode: 'listen_word',
      modeTag: '听音找词',
      wordItem: item,
      promptVisual: item.emoji,
      promptMain: item.zh,
      promptSub: '听发音，骑进对应的英文门！',
      options: opts,
      answerIndex,
      speakText: item.word,
    };
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAM_WORDS } from '../src/data/wordbanks.js';
import { buildQuestion } from '../src/data/questions.js';

test('常见错义和辨义提示不再丢失', () => {
  for (const [exam, word, expected] of [
    ['zk', 'natural', '自然的'], ['zk', 'weekday', '工作日'], ['zk', 'hotdog', '热狗'],
    ['zk', 'can', '能'], ['zk', 'tidy', '整洁的'], ['pet', 'queue', '队伍'],
    ['pet', 'hardly', '几乎不'], ['ket', 'me', '我（宾格）'],
    ['zk', 'be made of', '由…制成（看得出原料）'], ['zk', 'be good at', '擅长'],
  ]) {
    const bank = EXAM_WORDS[exam];
    const item = bank.find(w => w.word === word);
    const q = buildQuestion(item, bank.slice(0, 12));
    assert.equal(q.options[q.answerIndex].label, expected, word);
  }
});

test('小词库排除同音词、次义冲突及重复选项，仍能补齐四项', () => {
  const find = word => EXAM_WORDS.pet.find(w => w.word === word);
  for (const [mode, word, conflict] of [
    ['listen_zh', 'sea', 'see'], ['zh_word', 'autumn', 'fall'], ['word_zh', 'fall', 'autumn'],
  ]) {
    const target = { ...find(word), ph: '' };
    const other = find(conflict);
    const q = buildQuestion(target, [target, other, find('tree'), find('tree')], null, {forceMode:mode});
    assert.equal(q.mode, mode);
    assert.equal(new Set(q.options.map(o => o.label)).size, 4);
    assert.ok(!q.options.some(o => o.label === (mode === 'zh_word' ? conflict : other.zh.split('；')[0])));
  }
});

test('全词库逐词验证选项、正确索引和拼写还原', () => {
  for (const bank of Object.values(EXAM_WORDS)) {
    assert.equal(new Set(bank.map(w => w.id)).size, bank.length);
    assert.equal(new Set(bank.map(w => w.word)).size, bank.length);
    for (const [i, item] of bank.entries()) {
      const pool = Array.from({length: 12}, (_, j) => bank[(i+j) % bank.length]);
      const modes = ['word_zh', 'zh_word', 'listen_zh'];
      if (!item.phrase && /^[a-zA-Z]{4,14}$/.test(item.word)) modes.push('spell_gap');
      for (const mode of modes) {
        const q = buildQuestion(item, pool, null, {forceMode: mode});
        assert.equal(q.mode, mode, item.id);
        assert.equal(q.options.length, 4, item.id);
        assert.equal(new Set(q.options.map(o => o.label.trim().toLowerCase())).size, 4, item.id);
        assert.ok(q.options.every(o => o.label.trim()), item.id);
        assert.equal(q.options.filter(o => o.isCorrect).length, 1, item.id);
        const answer = q.options[q.answerIndex];
        assert.ok(answer.isCorrect, item.id);
        if (mode === 'spell_gap') {
          assert.equal(q.promptMain.replace(/\s/g, '').replace(/_+/, answer.label), item.word, item.id);
        } else if (mode === 'zh_word') {
          assert.equal(answer.label, item.word);
        } else {
          assert.equal(answer.label, item.zh.split('；')[0].replace(/（[^）]*[a-zA-Z][^）]*）/g, '').trim(), item.id);
        }
      }
    }
  }
});

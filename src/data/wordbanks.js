/**
 * 词库：由 Cambridge B1 Preliminary（PET）官方词表转换，按难度分三档。
 * 数据来源 pet-source.js（自动生成，勿手改）。
 *
 * 字段说明：
 *   id       英文词条（唯一）
 *   word     英文词条
 *   zh       中文释义
 *   pos      词性缩写（n / v / adj ...）
 *   posZh    词性中文
 *   ph       音标
 *   ex       官方例句（可能为空数组）
 *   topics   所属话题 id 列表（可能为空数组）
 *   audio    音频路径（相对 public，如 'audio/ability-424dbe.mp3'）
 *   phrase   是否为短语（短语不做拼词小游戏）
 */
import { PET_RAW, PET_AUDIO } from './pet-source.js';

export const LEVELS = [
  {
    id: 'b1',
    name: 'B1 核心',
    enName: 'B1 Preliminary Core',
    grade: 'PET · 基础必会',
    badge: '🥉',
    accent: '#2ec46a',
    desc: 'PET 考试里最基础、最高频的一档，先从这里打底。',
  },
  {
    id: 'b2',
    name: 'B2 进阶',
    enName: 'B2 Upper Intermediate',
    grade: 'PET · 进阶拓展',
    badge: '🥈',
    accent: '#38b6ff',
    desc: '词汇量最大的一档，覆盖阅读与听力的大部分实词。',
  },
  {
    id: 'b3',
    name: 'B3 冲刺',
    enName: 'B3 Exam Stretch',
    grade: 'PET · 冲刺提高',
    badge: '🥇',
    accent: '#a855f7',
    desc: '较难较偏的词，冲刺高分时集中攻克。',
  },
];

function toWord(raw) {
  return {
    id: raw.w,
    word: raw.w,
    zh: raw.zh || '',
    pos: raw.pos || '',
    posZh: raw.posZh || '',
    ph: raw.ph || '',
    ex: raw.ex || [],
    topics: raw.tp || [],
    audio: PET_AUDIO[raw.w] || '',
    phrase: raw.t === 'phrase',
  };
}

const byLevel = { b1: [], b2: [], b3: [] };
for (const raw of PET_RAW) {
  const level = byLevel[raw.tag] ? raw.tag : 'b2';
  byLevel[level].push(toWord(raw));
}

export const WORD_BANKS = LEVELS.map((lv) => ({ ...lv, words: byLevel[lv.id] }));

export const ALL_WORDS = WORD_BANKS.flatMap((b) => b.words.map((w) => ({ ...w, bankId: b.id })));

export function getBankById(id) {
  return WORD_BANKS.find((b) => b.id === id) || WORD_BANKS[0];
}

export const DEFAULT_BANK_ID = 'b1';

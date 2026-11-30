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
    name: 'B1 Core',
    enName: 'B1 Preliminary Core',
    grade: 'PET · must-know',
    icon: 'ic-medal',
    accent: '#2ec46a',
    desc: 'The most common PET words — start here.',
  },
  {
    id: 'b2',
    name: 'B2 Plus',
    enName: 'B2 Upper Intermediate',
    grade: 'PET · extended',
    icon: 'ic-medal',
    accent: '#38b6ff',
    desc: 'Biggest set — most reading and listening words.',
  },
  {
    id: 'b3',
    name: 'B3 Sprint',
    enName: 'B3 Exam Stretch',
    grade: 'PET · stretch',
    icon: 'ic-medal',
    accent: '#a855f7',
    desc: 'Trickier words for a higher score.',
  },
];

/**
 * 释义消毒：源词表里混进了 `<br />`、`<美>` 这类标记和「n. 」词性前缀。
 * 这些都会原样画到答题卡上（变成乱码/尖括号），所以在数据层统一清掉。
 */
export function cleanZh(zh) {
  return String(zh || '')
    .replace(/<br\s*\/?>/gi, '；')
    .replace(/<[^>]*>/g, '')          // <美> / <英> 这类地域标注
    .replace(/&nbsp;/g, ' ')
    // 词性前缀可能出现在开头，也可能跟在 <br /> 后面变成第二段
    .replace(/(^|[；;，,])\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|det|num|int)\.\s*/gi, '$1')
    .replace(/[<>]/g, '')
    .replace(/；+/g, '；')
    .replace(/^[；\s]+|[；\s]+$/g, '')
    .trim();
}

function toWord(raw) {
  return {
    id: raw.w,
    word: raw.w,
    zh: cleanZh(raw.zh),
    pos: raw.pos || '',
    posZh: raw.posZh || '',
    ph: raw.ph || '',
    ex: raw.ex || [],
    topics: raw.tp || [],
    // PET_AUDIO 里存的是 'audio/xxx.mp3' 这类相对路径。
    // 部署到 GitHub Pages 子路径（/sunny-word-ride/）后，相对路径会被解析到
    // 域名根目录导致 404；这里统一拼上 Vite 的 BASE_URL 变成绝对路径。
    // dev 下 BASE_URL 是 '/'，构建后是 '/sunny-word-ride/'，两种环境都正确。
    audio: PET_AUDIO[raw.w] ? import.meta.env.BASE_URL + PET_AUDIO[raw.w] : '',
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

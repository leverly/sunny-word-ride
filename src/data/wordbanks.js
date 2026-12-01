/**
 * 词库：两套剑桥考试词表（KET / A2 Key 与 PET / B1 Preliminary），各按难度分三档。
 * 数据来源 ket-source.js / pet-source.js（均由脚本自动生成，勿手改）。
 *
 * 两级结构：
 *   exam（考试）  ket | pet          —— 首页切换，决定用哪套词
 *   tier（档位）  b1 | b2 | b3       —— 设置面板里选，决定该套词里的难度
 *   词库 id      `${exam}-${tier}`   —— 例如 'ket-b1'、'pet-b2'
 *
 * 词 id 带考试命名空间（`ket:apple` / `pet:apple`）：
 *   两套词表有 1626 个词重叠，但它们是两场不同的考试，掌握进度必须分开记。
 *   命名空间让记忆曲线表、错题本天然按词库隔离，不需要额外的分组逻辑。
 *
 * 字段说明：
 *   id       词 id（`exam:word`，全局唯一）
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
import { KET_RAW, KET_AUDIO } from './ket-source.js';
import { getWordFix, normalizePosZh } from './wordfixes.js';

export const EXAMS = [
  {
    id: 'ket',
    name: 'KET',
    fullName: 'A2 Key',
    icon: 'ic-school',
    accent: '#38b6ff',
    desc: 'Easier words — the A2 Key exam list.',
  },
  {
    id: 'pet',
    name: 'PET',
    fullName: 'B1 Preliminary',
    icon: 'ic-medal',
    accent: '#2ec46a',
    desc: 'Harder words — the B1 Preliminary exam list.',
  },
];

const TIERS = {
  ket: [
    {
      id: 'b1',
      name: 'A2 Core',
      enName: 'A2 Key Core',
      grade: 'KET · must-know',
      icon: 'ic-school',
      accent: '#2ec46a',
      desc: 'The most common KET words — start here.',
    },
    {
      id: 'b2',
      name: 'A2 Plus',
      enName: 'A2 Key Extended',
      grade: 'KET · extended',
      icon: 'ic-school',
      accent: '#38b6ff',
      desc: 'Biggest set — most reading and listening words.',
    },
    {
      id: 'b3',
      name: 'A2 Sprint',
      enName: 'A2 Key Stretch',
      grade: 'KET · stretch',
      icon: 'ic-school',
      accent: '#a855f7',
      desc: 'Trickier words for a higher score.',
    },
  ],
  pet: [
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
  ],
};

export const DEFAULT_EXAM_ID = 'pet';

/**
 * 释义消毒：源词表里混进了 `<br />`、`<美>` 这类标记、「n. 」词性前缀，
 * 以及「hide的过去分词」这种语法注释。
 *
 * 这些都会原样画到答题卡上：前两类是乱码/尖括号，后一类更糟——
 * hidden 的选项里写着「hide的过去分词」，等于直接把答案词根送给孩子。
 * 所以全部在数据层清掉。
 */
export function cleanZh(zh) {
  return String(zh || '')
    .replace(/<br\s*\/?>/gi, '；')
    .replace(/<[^>]*>/g, '')          // <美> / <英> 这类地域标注
    .replace(/&nbsp;/g, ' ')
    // 词性前缀可能出现在开头，也可能跟在 <br /> 后面变成第二段
    .replace(/(^|[；;，,])\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|det|num|int)\.\s*/gi, '$1')
    // 「bear的过去分词」「hide的过去式」：泄露词根，且对本题毫无帮助
    .replace(/[；;，,]?\s*[A-Za-z]+\s*的\s*过去(?:分词|式|时)\s*/gi, '')
    // 源数据里偶发的半角英文缀在中文前（copper便士）→ copper 是「铜」的错位写法
    .replace(/copper便士/gi, '铜便士')
    .replace(/[<>]/g, '')
    .replace(/；+/g, '；')
    .replace(/^[；\s]+|[；\s]+$/g, '')
    .trim();
}

function makeWord(raw, examId, audioMap) {
  // 人工校订层：源词表里的错义、错词性、台港译法、拼写错误都在这里改写。
  // source 文件是脚本生成的（头部写着「请勿手改」），修正集中放 wordfixes.js。
  const fix = getWordFix(examId, raw.w);

  // 拼写修正（suprising → surprising）：音频表按原始拼写索引，
  // 所以要先拿音频再改词，否则改完就找不到音频了。
  const audioPath = audioMap[raw.w];
  const word = (fix && fix.word) || raw.w;

  const pos = (fix && fix.pos) || raw.pos || '';
  // 词性中文统一按 pos 重算：源表里 554 个多词性条目只写了一个中文
  // （`adv, prep` 却标「副词」），卡片会自相矛盾。
  const posZh = normalizePosZh(pos, raw.posZh);

  return {
    id: `${examId}:${word}`,
    word,
    zh: cleanZh((fix && fix.zh) || raw.zh),
    pos,
    posZh,
    ph: raw.ph || '',
    ex: raw.ex || [],
    topics: raw.tp || [],
    // 音频表里存的是 'audio/xxx.mp3' 这类相对路径。
    // 部署到 GitHub Pages 子路径（/sunny-word-ride/）后，相对路径会被解析到
    // 域名根目录导致 404；这里统一拼上 Vite 的 BASE_URL 变成绝对路径。
    // dev 下 BASE_URL 是 '/'，构建后是 '/sunny-word-ride/'，两种环境都正确。
    // 可选链：Node 里跑数据校验脚本时没有 import.meta.env，不能因此崩掉。
    audio: audioPath ? (import.meta.env?.BASE_URL || '') + audioPath : '',
    phrase: raw.t === 'phrase',
    examId,
  };
}

/** 把一份原始词表按 tag 分档，生成该考试的三个词库 */
function buildExamBanks(examId, rawList, audioMap) {
  const byTier = { b1: [], b2: [], b3: [] };
  for (const raw of rawList) {
    const tier = byTier[raw.tag] ? raw.tag : 'b2';
    byTier[tier].push(makeWord(raw, examId, audioMap));
  }
  return TIERS[examId].map((tier) => ({
    ...tier,
    id: `${examId}-${tier.id}`,
    tier: tier.id,
    examId,
    words: byTier[tier.id],
  }));
}

const BANKS_BY_EXAM = {
  ket: buildExamBanks('ket', KET_RAW, KET_AUDIO),
  pet: buildExamBanks('pet', PET_RAW, PET_AUDIO),
};

/** 全部词库（两套考试 × 三档），顺序与 EXAMS 一致 */
export const WORD_BANKS = EXAMS.flatMap((e) => BANKS_BY_EXAM[e.id]);

/** 某个考试的全部词（三档合并，用于首页统计与干扰项兜底） */
export const EXAM_WORDS = Object.fromEntries(
  EXAMS.map((e) => [e.id, BANKS_BY_EXAM[e.id].flatMap((b) => b.words)]),
);

export function getExamById(id) {
  return EXAMS.find((e) => e.id === id) || EXAMS[0];
}

/** 某个考试的三个档位词库 */
export function getExamBanks(examId) {
  return BANKS_BY_EXAM[getExamById(examId).id];
}

/** 某个考试的默认档位（新考试第一次进入时用最基础的一档） */
export function getDefaultBankId(examId) {
  return getExamBanks(examId)[0].id;
}

/**
 * 按 id 取词库。兼容旧存档里的纯档位 id（'b1' / 'b2' / 'b3'）：
 * 那些存档全部来自 PET，直接映射成 'pet-b1' 之类。
 */
export function getBankById(id) {
  if (!id) return BANKS_BY_EXAM[DEFAULT_EXAM_ID][0];
  if (/^b[123]$/.test(id)) return getExamBanks(DEFAULT_EXAM_ID).find((b) => b.tier === id);
  const found = WORD_BANKS.find((b) => b.id === id);
  return found || BANKS_BY_EXAM[DEFAULT_EXAM_ID][0];
}

/** 词库属于哪套考试（旧 id 也能正确解析） */
export function getExamIdOfBank(bankId) {
  return getBankById(bankId).examId;
}

export const DEFAULT_BANK_ID = getDefaultBankId(DEFAULT_EXAM_ID);

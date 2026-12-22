/**
 * 词库：三套考试词表（KET / A2 Key、PET / B1 Preliminary、北京中考），每套考试一个词库。
 * 数据来源 ket-source.js / pet-source.js / bjzk-source.js（均由脚本自动生成，勿手改）。
 *
 * 结构：
 *   exam（考试）  zk | ket | pet   —— 首页下拉切换，决定用哪套词；中考排第一并作为默认
 *   词库 id       `zk` / `ket` / `pet`
 *
 * 曾经按上游的 `tag` 再分 b1/b2/b3 三档给玩家手动选，现已合并：
 *   · 那个 tag 是「核心高频 / 中频主力 / 拓展词」的频段标注，不是难度梯度
 *     （进阶档里混着 apple / cat / pen，冲刺档 59% 是短语）；
 *   · 难度本来就由每个词的记忆盒子决定（看词选义 → 听音选义 → 挖空拼写）；
 *   · 档位还会把复习队列切碎：切走的档位里的词再也不会到期复习。
 * 现在 band 只作为内部出词顺序：新词先出 b1 高频词，短语（b3）最后。
 *
 * 词 id 带考试命名空间（`ket:apple` / `pet:apple` / `zk:apple`）：
 *   KET 与 PET 有 1626 个词重叠、中考与前两套重叠 1482 个，但它们是三场不同的
 *   考试，掌握进度必须分开记。命名空间让记忆曲线表、错题本天然按词库隔离，
 *   不需要额外的分组逻辑。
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
 *   band     内部出词顺序（b1 高频 → b2 中频 → b3 拓展/短语），不对外展示
 */
import { PET_RAW, PET_AUDIO } from './pet-source.js';
import { KET_RAW, KET_AUDIO } from './ket-source.js';
import { BJZK_RAW, BJZK_AUDIO } from './bjzk-source.js';
import { getWordFix, normalizePosZh } from './wordfixes.js';

export const EXAMS = [
  {
    id: 'zk',
    name: '中考',
    fullName: 'Zhongkao',
    icon: 'ic-flame',
    accent: '#ff9f1c',
    desc: 'School-exam words — the Beijing zhongkao list.',
  },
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

/**
 * 上游 tag → 出词顺序。b1 高频词先出，b2 中频次之，b3（大量是短语搭配）最后。
 * 顺序不是难度：难度由记忆盒子决定，这里只保证「先学常用词」。
 */
const BANDS = ['b1', 'b2', 'b3'];

/**
 * 中考词表的 tag 是 COCA/BNC 词频分档（core 高频 / mid 中频 / ext 拓展），
 * 含义与 b1/b2/b3 完全对应，只是名字不同；这里映射成统一的出词顺序。
 * （ket/pet 的 tag 本来就是 b1/b2/b3，不走这张表。）
 */
const TAG_TO_BAND = { core: 'b1', mid: 'b2', ext: 'b3' };

// 默认词库：中考。EXAMS 的顺序就是下拉列表的顺序，也是新玩家默认选中的那一套。
export const DEFAULT_EXAM_ID = 'zk';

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
    id: `${examId}:${fix?.keepId ? raw.w : word}`,
    word,
    zh: cleanZh((fix && fix.zh) || raw.zh),
    pos,
    posZh,
    ph: fix?.ph || raw.ph || '',
    ex: raw.ex || [],
    topics: raw.tp || [],
    // 音频表里存的是 'audio/xxx.mp3' 这类相对路径。
    // 部署到 GitHub Pages 子路径（/sunny-word-ride/）后，相对路径会被解析到
    // 域名根目录导致 404；这里统一拼上 Vite 的 BASE_URL 变成绝对路径。
    // dev 下 BASE_URL 是 '/'，构建后是 '/sunny-word-ride/'，两种环境都正确。
    // 可选链：Node 里跑数据校验脚本时没有 import.meta.env，不能因此崩掉。
    audio: audioPath ? (import.meta.env?.BASE_URL || '') + audioPath : '',
    phrase: raw.t === 'phrase',
    // 上游 tag 只是频段：未知值按中频处理，避免生成脏数据时整本词库出问题
    band: BANDS.includes(raw.tag) ? raw.tag : (TAG_TO_BAND[raw.tag] || 'b2'),
    examId,
  };
}

/** 一份原始词表 → 该考试的整本词库；词按 band 排好序（高频在前，短语在后） */
function buildExamBank(exam, rawList, audioMap) {
  const words = rawList.map((raw) => makeWord(raw, exam.id, audioMap));
  // 稳定排序：同 band 内保留源表顺序，词库内容可复现
  words.sort((a, b) => BANDS.indexOf(a.band) - BANDS.indexOf(b.band));
  return {
    id: exam.id,
    examId: exam.id,
    name: `${exam.name} 词库`,
    icon: exam.icon,
    accent: exam.accent,
    words,
  };
}

const BANKS_BY_EXAM = {
  ket: buildExamBank(EXAMS.find((e) => e.id === 'ket'), KET_RAW, KET_AUDIO),
  pet: buildExamBank(EXAMS.find((e) => e.id === 'pet'), PET_RAW, PET_AUDIO),
  zk: buildExamBank(EXAMS.find((e) => e.id === 'zk'), BJZK_RAW, BJZK_AUDIO),
};

/** 全部词库（每套考试一个），顺序与 EXAMS 一致 */
export const WORD_BANKS = EXAMS.map((e) => BANKS_BY_EXAM[e.id]);

/** 某个考试的全部词（用于首页统计、出题与干扰项） */
export const EXAM_WORDS = Object.fromEntries(
  EXAMS.map((e) => [e.id, BANKS_BY_EXAM[e.id].words]),
);

export function getExamById(id) {
  return EXAMS.find((e) => e.id === id) || EXAMS[0];
}

/** 某个考试的词库 */
export function getExamBank(examId) {
  return BANKS_BY_EXAM[getExamById(examId).id];
}

/** 词库 id 就是考试 id */
export function getDefaultBankId(examId) {
  return getExamBank(examId).id;
}

/**
 * 按 id 取词库。
 *
 * 兼容旧存档：'b1' / 'b2' / 'b3' 与 'ket-b1' / 'pet-b2' 这些旧档位 id 全部来自
 * 拆分前的结构，一律映射到所属考试（'pet-b1' → 'pet'，纯 'b3' → 'pet'）——
 * 合并后词库不再分档，练过的词和盒子都按词 id 存着，换到整本词库照样接得上。
 */
export function getBankById(id) {
  const legacy = /^b[123]$/.test(id) ? 'pet' : String(id || '').match(/^(ket|pet)-b[123]$/)?.[1];
  if (legacy) return BANKS_BY_EXAM[legacy];
  const found = WORD_BANKS.find((b) => b.id === id);
  return found || BANKS_BY_EXAM[DEFAULT_EXAM_ID];
}

/** 词库属于哪套考试（旧 id 也能正确解析） */
export function getExamIdOfBank(bankId) {
  return getBankById(bankId).examId;
}

export const DEFAULT_BANK_ID = getDefaultBankId(DEFAULT_EXAM_ID);

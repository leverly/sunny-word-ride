#!/usr/bin/env node
// 从 KET 备考站导入 A2 Key 词表 → src/data/ket-source.js，并补齐缺失的音频。
//
// 用法：node scripts/import-ket.mjs [KET 站点目录]
//   默认 ../ket-a2-site（与本仓库同级的兄弟目录）。
//
// 只做两件事：
//   1. reference/ket_words.json + src/data-audio.js → 生成 KET_RAW / KET_AUDIO
//   2. 把 PET 词库里没有的音频文件拷进 public/audio
// 与 PET 重叠的词（1626 个）音频文件名完全一致，不重复拷贝。
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(ROOT, process.argv[2] || '../ket-a2-site');

const wordsPath = resolve(SRC, 'reference/ket_words.json');
const audioJsPath = resolve(SRC, 'src/data-audio.js');
for (const p of [wordsPath, audioJsPath]) {
  if (!existsSync(p)) {
    console.error(`找不到 ${p}，请检查 KET 站点目录：${SRC}`);
    process.exit(1);
  }
}

const words = JSON.parse(readFileSync(wordsPath, 'utf8'));

// data-audio.js 是 `export const AUDIO = {...};`，剥出对象字面量
const audioSrc = readFileSync(audioJsPath, 'utf8');
const audioMatch = audioSrc.match(/export const AUDIO\s*=\s*(\{[\s\S]*?\});/);
if (!audioMatch) {
  console.error('无法从 data-audio.js 解析出 AUDIO 对象');
  process.exit(1);
}
const AUDIO = JSON.parse(audioMatch[1]);

// 只保留游戏需要的字段；t 与 PET 源保持同一约定（phrase / word）
const RAW = words.map((w) => {
  const out = {
    w: w.w,
    zh: w.zh,
    pos: w.pos || '',
    posZh: w.posZh || '',
    tag: w.tag || 'b2',
    ph: w.ph || '',
    t: w.type === 'phrase' ? 'phrase' : 'word',
  };
  if (Array.isArray(w.ex) && w.ex.length) out.ex = w.ex;
  if (Array.isArray(w.topics) && w.topics.length) out.tp = w.topics;
  return out;
});

// 音频表：只收录词表里真实存在的词，避免把整个站的 key 都带进来
const AUDIO_MAP = {};
const missingAudio = [];
for (const w of RAW) {
  const p = AUDIO[w.w];
  if (!p) {
    missingAudio.push(w.w);
    continue;
  }
  AUDIO_MAP[w.w] = p;
}
if (missingAudio.length) {
  console.warn(`⚠ ${missingAudio.length} 个词没有音频：${missingAudio.slice(0, 8).join(', ')}`);
}

const out = `/* 自动生成，来源 ket-a2-site（Cambridge A2 Key 官方词表）。请勿手改；重新生成：node scripts/import-ket.mjs */
export const KET_RAW = ${JSON.stringify(RAW)};

export const KET_AUDIO = ${JSON.stringify(AUDIO_MAP)};
`;
writeFileSync(resolve(ROOT, 'src/data/ket-source.js'), out, 'utf8');
console.log(`已生成 src/data/ket-source.js（${RAW.length} 词，${Object.keys(AUDIO_MAP).length} 条音频）`);

// ── 音频补齐：只拷 public/audio 里还没有的 ──
const pubAudio = resolve(ROOT, 'public/audio');
mkdirSync(pubAudio, { recursive: true });
let copied = 0;
const missingFiles = [];
for (const rel of Object.values(AUDIO_MAP)) {
  const name = basename(rel);
  const dst = resolve(pubAudio, name);
  if (existsSync(dst)) continue;
  const src = resolve(SRC, rel);
  if (!existsSync(src)) {
    missingFiles.push(rel);
    continue;
  }
  copyFileSync(src, dst);
  copied++;
}
console.log(`音频补齐：新增 ${copied} 个文件${missingFiles.length ? `，缺 ${missingFiles.length} 个源文件` : ''}`);
if (missingFiles.length) console.warn('缺失：', missingFiles.slice(0, 10).join(', '));

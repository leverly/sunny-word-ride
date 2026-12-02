#!/usr/bin/env node
// 覆盖个别念错的单词音频。
//
// 上游 pet-b1-site / ket-a2-site 是用 Edge TTS 批量生成后一路压缩的，
// 个别带标点的词条合成出来是错的，而这两个仓库不归本项目管理，
// 改不了它们的源文件。所以正经修法在这里：
//   scripts/audio-fixes/<原文件名>.mp3  覆盖 public/audio 里的同名文件。
//
// sync-audio.sh 每次都会从上游 rsync，把错的文件又拉回来 ——
// 所以这个脚本必须在同步之后跑（脚本里已经排好顺序）。
//
// 目前收录的两条（都用 en-GB-SoniaNeural / rate=-10% 重新合成，
// 参数与上游 gen_audio.py 完全一致，再 --ac 1 -b:a 32k 压缩）：
//
//   driver-s-licence-62d663.mp3  原音念成 "Drivers Licence"（撇号被吞，
//                                重音落在 drivers 上）。改用弯撇号 +
//                                双空格分隔后念对："Driver's Licence"。
//   while-whilst-171284.mp3      原音把整条当成一句话，念成连读的
//                                "while whilst"。改写成两个句子
//                                "while. whilst." 后有了停顿，能听出是两个词。
//
// 用法：node scripts/apply-audio-fixes.mjs
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIX_DIR = resolve(ROOT, 'scripts/audio-fixes');
const AUDIO_DIR = resolve(ROOT, 'public/audio');

if (!existsSync(FIX_DIR)) {
  console.log('没有 audio-fixes 目录，跳过');
  process.exit(0);
}

const fixes = readdirSync(FIX_DIR).filter((n) => n.endsWith('.mp3'));
if (!fixes.length) {
  console.log('没有需要覆盖的音频');
  process.exit(0);
}

let applied = 0;
for (const name of fixes) {
  const src = join(FIX_DIR, name);
  const dst = join(AUDIO_DIR, name);
  if (statSync(src).size < 500) {
    console.warn(`⚠ 修正音频太小，跳过：${name}`);
    continue;
  }
  copyFileSync(src, dst);
  applied++;
}

console.log(`音频修正：覆盖 ${applied}/${fixes.length} 个（${fixes.join(', ')}）`);

#!/usr/bin/env node
// 裁掉单词音频末尾多余的静音。
//
// 为什么只处理 KET 独有的那 90 个：
//   ket-a2-site 的 gen_audio.py 把那批音频统一垫到固定 1.92 秒
//   （86/90 个文件字节数一模一样，都是 7917B）。同一句 about 在两边语音
//   起点完全一致（0.804958s），说明声音是同一份 Sonia 输出，只是 KET 侧
//   多挂了近 1 秒空白。听感后果：单词念完要干等 0.6–1.3 秒，而且 BGM 闪避
//   （duck 到 0.42，约 -7.5dB）也跟着多压 1 秒才回升 —— 切到 KET 会觉得
//   节奏拖、音乐一顿一顿。
//
//   PET 侧的 3109 个文件本来就干净（静音尾巴中位数 0.47 秒），不动它们。
//
// 裁剪目标：语音结束后保留 0.35 秒尾巴，和 PET 侧的手感对齐。
// 幂等：尾巴已经够短的文件直接跳过，重复跑不会反复重编码。
//
// 用法：node scripts/trim-audio.mjs
//   需要 ffmpeg / ffprobe 在 PATH 里。
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'public/audio');

// 语音结束后保留的静音长度（秒）。PET 侧实测中位数 0.47，取 0.35 稍紧一点，
// 留够自然收尾的余韵又不至于听起来「断得太急」。
const KEEP_TAIL = 0.35;
// 尾巴短于这个值就不再动它（避免无意义的重编码和二次压缩损失）。
const NEEDS_TRIM_ABOVE = 0.5;
// 静音检测阈值：-40dB 略高于这批音频的底噪
const SILENCE_DB = -40;

function run(bin, args) {
  return spawnSync(bin, args, { encoding: 'utf8' });
}

function duration(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = parseFloat(r.stdout);
  return Number.isFinite(d) ? d : 0;
}

/** 末尾那段静音有多长；通篇有声或检测不到时返回 0。 */
function tailSilence(file) {
  const d = duration(file);
  if (!d) return 0;
  const r = run(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', file, '-af', `silencedetect=n=${SILENCE_DB}dB:d=0.12`, '-f', 'null', '/dev/null'],
  );
  const log = `${r.stdout || ''}\n${r.stderr || ''}`;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  if (!starts.length) return 0;
  const last = starts[starts.length - 1];
  return Math.max(0, d - last);
}

// ── 找出 KET 独有的那些文件 ──
const { KET_AUDIO } = await import(join(ROOT, 'src/data/ket-source.js'));
const { PET_AUDIO } = await import(join(ROOT, 'src/data/pet-source.js'));

const petFiles = new Set(Object.values(PET_AUDIO).map((p) => basename(p)));
const targets = [...new Set(
  Object.values(KET_AUDIO).map((p) => basename(p)).filter((n) => !petFiles.has(n)),
)].sort();

if (!targets.length) {
  console.log('没有找到 KET 独有音频，跳过');
  process.exit(0);
}

let trimmed = 0;
let skipped = 0;
let failed = 0;
let savedBytes = 0;

for (const name of targets) {
  const file = resolve(AUDIO_DIR, name);
  if (!existsSync(file)) {
    console.warn(`⚠ 缺文件：${name}`);
    failed++;
    continue;
  }
  if (!(tailSilence(file) > NEEDS_TRIM_ABOVE)) {
    skipped++;
    continue;
  }

  const before = statSync(file).size;
  const tmp = `${file}.trim.tmp.mp3`;
  const r = run('ffmpeg', [
    '-v', 'error', '-y', '-i', file,
    // 反向 → 从「新开头」（原来的结尾静音）裁掉，只留 KEEP_TAIL → 再反向回来
    '-af', `areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=${SILENCE_DB}dB:start_silence=${KEEP_TAIL},areverse`,
    '-ac', '1', '-b:a', '32k', tmp,
  ]);

  if (r.status !== 0 || !existsSync(tmp) || statSync(tmp).size < 500) {
    if (existsSync(tmp)) unlinkSync(tmp);
    console.warn(`⚠ 裁剪失败 ${name}${r.stderr ? `: ${r.stderr.trim().split('\n').pop()}` : ''}`);
    failed++;
    continue;
  }

  renameSync(tmp, file);
  savedBytes += before - statSync(file).size;
  trimmed++;
}

console.log(
  `静音裁剪：处理 ${trimmed} 个，已够短跳过 ${skipped} 个` +
  `${failed ? `，失败 ${failed} 个` : ''}，省下 ${(savedBytes / 1024).toFixed(0)}KB`,
);

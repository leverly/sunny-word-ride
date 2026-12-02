#!/usr/bin/env bash
# 同步单词音频到 public/audio。
#
# 两套考试词库共 3199 个 MP3（约 25MB）：
#   · PET 3109 个 ← pet-b1-site
#   · KET 独有的 90 个 ← ket-a2-site（两套词表重叠的 1626 个词音频文件名完全一致）
#
# 用法：bash scripts/sync-audio.sh [PET 音频源目录]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-$HOME/Desktop/thinking/pet-b1-site/audio}"
DST="$ROOT/public/audio"

if [ ! -d "$SRC" ]; then
  echo "找不到音频源目录：$SRC" >&2
  exit 1
fi

mkdir -p "$DST"

# 1) 先补齐 KET 独有音频（幂等：只拷 public/audio 里还没有的）
node "$ROOT/scripts/import-ket.mjs"

# 2) 再同步 PET 侧。--delete 让 PET 文件与源站保持一致（清掉源站已删除的词），
#    但 KET 独有的那 90 个文件不在源站里，必须显式排除，否则会被删掉。
#    （rsync 的排除项默认受保护，不加 --delete-excluded 就不会被删。）
EXCLUDES="$(mktemp)"
trap 'rm -f "$EXCLUDES"' EXIT
node --input-type=module -e "
import { KET_AUDIO } from '$ROOT/src/data/ket-source.js';
import { PET_AUDIO } from '$ROOT/src/data/pet-source.js';
const pet = new Set(Object.values(PET_AUDIO).map((p) => p.split('/').pop()));
for (const p of Object.values(KET_AUDIO)) {
  const name = p.split('/').pop();
  if (!pet.has(name)) console.log('/' + name);
}
" > "$EXCLUDES"

rsync -a --delete --exclude-from="$EXCLUDES" "$SRC"/ "$DST"/
echo "PET 音频已同步（排除 $(wc -l < "$EXCLUDES" | tr -d ' ') 个 KET 独有文件）"

# 3) 覆盖上游念错的个别词条。
#    上游是两个独立仓库，改不了它们的源文件，修正放在 scripts/audio-fixes/。
#    必须在 rsync 之后跑，否则会被同步拉回来的旧音频盖掉。
node "$ROOT/scripts/apply-audio-fixes.mjs"

# 4) 裁掉 KET 侧多出来的静音尾巴。
#    ket-a2-site 把它的音频统一垫到 1.92 秒，单词念完要干等近 1 秒，
#    BGM 闪避也跟着多压 1 秒。这里是幂等的：已经够短的文件直接跳过。
node "$ROOT/scripts/trim-audio.mjs"

echo "public/audio 共 $(find "$DST" -name '*.mp3' | wc -l | tr -d ' ') 个音频"

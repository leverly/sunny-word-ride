#!/usr/bin/env bash
# 从 PET 备考站同步单词音频到 public/audio（3109 个 MP3，约 24MB）
# 用法：bash scripts/sync-audio.sh [源目录]
set -euo pipefail

SRC="${1:-$HOME/Desktop/thinking/pet-b1-site/audio}"
DST="$(cd "$(dirname "$0")/.." && pwd)/public/audio"

if [ ! -d "$SRC" ]; then
  echo "找不到音频源目录：$SRC" >&2
  exit 1
fi

mkdir -p "$DST"
rsync -a --delete "$SRC"/ "$DST"/
echo "已同步 $(find "$DST" -name '*.mp3' | wc -l | tr -d ' ') 个音频到 public/audio"

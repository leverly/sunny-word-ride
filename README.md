# sunny-word-ride

阳光单词骑行 Sunny Word Ride — 面向小学生的 3D 童话骑行背单词游戏 (Vite + Three.js)

## 词库

两套剑桥考试词表，首页顶栏随时切换，进度完全隔离：

| 考试 | 全称 | 词数 | 三档 |
| --- | --- | --- | --- |
| KET | A2 Key | 1716 | A2 Core 683 · A2 Plus 865 · A2 Sprint 168 |
| PET | B1 Preliminary | 3109 | B1 Core 907 · B2 Plus 1782 · B3 Sprint 420 |

- 词 id 带考试前缀（`ket:apple` / `pet:apple`），两套词表重叠的 1626 个词各记一条记忆曲线
- 个人排行榜、错题本、已掌握数都按考试分开统计
- 每套考试各自记住上次练到哪一档

## 音频

3199 个 MP3（约 24MB）随仓库提交，GitHub Pages 上自包含、离线可用。

来源是两个兄弟项目的 Edge TTS 成品（`en-GB-SoniaNeural`，`rate=-10%`，
24 kHz / 32 kbps 单声道）：PET 3109 个来自 `pet-b1-site/audio`，
KET 独有的 90 个来自 `ket-a2-site/audio`。两套词表重叠的 1626 个词
文件名完全一致，共用 PET 那份。

```bash
bash scripts/sync-audio.sh   # 同步上游音频，并跑下面两道后处理
```

同步之后会自动跑两个幂等步骤：

- `scripts/apply-audio-fixes.mjs` — 覆盖上游念错的个别词条，修正音频放在
  `scripts/audio-fixes/`。上游是独立仓库改不了，所以必须在 rsync 之后跑，
  否则会被同步拉回来的旧音频盖掉。
- `scripts/trim-audio.mjs` — 裁掉 KET 侧多垫的静音尾巴
  （上游把那批统一垫到 1.92 秒，单词念完要干等近 1 秒，BGM 闪避也跟着多压）。

```bash
node scripts/import-ket.mjs  # 只重新生成 src/data/ket-source.js 并补 KET 音频
```

朗读节奏由引擎控制（`src/game/engine.js` 的 `_autoSpeak`）：每题念三遍，
每一遍都等上一遍**真正播完**再排下一次，而不是用固定间隔 ——
录音里最长的是 2.2 秒的 `tourist information centre`，固定 1.5 秒会把长短语
拦腰截断再从头上，听感像卡带。

## 开发

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产物在 dist/，base 为 /sunny-word-ride/
```

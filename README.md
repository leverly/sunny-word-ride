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

3199 个 MP3（约 25MB）随仓库提交，GitHub Pages 上自包含、离线可用。

```bash
bash scripts/sync-audio.sh   # 同步 PET 3109 个 + 补齐 KET 独有的 90 个
node scripts/import-ket.mjs  # 只重新生成 src/data/ket-source.js 并补 KET 音频
```

## 开发

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产物在 dist/，base 为 /sunny-word-ride/
```

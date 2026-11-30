import { defineConfig } from 'vite';

// GitHub Pages 项目页部署在 https://<user>.github.io/<repo>/。
//
// 这里必须用绝对 base（而不是 './'）：访问 /sunny-word-ride（无尾斜杠）时
// 浏览器会把相对路径解析成 /assets/...，导致 JS、CSS 和 3109 个单词音频全部 404。
// 用带仓库名的绝对路径可同时兼容带/不带尾斜杠两种访问方式。
//
// 若以后绑定自定义域名，或改为用户页（<user>.github.io 根目录），把 BUILD_BASE 改成 '/'。
const REPO_NAME = 'sunny-word-ride';
const BUILD_BASE = `/${REPO_NAME}/`;

export default defineConfig(({ command }) => ({
  // dev 用 '/' 方便本地调试；build 用仓库子路径
  base: command === 'build' ? BUILD_BASE : '/',
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096,
    // three.js 单包约 1MB，属预期体积，调高阈值避免每次构建刷告警
    chunkSizeWarningLimit: 1200,
  },
}));

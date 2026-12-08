import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HERO_MODELS_DIR = path.resolve(__dirname, 'public/models/heroes');
const VIRTUAL_MANIFEST_ID = 'virtual:hero-glb-manifest';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_MANIFEST_ID}`;

/**
 * 自动扫描 public/models/heroes/*.glb 与 overrides.json，生成零 404 的虚拟清单模块。
 * 只要把 Tripo3D / Meshy 导出的 <heroId>.glb 放入该目录，无需手改代码即可自动启用高模。
 */
function heroGlbManifestPlugin() {
  const scanManifest = () => {
    const heroes = {};
    let overrides = {};
    if (fs.existsSync(HERO_MODELS_DIR)) {
      const ovPath = path.join(HERO_MODELS_DIR, 'overrides.json');
      if (fs.existsSync(ovPath)) {
        try {
          overrides = JSON.parse(fs.readFileSync(ovPath, 'utf8')) || {};
        } catch {
          overrides = {};
        }
      }
      for (const entry of fs.readdirSync(HERO_MODELS_DIR)) {
        if (!entry.toLowerCase().endsWith('.glb')) continue;
        const id = entry.slice(0, -4);
        const cfg = (overrides && typeof overrides[id] === 'object' && overrides[id]) || {};
        heroes[id] = {
          file: `models/heroes/${entry}`,
          ...cfg,
        };
      }
    }
    return { heroes };
  };

  return {
    name: 'hero-glb-manifest',
    resolveId(id) {
      if (id === VIRTUAL_MANIFEST_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      const manifest = scanManifest();
      return `export default ${JSON.stringify(manifest)};`;
    },
    configureServer(server) {
      if (fs.existsSync(HERO_MODELS_DIR)) {
        server.watcher.add(HERO_MODELS_DIR);
      }
      const reloadIfHeroModel = (filePath) => {
        if (!filePath.startsWith(HERO_MODELS_DIR)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('add', reloadIfHeroModel);
      server.watcher.on('unlink', reloadIfHeroModel);
      server.watcher.on('change', reloadIfHeroModel);
    },
  };
}

export default defineConfig(({ command }) => ({
  // dev 用 '/' 方便本地调试；build 用仓库子路径
  base: command === 'build' ? BUILD_BASE : '/',
  plugins: [heroGlbManifestPlugin()],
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

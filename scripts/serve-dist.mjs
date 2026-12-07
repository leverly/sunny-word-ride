// 本地预览 dist（不依赖 vite preview）
//
// 为什么不用 `vite preview`：项目的 build base 是 `/sunny-word-ride/`，
// 而 vite preview 在 base 子路径下会把 /sunny-word-ride/assets/* 也回落成
// index.html（Content-Type: text/html），浏览器拿不到 CSS/JS，页面就变成
// 一堆没有样式的原始 HTML。这个静态服务器把 dist 正确地挂在
// /sunny-word-ride/ 下，CSS/JS/音频都按真实 MIME 返回。
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

const PORT = Number(process.env.PORT) || 4173;
const BASE = '/sunny-word-ride/';
const ROOT = resolve(process.cwd(), 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function sendFile(res, filePath, req) {
  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const raw = (req.url || '/').split('?')[0];
  let urlPath;
  try {
    urlPath = decodeURIComponent(raw);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  // 根路径直接跳到仓库子路径，避免相对资源解析错位
  if (urlPath === '/' || urlPath === '') {
    res.writeHead(302, { Location: BASE });
    res.end();
    return;
  }
  if (!urlPath.startsWith(BASE)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  let rel = urlPath.slice(BASE.length);
  if (!rel || rel.endsWith('/')) rel += 'index.html';

  const filePath = normalize(join(ROOT, rel));
  if (!filePath.startsWith(ROOT + sep) && filePath !== ROOT) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (existsSync(filePath) && statSync(filePath).isFile()) {
    sendFile(res, filePath, req);
    return;
  }

  // 页面路由回落到 index.html；带扩展名的资源缺失就老老实实 404
  if (extname(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  sendFile(res, join(ROOT, 'index.html'), req);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Local:   http://localhost:${PORT}${BASE}`);
  console.log(`Network: http://<本机 IP>:${PORT}${BASE}`);
});

/**
 * 视口尺寸工具。
 *
 * 游戏只支持横屏：竖屏时 CSS 会把整个画面旋转 90°，
 * 因此这里返回的「逻辑尺寸」在竖屏下需要把宽高互换，
 * 让 3D 相机和 UI 都按横屏比例排版。
 */
export function viewport() {
  const portrait = window.matchMedia('(orientation: portrait)').matches;
  const w = window.innerWidth;
  const h = window.innerHeight;
  return portrait ? { w: h, h: w, portrait } : { w, h, portrait };
}

/**
 * 按「逻辑视口」设置紧凑模式 class。
 *
 * 竖屏时画面会旋转 90°，所以不能用 CSS 的 orientation 媒体查询判断——
 * 那时 media query 看到的仍是 portrait，会导致紧凑样式失效。
 * 这里统一把逻辑尺寸算出来，由 JS 打标记。
 */
export function syncLayoutFlags() {
  const { w, h } = viewport();
  const root = document.documentElement;
  // 逻辑高度不足（手机横放 / 手机竖放旋转后）→ 紧凑布局
  root.classList.toggle('compact-ui', h < 520);
  // 更极端的小屏（矮于 420）→ 超紧凑
  root.classList.toggle('tiny-ui', h < 430);
  root.style.setProperty('--vp-w', w + 'px');
  root.style.setProperty('--vp-h', h + 'px');
}

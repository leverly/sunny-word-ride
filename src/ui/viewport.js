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

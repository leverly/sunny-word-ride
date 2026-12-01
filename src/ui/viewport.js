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
 * 读取系统安全区（刘海 / 底部手势条），换算成「逻辑边」。
 *
 * env(safe-area-inset-*) 永远是**物理**边。竖屏时画面顺时针转了 90°
 * （见 styles.css 的 orientation: portrait 段），换算关系是：
 *
 *   逻辑左 ← 物理上    逻辑右 ← 物理下
 *   逻辑上 ← 物理右    逻辑下 ← 物理左
 *
 * 直接把 env() 写进 CSS 会在竖屏下把底部留白打到屏幕右边 —— 作答的那排
 * 选项依然贴着物理下沿，被手势条压住。所以统一在这里换算，CSS 只消费
 * --safe-t / --safe-r / --safe-b / --safe-l。
 */
function safeInsets(portrait) {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
    'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const top = parseFloat(cs.paddingTop) || 0;
  const right = parseFloat(cs.paddingRight) || 0;
  const bottom = parseFloat(cs.paddingBottom) || 0;
  const left = parseFloat(cs.paddingLeft) || 0;
  probe.remove();

  if (!portrait) return { t: top, r: right, b: bottom, l: left };
  return { t: right, r: bottom, b: left, l: top };
}

/**
 * 按「逻辑视口」设置紧凑模式 class。
 *
 * 竖屏时画面会旋转 90°，所以不能用 CSS 的 orientation 媒体查询判断——
 * 那时 media query 看到的仍是 portrait，会导致紧凑样式失效。
 * 这里统一把逻辑尺寸算出来，由 JS 打标记。
 */
export function syncLayoutFlags() {
  const { w, h, portrait } = viewport();
  const root = document.documentElement;
  // 逻辑高度不足（手机横放 / 手机竖放旋转后）→ 紧凑布局
  root.classList.toggle('compact-ui', h < 520);
  // 更极端的小屏（矮于 430）→ 超紧凑
  root.classList.toggle('tiny-ui', h < 430);
  // 逻辑宽度不足（窄横屏 / 小竖屏旋转后）→ 顶栏要省掉副标题才放得下一行。
  // 首页顶栏固定一行：三个统计徽章 + KET/PET 切换 + 设置按钮，
  // 640 以下开始挤，600 以下会真的溢出（徽章被推出屏幕左侧）。
  root.classList.toggle('narrow-ui', w < 640);
  // 再窄（< 520）连切换器的图标也收起来，否则设置按钮会被挤出屏幕。
  // 同样用逻辑宽度判断：竖屏旋转后 vw / media query 量的是物理宽度，会判错。
  root.classList.toggle('xnarrow-ui', w < 520);
  root.style.setProperty('--vp-w', w + 'px');
  root.style.setProperty('--vp-h', h + 'px');

  // 安全区：底部手势条会盖住最后一行（正是作答的那排中文释义），
  // 必须换算成逻辑边交给 CSS 做内边距。
  const safe = safeInsets(portrait);
  root.style.setProperty('--safe-t', safe.t + 'px');
  root.style.setProperty('--safe-r', safe.r + 'px');
  root.style.setProperty('--safe-b', safe.b + 'px');
  root.style.setProperty('--safe-l', safe.l + 'px');
}

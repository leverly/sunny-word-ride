/**
 * 破纪录烟花（结算页专用）。
 *
 * 为什么是 2D canvas 而不是复用 3D 场景的粒子：
 * 结算页背景是 `backdrop-filter: blur(8px)` 的半透明遮罩，3D 场景里的烟花
 * 会被整层糊掉；而且结算卡本身就画在场景之上。这里单独一张透明画布，
 * 盖在遮罩之上、结算卡之下 —— 颜色是纯正的发光色，卡片文字也不会被糊。
 *
 * 画法（品质来自这几处细节）：
 *   · 每帧先用 destination-out 淡出一薄层，粒子自然拖出长短不一的光尾，
 *     比「逐帧清屏 + 画线段」柔和，也不会有折线感
 *   · 粒子头是预渲染的径向渐变贴图，`lighter` 叠加，中心白、外圈带色，像真的在发光
 *   · 每发礼花先是弹体「升空 → 抖动尾迹 → 到顶炸开」，不是凭空爆一下
 *   · 炸开瞬间一朵短促的中心泛光 + 一圈扩散光环，给这一下重量
 *   · 编排有起伏：开场一大朵、中段高低错落、最后一对大会花收尾
 *
 * 无障碍：reduce-motion（系统偏好或设置里手动开）时整段不放 ——
 * 结算卡本身的金色 New best! 已经够清楚，不做任何必要的动效。
 */

// 配色沿用游戏 UI：金 / 珊瑚 / 薄荷 / 天空 / 紫罗兰
const PALETTES = [
  ['#fff6d1', '#ffd166', '#ffb703', '#ff9500'],
  ['#ffe2e7', '#ff9fb0', '#ff595e', '#e5383b'],
  ['#e4fff1', '#9bf0c2', '#2ec46a', '#0f9d58'],
  ['#e2f5ff', '#8ad8ff', '#38b6ff', '#1d6fd6'],
  ['#f6e6ff', '#c77dff', '#9b5de5', '#6d28d9'],
];

const GOLD = PALETTES[0];

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const hexToRgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

// 粒子预算：中低端手机也不掉帧，超了只停发尾迹火星，不影响主花
const MAX_SPARKS = 900;

export class FireworksShow {
  constructor(canvas) {
    this.canvas = canvas || null;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    this.sprites = new Map(); // 颜色 → 预渲染的光点贴图
    this.shells = [];         // 本场编排，发完即标记
    this.rockets = [];        // 正在上升的弹体
    this.sparks = [];         // 空中的火星
    this.rings = [];          // 爆炸冲击光环
    this.flashes = [];        // 爆炸中心泛光

    this.w = 0;
    this.h = 0;
    this.unit = 1;            // 画面尺度基准（短边），速度/重力都按它缩放
    this.elapsed = 0;
    this.running = false;
    this.raf = 0;
    this.last = 0;
    this._onResize = () => this._measure();
  }

  get reducedMotion() {
    return document.documentElement.classList.contains('reduce-motion');
  }

  /** 放一场；重复调用会先清掉上一场 */
  play() {
    if (!this.ctx || this.reducedMotion) {
      this.stop();
      return;
    }
    this.stop();
    // 结算页刚切过来，等一帧让布局落定再量尺寸
    if (!this._measure()) {
      requestAnimationFrame(() => {
        if (!this.running && this._measure()) this._start();
      });
      return;
    }
    this._start();
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener('resize', this._onResize);
    this.shells = [];
    this.rockets = [];
    this.sparks = [];
    this.rings = [];
    this.flashes = [];
    if (this.ctx && this.w && this.h) this.ctx.clearRect(0, 0, this.w, this.h);
  }

  _start() {
    this.running = true;
    this.elapsed = 0;
    this.shells = this._choreograph();
    window.addEventListener('resize', this._onResize);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this._frame);
  }

  /** 量画布：按 DPR 放大，逻辑坐标仍用 CSS 像素 */
  _measure() {
    if (!this.canvas || !this.canvas.isConnected) return false;
    // 必须用 clientWidth/Height（布局尺寸），不能用 getBoundingClientRect：
    // 竖屏时整个 UI 被旋转 90°，外接矩形会把宽高换过来，烟花就会挤在一条边上。
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return false;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.unit = Math.min(w, h);
    // 尺寸变了旧的光尾坐标已经无意义，直接清掉
    this.ctx.clearRect(0, 0, w, h);
    return true;
  }

  /** 光点贴图：中心纯白、外圈是颜色，配合 lighter 就是发光核心 */
  _sprite(color) {
    const cached = this.sprites.get(color);
    if (cached) return cached;

    const size = 64;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.16, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.34, hexToRgba(color, 0.9));
    grad.addColorStop(0.62, hexToRgba(color, 0.32));
    grad.addColorStop(1, hexToRgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    this.sprites.set(color, c);
    return c;
  }

  /**
   * 编排：t 是相对开场的秒数，x/y 是画布比例。
   *
   * 中心竖线只放高位（0.08–0.24）——那里在结算卡标题上方，
   * 火花不会长时间压在文字上；左右两侧可以放低一些，填满边距。
   * 最后一对同时炸开，做收尾。
   */
  _choreograph() {
    const mk = (at, xr, yr, type, palette, big = false) => ({
      at,
      x: this.w * xr,
      y: this.h * yr,
      type,
      palette,
      big,
      fired: false,
    });

    const list = [
      mk(0.18, 0.50, 0.18, 'peony', GOLD, true),
      mk(0.62, 0.18, 0.34, 'ring', PALETTES[3]),
      mk(0.98, 0.82, 0.32, 'peony', PALETTES[1]),
      mk(1.42, 0.12, 0.52, 'willow', GOLD),
      mk(1.82, 0.88, 0.50, 'peony', PALETTES[2]),
      mk(2.16, 0.34, 0.24, 'ring', PALETTES[4]),
      mk(2.34, 0.66, 0.22, 'peony', PALETTES[0]),
      mk(2.90, 0.24, 0.30, 'willow', GOLD),
      mk(2.98, 0.76, 0.28, 'peony', PALETTES[1], true),
    ];
    return list;
  }

  _frame = (now) => {
    if (!this.running) return;
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    this.elapsed += dt;

    this._update(dt);
    this._draw(dt);

    const busy = this.shells.some((s) => !s.fired)
      || this.rockets.length
      || this.sparks.length
      || this.rings.length
      || this.flashes.length;
    if (busy) {
      this.raf = requestAnimationFrame(this._frame);
    } else {
      this.running = false;
      this.raf = 0;
      window.removeEventListener('resize', this._onResize);
      // 收场：擦掉最后一点余辉，别在结算卡边上留一条淡淡的痕迹
      this.ctx.clearRect(0, 0, this.w, this.h);
    }
  };

  _update(dt) {
    // 到点的编排 → 弹体升空
    for (const shell of this.shells) {
      if (shell.fired || this.elapsed < shell.at) continue;
      shell.fired = true;
      this.rockets.push({
        x0: shell.x,
        // 从斜下方一小段升空：从画面最底部发射会让光尾拖满整块背景，
        // 缩短弹道成「一道彗星尾」，礼花才利落。
        y0: shell.y + this.unit * 0.3,
        x1: shell.x,
        y1: shell.y,
        x: shell.x,
        y: shell.y + this.unit * 0.3,
        t: 0,
        dur: rand(0.28, 0.38),
        wobble: rand(-1, 1) * this.unit * 0.035,
        type: shell.type,
        palette: shell.palette,
        big: shell.big,
      });
    }

    // 弹体：出膛快、到顶慢，横向轻微摆动
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const e = 1 - Math.pow(1 - k, 2.4);
      const px = r.x;
      const py = r.y;
      r.x = r.x0 + (r.x1 - r.x0) * e + Math.sin(k * Math.PI) * r.wobble;
      r.y = r.y0 + (r.y1 - r.y0) * e;
      r.px = px;
      r.py = py;

      // 尾迹：弹体尾巴用一段渐变线画实（只靠火星会在高速下连成虚线点），
      // 再撒少量火星给一点抖动，火光才不呆板。
      if (this.sparks.length < MAX_SPARKS * 0.6 && Math.random() < 0.4) {
        this._addSpark({
          x: r.x,
          y: r.y,
          vx: (px - r.x) * rand(1.5, 3) + rand(-8, 8),
          vy: (py - r.y) * rand(1.5, 3) + rand(4, 16),
          life: rand(0.08, 0.16),
          size: rand(0.35, 0.65),
          color: pick(r.palette),
          alpha: 0.6,
        });
      }

      if (k >= 1) {
        this._explode(r.x1, r.y1, r.type, r.palette, r.big);
        this.rockets.splice(i, 1);
      }
    }

    // 火星：空气阻力 + 重力
    const drag = Math.exp(-1.15 * dt);
    const gravity = this.unit * (this.elapsed > 1 ? 0.3 : 0.26);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      p.vx *= drag;
      p.vy = p.vy * drag + gravity * dt * p.heavy;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // 末段「噼啪」：从将熄的火星里再蹦出一点小火花，比整齐熄灭更真
      if (p.crackle && p.life < p.maxLife * 0.3 && Math.random() < 0.06 && this.sparks.length < MAX_SPARKS) {
        this._addSpark({
          x: p.x,
          y: p.y,
          vx: p.vx * 0.4 + rand(-50, 50),
          vy: p.vy * 0.4 + rand(-50, 20),
          life: rand(0.12, 0.26),
          size: rand(0.6, 1.0),
          color: p.color,
        });
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
  }

  _addSpark({ x, y, vx, vy, life, size, color, heavy = 1, alpha = 1 }) {
    this.sparks.push({
      x, y, vx, vy,
      life,
      maxLife: life,
      size,
      color,
      heavy,
      alpha,
      twinkle: Math.random() < 0.45,
      phase: rand(0, Math.PI * 2),
      crackle: Math.random() < 0.25,
    });
  }

  /** 火星取色：偏向饱和的两三个颜色，偶尔掺一颗浅色提亮 */
  _sparkColor(palette) {
    return Math.random() < 0.22 ? palette[0] : pick(palette.slice(1));
  }

  _explode(x, y, type, palette, big = false) {
    const small = this.w * this.h < 430000; // 手机上少发光，保帧率
    const base = type === 'willow' ? 42 : type === 'ring' ? 52 : 64;
    const n = Math.round(base * (small ? 0.75 : 1) * (big ? 1.35 : 1));
    const U = this.unit;
    const speed = U * (type === 'willow' ? 0.13 : type === 'ring' ? 0.2 : 0.24) * (big ? 1.15 : 1);

    for (let i = 0; i < n; i++) {
      let ang;
      let sp;
      if (type === 'ring') {
        // 环形：角度均匀、速度接近，但有轻微抖动 —— 否则是一圈机械的虚线
        ang = (i / n) * Math.PI * 2 + rand(-0.07, 0.07);
        sp = speed * rand(0.88, 1.12);
      } else {
        ang = rand(0, Math.PI * 2);
        sp = speed * Math.sqrt(Math.random()) * rand(0.75, 1.15);
      }
      this._addSpark({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp * (type === 'willow' ? 0.85 : 1),
        life: type === 'willow' ? rand(1.7, 2.5) : rand(0.95, 1.65),
        size: rand(1.25, 2.4) * (big ? 1.15 : 1),
        color: this._sparkColor(palette),
        heavy: type === 'willow' ? 1.5 : 1,
      });
    }

    // 中心几颗更亮更慢的火星，撑住「核心」的密度
    for (let i = 0; i < 7; i++) {
      const ang = rand(0, Math.PI * 2);
      const sp = speed * rand(0.05, 0.22);
      this._addSpark({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: rand(0.35, 0.7),
        size: rand(1.8, 2.8),
        color: '#ffffff',
      });
    }

    this.flashes.push({
      x,
      y,
      life: 0.2,
      maxLife: 0.2,
      // 泛光只包住爆炸核心，不做全屏白闪：结算卡上的文字不能被糊一下
      size: U * (big ? 0.36 : 0.26),
      color: palette[0],
    });
    // 冲击光环只给大会花，而且要淡：太实就成了一枚画上去的圆
    if (big) {
      this.rings.push({
        x,
        y,
        life: 0.32,
        maxLife: 0.32,
        maxR: U * 0.1,
        color: palette[2] || palette[0],
      });
    }
  }

  _draw(dt) {
    const ctx = this.ctx;
    if (!ctx) return;

    // 长曝光：淡出一薄层，让每一帧的光留在画布上形成尾迹
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-10 * dt)})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'lighter';

    // 爆炸中心泛光
    for (const f of this.flashes) {
      const k = 1 - f.life / f.maxLife;
      const a = (1 - k) * (1 - k) * 0.4;
      const s = f.size * (0.65 + k * 1.1);
      ctx.globalAlpha = a;
      ctx.drawImage(this._sprite(f.color), f.x - s / 2, f.y - s / 2, s, s);
    }

    // 冲击光环
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      const rad = 6 + r.maxR * (1 - Math.pow(1 - k, 2));
      ctx.strokeStyle = hexToRgba(r.color, 0.85);
      ctx.globalAlpha = (1 - k) * 0.45;
      ctx.lineWidth = Math.max(1, 2 * (1 - k) + 0.5);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      // 外侧再描一道更宽的柔光，边缘不会像硬笔画
      ctx.globalAlpha = (1 - k) * 0.1;
      ctx.lineWidth = Math.max(2, 5 * (1 - k));
      ctx.stroke();
    }

    // 上升中的弹体：一段渐变尾巴 + 一颗小亮头
    for (const r of this.rockets) {
      const dx = r.x - (r.px ?? r.x);
      const dy = r.y - (r.py ?? r.y);
      const len = Math.hypot(dx, dy) || 1;
      const tail = this.unit * 0.09;
      const tx = r.x - (dx / len) * tail;
      const ty = r.y - (dy / len) * tail;
      const grad = ctx.createLinearGradient(r.x, r.y, tx, ty);
      grad.addColorStop(0, 'rgba(255, 250, 224, 0.8)');
      grad.addColorStop(0.55, 'rgba(255, 236, 170, 0.28)');
      grad.addColorStop(1, 'rgba(255, 236, 170, 0)');
      ctx.globalAlpha = 1;
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      const s = this.unit * 0.007 + 2.2;
      ctx.globalAlpha = 0.7;
      ctx.drawImage(this._sprite('#fff8dc'), r.x - s, r.y - s, s * 2, s * 2);
    }

    // 火星
    for (const p of this.sparks) {
      const lifeK = p.life / p.maxLife;
      let a = Math.min(1, lifeK * 2.4) * p.alpha; // 只让最后一小段淡出，中段保持明亮
      if (p.twinkle) a *= 0.55 + 0.45 * Math.sin(p.phase + this.elapsed * 26);
      if (a <= 0.02) continue;
      ctx.globalAlpha = Math.min(1, a);
      const s = p.size * 4;
      ctx.drawImage(this._sprite(p.color), p.x - s / 2, p.y - s / 2, s, s);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

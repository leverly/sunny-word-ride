// 双人对战的左右分屏 HUD
//
// 每一侧只有一张很窄的题卡：模式标签 + 单词 + 答题计时条，外加进度和
// 本局计时。四块选项仍然画在各自的 3D 赛道上（两边世界互相独立），
// 所以这里不需要复制任何选项文本。

function clockText(sec) {
  const total = Math.max(0, Number(sec) || 0);
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  const d = Math.floor((total * 10) % 10);
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}

export class DuelUI {
  constructor() {
    this.sides = [0, 1].map((i) => this._collect(i));
    this.countdownOverlay = document.getElementById('countdown-overlay');
    this.countdownText = document.getElementById('countdown-text');
    this.ready = document.getElementById('duel-ready');
    // 冰环弹道的容器（跨两半屏，所以挂在 split 外层而不是某一侧）
    this.ringLayer = document.getElementById('duel-ring-layer');
    this._last = [0, 1].map(() => ({}));
  }

  _collect(side) {
    const root = document.getElementById(`duel-half-${side + 1}`);
    const q = (sel) => root?.querySelector(sel) || null;
    return {
      root,
      prog: q('.duel-prog'),
      clock: q('.duel-clock'),
      mode: q('.duel-mode'),
      word: q('.duel-word'),
      card: q('.duel-card'),
      timer: q('.duel-timer'),
      timerFill: q('.duel-timer i'),
      timerText: q('.duel-timer-text'),
      float: q('.duel-float'),
      done: q('.duel-done'),
      keys: q('.duel-keys'),
      // 冰冻光圈：充能格 + 被冻住时盖在本侧的冰霜层
      freeze: q('.duel-freeze'),
      pips: [...(root?.querySelectorAll('.duel-freeze-pips i') || [])],
      frost: q('.duel-frost'),
      frostText: q('.duel-frost-text'),
      item: q('.duel-item'),
      itemIcon: q('.duel-item .ic use'),
      itemName: q('.duel-item-name'),
      itemKey: q('.duel-item-key'),
    };
  }

  reset(count = 30) {
    this.sides.forEach((el, i) => {
      this._last[i] = {};
      if (el.prog) el.prog.textContent = `1 / ${count}`;
      if (el.clock) el.clock.textContent = '0:00.0';
      if (el.mode) el.mode.textContent = '看词识义';
      if (el.word) el.word.textContent = '';
      if (el.float) el.float.replaceChildren();
      if (el.timerFill) el.timerFill.style.width = '0%';
      if (el.timerText) el.timerText.textContent = '--';
      el.timer?.classList.add('idle');
      el.card?.classList.remove('awaiting', 'clearing', 'time-up');
      el.done?.classList.add('hidden');
      el.keys?.classList.remove('is-hidden');
      el.frost?.classList.remove('is-on');
      el.freeze?.classList.remove('is-full');
      el.item?.classList.add('hidden');
      el.item?.classList.remove('is-freeze', 'is-roadblock', 'is-bomb');
      el.pips?.forEach((p) => p.classList.remove('is-on'));
      el.root?.classList.remove('is-frozen', 'is-incoming');
    });
    this.hideReady();
    // 倒数是共享的一层遮罩：上一局在倒数里退出时它还开着，
    // 不清掉会盖在键位说明卡（z-index 更低）上面。
    this.countdownOverlay?.classList.add('hidden');
    // 飞行中的冰环也要清掉（重开时不能有上一局的光圈还在飞）
    this.ringLayer?.replaceChildren();
  }

  /**
   * 开局前的键位说明卡。
   *
   * 不主动抢焦点：空格 / 回车在 main.js 的全局键盘里已经处理，
   * 自动 focus 会让按钮一直挂着一圈焦点框，看起来像没渲染完。
   */
  showReady() {
    this.ready?.classList.remove('hidden');
  }

  hideReady() {
    this.ready?.classList.add('hidden');
  }

  /** 倒计时（共享一个覆盖层：3 / 2 / 1 / GO!） */
  showCountdown(text) {
    if (!this.countdownOverlay) return;
    if (!text) {
      this.countdownOverlay.classList.add('hidden');
      return;
    }
    this.countdownOverlay.classList.remove('hidden');
    if (this.countdownText) this.countdownText.textContent = text;
  }

  setSideReady(side) {
    const el = this.sides[side];
    el.keys?.classList.add('is-hidden');
  }

  setQuestion(side, q, num, total) {
    const el = this.sides[side];
    if (!el.root) return;
    if (el.mode) el.mode.textContent = q.modeTag || '看词识义';
    if (el.word) {
      const isListen = q.mode === 'listen_zh';
      // 听音题的题面是「听发音，选中文」这句说明，不能当单词显示 ——
      // 只留一个耳机图标（由 CSS ::before 画），和单人局同一套规则。
      el.word.textContent = isListen ? '' : (q.promptMain || '');
      el.word.classList.toggle('is-listen', isListen);
      this._fitWord(el.word);
    }
    if (el.prog) el.prog.textContent = `${num} / ${total}`;
    el.card?.classList.remove('prompt-in');
    void el.card?.offsetWidth;
    el.card?.classList.add('prompt-in');
    el.done?.classList.add('hidden');
  }

  /** 题面自适应字号：短词大、长短语最多两行，不截断 */
  _fitWord(el) {
    el.style.fontSize = '';
    if (!el.clientWidth) return;
    const max = 46;
    for (let size = max; size >= 15; size -= 1) {
      el.style.fontSize = `${size}px`;
      const lineH = parseFloat(getComputedStyle(el).lineHeight) || size * 1.06;
      if (el.scrollHeight <= lineH * 2 + 1) return;
    }
  }

  updateHud(side, hud) {
    const el = this.sides[side];
    const last = this._last[side];
    if (!el.root) return;

    const prog = `${hud.qNum} / ${hud.qTotal}`;
    if (last.prog !== prog && el.prog) {
      last.prog = prog;
      el.prog.textContent = prog;
    }

    const clock = clockText(hud.elapsedSec);
    if (last.clock !== clock && el.clock) {
      last.clock = clock;
      el.clock.textContent = clock;
    }

    const awaiting = hud.phase === 'await';
    // 只在「停在栏前」显示计时：驶来阶段时间条必须是空的，否则满格像已经过时。
    const tr = awaiting ? Math.round((hud.timeRatio ?? 1) * 100) : 0;
    if (last.tr !== tr && el.timerFill) {
      last.tr = tr;
      el.timerFill.style.width = `${tr}%`;
    }
    if (last.awaiting !== awaiting && el.timer) {
      last.awaiting = awaiting;
      el.timer.classList.toggle('idle', !awaiting);
      if (el.timerText) el.timerText.textContent = awaiting ? `${(hud.timeLeft ?? 0).toFixed(1)}s` : '--';
    }
    if (awaiting && last.tt !== Math.ceil(hud.timeLeft * 10) && el.timerText) {
      last.tt = Math.ceil(hud.timeLeft * 10);
      el.timerText.textContent = `${(hud.timeLeft ?? 0).toFixed(1)}s`;
    }

    const urgent = awaiting && (hud.timeLeft ?? 99) <= 3;
    if (last.urgent !== urgent) {
      last.urgent = urgent;
      el.card?.classList.toggle('time-up', urgent);
    }

    const clearing = hud.phase === 'clearing';
    if (last.clearing !== clearing) {
      last.clearing = clearing;
      el.card?.classList.toggle('clearing', clearing);
    }
  }

  setAnswerPhase(side, phase) {
    const el = this.sides[side];
    if (!el.card) return;
    const awaiting = phase === 'await';
    el.card.classList.toggle('awaiting', awaiting);
    el.card.classList.toggle('clearing', phase === 'clearing');
    el.timer?.classList.toggle('idle', !awaiting);
    if (!awaiting) {
      if (el.timerText) el.timerText.textContent = '--';
      if (el.timerFill) el.timerFill.style.width = '0%';
    }
  }

  showFloating(side, text, color = '#ffd166') {
    const host = this.sides[side]?.float;
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'duel-pop' + (String(text).length > 8 ? ' is-long' : '');
    el.style.color = color;
    el.textContent = text;
    host.appendChild(el);
    setTimeout(() => el.remove(), String(text).length > 8 ? 1500 : 1100);
  }

  showFeedback(side, fb) {
    if (!fb) return;
    const detail = fb.detail ? ` ${fb.detail}` : '';
    this.showFloating(side, `${fb.title}${detail}`, fb.correct ? '#2ec46a' : '#e11d48');
  }

  /**
   * 冲线提示：胜者那半屏盖「获胜！」、另一半盖「冻结」。
   *
   * 不再额外弹一条居中的「玩家 X 获胜」横幅：两半屏已经各自写清楚了，
   * 中间再加一条会正好压在题卡上，反而看不清谁赢了。
   */
  showWinner(side) {
    const el = this.sides[side];
    if (el?.done) {
      el.done.classList.remove('hidden');
      el.done.textContent = '获胜！';
    }
    const loser = this.sides[1 - side];
    if (loser?.done) {
      loser.done.classList.remove('hidden');
      loser.done.textContent = '冻结';
    }
    // 比赛结束：冰霜层和充能格都收掉，别压在结算画面上
    this.sides.forEach((s, i) => {
      s.frost?.classList.remove('is-on');
      s.root?.classList.remove('is-frozen', 'is-incoming');
      s.freeze?.classList.toggle('is-off', true);
      s.item?.classList.add('hidden');
    });
    this.ringLayer?.replaceChildren();
  }

  /** 显示当前可主动使用的 PK 道具。 */
  setItem(side, type) {
    const el = this.sides[side];
    if (!el?.item) return;
    const labels = { freeze: '冰冻', roadblock: '路障', bomb: '炸弹' };
    const icons = { freeze: 'ic-snow', roadblock: 'ic-roadblock', bomb: 'ic-bomb' };
    el.item.classList.remove('hidden', 'is-freeze', 'is-roadblock', 'is-bomb');
    el.item.classList.add(`is-${type}`);
    el.itemIcon?.setAttribute('href', `#${icons[type] || 'ic-snow'}`);
    if (el.itemName) el.itemName.textContent = labels[type] || '道具';
    if (el.itemKey) el.itemKey.textContent = side === 0 ? 'S' : '5';
  }

  clearItem(side) {
    const item = this.sides[side]?.item;
    item?.classList.add('hidden');
    item?.classList.remove('is-freeze', 'is-roadblock', 'is-bomb');
  }

  // ── 宠物冰冻光圈 ──

  /** 充能格：点亮 n / need 颗雪花；满格时整行发光，告诉玩家「下一发在路上」 */
  setFreezeCharge(side, n, need = 4) {
    const el = this.sides[side];
    if (!el) return;
    const filled = Math.max(0, Math.min(el.pips.length, n));
    el.pips.forEach((pip, i) => pip.classList.toggle('is-on', i < filled));
    el.freeze?.classList.toggle('is-full', filled >= need && need > 0);
    el.freeze?.classList.remove('is-off');
  }

  /**
   * 发射冰环：一枚雪花环从发射方那半屏飞向对面。
   *
   * 弹道走 DOM 而不是 3D：左右两侧各是一块独立的 WebGL 画布，
   * 3D 弹体没法跨过中线。这里用同样一段飞行时间（0.62s，见 duel.js），
   * 和引擎里的命中判定对齐 —— 视觉到哪儿，判定就到哪儿。
   *
   * @param {number} from 发射方（0/1）
   * @param {number} to   目标（0/1）
   */
  launchFreezeRing(from, to) {
    const layer = this.ringLayer;
    if (!layer) return;
    const ring = document.createElement('div');
    ring.className = 'duel-ring';
    // 左半屏飞向右半屏：从左 25% 到 75%；反过来则从 75% 到 25%
    ring.classList.add(from === 0 ? 'is-right' : 'is-left');
    ring.innerHTML = '<svg class="ic"><use href="#ic-snow"/></svg>';
    layer.appendChild(ring);
    // 与 FREEZE_FLIGHT 对齐（0.62s）；多留一点余量，避免动画还没播完就被摘掉。
    // 收尾不依赖命中回调：命中与否由 duel.js 判定，这里只管「飞完就清掉」。
    setTimeout(() => ring.remove(), 900);
    // 飞行途中给目标那侧一个「要来了」的预警边框
    this.sides[to]?.root?.classList.add('is-incoming');
    setTimeout(() => this.sides[to]?.root?.classList.remove('is-incoming'), 620);
  }

  /** 命中瞬间：目标那半屏闪一下冰蓝（真正的 2 秒冻结由引擎计时） */
  showFrozenHit(side) {
    const el = this.sides[side];
    if (!el?.frost) return;
    el.frost.classList.remove('is-on');
    // 强制重排，让连续两次命中都能重新播一遍入场动画
    void el.frost.offsetWidth;
    el.frost.classList.add('is-on');
  }

  /**
   * 被冻住时每帧更新倒计时数字。
   *
   * 冰霜层本身由 CSS 做（雾面 + 雪花），这里只负责「还剩几秒」这一行字，
   * 并且挡住点击 —— 冻住时点赛道也不该换道。
   */
  setFrozen(side, left, total) {
    const el = this.sides[side];
    if (!el?.frost) return;
    if (left > 0) {
      if (!el.frost.classList.contains('is-on')) el.frost.classList.add('is-on');
      el.root?.classList.add('is-frozen');
      // 只按 0.1s 粒度改字：每帧写 textContent 会逼浏览器每帧重排
      const tenths = Math.ceil(left * 10);
      if (el.frostText && this._last[side].frostTenths !== tenths) {
        this._last[side].frostTenths = tenths;
        el.frostText.textContent = `冻结 ${(tenths / 10).toFixed(1)}s`;
      }
    } else {
      if (el.frost.classList.contains('is-on')) el.frost.classList.remove('is-on');
      el.root?.classList.remove('is-frozen');
      this._last[side].frostTenths = 0;
    }
  }
}

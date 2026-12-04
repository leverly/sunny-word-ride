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
    };
  }

  reset(count = 15) {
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
    });
    this.hideReady();
    // 倒数是共享的一层遮罩：上一局在倒数里退出时它还开着，
    // 不清掉会盖在键位说明卡（z-index 更低）上面。
    this.countdownOverlay?.classList.add('hidden');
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
    this.showFloating(side, `${fb.title || ''}${detail}`, fb.correct ? '#2ec46a' : '#e11d48');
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
  }
}

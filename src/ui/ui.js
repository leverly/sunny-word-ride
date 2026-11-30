import { WORLDS } from '../data/worlds.js';
import { WORD_BANKS, ALL_WORDS } from '../data/wordbanks.js';

// 车道形状语言（色觉障碍友好：不能只靠颜色区分）
// 圆 = 友善，三角 = 方向，方 = 稳固，星 = 奖励
const LANE_MARKS = ['●', '▲', '■', '★'];

export class UIController {
  constructor({ store, sound, world3d, onStartWorld, onLanePick, onDash, onJump, onReplayAudio, onPause, onResume, onRestart, onQuitToMap }) {
    this.store = store;
    this.sound = sound;
    this.world3d = world3d;
    this.handlers = { onStartWorld, onLanePick, onDash, onJump, onReplayAudio, onPause, onResume, onRestart, onQuitToMap };

    this.screens = {
      home: document.getElementById('screen-home'),
      map: document.getElementById('screen-map'),
      hud: document.getElementById('screen-hud'),
      result: document.getElementById('screen-result'),
    };
    this.currentScreen = 'home';
    this.activeWorldBookTab = this.store.wordBankId;
    this.lastPlayedWorld = WORLDS[0];
    this.feedbackTimer = null;

    // ── DOM 缓存：updateHud 每帧调用，绝不能在帧循环里 querySelector ──
    this.el = this._cacheElements();

    this._bindEvents();
    this._applyAccessibility();
    this.refreshHome();
  }

  /** 一次性抓取所有高频访问节点，避免 HUD 每帧重排查询 */
  _cacheElements() {
    const byId = (id) => document.getElementById(id);
    const laneBtns = Array.from(document.querySelectorAll('#lane-controls .lane-btn'));
    return {
      hudProgress: byId('hud-progress'),
      hudStars: byId('hud-stars'),
      hudCombo: byId('hud-combo'),
      gateFill: byId('gate-dist-fill'),
      feverFill: byId('fever-fill'),
      feverBox: byId('fever-box'),
      speedLines: byId('speed-lines'),
      feedbackBanner: byId('feedback-banner'),
      feedbackEmoji: byId('feedback-emoji'),
      feedbackMark: byId('feedback-mark'),
      feedbackTitle: byId('feedback-title'),
      feedbackDetail: byId('feedback-detail'),
      promptCard: byId('prompt-card'),
      promptModeTag: byId('prompt-mode-tag'),
      promptVisual: byId('prompt-visual'),
      promptMain: byId('prompt-main'),
      promptSub: byId('prompt-sub'),
      laneLabels: [0, 1, 2, 3].map((i) => byId(`lane-label-${i}`)),
      laneBtns,
      countdownOverlay: byId('countdown-overlay'),
      countdownText: byId('countdown-text'),
      pauseOverlay: byId('pause-overlay'),
      resultStarsRow: byId('result-stars-row'),
      resultTitle: byId('result-title'),
      resCorrect: byId('res-correct'),
      resPoints: byId('res-points'),
      rmBox: byId('result-mistakes'),
      rmList: byId('rm-list'),
      rmCount: byId('rm-count'),
      btnDrill: byId('btn-drill-mistakes'),
      breakTip: byId('result-break-tip'),
    };
  }

  /** 无障碍与系统偏好：reduced-motion 同步到 <html> class */
  _applyAccessibility() {
    const sysReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const apply = () => {
      const reduce = this.store.reducedMotion || Boolean(sysReduce?.matches);
      document.documentElement.classList.toggle('reduce-motion', reduce);
    };
    apply();
    sysReduce?.addEventListener?.('change', apply);
    this._applyAccessibilityNow = apply;
  }

  showScreen(name) {
    this.currentScreen = name;
    Object.entries(this.screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });

    if (name === 'home') {
      this.world3d.setMode('home');
      this.refreshHome();
    } else if (name === 'map') {
      this.world3d.setMode('home');
      this.renderWorldMap();
    }
  }

  _bindEvents() {
    // Home buttons
    document.getElementById('btn-play').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.showScreen('map');
    });
    // 地图页：场景 + 词库都选好后，统一开始
    document.getElementById('btn-start-ride').addEventListener('click', () => {
      this.startSelectedRide();
    });

    // 设置面板（三路音量 + 动效偏好）
    document.getElementById('btn-settings').addEventListener('click', () => {
      this.sound.playClick();
      this.openSettings();
    });
    document.getElementById('btn-settings-close').addEventListener('click', () => {
      this.sound.playClick();
      document.getElementById('settings-overlay').classList.add('hidden');
    });
    // 对局中也能调音——不打断骑行，设置面板叠在暂停层之上
    document.getElementById('btn-pause-settings').addEventListener('click', () => {
      this.sound.playClick();
      this.openSettings();
    });
    this._bindVolumeSliders();

    // Back buttons
    document.getElementById('btn-map-back').addEventListener('click', () => {
      this.sound.playClick();
      this.showScreen('home');
    });

    // HUD controls
    document.getElementById('btn-pause').addEventListener('click', () => {
      this.sound.playClick();
      this.handlers.onPause();
      this.showPause();
    });
    document.getElementById('btn-replay-audio').addEventListener('click', () => {
      this.handlers.onReplayAudio();
    });
    document.getElementById('btn-jump').addEventListener('click', () => {
      this.handlers.onJump();
    });
    document.getElementById('btn-dash').addEventListener('click', () => {
      this.handlers.onDash();
    });
    this.el.laneBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handlers.onLanePick(Number(btn.dataset.lane));
      });
    });

    // Pause overlay
    document.getElementById('btn-resume').addEventListener('click', () => {
      this.sound.playClick();
      this.el.pauseOverlay.classList.add('hidden');
      this.handlers.onResume();
    });
    document.getElementById('btn-restart').addEventListener('click', () => {
      this.sound.playClick();
      this.el.pauseOverlay.classList.add('hidden');
      this.handlers.onRestart();
    });
    document.getElementById('btn-quit-map').addEventListener('click', () => {
      this.sound.playClick();
      this.el.pauseOverlay.classList.add('hidden');
      this.handlers.onQuitToMap();
      this.showScreen('map');
    });

    // Result screen buttons
    document.getElementById('btn-replay-world').addEventListener('click', () => {
      this.sound.playClick();
      this.handlers.onStartWorld(this.lastPlayedWorld);
    });
    document.getElementById('btn-next-world').addEventListener('click', () => {
      this.sound.playClick();
      const idx = WORLDS.findIndex((w) => w.id === this.lastPlayedWorld.id);
      const next = WORLDS[(idx + 1) % WORLDS.length];
      this.handlers.onStartWorld(next);
    });

    // 错题专练：只跑错题本里的词
    this.el.btnDrill.addEventListener('click', () => {
      this.sound.playClick();
      this.handlers.onStartWorld(this.lastPlayedWorld, { drillMistakes: true });
    });
  }

  _bindVolumeSliders() {
    ['voice', 'sfx', 'bgm'].forEach((ch) => {
      const input = document.getElementById(`vol-${ch}`);
      const out = document.getElementById(`vol-${ch}-out`);
      if (!input) return;
      const initial = Math.round((this.store.volumes[ch] ?? 1) * 100);
      input.value = String(initial);
      if (out) out.textContent = String(initial);
      input.addEventListener('input', () => {
        const v = Number(input.value) / 100;
        this.store.setVolume(ch, v);
        this.sound.setVolume(ch, v);
        if (out) out.textContent = input.value;
        // 调音时给一次试听反馈（拖拽中不要连发）
        if (ch === 'sfx') {
          clearTimeout(this._sfxPreviewTimer);
          this._sfxPreviewTimer = setTimeout(() => this.sound.playClick(), 120);
        }
        if (ch === 'bgm' && v > 0 && this.currentScreen === 'hud') {
          this.sound.startBgm(false);
        }
      });
    });

    const motion = document.getElementById('toggle-motion');
    if (motion) {
      motion.checked = this.store.reducedMotion;
      motion.addEventListener('change', () => {
        this.store.setReducedMotion(motion.checked);
        this._applyAccessibilityNow?.();
      });
    }
  }

  openSettings() {
    document.getElementById('settings-overlay').classList.remove('hidden');
  }

  /** 打开暂停弹窗，并把本局实时数据填进去 */
  showPause() {
    const ov = this.el.pauseOverlay;
    if (!ov) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('pause-progress', this.el.hudProgress?.textContent || '');
    set('pause-stars', this.el.hudStars?.textContent || '0');
    set('pause-combo', this.el.hudCombo?.textContent || '0');
    ov.classList.remove('hidden');
  }

  refreshHome() {
    document.getElementById('home-total').textContent = String(ALL_WORDS.length);
    // 三项正向指标：数字滚动 + 变化脉冲
    this.animateStat('home-stars', this.store.stars, 'star-bank');
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
    this.refreshMistakePill();
    this.renderBankPills();
  }

  /**
   * 数字从旧值滚动到新值，同时给所在徽章加一次脉冲高亮。
   * 只在数值真的变化时播动画，首次渲染直接落值。
   */
  animateStat(elId, nextValue, pillClass, opts = {}) {
    const el = document.getElementById(elId);
    if (!el) return;
    const next = Number(nextValue) || 0;
    const prevRaw = el.dataset.val;
    const prev = prevRaw === undefined ? null : Number(prevRaw);
    el.dataset.val = String(next);

    // 首次渲染 / 数值没变：直接显示，不动画
    if (prev === null || prev === next) {
      el.textContent = String(next);
      return;
    }

    const diff = next - prev;
    // 数字滚动
    this._countTo(el, prev, next, opts.duration ?? 620);

    // 徽章脉冲：
    //   inverted=true 的指标（错题数）方向相反——减少才是好事
    const inverted = Boolean(opts.inverted);
    const isGood = inverted ? diff < 0 : diff > 0;
    const isBad = inverted ? diff > 0 : diff < 0;
    const pill = el.closest('.pill-badge') || (pillClass ? document.querySelector('.' + pillClass) : null);
    if (!pill) return;

    let cls = null;
    if (isGood) {
      // 好变化：金色上弹（错题变少时用绿色，语义更贴切）
      cls = inverted ? 'bump-good' : 'bump-up';
    } else if (isBad) {
      cls = 'bump-down'; // 坏变化：轻微收缩，不做庆祝
    }
    if (!cls) return;

    pill.classList.remove('bump-up', 'bump-down', 'bump-good');
    void pill.offsetWidth; // 强制重排，让动画可重复触发
    pill.classList.add(cls);
    clearTimeout(pill._bumpTimer);
    pill._bumpTimer = setTimeout(() => pill.classList.remove(cls), 900);
  }

  /** 内部：整数滚动动画 */
  _countTo(el, from, to, duration) {
    cancelAnimationFrame(el._raf);
    const start = performance.now();
    const delta = to - from;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutCubic：先快后慢，末尾稳稳落定
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(from + delta * eased));
      if (t < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  // 错题本数量：只统计当前词库里的错题，答对 2 次自动移出
  refreshMistakePill() {
    const n = this.store.getMistakeCount(this.store.wordBankId);
    const pill = document.getElementById('home-mistake-pill');
    // 错题减少是好事：数字滚动 + 绿色「变少」脉冲
    this.animateStat('home-mistakes', n, 'mistake-bank', { inverted: true });
    if (pill) pill.classList.toggle('has-mistakes', n > 0);
  }

  // 首页词库快捷切换
  renderBankPills() {
    const container = document.getElementById('home-bank-pills');
    if (!container) return;
    container.innerHTML = '';
    WORD_BANKS.forEach((b) => {
      const btn = document.createElement('button');
      const active = b.id === this.store.wordBankId;
      btn.className = `bank-pill ${active ? 'active' : ''}`;
      btn.style.setProperty('--bank-accent', b.accent);
      btn.setAttribute('aria-pressed', String(active));
      btn.innerHTML = `<span class="bank-pill-badge">${b.badge}</span><span>${b.name}</span><small>${b.words.length}</small>`;
      btn.addEventListener('click', () => {
        if (b.id === this.store.wordBankId) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setWordBank(b.id);
        this.activeWorldBookTab = b.id;
        this.renderBankPills();
        this.refreshHomeStatsOnly();
        this.refreshMistakePill();
      });
      container.appendChild(btn);
    });
  }

  refreshHomeStatsOnly() {
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
  }

  renderWorldMap() {
    document.getElementById('map-stars').textContent = String(this.store.stars);
    this.renderWorldPicker();
  }

  // 维度一：3D 场景（只换皮肤，与题目无关）
  renderWorldPicker() {
    const grid = document.getElementById('world-grid');
    grid.innerHTML = '';
    const selectedId = this.store.worldId;

    WORLDS.forEach((w) => {
      const best = this.store.getWorldBestStars(w.id);
      const starsStr = '⭐'.repeat(best) + '☆'.repeat(3 - best);
      const selected = w.id === selectedId;
      const card = document.createElement('div');
      card.className = `world-card ${selected ? 'selected' : ''}`;
      card.style.background = w.cardBg;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-pressed', String(selected));
      card.innerHTML = `
        <div class="world-card-top">
          <span class="world-emoji">${w.badge}</span>
          <span class="world-stars" aria-label="${best} of 3 stars">${starsStr}</span>
        </div>
        <div class="world-name">${w.name}</div>
        <div class="world-picked">${selected ? '✔ Selected' : 'Tap to pick'}</div>
      `;
      const pick = () => {
        if (this.store.worldId === w.id) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setWorldId(w.id);
        this.renderWorldPicker();
      };
      card.addEventListener('click', pick);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
      });
      grid.appendChild(card);
    });
  }

  startSelectedRide(opts) {
    const w = WORLDS.find((x) => x.id === this.store.worldId) || WORLDS[0];
    this.sound.unlock();
    this.sound.playClick();
    this.lastPlayedWorld = w;
    this.handlers.onStartWorld(w, opts);
  }

  showCountdown(text) {
    const ov = this.el.countdownOverlay;
    if (!text) {
      ov.classList.add('hidden');
      return;
    }
    ov.classList.remove('hidden');
    this.el.countdownText.textContent = text;
  }

  setQuestion(q, num, total, isBoss = false) {
    const card = this.el.promptCard;
    card.classList.remove('boss');
    if (isBoss) card.classList.add('boss');

    this.el.hudProgress.textContent = `${num} / ${total}`;
    this.el.promptModeTag.textContent = isBoss ? '🏆 FINAL GATE' : q.modeTag;
    this.el.promptVisual.textContent = q.promptVisual;
    this.el.promptMain.textContent = q.promptMain;
    this.el.promptSub.textContent = isBoss ? 'Correct opens the chest +12⭐' : q.promptSub;

    q.options.forEach((opt, i) => {
      const lbl = this.el.laneLabels[i];
      if (lbl) lbl.textContent = opt.label;
    });

    // 题卡入场：旧内容退场不遮挡新题预读
    card.classList.remove('prompt-in');
    void card.offsetWidth;
    card.classList.add('prompt-in');
  }

  showRideTip() {
    const tip = document.getElementById('ride-tip');
    if (!tip) return;
    tip.classList.remove('hidden');
    clearTimeout(this.rideTipTimer);
    this.rideTipTimer = setTimeout(() => tip.classList.add('hidden'), 5000);
  }

  updateHud(hud) {
    // 进度只在题号变化时写 DOM（每帧写会打断滚动动画、也浪费排版）
    const progText = `${hud.qNum} / ${hud.qTotal}`;
    if (this._lastProg !== progText) {
      this._lastProg = progText;
      this.el.hudProgress.textContent = progText;
    }

    // 星星 / 连击：只在数值增加时闪一下，避免每帧重播动画
    this._pulseOnIncrease(this.el.hudStars, hud.stars, { duration: 420, showDelta: true });
    this._pulseOnIncrease(this.el.hudCombo, hud.combo, { duration: 200 });

    const gp = Math.round(hud.gateProgress * 100);
    if (this._lastGate !== gp) {
      this._lastGate = gp;
      this.el.gateFill.style.width = `${gp}%`;
    }

    const fr = Math.round(hud.feverRatio * 100);
    if (this._lastFever !== fr) {
      this._lastFever = fr;
      this.el.feverFill.style.width = `${fr}%`;
    }
    if (this._lastFeverActive !== hud.fever) {
      this._lastFeverActive = hud.fever;
      this.el.feverBox.classList.toggle('active', hud.fever);
    }

    if (this._lastBoosted !== hud.boosted) {
      this._lastBoosted = hud.boosted;
      this.el.speedLines.classList.toggle('active', Boolean(hud.boosted));
    }

    this.highlightLaneBtn(hud.lane);
  }

  /**
   * HUD 数字（星星 / 连击）更新：值上升时滚动上涨 + 徽章脉冲。
   *
   * 注意：updateHud 每帧都会调用，所以「值没变」时必须完全不动 textContent，
   * 否则每帧重写会把滚动动画打断（看起来就是直接跳）。
   */
  _pulseOnIncrease(el, value, opts = {}) {
    if (!el) return;
    const next = Number(value) || 0;
    const prevRaw = el.dataset.val;
    const prev = prevRaw === undefined ? null : Number(prevRaw);

    // 首次渲染：直接落值
    if (prev === null) {
      el.dataset.val = String(next);
      el.textContent = String(next);
      return;
    }

    // 值没变：不做任何事（保住正在跑的滚动动画）
    if (next === prev) return;

    el.dataset.val = String(next);

    // 下降（新一局重置）：立即落值，不滚动
    if (next < prev) {
      cancelAnimationFrame(el._rollRaf);
      el.textContent = String(next);
      return;
    }

    // 上升：滚动
    if (opts.roll !== false) {
      this._rollNumber(el, prev, next, opts.duration ?? 300);
    } else {
      el.textContent = String(next);
    }

    // 气泡上冒一个「+N」，让加分动作看得见
    if (opts.showDelta) {
      this._popDelta(el, next - prev);
    }

    // 徽章脉冲
    if (opts.pulse === false) return;
    const chip = el.closest('.hud-chip');
    if (!chip) return;
    chip.classList.remove('chip-pop');
    void chip.offsetWidth;
    chip.classList.add('chip-pop');
    clearTimeout(chip._popTimer);
    chip._popTimer = setTimeout(() => chip.classList.remove('chip-pop'), 620);
  }

  /** 在数值气泡上方冒一个「+N」，向上飘并淡出 */
  _popDelta(el, delta) {
    const host = el.closest('.hud-chip');
    if (!host || delta <= 0) return;
    const tag = document.createElement('span');
    tag.className = 'hud-delta';
    tag.textContent = `+${delta}`;
    host.appendChild(tag);
    setTimeout(() => tag.remove(), 1100);
  }

  /** 整数从 from 滚到 to（easeOutCubic）*/
  _rollNumber(el, from, to, duration) {
    cancelAnimationFrame(el._rollRaf);
    const t0 = performance.now();
    const delta = to - from;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(from + delta * eased));
      if (t < 1) {
        el._rollRaf = requestAnimationFrame(step);
      } else {
        el.textContent = String(to);
      }
    };
    el._rollRaf = requestAnimationFrame(step);
  }

  highlightLaneBtn(laneIdx) {
    if (this._lastLane === laneIdx) return;
    this._lastLane = laneIdx;
    this.el.laneBtns.forEach((btn) => {
      const on = Number(btn.dataset.lane) === laneIdx;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  showFeedback({ correct, emoji, title, detail }) {
    const banner = this.el.feedbackBanner;
    banner.classList.remove('hidden', 'wrong', 'right');
    banner.classList.add(correct ? 'right' : 'wrong');
    // 色觉障碍友好：保留有魅力的庆祝表情（Appeal），同时叠加 ✓/✗ 符号，
    // 使「对/错」在灰度或色盲下依然可辨——不依赖颜色单一通道。
    this.el.feedbackEmoji.textContent = emoji || (correct ? '🎉' : '💡');
    this.el.feedbackMark.textContent = correct ? '✓' : '✗';
    this.el.feedbackMark.className = `feedback-mark ${correct ? 'ok' : 'no'}`;
    this.el.feedbackTitle.textContent = title;
    this.el.feedbackDetail.textContent = detail;

    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, correct ? 1400 : 2100);
  }

  showFloatingText(text, color = '#ffd166') {
    const fx = document.getElementById('fx-layer');
    const el = document.createElement('div');
    el.className = 'float-pop';
    el.style.color = color;
    el.textContent = text;
    fx.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  showResult(res) {
    this.lastPlayedWorld = res.worldCfg;

    this.el.resultTitle.textContent =
      res.ratingStars === 3 ? 'Perfect Ride!' : res.ratingStars === 2 ? 'Great Job!' : 'Ride Complete!';

    this.renderMistakes(res.history || []);

    this.showScreen('result');
    this.playResultAnimations(res);
  }

  /**
   * 结算错题闭环：列出本局答错的词，可即时听读。
   *
   * 必须按词 id 去重：同一个词可能因「当场救赎」在本局出现两次
   * （原题 + 3 题后重现），直接罗列会让孩子看到两行一样的词，
   * 误以为程序出错。
   */
  renderMistakes(history) {
    const seen = new Map();
    for (const h of history) {
      if (h.correct) continue;
      const id = h.wordItem.id;
      // 保留最近一次（更能反映当前掌握状态）
      seen.set(id, h);
    }
    const wrong = [...seen.values()];

    const box = this.el.rmBox;
    const btn = this.el.btnDrill;

    box.classList.toggle('hidden', wrong.length === 0);
    btn.classList.toggle('hidden', wrong.length === 0);
    if (!wrong.length) return;

    this.el.rmCount.textContent = String(wrong.length);
    this.el.rmList.innerHTML = '';
    // 最多展示 6 条，超出折叠为「还有 N 个」，避免结算卡过长
    wrong.slice(0, 6).forEach((h) => {
      const li = document.createElement('li');
      li.className = 'rm-item';
      const w = h.wordItem;
      const picked = h.picked && h.picked !== w.word && h.picked !== w.zh ? h.picked : '';
      li.innerHTML = `
        <button class="rm-say" aria-label="Play ${w.word}">🔊</button>
        <span class="rm-word">${w.word}</span>
        <span class="rm-ph">${w.ph ? `/${w.ph}/` : ''}</span>
        <span class="rm-zh">${w.zh}${picked ? ` <em class="rm-picked">≠ ${picked}</em>` : ''}</span>
      `;
      li.querySelector('.rm-say').addEventListener('click', (e) => {
        e.stopPropagation();
        this.sound.speak(w.word, w.audio);
      });
      this.el.rmList.appendChild(li);
    });
    if (wrong.length > 6) {
      const li = document.createElement('li');
      li.className = 'rm-more';
      li.textContent = `+${wrong.length - 6} more`;
      this.el.rmList.appendChild(li);
    }
  }

  /** 护眼节律提示：局间结算页温和提醒，不粗暴中断对局 */
  showBreakTip() {
    this.el.breakTip.classList.remove('hidden');
  }

  hideBreakTip() {
    this.el.breakTip.classList.add('hidden');
  }

  /** 结算页：星星逐颗弹出 + 一行摘要数字滚动 */
  playResultAnimations(res) {
    const card = document.querySelector('.result-card');
    if (card) {
      card.classList.remove('result-in');
      void card.offsetWidth;
      card.classList.add('result-in');
    }

    // 星星逐颗弹出
    const row = this.el.resultStarsRow;
    if (row) {
      row.innerHTML = '';
      for (let i = 0; i < 3; i++) {
        const sp = document.createElement('span');
        sp.className = 'rstar' + (i < res.ratingStars ? ' earned' : '');
        sp.style.setProperty('--i', String(i));
        sp.textContent = i < res.ratingStars ? '⭐' : '☆';
        row.appendChild(sp);
      }
    }

    // 摘要行：正确数 / 总题数
    const correctEl = this.el.resCorrect;
    if (correctEl) {
      const total = res.totalQuestions;
      const to = res.correctCount;
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / 800);
        const eased = 1 - Math.pow(1 - t, 3);
        correctEl.textContent = `${Math.round(to * eased)} / ${total}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    // 摘要行：收获星星
    const pointsEl = this.el.resPoints;
    if (pointsEl) {
      const target = res.totalStars;
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / 900);
        const eased = 1 - Math.pow(1 - t, 3);
        pointsEl.textContent = `+${Math.round(target * eased)} ⭐`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }
}

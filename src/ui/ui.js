import { WORLDS } from '../data/worlds.js';
import { WORD_BANKS, ALL_WORDS } from '../data/wordbanks.js';
import { POWERUP_META } from '../world/entities.js';

export class UIController {
  constructor({ store, sound, world3d, onStartWorld, onLanePick, onDash, onJump, onUseItem, onReplayAudio, onPause, onResume, onRestart, onQuitToMap }) {
    this.store = store;
    this.sound = sound;
    this.world3d = world3d;
    this.handlers = { onStartWorld, onLanePick, onDash, onJump, onUseItem, onReplayAudio, onPause, onResume, onRestart, onQuitToMap };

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

    this._bindEvents();
    this.refreshHome();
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

    const soundBtn = document.getElementById('btn-sound-home');
    soundBtn.addEventListener('click', () => {
      const next = !this.store.soundOn;
      this.store.setSoundOn(next);
      this.sound.setEnabled(next);
      soundBtn.textContent = next ? '🔊' : '🔇';
      if (next) this.sound.playClick();
    });
    soundBtn.textContent = this.store.soundOn ? '🔊' : '🔇';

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
    document.getElementById('btn-use-item').addEventListener('click', () => {
      this.handlers.onUseItem();
    });
    document.querySelectorAll('#lane-controls .lane-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handlers.onLanePick(Number(btn.dataset.lane));
      });
    });

    // Pause overlay
    document.getElementById('btn-resume').addEventListener('click', () => {
      this.sound.playClick();
      document.getElementById('pause-overlay').classList.add('hidden');
      this.handlers.onResume();
    });
    document.getElementById('btn-restart').addEventListener('click', () => {
      this.sound.playClick();
      document.getElementById('pause-overlay').classList.add('hidden');
      this.handlers.onRestart();
    });
    document.getElementById('btn-quit-map').addEventListener('click', () => {
      this.sound.playClick();
      document.getElementById('pause-overlay').classList.add('hidden');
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
    document.getElementById('btn-result-map').addEventListener('click', () => {
      this.sound.playClick();
      this.showScreen('map');
    });
  }

  /** 打开暂停弹窗，并把本局实时数据填进去 */
  showPause() {
    const ov = document.getElementById('pause-overlay');
    if (!ov) return;
    // HUD 上已有最新数值，直接复用
    const prog = document.getElementById('hud-progress')?.textContent || '';
    const stars = document.getElementById('hud-stars')?.textContent || '0';
    const combo = document.getElementById('hud-combo')?.textContent || '0';
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('pause-progress', prog);
    set('pause-stars', stars);
    set('pause-combo', combo);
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
      card.innerHTML = `
        <div class="world-card-top">
          <span class="world-emoji">${w.badge}</span>
          <span class="world-stars">${starsStr}</span>
        </div>
        <div class="world-name">${w.name}</div>
        <div class="world-picked">${selected ? '✔ Selected' : 'Tap to pick'}</div>
      `;
      card.addEventListener('click', () => {
        if (this.store.worldId === w.id) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setWorldId(w.id);
        this.renderWorldPicker();
      });
      grid.appendChild(card);
    });
  }

  startSelectedRide() {
    const w = WORLDS.find((x) => x.id === this.store.worldId) || WORLDS[0];
    this.sound.unlock();
    this.sound.playClick();
    this.lastPlayedWorld = w;
    this.handlers.onStartWorld(w);
  }

  showCountdown(text) {
    const ov = document.getElementById('countdown-overlay');
    const el = document.getElementById('countdown-text');
    if (!text) {
      ov.classList.add('hidden');
      return;
    }
    ov.classList.remove('hidden');
    el.textContent = text;
  }

  setQuestion(q, num, total, isBoss = false) {
    const card = document.getElementById('prompt-card');
    card.classList.remove('boss', 'balloon');
    if (isBoss) card.classList.add('boss');

    document.getElementById('hud-progress').textContent = `${num} / ${total}`;
    document.getElementById('prompt-mode-tag').textContent = isBoss ? '🏆 FINAL GATE' : q.modeTag;
    document.getElementById('prompt-visual').textContent = q.promptVisual;
    document.getElementById('prompt-main').textContent = q.promptMain;
    document.getElementById('prompt-sub').textContent = isBoss ? 'Correct opens the chest +12⭐' : q.promptSub;

    q.options.forEach((opt, i) => {
      const lbl = document.getElementById(`lane-label-${i}`);
      if (lbl) {
        lbl.textContent = opt.label;
      }
    });
  }

  showRideTip() {
    const tip = document.getElementById('ride-tip');
    if (!tip) return;
    tip.classList.remove('hidden');
    clearTimeout(this.rideTipTimer);
    this.rideTipTimer = setTimeout(() => tip.classList.add('hidden'), 5000);
  }

  updateBalloonDash(dash) {
    const card = document.getElementById('prompt-card');
    card.classList.remove('boss');
    card.classList.add('balloon');

    document.getElementById('prompt-mode-tag').textContent = '🎈 SPELL DASH';
    document.getElementById('prompt-visual').textContent = '🎈';
    const hits = dash.hits || [];
    const cur = dash.currentWave ?? dash.matchedCount ?? 0;
    const slotsHtml = dash.letters
      .map((ch, i) => {
        const h = hits[i];
        const cls = h === 'hit' ? 'done' : h === 'miss' ? 'miss' : i === cur ? 'next' : '';
        const text = (h === 'hit' || h === 'miss' || i === cur) ? ch.toUpperCase() : '?';
        return `<span class="spell-slot ${cls}">${text}</span>`;
      })
      .join('');
    document.getElementById('prompt-main').innerHTML = `<div class="spell-slots">${slotsHtml}</div>`;
    document.getElementById('prompt-sub').textContent = `${dash.wordItem.zh} · Pop the glowing letters!`;

    ['1', '2', '3', '4'].forEach((t, i) => {
      const lbl = document.getElementById(`lane-label-${i}`);
      if (lbl) lbl.textContent = t;
    });
  }

  updateHud(hud) {
    document.getElementById('hud-progress').textContent = `${hud.qNum} / ${hud.qTotal}`;
    // 星星 / 连击：只在数值增加时闪一下，避免每帧重播动画
    this._pulseOnIncrease('hud-stars', hud.stars, 'hud-chip star-chip');
    this._pulseOnIncrease('hud-combo', hud.combo, 'hud-chip combo-chip');
    document.getElementById('gate-dist-fill').style.width = `${Math.round(hud.gateProgress * 100)}%`;

    const feverFill = document.getElementById('fever-fill');
    feverFill.style.width = `${Math.round(hud.feverRatio * 100)}%`;
    document.getElementById('fever-box').classList.toggle('active', hud.fever);

    const speedLines = document.getElementById('speed-lines');
    if (speedLines) speedLines.classList.toggle('active', Boolean(hud.boosted));

    // Active buffs pills
    const buffsEl = document.getElementById('buffs-row');
    if (buffsEl) {
      let html = '';
      if (hud.hasShield) html += `<span class="buff-pill shield">🛡️ Shield</span>`;
      if (buffsEl.dataset.prev !== html) {
        buffsEl.dataset.prev = html;
        buffsEl.innerHTML = html;
      }
    }

    // Active item button
    const itemBtn = document.getElementById('btn-use-item');
    if (itemBtn) {
      if (hud.heldItem && POWERUP_META[hud.heldItem]) {
        const meta = POWERUP_META[hud.heldItem];
        itemBtn.classList.remove('hidden');
        document.getElementById('item-btn-icon').textContent = meta.icon;
        document.getElementById('item-btn-label').textContent = `${meta.id === 'wand' ? 'CLEAR' : 'BOOST'} E`;
      } else {
        itemBtn.classList.add('hidden');
      }
    }

    this.highlightLaneBtn(hud.lane);
  }

  /** HUD 数字：值增加时给所在 chip 加一次脉冲 */
  _pulseOnIncrease(elId, value, chipSelector) {
    const el = document.getElementById(elId);
    if (!el) return;
    const prev = el.dataset.val === undefined ? null : Number(el.dataset.val);
    const next = Number(value) || 0;
    el.dataset.val = String(next);
    el.textContent = String(next);
    if (prev === null || next <= prev) return;
    const chip = el.closest('.hud-chip');
    if (!chip) return;
    chip.classList.remove('chip-pop');
    void chip.offsetWidth;
    chip.classList.add('chip-pop');
    clearTimeout(chip._popTimer);
    chip._popTimer = setTimeout(() => chip.classList.remove('chip-pop'), 620);
  }

  highlightLaneBtn(laneIdx) {
    document.querySelectorAll('#lane-controls .lane-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.lane) === laneIdx);
    });
  }

  showFeedback({ correct, emoji, title, detail }) {
    const banner = document.getElementById('feedback-banner');
    banner.classList.remove('hidden', 'wrong');
    if (!correct) banner.classList.add('wrong');
    document.getElementById('feedback-emoji').textContent = emoji;
    document.getElementById('feedback-title').textContent = title;
    document.getElementById('feedback-detail').textContent = detail;

    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, correct ? 1150 : 1850);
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
    document.getElementById('result-stars-row').textContent =
      '⭐'.repeat(res.ratingStars) + '☆'.repeat(3 - res.ratingStars);
    document.getElementById('result-title').textContent =
      res.ratingStars === 3 ? '🏆 Perfect Ride!' : res.ratingStars === 2 ? '🎉 Great Job!' : '💪 Ride Complete!';
    document.getElementById('result-subtitle').textContent =
      `${res.worldCfg.badge} ${res.worldCfg.name} · Cleared`;

    const chips = document.getElementById('result-word-chips');
    chips.innerHTML = '';
    res.history.forEach((h) => {
      const btn = document.createElement('button');
      btn.className = `review-chip ${h.correct ? 'ok' : 'miss'}`;
      btn.innerHTML = `<b>${h.wordItem.word}</b> <span>${h.wordItem.zh}</span> <span>🔊</span>`;
      btn.addEventListener('click', () => this.sound.speak(h.wordItem.word, h.wordItem.audio));
      chips.appendChild(btn);
    });

    this.showScreen('result');
    this.playResultAnimations(res);
  }

  /** 结算页：星星逐个弹出、数字滚动、统计卡依次入场 */
  playResultAnimations(res) {
    const card = document.querySelector('.result-card');
    if (card) {
      card.classList.remove('result-in');
      void card.offsetWidth;
      card.classList.add('result-in');
    }

    // 星星逐颗弹出
    const row = document.getElementById('result-stars-row');
    if (row) {
      row.innerHTML = '';
      for (let i = 0; i < 3; i++) {
        const sp = document.createElement('span');
        sp.className = 'rstar';
        sp.style.setProperty('--i', String(i));
        sp.textContent = i < res.ratingStars ? '⭐' : '☆';
        if (i < res.ratingStars) sp.classList.add('earned');
        row.appendChild(sp);
      }
    }

    // 数字滚动：答对数（x / total 形式）、收获星星、最高连击
    const correctEl = document.getElementById('res-correct');
    if (correctEl) {
      const total = res.totalQuestions;
      const start = performance.now();
      const dur = 900;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        correctEl.textContent = `${Math.round(res.correctCount * eased)} / ${total}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    const starsEl = document.getElementById('res-stars');
    if (starsEl) {
      const target = res.totalStars;
      const start = performance.now();
      const dur = 1100;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        starsEl.textContent = `+${Math.round(target * eased)}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    const comboEl = document.getElementById('res-combo');
    if (comboEl) {
      const target = res.maxCombo;
      const start = performance.now();
      const dur = 900;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        comboEl.textContent = String(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }
}

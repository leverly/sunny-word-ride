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
    document.getElementById('home-stars').textContent = String(this.store.stars);
    document.getElementById('home-mastered').textContent = String(this.store.getMasteredCount());
    document.getElementById('home-total').textContent = String(ALL_WORDS.length);
    this.refreshMistakePill();
    this.renderBankPills();
  }

  // 错题本数量：只统计当前词库里的错题，答对 2 次自动移出
  refreshMistakePill() {
    const n = this.store.getMistakeCount(this.store.wordBankId);
    const el = document.getElementById('home-mistakes');
    const pill = document.getElementById('home-mistake-pill');
    if (el) el.textContent = String(n);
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
    document.getElementById('home-mastered').textContent = String(this.store.getMasteredCount());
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
        <div class="world-picked">${selected ? '✔ 已选择' : '点击选择'}</div>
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
    document.getElementById('prompt-mode-tag').textContent = isBoss ? '🏆 黄金宝箱终极门' : q.modeTag;
    document.getElementById('prompt-visual').textContent = q.promptVisual;
    document.getElementById('prompt-main').textContent = q.promptMain;
    document.getElementById('prompt-sub').textContent = isBoss ? '答对开启黄金宝箱 +12⭐！' : q.promptSub;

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

    document.getElementById('prompt-mode-tag').textContent = '🎈 拼词气球冲刺';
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
    document.getElementById('prompt-sub').textContent = `${dash.wordItem.zh} · 撞破黄色高亮字母气球！`;

    ['1道', '2道', '3道', '4道'].forEach((t, i) => {
      const lbl = document.getElementById(`lane-label-${i}`);
      if (lbl) lbl.textContent = t;
    });
  }

  updateHud(hud) {
    document.getElementById('hud-progress').textContent = `${hud.qNum} / ${hud.qTotal}`;
    document.getElementById('hud-stars').textContent = String(hud.stars);
    document.getElementById('hud-combo').textContent = String(hud.combo);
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
      if (hud.hasShield) html += `<span class="buff-pill shield">🛡️ 护盾</span>`;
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
        document.getElementById('item-btn-label').textContent = `${meta.id === 'wand' ? '消除' : '火箭'} E`;
      } else {
        itemBtn.classList.add('hidden');
      }
    }

    this.highlightLaneBtn(hud.lane);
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
      res.ratingStars === 3 ? '🏆 超级骑行小冠军！' : res.ratingStars === 2 ? '🎉 表现太棒啦！' : '💪 勇敢完成冒险！';
    document.getElementById('result-subtitle').textContent =
      `${res.worldCfg.badge} ${res.worldCfg.name} · 通关成功`;

    document.getElementById('res-correct').textContent = `${res.correctCount} / ${res.totalQuestions}`;
    document.getElementById('res-stars').textContent = `+${res.totalStars}`;
    document.getElementById('res-combo').textContent = String(res.maxCombo);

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
  }
}

import { WORLDS } from '../data/worlds.js';
import { EXAMS, getExamBanks, getExamById } from '../data/wordbanks.js';
import { FireworksShow } from './fireworks.js';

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
      hud: document.getElementById('screen-hud'),
      result: document.getElementById('screen-result'),
    };
    this.currentScreen = 'home';
    this.lastPlayedWorld = WORLDS[0];
    this.feedbackTimer = null;

    // ── DOM 缓存：updateHud 每帧调用，绝不能在帧循环里 querySelector ──
    this.el = this._cacheElements();

    // 破纪录烟花：canvas 在结算页里，离屏（非结算页）时量不到尺寸，
    // 由 showResult 在切屏之后调用 play()
    this.fireworks = new FireworksShow(document.getElementById('fireworks-canvas'));

    this._bindEvents();
    this._applyAccessibility();
    this.refreshHome();

    // 旋转/改窗口会换掉 compact/tiny 档位，题面字号的内联值要重新按新卡片宽算，
    // 否则转过屏幕后长单词仍按旧档位的字号排，会溢出或过小。
    // 选项释义同理：档位变了，按钮宽度和允许行数都变，必须一起重排。
    let refitTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => {
        this.fitPromptMain();
        this.fitLaneLabels();
      }, 120);
    });

    // 选项用自托管艺术字（ZCOOL KuaiLe），首帧可能还在下载，此时 fitLaneLabels
    // 量到的是回退字体（PingFang）的宽度 —— 它的字面更宽，缩出来的字号偏小。
    // 字体就位后必须重量一次，否则整局选项都停在小一号。
    // 用 loadingdone 而不是 fonts.ready：后者只覆盖启动时那一批，
    // 首屏没用到选项、字体到后面才被请求时不会再触发。
    document.fonts?.addEventListener?.('loadingdone', () => {
      this.fitPromptMain();
      this.fitLaneLabels();
    });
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
      resultRank: byId('result-rank'),
      rankLabel: byId('rank-label'),
      rankPos: byId('rank-pos'),
      rankOf: byId('rank-of'),
      rankBest: byId('rank-best'),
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

    // 离开结算页就收掉烟花：画布隐藏后量不到尺寸，继续跑只会空转 rAF
    if (name !== 'result') this.fireworks?.stop();

    if (name === 'home') {
      this.world3d.setMode('home');
      this.refreshHome();
    }
  }

  _bindEvents() {
    // Home: 场景 + 词库都选好后直接开始骑行
    document.getElementById('btn-play').addEventListener('click', () => {
      this.startSelectedRide();
    });

    // 设置面板（词库档位 + 三路音量 + 动效偏好）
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
      this.showScreen('home');
    });

    // Result screen buttons
    document.getElementById('btn-replay-world').addEventListener('click', () => {
      this.sound.playClick();
      this.startWorldFromResult(this.lastPlayedWorld);
    });
    document.getElementById('btn-next-world').addEventListener('click', () => {
      this.sound.playClick();
      const idx = WORLDS.findIndex((w) => w.id === this.lastPlayedWorld.id);
      this.startWorldFromResult(WORLDS[(idx + 1) % WORLDS.length]);
    });

    // 错题专练：只跑错题本里的词
    this.el.btnDrill.addEventListener('click', () => {
      this.sound.playClick();
      this.startWorldFromResult(this.lastPlayedWorld, { drillMistakes: true });
    });

    // 结算页回首页：地图页已并入首页，这里给一条明确的回程
    document.getElementById('btn-result-home').addEventListener('click', () => {
      this.sound.playClick();
      this.handlers.onQuitToMap();
      this.showScreen('home');
    });
  }

  /** 结算页直接开局：顺手把场景写回存档，返回首页时场景胶囊与刚才玩的一致 */
  startWorldFromResult(world, opts) {
    this.store.setWorldId(world.id);
    this.handlers.onStartWorld(world, opts);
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
    // 统计只算当前这套考试词库：KET 与 PET 的进度互不相干，
    // 混在一起会让孩子看到一个永远对不上的「已掌握 / 总数」。
    document.getElementById('home-total').textContent = String(this.store.examWords.length);
    // 首页背景就是当前场景的实时 3D 预览：选场景立刻生效，退出对局也回到这里
    const w = WORLDS.find((x) => x.id === this.store.worldId) || WORLDS[0];
    this.world3d.setWorldTheme(w);
    // 三项正向指标：数字滚动 + 变化脉冲
    this.animateStat('home-stars', this.store.stars, 'star-bank');
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
    this.refreshMistakePill();
    this.renderBankPills(); // 内含考试切换器 + 档位药丸
    this.renderWorldPills();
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

  // 错题本数量：只统计当前考试（全部档位）里的错题，答对 2 次自动移出
  refreshMistakePill() {
    const n = this.store.getMistakeCount();
    const pill = document.getElementById('home-mistake-pill');
    // 错题减少是好事：数字滚动 + 绿色「变少」脉冲
    this.animateStat('home-mistakes', n, 'mistake-bank', { inverted: true });
    if (pill) pill.classList.toggle('has-mistakes', n > 0);
  }

  // 首页考试切换（KET / PET）+ 设置面板档位切换
  renderBankPills() {
    this.renderExamSwitch();
    this.renderSettingsBankPills();
  }

  /**
   * 首页顶栏的考试切换器：KET / PET 两颗药丸。
   *
   * 这是首页唯一的「用哪套词」入口。切换后整套统计（已掌握 / 总数 / 错题）
   * 立刻换成那套考试的数字——两套词库的进度完全隔离，不混算。
   */
  renderExamSwitch() {
    const wrap = document.getElementById('home-exam-switch');
    if (!wrap) return;
    wrap.innerHTML = '';
    EXAMS.forEach((exam) => {
      const active = exam.id === this.store.examId;
      const btn = document.createElement('button');
      btn.className = `exam-pill ${active ? 'active' : ''}`;
      btn.style.setProperty('--exam-accent', exam.accent);
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-label', `${exam.name} — ${exam.fullName}`);
      btn.title = exam.desc;
      btn.innerHTML = `
        <svg class="ic exam-pill-ic"><use href="#${exam.icon}"/></svg>
        <span class="exam-pill-name">${exam.name}</span>
        <small class="exam-pill-tag">${exam.fullName}</small>
      `;
      btn.addEventListener('click', () => {
        if (exam.id === this.store.examId) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setExam(exam.id);
        // 换考试 = 换一整套进度：档位药丸、已掌握 / 总数 / 错题一起刷新
        this.renderBankPills();
        this.refreshHomeStatsOnly();
      });
      wrap.appendChild(btn);
    });
  }

  /** 设置面板里的档位选择器：只列当前考试的三个档位（含词量） */
  renderSettingsBankPills() {
    const container = document.getElementById('settings-bank-pills');
    if (!container) return;
    container.innerHTML = '';
    const exam = getExamById(this.store.examId);
    const titleEl = document.getElementById('settings-bank-title');
    if (titleEl) titleEl.textContent = `${exam.name} Word Pack`;

    getExamBanks(exam.id).forEach((b) => {
      const btn = document.createElement('button');
      const active = b.id === this.store.wordBankId;
      btn.className = `bank-pill ${active ? 'active' : ''}`;
      btn.style.setProperty('--bank-accent', b.accent);
      btn.setAttribute('aria-pressed', String(active));
      btn.innerHTML = `<span class="bank-pill-badge"><svg class="ic"><use href="#${b.icon}"/></svg></span><span>${b.name}</span><small>${b.words.length}</small>`;
      btn.addEventListener('click', () => {
        if (b.id === this.store.wordBankId) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setWordBank(b.id);
        this.renderBankPills();
        this.refreshHomeStatsOnly();
      });
      container.appendChild(btn);
    });
  }

  /**
   * 首页三项统计的「当前词库视角」刷新：总数、已掌握、错题。
   *
   * 切考试和切档位都走这里——两套考试的进度本来就分开存，
   * 所以切换后必须把三个数字一起换成新词库的，不能只刷新其中一两个。
   */
  refreshHomeStatsOnly() {
    document.getElementById('home-total').textContent = String(this.store.examWords.length);
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
    this.refreshMistakePill();
  }

  /**
   * 首页场景选择：只换 3D 皮肤，与题目无关。
   *
   * 用一排紧凑的胶囊卡而不是大卡片——首页还要同时容纳标题、词库和开始按钮，
   * 手机上横屏逻辑高度只有 ~390px，大卡片会把「Let's Go」挤出屏幕。
   */
  renderWorldPills() {
    const wrap = document.getElementById('home-world-pills');
    if (!wrap) return;
    wrap.innerHTML = '';
    const selectedId = this.store.worldId;

    WORLDS.forEach((w) => {
      const selected = w.id === selectedId;
      const btn = document.createElement('button');
      btn.className = `world-pill ${selected ? 'active' : ''}`;
      btn.style.setProperty('--world-bg', w.cardBg);
      btn.style.setProperty('--world-accent', w.accent);
      btn.setAttribute('aria-pressed', String(selected));
      btn.setAttribute('aria-label', w.name);
      btn.title = w.desc;
      btn.innerHTML = `
        <span class="world-pill-emoji"><svg class="ic"><use href="#${w.icon}"/></svg></span>
        <span class="world-pill-name">${w.name}</span>
        <span class="world-pill-check" aria-hidden="true"><svg class="ic"><use href="#ic-check"/></svg></span>
      `;
      btn.addEventListener('click', () => {
        if (this.store.worldId === w.id) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setWorldId(w.id);
        // 首页背景就是这个场景的 3D 预览：点一下立刻换肤，所见即所得
        this.world3d.setWorldTheme(w);
        this.renderWorldPills();
      });
      wrap.appendChild(btn);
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
    this.el.promptModeTag.textContent = isBoss ? 'FINAL GATE' : q.modeTag;
    // 题面只放单词本身：音标和「怎么答」的提示都已移除，
    // 卡片上只留一个视觉焦点（单词），读题成本最低。
    this.el.promptMain.textContent = q.promptMain;
    // 副标题只为 Boss 门保留奖励说明，普通题一律不显示
    if (isBoss) {
      this.el.promptSub.textContent = 'Correct opens the chest +12 stars';
      this.el.promptSub.classList.remove('sub-off');
    } else {
      this.el.promptSub.textContent = '';
      this.el.promptSub.classList.add('sub-off');
    }
    this.fitPromptMain();

    q.options.forEach((opt, i) => {
      const lbl = this.el.laneLabels[i];
      if (lbl) lbl.textContent = opt.label;
    });
    // 新题：清掉上一题的判对/判错标记
    this.clearAnswerMarks();
    this.fitLaneLabels();

    // 题卡入场：旧内容退场不遮挡新题预读
    card.classList.remove('prompt-in');
    void card.offsetWidth;
    card.classList.add('prompt-in');
  }

  /**
   * 题面单词自适应字号：尽量大，且不截断。
   *
   * 题干从 3 个字母（cat）到 24 个字符的短语（tourist information centre）都有，
   * 固定字号要么短词小得看不清，要么长短语溢出卡片。
   *
   * 允许两行：用 scrollHeight ÷ 行高 数实际行数，超过 2 行就缩字号，
   * 一直缩到 16px 为止（再小就失去「一眼看清拼写」的意义）。
   */
  fitPromptMain() {
    const el = this.el.promptMain;
    if (!el) return;
    el.style.fontSize = '';

    // 尚未布局（不在 HUD 上）时量出来全是 0，跳过，下次布局后再量
    if (!el.clientWidth) return;

    const max = parseFloat(getComputedStyle(el).fontSize) || 54;
    const maxLines = 2;
    // 下限 16px：再小就失去「一眼看清拼写」的意义
    for (let size = max; size >= 16; size -= 1) {
      el.style.fontSize = `${size}px`;
      const lineH = parseFloat(getComputedStyle(el).lineHeight) || size * 1.06;
      if (el.scrollHeight <= lineH * maxLines + 1) return;
    }
  }

  /**
   * 中文释义自适应字号：在不截断的前提下尽量大，且不超过允许行数。
   *
   * 车道选项是「（警报）响起；（食物）变质」这类长释义，固定字号必然溢出；
   * 而选项被截掉就等于题目无解，所以「完整显示」是硬要求。
   *
   * 判定必须用「行数」而不是「有没有溢出」：
   * .lane-label 高度自适应，scrollHeight 永远等于 clientHeight，
   * 拿溢出做判据会导致字号一次都不缩、按钮被撑到顶穿屏幕。
   *
   * 策略：
   *   1) 从 CSS 字号往下试，取第一个「行数 ≤ MAX_ROWS」的字号（下限 11px）；
   *   2) 若 11px 仍超过 MAX_ROWS（极窄屏 + 最长四选项），就按实际行数长高 ——
   *      完整可见优先于高度整齐，绝不裁字；
   *   3) 四个按钮统一高度，视觉上对齐。
   *
   * 起点取 CSS 计算值（不是硬编码 16px）：手机端 CSS 本就把字号压到 11–13px，
   * 从这里往下试才不会把字反而放大。
   *
   * 只在换题时调用（不是每帧），量一次高度对性能无影响。
   */
  fitLaneLabels() {
    // 下限 12px：这个字号下中文字已经是「能认」，再小就只是「能猜」。
    // 释义实测最长 7 字、中位数 2 字，正常不会触到这个底。
    const MIN_FS = 12;
    // 手机横屏逻辑高度紧张，给 2 行；桌面宽松，允许 3 行
    const MAX_ROWS = document.documentElement.classList.contains('compact-ui') ? 2 : 3;

    let maxRows = 1;
    let lineH = 0;

    const results = this.el.laneLabels.map((lbl) => {
      if (!lbl) return null;
      const box = lbl.closest('.lane-btn');
      if (!box) return null;
      // 每次测量前清掉上一题的痕迹
      box.style.minHeight = '';
      lbl.style.fontSize = '';

      // 宽度为 0：还没布局（或不在 HUD），跳过测量
      if (!lbl.clientWidth) return null;

      const base = parseFloat(getComputedStyle(lbl).fontSize) || 16;
      const rowsAt = (fs) => {
        lbl.style.fontSize = `${fs}px`;
        const lh = parseFloat(getComputedStyle(lbl).lineHeight) || fs * 1.16;
        return { rows: Math.max(1, Math.round(lbl.scrollHeight / lh)), lh };
      };

      let chosen = MIN_FS;
      let measured = rowsAt(base);
      if (measured.rows <= MAX_ROWS) {
        chosen = base;
      } else {
        for (let fs = base - 0.5; fs >= MIN_FS; fs -= 0.5) {
          const m = rowsAt(fs);
          chosen = fs;
          measured = m;
          if (m.rows <= MAX_ROWS) break;
        }
        // 循环里最后一次 setFontSize 才是生效值，确保与 chosen 一致
        measured = rowsAt(chosen);
      }
      lbl.style.fontSize = `${chosen}px`;

      lineH = Math.max(lineH, measured.lh);
      maxRows = Math.max(maxRows, measured.rows);
      return { box };
    });

    // 按真实行数给足高度：即便缩到 MIN_FS 仍超过 MAX_ROWS，按钮也会向下长高，
    // 文字永远不会被 overflow 裁掉（选项必须完整可见）。
    // 下限取当前 CSS 的 min-height（手机 56–58px），这样单行短释义也能占满高度、
    // 形成一排厚实的「作答条」，而不是四个高度参差的细条。
    if (lineH) {
      const cssMin = results.find((r) => r)?.box;
      const floor = cssMin ? parseFloat(getComputedStyle(cssMin).minHeight) || 44 : 44;
      const h = Math.max(floor, Math.round(maxRows * lineH + 20));
      results.forEach((r) => {
        if (r) r.box.style.minHeight = `${h}px`;
      });
    }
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

  /**
   * 判定结果标在底部那排选项上：正解绿、选错的红。
   *
   * 3D 门只在最后一瞬近到看得清，判定结果如果只画在门上（绿框 + ✓），
   * 孩子其实看不到 —— 而底部这排中文一直是全屏最清楚的一块。
   * 所以答案反馈也必须落在这里。
   */
  markAnswer(correctLane, pickedLane) {
    this.el.laneBtns.forEach((btn) => {
      const lane = Number(btn.dataset.lane);
      btn.classList.toggle('is-correct', lane === correctLane);
      btn.classList.toggle('is-wrong', lane === pickedLane && lane !== correctLane);
    });
  }

  clearAnswerMarks() {
    this.el.laneBtns.forEach((btn) => btn.classList.remove('is-correct', 'is-wrong'));
  }

  showFeedback({ correct, title, detail }) {
    const banner = this.el.feedbackBanner;
    banner.classList.remove('hidden', 'wrong', 'right');
    banner.classList.add(correct ? 'right' : 'wrong');
    // 色觉障碍友好：保留有魅力的庆祝表情（Appeal），同时叠加 ✓/✗ 图标，
    // 使「对/错」在灰度或色盲下依然可辨——不依赖颜色单一通道。
    const fbIcon = correct ? 'ic-star' : 'ic-leaf';
    this.el.feedbackEmoji.innerHTML = `<svg class="ic"><use href="#${fbIcon}"/></svg>`;
    // ✓/✗ 用矢量图标（与全站图标系统一致），不依赖 emoji 字体渲染
    const mark = correct ? 'ic-check' : 'ic-cross';
    this.el.feedbackMark.innerHTML = `<svg class="ic"><use href="#${mark}"/></svg>`;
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

    this.renderRank(res.rank);
    this.renderMistakes(res.history || []);

    this.showScreen('result');
    this.playResultAnimations(res);

    // 破纪录才放烟花（且不是第一局：人人都是第一的时候放烟花就不值钱了）
    if (res.rank && res.rank.isBest && res.rank.total > 1) this.fireworks.play();
    else this.fireworks.stop();
  }

  /**
   * 排名条：最近这次得分在个人榜（历史所有局）里的位置。
   *
   * 只显示「第几名 / 共几局」和榜上最高分，不做长列表 ——
   * 结算卡要塞下错题卡和按钮，孩子也只关心「这次比我以前打得怎么样」。
   * 第一名且不是首局时换成奖杯 + New best!，让破纪录有即时反馈。
   */
  renderRank(rank) {
    const box = this.el.resultRank;
    if (!box) return;
    if (!rank || !rank.total) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    const hero = rank.isBest && rank.total > 1;
    box.classList.toggle('is-best', hero);
    this.el.rankLabel.textContent = hero ? 'New best!' : 'Rank';
    this.el.rankPos.textContent = `#${rank.rank}`;
    this.el.rankOf.textContent = `of ${rank.total} ride${rank.total === 1 ? '' : 's'}`;
    this.el.rankBest.textContent = `Best ${rank.best}`;
    // 冠军用奖杯、其余用奖牌：形状差异让「第几名」不靠颜色也能看懂
    const use = box.querySelector('.rank-ic use');
    if (use) use.setAttribute('href', hero ? '#ic-trophy' : '#ic-medal');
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
        <button class="rm-say" aria-label="Play ${w.word}"><svg class="ic"><use href="#ic-sound"/></svg></button>
        <span class="rm-word">${w.word}</span>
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
        const earned = i < res.ratingStars;
        sp.className = 'rstar' + (earned ? ' earned' : '');
        sp.style.setProperty('--i', String(i));
        // 与 HUD 共用同一个矢量星，避免「同一概念两种画法」
        sp.innerHTML = `<svg class="ic"><use href="#ic-star"/></svg>`;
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

    // 摘要行：收获星星（数字单独滚动，星形图标保持矢量不变形）
    const pointsEl = document.getElementById('res-points-num') || this.el.resPoints;
    if (pointsEl) {
      const target = res.totalStars;
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / 900);
        const eased = 1 - Math.pow(1 - t, 3);
        pointsEl.textContent = `+${Math.round(target * eased)}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }
}

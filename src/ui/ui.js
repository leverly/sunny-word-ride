import { dailyPlan } from '../data/questions.js';
import { WORLDS } from '../data/worlds.js';
import { EXAMS } from '../data/wordbanks.js';
import { RIDERS, BIKES, PETS } from '../data/customization.js';
import { SPEED_TIERS, getSpeedTier } from '../data/speeds.js';
import { ENDLESS_QUESTIONS } from '../game/engine.js';
import { FireworksShow } from './fireworks.js';
import { PetThumbRenderer, petFallbackSVG } from './petThumbs.js';
import { isRiderReady, preloadRider } from '../world/ember.js';

const SKILL_LABELS = { word_zh: '认读', listen_zh: '听力', spell_gap: '拼写', zh_word: '回忆' };

const SHOP_TABS = [
  { id: 'journey', label: '奇旅骑手', icon: 'ic-paw', list: RIDERS.filter((r) => r.model === 'journey'), category: 'riders', slot: 'rider' },
  { id: 'hero', label: '明星骑手', icon: 'ic-star', list: RIDERS.filter((r) => r.model !== 'journey'), category: 'riders', slot: 'rider' },
  { id: 'bike', label: '酷炫单车', icon: 'ic-flag', list: BIKES, category: 'bikes', slot: 'bike' },
  { id: 'pal', label: '飞行伙伴', icon: 'ic-sparkle', list: PETS, category: 'pets', slot: 'pet' },
];

// 车道形状语言（色觉障碍友好：不能只靠颜色区分）
// 圆 = 友善，三角 = 方向，方 = 稳固，星 = 奖励
const LANE_MARKS = ['●', '▲', '■', '★'];

/**
 * 把秒数格式化成比赛计时：m:ss.d —— 一局通常 1–3 分钟，十分位足够分辨快慢，
 * 多出来的百分位在小字号下只会变成噪点。
 */
function formatClock(sec) {
  const total = Math.max(0, Number(sec) || 0);
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  const d = Math.floor((total * 10) % 10);
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}

/** 毫秒 → 比赛计时串（排行榜存的是 ms） */
function formatClockMs(ms) {
  return formatClock((Number(ms) || 0) / 1000);
}

// 单词详情列表每页 10 个：分页固定，翻页只换这一块，卡片高度不跟着词数涨。
const WORDS_PER_PAGE = 10;

/**
 * 把记忆曲线的到期时间戳说成人话。
 *
 * 列表里给孩子看「2 天后 / 明天 14:30 / 该复习了」，比一个日期时间戳有用得多：
 * 他们只需要知道「这个词什么时候会回来找我」。
 * 返回 { text, cls }，cls 只用于控制颜色（到期红、近期橙、远期灰）。
 */
function formatReviewDue(dueMs, nowMs = Date.now()) {
  const due = Number(dueMs) || 0;
  if (due <= 0) return { text: '待安排', cls: 'is-none' };
  const diff = due - nowMs;
  if (diff <= 0) return { text: '该复习了', cls: 'is-due' };

  const mins = Math.ceil(diff / 60000);
  if (mins < 60) return { text: `${mins} 分钟后`, cls: 'is-soon' };

  const dueDate = new Date(due);
  const nowDate = new Date(nowMs);
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((dayStart(dueDate) - dayStart(nowDate)) / 86400000);
  const hh = String(dueDate.getHours()).padStart(2, '0');
  const mm = String(dueDate.getMinutes()).padStart(2, '0');

  // 当天晚些时候：说「今天 HH:MM」，比「N 小时后」更容易对上孩子的作息
  if (dayDiff <= 0) return { text: `今天 ${hh}:${mm}`, cls: 'is-soon' };
  if (dayDiff === 1) return { text: `明天 ${hh}:${mm}`, cls: 'is-later' };
  if (dayDiff < 7) return { text: `${dayDiff} 天后`, cls: 'is-later' };
  return { text: `${dueDate.getMonth() + 1}月${dueDate.getDate()}日`, cls: 'is-far' };
}

export class UIController {
  constructor({ store, sound, world3d, onStartWorld, onLanePick, onReplayAudio, onPause, onResume, onRestart, onQuitToMap }) {
    this.store = store;
    this.sound = sound;
    this.world3d = world3d;
    this.handlers = { onStartWorld, onLanePick, onReplayAudio, onPause, onResume, onRestart, onQuitToMap };

    this.screens = {
      home: document.getElementById('screen-home'),
      hud: document.getElementById('screen-hud'),
      duel: document.getElementById('screen-duel'),
      result: document.getElementById('screen-result'),
    };
    this.currentScreen = 'home';
    this.lastPlayedWorld = WORLDS[0];
    // 上一局的启动参数：对战局重开时必须带上 duel，否则会退回单人局
    this.lastStartOpts = {};
    this.feedbackTimer = null;

    // ── DOM 缓存：updateHud 每帧调用，绝不能在帧循环里 querySelector ──
    this.el = this._cacheElements();

    // 破纪录烟花：canvas 在结算页里，离屏（非结算页）时量不到尺寸，
    // 由 showResult 在切屏之后调用 play()
    this.fireworks = new FireworksShow(document.getElementById('fireworks-canvas'));

    // 商店缩略图渲染器：懒初始化（打开商店才建 WebGL 上下文）
    this.thumbs = new PetThumbRenderer();
    this.shopTab = 'journey';
    this._riderRequest = null;
    // 刚买/刚换的骑手：关店后要放一次绝招（见 closeShop）
    this._pendingUltId = null;

    // 单词详情列表（已掌握 / 错题）的当前类别与页码
    this.wordList = { kind: 'mastered', page: 0 };

    this._bindEvents();
    this._applyAccessibility();
    this.refreshHome();

    // 旋转/改窗口会换掉 compact/tiny 档位，题面字号的内联值要重新按新卡片宽算，
    // 否则转过屏幕后长单词仍按旧档位的字号排，会溢出或过小。
    let refitTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => this.fitPromptMain(), 120);
    });
  }

  /** 一次性抓取所有高频访问节点，避免 HUD 每帧重排查询 */
  _cacheElements() {
    const byId = (id) => document.getElementById(id);
    return {
      hudProgress: byId('hud-progress'),
      hudStars: byId('hud-stars'),
      hudLives: byId('hud-lives'),
      lifeChip: byId('life-chip'),
      hudCombo: byId('hud-combo'),
      hudClock: byId('hud-clock'),
      clockChip: byId('clock-chip'),
      gateFill: byId('gate-dist-fill'),
      timerTrack: byId('timer-track'),
      promptTimer: byId('prompt-timer'),
      feverFill: byId('fever-fill'),
      feverBox: byId('fever-box'),
      speedLines: byId('speed-lines'),
      feedbackBanner: byId('feedback-banner'),
      feedbackEmoji: byId('feedback-emoji'),
      feedbackMark: byId('feedback-mark'),
      feedbackTitle: byId('feedback-title'),
      feedbackDetail: byId('feedback-detail'),
      impactFlash: byId('impact-flash'),
      promptCard: byId('prompt-card'),
      promptModeTag: byId('prompt-mode-tag'),
      promptMain: byId('prompt-main'),
      promptSub: byId('prompt-sub'),
      countdownOverlay: byId('countdown-overlay'),
      countdownText: byId('countdown-text'),
      countdownHint: byId('countdown-hint'),
      pauseOverlay: byId('pause-overlay'),
      resultStarsRow: byId('result-stars-row'),
      resultTitle: byId('result-title'),
      resCorrect: byId('res-correct'),
      resPoints: byId('res-points'),
      resStarBreakdown: byId('res-star-breakdown'),
      resTime: byId('res-time'),
      resultRank: byId('result-rank'),
      rankLabel: byId('rank-label'),
      rankPos: byId('rank-pos'),
      rankOf: byId('rank-of'),
      rankBest: byId('rank-best'),
      resultTop: byId('result-top'),
      topList: byId('top-list'),
      rmBox: byId('result-mistakes'),
      rmList: byId('rm-list'),
      rmCount: byId('rm-count'),
      btnDrill: byId('btn-drill-mistakes'),
      breakTip: byId('result-break-tip'),
      // 挑战模式结算
      resultEndless: byId('result-endless'),
      reSurvived: byId('re-survived'),
      reCorrect: byId('re-correct'),
      reBest: byId('re-best'),
      // 双人对战结算
      resultDuel: byId('result-duel'),
      duelResultBody: byId('duel-result-body'),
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
    const picker = document.querySelector('.ride-picker');
    const toggle = document.getElementById('ride-toggle');
    const options = document.getElementById('ride-options');
    const setOpen = open => {
      options.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => setOpen(options.hidden));
    document.addEventListener('pointerdown', e => {
      if (!options.hidden && !picker.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !options.hidden) {
        setOpen(false);
        toggle.focus();
      }
    });
    picker.addEventListener('focusout', e => {
      if (e.relatedTarget && !picker.contains(e.relatedTarget)) setOpen(false);
    });

    document.getElementById('btn-play').addEventListener('click', () => {
      this.startSelectedRide();
    });

    // 双人对战：同屏左右分屏，同一套题、两边顺序不同，先完成者胜
    document.getElementById('btn-duel').addEventListener('click', () => {
      this.startSelectedRide({ duel: true });
    });

    // 挑战模式：100 题、初始 3 条命、答错扣命（见 engine 的 endless）
    document.getElementById('btn-endless').addEventListener('click', () => {
      this.startSelectedRide({ endless: true });
    });

    // 设置面板（词库档位 + 三路音量 + 动效偏好）
    document.getElementById('btn-settings').addEventListener('click', () => {
      this.sound.playClick();
      this.openSettings();
    });

    // 星星商店
    document.getElementById('btn-shop').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.openShop();
    });
    document.getElementById('btn-shop-close').addEventListener('click', () => {
      this.sound.playClick();
      this.closeShop();
    });
    // 点遮罩空白处关闭：手机上右下角的 Done 不一定够得着
    document.getElementById('shop-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'shop-overlay') this.closeShop();
    });

    // 已掌握 / 错题徽章：点开分页详情（每次打开都重新读记忆曲线）
    document.getElementById('home-mastered-pill')?.addEventListener('click', () => {
      this.sound.playClick();
      this.openWordList('mastered');
    });
    document.getElementById('home-mistake-pill')?.addEventListener('click', () => {
      this.sound.playClick();
      this.openWordList('mistakes');
    });
    document.getElementById('btn-words-close').addEventListener('click', () => {
      this.sound.playClick();
      this.closeWordList();
    });
    document.getElementById('words-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'words-overlay') this.closeWordList();
    });

    // 考试下拉：点页面别处 / 按 Esc 收起（展开状态记在 #home-exam-switch 的 .open 上）
    const closeExamMenu = () => {
      const wrap = document.getElementById('home-exam-switch');
      if (!wrap?.classList.contains('open')) return;
      wrap.classList.remove('open');
      const menu = wrap.querySelector('.exam-select-menu');
      if (menu) menu.hidden = true;
      wrap.querySelector('.exam-select-trigger')?.setAttribute('aria-expanded', 'false');
    };
    document.addEventListener('pointerdown', (e) => {
      const wrap = document.getElementById('home-exam-switch');
      if (wrap && !wrap.contains(e.target)) closeExamMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeExamMenu();
    });
    document.getElementById('words-prev').addEventListener('click', () => this.turnWordPage(-1));
    document.getElementById('words-next').addEventListener('click', () => this.turnWordPage(1));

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
      this.startWorldFromResult(this.lastPlayedWorld, this.lastStartOpts);
    });
    document.getElementById('btn-next-world').addEventListener('click', () => {
      this.sound.playClick();
      const idx = WORLDS.findIndex((w) => w.id === this.lastPlayedWorld.id);
      this.startWorldFromResult(WORLDS[(idx + 1) % WORLDS.length], this.lastStartOpts);
    });

    // 错题专练：只跑错题本里的词
    this.el.btnDrill.addEventListener('click', () => {
      this.sound.playClick();
      this.startWorldFromResult(this.lastPlayedWorld, { drillMistakes: true, drillIds: this.roundMistakes });
    });

    // 结算页回首页：地图页已并入首页，这里给一条明确的回程
    document.getElementById('btn-result-home').addEventListener('click', () => {
      this.sound.playClick();
      this.handlers.onQuitToMap();
      this.showScreen('home');
    });
  }

  /** 结算页直接开局：顺手把场景写回存档，返回首页时场景胶囊与刚才玩的一致 */
  startWorldFromResult(world, opts = {}) {
    this.lastStartOpts = { ...opts };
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

  // ── 星星商店 ────────────────────────────────────────────────
  //
  // 商店只做一件事：把路上的星星换成「车上跟着飞的小伙伴」。
  // 三态卡片 —— 未解锁（显示价格）/ 已拥有（点一下换上）/ 使用中（不可点）。
  // 解锁和换装都落在同一个 store.unlockAndEquip 上：扣星、记已解锁、
  // 立即穿戴，一步完成，不需要「买完再点一次使用」。

  openShop() {
    // 只有真正打开商店时才播卡片入场；买完重画网格不该整架重弹一次
    this._shopFresh = true;
    this.renderShop();
    const ov = document.getElementById('shop-overlay');
    ov.classList.remove('hidden');
    // 卡片入场：每次打开重播，让孩子看出来「这是新开的一页」
    ov.querySelector('.shop-card')?.classList.remove('shop-in');
    void ov.querySelector('.shop-card')?.offsetWidth;
    ov.querySelector('.shop-card')?.classList.add('shop-in');
  }

  closeShop() {
    this._riderRequest = null;
    document.getElementById('shop-overlay').classList.add('hidden');

    // 刚买/刚换的骑手：关店后回到首页，让它在 3D 里放一次完整绝招。
    // 延后一帧，等遮罩真正撤掉再放；否则特效会被商店盖住。
    if (this._pendingUltId) {
      const id = this._pendingUltId;
      this._pendingUltId = null;
      setTimeout(() => this.showcaseRiderUlt(id), 120);
    }
  }

  /** 首页展示某位骑手的完整绝招（商店关掉后调用） */
  showcaseRiderUlt(riderId) {
    if (this.currentScreen !== 'home') return;
    const cfg = RIDERS.find((r) => r.id === riderId);
    if (!cfg?.fx || this.store.equipped.rider !== riderId) return;
    this.world3d.rider.triggerCheer(); // 开心小跳，和赛道上的答对一致
    const played = this.world3d.playUltimate();
    if (!played) return;
    this.sound.playUltimate(cfg.fx.tier);
    this.showUltimateBanner(cfg.fx);
    this.showUltimateFlash(cfg.fx);
  }

  /** 商店主角区：分类标签 + 卡片网格 + 钱包 */
  renderShop() {
    this.renderShopTabs();
    this.renderShopGrid();
    this.renderShopWallet();
  }

  renderShopWallet() {
    const el = document.getElementById('shop-stars');
    if (el) el.textContent = String(this.store.stars);
  }

  renderShopTabs() {
    const wrap = document.getElementById('shop-tabs');
    if (!wrap) return;
    wrap.innerHTML = '';
    SHOP_TABS.forEach((t) => {
      // 已解锁数 / 总数：让孩子知道这一栏还剩多少可收集
      const owned = t.list.filter((p) => this.store.isUnlocked(t.category, p.id)).length;
      const countText = `${owned}/${t.list.length}`;
      const btn = document.createElement('button');
      btn.className = `shop-tab${this.shopTab === t.id ? ' active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(this.shopTab === t.id));
      btn.innerHTML = `
        <svg class="ic"><use href="#${t.icon}"/></svg>
        <span>${t.label}</span>
        <small>${countText}</small>
      `;
      btn.addEventListener('click', () => {
        if (this.shopTab === t.id) return;
        this.sound.playClick();
        this._riderRequest = null;
        this.shopTab = t.id;
        this.renderShopTabs();
        this.renderShopGrid();
      });
      wrap.appendChild(btn);
    });
  }

  _shopSection() {
    return SHOP_TABS.find((tab) => tab.id === this.shopTab);
  }

  renderShopGrid() {
    const grid = document.getElementById('shop-grid');
    if (!grid) return;
    grid.innerHTML = '';
    // 卡片入场只在打开商店时播一次。买完东西重画网格时若再弹一遍，
    // 孩子会以为整架都被刷新了（而不是「我买的那只变了」）。
    grid.classList.toggle('no-anim', !this._shopFresh);

    const section = this._shopSection();
    grid.classList.toggle('is-riders', section.slot === 'rider');
    const list = section.list;

    // 常规屏最多两排，手机一排排满。交给 CSS 在旋转或缩放时切换。
    const n = list.length;
    const cols = n <= 3 ? Math.max(1, n) : n <= 10 ? Math.ceil(n / 2) : 6;
    grid.style.setProperty('--shop-compact-cols', String(n));
    grid.style.setProperty('--shop-cols', String(cols));

    list.forEach((item, i) => {
      grid.appendChild(this._shopCard(item, i, section));
    });
    this._shopFresh = false;
  }

  _shopCard(item, i, section) {
    const owned = this.store.isUnlocked(section.category, item.id);
    const preview = section.slot === 'rider' && this.store.previewRider === item.id;
    const equipped = owned && item.id === this.store.equipped[section.slot] && !preview;
    const affordable = owned || this.store.stars >= item.cost;
    // 骑手专属：绝招星级决定卡片左下角的「排面徽章」，价格越高星越多
    const ult = section.slot === 'rider' ? item.fx : null;

    const card = document.createElement('button');
    card.className = [
      'shop-card-item',
      owned ? 'is-owned' : 'is-locked',
      equipped ? 'is-equipped' : '',
      affordable ? '' : 'is-poor',
    ].filter(Boolean).join(' ');
    card.style.setProperty('--i', String(i));
    if (ult) card.dataset.ult = String(ult.tier);
    // 每件商品自带一块底色：白猫（雪球、花花）落在浅色卡面上会整个糊掉，
    // 底色要按毛色挑，而不是所有卡共用一块白。
    if (item.bg != null) card.style.setProperty('--pet-bg', `#${item.bg.toString(16).padStart(6, '0')}`);
    card.dataset.item = item.id;
    card.disabled = equipped;
    card.setAttribute('aria-label', this._shopAriaLabel(item, owned, equipped, affordable));
    card.title = ult
      ? `${item.desc || item.name} — 绝招：${ult.name}（${ult.tier} 星）`
      : (item.desc || item.name);

    // 缩略图：优先用真 3D 渲染（见 petThumbs.js），拿不到 WebGL 就退剪影。
    // 骑手渲染整辆车 + 骑手，宠物渲染本体 —— 卡片上必须是游戏里会看到的东西。
    const thumb = this.thumbs.render(item, section.slot, this.store.equipped);
    const ultStars = ult
      ? Array.from({ length: ult.tier }, () => '<svg class="ic"><use href="#ic-star"/></svg>').join('')
      : '';

    card.innerHTML = `
      <span class="shop-thumb ${section.slot === 'rider' ? 'is-rider' : section.slot === 'bike' ? 'is-bike' : ''}">
        ${thumb
          ? `<img class="shop-thumb-img" src="${thumb}" alt="" draggable="false" />`
          : petFallbackSVG(item)}
        ${preview && item.model ? '<span class="shop-flag">试骑中</span>' : ''}
        ${equipped ? `<span class="shop-flag">${section.slot === 'rider' ? '骑手中' : section.slot === 'bike' ? '骑乘中' : '同行中'}</span>` : ''}
        ${!owned ? '<span class="shop-lock"><svg class="ic"><use href="#ic-lock"/></svg></span>' : ''}
        ${ult ? `<span class="shop-ult tier-${ult.tier}" title="绝招：${ult.name}">
          <svg class="ic shop-ult-bolt"><use href="#ic-bolt"/></svg>
          <span class="shop-ult-stars">${ultStars}</span>
        </span>` : ''}
      </span>
      <span class="shop-name">${item.name}</span>
      <span class="shop-breed">${item.breed || ''}${ult ? ` · ${ult.name}` : ''}</span>
      <span class="shop-cost ${owned ? 'is-owned' : ''}">
        ${owned
          ? `<span class="shop-owned-text">${equipped ? '已换上' : '点我换上'}</span>`
          : `<svg class="ic"><use href="#ic-star"/></svg><b>${item.cost}</b>`}
      </span>
    `;

    card.addEventListener('click', () => this._pickShopItem(item, section, card));
    return card;
  }

  _shopAriaLabel(item, owned, equipped, affordable) {
    const ult = item.fx ? `，绝招 ${item.fx.name}（${item.fx.tier} 星）` : '';
    if (equipped) return `${item.name} — 已装备${ult}`;
    if (owned) return `${item.name} — 已拥有，点击换上${ult}`;
    if (!affordable) return `${item.name} — 需要 ${item.cost} 颗星星，星星还不够${ult}`;
    return `${item.name} — 花费 ${item.cost} 颗星星解锁${ult}`;
  }

  _nope(el) {
    if (!el) return;
    el.classList.remove('nope');
    void el.offsetWidth;
    el.classList.add('nope');
  }

  /**
   * 点一张卡片：没解锁就去买（扣星 + 解锁 + 立即换上），解锁了就换上。
   * 骑手写 equipped.rider，宠物写 equipped.pet —— 两个槽位互不影响：
   * 换猫当骑手不会把跟飞的小蜜蜂换掉。
   * 星星不够时给一次明确的拒绝 —— 不静默失败，孩子要知道「还差几颗」。
   */
  async _pickShopItem(item, section, card) {
    // 只下载点中的模型。加载期间切换骑手、换页或关店，旧请求不能覆盖新选择。
    this._riderRequest = null;
    const affordable = this.store.isUnlocked(section.category, item.id) || this.store.stars >= item.cost;
    if (item.model && affordable && !isRiderReady(item.id)) {
      this._riderRequest = card;
      card.disabled = true;
      const text = card.querySelector('.shop-owned-text, .shop-cost b');
      const previous = text.textContent;
      text.textContent = '加载中';
      const ready = await preloadRider(item.id);
      card.disabled = false;
      text.textContent = ready || !text.classList.contains('shop-owned-text') ? previous : '点击重试';
      if (this._riderRequest !== card || !card.isConnected) return;
      this._riderRequest = null;
      if (!ready) {
        this._shopToast(`${item.name} 加载失败，请重试`, item, section.slot);
        return;
      }
    }
    const before = { stars: this.store.stars };
    const res = this.store.unlockAndEquip(section.category, section.slot, item.id, item.cost);
    if (!res.ok) {
      this.sound.playWrong();
      const short = Math.max(0, item.cost - before.stars);
      this._shopToast(`还差 ${short} 颗星星`, item, section.slot);
      // 余额不足的卡片抖一下，指明是这一张过不去
      const card = document.querySelector(`.shop-card-item[data-item="${item.id}"]`);
      card?.classList.remove('nope');
      void card?.offsetWidth;
      card?.classList.add('nope');
      return;
    }

    this.sound.playClick();
    if (res.newlyUnlocked) {
      // 买到新伙伴：复用赛道上的正确音效 + 卡片弹一下，比单纯换图更有分量
      this.sound.playCorrect(3);
      this._shopToast(`${item.name} 加入啦！`, item, section.slot, 'win');
    } else {
      this._shopToast(`换上 ${item.name}`, item, section.slot);
    }

    // 立即生效：3D 骑手旁的伴飞模型同步换掉，首页就是活预览
    this.world3d.setEquipped(this.store.equipped);

    // 骑手换装后，关店时在首页放一次完整绝招 —— 「买了就秀」，
    // 让孩子一眼看到这笔星星买到了什么排面。
    if (section.slot === 'rider' && item.fx) this._pendingUltId = item.id;

    // 商店内部只重画卡片与钱包，不整页刷新首页（那会重播所有数字动画）
    this.renderShopGrid();
    this.renderShopWallet();
    this.renderShopTabs();
    this.animateStat('home-stars', this.store.stars, 'star-bank');
    this.refreshShopDot();
  }

  /**
   * 商店里的一次性小提示：买成功 / 星星不够。
   * 提示条本身是 flow 里的一行（见 .shop-foot），所以它出现时
   * 只把说明文字淡出，不会压住网格，也把 Done 按钮推走。
   */
  _shopToast(text, item, thumbKind = 'pet', tone = '') {
    const toast = document.getElementById('shop-toast');
    if (!toast) return;
    const thumb = item ? this.thumbs.render(item, thumbKind, this.store.equipped) : null;
    toast.innerHTML = `${thumb ? `<img src="${thumb}" alt="" />` : ''}<span>${text}</span>`;
    // 用 animation 而不是 class 切换过渡：先收掉旧动画、重排、再挂上新类，
    // 连续点两次才会重播一次完整的淡入。
    toast.className = `shop-toast ${tone}`;
    void toast.offsetWidth;
    toast.classList.add('show');
    clearTimeout(this._shopToastTimer);
    this._shopToastTimer = setTimeout(() => toast.classList.remove('show'), 1600);
  }

  /**
   * 首页商店入口的小红点：两栏里任何一件「买得起但还没买」的东西都点亮它。
   * 这就是孩子在首页主动点开商店的理由 —— 没有它，商店是个死角。
   */
  refreshShopDot() {
    const dot = document.getElementById('shop-entry-dot');
    if (!dot) return;
    const canBuy =
      RIDERS.some((r) => !this.store.isUnlocked('riders', r.id) && this.store.stars >= r.cost) ||
      BIKES.some((b) => !this.store.isUnlocked('bikes', b.id) && this.store.stars >= b.cost) ||
      PETS.some((p) => !this.store.isUnlocked('pets', p.id) && this.store.stars >= p.cost);
    dot.classList.toggle('hidden', !canBuy);
  }

  /** 打开暂停弹窗，并把本局实时数据填进去 */
  showPause({ duel = false } = {}) {
    const ov = this.el.pauseOverlay;
    if (!ov) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    // 双人对战没有单一的「星级 / 进度」，直接收掉统计行，只留继续与退出。
    ov.querySelector('.pause-card')?.classList.toggle('is-duel', duel);
    if (!duel) {
      set('pause-progress', this.el.hudProgress?.textContent || '');
      set('pause-clock', this.el.hudClock?.textContent || '0:00.0');
      set('pause-stars', this.el.hudStars?.textContent || '0');
    }
    ov.classList.remove('hidden');
  }

  refreshDaily() {
    const plan = dailyPlan(this.store.currentWords, this.store);
    const wordCount = new Set(plan.map(q => q.word.id)).size;
    const btn = document.getElementById('btn-play');
    const title = this.store.dailyDone ? '今日已完成 · 加练' : '今日复习';
    const detail = `${wordCount} 个词 · ${plan.length} 道题`;
    btn.querySelector('b').textContent = title;
    btn.querySelector('small').textContent = detail;
    btn.setAttribute('aria-label', `${title}，${detail}`);
  }

  refreshHome() {
    this.refreshDaily();
    // 统计只算当前这套考试词库：KET 与 PET 的进度互不相干，
    // 混在一起会让孩子看到一个永远对不上的「已掌握 / 总数」。
    document.getElementById('home-total').textContent = String(this.store.examWords.length);
    // 首页背景就是当前场景的实时 3D 预览：选场景立刻生效，退出对局也回到这里
    const w = WORLDS.find((x) => x.id === this.store.worldId) || WORLDS[0];
    this.world3d.setWorldTheme(w);
    // 三项正向指标：数字滚动 + 变化脉冲
    this.animateStat('home-stars', this.store.stars, 'star-bank');
    this.refreshShopDot();
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
    this.refreshMistakePill();
    this.refreshEndlessBest();
    this.renderBankPills(); // 内含考试切换器 + 档位药丸
    this.renderWorldPills();
    this.renderSpeedPills();
  }

  /** 挑战模式入口的副标题：有纪录显示最远题数，否则说明规则 */
  refreshEndlessBest() {
    const el = document.getElementById('endless-best');
    if (!el) return;
    const best = this.store.getEndlessBest?.() || 0;
    // 走满 100 题就是通关：副标题直接写「已通关」，别让「最远 100 / 100」这种
    // 数字读起来像还没走完。
    el.textContent = best >= ENDLESS_QUESTIONS
      ? `已通关 · ${ENDLESS_QUESTIONS} 题`
      : best > 0
        ? `最远 ${best} / ${ENDLESS_QUESTIONS} 题`
        : `${ENDLESS_QUESTIONS} 题 · 3 条命`;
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

  // ── 已掌握 / 错题详情（分页 10 个 + 下次复习时间）──────────────────
  //
  // 数据全部来自 store 的记忆曲线表：列表只是把 wordSched 的 due 说出来，
  // 不另算一套复习时间。每次打开都重新读，答完一局回来数字和日期都是新的。

  /** 打开详情：kind = 'mastered' | 'mistakes' */
  openWordList(kind = 'mastered') {
    const ov = document.getElementById('words-overlay');
    if (!ov) return;
    const isMistakes = kind === 'mistakes';
    this.wordList = { kind, page: 0 };

    document.getElementById('words-title').textContent = isMistakes ? '错题本里的单词' : '已掌握的单词';
    const badge = document.getElementById('words-badge');
    badge.textContent = isMistakes ? '错题本' : '已掌握';
    badge.classList.toggle('is-mistake', isMistakes);
    document.getElementById('words-sub').textContent = isMistakes
      ? (this.store.volumes.voice > 0 ? '每种错题到期后连对 2 次即可移出' : '静音中，开启人声音量后可复习听力错题')
      : '按遗忘曲线排序：到期会重新出现在题目里，每页 10 个';

    ov.classList.remove('hidden');
    this.renderWordList();
  }

  closeWordList() {
    document.getElementById('words-overlay')?.classList.add('hidden');
  }

  /** 翻页：页码夹在合法范围内，越界点击不报错也不白屏 */
  turnWordPage(delta) {
    this.sound.playClick();
    this.wordList.page += delta;
    this.renderWordList();
  }

  /** 渲染当前页：按 due 升序（最该复习的排在前面） */
  renderWordList() {
    const body = document.getElementById('words-body');
    if (!body) return;
    const entries = this.store.getReviewEntries(this.wordList.kind);
    const total = entries.length;
    const pages = Math.max(1, Math.ceil(total / WORDS_PER_PAGE));
    const page = Math.max(0, Math.min(pages - 1, this.wordList.page));
    this.wordList.page = page;

    document.getElementById('words-total').textContent = String(total);

    // 当前页的词切片
    const slice = entries.slice(page * WORDS_PER_PAGE, (page + 1) * WORDS_PER_PAGE);
    const drill = document.getElementById('btn-history-drill');
    drill.hidden = this.wordList.kind !== 'mistakes' || !slice.length;
    drill.onclick = () => {
      this.closeWordList();
      this.startSelectedRide({drillMistakes:true, drillIds:slice.map(e => e.word.id)});
    };
    body.replaceChildren();

    if (!slice.length) {
      const empty = document.createElement('p');
      empty.className = 'words-empty';
      empty.textContent = this.wordList.kind === 'mistakes'
        ? '错题本是空的，继续保持！'
        : '还没有已掌握的单词，先骑一局复习吧！';
      body.appendChild(empty);
    } else {
      const now = Date.now();
      const frag = document.createDocumentFragment();
      for (const entry of slice) frag.appendChild(this.buildWordRow(entry, now));
      body.appendChild(frag);
    }

    // 翻页条：只有一页时收起来，省出高度给列表
    const pager = document.getElementById('words-pager');
    pager.classList.toggle('hidden', pages <= 1);
    document.getElementById('words-page').textContent = `${page + 1} / ${pages}`;
    document.getElementById('words-prev').disabled = page <= 0;
    document.getElementById('words-next').disabled = page >= pages - 1;
  }

  /** 列表的一行：发音按钮 + 单词/音标/词性 + 释义 + 下次复习时间 */
  buildWordRow(entry, now) {
    const w = entry.word;
    const row = document.createElement('div');
    row.className = 'wl-row';
    row.setAttribute('role', 'listitem');

    const say = document.createElement('button');
    say.className = 'wl-say';
    say.type = 'button';
    say.setAttribute('aria-label', `朗读 ${w.word}`);
    say.innerHTML = '<svg class="ic"><use href="#ic-sound"/></svg>';
    say.addEventListener('click', () => this.sound.speak(w.word, w.audio));
    row.appendChild(say);

    const main = document.createElement('div');
    main.className = 'wl-main';

    const head = document.createElement('div');
    head.className = 'wl-word-line';
    const wordEl = document.createElement('span');
    wordEl.className = 'wl-word';
    wordEl.textContent = w.word;
    head.appendChild(wordEl);
    if (w.ph) {
      const ph = document.createElement('span');
      ph.className = 'wl-ph';
      ph.textContent = `/${w.ph}/`;
      head.appendChild(ph);
    }
    if (w.posZh || w.pos) {
      const pos = document.createElement('span');
      pos.className = 'wl-pos';
      pos.textContent = w.posZh || w.pos;
      head.appendChild(pos);
    }
    main.appendChild(head);

    const zh = document.createElement('div');
    zh.className = 'wl-zh';
    zh.textContent = w.zh;
    main.appendChild(zh);
    row.appendChild(main);

    // 右侧：下次复习时间（主信息）+ 学习统计（辅助）
    const meta = document.createElement('div');
    meta.className = 'wl-meta';

    const due = formatReviewDue(entry.due, now);
    const dueEl = document.createElement('span');
    dueEl.className = `wl-review ${due.cls}`;
    dueEl.innerHTML = '<svg class="ic"><use href="#ic-stopwatch"/></svg>';
    const dueText = document.createElement('span');
    dueText.textContent = due.text;
    dueEl.appendChild(dueText);
    meta.appendChild(dueEl);

    const stat = document.createElement('span');
    stat.className = 'wl-stat';
    stat.textContent = this.wordList.kind === 'mistakes'
      ? Object.entries(entry.pending).map(([mode, n]) => `${SKILL_LABELS[mode]} ${n}/2`).join(' · ')
      : `答对 ${entry.right} 次 · 盒 ${entry.box}`;
    meta.appendChild(stat);

    row.appendChild(meta);
    return row;
  }

  // 首页考试切换（下拉：中考 / KET / PET）
  renderBankPills() {
    this.renderExamSwitch();
  }

  /**
   * 首页顶栏的考试切换器：一颗下拉按钮 + 展开的词库列表。
   *
   * 顺序跟着 EXAMS 走（中考 → KET → PET），默认选中考。收起时只占一颗
   * 药丸的宽度，展开后列出三套考试的图标、名称与全名，当前那套打勾。
   *
   * 这是首页唯一的「用哪套词」入口。切换后整套统计（已掌握 / 总数 / 错题）
   * 立刻换成那套考试的数字——三套词库的进度完全隔离，不混算。
   */
  renderExamSwitch() {
    const wrap = document.getElementById('home-exam-switch');
    if (!wrap) return;
    wrap.innerHTML = '';
    wrap.classList.add('exam-select');
    wrap.classList.remove('open');

    const current = this.store.currentExam;
    const menuId = 'exam-select-menu';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'exam-select-trigger';
    trigger.style.setProperty('--exam-accent', current.accent);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menuId);
    trigger.setAttribute('aria-label', `词库：${current.name} — ${current.fullName}，点击切换`);
    trigger.title = current.desc;
    trigger.innerHTML = `
      <svg class="ic exam-select-ic"><use href="#${current.icon}"/></svg>
      <span class="exam-select-name">${current.name}</span>
      <small class="exam-select-tag">${current.fullName}</small>
      <svg class="ic exam-select-caret"><use href="#ic-chevron-down"/></svg>
    `;

    const menu = document.createElement('div');
    menu.className = 'exam-select-menu';
    menu.id = menuId;
    menu.hidden = true;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', '选择词库');

    const setOpen = (open) => {
      wrap.classList.toggle('open', open);
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
      if (!open) trigger.focus({ preventScroll: true });
    };

    trigger.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      const willOpen = !wrap.classList.contains('open');
      setOpen(willOpen);
      // 打开后把焦点放到当前选中的那一项，方向键/回车可以直接切换
      if (willOpen) {
        (menu.querySelector('.exam-option.selected') || menu.querySelector('.exam-option'))
          ?.focus({ preventScroll: true });
      }
    });

    EXAMS.forEach((exam) => {
      const selected = exam.id === this.store.examId;
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = `exam-option ${selected ? 'selected' : ''}`;
      opt.style.setProperty('--exam-accent', exam.accent);
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', String(selected));
      opt.title = exam.desc;
      opt.innerHTML = `
        <svg class="ic exam-option-ic"><use href="#${exam.icon}"/></svg>
        <span class="exam-option-name">${exam.name}</span>
        <small class="exam-option-tag">${exam.fullName}</small>
        <span class="exam-option-check" aria-hidden="true"><svg class="ic"><use href="#ic-check"/></svg></span>
      `;
      opt.addEventListener('click', () => {
        setOpen(false);
        if (exam.id === this.store.examId) return;
        this.sound.playClick();
        this.store.setExam(exam.id);
        // 换考试 = 换一整套进度：触发器、已掌握 / 总数 / 错题一起刷新
        this.renderBankPills();
        this.refreshHomeStatsOnly();
      });
      menu.appendChild(opt);
    });

    // 键盘：↑/↓ 在选项间移动，Esc 收起并回到触发器
    menu.addEventListener('keydown', (e) => {
      const opts = [...menu.querySelectorAll('.exam-option')];
      const idx = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const next = opts[Math.max(0, Math.min(opts.length - 1, idx + step))];
        next?.focus({ preventScroll: true });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    });

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
  }

  /**
   * 首页三项统计的「当前词库视角」刷新：总数、已掌握、错题。
   *
   * 切考试走这里——三套考试的进度本来就分开存，
   * 所以切换后必须把三个数字一起换成新词库的，不能只刷新其中一两个。
   */
  refreshHomeStatsOnly() {
    this.refreshDaily();
    document.getElementById('home-total').textContent = String(this.store.examWords.length);
    this.animateStat('home-mastered', this.store.getMasteredCount(), 'word-bank');
    this.refreshMistakePill();
    // 挑战纪录也是按考试分开的：切考试后「最远纪录」要跟着换
    this.refreshEndlessBest();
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
    const scene = WORLDS.find(w => w.id === selectedId) || WORLDS[0];
    document.getElementById('ride-scene').textContent = scene.name;
    document.getElementById('ride-icon').setAttribute('href', '#' + scene.icon);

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
        const focused = document.activeElement === btn;
        this.renderWorldPills();
        if (focused) wrap.querySelector('.active')?.focus({ preventScroll: true });
      });
      wrap.appendChild(btn);
    });
  }

  /**
   * 首页速度档：1 档慢骑 / 2 档标准 / 3 档快骑。
   * 只有单人（含挑战模式）生效；双人对战固定 2 档，保证两边速度一致。
   * 选中值写进存档，下一局开局时由引擎读取。
   */
  renderSpeedPills() {
    const wrap = document.getElementById('home-speed-pills');
    if (!wrap) return;
    wrap.innerHTML = '';
    const selected = this.store.speed;
    document.getElementById('ride-pace').textContent = SPEED_TIERS.find(t => t.id === selected)?.label || SPEED_TIERS[0].label;

    SPEED_TIERS.forEach((t) => {
      const active = t.id === selected;
      const btn = document.createElement('button');
      btn.className = `speed-pill${active ? ' active' : ''}`;
      btn.dataset.speed = t.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-label', `${t.name} ${t.label}：${t.desc}`);
      btn.title = t.desc;
      btn.innerHTML = `<b>${t.level}</b><span>${t.label}</span>`;
      btn.addEventListener('click', () => {
        if (this.store.speed === t.id) return;
        this.sound.unlock();
        this.sound.playClick();
        this.store.setSpeed(t.id);
        const focused = document.activeElement === btn;
        this.renderSpeedPills();
        if (focused) wrap.querySelector('.active')?.focus({ preventScroll: true });
      });
      wrap.appendChild(btn);
    });
  }

  startSelectedRide(opts = {}) {
    document.getElementById('ride-options').hidden = true;
    document.getElementById('ride-toggle').setAttribute('aria-expanded', 'false');
    const w = WORLDS.find((x) => x.id === this.store.worldId) || WORLDS[0];
    this.sound.unlock();
    this.sound.playClick();
    this.lastPlayedWorld = w;
    // 记住这次是普通局还是 PK，结算页的「再骑一局 / 换个场景」要沿用
    this.lastStartOpts = { ...opts };
    this.handlers.onStartWorld(w, opts);
  }

  showCountdown(text) {
    const ov = this.el.countdownOverlay;
    const hint = this.el.countdownHint;
    if (!text) {
      ov?.classList.add('hidden');
      hint?.classList.add('hidden');
      return;
    }
    ov?.classList.remove('hidden');
    if (this.el.countdownText) this.el.countdownText.textContent = text;
    // 单人倒计时在数字下补一句操作说明；对战用的是 DuelUI 自己的倒计时，
    // 不经过这里，所以不会出现这行。
    hint?.classList.remove('hidden');
  }

  setQuestion(q, num, total, isBoss = false) {
    const card = this.el.promptCard;
    const isListen = q.mode === 'listen_zh';
    document.getElementById('btn-replay-audio').style.visibility = q.mode === 'zh_word' ? 'hidden' : '';
    card.classList.remove('boss', 'mode-listen', 'mode-spell');
    card.classList.toggle('listen-card', isListen);
    if (isBoss) card.classList.add('boss');
    if (isListen) card.classList.add('mode-listen');
    if (q.mode === 'spell_gap') card.classList.add('mode-spell');

    // 普通 / 挑战模式都有确定的总题量：一律显示「第几题 / 共几题」
    this.el.hudProgress.textContent = `${num} / ${total}`;

    // 听音题：卡片里不出现任何说明文字，只留一个会呼吸的耳机图标。
    // 「听发音，选中文」这类提示对已经看到喇叭的孩子是废话，
    // 大字还会压住题卡、抢走对赛道的注意力。
    const tag = this.el.promptModeTag;
    tag.classList.toggle('icon-only', isListen);
    // 听音题连模式标签也收起：主体已经有一个大耳机图标，再放一个小耳机只是重复
    tag.classList.toggle('tag-hidden', isListen);
    if (isListen) {
      tag.innerHTML = '<svg class="ic"><use href="#ic-ear"/></svg>';
      tag.setAttribute('aria-label', isBoss ? '终点冲刺 · 听音辨义' : '听音辨义');
    } else {
      tag.textContent = isBoss ? `终点冲刺 · ${q.modeTag}` : q.modeTag;
      tag.removeAttribute('aria-label');
    }

    if (isListen) {
      this.el.promptMain.style.fontSize = '';
      this.el.promptMain.innerHTML = `
        <span class="listen-badge" role="img" aria-label="听发音，选中文">
          <svg class="ic listen-ic"><use href="#ic-ear"/></svg>
        </span>`;
    } else {
      this.el.promptMain.textContent = q.promptMain;
    }

    // 听音题不再显示副标题（连 Boss 的「全速冲线」也不显示）
    const subText = isListen ? '' : (q.promptSub || (isBoss ? '最后一题，全速冲线！' : ''));
    if (subText) {
      this.el.promptSub.textContent = subText;
      this.el.promptSub.classList.remove('sub-off');
    } else {
      this.el.promptSub.textContent = '';
      this.el.promptSub.classList.add('sub-off');
    }
    this.fitPromptMain();

    // 选项释义现在直接画在 3D 路牌上（见 world/entities.js drawOptionCard），
    // HTML 这一侧不再有可复制的选项文本 —— 唯一来源就是那四块牌子。
    // 计时条复位：新题还在「驶来」阶段，倒计时不启动。
    this._setTimerVisible(false);

    // 题卡入场：旧内容退场不遮挡新题预读
    card.classList.remove('prompt-in');
    void card.offsetWidth;
    card.classList.add('prompt-in');
  }

  /** 倒计时条与数字：只在「停在路牌前」阶段显示 */
  _setTimerVisible(show) {
    if (this._timerShown === show) return;
    this._timerShown = show;
    this.el.timerTrack?.classList.toggle('idle', !show);
    if (this.el.promptTimer) this.el.promptTimer.textContent = show ? this.el.promptTimer.textContent : '--';
  }

  /**
   * 作答阶段切换：'approach'（驶来）/ 'await'（停在栏前，可以跳）/ 'clearing'（正在跨）/ 'resolved'。
   *
   * 现在没有提交按钮了，这个阶段只驱动题卡与计时条的视觉状态：
   * 停在栏前时题卡进入 awaiting 态、计时条亮起，飞过栏时提示「跳！」。
   */
  setAnswerPhase(phase) {
    this._answerPhase = phase;
    const ready = phase === 'await';
    this._setTimerVisible(ready);
    if (this.el.promptCard) {
      this.el.promptCard.classList.toggle('awaiting', ready);
      this.el.promptCard.classList.toggle('clearing', phase === 'clearing');
    }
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

    // 听音题卡片里是图标不是文字，字号自适应没有意义（还会把图标缩掉）
    if (this.el.promptCard?.classList.contains('mode-listen')) return;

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

  showRideTip(text) {
    const tip = document.getElementById('ride-tip');
    if (!tip) return;
    const custom = typeof text === 'string' && text.length > 0;
    tip.textContent = custom
      ? text
      : '← → 换道 · 空格/上滑跳过栏与障碍 · 连吃两星展翼加分 · R 重听';
    tip.classList.remove('hidden');
    clearTimeout(this.rideTipTimer);
    // 挑战模式的提示多一句规则，多留一会儿让人读完
    this.rideTipTimer = setTimeout(() => tip.classList.add('hidden'), custom ? 6500 : 5000);
  }

  updateHud(hud) {
    // 进度只在题号变化时写 DOM（每帧写会打断滚动动画、也浪费排版）
    // 挑战模式有固定的 100 题上限，和普通局一样显示「N / M」
    const progText = `${hud.qNum} / ${hud.qTotal}`;
    if (this._lastProg !== progText) {
      this._lastProg = progText;
      this.el.hudProgress.textContent = progText;
    }

    // 挑战模式的生命 chip：只在 endless 模式出现；数字变化时红/金闪一下
    const endless = Boolean(hud.endless);
    if (this._lastEndless !== endless) {
      this._lastEndless = endless;
      this.el.lifeChip?.classList.toggle('hidden', !endless);
    }
    if (endless) this._updateLives(hud.lives);

    // 星星 / 连击：只在数值增加时闪一下，避免每帧重播动画
    this._pulseOnIncrease(this.el.hudStars, hud.stars, { duration: 420, showDelta: true });
    this._pulseOnIncrease(this.el.hudCombo, hud.combo, { duration: 200 });

    // 比赛时钟：每帧都在走，所以直接写 textContent（不做首帧/变化的判断），
    // 但只在显示串真的变了才写 —— 同一帧重复写会打断 tabular-nums 的排版。
    if (this.el.hudClock) {
      const clockText = formatClock(hud.elapsedSec ?? 0);
      if (this._lastClock !== clockText) {
        this._lastClock = clockText;
        this.el.hudClock.textContent = clockText;
      }
    }
    // 撞到障碍减速中：时钟变橙提醒「你现在在亏时间」，与星星的涨不是一回事
    const slowed = Boolean(hud.slowed);
    if (this._lastSlowed !== slowed) {
      this._lastSlowed = slowed;
      this.el.clockChip?.classList.toggle('is-slow', slowed);
    }

    // 预跳已排队：题卡角标显示「跳过中」，孩子才知道那一下按下去生效了 ——
    // 没有这个反馈，行驶中按跳看起来像没反应，他就会再按一次然后担心。
    const pending = Boolean(hud.pendingJump);
    if (this._lastPending !== pending) {
      this._lastPending = pending;
      this.el.promptCard?.classList.toggle('prejump', pending);
    }

    // 倒计时：宽度按剩余比例回缩，数字显示一位小数。
    // 只在「停在路牌前」显示（见 setAnswerPhase），驶来阶段是空条。
    const tr = Math.round((hud.timeRatio ?? 1) * 100);
    if (this._lastTimer !== tr) {
      this._lastTimer = tr;
      this.el.gateFill.style.width = `${tr}%`;
    }
    const tText = hud.phase === 'await' ? `${(hud.timeLeft ?? 0).toFixed(1)}s` : '--';
    if (this._lastTimerText !== tText) {
      this._lastTimerText = tText;
      if (this.el.promptTimer) this.el.promptTimer.textContent = tText;
    }
    // 剩 3 秒进紧急态：变色 + 脉冲，给一个「该出手了」的强信号
    const urgent = hud.phase === 'await' && (hud.timeLeft ?? 99) <= 3.0;
    if (this._lastUrgent !== urgent) {
      this._lastUrgent = urgent;
      this.el.promptCard?.classList.toggle('time-up', urgent);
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

  }

  /**
   * 挑战模式的生命数字：变化时整颗 chip 变色闪一下。
   * 下降（撞掉一条命）和上升（捡到心）方向相反，不能共用同一种庆祝。
   */
  _updateLives(value) {
    const el = this.el.hudLives;
    if (!el) return;
    const next = Math.max(0, Number(value) || 0);
    const prev = el.dataset.val === undefined ? null : Number(el.dataset.val);
    el.dataset.val = String(next);
    const chip = this.el.lifeChip;
    // 只剩 1 条命时让心形呼吸：这是「再错一次就结束」的唯一提示
    chip?.classList.toggle('is-low', next <= 1);
    if (prev === next) return;
    el.textContent = String(next);
    if (prev === null || !chip) return;
    chip.classList.remove('is-up', 'is-down');
    void chip.offsetWidth;
    chip.classList.add(next > prev ? 'is-up' : 'is-down');
    clearTimeout(chip._lifeTimer);
    chip._lifeTimer = setTimeout(() => chip.classList.remove('is-up', 'is-down'), 700);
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

  /**
   * 答题/撞击反馈胶囊。
   *
   * 撞栏、撞障碍、超时都走这里（飘字只留给加分）：一条短句 + 图标 + 一句
   * 可选的操作提示。以前「错」有三种外观（飘长句 / 另一套横幅 / 无），
   * 玩家得重新学一次才知道是什么意思。
   *
   * @param {object} fb
   * @param {boolean} fb.correct
   * @param {'hit'|'time'} [fb.tone]  撞（暗红 + 屏幕边缘闪）/ 超时（琥珀）
   * @param {string} [fb.icon]        主题图标（bolt 撞、stopwatch 超时）
   * @param {string} fb.title         短句，≤6 个字
   * @param {string} [fb.detail]      第二行说明，空则收起
   */
  showFeedback({ correct, title, detail = '', tone = '', icon = '' }) {
    const banner = this.el.feedbackBanner;
    banner.classList.remove('hidden', 'wrong', 'right', 'tone-hit', 'tone-time');
    banner.classList.add(correct ? 'right' : 'wrong');
    if (tone) banner.classList.add(`tone-${tone}`);
    // 色觉障碍友好：保留有魅力的庆祝表情（Appeal），同时叠加 ✓/✗ 图标，
    // 使「对/错」在灰度或色盲下依然可辨——不依赖颜色单一通道。
    const fbIcon = correct ? 'ic-star' : (icon || 'ic-bolt');
    this.el.feedbackEmoji.innerHTML = `<svg class="ic"><use href="#${fbIcon}"/></svg>`;
    // ✓/✗ 用矢量图标（与全站图标系统一致），不依赖 emoji 字体渲染
    const mark = correct ? 'ic-check' : 'ic-cross';
    this.el.feedbackMark.innerHTML = `<svg class="ic"><use href="#${mark}"/></svg>`;
    this.el.feedbackMark.className = `feedback-mark ${correct ? 'ok' : 'no'}`;
    this.el.feedbackTitle.textContent = title;
    this.el.feedbackDetail.textContent = detail;
    this.el.feedbackDetail.classList.toggle('is-none', !detail);

    // 撞击的第二通道：屏幕边缘闪一下。只用文字说「撞了」太慢，
    // 孩子先看到画面红了，再读到字。
    if (!correct && tone === 'hit') this.showImpactFlash();

    // 撞击会把本题计时清零（可以重新想）：让计时条亮一下，
    // 孩子才看得出「时间回来了」，而不是以为进度条出了 bug。
    if (!correct && this.el.gateFill) {
      const fill = this.el.gateFill;
      fill.classList.remove('refill');
      void fill.offsetWidth;
      fill.classList.add('refill');
    }

    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, correct ? 1400 : (detail ? 1800 : 1300));
  }

  /** 撞击时屏幕边缘的一次暗红脉冲（solo 专用：对战分屏下两边会互相干扰） */
  showImpactFlash() {
    const flash = this.el.impactFlash;
    if (!flash) return;
    // 防连闪（WCAG 2.3.1）：连续撞栏时最多 1.6 次/秒。
    // 不加冷却的话，快速连撞会让边缘红脉冲变成频闪。
    const now = performance.now();
    if (now - (this._lastFlash || 0) < 650) return;
    this._lastFlash = now;
    flash.classList.remove('is-on');
    void flash.offsetWidth;
    flash.classList.add('is-on');
    clearTimeout(this.impactFlashTimer);
    this.impactFlashTimer = setTimeout(() => flash.classList.remove('is-on'), 420);
  }

  /** 完整绝招的名字横幅：一颗闪电 + 星级 + 绝招名，1.1 秒后自动消失 */
  showUltimateBanner(fx) {
    if (!fx) return;
    const layer = document.getElementById('fx-layer');
    if (!layer) return;
    const tier = Math.max(1, Math.min(5, fx.tier || 1));
    const color = `#${(fx.accent || 0xffffff).toString(16).padStart(6, '0')}`;
    const el = document.createElement('div');
    el.className = `ult-banner tier-${tier}`;
    el.style.setProperty('--ult-color', color);
    const stars = Array.from({ length: tier }, () => '<svg class="ic"><use href="#ic-star"/></svg>').join('');
    el.innerHTML = `
      <span class="ult-banner-kicker">
        <svg class="ic"><use href="#ic-bolt"/></svg>
        绝招
      </span>
      <span class="ult-banner-name">${fx.name}</span>
      <span class="ult-banner-stars">${stars}</span>
    `;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  /**
   * 完整绝招的屏幕染色。3 星起才有，5 星最亮也只到 18%：
   * 题卡必须始终可读，而且不参与任何玩法。
   */
  showUltimateFlash(fx) {
    if (!fx) return;
    // 对战分屏：两边同时闪会互相干扰，直接不放屏幕层
    if (document.body.classList.contains('is-duel')) return;
    if (this.store.reducedMotion || document.documentElement.classList.contains('reduce-motion')) return;
    const flash = document.getElementById('ult-flash');
    if (!flash) return;
    const now = performance.now();
    // WCAG 2.3.1：屏幕闪光最多约 1 次/秒
    if (now - (this._lastUltFlash || 0) < 900) return;
    const tier = Math.max(1, Math.min(5, fx.tier || 1));
    if (tier < 3) return;
    this._lastUltFlash = now;
    const color = `#${(fx.flash || fx.accent || 0xffffff).toString(16).padStart(6, '0')}`;
    flash.style.setProperty('--ult-color', color);
    flash.style.setProperty('--ult-alpha', String([0, 0, 0, 0.1, 0.14, 0.18][tier]));
    flash.classList.remove('is-on');
    void flash.offsetWidth;
    flash.classList.add('is-on');
    clearTimeout(this._ultFlashTimer);
    this._ultFlashTimer = setTimeout(() => flash.classList.remove('is-on'), 360);

    // 3 星起再叠一层漫画放射线：屏幕级的「放大了」，比单纯染色烈得多
    const lines = document.getElementById('ult-lines');
    if (lines && tier >= 3) {
      lines.style.setProperty('--ult-color', color);
      lines.style.setProperty('--ult-lines-alpha', String([0, 0, 0, 0.34, 0.42, 0.5][tier]));
      lines.classList.remove('is-on');
      void lines.offsetWidth;
      lines.classList.add('is-on');
      clearTimeout(this._ultLinesTimer);
      this._ultLinesTimer = setTimeout(() => lines.classList.remove('is-on'), 600);
    }
  }

  /** 引擎回调：连击/冲刺门的完整绝招 —— 横幅 + 屏幕层 */
  onUltimate(fx, isBoss) {
    if (!fx) return;
    this.showUltimateBanner(fx, isBoss);
    this.showUltimateFlash(fx);
  }

  showFloatingText(text, color = '#ffd166') {
    const fx = document.getElementById('fx-layer');
    const el = document.createElement('div');
    el.className = 'float-pop';
    el.style.color = color;
    el.textContent = text;
    // 长句（「撞上了！换条道再跳」）不往上飘：上飘会撞进题卡被糊掉，
    // 而且长句本来就该停住让人读完。短的加分飘字保持原来的抛物线。
    if (text.length > 8) el.classList.add('float-pop--long');
    fx.appendChild(el);
    setTimeout(() => el.remove(), text.length > 8 ? 1500 : 1100);
  }

  showResult(res) {
    this.lastPlayedWorld = res.worldCfg;
    const endless = Boolean(res.endless);

    document.querySelector('.result-card')?.classList.remove('is-duel');
    this.renderDuelResult(null);

    if (endless) {
      // 挑战模式的主指标不是星级，而是「走到第几题」（100 题走满 = 通关）
      const answered = res.totalQuestions ?? 0;
      const best = res.endlessBest || {};
      const newRecord = Boolean(best.isBest && best.prevBest > 0);
      this.el.resultTitle.textContent = res.challengeClear
        ? `挑战成功！${res.totalQuestions ?? ENDLESS_QUESTIONS} 题全部走完`
        : newRecord
          ? `新纪录！走到第 ${answered} 题`
          : `走到第 ${answered} 题`;
      this.el.resultEndless?.classList.remove('hidden');
      this.renderEndless(res);
    } else {
      this.el.resultTitle.textContent = res.ratingStars === 3
        ? '太棒啦！满星通关！'
        : res.ratingStars === 2 ? '表现超赞！' : '顺利完成！';
      this.el.resultEndless?.classList.add('hidden');
    }

    if (this.el.resStarBreakdown) {
      this.el.resStarBreakdown.textContent = `答题 +${res.answerStars ?? 0} ⭐ · 赛道 +${res.roadStars ?? 0} ⭐`;
    }

    const summary = document.getElementById('learning-summary');
    summary.hidden = endless;
    const history = res.history || [];
    const recalled = new Set(history.filter(h => h.mode === 'zh_word' && h.correct).map(h => h.wordItem.id));
    const reviewed = new Set(history.filter(h => h.correct).map(h => h.wordItem.id));
    const missed = history.filter(h => h.unverified).length;
    summary.textContent = [reviewed.size && `复习答对 ${reviewed.size} 词`,
      recalled.size && `其中看中文选英文 ${recalled.size} 词`, missed && `未验证 ${missed} 题`].filter(Boolean).join('  ·  ') || '再听一遍，下次试试自己选';
    const finish = document.getElementById('btn-result-home');
    finish.classList.toggle('finish-daily', !endless && !res.drill);
    if (!endless && !res.drill && this.store.dailyDone) this.el.resultTitle.textContent = '今日复习完成！';
    this.renderRank(endless ? null : res.rank);
    this.renderMistakes(res.history || []);

    if (this.el.resTime) {
      this.el.resTime.textContent = formatClock(res.elapsedSec ?? 0);
    }

    this.showScreen('result');
    this.playResultAnimations(res);

    // 破纪录才放烟花（首局不放：人人都是第一的时候烟花就不值钱了）。
    // 挑战模式走满 100 题必须庆祝 —— 那是通关，不是「又刷了个纪录」。
    const celebrate = endless
      ? Boolean(res.challengeClear || (res.endlessBest?.isBest && res.endlessBest?.prevBest > 0))
      : Boolean(res.rank && res.rank.isBest && res.rank.total > 1);
    if (celebrate) this.fireworks.play();
    else this.fireworks.stop();
  }

  /** 挑战模式结算三格：完成题数 / 答对 / 最远纪录 */
  renderEndless(res) {
    const best = res.endlessBest || {};
    if (this.el.reSurvived) this.el.reSurvived.textContent = String(res.totalQuestions ?? 0);
    if (this.el.reCorrect) this.el.reCorrect.textContent = String(res.correctCount ?? 0);
    if (this.el.reBest) {
      this.el.reBest.textContent = String(best.best ?? res.totalQuestions ?? 0);
      this.el.reBest.classList.toggle('is-new', Boolean(best.isBest && best.prevBest > 0));
    }
  }

  /**
   * 双人对战结算：两侧各一行（用时 · 完成/进度），胜者高亮。
   * 单人结算只走 showResult；这里单独一套，避免星级与个人榜在对战里出现。
   */
  showDuelResult(result) {
    document.getElementById('learning-summary').hidden = true;
    document.getElementById('btn-result-home').classList.remove('finish-daily');
    const players = result?.players || [];
    const winner = players[result?.winner] || players[0];

    document.querySelector('.result-card')?.classList.add('is-duel');
    this.el.resultEndless?.classList.add('hidden');
    this.el.resultTitle.textContent = `${winner?.name || '玩家 1'} 获胜！`;
    this.el.resultStarsRow.innerHTML = '';
    if (this.el.resCorrect) this.el.resCorrect.textContent = `${winner?.correct ?? 0} / ${winner?.total ?? 0}`;
    const points = document.getElementById('res-points-num');
    if (points) points.textContent = '+0';
    if (this.el.resStarBreakdown) {
      this.el.resStarBreakdown.textContent = `共 ${result?.count ?? 0} 题 · 同一套题，两边顺序不同`;
    }
    if (this.el.resTime) {
      this.el.resTime.textContent = formatClockMs(winner?.timeMs || 0);
    }

    this.renderDuelResult(result);
    this.renderRank(null);
    this.renderMistakes([]);

    this.showScreen('result');
    const card = document.querySelector('.result-card');
    if (card) {
      card.classList.remove('result-in');
      void card.offsetWidth;
      card.classList.add('result-in');
    }
    this.fireworks.play();
  }

  renderDuelResult(result) {
    const box = this.el.resultDuel;
    const body = this.el.duelResultBody;
    if (!box || !body) return;
    if (!result || !result.players?.length) {
      box.classList.add('hidden');
      body.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');

    const frag = document.createDocumentFragment();
    for (const p of result.players) {
      const li = document.createElement('div');
      const isWin = p.side === result.winner;
      li.className = `duel-row${isWin ? ' is-winner' : ''}`;
      li.innerHTML = `
        <span class="dr-flag">${isWin ? '🏆' : ''}</span>
        <span class="dr-name"><span class="dr-dot" style="--c:${p.side === 0 ? '#38b6ff' : '#ff9f1c'}"></span>${p.name}</span>
        <span class="dr-time">${p.finished ? formatClockMs(p.timeMs) : `${p.progress}/${p.total} 题`}</span>
        <span class="dr-sub">${p.finished ? '完成' : '未完成'}</span>
      `;
      frag.appendChild(li);
    }
    body.replaceChildren(frag);
  }

  /**
   * 排名条：本局耗时在个人榜（历史所有局）里的位置。
   *
   * 首答正确数优先，同分再比较耗时。
   */
  renderRank(rank) {
    const box = this.el.resultRank;
    if (!box) return;
    if (!rank || !rank.total) {
      box.classList.add('hidden');
      this.renderTopList(null);
      return;
    }
    box.classList.remove('hidden');

    const hero = rank.isBest && rank.total > 1;
    box.classList.toggle('is-best', hero);
    this.el.rankLabel.textContent = hero ? '刷新纪录！' : '首答排名';
    this.el.rankPos.textContent = `#${rank.rank}`;
    // 排行榜按速度档分开（1 档不能和 3 档比耗时），这里把档位说清楚
    const tierName = rank.speed === 'legacy' ? '旧纪录' : getSpeedTier(rank.speed).name;
    this.el.rankOf.textContent = `共 ${rank.total} 局 · ${tierName}`;
    this.el.rankBest.textContent =
      rank.best != null ? `最高答对 ${rank.best} 题` : '首局纪录';
    // 冠军用奖杯、其余用奖牌：形状差异让「第几名」不靠颜色也能看懂
    const use = box.querySelector('.rank-ic use');
    if (use) use.setAttribute('href', hero ? '#ic-trophy' : '#ic-medal');

    this.renderTopList(rank);
  }

  /**
   * 榜上前 5：每行「#名次 · 耗时 · 答对数」。
   *
   * 本局那一条高亮并在行尾标出「This ride」——孩子一眼能看出自己刚
   * 插到了第几位、比谁快、比谁慢。名次沿用 store 的口径（同耗时并列），
   * 所以榜上可能出现两个 #2，这是真实的，不为了好看去补假顺序。
   * 本局掉出前 5 时列表照常显示，只是没有标记项；顶部排名条仍有总名次。
   * 只有一局时不显示（首局没有对手可列）。
   */
  renderTopList(rank) {
    const box = this.el.resultTop;
    const list = this.el.topList;
    if (!box || !list) return;

    box.open = false;
    const rows = rank?.top || [];
    if (rank?.total < 2 || rows.length < 2) {
      box.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');

    const frag = document.createDocumentFragment();
    for (const r of rows) {
      const li = document.createElement('li');
      li.className = `top-row${r.isThis ? ' is-this' : ''}${r.rank === 1 ? ' is-first' : ''}`;
      // 旧存档可能没有 total：宁可只写答对数，也不要摆出「12/」这种半截值
      const correctText = r.total ? `${r.correct}/${r.total}` : String(r.correct);
      // 标记位每行都写同样的字、只把非本局那条藏起来（visibility:hidden）：
      // 宽度由内容自己撑开，5 行的耗时列和答对数列才能对齐成直线。
      // 若只在带标记的行放文字，那一行会把数字往左挤，读起来像两张表。
      // 藏起来的那些对读屏也应该消失，否则会念出 4 遍「This ride」。
      const flagHidden = r.isThis ? '' : ' aria-hidden="true"';
      li.innerHTML = `
        <span class="top-rank">#${r.rank}</span>
        <span class="top-time">${correctText}</span>
        <span class="top-correct">${formatClockMs(r.timeMs)}</span>
        <span class="top-flag"${flagHidden}>本局</span>
      `;
      frag.appendChild(li);
    }
    list.replaceChildren(frag);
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
      if (h.correct || h.unverified) continue;
      const id = h.wordItem.id;
      // 保留最近一次（更能反映当前掌握状态）
      seen.set(id, h);
    }
    this.roundMistakes = [...seen.keys()];
    const wrong = [...seen.values()];

    const box = this.el.rmBox;
    const btn = this.el.btnDrill;

    box.classList.toggle('hidden', wrong.length === 0);
    btn.classList.toggle('hidden', wrong.length === 0);
    if (!wrong.length) return;

    btn.querySelector('span').textContent = `再练本局 ${wrong.length} 个错词`;
    this.el.rmCount.textContent = String(wrong.length);
    this.el.rmList.innerHTML = '';
    // 最多展示 6 条，超出折叠为「还有 N 个」，避免结算卡过长
    wrong.slice(0, 6).forEach((h) => {
      const li = document.createElement('li');
      li.className = 'rm-item';
      const w = h.wordItem;
      const picked = h.picked && h.picked !== w.word && h.picked !== w.zh ? h.picked : '';
      li.innerHTML = `
        <button class="rm-say" aria-label="朗读 ${w.word}"><svg class="ic"><use href="#ic-sound"/></svg></button>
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
      li.textContent = `还有 ${wrong.length - 6} 个错词`;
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

    // 摘要行：本局收集到的星星（货币，不参与排名）
    const pointsEl = document.getElementById('res-points-num') || this.el.resPoints;
    if (pointsEl) {
      const target = res.collectedStars ?? 0;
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

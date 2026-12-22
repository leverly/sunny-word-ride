// WebAudio 全程序化童趣音效 + 欢快 BGM + 清晰英语单词朗读
//
// 混音架构（四级优先级）：
//   语音朗读(0dB 基准) > 核心交互 SFX(-4~-6dB) > 环境音 > BGM(-12~-16dB)
// 播报语音时 BGM 自动闪避（ducking）6–8dB，播完平滑回升。
// 三路（语音 / SFX / BGM）各自独立可调，符合 three-channel 规范。

// 复用的 <audio> 上限：一局最多预加载 20 多条，留足余量但不无限增长。
const AUDIO_CACHE_MAX = 64;

// ── TTS 音色挑选 ────────────────────────────────────────────────
// 词库录音统一是 Edge TTS 的 en-GB 女声（Sonia）。只有录音放不出来时才会
// 退回浏览器 TTS，这时也必须挑一个女声，否则一局里会突然冒出 Daniel /
// 「Google UK English Male」之类的男声，音色忽男忽女。
// 注意 "Female" 里也含 "male"，所以判断男声时必须排除 female。
const UK_FEMALE_TTS = /(female|samantha|sonia|serena|kate|martha|hazel|libby|moira|tessa|stephanie|fiona|emily)/i;
const MALE_TTS = /(daniel|alex|fred|ralph|oliver|arthur|rishi|aaron|george|mark|david|james|tom|male)/i;

function isMaleVoice(v) {
  const name = String(v?.name || '');
  return MALE_TTS.test(name) && !/female/i.test(name);
}

/** 在英文音色里挑最接近录音的那个女声；只有全是男声时才退回男声。 */
function pickEnglishFemaleVoice(voices) {
  const scored = voices
    .filter((v) => /^en/i.test(String(v?.lang || '')))
    .map((v) => {
      const name = String(v.name || '');
      const gb = /en[-_]GB/i.test(String(v.lang || ''));
      let score;
      if (isMaleVoice(v)) score = 90; // 英文男声：最后兜底
      else if (gb && UK_FEMALE_TTS.test(name)) score = 0; // Sonia / Serena / Kate …
      else if (gb) score = 1; // 其它 en-GB（多为女声）
      else if (UK_FEMALE_TTS.test(name)) score = 2; // en-US 等女声
      else score = 3;
      return { score, v };
    })
    .sort((a, b) => a.score - b.score);
  return scored.length ? scored[0].v : null;
}

export class SoundManager {
  constructor(enabled = true, volumes = {}) {
    this.enabled = enabled;
    this.vol = {
      master: 1,
      voice: 1,
      sfx: 1,
      bgm: 1,
      ...volumes,
    };
    this.ctx = null;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmFever = false;
    this.starPitchIdx = 0;
    this.enVoice = null;
    this.speakAudio = null;
    // 当前这段朗读的收尾回调：被打断时也要调用，让排队等它的补读继续走
    this._speakDone = null;
    // 当前朗读挂上的事件解绑函数（复用的 <audio> 不能把监听器留到下一段）
    this._speakDetach = null;
    // 复用 <audio>：同一道题自动重读 3 遍、错题本重听都走缓存，
    // 避免每次都重新下载/解码，开念时间更接近题面出现的时间。
    this._audioCache = new Map();
    // ducking：语音播放期间 BGM 增益系数
    this.duck = 1;
    this.duckTarget = 1;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || !voices.length) return;
      this.enVoice = pickEnglishFemaleVoice(voices);
    };
    pick();
    // Chrome 首次 getVoices() 常常返回空数组，等 voiceschanged 再选一次
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', pick);
    } else {
      window.speechSynthesis.onvoiceschanged = pick;
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!on) {
      this.stopBgm();
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      this._stopSpeakAudio();
    }
  }

  /** 三路独立音量：channel = 'voice' | 'sfx' | 'bgm'，value 0..1 */
  setVolume(channel, value) {
    if (!(channel in this.vol)) return;
    this.vol[channel] = Math.max(0, Math.min(1, Number(value) || 0));
    if (channel === 'bgm' && this.bgmTimer && this.vol.bgm === 0) this.stopBgm();
  }

  getVolume(channel) {
    return this.vol[channel] ?? 1;
  }

  _sfxGain() {
    return this.enabled ? this.vol.master * this.vol.sfx : 0;
  }

  _bgmGain() {
    return this.enabled ? this.vol.master * this.vol.bgm * this.duck : 0;
  }

  /**
   * 单音发声。
   * @param {string} channel 'sfx' | 'bgm' —— 决定走哪一路音量
   */
  _tone(freq, dur, type = 'sine', vol = 0.14, delay = 0, slideTo = null, channel = 'sfx') {
    if (!this.enabled) return;
    const g = channel === 'bgm' ? this._bgmGain() : this._sfxGain();
    if (g <= 0) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + dur);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol * g, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playClick() {
    this._tone(580, 0.07, 'sine', 0.12, 0, 760);
  }

  playLane() {
    this._tone(360, 0.08, 'triangle', 0.11, 0, 540);
  }

  playJump() {
    this._tone(260, 0.19, 'sine', 0.15, 0, 620);
  }

  playRamp() {
    this._tone(330, 0.22, 'triangle', 0.16, 0, 880);
    this._tone(523, 0.20, 'sine', 0.12, 0.08, 1046);
  }

  playStar(pair = false) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const f = scale[this.starPitchIdx % scale.length];
    this.starPitchIdx++;
    if (pair) this._tone(f * 1.5, 0.26, 'sine', 0.11, 0.075);
    this._tone(f, 0.13, 'sine', 0.13);
    this._tone(f * 2, 0.09, 'triangle', 0.05, 0.02);
  }

  playCorrect(combo = 1) {
    this.starPitchIdx = 0;
    // 连击沿半音阶上行，上限 +8 半音，避免高频刺耳
    const semis = Math.min(8, Math.max(1, combo) - 1);
    const mul = Math.pow(2, semis / 12);
    this._tone(523.25 * mul, 0.13, 'triangle', 0.16, 0);
    this._tone(659.25 * mul, 0.13, 'triangle', 0.16, 0.08);
    this._tone(783.99 * mul, 0.24, 'sine', 0.18, 0.16);
    this._tone(1046.5 * mul, 0.28, 'sine', 0.12, 0.22);
  }

  /**
   * 绝招音效：一声上滑 + 一串越贵越厚的和弦。
   * 和 playCorrect 同时响，所以音量压得比答对音更低，避免糊成一片。
   */
  playUltimate(tier = 1) {
    const t = Math.max(1, Math.min(5, tier));
    // 起手：短促上滑（像能量聚拢）
    this._tone(220 + t * 30, 0.16, 'triangle', 0.08, 0, 660 + t * 90);
    // 和弦：3 星起加一颗，5 星满 5 颗；越贵越亮但不刺耳
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    const count = 2 + t;
    for (let i = 0; i < count; i++) {
      this._tone(
        notes[i % notes.length],
        0.18 + i * 0.015,
        i > 2 ? 'sine' : 'triangle',
        0.07,
        0.1 + i * 0.045,
      );
    }
  }

  playWrong() {
    // Gentle, non-scary wooden boop-boop（禁用刺耳蜂鸣/报警音）
    this._tone(330, 0.14, 'sine', 0.13, 0, 260);
    this._tone(250, 0.18, 'sine', 0.12, 0.13, 210);
  }

  playFever() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this._tone(n, 0.2, 'triangle', 0.13, i * 0.06));
  }

  playBoostPad() {
    this._tone(420, 0.22, 'triangle', 0.15, 0, 1120);
  }

  playDash() {
    this._tone(320, 0.18, 'triangle', 0.15, 0, 960);
    this._tone(640, 0.14, 'sine', 0.12, 0.04, 1280);
  }

  playConeJump() {
    this._tone(659, 0.1, 'sine', 0.14, 0);
    this._tone(988, 0.16, 'triangle', 0.14, 0.07);
  }

  /** 宠物发射冰冻光圈：一声上滑的冰晶「叮——」 */
  playFreezeCast() {
    this._tone(880, 0.16, 'sine', 0.13, 0, 1560);
    this._tone(1320, 0.22, 'triangle', 0.08, 0.06, 1760);
  }

  /** 冰环命中：先闷一下（冻结的重量）再脆一下（冰裂），高频音量压得很低 */
  playFreezeHit() {
    this._tone(300, 0.2, 'sine', 0.13, 0, 150);
    this._tone(1600, 0.1, 'triangle', 0.06, 0.04);
    this._tone(2100, 0.26, 'sine', 0.05, 0.1, 900);
  }

  playItemPickup() {
    this._tone(660, 0.09, 'triangle', 0.13, 0);
    this._tone(880, 0.12, 'sine', 0.13, 0.06);
    this._tone(1174, 0.16, 'sine', 0.1, 0.12);
  }

  playRoadblock() {
    this._tone(260, 0.12, 'square', 0.1, 0, 180);
    this._tone(390, 0.16, 'triangle', 0.1, 0.08, 250);
  }

  playBombDrop() {
    this._tone(520, 0.1, 'triangle', 0.11, 0, 280);
    this._tone(220, 0.18, 'sine', 0.1, 0.06, 130);
  }

  playBombHit() {
    this._tone(95, 0.22, 'sawtooth', 0.14, 0, 55);
    this._tone(180, 0.26, 'square', 0.1, 0.03, 70);
  }

  /** 挑战模式捡到生命：温暖的三连上行，和星星的清脆声区分开 */
  playLife() {
    this._tone(587.33, 0.12, 'triangle', 0.15, 0);
    this._tone(783.99, 0.12, 'triangle', 0.14, 0.08);
    this._tone(1174.66, 0.2, 'sine', 0.09, 0.16);
  }

  playCountdown(go = false) {
    if (go) {
      this._tone(784, 0.24, 'triangle', 0.18, 0, 1046);
    } else {
      this._tone(440, 0.12, 'sine', 0.14);
    }
  }

  playWin() {
    const fanfare = [
      [523.25, 0],
      [659.25, 0.12],
      [783.99, 0.24],
      [1046.5, 0.38],
      [783.99, 0.54],
      [1046.5, 0.68],
    ];
    fanfare.forEach(([f, d]) => this._tone(f, 0.26, 'triangle', 0.16, d));
  }

  startBgm(fever = false) {
    this.bgmFever = fever;
    if (!this.enabled || this.vol.bgm <= 0) return;
    if (this.bgmTimer) return;
    this.unlock();

    // Bouncy, sunny kids pentatonic loop
    const melody = [523, 659, 784, 659, 880, 784, 659, 587, 523, 587, 659, 784, 880, 1046, 880, 784];
    const bass = [261, 0, 196, 0, 220, 0, 196, 0, 174, 0, 196, 0, 220, 0, 196, 0];

    const tick = () => {
      if (!this.enabled) return;
      // duck 平滑跟随 target（每 tick 逼近一步，约 200ms 完成）
      this.duck += (this.duckTarget - this.duck) * 0.35;
      const idx = this.bgmStep % melody.length;
      const mul = this.bgmFever ? 1.122 : 1.0; // shift up a whole tone in Fever!
      this._tone(melody[idx] * mul, 0.14, 'sine', 0.042, 0, null, 'bgm');
      if (bass[idx]) this._tone(bass[idx] * mul, 0.18, 'triangle', 0.036, 0, null, 'bgm');
      this.bgmStep++;
      const stepMs = this.bgmFever ? 185 : 230;
      this.bgmTimer = setTimeout(tick, stepMs);
    };
    tick();
  }

  setBgmFever(fever) {
    this.bgmFever = fever;
  }

  stopBgm() {
    if (this.bgmTimer) {
      clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.duck = 1;
    this.duckTarget = 1;
  }

  /**
   * 朗读一个词。
   * 优先播放词库里的真实录音（英音 MP3），没有录音时才退回浏览器 TTS。
   * 播放期间 BGM 自动闪避，保证语音清晰无遮挡。
   *
   * 返回 Promise，在「这一段念完 / 被掐断 / 出错」时 resolve。
   * 引擎靠它把「再读一遍」排在上一遍真正播完之后 —— 用固定定时器补读会把
   * 长短语（tourist information centre 有 2.2 秒）拦腰截断。
   */
  speak(text, audioPath) {
    if (!this.enabled || !text) return Promise.resolve();
    if (this.vol.master * this.vol.voice <= 0) return Promise.resolve();

    // 收掉上一段：它的 Promise 会立刻 resolve，避免调用方永远等下去
    this._stopSpeakAudio();

    this.duckTarget = 0.42; // ≈ -7.5dB 闪避

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (this._speakDone === done) this._speakDone = null;
        if (this._speakDetach) {
          try { this._speakDetach(); } catch { /* ignore */ }
          this._speakDetach = null;
        }
        this.duckTarget = 1;
        resolve();
      };
      this._speakDone = done;

      if (audioPath) {
        try {
          const audio = this._getAudio(audioPath);
          audio.volume = Math.min(1, this.vol.master * this.vol.voice);
          this.speakAudio = audio;
          // 复用的元素可能是上一遍停在结尾的那一个：先归零再播
          try { audio.pause(); audio.currentTime = 0; } catch { /* ignore */ }

          const onEnd = () => {
            if (this.speakAudio === audio) this.speakAudio = null;
            done();
          };
          const onError = () => {
            // 只有录音本身坏了（404 / 解码失败）才补 TTS
            if (settled) return;
            if (this.speakAudio === audio) this.speakAudio = null;
            this._speakTts(text, done);
          };
          audio.addEventListener('ended', onEnd);
          audio.addEventListener('error', onError);
          this._speakDetach = () => {
            audio.removeEventListener('ended', onEnd);
            audio.removeEventListener('error', onError);
          };

          audio.play().catch((err) => {
            // 关键：换题时 _stopSpeakAudio() 会 pause + currentTime = 0，
            // 这会让我们自己还没完成的 play() 以 AbortError 拒绝。
            // 旧逻辑在这里无脑退回 TTS —— 于是上一题的词被另一种音色念出来，
            // 而且正好卡在下一题出现之后（「音色忽男忽女 + 慢半拍」）。
            // 被打断 / 已被下一段接手：什么都不做。
            if (settled || this.speakAudio !== audio) return;
            const name = err && err.name;
            if (name === 'NotSupportedError') {
              // 录音格式真的放不了：退 TTS
              this._speakTts(text, done);
              return;
            }
            // AbortError（被打断）/ NotAllowedError（自动播放限制）：
            // 静默收尾。换音色硬念只会让音色更乱。
            done();
          });
          return;
        } catch {
          // 落到下面的 TTS 分支
        }
      }

      this._speakTts(text, done);
    });
  }

  /** 预加载即将出现的单词录音（提前下载，题面出现时开念更快） */
  preloadAudio(paths) {
    if (typeof window === 'undefined' || !Array.isArray(paths)) return;
    for (const p of paths) {
      if (!p) continue;
      try { this._getAudio(p); } catch { /* ignore */ }
    }
  }

  /** 复用 / 缓存一个 <audio>：同一单词重读不必重新下载解码 */
  _getAudio(audioPath) {
    const key = encodeURI(audioPath);
    let audio = this._audioCache.get(key);
    if (audio) {
      // LRU：挪到队尾
      this._audioCache.delete(key);
      this._audioCache.set(key, audio);
      return audio;
    }
    audio = new Audio(key);
    audio.preload = 'auto';
    this._audioCache.set(key, audio);
    if (this._audioCache.size > AUDIO_CACHE_MAX) {
      // 淘汰最久没用的；绝不淘汰正在播的那一个
      const victim = [...this._audioCache.keys()].find(
        (k) => this._audioCache.get(k) !== this.speakAudio,
      );
      if (victim) {
        const el = this._audioCache.get(victim);
        this._audioCache.delete(victim);
        try { el.pause(); el.src = ''; } catch { /* ignore */ }
      }
    }
    return audio;
  }

  _stopSpeakAudio() {
    const finish = this._speakDone;
    this._speakDone = null;
    if (this._speakDetach) {
      try { this._speakDetach(); } catch { /* ignore */ }
      this._speakDetach = null;
    }
    if (this.speakAudio) {
      try {
        this.speakAudio.pause();
        this.speakAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.speakAudio = null;
    }
    // 音频和 TTS 是两个独立出口：只停 mp3 的话，上一段 TTS 会继续在后台
    // 念，等它开口时屏幕上已经是下一题了。这里一并掐掉。
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    if (finish) finish();
  }

  /** 主动停止朗读（暂停 / 结束一局时调用），不留下任何还在念的尾巴 */
  cancelSpeak() {
    this._stopSpeakAudio();
    this.duckTarget = 1;
  }

  _speakTts(text, done) {
    const finish = done || (() => { this.duckTarget = 1; });
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      finish();
      return;
    }
    try {
      const synth = window.speechSynthesis;
      // 有些浏览器 onvoiceschanged 不一定按时触发；真到要念的时候还没选到声音，
      // 就在这一刻再挑一次，避免浏览器拿默认音色（很多机器默认就是男声）。
      if (!this.enVoice && typeof synth.getVoices === 'function') {
        const voices = synth.getVoices();
        if (voices && voices.length) this.enVoice = pickEnglishFemaleVoice(voices);
      }
      // 只在真有东西在念/排队时才 cancel：Chrome 里 cancel() 之后
      // 同一 tick 的 speak() 有概率永远不开口（听起来就是「没声音」）。
      if (synth.speaking || synth.pending) synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-GB'; // 与录音的英音保持一致
      if (this.enVoice) utter.voice = this.enVoice;
      utter.rate = 0.92;
      utter.pitch = 1.02;
      utter.volume = Math.min(1, this.vol.master * this.vol.voice);
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
    } catch {
      finish();
    }
  }
}

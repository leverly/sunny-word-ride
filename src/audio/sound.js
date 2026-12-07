// WebAudio 全程序化童趣音效 + 欢快 BGM + 清晰英语单词朗读
//
// 混音架构（四级优先级）：
//   语音朗读(0dB 基准) > 核心交互 SFX(-4~-6dB) > 环境音 > BGM(-12~-16dB)
// 播报语音时 BGM 自动闪避（ducking）6–8dB，播完平滑回升。
// 三路（语音 / SFX / BGM）各自独立可调，符合 three-channel 规范。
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
    // ducking：语音播放期间 BGM 增益系数
    this.duck = 1;
    this.duckTarget = 1;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      // 词表是剑桥英音，优先 en-GB，再退回任意英文
      this.enVoice =
        voices.find((v) => /en-GB/i.test(v.lang) && /Sonia|Daniel|Serena|Google UK English/i.test(v.name)) ||
        voices.find((v) => /en-GB/i.test(v.lang)) ||
        voices.find((v) => /en-US/i.test(v.lang) && /Samantha|Aria|Jenny/i.test(v.name)) ||
        voices.find((v) => /^en/i.test(v.lang)) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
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

  playStar() {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const f = scale[this.starPitchIdx % scale.length];
    this.starPitchIdx++;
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
        this.duckTarget = 1;
        resolve();
      };
      this._speakDone = done;

      if (audioPath) {
        try {
          const audio = new Audio(encodeURI(audioPath));
          audio.volume = Math.min(1, this.vol.master * this.vol.voice);
          this.speakAudio = audio;
          audio.addEventListener('ended', done);
          audio.addEventListener('error', done);
          audio.play().catch(() => {
            if (this.speakAudio === audio) this.speakAudio = null;
            this._speakTts(text, done);
          });
          return;
        } catch {
          // 落到下面的 TTS 分支
        }
      }

      this._speakTts(text, done);
    });
  }

  _stopSpeakAudio() {
    const finish = this._speakDone;
    this._speakDone = null;
    if (this.speakAudio) {
      try {
        this.speakAudio.pause();
        this.speakAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.speakAudio = null;
    }
    if (finish) finish();
  }

  _speakTts(text, done) {
    const finish = done || (() => { this.duckTarget = 1; });
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      finish();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-GB'; // 与录音的英音保持一致
      if (this.enVoice) utter.voice = this.enVoice;
      utter.rate = 0.92;
      utter.pitch = 1.02;
      utter.volume = Math.min(1, this.vol.master * this.vol.voice);
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    } catch {
      finish();
    }
  }
}

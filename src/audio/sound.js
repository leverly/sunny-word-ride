// WebAudio 全程序化童趣音效 + 欢快 BGM + 清晰英语单词朗读
export class SoundManager {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.ctx = null;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmFever = false;
    this.starPitchIdx = 0;
    this.enVoice = null;
    this.speakAudio = null;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      // PET 偏英音，优先 en-GB，再退回任意英文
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
    }
  }

  _tone(freq, dur, type = 'sine', vol = 0.14, delay = 0, slideTo = null) {
    if (!this.enabled) return;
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
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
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
    const boost = Math.min(combo, 6) * 18;
    this._tone(523.25 + boost, 0.13, 'triangle', 0.16, 0);
    this._tone(659.25 + boost, 0.13, 'triangle', 0.16, 0.08);
    this._tone(783.99 + boost, 0.24, 'sine', 0.18, 0.16);
    this._tone(1046.5 + boost, 0.28, 'sine', 0.12, 0.22);
  }

  playWrong() {
    // Gentle, non-scary wooden boop-boop
    this._tone(330, 0.14, 'sine', 0.13, 0, 260);
    this._tone(250, 0.18, 'sine', 0.12, 0.13, 210);
  }

  playFever() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this._tone(n, 0.2, 'triangle', 0.13, i * 0.06));
  }

  playPowerup() {
    this._tone(587, 0.11, 'sine', 0.15, 0, 880);
    this._tone(880, 0.18, 'triangle', 0.14, 0.08, 1175);
  }

  playShieldSave() {
    this._tone(440, 0.15, 'sine', 0.16, 0, 740);
    this._tone(660, 0.2, 'triangle', 0.14, 0.09, 988);
  }

  playMagicWand() {
    [784, 988, 1175, 1568].forEach((f, i) => this._tone(f, 0.14, 'sine', 0.12, i * 0.045));
  }

  playRocket() {
    this._tone(180, 0.42, 'sawtooth', 0.11, 0, 680);
    this._tone(360, 0.35, 'triangle', 0.12, 0.05, 1040);
  }

  playBalloonPop(step = 0) {
    const base = 523 + step * 75;
    this._tone(base, 0.09, 'sine', 0.16, 0, base * 1.45);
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
    if (!this.enabled) return;
    if (this.bgmTimer) return;
    this.unlock();

    // Bouncy, sunny kids pentatonic loop
    const melody = [523, 659, 784, 659, 880, 784, 659, 587, 523, 587, 659, 784, 880, 1046, 880, 784];
    const bass = [261, 0, 196, 0, 220, 0, 196, 0, 174, 0, 196, 0, 220, 0, 196, 0];

    const tick = () => {
      if (!this.enabled) return;
      const idx = this.bgmStep % melody.length;
      const mul = this.bgmFever ? 1.122 : 1.0; // shift up a whole tone in Fever!
      this._tone(melody[idx] * mul, 0.14, 'sine', 0.042);
      if (bass[idx]) this._tone(bass[idx] * mul, 0.18, 'triangle', 0.036);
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
  }

  /**
   * 朗读一个词。
   * 优先播放 PET 词库里的真实录音（英音 MP3），没有录音时才退回浏览器 TTS。
   * @param {string} text 要朗读的英文
   * @param {string} [audioPath] 相对 public 的音频路径，如 'audio/ability-424dbe.mp3'
   */
  speak(text, audioPath) {
    if (!this.enabled || !text) return;

    if (audioPath) {
      try {
        this._stopSpeakAudio();
        const audio = new Audio(encodeURI(audioPath));
        audio.volume = 1.0;
        this.speakAudio = audio;
        audio.addEventListener('ended', () => {
          if (this.speakAudio === audio) this.speakAudio = null;
        });
        audio.play().catch(() => {
          // 播放失败（如自动播放被拦截）时退回 TTS
          if (this.speakAudio === audio) this.speakAudio = null;
          this._speakTts(text);
        });
        return;
      } catch {
        // 落到下面的 TTS 分支
      }
    }

    this._speakTts(text);
  }

  _stopSpeakAudio() {
    if (this.speakAudio) {
      try {
        this.speakAudio.pause();
        this.speakAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.speakAudio = null;
    }
  }

  _speakTts(text) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-GB'; // PET 偏英音，与录音保持一致
      if (this.enVoice) utter.voice = this.enVoice;
      utter.rate = 0.92;
      utter.pitch = 1.02;
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore if speech synthesis unavailable
    }
  }
}

import { generateRoundQuestions } from '../data/questions.js';
import { LANE_X, LANE_COUNT } from '../world/toon.js';
import { POWERUP_META } from '../world/entities.js';

const SPEED_MAP = {
  easy: 15.0,
  normal: 19.0,
  fast: 23.5,
};

const GATE_SPAWN_Z = -74;
const POWERUP_TYPES = ['shield', 'wand'];
const ALPHA = 'abcdefghijklmnopqrstuvwxyz';

export class RideEngine {
  constructor({ world3d, store, sound, callbacks }) {
    this.world3d = world3d;
    this.store = store;
    this.sound = sound;
    this.cb = callbacks;

    this.state = 'idle'; // 'idle' | 'countdown' | 'riding' | 'paused' | 'result'
    this.worldCfg = null;
    this.questions = [];
    this.qIndex = 0;
    this.activeGate = null;

    this.lane = 1; // 0..LANE_COUNT-1
    this.baseSpeed = SPEED_MAP.normal;
    this.slowmoTimer = 0;
    this.feverTimer = 0;
    this.feverCharge = 0; // 0..3

    // Powerups & track boosts
    this.hasShield = false;
    this.boostPadTimer = 0;
    this.dashActive = false;
    this.wandArmed = false;
    this.heldItem = null; // null | 'wand'

    // Letter Balloon Dash mini-game state
    this.balloonDash = null; // { wordItem, letters, matchedCount, endTimer }

    this.combo = 0;
    this.maxCombo = 0;
    this.correctCount = 0;
    this.roundStars = 0;
    this.history = [];

    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.nextGateDelay = 0;
  }

  startWorld(worldCfg) {
    this.worldCfg = worldCfg;
    this.world3d.setWorldTheme(worldCfg);
    this.world3d.setMode('ride');
    this.world3d.clearEntities();

    // 题目来自当前选中的词库，与场景主题解耦
    this.bank = this.store.currentBank;
    this.questions = generateRoundQuestions(this.bank.words, this.store, 10);
    this.qIndex = 0;
    this.activeGate = null;
    this.balloonDash = null;

    this.lane = 1;
    this.baseSpeed = SPEED_MAP[this.store.speed] || SPEED_MAP.normal;
    this.slowmoTimer = 0;
    this.feverTimer = 0;
    this.feverCharge = 0;
    this.hasShield = false;
    this.boostPadTimer = 0;
    this.dashActive = false;
    this.wandArmed = false;
    this.heldItem = null;

    this.combo = 0;
    this.maxCombo = 0;
    this.correctCount = 0;
    this.roundStars = 0;
    this.history = [];
    this.nextGateDelay = 0;

    this.state = 'countdown';
    this.countdownTimer = 1.85;
    this.lastCountdownNum = 4;

    this.cb.onHudUpdate(this.getHudState());
  }

  pause() {
    if (this.state === 'riding') {
      this.state = 'paused';
      this.sound.stopBgm();
    }
  }

  resume() {
    if (this.state === 'paused') {
      this.state = 'riding';
      this.sound.startBgm(this.isFever);
    }
  }

  stop() {
    this.state = 'idle';
    this.sound.stopBgm();
    this.world3d.clearEntities();
    this.activeGate = null;
    this.balloonDash = null;
  }

  get isFever() {
    return this.feverTimer > 0;
  }

  get currentSpeed() {
    if (this.state !== 'riding') return 0;
    let spd = this.baseSpeed;
    if (this.isFever) spd *= 1.18;
    if (this.boostPadTimer > 0) spd *= 1.25;
    if (this.dashActive) spd *= 2.35;
    if (this.balloonDash) spd *= 0.88; // steady pace for crisp balloon catching!
    if (this.slowmoTimer > 0) spd *= 0.38;
    return spd;
  }

  moveLane(dir) {
    if (this.state !== 'riding' && this.state !== 'countdown') return;
    const next = Math.max(0, Math.min(LANE_COUNT - 1, this.lane + dir));
    if (next !== this.lane) {
      this.lane = next;
      this.sound.playLane();
      this.cb.onLaneChange(this.lane);
    }
  }

  setLane(idx, allowDashIfSame = false) {
    if (this.state !== 'riding' && this.state !== 'countdown') return;
    const next = Math.max(0, Math.min(LANE_COUNT - 1, idx));
    if (next !== this.lane) {
      this.lane = next;
      this.sound.playLane();
      this.cb.onLaneChange(this.lane);
    } else if (allowDashIfSame && this.state === 'riding') {
      this.dashToGate();
    }
  }

  dashToGate() {
    if (this.state !== 'riding' || this.dashActive || this.balloonDash) return;
    if (this.activeGate && !this.activeGate.resolved && this.activeGate.z < -6) {
      this.dashActive = true;
      this.sound.playDash();
      this.world3d.vfx.burst(LANE_X[this.lane], 1.1, 0.3, 18, [0xffd166, 0x38b6ff, 0xffffff]);
      this.cb.onFloatingText('⚡ DASH!', '#ffd166');
      this.cb.onHudUpdate(this.getHudState());
    }
  }

  jump() {
    if (this.state !== 'riding' && this.state !== 'countdown') return;
    if (this.world3d.rider.triggerJump(11.8)) {
      this.sound.playJump();
    }
  }

  useActiveItem() {
    if (this.state !== 'riding' || !this.heldItem) return;

    if (this.heldItem === 'wand') {
      if (this.activeGate && !this.activeGate.resolved) {
        const removed = this.activeGate.eliminateOneWrong();
        if (removed !== -1) {
          this.heldItem = null;
          this.wandArmed = false;
          this.sound.playMagicWand();
          this.world3d.vfx.burst(LANE_X[removed], 2.5, this.activeGate.z, 24, [0xa855f7, 0xffd166, 0xffffff]);
          this.cb.onFloatingText('✨ Wrong gate cleared!', '#c084fc');
          this.cb.onHudUpdate(this.getHudState());
        }
      } else {
        this.heldItem = null;
        this.wandArmed = true;
        this.sound.playMagicWand();
        this.cb.onFloatingText('✨ Wand armed for next gate', '#c084fc');
        this.cb.onHudUpdate(this.getHudState());
      }
      return;
    }
  }

  replayAudio() {
    if (this.balloonDash) {
      this.sound.speak(this.balloonDash.wordItem.word, this.balloonDash.wordItem.audio);
    } else if (this.activeGate?.question?.speakText) {
      this.sound.speak(this.activeGate.question.speakText, this.activeGate.question.wordItem?.audio);
    }
  }

  _startBalloonDash() {
    // 从当前词库挑一个 3-5 字母的单词（短语不参与拼词）
    const words = (this.bank?.words || this.store.currentWords).filter((w) => !w.phrase);
    const pool = words.filter((w) => w.word.length >= 3 && w.word.length <= 5);
    const wordItem = pool[Math.floor(Math.random() * pool.length)] || words[0] || this.bank.words[0];
    const letters = wordItem.word.toLowerCase().split('');

    this.balloonDash = {
      wordItem,
      letters,
      hits: letters.map(() => null), // null | 'hit' | 'miss'
      currentWave: 0,
      matchedCount: 0,
      endTimer: 0,
      finished: false,
    };

    // Spawn 1 wave of 3 balloons per letter (spaced 22m apart)
    letters.forEach((ch, idx) => {
      const z = -36 - idx * 22;
      const targetLane = Math.floor(Math.random() * LANE_COUNT);
      for (let lane = 0; lane < LANE_COUNT; lane++) {
        if (lane === targetLane) {
          this.world3d.extras.spawnLetterBalloon(ch, true, lane, z, idx);
        } else {
          let decoy = ALPHA[Math.floor(Math.random() * ALPHA.length)];
          if (decoy === ch) decoy = 'x';
          this.world3d.extras.spawnLetterBalloon(decoy, false, lane, z, idx);
        }
      }
    });

    this.sound.playFever();
    this.sound.speak(wordItem.word, wordItem.audio);
    this.cb.onFloatingText('🎈 SPELL DASH!', '#ff6bcb');
    this.cb.onBalloonDashUpdate(this.balloonDash);
  }

  _finishBalloonDashIfReady() {
    if (!this.balloonDash || this.balloonDash.finished) return;
    if (this.balloonDash.hits.every((h) => h !== null)) {
      this.balloonDash.finished = true;
      this.balloonDash.endTimer = 1.25;
      const total = this.balloonDash.letters.length;
      const hits = this.balloonDash.matchedCount;
      if (hits === total) {
        this.roundStars += 10;
        this.store.recordWordResult(this.balloonDash.wordItem.id, true);
        this.world3d.rider.triggerCheer();
        this.world3d.vfx.burst(LANE_X[this.lane], 2.4, -0.5, 48);
        this.sound.playWin();
        this.cb.onFloatingText('🎉 Perfect spell! +10⭐', '#ffd166');
      } else if (hits >= Math.ceil(total / 2)) {
        this.roundStars += 4;
        this.world3d.rider.triggerCheer();
        this.sound.playCorrect(2);
        this.cb.onFloatingText(`👏 ${hits}/${total} letters +4⭐`, '#5ef2ff');
      } else {
        this.cb.onFloatingText(`Remember: ${this.balloonDash.wordItem.word}`, '#ffb703');
      }
      this.sound.speak(this.balloonDash.wordItem.word, this.balloonDash.wordItem.audio);
      this.cb.onBalloonDashUpdate(this.balloonDash);
    }
  }

  _onBalloonHit(letter, bx, waveIdx) {
    if (!this.balloonDash || this.balloonDash.finished) return;
    if (this.balloonDash.hits[waveIdx] !== null) return;
    const expected = this.balloonDash.letters[waveIdx];

    if (letter === expected) {
      this.balloonDash.hits[waveIdx] = 'hit';
      this.balloonDash.matchedCount++;
      this.balloonDash.currentWave = Math.max(this.balloonDash.currentWave, waveIdx + 1);
      this.sound.playBalloonPop(this.balloonDash.matchedCount);
      this.world3d.vfx.burst(bx, 1.9, 0, 18, [0xff595e, 0xffd166, 0x2ec46a, 0x38b6ff]);
      this.roundStars += 2;
      this.cb.onFloatingText(`🎈 ${letter.toUpperCase()} +2⭐`, '#2ec46a');
    } else {
      this.balloonDash.hits[waveIdx] = 'miss';
      this.balloonDash.currentWave = Math.max(this.balloonDash.currentWave, waveIdx + 1);
      this.sound.playWrong();
      this.world3d.vfx.burst(bx, 1.9, 0, 8, [0x94a3b8, 0xffffff]);
      this.cb.onFloatingText(`It was ${expected.toUpperCase()} — next!`, '#ffb703');
    }
    this.cb.onBalloonDashUpdate(this.balloonDash);
    this._finishBalloonDashIfReady();
  }

  _onBalloonWavePassed(waveIdx) {
    if (!this.balloonDash || this.balloonDash.finished) return;
    if (this.balloonDash.hits[waveIdx] === null) {
      this.balloonDash.hits[waveIdx] = 'miss';
      this.balloonDash.currentWave = Math.max(this.balloonDash.currentWave, waveIdx + 1);
      this.cb.onBalloonDashUpdate(this.balloonDash);
      this._finishBalloonDashIfReady();
    }
  }

  _spawnNextGate() {
    if (this.qIndex >= this.questions.length) {
      this._finishRound();
      return;
    }

    // Trigger Letter Balloon Dash bonus round after Q4 and Q8!
    if ((this.qIndex === 4 || this.qIndex === 8) && !this._dashDoneFor?.has(this.qIndex)) {
      if (!this._dashDoneFor) this._dashDoneFor = new Set();
      this._dashDoneFor.add(this.qIndex);
      this._startBalloonDash();
      return;
    }

    const q = this.questions[this.qIndex];
    const isBoss = this.qIndex === this.questions.length - 1;
    const gate = this.world3d.spawnGate(q, GATE_SPAWN_Z, isBoss);
    this.activeGate = gate;

    if (this.wandArmed) {
      this.wandArmed = false;
      const removed = gate.eliminateOneWrong();
      if (removed !== -1) {
        this.cb.onFloatingText('✨ Wand cleared a wrong gate!', '#c084fc');
      }
    }

    if (isBoss) {
      this.cb.onFloatingText('🏆 FINAL GATE!', '#ffd166');
    }

    // Spawn rich track elements along the approach (tighter & livelier!)
    const starLane = Math.floor(Math.random() * LANE_COUNT);
    const otherLane = (starLane + 1 + Math.floor(Math.random() * (LANE_COUNT - 1))) % LANE_COUNT;

    const roll = Math.random();
    if (roll < 0.36) {
      this.world3d.extras.spawnRamp(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 4, true);
    } else if (roll < 0.68) {
      this.world3d.extras.spawnBoostPad(starLane, -22);
      this.world3d.extras.spawnStarLine(starLane, -27, 4, false);
    } else {
      this.world3d.extras.spawnStarLine(starLane, -22, 4, false);
      this.world3d.extras.spawnCone(otherLane, -28);
    }

    // Spawn a 3D collectible powerup orb (~70% chance!)
    if (Math.random() < 0.70) {
      const pType = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
      this.world3d.extras.spawnPowerup(pType, otherLane, -44);
    }

    this.sound.speak(q.speakText, q.wordItem?.audio);
    this.cb.onQuestionChange(q, this.qIndex + 1, this.questions.length, isBoss);
  }

  _onPowerupPickup(type, px) {
    const meta = POWERUP_META[type];
    this.sound.playPowerup();
    this.world3d.vfx.burst(px, 1.5, 0, 22, [meta.color, 0xffffff, 0xffd166]);

    if (type === 'shield') {
      this.hasShield = true;
      this.cb.onFloatingText('🛡️ Shield up!', meta.hex);
    } else {
      // Active item: wand
      this.heldItem = type;
      this.cb.onFloatingText(`${meta.icon} ${meta.name}! (press E)`, meta.hex);
    }
    this.cb.onHudUpdate(this.getHudState());
  }

  _resolveGate(gate) {
    const wasDash = this.dashActive;
    this.dashActive = false;
    const q = gate.question;
    let correct = this.lane === q.answerIndex;
    let shieldSaved = false;

    // Bubble shield absorbs 1 mistake & keeps combo alive!
    if (!correct && this.hasShield) {
      this.hasShield = false;
      shieldSaved = true;
      this.sound.playShieldSave();
      this.world3d.vfx.burst(LANE_X[this.lane], 1.6, 0, 28, [0x72efdd, 0x38b6ff, 0xffffff]);
    }

    gate.reveal(this.lane);
    this.store.recordWordResult(q.wordItem.id, correct);
    this.history.push({ wordItem: q.wordItem, correct: correct || shieldSaved });

    if (correct) {
      this.correctCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;

      const baseEarned = gate.isBoss ? 12 : 3;
      const dashBonus = wasDash ? 2 : 0;
      const earned = (this.isFever ? baseEarned + 2 : baseEarned) + dashBonus;
      this.roundStars += earned;

      if (!this.isFever) {
        this.feverCharge++;
        if (this.feverCharge >= 3) {
          this.feverTimer = 10.0;
          this.feverCharge = 0;
          this.sound.playFever();
          this.sound.setBgmFever(true);
          this.cb.onFloatingText('🌈 FEVER!', '#ff6bcb');
        }
      }

      this.world3d.rider.triggerCheer();
      this.world3d.shake(gate.isBoss ? 0.22 : wasDash ? 0.14 : 0.08);
      this.world3d.vfx.burst(LANE_X[this.lane], 2.2, -0.5, gate.isBoss ? 68 : wasDash ? 46 : 36);
      this.sound.playCorrect(this.combo);

      const praise = gate.isBoss
        ? '🏆 Chest opened!'
        : wasDash ? '⚡ Quick answer!' : this.combo >= 5 ? 'MEGA COMBO!' : this.combo >= 3 ? 'On fire!' : 'Correct!';
      this.cb.onFeedback({
        correct: true,
        emoji: gate.isBoss ? '👑' : this.combo >= 3 ? '🌟' : '🎉',
        title: `${praise} +${earned}⭐`,
        detail: `${q.wordItem.word}${q.wordItem.ph ? ` /${q.wordItem.ph}/` : ''} · ${q.wordItem.zh}`,
      });
      this.cb.onFloatingText(`+${earned} ⭐`, '#ffd166');
      this.nextGateDelay = gate.isBoss ? 1.4 : 1.05;
    } else if (shieldSaved) {
      this.slowmoTimer = 1.1;
      setTimeout(() => {
        if (this.state === 'riding') this.sound.speak(q.wordItem.word, q.wordItem.audio);
      }, 220);
      this.cb.onFeedback({
        correct: false,
        emoji: '🛡️',
        title: 'Shield blocked it! Combo saved',
        detail: `Answer: ${q.wordItem.word}${q.wordItem.ph ? ` /${q.wordItem.ph}/` : ''} = ${q.wordItem.zh}`,
      });
      this.cb.onFloatingText('🛡️ Shielded!', '#38b6ff');
      this.nextGateDelay = 1.65;
    } else {
      this.combo = 0;
      this.feverCharge = 0;
      this.slowmoTimer = 1.45;
      this.world3d.rider.triggerWobble();
      this.world3d.shake(0.18);
      this.sound.playWrong();
      setTimeout(() => {
        if (this.state === 'riding') this.sound.speak(q.wordItem.word, q.wordItem.audio);
      }, 280);

      this.cb.onFeedback({
        correct: false,
        emoji: '💡',
        title: 'It’s ok — remember it',
        detail: `${q.wordItem.word}${q.wordItem.ph ? ` /${q.wordItem.ph}/` : ''} = ${q.wordItem.zh}`,
      });
      this.nextGateDelay = 1.85;
    }

    this.qIndex++;
    this.cb.onHudUpdate(this.getHudState());
  }

  _finishRound() {
    this.state = 'result';
    // 结算前清掉可能还挂着的倒计时/暂停遮罩，避免盖住结算卡
    this.cb.onCountdown(null);
    document.getElementById('pause-overlay')?.classList.add('hidden');
    this.sound.stopBgm();
    this.sound.playWin();

    const ratingStars = this.correctCount >= 9 ? 3 : this.correctCount >= 6 ? 2 : 1;
    const bonus = ratingStars * 5;
    const totalStars = this.roundStars + bonus;

    this.store.recordWorldResult(this.worldCfg.id, ratingStars, totalStars);

    this.world3d.rider.triggerCheer();
    this.world3d.vfx.burst(0, 2.8, -1.5, 65);

    this.cb.onResult({
      worldCfg: this.worldCfg,
      ratingStars,
      correctCount: this.correctCount,
      totalQuestions: this.questions.length,
      totalStars,
      maxCombo: this.maxCombo,
      history: this.history,
    });
  }

  getHudState() {
    let gateProgress = 0;
    if (this.activeGate && !this.activeGate.resolved) {
      gateProgress = Math.max(0, Math.min(1, (this.activeGate.z - GATE_SPAWN_Z) / (0 - GATE_SPAWN_Z)));
    }
    return {
      qNum: Math.min(this.qIndex + 1, this.questions.length || 10),
      qTotal: this.questions.length || 10,
      stars: this.roundStars,
      combo: this.combo,
      lane: this.lane,
      fever: this.isFever,
      feverRatio: this.isFever ? this.feverTimer / 10.0 : this.feverCharge / 3.0,
      gateProgress,
      hasShield: this.hasShield,
      heldItem: this.heldItem,
      dashing: this.dashActive,
      boosted: this.isFever || this.dashActive || this.boostPadTimer > 0,
    };
  }

  update(dt, time) {
    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const num = Math.ceil(this.countdownTimer);
      if (num !== this.lastCountdownNum) {
        this.lastCountdownNum = num;
        if (num >= 1) {
          this.sound.playCountdown(false);
          this.cb.onCountdown(String(num));
        } else {
          this.sound.playCountdown(true);
          this.cb.onCountdown('GO!');
        }
      }
      if (this.countdownTimer <= -0.35) {
        this.state = 'riding';
        this._dashDoneFor = new Set();
        this.cb.onCountdown(null);
        this.sound.startBgm(false);
        this._spawnNextGate();
      }
      this.world3d.update(dt, time, { targetLane: this.lane, speed: 6, fever: false });
      return;
    }

    if (this.state === 'riding') {
      if (this.slowmoTimer > 0) this.slowmoTimer = Math.max(0, this.slowmoTimer - dt);
      if (this.boostPadTimer > 0) this.boostPadTimer = Math.max(0, this.boostPadTimer - dt);
      if (this.feverTimer > 0) {
        this.feverTimer = Math.max(0, this.feverTimer - dt);
        if (this.feverTimer === 0) this.sound.setBgmFever(false);
      }

      const spd = this.currentSpeed;

      this.world3d.update(dt, time, {
        targetLane: this.lane,
        speed: spd,
        fever: this.isFever,
        shield: this.hasShield,
        dashing: this.dashActive,
        onStar: (sx, sy) => {
          const val = this.isFever ? 2 : 1;
          this.roundStars += val;
          this.sound.playStar();
          this.world3d.vfx.burst(sx, sy, 0, 8, [0xffd93d, 0xffffff, 0xff9f1c]);
          this.cb.onFloatingText(`+${val}⭐`, '#ffe66d');
        },
        onRamp: () => {
          this.world3d.rider.triggerRampLaunch();
          this.sound.playRamp();
          this.world3d.vfx.burst(LANE_X[this.lane], 0.8, 0, 20, [0xff6b8b, 0xffe66d, 0x38b6ff]);
          this.cb.onFloatingText('🚀 Big air!', '#5ef2ff');
        },
        onPowerup: (type, px) => this._onPowerupPickup(type, px),
        onBoostPad: () => {
          this.boostPadTimer = 1.6;
          this.sound.playBoostPad();
          this.world3d.vfx.burst(LANE_X[this.lane], 0.5, 0, 16, [0x00f5d4, 0xfff3b0]);
          this.cb.onFloatingText('⚡ Speed pad!', '#00f5d4');
        },
        onConeJump: (cx) => {
          this.roundStars += 2;
          this.sound.playConeJump();
          this.world3d.vfx.burst(cx, 1.2, 0, 14, [0xffd166, 0x5ef2ff]);
          this.cb.onFloatingText('🤸 Jumped! +2⭐', '#5ef2ff');
        },
        onConeBump: () => {
          this.world3d.rider.triggerWobble();
          this.world3d.shake(0.12);
          this.sound.playWrong();
          this.cb.onFloatingText('Press Space to jump!', '#ffb703');
        },
        onBalloon: (letter, bx, waveIdx) => this._onBalloonHit(letter, bx, waveIdx),
        onBalloonWavePassed: (waveIdx) => this._onBalloonWavePassed(waveIdx),
      });

      // Handle Letter Balloon Dash completion or end of all balloons
      if (this.balloonDash) {
        if (this.balloonDash.finished) {
          this.balloonDash.endTimer -= dt;
          if (this.balloonDash.endTimer <= 0) {
            this.balloonDash = null;
            this.world3d.extras.balloons.forEach((b) => { this.world3d.scene.remove(b.mesh); b.tex?.dispose(); });
            this.world3d.extras.balloons = [];
            this._spawnNextGate();
          }
        } else if (this.world3d.extras.balloons.length === 0) {
          // All waves passed
          this.balloonDash = null;
          this._spawnNextGate();
        }
      }

      if (this.activeGate) {
        if (!this.activeGate.resolved) {
          this.activeGate.setHighlight(this.lane);
          if (this.activeGate.z >= -0.4) {
            this._resolveGate(this.activeGate);
          }
        } else if (this.activeGate.z > 5.5) {
          this.world3d.removeGate(this.activeGate);
          this.activeGate = null;
        }
      }

      if (!this.balloonDash && (!this.activeGate || this.activeGate.resolved) && this.nextGateDelay > 0) {
        this.nextGateDelay -= dt;
        if (this.nextGateDelay <= 0) {
          this._spawnNextGate();
        }
      }

      this.cb.onHudUpdate(this.getHudState());
    } else if (this.state === 'idle' || this.state === 'result') {
      this.world3d.update(dt, time, { targetLane: 1, speed: 0, fever: false });
    }
  }
}

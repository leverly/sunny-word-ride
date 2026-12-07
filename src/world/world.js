import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RiderRig } from './rider.js';
import { SceneryManager } from './scenery.js';
import { WordGate, TrackExtras, VfxSystem } from './entities.js';
import { LANE_X, LANE_COLORS, damp, getCurveOffset, makeCanvasTexture } from './toon.js';
import { WORLDS } from '../data/worlds.js';
import { viewport } from '../ui/viewport.js';

export class World3D {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} equipped 骑手/单车/宠物配置
   * @param {object} [opts]
   *   sizeFn 自定义视口尺寸（分屏时每半屏只占逻辑宽度的一半）。
   *          不传则跟随整个窗口。
   */
  constructor(canvas, equipped, opts = {}) {
    this.canvas = canvas;
    this.sizeFn = typeof opts.sizeFn === 'function' ? opts.sizeFn : null;
    // 分屏的一侧比整屏窄得多，水平视野会缩水，需要把镜头等比拉远（见 update）。
    this.splitView = Boolean(opts.splitView);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const vp0 = this._viewSize();
    this.renderer.setSize(vp0.w, vp0.h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    // 电影级工作室环境反射贴图（IBL）：让奥特曼拉丝钛银战甲、小黄人镀铬护目镜、
    // 艾莎冰雪水晶礼服、蜘蛛侠战衣与角色眼眸高光呈现出真正的 3D 动画电影光泽！
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.68;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(54, vp0.w / vp0.h, 0.15, 520);
    // 实时正面特写第二镜头（用于练习时左下角 Hero-Cam 画中画，随时看到角色正脸与完整动作）
    this.frontCamera = new THREE.PerspectiveCamera(42, 184 / 156, 0.15, 220);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(0xd4f1ff, 0x62b850, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5d6, 1.45);
    this.sunLight.position.set(-14, 24, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 70;
    const d = 16;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);

    // 前向暖光补光：让角色正脸、眼眸高光、战甲与服饰在正面视角/商店/特写小窗中更有电影级立体光影
    this.frontFillLight = new THREE.DirectionalLight(0xfff9f0, 1.18);
    this.frontFillLight.position.set(-6, 10, -14);
    this.scene.add(this.frontFillLight);

    // World components
    this.currentWorld = WORLDS[0];
    this.scene.background = new THREE.Color(this.currentWorld.theme.skyTop ?? this.currentWorld.theme.fogColor);
    this.scene.fog = new THREE.Fog(this.currentWorld.theme.fogColor, 65, 225);

    this.scenery = new SceneryManager(this.scene, this.currentWorld.theme);
    this.rider = new RiderRig(equipped);
    this.scene.add(this.rider.group);

    this.extras = new TrackExtras(this.scene, () => this.curveTravel);
    this.vfx = new VfxSystem(this.scene);
    this.gates = [];

    // Glowing 3D Lane Guide Beam (so kids always see exact gate alignment!)
    // 两条发光的车道边线，而不是一整块色板 —— 色板铺在沥青上像一摊泥。
    this.laneGuideSegs = [];
    const guideTex = makeCanvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      for (const x of [7, w - 7]) {
        const g = ctx.createLinearGradient(x - 5, 0, x + 5, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - 5, 0, 10, h);
      }
    });
    this.laneGuideMat = new THREE.MeshBasicMaterial({
      color: LANE_COLORS[1],
      map: guideTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      // 加色混合：铺在深色沥青上是「发光」，不会像一层泥
      blending: THREE.AdditiveBlending,
    });
    const segGeo = new THREE.PlaneGeometry(2.0, 3.6);
    segGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(segGeo, this.laneGuideMat);
      m.visible = false;
      this.scene.add(m);
      this.laneGuideSegs.push(m);
    }

    // Camera & track state
    this.mode = 'home'; // 'home' | 'garage' | 'ride'
    this.garageYaw = Math.PI - 0.45; // Front 3/4 hero view so kids see the cute face!
    this.riderX = 0;
    this.prevRiderX = 0;
    this.camX = 0;
    this.camY = 3.2;
    this.camRoll = 0;
    // 镜头震动：幅度（世界单位）、剩余时间、总时长、方向翻滚。
    // 旧的 camShake 只靠 2.2/s 衰减，0.2 幅度 80ms 就没了 —— 等于没震。
    this.shakeAmp = 0;
    this.shakeTime = 0;
    this.shakeDur = 0.2;
    this.shakeRoll = 0;
    this.shakeEnv = 0;
    // 赛道弯道的「相位」= 累计骑行距离。中心线是它的函数：
    // 前进一米，玩家在绝对路径上就前进一米（见 toon.getCurveOffset）。
    this.curveTravel = 0;
    // 路面贴图 / 条纹的滚动里程：首页只滚贴图、不走弯道形状
    this.scrollDist = 0;
    // 镜头切线角（对骑手转向有一点点滞后，转弯时车身才会相对镜头偏出来）
    this.camYaw = 0;
    // 绝招的短促 FOV 脉冲（0 表示没有；随镜头 damp 自动回落）
    this.fovKick = 0;
    // 练习视角模式：'pip'（后方主镜 + 左下角实时正面特写小窗）| 'front'（主镜正面3/4跟拍，答题自动切后方）| 'rear'（纯追尾）
    this.cameraView = 'pip';
    this.camFrontBlend = 0;
    this.heroSweepTimer = 0;
    this._pipFrameEl = null;

    window.addEventListener('resize', () => this.resize());
  }

  setCameraView(view) {
    if (view === 'pip' || view === 'front' || view === 'rear') {
      this.cameraView = view;
    }
  }

  setPipFrameEl(el) {
    this._pipFrameEl = el || null;
  }

  /** 实际渲染尺寸：分屏时由 sizeFn 给出半边尺寸 */
  _viewSize() {
    if (this.sizeFn) {
      const s = this.sizeFn();
      if (s && s.w > 0 && s.h > 0) return s;
    }
    return viewport();
  }

  resize() {
    // 竖屏时画面整体旋转 90°，逻辑宽高需互换
    const { w, h } = this._viewSize();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setWorldTheme(worldCfg) {
    if (this.currentWorld?.id === worldCfg.id) return;
    this.currentWorld = worldCfg;
    const t = worldCfg.theme;
    this.scene.background = new THREE.Color(t.skyTop ?? t.fogColor);
    this.scene.fog.color.setHex(t.fogColor);
    this.hemiLight.color.setHex(t.hemiSky);
    this.hemiLight.groundColor.setHex(t.hemiGround);
    this.sunLight.color.setHex(t.sunColor);
    this.scenery.buildTheme(t);
  }

  setEquipped(equipped) {
    this.rider.rebuild(equipped);
  }

  /**
   * 绝招特效的用量：分屏时两边各占半屏，粒子降到 0.65；
   * 减弱动效时只剩 1/4，并且不出光环/闪光/FOV 脉冲。
   */
  _fxBudget() {
    const reduced = typeof document !== 'undefined'
      && document.documentElement.classList.contains('reduce-motion');
    if (reduced) return { scale: 0.25, reduced: true };
    return { scale: this.splitView ? 0.65 : 1, reduced: false };
  }

  /**
   * 宠物发招（分屏对战的冰冻光圈）：宠物俯冲 + 冰环扩散。
   * 粒子按发挥手端的预算给：分屏只有半屏，太多冰屑会糊住题卡。
   */
  playPetCast() {
    const rig = this.rider;
    if (!rig) return;
    rig.triggerPetCast?.();
    const budget = this._fxBudget();
    this.vfx.burst(rig.group.position.x + 0.85, 2.0, rig.group.position.z - 0.35,
      Math.round(22 * budget.scale), [0xd8f6ff, 0x9fe8ff, 0xffffff, 0x6fd8ff],
      { up: 1.4, upSpread: 2.4, out: 3.4, vz: -3.2, size: 0.55, life: 0.6 });
  }

  /** 小绝招：每次首次答对，短促一圈，不挡题板 */
  playMini() {
    const rig = this.rider;
    if (!rig || !rig.fx) return;
    const budget = this._fxBudget();
    rig.triggerFlair();
    const pos = rig.group.position;
    this.vfx.mini(pos.x, rig.jumpY, pos.z, rig.fx, { scale: budget.scale });
  }

  /**
   * 完整绝招：连击 3/6/9/12、冲刺门、或商店买完后的首页展示。
   * 只做视觉与动作，不改速度/星星/容错。
   */
  playUltimate() {
    const rig = this.rider;
    if (!rig || !rig.fx) return false;
    const budget = this._fxBudget();
    rig.triggerUltimate();
    const pos = rig.group.position;
    this.vfx.ultimate(pos.x, rig.jumpY, pos.z, rig.fx, budget);
    if (!budget.reduced) {
      const tier = rig.fx.tier || 1;
      this.fovKick = 4.5 + tier * 1.1;
      // 触发绝招时短暂切出正面 3/4 英雄特写运镜（安全非答题阶段生效）
      if (!this.splitView && this.cameraView !== 'rear') {
        this.heroSweepTimer = 1.05;
      }
      // 一记短促的镜头震动：只在大招那一拍，幅度远小于撞栏
      this.shake(0.03 + tier * 0.012, { duration: 0.18, roll: 0.06 + tier * 0.02 });
    }
    return true;
  }

  setMode(mode) {
    this.mode = mode;
    if (mode !== 'ride') {
      this.clearEntities();
    }
  }

  clearEntities() {
    this.gates.forEach((g) => g.dispose(this.scene));
    this.gates = [];
    this.extras.clear();
  }

  spawnGate(question, z = -96, isBoss = false) {
    const gate = new WordGate(question, z, isBoss, this.curveTravel);
    this.scene.add(gate.group);
    this.gates.push(gate);
    return gate;
  }

  removeGate(gate) {
    const idx = this.gates.indexOf(gate);
    if (idx !== -1) this.gates.splice(idx, 1);
    gate.dispose(this.scene);
  }

  /**
   * 镜头震动。
   *
   * @param {number} amount   幅度（世界单位），撞击用 0.4–0.55，答对用 0.08
   * @param {object} [opts]
   * @param {number} [opts.duration=0.2] 持续秒数
   * @param {number} [opts.roll=0]       方向性翻滚（弧度），撞击时让镜头歪一下
   */
  shake(amount = 0.25, { duration = 0.2, roll = 0 } = {}) {
    const continuing = this.shakeTime > 0;
    // 正在衰减的震动还没走完时，只叠加更强的；从静止开始则完全用新的参数，
    // 否则一次大撞之后每个小答对都会继承 0.5 的幅度。
    this.shakeAmp = continuing ? Math.max(this.shakeAmp, amount) : amount;
    this.shakeDur = continuing ? Math.max(this.shakeDur, duration) : duration;
    this.shakeTime = this.shakeDur;
    this.shakeRoll = continuing && Math.abs(this.shakeRoll) > Math.abs(roll) ? this.shakeRoll : roll;
  }

  update(dt, time, rideState) {
    const {
      targetLane = 1,
      speed = 14,
      fever = false,
      dashing = false,
      inspect = false,
      countdown = false,
      onStar = () => {},
      onHeart = () => {},
      onRamp = () => {},
      onBoostPad = () => {},
      onConeJump = () => {},
      onConeBump = () => {},
      onBarrierHit = () => {},
      onBarrierJump = () => {},
    } = rideState || {};

    const isRide = this.mode === 'ride';
    const isGarage = this.mode === 'garage';
    // 系统/设置里的「减弱动效」：3D 气场与绝招动作也要跟着收
    const motionReduced = typeof document !== 'undefined'
      && document.documentElement.classList.contains('reduce-motion');

    // Rider lateral position (snappy & responsive!)
    // 首页骑手顺着右侧中车道（LANE_X[2]）正向骑行，不压中线、不与道路交叉
    const targetX = isRide ? LANE_X[targetLane] : isGarage ? 0 : LANE_X[2];
    this.prevRiderX = this.riderX;
    this.riderX = damp(this.riderX, targetX, 15, dt);
    const laneVel = (this.riderX - this.prevRiderX) / Math.max(dt, 0.001);

    // Update rider, scenery, gates, extras, VFX
    const visualSpeed = isGarage ? 0 : isRide ? speed : 8.5;
    // 路面贴图 / 条纹的滚动永远跟着世界速度；但弯道形状只在骑行时前进。
    // 首页定格在上一局的弯道相位，否则背景路会随着时间左右甩，UI 也跟着晃。
    this.scrollDist += visualSpeed * Math.max(0, dt);
    if (isRide) this.curveTravel += visualSpeed * Math.max(0, dt);

    // 玩家脚下的路面切线：骑手、镜头都按它转向
    const tangent = getCurveOffset(0, this.curveTravel).yaw;

    // 首页与骑行都朝向赛道前进方向（顺着弯道），仅 3D 车库允许旋转展示
    const wantYaw = isGarage ? this.garageYaw : tangent;
    const prevYaw = this._riderYaw ?? wantYaw;
    this._riderYaw = prevYaw;
    // 最短路径插值：走 -π..π 里更近的那一侧，避免整车掉头旋转一圈
    let dYaw = wantYaw - this._riderYaw;
    dYaw = ((dYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const maxStep = Math.min(1, Math.max(0, dt) * 6);
    this._riderYaw += dYaw * maxStep;
    const bikeYaw = this._riderYaw;

    // 转向角速度换成一个等效横向速度，喂给骑手做压弯和车把转动
    const turnVel = (bikeYaw - prevYaw) / Math.max(dt, 0.001);
    const steerVel = isRide ? -turnVel * 16 : 0;
    const totalVel = (isRide ? laneVel : 0) + steerVel;

    // 骑手站在「本车道 × 路面法线」上，不是世界 x 轴上 —— 弯道时才贴得住车道
    const rnx = Math.cos(bikeYaw);
    const rnz = -Math.sin(bikeYaw);
    this.rider.group.position.set(this.riderX * rnx, 0, this.riderX * rnz);
    this.rider.group.rotation.y = bikeYaw;

    this.rider.update(dt, time, {
      speed: visualSpeed,
      lateralVel: totalVel,
      fever: fever || dashing,
      showcase: isGarage,
      dashing,
      reduced: motionReduced,
    });

    this.scenery.update(dt, time, visualSpeed, this.curveTravel, this.scrollDist);

    // Update glowing lane guide beam on road
    if (isRide) {
      this.laneGuideMat.color.setHex(dashing ? 0xffd166 : LANE_COLORS[targetLane] ?? 0xffb703);
      this.laneGuideMat.opacity = dashing ? 0.7 : 0.42 + Math.sin(time * 7) * 0.08;
      for (let i = 0; i < this.laneGuideSegs.length; i++) {
        const seg = this.laneGuideSegs[i];
        const z = -2.2 - i * 4.2 + (this.curveTravel % 4.2);
        const off = getCurveOffset(z, this.curveTravel);
        // 侧向位置沿路面法线走，弯道上的光带才压在本车道里
        seg.position.set(
          off.x + this.riderX * off.nx,
          0.045 + off.y,
          z + this.riderX * off.nz,
        );
        seg.rotation.y = off.yaw;
        seg.visible = true;
      }
    } else {
      for (const seg of this.laneGuideSegs) seg.visible = false;
    }

    if (isRide) {
      for (const gate of this.gates) {
        gate.update(dt, time, speed, this.curveTravel);
      }
      this.extras.update(
        dt, time, speed, this.curveTravel,
        this.riderX, this.rider.jumpY,
        {
          targetLane, onStar, onHeart, onRamp, onBoostPad, onConeJump, onConeBump, onBarrierHit, onBarrierJump,
        },
      );
    }

    this.vfx.update(dt, Math.max(visualSpeed, 6), this.riderX, this.rider.jumpY, fever || dashing);

    // Camera positioning per mode
    //
    // 撞击震动：位置抖动 + 方向翻滚，包络用 time^1.5 收尾。
    // 幅度/时长由调用方给（见 shake()），越小越快停；不再用固定 2.2/s 衰减，
    // 那会让「撞上」只抖两三帧，肉眼直接漏掉。
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      this.shakeEnv = Math.pow(this.shakeTime / Math.max(0.01, this.shakeDur), 1.5);
    } else {
      this.shakeEnv = 0;
    }
    const sx = (Math.random() - 0.5) * this.shakeAmp * this.shakeEnv;
    const sy = (Math.random() - 0.5) * this.shakeAmp * 0.7 * this.shakeEnv;
    const shakeRoll = Math.sin(time * 42) * this.shakeRoll * this.shakeEnv;

    // 非骑行模式不让镜头角 / 横向位置滞后，回到骑行时不会从旧角度甩一下
    if (!isRide) {
      this.camYaw = bikeYaw;
      this.camX = this.riderX;
    }

    // 绝招的 FOV 小脉冲：只放大半度到几度，200ms 内回落；没有位移，不会晕。
    const fovKick = this.fovKick;
    this.fovKick = damp(this.fovKick, 0, 9, Math.max(0.001, dt));

    if (isGarage) {
      // Hero close-up showcase in 3D Garage (shifted left so right panel stays clear)
      this.camera.fov = damp(this.camera.fov, 44 + fovKick, 6, dt);
      this.camera.updateProjectionMatrix();
      this.camera.position.lerp(new THREE.Vector3(1.15, 1.85, 4.1), Math.min(1, dt * 6));
      this.camera.lookAt(0.75, 1.15, 0);
    } else if (this.mode === 'home') {
      // 首页取景：正面 3/4 英雄巡航视角，一进主页就能看清角色完整正脸、服饰与座驾！
      this.camera.fov = damp(this.camera.fov, 46 + fovKick, 6, dt);
      this.camera.updateProjectionMatrix();
      const sway = Math.sin(time * 0.65) * 0.28;
      this.camera.position.lerp(new THREE.Vector3(-2.15 + sway, 2.05, -4.25), Math.min(1, dt * 4));
      this.camera.lookAt(0.15, 1.32, 0.35);
    } else {
      // Exhilarating third-person riding camera with banking roll, dash FOV & front-hero sweep!
      this.camInspect = damp(this.camInspect ?? 0, inspect ? 1 : 0, 6, dt);
      const ins = this.camInspect;

      if (this.heroSweepTimer > 0) this.heroSweepTimer = Math.max(0, this.heroSweepTimer - dt);
      const wantFront = !this.splitView && !inspect && (
        this.cameraView === 'front'
        || (countdown && this.cameraView !== 'rear')
        || this.heroSweepTimer > 0
      );
      this.camFrontBlend = damp(this.camFrontBlend ?? 0, wantFront ? 1 : 0, wantFront ? 7.5 : 9.5, dt);
      const fb = this.camFrontBlend;

      const { w: vpW, h: vpH } = this._viewSize();
      const roomy = THREE.MathUtils.clamp((vpH - 360) / 300, 0, 1);
      const lift = 1.5 + roomy * 1.4;
      const back = roomy * 2.4;

      const aspect = vpW / Math.max(1, vpH);
      const frameZoom = this.splitView
        ? THREE.MathUtils.clamp(1.55 / Math.max(0.55, aspect), 1, 1.9)
        : 1;

      const targetFov = 54
        + (fever ? 7 : 0)
        + (dashing ? 11 : 0)
        + Math.min(5, Math.max(0, (speed - 18) * 0.4))
        + this.rider.jumpY * 1.4;
      const finalFov = (targetFov + ins * 3) * (1 - fb) + 46 * fb;
      this.camera.fov = damp(this.camera.fov, finalFov + fovKick, 7, dt);
      this.camera.updateProjectionMatrix();

      this.camX = damp(this.camX, this.riderX, 7, dt);
      this.camY = damp(this.camY, 3.15 + this.rider.jumpY * 0.45, 7, dt);
      const targetRoll = THREE.MathUtils.clamp(-totalVel * 0.0042, -0.052, 0.052);
      this.camRoll = damp(this.camRoll, targetRoll, 9, dt);

      this.camYaw = damp(this.camYaw, bikeYaw, 4.2, dt);
      const cosY = Math.cos(this.camYaw);
      const sinY = Math.sin(this.camYaw);
      const nx = cosY;
      const nz = -sinY;

      const rideX = this.rider.group.position.x;
      const rideZ = this.rider.group.position.z;
      const localX = (this.camX - this.riderX + sx) * frameZoom;
      const localZ = (5.85 + ins * back) * frameZoom;
      const rearPosX = rideX + localX * cosY + localZ * sinY;
      const rearPosY = (this.camY + ins * lift + sy) * frameZoom;
      const rearPosZ = rideZ - localX * sinY + localZ * cosY;

      const lookDist = (ins ? 12 : 16) * frameZoom;
      const laneShift = ins ? -this.riderX : 0;
      const rearLookX = rideX - sinY * lookDist + nx * laneShift;
      const rearLookY = ((1.55 + this.rider.jumpY * 0.25) * (1 - ins) + 0.75 * ins) * frameZoom;
      const rearLookZ = rideZ - cosY * lookDist + nz * laneShift;

      if (fb > 0.002) {
        const fLocalX = -2.05 + sx * 0.5;
        const fLocalZ = -4.15;
        const frontPosX = rideX + fLocalX * cosY + fLocalZ * sinY;
        const frontPosY = 2.05 + this.rider.jumpY * 0.45 + sy * 0.5;
        const frontPosZ = rideZ - fLocalX * sinY + fLocalZ * cosY;

        const frontLookX = rideX;
        const frontLookY = 1.38 + this.rider.jumpY * 0.4;
        const frontLookZ = rideZ;

        const lookFb = Math.min(1, fb * 1.65);
        const arcOut = Math.sin(fb * Math.PI) * 1.8;
        this.camera.position.set(
          THREE.MathUtils.lerp(rearPosX, frontPosX, fb) - cosY * arcOut,
          THREE.MathUtils.lerp(rearPosY, frontPosY, fb),
          THREE.MathUtils.lerp(rearPosZ, frontPosZ, fb) + sinY * arcOut,
        );
        this.camera.lookAt(
          THREE.MathUtils.lerp(rearLookX, frontLookX, lookFb),
          THREE.MathUtils.lerp(rearLookY, frontLookY, lookFb),
          THREE.MathUtils.lerp(rearLookZ, frontLookZ, lookFb),
        );
      } else {
        this.camera.position.set(rearPosX, rearPosY, rearPosZ);
        this.camera.lookAt(rearLookX, rearLookY, rearLookZ);
      }
      this.camera.rotation.z += this.camRoll * (1 - fb) + shakeRoll;

      if (!this.splitView && this.cameraView === 'pip') {
        const pCos = Math.cos(bikeYaw);
        const pSin = Math.sin(bikeYaw);
        const pLocalX = -1.12;
        const pLocalZ = -2.65;
        this.frontCamera.position.set(
          rideX + pLocalX * pCos + pLocalZ * pSin,
          1.76 + this.rider.jumpY * 0.55,
          rideZ - pLocalX * pSin + pLocalZ * pCos,
        );
        this.frontCamera.lookAt(
          rideX,
          1.42 + this.rider.jumpY * 0.45,
          rideZ,
        );
      }
    }
  }

  render() {
    const { w, h } = this._viewSize();
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.render(this.scene, this.camera);

    // 练习中实时 3D 角色正面特写小窗（WebGL Scissor 双镜头）
    if (
      this.mode === 'ride'
      && !this.splitView
      && this.cameraView === 'pip'
      && this._pipFrameEl
      && this.camFrontBlend < 0.5
    ) {
      const cRect = this.canvas.getBoundingClientRect();
      const fRect = this._pipFrameEl.getBoundingClientRect();
      if (fRect.width > 20 && fRect.height > 20 && cRect.width > 0 && cRect.height > 0) {
        const sx = w / cRect.width;
        const sy = h / cRect.height;
        const pad = 3;
        const vx = Math.max(0, Math.round((fRect.left - cRect.left + pad) * sx));
        const vw = Math.min(w - vx, Math.round((fRect.width - pad * 2) * sx));
        const vh = Math.round((fRect.height - pad * 2) * sy);
        const vy = Math.max(0, Math.round(h - (fRect.bottom - cRect.top - pad) * sy));
        if (vw > 10 && vh > 10) {
          this.frontCamera.aspect = vw / vh;
          this.frontCamera.updateProjectionMatrix();
          this.renderer.setScissorTest(true);
          this.renderer.setViewport(vx, vy, vw, vh);
          this.renderer.setScissor(vx, vy, vw, vh);
          this.renderer.clear();
          this.renderer.render(this.scene, this.frontCamera);
          this.renderer.setScissorTest(false);
          this.renderer.setViewport(0, 0, w, h);
        }
      }
    }
  }
}

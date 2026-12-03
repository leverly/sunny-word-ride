import * as THREE from 'three';
import { RiderRig } from './rider.js';
import { SceneryManager } from './scenery.js';
import { WordGate, TrackExtras, VfxSystem } from './entities.js';
import { createRival } from './rivals.js';
import { LANE_X, LANE_COLORS, damp, getCurveOffset } from './toon.js';
import { WORLDS } from '../data/worlds.js';
import { viewport } from '../ui/viewport.js';

export class World3D {
  constructor(canvas, equipped) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const vp0 = viewport();
    this.renderer.setSize(vp0.w, vp0.h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, vp0.w / vp0.h, 0.15, 520);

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

    // World components
    this.currentWorld = WORLDS[0];
    this.scene.fog = new THREE.Fog(this.currentWorld.theme.fogColor, 65, 225);

    this.scenery = new SceneryManager(this.scene, this.currentWorld.theme);
    this.rider = new RiderRig(equipped);
    this.scene.add(this.rider.group);

    this.extras = new TrackExtras(this.scene, () => ({ x: this.curveX, y: this.curveY }));
    this.vfx = new VfxSystem(this.scene);
    this.gates = [];

    // PK 对手：低面数悬浮机器人。只做视觉投影，没有自己的题板。
    // rivalData 由引擎每帧塞入 { playerProgress, racers }，world 负责摆位置。
    this.rivals = [];
    this.rivalData = null;

    // Glowing 3D Lane Guide Beam (so kids always see exact gate alignment!)
    this.laneGuideSegs = [];
    this.laneGuideMat = new THREE.MeshBasicMaterial({
      color: LANE_COLORS[1],
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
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
    this.camShake = 0;
    this.curveX = 0;
    this.curveY = 0;

    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    // 竖屏时画面整体旋转 90°，逻辑宽高需互换
    const { w, h } = viewport();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setWorldTheme(worldCfg) {
    if (this.currentWorld?.id === worldCfg.id) return;
    this.currentWorld = worldCfg;
    const t = worldCfg.theme;
    this.scene.fog.color.setHex(t.fogColor);
    this.hemiLight.color.setHex(t.hemiSky);
    this.hemiLight.groundColor.setHex(t.hemiGround);
    this.sunLight.color.setHex(t.sunColor);
    this.scenery.buildTheme(t);
  }

  setEquipped(equipped) {
    this.rider.rebuild(equipped);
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
    this.clearRivals();
  }

  /**
   * 建立 PK 对手模型。
   * @param {Array} defs [{ id, name, colorHex }]
   */
  setRacers(defs = []) {
    this.clearRivals();
    this.rivals = defs.map((def, i) => {
      const rig = createRival(def);
      this.scene.add(rig.group);
      // x 单独存一份做阻尼：机器人换道是瞬间的，直接写 x 会横向瞬移。
      // side 用于「和玩家同车道并排」时往自己那一侧让开半个车位。
      return { id: def.id, rig, x: null, side: i % 2 === 0 ? -1 : 1 };
    });
  }

  clearRivals() {
    this.rivals.forEach((r) => r.rig.dispose(this.scene));
    this.rivals = [];
    this.rivalData = null;
  }

  /** 每帧由引擎调用：对手的进度与玩家进度的差值决定前后位置 */
  _updateRivals(dt, time, visualSpeed) {
    if (!this.rivals.length || !this.rivalData) return;
    const { playerProgress = 0, racers = [], playerLane = 1 } = this.rivalData;
    const byId = new Map(racers.map((r) => [r.id, r]));

    for (const entry of this.rivals) {
      const { id, rig } = entry;
      const r = byId.get(id);
      if (!r) {
        rig.group.visible = false;
        continue;
      }
      // 一题 ≈ 11 个世界单位：一眼能看见前后一两题的对手，
      // 落后/领先太多就交给 HUD 名次板，不在赛道上硬拉一个巨大小人。
      // startOffset 只是发车格的前后错位，前两题内淡出，之后位置必须
      // 严格等于进度差 —— 否则「名次板说我第一、画面前面却全是人」。
      const gridFade = Math.max(0, 1 - playerProgress / 2);
      const z = -((r.progress - playerProgress) * 11) - (r.startOffset || 0) * gridFade;
      const off = getCurveOffset(z, this.curveX, this.curveY);
      let targetX = LANE_X[r.lane ?? 1] + off.x;
      // 和玩家同车道、又并排时，往自己那一侧让开半个车位。否则两台车
      // 会正好叠在同一个点上，看起来像穿模。
      if ((r.lane ?? 1) === playerLane && Math.abs(z) < 3) {
        targetX += entry.side * 0.95;
      }
      // 换道平滑：机器人换道是瞬时的，直接跟 targetX 会像被瞬移了一下
      const prevX = entry.x;
      entry.x = entry.x == null ? targetX : damp(entry.x, targetX, 8, dt);
      // 横移速度 → 压弯角度。换道时车身会侧倾，而不是整体平移
      const vx = dt > 0 && prevX != null ? (entry.x - prevX) / dt : 0;
      const bank = Math.max(-0.4, Math.min(0.4, -vx * 0.035));
      rig.group.position.set(entry.x, 0.18 + off.y, z);
      // z < 3.2：刚被玩家超掉的车不要贴着镜头飞过去（镜头在 z≈5.9）
      rig.group.visible = !r.finished && z < 3.2 && z > -108;
      rig.update(dt, time, {
        frozen: Boolean(r.frozen),
        slipping: Boolean(r.slipping),
        speed: visualSpeed,
        bank,
      });
    }
  }

  spawnGate(question, z = -96, isBoss = false) {
    const gate = new WordGate(question, z, isBoss, this.curveX, this.curveY);
    this.scene.add(gate.group);
    this.gates.push(gate);
    return gate;
  }

  removeGate(gate) {
    const idx = this.gates.indexOf(gate);
    if (idx !== -1) this.gates.splice(idx, 1);
    gate.dispose(this.scene);
  }

  shake(amount = 0.25) {
    this.camShake = Math.max(this.camShake, amount);
  }

  update(dt, time, rideState) {
    const {
      targetLane = 1,
      speed = 14,
      fever = false,
      dashing = false,
      inspect = false,
      onStar = () => {},
      onRamp = () => {},
      onBoostPad = () => {},
      onConeJump = () => {},
      onConeBump = () => {},
      onBarrierHit = () => {},
      onItemBox = () => {},
      onBananaHit = () => {},
    } = rideState || {};

    const isRide = this.mode === 'ride';
    const isGarage = this.mode === 'garage';

    // Gentle fairy-tale curving path during riding
    const targetCurveX = isRide ? Math.sin(time * 0.28) * 1.15 : 0.35;
    const targetCurveY = isRide ? Math.sin(time * 0.42) * 0.28 : 0.1;
    this.curveX = damp(this.curveX, targetCurveX, 1.5, dt);
    this.curveY = damp(this.curveY, targetCurveY, 1.5, dt);

    // Rider lateral position (snappy & responsive!)
    // 首页骑手顺着右侧中车道（LANE_X[2]）正向骑行，不压中线、不与道路交叉
    const targetX = isRide ? LANE_X[targetLane] : isGarage ? 0 : LANE_X[2];
    this.prevRiderX = this.riderX;
    this.riderX = damp(this.riderX, targetX, 15, dt);
    const lateralVel = (this.riderX - this.prevRiderX) / Math.max(dt, 0.001);

    this.rider.group.position.set(this.riderX, 0, 0);
    // 首页与骑行都朝向 -Z（顺着赛道正向骑行），仅 3D 车库允许旋转展示
    const wantYaw = isGarage ? this.garageYaw : 0;
    this._riderYaw = this._riderYaw ?? wantYaw;
    // 最短路径插值：走 -π..π 里更近的那一侧，避免整车掉头旋转一圈
    let dYaw = wantYaw - this._riderYaw;
    dYaw = ((dYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const maxStep = Math.min(1, Math.max(0, dt) * 6);
    this._riderYaw += dYaw * maxStep;
    this.rider.group.rotation.y = this._riderYaw;

    // Update rider, scenery, gates, extras, VFX
    const visualSpeed = isGarage ? 0 : isRide ? speed : 8.5;
    this.rider.update(dt, time, {
      speed: visualSpeed,
      lateralVel: isRide ? lateralVel : 0,
      fever: fever || dashing,
      showcase: isGarage,
      dashing,
    });

    this.scenery.update(dt, time, visualSpeed, this.curveX, this.curveY);

    // Update glowing lane guide beam on road
    if (isRide) {
      this.laneGuideMat.color.setHex(dashing ? 0xffd166 : LANE_COLORS[targetLane] ?? 0xffb703);
      this.laneGuideMat.opacity = dashing ? 0.42 : 0.24 + Math.sin(time * 7) * 0.05;
      for (let i = 0; i < this.laneGuideSegs.length; i++) {
        const seg = this.laneGuideSegs[i];
        const z = -2.2 - i * 4.2 + ((time * visualSpeed) % 4.2);
        const off = getCurveOffset(z, this.curveX, this.curveY);
        seg.position.set(this.riderX + off.x, 0.045 + off.y, z);
        seg.visible = true;
      }
    } else {
      for (const seg of this.laneGuideSegs) seg.visible = false;
    }

    if (isRide) {
      for (const gate of this.gates) {
        gate.update(dt, time, speed, this.curveX, this.curveY);
      }
      this._updateRivals(dt, time, visualSpeed);
      this.extras.update(
        dt, time, speed, this.curveX, this.curveY,
        this.riderX, this.rider.jumpY,
        {
          targetLane, onStar, onRamp, onBoostPad, onConeJump, onConeBump, onBarrierHit,
          onItemBox, onBananaHit,
        },
      );
    }

    this.vfx.update(dt, Math.max(visualSpeed, 6), this.riderX, this.rider.jumpY, fever || dashing);

    // Camera positioning per mode
    this.camShake = Math.max(0, this.camShake - dt * 2.2);
    const sx = (Math.random() - 0.5) * this.camShake;
    const sy = (Math.random() - 0.5) * this.camShake;

    if (isGarage) {
      // Hero close-up showcase in 3D Garage (shifted left so right panel stays clear)
      this.camera.fov = damp(this.camera.fov, 44, 6, dt);
      this.camera.updateProjectionMatrix();
      this.camera.position.lerp(new THREE.Vector3(1.15, 1.85, 4.1), Math.min(1, dt * 6));
      this.camera.lookAt(0.75, 1.15, 0);
    } else if (this.mode === 'home') {
      // 首页取景：跟随骑手顺着赛道正向巡航，镜头位于正后方略抬高并稍抬头看远景，
      // 让骑手与伴飞宠物落在下方按钮区之下、完整露出身影，同时道路笔直延伸向童话天际线。
      this.camera.fov = damp(this.camera.fov, 52, 6, dt);
      this.camera.updateProjectionMatrix();
      const sway = Math.sin(time * 0.65) * 0.22;
      this.camera.position.lerp(new THREE.Vector3(sway, 3.1, 6.35), Math.min(1, dt * 4));
      this.camera.lookAt(0, 2.35, -14);
    } else {
      // Exhilarating third-person riding camera with banking roll & dash FOV!
      //
      // 停在路牌前作答时（inspect），镜头抬高后撤成「停车抬头看路牌」的视角：
      // 骑手正好站在中间两条道前面，平视镜头会被他的头和身体挡住一半选项，
      // 而选项被挡住就等于这道题无解。抬高约 3 个单位后，
      // 视线在骑手头顶上方掠过，四块牌子全部露出。
      this.camInspect = damp(this.camInspect ?? 0, inspect ? 1 : 0, 6, dt);
      const ins = this.camInspect;

      // 矮屏（手机横屏 / 小窗口）的垂直视野更小，同样的抬高量会把路牌推得很远。
      // 按逻辑视口高度补偿：矮屏抬得少、也不后撤，牌才保持够大。
      const vpH = viewport().h;
      const roomy = THREE.MathUtils.clamp((vpH - 360) / 300, 0, 1);   // 360 → 0，660+ → 1
      const lift = 1.5 + roomy * 1.4;      // 1.5 .. 2.9
      const back = roomy * 2.4;            // 0 .. 2.4（矮屏不后撤）

      const targetFov = 54
        + (fever ? 7 : 0)
        + (dashing ? 11 : 0)
        + Math.min(5, Math.max(0, (speed - 18) * 0.4))
        + this.rider.jumpY * 1.4;
      this.camera.fov = damp(this.camera.fov, targetFov + ins * 3, 7, dt);
      this.camera.updateProjectionMatrix();

      this.camX = damp(this.camX, this.riderX * 0.78, 8.5, dt);
      this.camY = damp(this.camY, 3.15 + this.rider.jumpY * 0.45, 7, dt);
      const targetRoll = THREE.MathUtils.clamp(-lateralVel * 0.0042, -0.052, 0.052);
      this.camRoll = damp(this.camRoll, targetRoll, 9, dt);

      const camZ = 5.85 + ins * back;
      this.camera.position.set(this.camX + sx, this.camY + ins * lift + sy, camZ);
      this.camera.lookAt(
        this.riderX * 0.55 + this.curveX * 1.1,
        (1.55 + this.rider.jumpY * 0.25) * (1 - ins) + 0.75 * ins,
        -16,
      );
      this.camera.rotation.z += this.camRoll;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

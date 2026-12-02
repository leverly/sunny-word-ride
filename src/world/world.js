import * as THREE from 'three';
import { RiderRig } from './rider.js';
import { SceneryManager } from './scenery.js';
import { WordGate, TrackExtras, VfxSystem } from './entities.js';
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

    this.extras = new TrackExtras(this.scene);
    this.vfx = new VfxSystem(this.scene);
    this.gates = [];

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
  }

  spawnGate(question, z = -96, isBoss = false) {
    const gate = new WordGate(question, z, isBoss);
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
    } = rideState || {};

    const isRide = this.mode === 'ride';
    const isGarage = this.mode === 'garage';

    // Gentle fairy-tale curving path during riding
    const targetCurveX = isRide ? Math.sin(time * 0.28) * 1.15 : 0.35;
    const targetCurveY = isRide ? Math.sin(time * 0.42) * 0.28 : 0.1;
    this.curveX = damp(this.curveX, targetCurveX, 1.5, dt);
    this.curveY = damp(this.curveY, targetCurveY, 1.5, dt);

    // Rider lateral position (snappy & responsive!)
    // 首页角色站在正中（x=0）。曾经试着往右挪 0.75 避开标题，
    // 但角色本来就贴着画面右沿，一挪就整个出画 —— 标题那点遮挡
    // 远不如「角色看不见」严重。位置保持原样，用转身来露出脸。
    const targetX = isRide ? LANE_X[targetLane] : 0;
    this.prevRiderX = this.riderX;
    this.riderX = damp(this.riderX, targetX, 15, dt);
    const lateralVel = (this.riderX - this.prevRiderX) / Math.max(dt, 0.001);

    this.rider.group.position.set(this.riderX, 0, 0);
    // 首页也要转身面朝镜头。
    //
    // 首页镜头在车后方 (+Z)，而骑手面朝 -Z —— 不转的话孩子只能看到
    // 后脑勺，刚在商店选的那只猫/兔子根本认不出来。转到 3/4 侧脸：
    // 既露出脸，又还看得出「骑在车上」这个姿态。
    // 骑行时必须转回 0（正对前方），否则会横着骑。
    //
    // 这里不用 damp：dt 在首页/卡顿帧上可能异常（实测出现过 1e60 的累积），
    // 而角度是周期量，做指数逼近本来也不该跨过 ±π。改成按 dt 限幅的线性趋近，
    // dt 再离谱也只是「这一帧多转一点」，不会指数发散。
    const wantYaw = isGarage ? this.garageYaw : isRide ? 0 : Math.PI * 0.82;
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
      showcase: !isRide,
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
      this.extras.update(
        dt, time, speed, this.curveX, this.curveY,
        this.riderX, this.rider.jumpY,
        { onStar, onRamp, onBoostPad, onConeJump, onConeBump, onBarrierHit },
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
      // 首页取景：角色站在画面右侧，左侧留给标题和场景卡。
      //
      // 骑手现在会转身面朝镜头（见上面 rotation.y 的说明），脸正对观众，
      // 所以镜头略微抬高、后撤一点，让整张脸落在标题右侧的空白里。
      // 注意 lookAt 的 x 不能往左挪：那会把角色推出画面右沿
      // （实测 lookAt 从 -1.15 改到 -1.55，角色直接出画）。
      this.camera.fov = damp(this.camera.fov, 48, 6, dt);
      this.camera.updateProjectionMatrix();
      // 镜头与 lookAt 维持基线（角色在 x=0），只把高度抬一点点 ——
      // 角色转身之后脸朝镜头，视线要稍微高过车身，脸才不被车轮和把手挡。
      const sway = Math.sin(time * 0.65) * 0.35;
      this.camera.position.lerp(new THREE.Vector3(-2.6 + sway, 2.45, 5.05), Math.min(1, dt * 4));
      this.camera.lookAt(-1.15, 1.15, -1.8);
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

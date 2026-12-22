import * as THREE from 'three';
import { makeCanvasTexture, ROAD_WIDTH, getCurveOffset } from './toon.js';
import { makeProp, rerollPropSize, PROP_BANDS } from './props.js';

import { ridgeLine, skyDome, starField } from './atmosphere.js';
import { createHorizonBackdrop } from './landmarks.js';
import { createSurfaces, STRIPE_LENGTH } from './trackSurface.js';
import { createVerge } from './verge.js';

// ── 蜿蜒路面 / 风景分段 ─────────────────────────────────────────
//
// 赛道是一个 235 米长的循环。切 4 段，每段 58.75 米，各有自己的道具组合
// 和疏密 —— 骑过去时路边从松林、蘑菇谷换到小屋村、风车坡。
export const TRACK_LEN = 235;
export const ZONE_COUNT = 4;
export const ZONE_LEN = TRACK_LEN / ZONE_COUNT;

// 路缘横截面从地面升起，再经倒角过渡到顶面，避免路边露出悬空的一条缝。
const CURB_PROFILE = [
  [-.35, -.105, 0, -.995], [-.35, .046, .07, -.96], [-.303, .098, .15, -.32],
  [.303, .098, .85, .32], [.35, .046, .93, .96], [.35, -.105, 1, .995],
];

// 草地横向分列：路两侧 24 米内每 2 米一列，远处放宽到 12 米。
//
// 旧的草地是一整条 240 米宽、每断面只有左右两个顶点的带子。弯道上
// 法线会把 ±120 米的顶点纵向甩出几十米，那一整片三角形就会横跨到
// 几十米外的路面上方 —— 沥青上出现一道草绿色的缝（加速时最明显）。
// 横向切成短格子后每块四边形几乎是平的，草地再也压不穿沥青；
// 同时只有靠路两边的短格子可能投影到路面，远处的宽格子够不着。
const GROUND_COLS = (() => {
  const cols = [];
  for (let c = -120; c <= -36; c += 12) cols.push(c);
  for (let c = -24; c <= 24; c += 2) cols.push(c);
  for (let c = 36; c <= 120; c += 12) cols.push(c);
  return cols;
})();

/** 连续带状网格：sampleCount 行 × colCount 列顶点，列之间连成四边形。 */
function makeRibbonGeometry(sampleCount, colCount) {
  const geo = new THREE.BufferGeometry();
  const vertexCount = sampleCount * colCount;
  const pos = new Float32Array(vertexCount * 3);
  const uv = new Float32Array(vertexCount * 2);
  const idx = [];
  for (let i = 0; i < sampleCount - 1; i++) {
    for (let c = 0; c < colCount - 1; c++) {
      const a = i * colCount + c;
      idx.push(a, a + 1, a + colCount, a + 1, a + colCount + 1, a + colCount);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const nrm = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) nrm[i * 3 + 1] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -120), 320);
  return geo;
}

// 每段风景的道具组合（权重）和疏密。
// band 只放该尺寸档存在的类型，否则远处的道具会被当成近处的尺寸。
const THEME_ZONES = {
  forest: [
    {
      name: '松林深处', density: 1.15,
      pools: { near: [['pine', 1.2], ['mushroom', 1]], mid: [['pine', 4], ['mushroomPost', .85]], far: [['pine', 1]] },
    },
    {
      name: '蘑菇草甸', density: 1.3,
      pools: { near: [['mushroom', 3.4]], mid: [['mushroom', 1], ['pine', 1], ['mushroomPost', .95]], far: [['pine', 0.7]] },
    },
    {
      name: '小屋村', density: 1.0,
      pools: { near: [['mushroom', 1], ['pine', 0.7]], mid: [['cottage', 2.4], ['pine', 1]], far: [['pine', 1], ['windmill', 0.35]] },
    },
    {
      name: '风车坡', density: 0.8,
      pools: { near: [['mushroom', 2], ['pine', 0.4]], mid: [['pine', 2.4], ['cottage', 0.6]], far: [['windmill', 1.4], ['pine', 0.5]] },
    },
  ],
  candy: [
    {
      name: '棒棒糖道', density: 1.15,
      pools: { near: [['wrappedCandy', 3]], mid: [['lollipop', 3]], far: [['lollipop', 0.8], ['candyTree', 0.6]] },
    },
    {
      name: '糖果树林', density: 1.1,
      pools: { near: [['wrappedCandy', 2]], mid: [['candyTree', 3.4], ['lollipop', 0.8]], far: [['candyTree', 1.8]] },
    },
    {
      name: '姜饼村', density: 0.95,
      pools: { near: [['wrappedCandy', 1.2], ['mushroom', .7], ['mushroomPost', .3]], mid: [['cottage', 2.6]], far: [['candyTree', 0.8], ['pine', 0.4]] },
    },
    {
      name: '糖霜草甸', density: 0.85,
      pools: { near: [['mushroom', 3]], mid: [['mushroom', 2], ['candyTree', 1]], far: [['candyTree', 0.7]] },
    },
  ],
  town: [
    {
      name: '积木街区', density: 1.1,
      pools: { near: [['pine', 1], ['cottage', 1.5]], mid: [['cottage', 2.6]], far: [['windmill', 0.6], ['pine', 0.9]] },
    },
    {
      name: '风车田野', density: 0.95,
      pools: { near: [['mushroom', 1]], mid: [['pine', 2], ['windmill', 0.8]], far: [['windmill', 1.6]] },
    },
    {
      name: '阳光公园', density: 1.2,
      pools: { near: [['mushroom', 2.6], ['pine', 1]], mid: [['pine', 3]], far: [['pine', 1.2]] },
    },
    {
      name: '集市广场', density: 1.0,
      pools: { near: [['pine', 0.8], ['cottage', 1.2]], mid: [['cottage', 2], ['pine', 1.2]], far: [['windmill', 0.5], ['pine', 0.8]] },
    },
  ],
  space: [
    {
      name: '水晶原野', density: 1.1,
      pools: { near: [['crystal', 2.4]], mid: [['crystal', 2]], far: [['crystal', 0.8]] },
    },
    {
      name: '雪松林', density: 1.15,
      pools: { near: [['pineSnow', 1.4]], mid: [['pineSnow', 3]], far: [['pineSnow', 1.5]] },
    },
    {
      name: '星环高地', density: 0.9,
      pools: { near: [['crystal', 1.4]], mid: [['pineSnow', 1.2], ['crystal', 1]], far: [['planet', 1.5], ['pineSnow', 0.5]] },
    },
    {
      name: '冻湖', density: 0.95,
      pools: { near: [['crystal', 1.8], ['pineSnow', 0.5]], mid: [['crystal', 1.6]], far: [['crystal', 0.6]] },
    },
  ],
};

let _softDotTex = null;
function getSoftDotTexture() {
  if (_softDotTex) return _softDotTex;
  _softDotTex = makeCanvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  return _softDotTex;
}

// 接地阴影跟着树木和建筑回收，所有道具共用一次绘制。远处不再额外投射实时阴影。
function contactShadows(count) {
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: getSoftDotTexture(), color: 0x1b243b, opacity: .34, transparent: true, depthWrite: false,
    }), count,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

const shadowPose = new THREE.Object3D();

export class SceneryManager {
  constructor(scene, theme) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.props = [];
    this.ribbons = [];
    this._sunGlow = 1;
    this.buildTheme(theme);
  }

  setSunGlow(scale = 1) {
    this._sunGlow = THREE.MathUtils.clamp(scale, 0, 1);
    this.skyDome.material.uniforms.glow.value = this._sunGlow;
  }

  _clearTheme() {
    // props 内的动态部件、材质来自共享缓存。先摘下，只释放实例自己合批的几何。
    for (const prop of this.props) {
      prop.removeFromParent();
      prop.traverse((o) => { if (o.userData.owned) o.geometry?.dispose(); });
    }
    const owned = new Set();
    this.group.traverse((o) => {
      if (o.isInstancedMesh) owned.add(o);
      if (o.geometry && !o.isSprite) owned.add(o.geometry);
      if (!o.material) return;
      for (const m of [].concat(o.material)) {
        owned.add(m);
        if (m.map && m.map !== _softDotTex) owned.add(m.map);
      }
    });
    for (const resource of owned) resource.dispose();
    this.group.clear();
    this.props.length = 0;
    this.ribbons.length = 0;
  }

  buildTheme(theme) {
    this._clearTheme();
    this.theme = theme;
    this.skyDome = skyDome(theme);
    this.setSunGlow(this._sunGlow);
    const backdrop = createHorizonBackdrop(theme);
    this.backdropAnims = backdrop.anims;
    this.group.add(this.skyDome, ridgeLine(theme), backdrop.group);
    if (theme.propStyle === 'space') this.group.add(starField());

    // 3. 连续路面带：每 3.2 米采样一次中心线，路面 / 草地 / 路缘全部贴着
    //    同一条曲线走。上一版是 34 块矩形各自平移、不旋转，弯道就是台阶；
    //    现在是一整条带子，切线连续，远看就是一条真正会拐弯的路。
    // 倒计时与绝招时镜头会反向拍摄，多留一段路避免镜头背后出现断崖。
    this.sampleBack = 70;
    this.sampleAhead = 252;
    this.sampleStep = 3.2;
    this.sampleCount = Math.ceil((this.sampleBack + this.sampleAhead) / this.sampleStep) + 1;

    const { ground: groundMat, road: roadMat, curb: curbMat } = createSurfaces(theme);

    // [横向距离，高度，水平纹理坐标，法线横向分量]。所有带子均从左到右缝合。
    const addRibbon = (profile, material, ground = false) => {
      const geo = makeRibbonGeometry(this.sampleCount, profile.length);
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const section = profile.map(([x, y, u, nx = 0]) => ({
        x, y, u, nx, ny: Math.sqrt(1 - nx * nx),
        rise: ground ? THREE.MathUtils.smoothstep(Math.abs(x), 30, 70) : 0,
      }));
      this.ribbons.push({ geo, section });
    };
    addRibbon(GROUND_COLS.map((x) => [x, -.09, x / STRIPE_LENGTH]), groundMat, true);
    addRibbon([[-ROAD_WIDTH / 2, .02, 0], [ROAD_WIDTH / 2, .02, 1]], roadMat);
    for (const side of [-1, 1]) {
      const center = side * (ROAD_WIDTH / 2 + .35);
      addRibbon(CURB_PROFILE.map(([dx, y, u, nx]) => [center + dx, y, side > 0 ? u : 1 - u, nx]), curbMat);
    }

    // 4. 路边风景：把 235 米赛道切成 4 个风景段，每段一套道具组合
    //    （松林 / 蘑菇谷 / 小屋村 / 风车坡 …）。骑过去时路边会换景，
    //    而不是整条路只有同一种树。密度也按段区分，有疏有密才像自然风景。
    const zones = THEME_ZONES[theme.propStyle] || THEME_ZONES.forest;
    this.verge = createVerge(theme, TRACK_LEN);
    this.group.add(this.verge.group);

    // 风景段道具：每段一条独立的距离带 + 自己的权重表
    let sideRun = 0;
    let lastSide = 1;
    const PLAN = [
      { band: 'near', count: 34 },
      { band: 'mid', count: 28 },
      { band: 'far', count: 20 },
    ];
    const zoneWeights = zones.map((z) => z.density ?? 1);
    const weightSum = zoneWeights.reduce((a, b) => a + b, 0);

    const pickFromPool = (pool) => {
      const total = pool.reduce((s, e) => s + e[1], 0);
      let r = Math.random() * total;
      let type = pool[0][0];
      for (const [t, w] of pool) {
        if ((r -= w) <= 0) { type = t; break; }
      }
      return type;
    };

    let lastPost = -Infinity;
    for (const { band, count } of PLAN) {
      const [d0, d1] = PROP_BANDS[band];
      for (let zi = 0; zi < ZONE_COUNT; zi++) {
        const zone = zones[zi];
        const n = Math.max(0, Math.round((count * zoneWeights[zi]) / weightSum));
        for (let i = 0; i < n; i++) {
          const u = zi * ZONE_LEN + ((i + Math.random() * 0.9) / Math.max(1, n)) * ZONE_LEN;
          let type = pickFromPool(zone.pools[band] || zone.pools.near);
          // Leave a stretch of open meadow between two mushroom cottages.
          if (type === 'mushroomPost') {
            if (u - lastPost < 28) type = 'mushroom';
            else lastPost = u;
          }
          const prop = makeProp(type, band);
          if (!prop) continue;
          prop.userData.band = band;

          let side;
          if (sideRun >= 3) side = -lastSide;
          else side = Math.random() < 0.5 ? -1 : 1;
          sideRun = side === lastSide ? sideRun + 1 : 1;
          lastSide = side;

          rerollPropSize(prop);
          // 距离带相对道路中心。留给路灯与花箱约 3 米，建筑正面朝向车道。
          const clearance = type === 'cottage' ? 4.5 : band === 'near' ? 2.4 : 3.6;
          prop.userData.sideX = side * (clearance + d0 + Math.random() * (d1 - d0));
          prop.userData.z = 14 - u;
          prop.userData.side = side;
          prop.userData.farShadow = band !== 'far';
          prop.userData.baseRot = prop.rotation.y;
          this.group.add(prop);
          this.props.push(prop);
        }
      }
    }

    this.contacts = contactShadows(this.props.length);
    this.group.add(this.contacts);

    // 5. 花粉、糖屑与飘雪
    const PCOUNT = theme.propStyle === 'space' ? 190 : theme.propStyle === 'town' ? 40 : 96;
    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(PCOUNT * 3);
    const cols = new Float32Array(PCOUNT * 3);
    const cTmp = new THREE.Color();
    // 环境粒子回收线：必须挡在相机前方较远处（相机在 z = 4.1..8.25）。
    // 粒子如果飘到镜头前 0.2~1 个单位，PointsMaterial 的近大远小会把柔光圆点
    // 放大到数百像素，形成一闪而过的白色/浅色蒙层。
    const PARTICLE_NEAR_Z = -4;
    this.particleNearZ = PARTICLE_NEAR_Z;
    for (let i = 0; i < PCOUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 34;
      pos[i * 3 + 1] = 0.8 + Math.random() * 12;
      pos[i * 3 + 2] = PARTICLE_NEAR_Z - Math.random() * 90;
      if (theme.ambientParticle === 'snow') {
        cTmp.setHex(0xffffff);
      } else if (theme.ambientParticle === 'confetti') {
        cTmp.setHSL(Math.random(), 0.9, 0.68);
      } else {
        cTmp.setHex(theme.propStyle === 'town' ? 0xffc778 : 0xfff59d);
      }
      cols[i * 3] = cTmp.r;
      cols[i * 3 + 1] = cTmp.g;
      cols[i * 3 + 2] = cTmp.b;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const pMat = new THREE.PointsMaterial({
      size: theme.ambientParticle === 'snow' ? 0.19 : 0.14,
      map: getSoftDotTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    this.ambientPoints = new THREE.Points(pGeo, pMat);
    this.ambientPoints.frustumCulled = false;
    this.group.add(this.ambientPoints);

    // 构造后不一定马上有人调 update：先把所有东西摆到首帧该在的位置，
    // 否则道具会在原点闪一帧。
    this.update(0, 0, 0);
  }

  /**
   * 按当前弯道相位重算四条路面带（草地 / 沥青 / 左右路缘）。
   *
   * 每个采样点都取中心线 + 法线方向，所以带子会跟着弯道整体旋转；
   * UV 的 v 用绝对里程（travel + d），贴图里的车道虚线和路缘条纹
   * 就会像真实路面一样朝玩家滚过来。
   */
  _updateRibbons(travel, scroll = travel) {
    // 四层表面共用一套采样，尤其在双人分屏时避免重复求曲线导数。
    for (let i = 0; i < this.sampleCount; i++) {
      const d = -this.sampleBack + i * this.sampleStep;
      const off = getCurveOffset(-d, travel);
      const v = (scroll + d) / STRIPE_LENGTH;
      const phase = (scroll + d) * .063;
      const rise = 3.6 + 2.3 * Math.sin(phase) + 1.2 * Math.cos(phase * 1.73);
      for (const { geo, section } of this.ribbons) {
        const { position, uv, normal } = geo.attributes;
        for (let k = 0; k < section.length; k++) {
          const col = section[k];
          const vi = i * section.length + k;
          position.setXYZ(vi, off.x + col.x * off.nx, off.y + col.y + col.rise * rise, -d + col.x * off.nz);
          uv.setXY(vi, col.u, v);
          if (col.nx) normal.setXYZ(vi, col.nx * off.nx, col.ny, col.nx * off.nz);
        }
      }
    }
    for (const { geo, section } of this.ribbons) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
      if (section[0].nx) geo.attributes.normal.needsUpdate = true;
    }
  }

  update(dt, time, speed, travel = 0, scroll = travel, reduced = false) {
    const dz = speed * dt;

    if (reduced) time = 0;
    this.skyDome.material.uniforms.clock.value = time;
    for (const fn of this.backdropAnims) fn(time, dt);

    // 路面带：整条带子按当前弯道相位重算，切线连续，没有接缝
    this._updateRibbons(travel, scroll);

    let shadowCount = 0;
    for (const prop of this.props) {
      prop.userData.z += dz;
      if (prop.userData.z > 18) {
        prop.userData.z -= TRACK_LEN;
        rerollPropSize(prop);
      }
      const z = prop.userData.z;
      const off = getCurveOffset(z, travel);

      const lift = prop.userData.lift || 0;
      const bob = lift ? Math.sin(time * 0.9 + (prop.userData.phase || 0)) * 0.7 : 0;
      const side = prop.userData.sideX;
      // 侧向距离沿曲线的法线方向摆，而不是直接用世界 x —— 否则弯道外侧
      // 的道具会一步步偏离路肩。
      prop.position.set(
        off.x + side * off.nx,
        off.y + lift + bob - (lift ? 0 : .102),
        z + side * off.nz,
      );
      const { type, baseRot } = prop.userData;
      const facesRoad = type === 'cottage' || type === 'windmill' || type === 'mushroomPost';
      prop.rotation.y = off.yaw + (facesRoad ? -Math.sign(side) * 0.94 + .13 * Math.sin(baseRot) : baseRot);
      if (!lift && z > -100) {
        const h = prop.userData.height * prop.scale.y;
        const diameter = h * (facesRoad ? 1.37 : type === 'mushroom' ? 1.22 : .87);
        const slope = (getCurveOffset(z + 1, travel).y - off.y);
        shadowPose.position.set(prop.position.x, off.y - .066, prop.position.z);
        shadowPose.rotation.set(-slope, off.yaw, 0, 'YXZ');
        shadowPose.scale.set(diameter, 1, diameter * .9);
        shadowPose.updateMatrix();
        this.contacts.setMatrixAt(shadowCount++, shadowPose.matrix);
      }

      const wantShadow = prop.userData.farShadow && z > -33;
      if (prop.userData.shadowOn !== wantShadow) {
        prop.userData.shadowOn = wantShadow;
        prop.traverse((o) => { if (o.isMesh) o.castShadow = wantShadow && o.userData.castWanted !== false; });
      }

      if (prop.userData.animate) prop.userData.animate(time, reduced ? 0 : dt);
    }

    this.contacts.count = shadowCount;
    this.contacts.instanceMatrix.needsUpdate = true;
    this.verge.update(dt, time, speed, travel);
    this.ambientPoints.visible = !reduced;
    if (reduced) return;

    // Ambient floating particles
    const pos = this.ambientPoints.geometry.attributes.position;
    const isSnow = this.theme.ambientParticle === 'snow';
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i) + dz * 0.9;
      y -= (isSnow ? 1.45 + (i % 7) * .18 : .33 + Math.sin(i) * .22) * dt;
      x += Math.sin(time * 2 + i) * 0.6 * dt;
      if (z > this.particleNearZ || y < 0.2) {
        z = -82 - Math.random() * 14;
        y = 2 + Math.random() * 11;
        x = (Math.random() - 0.5) * 34;
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
  }
}

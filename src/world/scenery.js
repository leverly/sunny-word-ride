import * as THREE from 'three';
import { toonMat, makeCanvasTexture, ROAD_WIDTH, LANE_X, getCurveOffset } from './toon.js';
import { pickProp, rerollPropSize, PROP_BANDS } from './props.js';

// 分隔线画在相邻车道中心的中点：n 条车道 → n-1 条线
const LANE_DIVIDERS = LANE_X.slice(1).map((x, i) => (LANE_X[i] + x) / 2);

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

function createSkyDome(theme) {
  const geo = new THREE.SphereGeometry(420, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(theme.skyTop) },
      midColor: { value: new THREE.Color(theme.skyMid) },
      botColor: { value: new THREE.Color(theme.skyHorizon) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 botColor;
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y, 0.0, 1.0);
        vec3 col = mix(botColor, midColor, smoothstep(0.0, 0.32, h));
        col = mix(col, topColor, smoothstep(0.28, 0.85, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function createClouds() {
  const group = new THREE.Group();
  const mat = toonMat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.25 });
  for (let i = 0; i < 18; i++) {
    const cloud = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 2.4 + Math.random() * 2.4;
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
      m.position.set((p - (puffs - 1) / 2) * 2.5, Math.random() * 0.9, (Math.random() - 0.5) * 1.4);
      m.scale.set(1.2, 0.72, 0.9);
      cloud.add(m);
    }
    cloud.position.set(
      (Math.random() - 0.5) * 210,
      26 + Math.random() * 32,
      -40 - Math.random() * 220,
    );
    cloud.userData.speed = 1.4 + Math.random() * 2.2;
    group.add(cloud);
  }
  return group;
}

// ── 主题道具：建模与尺寸全部交给 props.js，这里只负责「摆在哪、多大」──
function buildProp(style, band) {
  return pickProp(style, band).group;
}

export class SceneryManager {
  constructor(scene, theme) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.props = [];
    this.roadSlices = [];
    this.dashStripes = [];
    this.scrollZ = 0;

    this.buildTheme(theme);
  }

  buildTheme(theme) {
    this.theme = theme;
    // 合批之后每件道具的几何都是实例独有的（见 props.js bakeStatic），
    // 切主题时必须显式销毁，否则来回切换几轮就把显存吃满。
    this.group.traverse((o) => {
      if (o.isMesh && o.userData.owned && o.geometry) o.geometry.dispose();
    });
    while (this.group.children.length) this.group.remove(this.group.children[0]);
    this.props = [];
    this.roadSlices = [];
    this.dashStripes = [];

    // 1. Sky dome + Sun/Moon
    this.skyDome = createSkyDome(theme);
    this.group.add(this.skyDome);

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(12, 18, 16),
      new THREE.MeshBasicMaterial({ color: theme.sunColor }),
    );
    sun.position.set(-48, 56, -210);
    this.group.add(sun);

    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(18, 16, 14),
      new THREE.MeshBasicMaterial({ color: theme.sunColor, transparent: true, opacity: 0.24 }),
    );
    sunHalo.position.copy(sun.position);
    this.group.add(sunHalo);

    // 2. Fluffy Clouds
    this.clouds = createClouds();
    this.group.add(this.clouds);

    // 3. Segmented Curved Road + Grass Terrain Slices (smoothly bend with curveX / curveY!)
    const SLICE_LEN = 7.5;
    const SLICE_COUNT = 34; // covers z = +18 to -237
    this.sliceLen = SLICE_LEN;
    this.sliceCount = SLICE_COUNT;

    const roadMat = toonMat(theme.roadColor);
    const grassMatA = toonMat(theme.groundColor);
    const grassMatB = toonMat(theme.groundAccent);
    const curbMatA = toonMat(theme.roadShoulderA);
    const curbMatB = toonMat(theme.roadShoulderB);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    for (let i = 0; i < SLICE_COUNT; i++) {
      const slice = new THREE.Group();
      const baseZ = 16 - i * SLICE_LEN;

      // Ground strip
      const grass = new THREE.Mesh(
        new THREE.BoxGeometry(190, 0.5, SLICE_LEN + 0.25),
        i % 2 === 0 ? grassMatA : grassMatB,
      );
      grass.position.y = -0.32;
      grass.receiveShadow = true;
      slice.add(grass);

      // Asphalt road strip
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(ROAD_WIDTH, 0.16, SLICE_LEN + 0.15),
        roadMat,
      );
      road.position.y = -0.06;
      road.receiveShadow = true;
      slice.add(road);

      // Candy / racing alternating curbs on left & right
      const curbMat = i % 2 === 0 ? curbMatA : curbMatB;
      [-1, 1].forEach((side) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.24, SLICE_LEN + 0.1), curbMat);
        curb.position.set(side * (ROAD_WIDTH / 2 + 0.32), 0.04, 0);
        slice.add(curb);
      });

      // Lane dividers: n lanes => n-1 divider lines, at each gap between lane centres
      if (i % 2 === 0) {
        LANE_DIVIDERS.forEach((lx) => {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 3.2), dashMat);
          dash.position.set(lx, 0.03, 0);
          slice.add(dash);
        });
      }

      slice.userData.baseZ = baseZ;
      this.group.add(slice);
      this.roadSlices.push(slice);
    }

    // 4. Roadside fairy-tale props — 分三档距离带摆放
    //
    // 上一版是「左右严格交替 + 半径 6.2–24 均匀随机 + 全场统一缩放」，
    // 于是道具既没有近小远大的层次，也没有疏密节奏，还排成一左一右的队。
    // 现在按带分配：近带贴路肩只放小件，远带放地标；左右随机但同侧不超 3 个。
    //
    // 密度按带分开算 —— 近带密、远带疏，透视下才像一片林子而不是一排盆栽。
    const TRACK_LEN = 235;
    // 近带密、远带疏：远处靠透视压缩，疏一点反而更自然。
    // 实测 draw call 的大头不在这里（路面切片 187、云 72、骑手 72 是固定开销），
    // 所以件数可以放心给足，每件道具已经合批到 2–3 个网格。
    const PLAN = [
      { band: 'near', count: 32 },
      { band: 'mid', count: 26 },
      { band: 'far', count: 18 },
    ];
    let sideRun = 0;
    let lastSide = 1;

    for (const { band, count } of PLAN) {
      const [d0, d1] = PROP_BANDS[band];
      // 每个道具占 u 区间 [i/count, (i+1)/count)，在区间内随机落点，
      // 不能越过区间边界 —— 否则两个道具会撞在同一个 z 上。
      for (let i = 0; i < count; i++) {
        const prop = buildProp(theme.propStyle, band);
        const u0 = (i / count) * TRACK_LEN;
        const u = u0 + Math.random() * (TRACK_LEN / count) * 0.86;
        const z = 14 - u;

        // 左右随机，但同侧连续不超过 3 个 —— 纯随机会出现「左左左左」，
        // 严格交替又会变成一左一右的队形，两种都不像自然生长的林子。
        let side;
        if (sideRun >= 3) side = -lastSide;
        else side = Math.random() < 0.5 ? -1 : 1;
        sideRun = side === lastSide ? sideRun + 1 : 1;
        lastSide = side;

        rerollPropSize(prop);
        prop.userData.sideX = side * (ROAD_WIDTH / 2 + d0 + Math.random() * (d1 - d0));
        prop.userData.z = z;
        prop.userData.side = side;
        prop.userData.farShadow = band !== 'far';
        this.group.add(prop);
        this.props.push(prop);
      }
    }

    // 5. Ambient floating particles (pollen / confetti / snow)
    const PCOUNT = 160;
    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(PCOUNT * 3);
    const cols = new Float32Array(PCOUNT * 3);
    const cTmp = new THREE.Color();
    for (let i = 0; i < PCOUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 34;
      pos[i * 3 + 1] = 0.8 + Math.random() * 12;
      pos[i * 3 + 2] = 6 - Math.random() * 90;
      if (theme.ambientParticle === 'snow') {
        cTmp.setHex(0xffffff);
      } else if (theme.ambientParticle === 'confetti') {
        cTmp.setHSL(Math.random(), 0.9, 0.68);
      } else {
        cTmp.setHex(0xfff59d);
      }
      cols[i * 3] = cTmp.r;
      cols[i * 3 + 1] = cTmp.g;
      cols[i * 3 + 2] = cTmp.b;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const pMat = new THREE.PointsMaterial({
      size: theme.ambientParticle === 'snow' ? 0.42 : 0.36,
      map: getSoftDotTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.ambientPoints = new THREE.Points(pGeo, pMat);
    this.group.add(this.ambientPoints);
  }

  update(dt, time, speed, curveX, curveY) {
    const dz = speed * dt;
    const totalLen = this.sliceLen * this.sliceCount;

    // Recycle & curve road slices
    for (const slice of this.roadSlices) {
      slice.userData.baseZ += dz;
      if (slice.userData.baseZ > 22) {
        slice.userData.baseZ -= totalLen;
      }
      const z = slice.userData.baseZ;
      const off = getCurveOffset(z, curveX, curveY);
      slice.position.set(off.x, off.y, z);
    }

    // Recycle & animate roadside props
    for (const prop of this.props) {
      prop.userData.z += dz;
      if (prop.userData.z > 18) {
        prop.userData.z -= 235;
        // 绕回前方时重新抽尺寸/朝向 —— 否则同一个道具会以完全相同的长相再来一次，
        // 235 单位的循环周期在高速骑行里其实很短。
        rerollPropSize(prop);
      }
      const z = prop.userData.z;
      const off = getCurveOffset(z, curveX, curveY);

      // 悬浮物（星球）抬到空中并按各自相位浮动；地面道具 lift 为 0。
      const lift = prop.userData.lift || 0;
      const bob = lift ? Math.sin(time * 0.9 + (prop.userData.phase || 0)) * 0.7 : 0;
      prop.position.set(prop.userData.sideX + off.x, off.y + lift + bob, z);

      // 阴影只在「近带且离相机不远」时才开。
      // 阴影相机只有 ±16 的范围，远处的道具投了也进不了 shadow map，
      // 白白占一次渲染 pass —— 道具从 46 件涨到 76 件后这就是主要开销。
      const wantShadow = prop.userData.farShadow && z > -70;
      if (prop.userData.shadowOn !== wantShadow) {
        prop.userData.shadowOn = wantShadow;
        prop.traverse((o) => { if (o.isMesh) o.castShadow = wantShadow && o.userData.castWanted !== false; });
      }

      if (prop.userData.animate) prop.userData.animate(time, dt);
    }

    // Drift clouds gently
    for (const cloud of this.clouds.children) {
      cloud.position.x += cloud.userData.speed * dt;
      if (cloud.position.x > 115) cloud.position.x = -115;
    }

    // Ambient floating particles
    const pos = this.ambientPoints.geometry.attributes.position;
    const isSnow = this.theme.ambientParticle === 'snow';
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i) + dz * 0.9;
      y -= (isSnow ? 2.4 : 0.45) * dt;
      x += Math.sin(time * 2 + i) * 0.6 * dt;
      if (z > 10 || y < 0.2) {
        z = -82 - Math.random() * 14;
        y = 2 + Math.random() * 11;
        x = (Math.random() - 0.5) * 34;
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
  }
}

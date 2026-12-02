import * as THREE from 'three';
import { toonMat, glossMat, makeCanvasTexture, ROAD_WIDTH, LANE_X, getCurveOffset } from './toon.js';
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

function createClouds(style) {
  const group = new THREE.Group();
  const isSpace = style === 'space';
  const isCandy = style === 'candy';
  const mainCol = isSpace ? 0x6f75c9 : isCandy ? 0xfff0f6 : 0xffffff;
  const mat = toonMat(mainCol, {
    emissive: isSpace ? 0x4c4fa6 : 0xffffff,
    emissiveIntensity: isSpace ? 0.35 : 0.25,
    transparent: isSpace,
    opacity: isSpace ? 0.55 : 1.0,
  });

  for (let i = 0; i < 18; i++) {
    const cloud = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 2.5 + Math.random() * 2.5;
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
      m.position.set((p - (puffs - 1) / 2) * 2.6, Math.random() * 1.0, (Math.random() - 0.5) * 1.4);
      m.scale.set(1.25, 0.72, 0.9);
      cloud.add(m);
    }
    cloud.position.set(
      (Math.random() - 0.5) * 220,
      28 + Math.random() * 34,
      -45 - Math.random() * 210,
    );
    cloud.userData.speed = 1.2 + Math.random() * 2.0;
    group.add(cloud);
  }
  return group;
}

/** 远景童话热气球（森林 / 糖果主题） */
function makeHotAirBalloon(colA, colB) {
  const g = new THREE.Group();
  const env = new THREE.Mesh(new THREE.SphereGeometry(4.2, 14, 12), toonMat(colA, { emissive: colA, emissiveIntensity: 0.14 }));
  env.scale.set(1, 1.18, 1);
  g.add(env);
  const band = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.55, 8, 18), toonMat(colB));
  band.rotation.x = Math.PI / 2;
  g.add(band);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.0, 1.4, 10), toonMat(colB));
  collar.position.y = -4.6;
  g.add(collar);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 1.8), toonMat(0xc9823c));
  basket.position.y = -6.7;
  g.add(basket);
  return g;
}

/** 远景童话飞艇（梦想校园城主题） */
function makeAirship() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(4.8, 16, 12), toonMat(0xff9f1c, { emissive: 0xff9f1c, emissiveIntensity: 0.15 }));
  hull.scale.set(2.3, 0.92, 0.92);
  g.add(hull);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.45, 8, 18), toonMat(0xffffff));
  stripe.rotation.y = Math.PI / 2;
  g.add(stripe);
  const finTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 0.3), toonMat(0x38b6ff));
  finTop.position.set(-8.6, 2.1, 0);
  const finBot = finTop.clone();
  finBot.position.y = -2.1;
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.6, 1.6), toonMat(0x38b6ff));
  gondola.position.set(0.5, -4.7, 0);
  g.add(finTop, finBot, gondola);
  return g;
}

/** 星空动态极光幕（Shader 波动） */
function createAuroraCurtain() {
  const geo = new THREE.PlaneGeometry(340, 68, 48, 8);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(p.x * 0.035 + uTime * 0.8) * 14.0 + cos(p.x * 0.07 - uTime * 0.5) * 6.0;
        p.y += sin(p.x * 0.025 + uTime * 0.6) * 5.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float wave = 0.5 + 0.5 * sin(vUv.x * 16.0 + uTime * 1.1 + vUv.y * 2.5);
        float ribbon = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        vec3 colA = vec3(0.22, 0.96, 0.78);
        vec3 colB = vec3(0.58, 0.38, 1.0);
        vec3 col = mix(colA, colB, vUv.y * 0.7 + wave * 0.3);
        float alpha = ribbon * edge * (0.22 + wave * 0.26);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 62, -215);
  return { mesh, mat };
}

/**
 * 远景地平线童话天际线（消除一马平川的割裂感，赋予 4 个世界鲜明辨识度）
 */
function createHorizonBackdrop(theme) {
  const group = new THREE.Group();
  const anims = [];
  const style = theme.propStyle;

  if (style === 'forest') {
    // 两层层叠翠绿童话山丘
    const backHillMat = toonMat(0x52c48c, { emissive: 0x3ba87a, emissiveIntensity: 0.12 });
    const frontHillMat = toonMat(0x45bf62);
    for (let i = -5; i <= 5; i++) {
      const r = 28 + ((Math.abs(i) * 7) % 18);
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), backHillMat);
      h.scale.set(1.5, 0.65 + (i % 2 ? 0.18 : 0), 0.7);
      h.position.set(i * 42 + 12, -2, -210);
      group.add(h);
    }
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue; // 中间留给赛道延伸
      const r = 20 + ((Math.abs(i) * 9) % 14);
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), frontHillMat);
      h.scale.set(1.4, 0.55, 0.7);
      h.position.set(i * 38, -2, -182);
      group.add(h);
    }
    // 远景童话大彩虹
    const rbCols = [0xff6b6b, 0xffb703, 0xffe66d, 0x4cd964, 0x4cc9f0, 0xa855f7];
    rbCols.forEach((col, i) => {
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(92 - i * 2.1, 1.05, 8, 40, Math.PI),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.34, depthWrite: false }),
      );
      arc.position.set(28, -4, -225);
      group.add(arc);
    });
    // 3 只飘浮彩色热气球
    const balloonSpecs = [
      { x: -62, y: 38, z: -175, a: 0xff595e, b: 0xffd166, ph: 0 },
      { x: 54, y: 44, z: -190, a: 0x38b6ff, b: 0xffffff, ph: 2.1 },
      { x: 18, y: 52, z: -210, a: 0xff9f1c, b: 0x2ec46a, ph: 4.2 },
    ];
    balloonSpecs.forEach((s) => {
      const b = makeHotAirBalloon(s.a, s.b);
      b.position.set(s.x, s.y, s.z);
      group.add(b);
      anims.push((t) => {
        b.position.y = s.y + Math.sin(t * 0.9 + s.ph) * 2.6;
        b.rotation.y = Math.sin(t * 0.4 + s.ph) * 0.3;
      });
    });
  } else if (style === 'candy') {
    // 奶油草莓远山
    const hillA = toonMat(0xff9ebb, { emissive: 0xff85a1, emissiveIntensity: 0.14 });
    const hillB = toonMat(0xffe5ec);
    for (let i = -5; i <= 5; i++) {
      const r = 26 + ((Math.abs(i) * 11) % 16);
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), i % 2 === 0 ? hillA : hillB);
      h.scale.set(1.45, 0.72, 0.7);
      h.position.set(i * 40, -2, -208);
      group.add(h);
    }
    // 远景糖果童话城堡剪影
    const castle = new THREE.Group();
    castle.position.set(62, -1, -196);
    const towerCols = [0xff85a1, 0xffd166, 0x72efdd];
    [[-14, 24, 6], [0, 34, 8], [14, 24, 6]].forEach(([tx, th, tr], idx) => {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr * 1.06, th, 12), toonMat(0xfff5f8));
      body.position.set(tx, th / 2, 0);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(tr * 1.25, th * 0.55, 12), toonMat(towerCols[idx]));
      roof.position.set(tx, th + th * 0.25, 0);
      castle.add(body, roof);
    });
    group.add(castle);
    // 糖果热气球
    const b1 = makeHotAirBalloon(0xff5d8f, 0xfff3b0);
    b1.position.set(-54, 42, -182);
    const b2 = makeHotAirBalloon(0x72efdd, 0xff85a1);
    b2.position.set(22, 50, -202);
    group.add(b1, b2);
    anims.push((t) => {
      b1.position.y = 42 + Math.sin(t * 0.85) * 2.8;
      b2.position.y = 50 + Math.cos(t * 0.75) * 2.4;
    });
  } else if (style === 'town') {
    // 阳光远山 + 彩色童话积木天际线
    const hillMat = toonMat(0x72cc70);
    for (let i = -5; i <= 5; i++) {
      const r = 24 + ((Math.abs(i) * 9) % 14);
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hillMat);
      h.scale.set(1.5, 0.55, 0.7);
      h.position.set(i * 42, -2, -212);
      group.add(h);
    }
    // 远方摩天轮剪影
    const wheel = new THREE.Group();
    wheel.position.set(-64, 26, -188);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(18, 0.7, 8, 24), toonMat(0xffd166, { emissive: 0xffb703, emissiveIntensity: 0.25 }));
    wheel.add(rim);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.45, 36, 0.45), toonMat(0xffffff));
      spoke.rotation.z = a;
      wheel.add(spoke);
      const pod = new THREE.Mesh(new THREE.SphereGeometry(1.9, 8, 8), toonMat([0xff595e, 0x38b6ff, 0x2ec46a, 0xffb703][i % 4]));
      pod.position.set(Math.cos(a) * 18, Math.sin(a) * 18, 0);
      wheel.add(pod);
    }
    const legL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 28, 1.2), toonMat(0xe2e8f0));
    legL.position.set(-64 - 8, 12, -189);
    legL.rotation.z = -0.25;
    const legR = legL.clone();
    legR.position.x = -64 + 8;
    legR.rotation.z = 0.25;
    group.add(wheel, legL, legR);
    anims.push((t) => { wheel.rotation.z = t * 0.22; });

    // 缓缓巡航的童话飞艇
    const airship = makeAirship();
    airship.position.set(36, 48, -185);
    group.add(airship);
    anims.push((t) => {
      airship.position.x = 20 + Math.sin(t * 0.14) * 58;
      airship.position.y = 48 + Math.sin(t * 0.7) * 2.2;
    });
  } else {
    // Star Bay：冰雪晶峰 + 动态极光 + 璀璨星空 + 巨型环形星球
    const peakMat = toonMat(0x4b4a9c, { emissive: 0x312e81, emissiveIntensity: 0.22 });
    const peakCapMat = toonMat(0xcceeff, { emissive: 0x7dd3fc, emissiveIntensity: 0.18 });
    for (let i = -6; i <= 6; i++) {
      if (i === 0) continue;
      const h = 24 + ((Math.abs(i) * 13) % 24);
      const r = 16 + ((Math.abs(i) * 7) % 10);
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), peakMat);
      peak.position.set(i * 32, h / 2 - 2, -206);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.42, 5), peakCapMat);
      cap.position.set(i * 32, h * 0.79 - 2, -206);
      group.add(peak, cap);
    }
    // 动态极光幕
    const aurora = createAuroraCurtain();
    group.add(aurora.mesh);
    anims.push((t) => { aurora.mat.uniforms.uTime.value = t; });

    // 巨型环形星球
    const planet = new THREE.Group();
    planet.position.set(66, 54, -200);
    const pBody = new THREE.Mesh(
      new THREE.SphereGeometry(14, 18, 14),
      glossMat(0xc084fc, { emissive: 0x7c3aed, emissiveIntensity: 0.35, roughness: 0.3 }),
    );
    const pRing = new THREE.Mesh(
      new THREE.TorusGeometry(23, 1.8, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x5ef2ff, transparent: true, opacity: 0.55 }),
    );
    pRing.rotation.x = Math.PI * 0.38;
    pRing.rotation.y = 0.3;
    planet.add(pBody, pRing);
    group.add(planet);
    anims.push((t) => {
      planet.rotation.y = t * 0.12;
      planet.position.y = 54 + Math.sin(t * 0.5) * 1.8;
    });

    // 300 颗璀璨夜空繁星
    const starCount = 260;
    const sGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.46;
      const rad = 320;
      sPos[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
      sPos[i * 3 + 1] = Math.cos(phi) * rad;
      sPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
    }
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    const sMat = new THREE.PointsMaterial({
      size: 2.6,
      map: getSoftDotTexture(),
      color: 0xfff8dc,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    group.add(new THREE.Points(sGeo, sMat));
  }

  return { group, anims };
}

/** 路肩小灯柱 / 童话花丛（每 4 片出现，极大提升速度参照和童话精致度） */
function makeRoadsideAccent(style, side) {
  const g = new THREE.Group();
  const isSpace = style === 'space';
  const isCandy = style === 'candy';
  const poleCol = isSpace ? 0x5ef2ff : isCandy ? 0xff85a1 : 0x525d70;
  const bulbCol = isSpace ? 0x72efdd : isCandy ? 0xfff3b0 : 0xffe66d;

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 2.7, 8), toonMat(poleCol));
  pole.position.y = 1.35;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.09), toonMat(poleCol));
  arm.position.set(-side * 0.28, 2.62, 0);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 8),
    new THREE.MeshBasicMaterial({ color: bulbCol }),
  );
  bulb.position.set(-side * 0.56, 2.48, 0);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 8, 8),
    new THREE.MeshBasicMaterial({ color: bulbCol, transparent: true, opacity: 0.26, depthWrite: false }),
  );
  halo.position.copy(bulb.position);
  g.add(pole, arm, bulb, halo);
  return g;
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
    this.backdropAnims = [];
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
    this.backdropAnims = [];

    // 1. Sky dome + Sun/Moon with layered warm glow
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
      new THREE.MeshBasicMaterial({ color: theme.sunColor, transparent: true, opacity: 0.24, depthWrite: false }),
    );
    sunHalo.position.copy(sun.position);
    this.group.add(sunHalo);

    const sunHaloOuter = new THREE.Mesh(
      new THREE.SphereGeometry(28, 16, 14),
      new THREE.MeshBasicMaterial({ color: theme.sunColor, transparent: true, opacity: 0.10, depthWrite: false }),
    );
    sunHaloOuter.position.copy(sun.position);
    this.group.add(sunHaloOuter);

    // 1.5 Horizon fairy-tale backdrop (hills, castles, aurora, balloons, airship!)
    const backdrop = createHorizonBackdrop(theme);
    this.group.add(backdrop.group);
    this.backdropAnims = backdrop.anims;

    // 2. Fluffy Clouds
    this.clouds = createClouds(theme.propStyle);
    this.group.add(this.clouds);

    // 3. Segmented Curved Road + Grass Terrain Slices (smoothly bend with curveX / curveY!)
    const SLICE_LEN = 7.5;
    const SLICE_COUNT = 34; // covers z = +18 to -237
    this.sliceLen = SLICE_LEN;
    this.sliceCount = SLICE_COUNT;

    const roadMat = toonMat(theme.roadColor);
    const grassMatA = toonMat(theme.groundColor);
    // 让相邻草带色彩过渡更柔和自然，消除刺眼斑马条纹感
    const softGrassB = new THREE.Color(theme.groundColor).lerp(new THREE.Color(theme.groundAccent), 0.36);
    const grassMatB = toonMat(softGrassB);
    const curbMatA = toonMat(theme.roadShoulderA);
    const curbMatB = toonMat(theme.roadShoulderB);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flowerCols = theme.propStyle === 'space'
      ? [0x5ef2ff, 0xc084fc, 0xffffff]
      : [0xff6b8b, 0xffe66d, 0xffffff, 0x72efdd];
    const flowerMats = flowerCols.map((c) => toonMat(c, { emissive: c, emissiveIntensity: theme.propStyle === 'space' ? 0.35 : 0.1 }));

    for (let i = 0; i < SLICE_COUNT; i++) {
      const slice = new THREE.Group();
      const baseZ = 16 - i * SLICE_LEN;

      // Ground strip
      const grass = new THREE.Mesh(
        new THREE.BoxGeometry(220, 0.5, SLICE_LEN + 0.25),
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

        // 路肩小花点缀（奇数片）
        if (i % 2 === 1) {
          const fl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 7, 6), flowerMats[(i + (side > 0 ? 1 : 0)) % flowerMats.length]);
          fl.position.set(side * (ROAD_WIDTH / 2 + 1.35 + (i % 3) * 0.35), 0.09, (side * 1.4));
          fl.scale.set(1.2, 0.7, 1.2);
          slice.add(fl);
        }
      });

      // 每 5 片一对童话路灯（极佳的速度感和层次感）
      if (i % 5 === 0) {
        [-1, 1].forEach((side) => {
          const lamp = makeRoadsideAccent(theme.propStyle, side);
          lamp.position.set(side * (ROAD_WIDTH / 2 + 1.1), 0, 0);
          slice.add(lamp);
        });
      }

      // Lane dividers: n lanes => n-1 divider lines, at each gap between lane centres
      if (i % 2 === 0) {
        LANE_DIVIDERS.forEach((lx) => {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 3.2), dashMat);
          dash.position.set(lx, 0.03, 0);
          slice.add(dash);
        });
      }

      slice.userData.baseZ = baseZ;
      slice.position.set(0, 0, baseZ);
      this.group.add(slice);
      this.roadSlices.push(slice);
    }

    // 4. Roadside fairy-tale props — 分三档距离带摆放
    const TRACK_LEN = 235;
    const PLAN = [
      { band: 'near', count: 32 },
      { band: 'mid', count: 26 },
      { band: 'far', count: 18 },
    ];
    let sideRun = 0;
    let lastSide = 1;

    for (const { band, count } of PLAN) {
      const [d0, d1] = PROP_BANDS[band];
      for (let i = 0; i < count; i++) {
        const prop = buildProp(theme.propStyle, band);
        const u0 = (i / count) * TRACK_LEN;
        const u = u0 + Math.random() * (TRACK_LEN / count) * 0.86;
        const z = 14 - u;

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
        prop.position.set(prop.userData.sideX, prop.userData.lift || 0, z);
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

    for (const fn of this.backdropAnims) fn(time, dt);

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
        rerollPropSize(prop);
      }
      const z = prop.userData.z;
      const off = getCurveOffset(z, curveX, curveY);

      const lift = prop.userData.lift || 0;
      const bob = lift ? Math.sin(time * 0.9 + (prop.userData.phase || 0)) * 0.7 : 0;
      prop.position.set(prop.userData.sideX + off.x, off.y + lift + bob, z);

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

import * as THREE from 'three';
import { toonMat, glossMat, makeCanvasTexture, ROAD_WIDTH, LANE_X, getCurveOffset } from './toon.js';
import { makeProp, rerollPropSize, PROP_BANDS } from './props.js';

// 分隔线画在相邻车道中心的中点：n 条车道 → n-1 条线
const LANE_DIVIDERS = LANE_X.slice(1).map((x, i) => (LANE_X[i] + x) / 2);

// ── 蜿蜒路面 / 风景分段 ─────────────────────────────────────────
//
// 赛道是一个 235 米长的循环。切 4 段，每段 58.75 米，各有自己的道具组合
// 和疏密 —— 骑过去时路边从松林、蘑菇谷换到小屋村、风车坡。
export const TRACK_LEN = 235;
export const ZONE_COUNT = 4;
export const ZONE_LEN = TRACK_LEN / ZONE_COUNT;
const ROAD_STRIPE_LEN = 7.5;   // 车道虚线 / 路缘条纹一个重复的长度

const hexCss = (hex) => `#${hex.toString(16).padStart(6, '0')}`;

/** 沥青贴图：底色 + 三条车道虚线 + 两侧实线。一个重复 = 7.5 米。 */
function createRoadTexture(theme) {
  const tex = makeCanvasTexture(512, 1024, (ctx, w, h) => {
    ctx.fillStyle = hexCss(theme.roadColor);
    ctx.fillRect(0, 0, w, h);
    // 轻微斑驳：整片纯色像塑料，加点随机深浅才像柏油
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.045})`;
      ctx.beginPath();
      ctx.ellipse(
        Math.random() * w, Math.random() * h,
        6 + Math.random() * 26, 3 + Math.random() * 12,
        Math.random() * Math.PI, 0, Math.PI * 2,
      );
      ctx.fill();
    }
    const dashH = h * (3.2 / ROAD_STRIPE_LEN);
    const lineW = w * (0.18 / ROAD_WIDTH);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (const laneX of LANE_DIVIDERS) {
      const cx = ((laneX + ROAD_WIDTH / 2) / ROAD_WIDTH) * w;
      ctx.fillRect(cx - lineW / 2, 0, lineW, dashH);
    }
    // 路肩内侧的白色边线（实线）
    const edgeW = w * (0.12 / ROAD_WIDTH);
    const inset = w * (0.38 / ROAD_WIDTH);
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillRect(inset, 0, edgeW, h);
    ctx.fillRect(w - inset - edgeW, 0, edgeW, h);
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** 两色交替的条带贴图（草地深浅 / 路缘糖果条）。一个重复 = 7.5 米。 */
function createStripeTexture(a, b) {
  const tex = makeCanvasTexture(2, 64, (ctx, w, h) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, w, h / 2);
    ctx.fillStyle = b;
    ctx.fillRect(0, h / 2, w, h / 2);
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** 一条 n 个采样点的带状网格：左右两列顶点 + 索引。 */
function makeRibbonGeometry(sampleCount) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(sampleCount * 2 * 3);
  const uv = new Float32Array(sampleCount * 2 * 2);
  const idx = [];
  for (let i = 0; i < sampleCount - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // toon 材质是带光照的：没有法线就整片黑。路面基本是水平的，
  // 用一个固定的向上法线就够（纵向起伏很小，不值得每帧重算）。
  const nrm = new Float32Array(sampleCount * 2 * 3);
  for (let i = 0; i < sampleCount * 2; i++) nrm[i * 3 + 1] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -120), 320);
  return geo;
}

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

/** 草地网格：sampleCount 行 × colCount 列顶点，列之间连成四边形。 */
function makeGroundGeometry(sampleCount, colCount) {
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

// 每段风景的道具组合（权重）+ 疏密 + 路肩花色。
// band 只放该尺寸档存在的类型，否则远处的道具会被当成近处的尺寸。
const THEME_ZONES = {
  forest: [
    {
      name: '松林深处', density: 1.15, flowers: [0xff6b8b, 0xffe66d, 0xffffff],
      pools: { near: [['pine', 1.2], ['mushroom', 1]], mid: [['pine', 4], ['mushroom', 0.3]], far: [['pine', 1]] },
    },
    {
      name: '蘑菇草甸', density: 1.3, flowers: [0xc084fc, 0xffffff, 0xffe66d],
      pools: { near: [['mushroom', 3.4]], mid: [['mushroom', 1.5], ['pine', 1]], far: [['pine', 0.7]] },
    },
    {
      name: '小屋村', density: 1.0, flowers: [0xff6b8b, 0x72efdd, 0xffe66d],
      pools: { near: [['mushroom', 1], ['pine', 0.7]], mid: [['cottage', 2.4], ['pine', 1]], far: [['pine', 1], ['windmill', 0.35]] },
    },
    {
      name: '风车坡', density: 0.8, flowers: [0xffe66d, 0xff9f1c, 0xffffff],
      pools: { near: [['mushroom', 2], ['pine', 0.4]], mid: [['pine', 2.4], ['cottage', 0.6]], far: [['windmill', 1.4], ['pine', 0.5]] },
    },
  ],
  candy: [
    {
      name: '棒棒糖道', density: 1.15, flowers: [0xff6b8b, 0xfff3b0, 0xffffff],
      pools: { near: [['wrappedCandy', 3]], mid: [['lollipop', 3]], far: [['lollipop', 0.8], ['candyTree', 0.6]] },
    },
    {
      name: '糖果树林', density: 1.1, flowers: [0xff85a1, 0xffe66d, 0x72efdd],
      pools: { near: [['wrappedCandy', 2]], mid: [['candyTree', 3.4], ['lollipop', 0.8]], far: [['candyTree', 1.8]] },
    },
    {
      name: '姜饼村', density: 0.95, flowers: [0xfff3b0, 0xff6b8b, 0xffffff],
      pools: { near: [['wrappedCandy', 1.2], ['mushroom', 1]], mid: [['cottage', 2.6]], far: [['candyTree', 0.8], ['pine', 0.4]] },
    },
    {
      name: '糖霜草甸', density: 0.85, flowers: [0xffe66d, 0xff85a1, 0x72efdd],
      pools: { near: [['mushroom', 3]], mid: [['mushroom', 2], ['candyTree', 1]], far: [['candyTree', 0.7]] },
    },
  ],
  town: [
    {
      name: '积木街区', density: 1.1, flowers: [0x38b6ff, 0xffe66d, 0xffffff],
      pools: { near: [['pine', 1], ['mushroom', 0.7]], mid: [['cottage', 2.6]], far: [['windmill', 0.6], ['pine', 0.9]] },
    },
    {
      name: '风车田野', density: 0.95, flowers: [0xffd166, 0xff9f1c, 0xffffff],
      pools: { near: [['mushroom', 1]], mid: [['pine', 2], ['windmill', 0.8]], far: [['windmill', 1.6]] },
    },
    {
      name: '阳光公园', density: 1.2, flowers: [0xff6b8b, 0xffe66d, 0x72efdd],
      pools: { near: [['mushroom', 2.6], ['pine', 1]], mid: [['pine', 3]], far: [['pine', 1.2]] },
    },
    {
      name: '集市广场', density: 1.0, flowers: [0x38b6ff, 0xff6b8b, 0xffffff],
      pools: { near: [['pine', 0.8], ['mushroom', 1.2]], mid: [['cottage', 2], ['pine', 1.2]], far: [['windmill', 0.5], ['pine', 0.8]] },
    },
  ],
  space: [
    {
      name: '水晶原野', density: 1.1, flowers: [0x5ef2ff, 0xc084fc, 0xffffff],
      pools: { near: [['crystal', 2.4]], mid: [['crystal', 2]], far: [['crystal', 0.8]] },
    },
    {
      name: '雪松林', density: 1.15, flowers: [0x5ef2ff, 0xffffff, 0xdfe8ff],
      pools: { near: [['pineSnow', 1.4]], mid: [['pineSnow', 3]], far: [['pineSnow', 1.5]] },
    },
    {
      name: '星环高地', density: 0.9, flowers: [0xc084fc, 0x5ef2ff, 0xffd166],
      pools: { near: [['crystal', 1.4]], mid: [['pineSnow', 1.2], ['crystal', 1]], far: [['planet', 1.5], ['pineSnow', 0.5]] },
    },
    {
      name: '冻湖', density: 0.95, flowers: [0xdfe8ff, 0x5ef2ff, 0xc084fc],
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

// ── 主题道具：建模交给 props.js，这里只负责「这一段路放什么、摆在哪」──

export class SceneryManager {
  constructor(scene, theme) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.props = [];
    this.accents = [];
    this.ribbons = [];
    this.ribbonMats = [];
    this.zoneMats = [];
    this.backdropAnims = [];
    this.curveTravel = 0;
    this.scrollZ = 0;
    // 远景太阳光晕的强度系数：1 = 原样，0 = 完全关掉（首页用 0）
    this._sunGlow = 1;
    this.sunHalos = [];

    this.buildTheme(theme);
  }

  /** 太阳光晕强度：首页镜头正对天空，光晕会压住标题，所以首页设为 0 */
  setSunGlow(scale = 1) {
    this._sunGlow = Math.max(0, Math.min(1, Number(scale) || 0));
    this._applySunGlow();
  }

  _applySunGlow() {
    for (const h of this.sunHalos || []) {
      h.mesh.material.opacity = h.base * this._sunGlow;
      h.mesh.visible = h.base * this._sunGlow > 0.001;
    }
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
    this.accents = [];
    this.backdropAnims = [];
    this.sunHalos = [];

    // 1. Sky dome + Sun/Moon with layered warm glow
    this.skyDome = createSkyDome(theme);
    this.group.add(this.skyDome);

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(12, 18, 16),
      new THREE.MeshBasicMaterial({ color: theme.sunColor }),
    );
    sun.position.set(-48, 56, -210);
    this.group.add(sun);

    // 远景太阳的暖光晕。首页镜头正对这段天空，光晕太大片会把标题
    //「Words Game」冲得发灰，所以首页模式下由 World3D 把它调低/关掉
    //（见 setSunGlow）；骑行时的天空保持原来的暖光氛围。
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

    this.sunHalos = [
      { mesh: sunHalo, base: 0.24 },
      { mesh: sunHaloOuter, base: 0.10 },
    ];
    this._applySunGlow();

    // 1.5 Horizon fairy-tale backdrop (hills, castles, aurora, balloons, airship!)
    const backdrop = createHorizonBackdrop(theme);
    this.group.add(backdrop.group);
    this.backdropAnims = backdrop.anims;

    // 2. Fluffy Clouds
    this.clouds = createClouds(theme.propStyle);
    this.group.add(this.clouds);

    // 3. 连续路面带：每 3.2 米采样一次中心线，路面 / 草地 / 路缘全部贴着
    //    同一条曲线走。上一版是 34 块矩形各自平移、不旋转，弯道就是台阶；
    //    现在是一整条带子，切线连续，远看就是一条真正会拐弯的路。
    this.trackLen = TRACK_LEN;
    this.zoneLen = ZONE_LEN;
    this.sampleBack = 18;
    this.sampleAhead = 252;
    this.sampleStep = 3.2;
    this.sampleCount = Math.ceil((this.sampleBack + this.sampleAhead) / this.sampleStep) + 1;

    // 旧主题的贴图 / 几何必须显式释放，否则来回切几轮就吃满显存
    if (this.roadTex) this.roadTex.dispose();
    if (this.groundTex) this.groundTex.dispose();
    if (this.curbTex) this.curbTex.dispose();
    this.ribbonMats?.forEach((m) => m.dispose());
    this.zoneMats?.forEach((m) => m.dispose());
    this.ribbons.forEach((r) => r.geo.dispose());
    this.ribbons = [];

    this.roadTex = createRoadTexture(theme);
    const grassB = new THREE.Color(theme.groundColor).lerp(new THREE.Color(theme.groundAccent), 0.42);
    this.groundTex = createStripeTexture(hexCss(theme.groundColor), hexCss(grassB.getHex()));
    this.curbTex = createStripeTexture(hexCss(theme.roadShoulderA), hexCss(theme.roadShoulderB));

    const roadMat = toonMat(0xffffff, { side: THREE.DoubleSide });
    roadMat.map = this.roadTex;
    roadMat.needsUpdate = true;
    const groundMat = toonMat(0xffffff, { side: THREE.DoubleSide });
    groundMat.map = this.groundTex;
    groundMat.needsUpdate = true;
    const curbMat = toonMat(0xffffff, { side: THREE.DoubleSide });
    curbMat.map = this.curbTex;
    curbMat.needsUpdate = true;
    this.ribbonMats = [roadMat, groundMat, curbMat];

    const addRibbon = (width, center, yOffset, material, receiveShadow) => {
      const geo = makeRibbonGeometry(this.sampleCount);
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = receiveShadow;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.ribbons.push({ geo, mesh, width, center, yOffset });
    };

    const addGround = (cols, yOffset, material, receiveShadow) => {
      const geo = makeGroundGeometry(this.sampleCount, cols.length);
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = receiveShadow;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.ribbons.push({ geo, mesh, cols, yOffset });
    };

    addGround(GROUND_COLS, -0.09, groundMat, true);                    // 草地
    addRibbon(ROAD_WIDTH, 0, 0.02, roadMat, true);                    // 沥青 + 车道虚线
    addRibbon(0.7, -(ROAD_WIDTH / 2 + 0.35), 0.055, curbMat, true);   // 左路缘
    addRibbon(0.7, ROAD_WIDTH / 2 + 0.35, 0.055, curbMat, true);      // 右路缘

    // 4. 路边风景：把 235 米赛道切成 4 个风景段，每段一套道具组合
    //    （松林 / 蘑菇谷 / 小屋村 / 风车坡 …）。骑过去时路边会换景，
    //    而不是整条路只有同一种树。密度也按段区分，有疏有密才像自然风景。
    this.accents = [];
    const zones = THEME_ZONES[theme.propStyle] || THEME_ZONES.forest;

    // 4a. 童话路灯：每 26 米一对，跟着切线一起转
    for (let i = 0; i * 26 < TRACK_LEN; i++) {
      const u = i * 26 + 4;
      [-1, 1].forEach((side) => {
        const lamp = makeRoadsideAccent(theme.propStyle, side);
        this.group.add(lamp);
        this.accents.push({ group: lamp, u, lateral: side * (ROAD_WIDTH / 2 + 1.15), kind: 'lamp' });
      });
    }

    // 4b. 路肩花丛：每段路有自己的配色，换景时颜色也跟着换
    this.zoneMats = [];
    const flowerMats = zones.map((z) => (z.flowers || []).map((c) => {
      const m = toonMat(c, { emissive: c, emissiveIntensity: theme.propStyle === 'space' ? 0.35 : 0.1 });
      this.zoneMats.push(m);
      return m;
    }));
    const FLOWER_COUNT = 34;
    for (let i = 0; i < FLOWER_COUNT; i++) {
      const u = (i / FLOWER_COUNT) * TRACK_LEN + Math.random() * 3;
      const zi = Math.min(ZONE_COUNT - 1, Math.floor(u / ZONE_LEN));
      const mats = flowerMats[zi]?.length ? flowerMats[zi] : flowerMats[0];
      const side = i % 2 ? 1 : -1;
      const g = new THREE.Group();
      for (let k = 0; k < 2; k++) {
        const fl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 7, 6), mats[(i + k) % mats.length]);
        fl.position.set((k - 0.5) * 0.65, 0.06, (k % 2 ? 0.3 : -0.2));
        fl.scale.set(1.2, 0.7, 1.2);
        g.add(fl);
      }
      this.group.add(g);
      this.accents.push({
        group: g,
        u,
        lateral: side * (ROAD_WIDTH / 2 + 1.45 + Math.random() * 0.5),
        kind: 'flower',
      });
    }

    // 4c. 风景段道具：每段一条独立的距离带 + 自己的权重表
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

    for (const { band, count } of PLAN) {
      const [d0, d1] = PROP_BANDS[band];
      for (let zi = 0; zi < ZONE_COUNT; zi++) {
        const zone = zones[zi];
        const n = Math.max(0, Math.round((count * zoneWeights[zi]) / weightSum));
        for (let i = 0; i < n; i++) {
          const u = zi * ZONE_LEN + ((i + Math.random() * 0.9) / Math.max(1, n)) * ZONE_LEN;
          const type = pickFromPool(zone.pools[band] || zone.pools.near);
          const prop = makeProp(type);
          if (!prop) continue;
          prop.userData.band = band;

          let side;
          if (sideRun >= 3) side = -lastSide;
          else side = Math.random() < 0.5 ? -1 : 1;
          sideRun = side === lastSide ? sideRun + 1 : 1;
          lastSide = side;

          rerollPropSize(prop);
          prop.userData.sideX = side * (ROAD_WIDTH / 2 + d0 + Math.random() * (d1 - d0));
          prop.userData.z = 14 - u;
          prop.userData.side = side;
          prop.userData.farShadow = band !== 'far';
          prop.userData.baseRot = prop.rotation.y;
          this.group.add(prop);
          this.props.push(prop);
        }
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

    // 构造后不一定马上有人调 update：先把所有东西摆到首帧该在的位置，
    // 否则道具会在原点闪一帧。
    this.update(0, 0, 0, this.curveTravel || 0);
  }

  /**
   * 按当前弯道相位重算四条路面带（草地 / 沥青 / 左右路缘）。
   *
   * 每个采样点都取中心线 + 法线方向，所以带子会跟着弯道整体旋转；
   * UV 的 v 用绝对里程（travel + d），贴图里的车道虚线和路缘条纹
   * 就会像真实路面一样朝玩家滚过来。
   */
  _updateRibbons(travel, scroll = travel) {
    for (const r of this.ribbons) {
      const pos = r.geo.attributes.position;
      const uv = r.geo.attributes.uv;
      if (r.cols) {
        // 草地：逐列更新，格子短，弯道上不会跨到路面
        const cols = r.cols;
        const nc = cols.length;
        for (let i = 0; i < this.sampleCount; i++) {
          const d = -this.sampleBack + i * this.sampleStep;
          const off = getCurveOffset(-d, travel);
          const y = off.y + r.yOffset;
          const v = (scroll + d) / ROAD_STRIPE_LEN;
          for (let k = 0; k < nc; k++) {
            const c = cols[k];
            const vi = i * nc + k;
            pos.setXYZ(vi, off.x + c * off.nx, y, -d + c * off.nz);
            uv.setXY(vi, k / (nc - 1), v);
          }
        }
      } else {
        // 沥青 / 路缘：左右两列顶点
        const half = r.width / 2;
        for (let i = 0; i < this.sampleCount; i++) {
          const d = -this.sampleBack + i * this.sampleStep;
          const off = getCurveOffset(-d, travel);
          const y = off.y + r.yOffset;
          const cL = r.center - half;
          const cR = r.center + half;
          pos.setXYZ(i * 2, off.x + cL * off.nx, y, -d + cL * off.nz);
          pos.setXYZ(i * 2 + 1, off.x + cR * off.nx, y, -d + cR * off.nz);
          // UV 用「累计滚动里程」而不是弯道相位：首页弯道形状不动，
          // 但车道虚线 / 草地条纹仍要持续滚动，才有速度感。
          const v = (scroll + d) / ROAD_STRIPE_LEN;
          uv.setXY(i * 2, 0, v);
          uv.setXY(i * 2 + 1, 1, v);
        }
      }
      pos.needsUpdate = true;
      uv.needsUpdate = true;
    }
  }

  update(dt, time, speed, travel = 0, scroll = travel) {
    const dz = speed * dt;

    for (const fn of this.backdropAnims) fn(time, dt);

    // 路面带：整条带子按当前弯道相位重算，切线连续，没有接缝
    this._updateRibbons(travel, scroll);

    // Recycle & animate roadside props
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
        off.y + lift + bob,
        z + side * off.nz,
      );
      prop.rotation.y = (prop.userData.baseRot || 0) + off.yaw;

      const wantShadow = prop.userData.farShadow && z > -70;
      if (prop.userData.shadowOn !== wantShadow) {
        prop.userData.shadowOn = wantShadow;
        prop.traverse((o) => { if (o.isMesh) o.castShadow = wantShadow && o.userData.castWanted !== false; });
      }

      if (prop.userData.animate) prop.userData.animate(time, dt);
    }

    // 路灯 / 花丛沿弯道滚动
    for (const acc of this.accents) {
      acc.u -= dz;
      if (acc.u < -20) acc.u += TRACK_LEN;
      const off = getCurveOffset(-acc.u, travel);
      acc.group.position.set(
        off.x + acc.lateral * off.nx,
        off.y,
        -acc.u + acc.lateral * off.nz,
      );
      if (acc.kind === 'lamp') acc.group.rotation.y = off.yaw;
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

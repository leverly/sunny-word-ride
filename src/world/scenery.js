import * as THREE from 'three';
import { toonMat, glossMat, makeCanvasTexture, ROAD_WIDTH, LANE_X, getCurveOffset } from './toon.js';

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

// ── 4 Theme Prop Builders ──
function makePineTree(snowy = false) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.8, 8), toonMat(0x8d5524));
  trunk.position.y = 0.9;
  trunk.castShadow = true;
  g.add(trunk);
  const colors = snowy ? [0x6fd0d8, 0xb8f0ff, 0xffffff] : [0x22a858, 0x2ec96b, 0x4be07e];
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.9 - i * 0.42, 2.3 - i * 0.22, 9), toonMat(colors[i]));
    cone.position.y = 2.4 + i * 1.35;
    cone.castShadow = true;
    g.add(cone);
  }
  return g;
}

function makeMushroom() {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.95, 10), toonMat(0xfff4e0));
  stem.position.y = 0.48;
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    toonMat(0xff4d6d),
  );
  cap.position.y = 0.85;
  cap.castShadow = true;
  g.add(stem, cap);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), toonMat(0xffffff));
    dot.position.set(Math.cos(a) * 0.55, 1.25, Math.sin(a) * 0.55);
    g.add(dot);
  }
  return g;
}

function makeLollipop() {
  const g = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.6, 8), toonMat(0xffffff));
  stick.position.y = 1.8;
  g.add(stick);
  const palette = [0xff5d8f, 0xffbe0b, 0x38b6ff, 0x9b5de5, 0x00f5d4];
  const col = palette[Math.floor(Math.random() * palette.length)];
  const candy = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.42, 18), toonMat(col));
  candy.rotation.x = Math.PI / 2;
  candy.position.y = 3.9;
  candy.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.12, 8, 18), toonMat(0xffffff));
  ring.position.set(0, 3.9, 0.19);
  g.add(candy, ring);
  return g;
}

function makeCandyTree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2.2, 8), toonMat(0xf4a261));
  trunk.position.y = 1.1;
  g.add(trunk);
  const cols = [0xff85a1, 0xffd166, 0x72efdd, 0xc77dff];
  const mainCol = cols[Math.floor(Math.random() * cols.length)];
  const top = new THREE.Mesh(new THREE.SphereGeometry(1.55, 14, 12), toonMat(mainCol));
  top.position.y = 3.1;
  top.castShadow = true;
  g.add(top);
  return g;
}

function makeCottage() {
  const g = new THREE.Group();
  const wallCols = [0xfff3b0, 0xffcad4, 0xbde0fe, 0xcaffbf];
  const roofCols = [0xff595e, 0x3a86ff, 0xff9f1c, 0x8338ec];
  const idx = Math.floor(Math.random() * wallCols.length);
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 3.0), toonMat(wallCols[idx]));
  base.position.y = 1.3;
  base.castShadow = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.7, 1.9, 4), toonMat(roofCols[idx]));
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 3.5;
  roof.castShadow = true;
  const win = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.75, 0.1),
    toonMat(0xffe66d, { emissive: 0xffc300, emissiveIntensity: 0.35 }),
  );
  win.position.set(0, 1.5, 1.52);
  g.add(base, roof, win);
  return g;
}

function makeWindmill() {
  const g = new THREE.Group();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.15, 5.4, 10), toonMat(0xffffff));
  tower.position.y = 2.7;
  tower.castShadow = true;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.1, 10), toonMat(0xff595e));
  cap.position.y = 5.9;
  const blades = new THREE.Group();
  blades.position.set(0, 4.9, 0.75);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.5, 0.08), toonMat(0xffd166));
    b.position.y = 1.2;
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    arm.add(b);
    blades.add(arm);
  }
  g.add(tower, cap, blades);
  g.userData.spinMesh = blades;
  return g;
}

function makeCrystal() {
  const g = new THREE.Group();
  const cols = [0x5ef2ff, 0xc084fc, 0xff6bcb, 0x60a5fa];
  const col = cols[Math.floor(Math.random() * cols.length)];
  const mat = glossMat(col, { emissive: col, emissiveIntensity: 0.45, roughness: 0.18 });
  for (let i = 0; i < 3; i++) {
    const h = 2.2 + Math.random() * 2.6;
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.65 - i * 0.1, 0), mat);
    c.scale.set(0.7, h / 1.1, 0.7);
    c.position.set((i - 1) * 0.65, h * 0.42, (Math.random() - 0.5) * 0.5);
    c.rotation.z = (i - 1) * 0.22;
    g.add(c);
  }
  return g;
}

function makeFloatingPlanet() {
  const g = new THREE.Group();
  const cols = [0xff6b8b, 0x5ef2ff, 0xffd166, 0xa855f7];
  const col = cols[Math.floor(Math.random() * cols.length)];
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 16, 14),
    toonMat(col, { emissive: col, emissiveIntensity: 0.25 }),
  );
  sphere.position.y = 5.4;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.85, 0.14, 8, 28),
    toonMat(0xfff3b0, { emissive: 0xffd166, emissiveIntensity: 0.3 }),
  );
  ring.position.y = 5.4;
  ring.rotation.x = Math.PI * 0.36;
  ring.rotation.y = 0.4;
  g.add(sphere, ring);
  g.userData.bobMesh = g;
  return g;
}

function buildProp(style) {
  const r = Math.random();
  if (style === 'forest') {
    return r < 0.72 ? makePineTree(false) : makeMushroom();
  }
  if (style === 'candy') {
    return r < 0.52 ? makeLollipop() : makeCandyTree();
  }
  if (style === 'town') {
    if (r < 0.45) return makeCottage();
    if (r < 0.72) return makeWindmill();
    return makePineTree(false);
  }
  // space
  if (r < 0.48) return makeCrystal();
  if (r < 0.80) return makePineTree(true);
  return makeFloatingPlanet();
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

    // 4. Roadside fairy-tale props (left & right)
    const PROP_COUNT = 46;
    for (let i = 0; i < PROP_COUNT; i++) {
      const prop = buildProp(theme.propStyle);
      const side = i % 2 === 0 ? -1 : 1;
      const distFromRoad = ROAD_WIDTH / 2 + 3.2 + Math.random() * 18;
      const z = 12 - (i / PROP_COUNT) * 230;
      const scale = 0.85 + Math.random() * 0.55;
      prop.scale.setScalar(scale);
      prop.rotation.y = Math.random() * Math.PI * 2;
      prop.userData.sideX = side * distFromRoad;
      prop.userData.z = z;
      this.group.add(prop);
      this.props.push(prop);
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
      }
      const z = prop.userData.z;
      const off = getCurveOffset(z, curveX, curveY);
      prop.position.set(prop.userData.sideX + off.x, off.y, z);

      if (prop.userData.spinMesh) {
        prop.userData.spinMesh.rotation.z -= dt * 2.2;
      }
      if (prop.userData.bobMesh) {
        prop.position.y += Math.sin(time * 2.4 + prop.userData.sideX) * 0.45;
      }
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

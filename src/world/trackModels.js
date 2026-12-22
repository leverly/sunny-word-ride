import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvasTexture } from './toon.js';
import { studioMat } from './surfaces.js';

// 每种道具只建一次。克隆的是可独立移动的节点，贴图、材质和网格由各赛道共用。
const templates = new Map();
export function trackModel(kind) {
  if (!templates.has(kind)) templates.set(kind, builders[kind]());
  return templates.get(kind).clone();
}

function part(parent, geometry, material, cast = true) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// 从正反两面都能看到的浮雕：浅色切边、深色刻槽、中央凸起。星星保留切面，心形抛光。
function token(heart) {
  const outline = [];
  const count = heart ? 48 : 10;
  for (let i = 0; i < count; i++) {
    const a = 2 * Math.PI * i / count;
    if (heart) {
      const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
      outline.push([-0.73 * Math.sin(a) ** 3, (y + 2.55) * 0.047]);
    } else {
      const r = i % 2 ? 0.244 : 0.485;
      outline.push([-Math.sin(a) * r, Math.cos(a) * r]);
    }
  }
  const rings = heart
    ? [[1, 0, 0xab1244], [0.965, 0.09, 0xff4575], [0.88, 0.145, 0xff88a0], [0.70, 0.20, 0xff275c], [0.36, 0.238, 0xfa164c]]
    : [[1, 0, 0xc36a10], [1, 0.055, 0xffa41e], [0.91, 0.098, 0xfff49a], [0.78, 0.098, 0xffc934], [0.72, 0.078, 0xd77b06], [0.66, 0.1, 0xffe251]];
  const pos = [], colors = [], indices = [];
  for (const side of [1, -1]) {
    const face = (a, b, c) => side > 0 ? indices.push(a, b, c) : indices.push(a, c, b);
    for (const [scale, z, color] of rings) {
      const tint = new THREE.Color(color);
      const base = pos.length / 3;
      outline.forEach(([x, y], i) => {
        pos.push(x * scale, y * scale, z * side);
        colors.push(tint.r, tint.g, tint.b);
        if (z === 0) return;
        const a = base + i, b = base + (i + 1) % count;
        face(a - count, b - count, a);
        face(b - count, b, a);
      });
    }
    const center = pos.length / 3;
    pos.push(0, 0, side * (heart ? 0.254 : 0.168));
    colors.push(...new THREE.Color(heart ? 0xff2458 : 0xffed73).toArray());
    for (let i = 0; i < count; i++) face(center - count + i, center - count + (i + 1) % count, center);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.center();
  geo.computeVertexNormals();
  const group = new THREE.Group();
  part(group, geo, studioMat(0xffffff, {
    vertexColors: true, flatShading: !heart, roughness: heart ? 0.24 : 0.29,
    metalness: heart ? 0.06 : 0.48, envMapIntensity: 1.05,
    emissive: heart ? 0xff124a : 0xffa000, emissiveIntensity: heart ? 0.18 : 0.27,
  }));
  if (heart) {
    const ring = part(group, new THREE.TorusGeometry(0.84, 0.029, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xfff3f8, transparent: true, opacity: 0.76, depthWrite: false }), false);
    ring.position.z = -0.18;
  }
  return group;
}

function cone() {
  const group = new THREE.Group();
  const rubber = studioMat(0x333647, { roughness: 0.84 });
  part(group, new RoundedBoxGeometry(0.95, 0.12, 0.95, 2, 0.055), rubber).position.y = 0.06;
  // 中空锥口和加厚的底圈与锥身一体成形。反光膜沿锥面贴合，不再悬在表面。
  const profile = [[0.43, 0.115], [0.43, 0.15], [0.416, 0.17], [0.38, 0.19],
    [0.092, 0.995], [0.085, 1.015], [0.076, 1.023], [0.058, 1.023], [0.054, 1.013], [0.054, 0.87], [0, 0.87]];
  const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, i % profile.length > 7 ? 0.02 : geo.attributes.position.getY(i) / 1.05);
  const map = makeCanvasTexture(16, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ff6308'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#742617'; ctx.fillRect(0, 232, w, 24);
    for (const y of [58, 118]) {
      ctx.fillStyle = '#d94406'; ctx.fillRect(0, y, w, 35);
      ctx.fillStyle = '#fffdf1'; ctx.fillRect(0, y, w, 32);
    }
  });
  part(group, geo, studioMat(0xffffff, { map, roughness: 0.34 }));
  return group;
}

function barrier() {
  const group = new THREE.Group();
  const supports = [], feet = [];
  for (const x of [-0.94, 0.94]) {
    supports.push(new RoundedBoxGeometry(0.14, 1.22, 0.16, 1, 0.025).translate(x, 0.69, -0.105));
    feet.push(new RoundedBoxGeometry(0.33, 0.13, 0.78, 1, 0.055).translate(x, 0.065, -0.06));
  }
  part(group, mergeGeometries(supports), studioMat(0xa1b0c2, { metalness: 0.55, roughness: 0.38 }));
  part(group, mergeGeometries(feet), studioMat(0x323746, { roughness: 0.8 }));
  const map = makeCanvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffbd23'; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.transform(1, 0, -0.52, 1, 0, 0);
    ctx.fillStyle = '#212739';
    for (let x = 0; x < w + 100; x += 116) ctx.fillRect(x, 0, 55, h);
    ctx.restore();
    ctx.fillStyle = '#ffe077'; ctx.fillRect(0, 0, w, 6);
    ctx.fillStyle = '#a65917'; ctx.fillRect(0, h - 6, w, 6);
    for (const x of [51, 461]) for (const y of [22, 106]) {
      ctx.fillStyle = '#252535'; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e4ebf0'; ctx.beginPath(); ctx.arc(x, y - 1, 5, 0, Math.PI * 2); ctx.fill();
    }
  });
  const board = new RoundedBoxGeometry(2.35, 0.62, 0.28, 2, 0.055);
  // 顶面和侧面停在包边颜色，避免把正面的条纹和铆钉再印一遍。
  const { uv, normal } = board.attributes;
  for (let i = 0; i < uv.count; i++) if (Math.abs(normal.getZ(i)) < 0.01) uv.setXY(i, 0.5, normal.getY(i) < 0 ? 0.02 : 0.98);
  part(group, board, studioMat(0xffffff, { map, roughness: 0.39 })).position.y = 1.05;
  // A raised double chevron reads as "jump" even without the yellow stripes.
  const ink = studioMat(0x253452, { roughness: .38 });
  const reflector = studioMat(0xff622e, { emissive: 0xff4112, emissiveIntensity: .52 });
  part(group, new THREE.CylinderGeometry(.394, .39, .12, 8).rotateX(Math.PI/2), ink).position.set(0, 1.05, .173);
  part(group, new THREE.CylinderGeometry(.342, .342, .038, 8).rotateX(Math.PI/2), reflector)
    .position.set(0, 1.05, .241);
  const marks = [], caps = [], lights = [];
  for (const side of [-1, 1]) {
    for (const y of [1.0, 1.158]) {
      marks.push(new RoundedBoxGeometry(.238, .084, .042, 1, .02)
        .rotateZ(-side*.59).translate(side*.081, y, .27));
    }
    caps.push(new RoundedBoxGeometry(.31,.12,.28,1,.04).translate(.94*side, 1.4, 0));
    lights.push(new THREE.SphereGeometry(.12,12,8).scale(1,1.32,1).translate(.94*side, 1.465, 0));
  }
  part(group, mergeGeometries(caps), ink);
  part(group, mergeGeometries(lights), reflector);
  part(group, mergeGeometries(marks), new THREE.MeshBasicMaterial({ color: 0xfffbe5 }), false);
  return group;
}

function deck(ramp) {
  const group = new THREE.Group();
  const width = ramp ? 2.3 : 2.4;
  const length = ramp ? 3.8 : 5.2;
  const height = ramp ? 0.92 : 0.06;
  const slope = ramp ? Math.atan2(height, length) : 0;
  const run = length / Math.cos(slope);
  if (ramp) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(length, 0); shape.lineTo(length, height); shape.closePath();
    const body = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    body.translate(-length / 2, 0, -width / 2).rotateY(Math.PI / 2);
    part(group, body, studioMat(0xb12e55, { metalness: 0.21 }));
  } else {
    part(group, new RoundedBoxGeometry(width, height, length, 1, 0.028), studioMat(0x126776), false).position.y = height / 2;
  }
  const map = makeCanvasTexture(256, 512, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, 0);
    bg.addColorStop(0, '#233248'); bg.addColorStop(0.08, ramp ? '#ff376b' : '#00cbb5');
    bg.addColorStop(0.5, ramp ? '#c3214b' : '#007e8a');
    bg.addColorStop(0.92, ramp ? '#ff376b' : '#00cbb5'); bg.addColorStop(1, '#233248');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#13233d55';
    for (let y = 4; y < h; y += 8) ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = ramp ? '#ffe45a' : '#65fff2';
    for (const x of [9, 239]) for (let y = 6; y < h; y += 50) ctx.fillRect(x, y, 8, 42);
    ctx.lineJoin = 'round';
    for (const y of [58, 219, 380]) {
      ctx.beginPath(); ctx.moveTo(45, y + 68); ctx.lineTo(128, y); ctx.lineTo(211, y + 68);
      ctx.strokeStyle = ramp ? '#9b2340' : '#0a6266'; ctx.lineWidth = 44; ctx.stroke();
      ctx.strokeStyle = ramp ? '#ffeb65' : '#eeffcb'; ctx.lineWidth = 32; ctx.stroke();
    }
  });
  const surface = part(group, new THREE.PlaneGeometry(width - 0.05, run - 0.04), studioMat(0xffffff, {
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: ramp ? 0.24 : 0.4, roughness: 0.52,
  }), false);
  surface.rotation.x = -Math.PI / 2 + slope;
  surface.position.y = (ramp ? height / 2 : height) + 0.006;
  // Two rails and a travelling pair of lights follow the deck's actual slope.
  const rails = new THREE.Group();
  rails.rotation.x = slope;
  rails.position.y = surface.position.y;
  group.add(rails);
  const channels = [], bulbs = [], glints = [];
  for (const side of [-1, 1]) {
    const x = side * (width/2 - .085);
    channels.push(new RoundedBoxGeometry(.18,.13,run,2,.054).translate(x,.009,0));
    for (let i = 0; i < 7; i++) {
      bulbs.push(new RoundedBoxGeometry(.104,.042,run*.102,1,.019)
        .translate(x,.071,(i-3)*run*.136));
    }
    glints.push(new RoundedBoxGeometry(.113,.043,run*.13,2,.021).translate(x,.09,0));
  }
  part(rails, mergeGeometries(channels), studioMat(0x223550, { metalness:.34, roughness:.32 }), false);
  part(rails, mergeGeometries(bulbs), new THREE.MeshBasicMaterial({color:ramp ? 0xffbe2c : 0x3deedd}), false);
  const runner = part(rails, mergeGeometries(glints), new THREE.MeshBasicMaterial({color:0xfffee2}), false);
  runner.name = 'runner';
  runner.userData.travel = run*.82;
  return group;
}

function bomb() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 16, 12),
    studioMat(0x252535, { roughness: 0.56, metalness: 0.18 }),
  );
  body.scale.set(1, 0.82, 1);
  body.position.y = 0.62;
  body.castShadow = true;
  group.add(body);
  const fuse = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.075, 0.36, 8),
    studioMat(0x8a5a2b, { roughness: 0.8 }),
  );
  fuse.position.set(0.18, 1.08, 0);
  fuse.rotation.z = -0.45;
  group.add(fuse);
  const spark = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.12, 0),
    new THREE.MeshBasicMaterial({ color: 0xffc02a }),
  );
  spark.position.set(0.26, 1.28, 0);
  group.add(spark);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.035, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xff595e, transparent: true, opacity: 0.72, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  group.add(ring);
  return group;
}

// PK 道具箱：不是一块无光的立方体，而是倒角外壳、悬浮能量核、底部光环和四角铆钉。
// 子节点保留名字，TrackExtras 可以只动画动态部分而不复制材质。
function itemBox() {
  const group = new THREE.Group();
  const shell = part(group, new RoundedBoxGeometry(1.02, 1.02, 1.02, 3, 0.12), studioMat(0x6d42c6, {
    roughness: 0.28, metalness: 0.42,
    emissive: 0x24105f, emissiveIntensity: 0.42,
  }));
  shell.name = 'shell';
  shell.position.y = 1.12;
  group.add(shell);

  const core = part(group, new THREE.OctahedronGeometry(0.39, 1), studioMat(0x8ff6ff, {
    roughness: 0.18, metalness: 0.12,
    emissive: 0x1ad7ff, emissiveIntensity: 0.92,
  }));
  core.name = 'core';
  core.position.set(0, 1.12, 0.54);
  group.add(core);

  const glow = part(group, new THREE.SphereGeometry(0.54, 16, 12), new THREE.MeshBasicMaterial({
    color: 0x8fe8ff, transparent: true, opacity: 0.16,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }), false);
  glow.name = 'glow';
  glow.position.set(0, 1.12, 0.52);
  group.add(glow);

  const ring = part(group, new THREE.TorusGeometry(0.72, 0.045, 8, 32), new THREE.MeshBasicMaterial({
    color: 0xe6fbff, transparent: true, opacity: 0.78,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }), false);
  ring.name = 'ring';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  group.add(ring);

  const rivetMat = studioMat(0xffd166, { roughness: 0.24, metalness: 0.56, emissive: 0xff8c24, emissiveIntensity: 0.28 });
  for (const x of [-0.42, 0.42]) {
    for (const z of [-0.42, 0.42]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), rivetMat);
      rivet.position.set(x, 1.12, z);
      group.add(rivet);
    }
  }
  return group;
}

const builders = {
  star: () => token(false), heart: () => token(true), cone, barrier, bomb, itemBox,
  ramp: () => deck(true), boost: () => deck(false),
};

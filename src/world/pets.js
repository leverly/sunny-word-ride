import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createLoftedSpine, createSculptedHead, createTaperedTube } from './sculpt.js';
import { studioMat, getFurBumpTex, getStudioEnvMap } from './surfaces.js';

const sides = [-1, 1];
const tau = Math.PI * 2;
const basic = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, opacity, transparent: opacity < 1, depthWrite: opacity === 1,
});
const plush = (color, opts = {}) => studioMat(color, {
  roughness: 0.62, metalness: 0, envMapIntensity: 0.36,
  bumpMap: getFurBumpTex(), bumpScale: 0.006, ...opts,
});

function pivot(parent, x, y, z) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

// 只合并同一骨点、同一材质的静态部件；眼、耳、翼和尾巴保留各自的局部坐标。
function add(parent, material, ...parts) {
  const mesh = new THREE.Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), material);
  parent.add(mesh);
  return mesh;
}

function oval(rx, ry, rz, x = 0, y = 0, z = 0, segments = 12) {
  return new THREE.SphereGeometry(1, segments, Math.ceil(segments * 0.7))
    .scale(rx, ry, rz).translate(x, y, z);
}

function tube(points, radius, length = 8, around = 7) {
  return createTaperedTube(points, radius, length, around);
}

function paint(geo, colorAt) {
  const { position, uv } = geo.attributes;
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    color.set(colorAt(position.getX(i), position.getY(i), position.getZ(i), uv.getX(i), uv.getY(i)));
    color.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// 只在建模时采样局部表面。五官沿曲面落位，避免侧视时浮在脸前或埋进脸里。
function faceDepth({ geometry, material }) {
  const surface = new THREE.Mesh(geometry, material);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
  return (x, y) => {
    ray.ray.origin.set(x, y, -1);
    return ray.intersectObject(surface, false)[0].point.z;
  };
}

function smile(parent, depth, y, width, mat) {
  const points = [-1, -0.5, 0, 0.5, 1].map(t => {
    const x = width * t;
    const h = y + width * 0.46 * t * t;
    return [x, h, depth(x, h) - 0.002];
  });
  add(parent, mat, tube(points, t => 0.005 + 0.003 * Math.sin(Math.PI * t), 8, 6));
}

function addFace(pet, surface, eyeX, y, r, iris, mouth = true) {
  const parent = surface.parent;
  const depth = faceDepth(surface);
  const glass = studioMat(0xffffff, {
    vertexColors: true, roughness: 0.18, metalness: 0,
    envMap: getStudioEnvMap(), envMapIntensity: 0.28,
  });
  // 球极朝 -Z，用同一网格的纬圈画出深色瞳孔、下亮上暗的虹膜与外缘。
  const tint = new THREE.Color(iris);
  const pupil = paint(new THREE.SphereGeometry(1, 16, 12).rotateX(-Math.PI / 2), (x, h, z) => {
    if (z < -0.78 || z > -0.18) return 0x17172c;
    return tint.clone().multiplyScalar(0.12 + 0.6 * Math.max(0, -h));
  }).scale(r, r * 1.16, r * 0.56);
  const shine = basic(0xfffdf9);
  const lights = mergeGeometries([
    oval(0.25, 0.3, 0.11, 0.28, 0.4, -0.49, 8),
    oval(0.115, 0.115, 0.075, -0.32, -0.38, -0.49, 6),
  ]).scale(r, r, r);
  const cheeks = [];
  for (const s of sides) {
    const x = s * eyeX;
    const eye = pivot(parent, x, y, depth(x, y) - 0.002);
    eye.rotation.y = -Math.atan((depth(x + 0.005, y) - depth(x - 0.005, y)) / 0.01) * 0.8;
    add(eye, glass, pupil);
    add(eye, shine, lights);
    pet.blinkEyes.push(eye);
    const cx = x + s * r * 0.97;
    const cy = y - 1.14 * r;
    const yaw = -Math.atan((depth(cx + 0.005, cy) - depth(cx - 0.005, cy)) / 0.01);
    cheeks.push(oval(r * 0.83, r * 0.4, r * 0.21, 0, 0, 0, 10)
      .rotateY(yaw).translate(cx, cy, depth(cx, cy)));
  }
  add(parent, studioMat(0xff8e9a, { roughness: 0.64 }), ...cheeks);
  if (mouth) smile(parent, depth, y - r * 1.45, r * 0.8, basic(0x542c42));
}

function wingPair(pet, x, y, z, speed, amp, build) {
  for (const side of sides) {
    const mesh = pivot(pet.root, side * x, y, z);
    // 镜像在局部空间完成，动画仍按原来的 side 绕 Z 轴扇动。
    mesh.scale.x = side;
    mesh.rotation.z = side * 0.35;
    build(mesh);
    pet.wings.push({ mesh, side, speed, amp });
  }
}

function star(pet, cfg) {
  // 双面鼓起的星体，星尖和凹口都保持连续的曲面。
  const body = new THREE.SphereGeometry(1, 50, 14).rotateX(-Math.PI / 2);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const wave = Math.sin(5 * Math.atan2(y, x));
    const radius = 0.222 + (0.076 * wave + 0.021 * wave * wave) * (1 - z * z);
    p.setXYZ(i, radius * x, radius * y, 0.129 * z);
  }
  body.computeVertexNormals();
  const sun = add(pet.root, studioMat(cfg.color, {
    roughness: 0.3, emissive: 0xffa314, emissiveIntensity: 0.25, vertexColors: true,
  }), paint(body, (x, y) => y < -0.08 ? 0xffbd83 : 0xffffff));
  addFace(pet, sun, .075, .016, .042, 0x9860bc);
  const depth = faceDepth(sun);
  pet.smileEyes = add(pet.root, basic(0x432345), ...sides.map(s => {
    const points = [-1, -.5, 0, .5, 1].map(u => {
      const x = s*.075 + u*.032, y = .01 + (1-u*u)*.033;
      return [x, y, depth(x, y)-.005];
    });
    return tube(points, .009, 8, 6);
  }));
  pet.smileEyes.visible = false;

  const crown = pivot(pet.root, 0, 0.27, 0);
  crown.rotation.z = -0.12;
  const band = new THREE.CylinderGeometry(0.088, 0.065, 0.07, 30, 2);
  const bp = band.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), z = bp.getZ(i);
    if (bp.getY(i) > 0 && x * x + z * z > 0.001) {
      bp.setY(i, 0.042 + 0.055 * Math.pow(Math.cos(3 * Math.atan2(x, z)), 4));
    }
  }
  band.computeVertexNormals();
  add(crown, studioMat(0xffbc39, { metalness: 0.5, roughness: 0.26 }), band);
  add(crown, studioMat(0xf64173, { roughness: 0.2 }), oval(0.021, 0.026, 0.015, 0, 0.01, -0.077));
  const gold = studioMat(0xffd054, { roughness: .26, metalness: .3, emissive: 0xffab0d, emissiveIntensity: .18 });
  add(crown, gold, new THREE.TorusGeometry(.077, .011, 6, 24).rotateX(Math.PI/2).translate(0,-.015,0),
    ...Array.from({ length: 6 }, (_,i) => oval(.015,.015,.015,
      Math.sin(i*Math.PI/3)*.087, .094, Math.cos(i*Math.PI/3)*.087, 8)));
  pet.root.scale.setScalar(1.1);
  const dust = pivot(pet.root, 0, 0, 0);
  [0xfff9de, 0x72efdd, 0xff85b3].forEach((color, i) => {
    const a = tau * i / 3;
    add(dust, basic(color), new THREE.OctahedronGeometry(0.048)
      .scale(0.72, 1.18, 0.72).translate(Math.cos(a) * 0.42, Math.sin(2 * a) * 0.1, Math.sin(a) * 0.42));
  });
  pet.orbiters.push(dust);
}

// 水滴形翼片：收根、拱起再向后掠，前后两端不会呈现球状切面。
function plume(span, chord, lift, sweep, thickness) {
  const geo = new THREE.SphereGeometry(1, 10, 8).rotateZ(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getX(i) + 1) / 2;
    p.setXYZ(i, span * t, p.getY(i) * thickness + lift * Math.sin(t * 1.9),
      p.getZ(i) * chord * (0.52 + 0.65 * t) + sweep * t * t);
  }
  geo.computeVertexNormals();
  return geo;
}

function bee(pet, cfg) {
  // 条纹和绒面共用同一腹部，尾端自然收尖，不再套两只硬圆环。
  const body = new THREE.SphereGeometry(1, 22, 32).rotateX(Math.PI / 2);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), width = 1 - 0.17 * z;
    p.setXYZ(i, p.getX(i) * 0.236 * width, p.getY(i) * 0.226 * width - 0.022 * z, z * 0.3);
  }
  body.computeVertexNormals();
  const fuzz = add(pet.root, plush(0xffffff, { vertexColors: true }), paint(body, (x, y, z) =>
    (z > -0.055 && z < 0.044) || (z > 0.112 && z < 0.196) ? cfg.accent : cfg.color));
  addFace(pet, fuzz, 0.091, 0.039, 0.041, 0xba6f43);
  const feelers = sides.map(s => tube([
    [s * 0.063, 0.169, -0.148], [s * 0.075, 0.268, -0.155], [s * 0.129, 0.315, -0.19],
  ], t => 0.014 - t * 0.006));
  add(pet.root, studioMat(cfg.accent), ...feelers,
    tube([[0, -0.014, 0.258], [0, -0.023, 0.32], [0, -0.008, 0.38]], t => 0.05 * (1 - t)));
  add(pet.root, studioMat(0xff7180, { roughness: 0.27 }),
    ...sides.map(s => oval(0.033, 0.03, 0.03, s * 0.129, 0.315, -0.19, 10)));
  const wing = studioMat(0xc1f6ff, {
    transparent: true, opacity: 0.76, depthWrite: false, roughness: 0.22,
    emissive: 0x80d8f7, emissiveIntensity: 0.2, vertexColors: true,
  });
  wingPair(pet, 0.116, 0.159, -0.004, 32, 0.65, group => {
    const main = plume(0.401, 0.124, 0.048, -0.022, 0.024);
    const rear = plume(0.294, 0.083, 0.016, 0.16, 0.019).translate(0, 0, 0.05);
    const opal = (x, y, z, u, v) => v > 0.65 ? 0xffffff : 0x91c6ff;
    add(group, wing, paint(main, opal), paint(rear, opal));
  });
}

// 小片错行叠鳞，只在龙身上使用一张可复用的灰度高度图。
let scaleTex;
function scaleBump() {
  if (scaleTex) return scaleTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#aaa';
  ctx.fillRect(0, 0, 64, 64);
  ctx.lineWidth = 3;
  for (let row = -1; row <= 2; row++) {
    for (let col = -1; col < 3; col++) {
      const x = col * 32 + (row % 2) * 16;
      for (const [offset, shade] of [[0, '#dadada'], [3, '#666']]) {
        ctx.strokeStyle = shade;
        ctx.beginPath();
        ctx.arc(x, row * 32 + offset, 16, 0, Math.PI);
        ctx.stroke();
      }
    }
  }
  scaleTex = new THREE.CanvasTexture(canvas);
  scaleTex.wrapS = scaleTex.wrapT = THREE.RepeatWrapping;
  scaleTex.repeat.set(10, 5);
  return scaleTex;
}

// 角质由根部蜂蜜色渐变到象牙尖，独角沿 UV 环向刻出螺纹。
function horn(points, radius, spiral = false) {
  const geo = tube(points, t => radius * (1 - t) ** 0.78, spiral ? 24 : 10, 10);
  if (spiral) {
    const { position, normal, uv } = geo.attributes;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = uv.getY(i);
      const ridge = Math.cos(tau * (uv.getX(i) + t * 4));
      v.fromBufferAttribute(position, i).addScaledVector(n.fromBufferAttribute(normal, i),
        0.1 * radius * ridge * Math.sin(Math.PI * t));
      position.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
  }
  const base = new THREE.Color(0xe79735), tip = new THREE.Color(0xfff4c5);
  return paint(geo, (x, y, z, u, t) => {
    const ridge = spiral ? Math.cos(tau * (u + t * 4)) : 0;
    return base.clone().lerp(tip, Math.min(1, t + 0.14)).multiplyScalar(1 + 0.2 * ridge);
  });
}

function flyingFoalOrDragon(pet, cfg, dragon) {
  const hide = dragon
    ? studioMat(0x45ddea, { roughness: 0.39, bumpMap: scaleBump(), bumpScale: 0.006 })
    : plush(0xfffaf5);
  const keratin = studioMat(0xffffff, { roughness: 0.29, metalness: 0.18, vertexColors: true });
  const body = createLoftedSpine([
    { pos: [0, -0.226, 0.07], rx: 0.056, rz: 0.075 },
    { pos: [0, -0.195, 0.083], rx: 0.126, rz: 0.158 },
    { pos: [0, -0.127, 0.085], rx: 0.175, rz: 0.219 },
    { pos: [0, -0.044, 0.08], rx: 0.191, rz: 0.249 },
    { pos: [0, 0.043, 0.07], rx: 0.175, rz: 0.231 },
    { pos: [0, 0.108, 0.017], rx: 0.143, rz: 0.177 },
    { pos: [0, 0.151, -0.059], rx: 0.105, rz: 0.102 },
    { pos: [0, 0.18, -0.09], rx: 0.076, rz: 0.068 },
  ], 18);
  add(pet.root, hide, body);
  const head = pivot(pet.root, 0, 0.147, -0.155);
  const skull = add(head, hide, createSculptedHead({
    rx: dragon ? 0.204 : 0.187, ry: 0.183, rz: dragon ? 0.203 : 0.186, segU: 24, segV: 16,
    deform(pt) {
      pt.x *= 1 - 0.09 * pt.ny - 0.16 * pt.ny ** 2;
      pt.z += 0.022 * pt.ny;
    },
  }));
  addFace(pet, skull, dragon ? 0.091 : 0.084, 0.034, 0.038, dragon ? 0x36e4aa : 0x8361ee, false);
  const nose = add(head, dragon ? studioMat(0x7dedda) : plush(0xffdae3),
    oval(0.116, 0.073, 0.096, 0, -0.05, -0.15, 16));
  const depth = faceDepth(nose);
  const ink = studioMat(dragon ? 0x206779 : 0x995263);
  add(head, ink, ...sides.map(s => oval(0.01, 0.012, 0.006, s * 0.045, -0.034, depth(0.045, -0.034), 8)));
  smile(head, depth, -0.08, 0.035, ink);

  const inner = studioMat(dragon ? 0xb388fb : 0xff9fb6, { roughness: 0.54 });
  for (const s of sides) {
    const ear = pivot(head, s * (dragon ? 0.141 : 0.109), dragon ? 0.055 : 0.112, 0.013);
    ear.userData.side = s;
    ear.rotation.z = -s * 0.26;
    ear.scale.x = s;
    const outer = createLoftedSpine([
      { pos: [0, 0, 0], rx: 0.037, rz: 0.034 },
      { pos: [0.012, 0.054, 0.01], rx: 0.053, rz: 0.032 },
      { pos: [0.021, 0.1, 0.023], rx: 0.035, rz: 0.021 },
      { pos: [0.034, 0.141, 0.04], rx: 0.005, rz: 0.004 },
    ], 12);
    const inset = oval(0.03, 0.051, 0.012, 0, 0, 0, 10).rotateX(0.4).rotateZ(-0.21).translate(0.016, 0.068, -0.012);
    if (dragon) {
      outer.rotateZ(-0.61);
      inset.rotateZ(-0.61);
    }
    add(ear, hide, outer);
    add(ear, inner, inset);
    pet.ears.push(ear);
  }
  pet.tail = pivot(pet.root, 0, -0.022, 0.273);
  if (dragon) {
    add(head, keratin, ...sides.map(s => horn([
      [s * 0.073, 0.126, 0.007], [s * 0.105, 0.208, 0.036], [s * 0.111, 0.259, 0.1],
    ], 0.043)));
    dragonBody(pet, cfg, hide);
  } else {
    add(head, keratin, horn([[0, 0.121, -0.069], [0, 0.218, -0.107], [0, 0.322, -0.134]], 0.043, true));
    unicornBody(pet, cfg, hide);
  }
}

function dragonBody(pet, cfg, hide) {
  const violet = studioMat(cfg.accent, { roughness: 0.38 });
  const cream = studioMat(0xffefbc, { roughness: 0.51 });
  add(pet.root, cream, oval(0.148, 0.15, 0.153, 0, -0.084, -0.029, 16));
  add(pet.root, hide, ...sides.map(s => oval(0.056, 0.061, 0.082, s * 0.113, -0.197, 0.05)));
  const fins = [0.028, 0.128, 0.22].map((z, i) => {
    const h = 0.133 - 0.013 * i * i;
    return tube([[0, h - 0.018, z], [0, h + 0.049, z + 0.025], [0, h + 0.078, z + 0.071]],
      t => [0.026 * (1 - t * t), 0.056 * (1 - t * t)]);
  });
  add(pet.root, violet, ...fins);
  add(pet.tail, hide, tube([[0, -0.019, -0.038], [0, -0.034, 0.082], [0, -0.014, 0.204], [0, 0.07, 0.292]],
    t => 0.088 * (1 - t) ** 1.2 + 0.017, 14, 10));
  add(pet.tail, violet, tube([[0, 0.044, 0.27], [0, 0.092, 0.302], [0, 0.138, 0.336]],
    t => [0.054 * Math.sin(Math.PI * t) + 0.004, 0.018 * Math.sin(Math.PI * t)]));

  // 弧形翼梁与扇面共用前缘曲线；后缘分三段内收，形成柔软的翼膜。
  const membrane = studioMat(0xffffff, { side: THREE.DoubleSide, vertexColors: true, roughness: 0.48 });
  wingPair(pet, 0.138, 0.043, 0.048, 18, 0.55, group => {
    const web = new THREE.PlaneGeometry(1, 1, 18, 5);
    const { uv, position } = web.attributes;
    const edge = t => [0.365 * t, 0.109 * Math.sin(t * 2.65), -0.081 * Math.sin(Math.PI * t) + 0.103 * t * t];
    for (let i = 0; i < position.count; i++) {
      const t = uv.getX(i), v = uv.getY(i);
      const [x, y, z] = edge(t);
      const chord = (0.218 + 0.077 * Math.sin(Math.PI * t) - 0.06 * Math.abs(Math.sin(3 * Math.PI * t))) * (1 - t ** 5);
      position.setXYZ(i, x, y - 0.107 * v * (1 - t) + 0.028 * Math.sin(Math.PI * v) * (1 - t), z + chord * v);
    }
    web.computeVertexNormals();
    add(group, membrane, paint(web, (x, y, z, u, v) => new THREE.Color(0x9451d8).lerp(new THREE.Color(0xf1acfa), v)));
    add(group, violet, tube([0, 0.25, 0.5, 0.75, 1].map(edge), t => 0.023 * (1 - t) + 0.004, 12));
  });
  pet.flame = add(pet.root, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }),
    paint(tube([[0, 0, 0], [0.008, 0.084, 0], [-0.016, 0.151, 0], [0, 0.212, 0]],
      t => 0.054 * Math.sin(Math.PI * t) + 0.022 * (1 - t), 12),
    (x, y) => y < 0.07 ? 0xfff291 : y < 0.14 ? 0xff9854 : 0xff508f));
  pet.flame.position.set(0, 0.067, -0.388);
  pet.flame.rotation.x = -Math.PI / 2;
  pet.flame.visible = false;
}

function unicornBody(pet, cfg, hide) {
  const silk = plush(0xffffff, { vertexColors: true, roughness: 0.44 });
  const colors = [0xff78a0, 0xffcc63, 0x72e5ce, 0x61baff, 0xac80f4];
  const lock = (points, r, color) => paint(tube(points,
    t => r * (0.61 + 0.58 * Math.sin(t * Math.PI)) * (1 - t ** 3), 8, 7), () => color);
  const mane = colors.map((color, i) => {
    const y = 0.291 - i * 0.043, z = -0.097 + i * 0.051;
    return lock([[0, y - 0.018, z], [0, y + 0.028, z + 0.056], [0.024, y, z + 0.109], [0.042, y - 0.064, z + 0.142]], 0.052, color);
  });
  add(pet.root, silk, ...mane,
    lock([[-0.07, 0.28, -0.196], [0, 0.293, -0.252], [0.088, 0.256, -0.276], [0.131, 0.222, -0.25]], 0.035, colors[0]));
  add(pet.tail, silk, ...[0, 1, 2].map(i => lock([
    [0, 0.017, 0], [(i - 1) * 0.043, 0.055 - 0.039 * i, 0.079],
    [(i - 1) * 0.054, 0.019 - 0.044 * i, 0.162], [0.028, -0.026 - 0.033 * i, 0.249 - i * 0.021],
  ], 0.046, colors[i * 2])));
  const legs = [], hooves = [];
  for (const x of [-0.096, 0.096]) {
    for (const s of sides) {
      const z = 0.081 + s * 0.102;
      legs.push(tube([[x, -0.126, z], [x, -0.196, z + s * 0.015], [x, -0.241, z + s * 0.043]],
        t => 0.057 - 0.021 * t, 5, 8));
      hooves.push(oval(0.043, 0.034, 0.051, x, -0.244, z + s * 0.046, 10));
    }
  }
  add(pet.root, hide, ...legs);
  add(pet.root, studioMat(cfg.accent, { roughness: 0.31 }), ...hooves);
  const down = plush(0xffffff, { vertexColors: true });
  wingPair(pet, 0.138, 0.043, 0.033, 20, 0.58, group => {
    add(group, down, ...[0, 1, 2].map(i => paint(
      plume(0.382 - i * 0.052, 0.082, 0.098 - i * 0.044, 0.034 + i * 0.084, 0.034)
        .translate(0, 0, 0.023 * i), () => [0xfffdfa, 0xe6efff, 0xdac9f8][i])));
  });
}

function cloud(pet, cfg) {
  const fleece = plush(cfg.color, { emissive: 0xc6e6ff, emissiveIntensity: 0.09, vertexColors: true });
  const shade = (x, y) => new THREE.Color(0xaccdfd).lerp(new THREE.Color(0xffffff), THREE.MathUtils.smoothstep(y, -0.215, 0.085));
  const cloudBody = add(pet.root, fleece, ...[
    oval(0.228, 0.208, 0.224, 0, 0.007, -0.019, 20),
    oval(0.163, 0.147, 0.169, -0.193, -0.022, 0.024, 14),
    oval(0.157, 0.155, 0.167, 0.191, -0.012, 0.016, 14),
    oval(0.148, 0.141, 0.156, -0.067, 0.133, 0.019, 14),
    oval(0.139, 0.124, 0.133, 0.111, 0.103, 0.024, 12),
  ].map(geo => paint(geo, shade)));
  addFace(pet, cloudBody, 0.083, 0, 0.037, 0x347cce);
  add(pet.root, studioMat(0xffffff, { vertexColors: true, roughness: 0.39 }),
    ...[0xff7a85, 0xffce5f, cfg.accent, 0x65aaff].map((col, i) => paint(
      new THREE.TorusGeometry(0.243 - i * 0.027, 0.016, 8, 24, Math.PI).translate(0, 0.117, 0.035), () => col)));
  const dust = pivot(pet.root, 0, -0.235, 0);
  add(dust, studioMat(0xffd34a, { emissive: 0xffb21a, emissiveIntensity: 0.28 }),
    ...sides.map(s => new THREE.OctahedronGeometry(0.053).scale(0.72, 1.24, 0.72).translate(s * 0.26, 0, 0)));
  pet.orbiters.push(dust);
}

// 圆角外壳和面屏共用超椭球曲率，侧面依然保留清晰轮廓。
function capsule(rx, ry, rz, y, z) {
  const rounded = v => Math.sign(v) * Math.abs(v) ** 0.77;
  return createSculptedHead({ rx, ry, rz, segU: 24, segV: 16, deform(pt) {
    pt.x = rx * rounded(pt.nx);
    pt.y = ry * rounded(pt.ny) + y;
    pt.z = rz * rounded(pt.nz) + z;
  } });
}

function robot(pet, cfg) {
  const shell = studioMat(0xeff6ff, { roughness: 0.25, metalness: 0.18 });
  const blue = studioMat(cfg.color, { roughness: 0.26, metalness: 0.24 });
  const gold = studioMat(cfg.accent, { roughness: 0.27, metalness: 0.48 });
  const glass = studioMat(0x0e1732, { roughness: 0.16, envMapIntensity: 0.29 });
  const led = basic(0x65f6ff);
  const screen = add(pet.root, glass, capsule(0.201, 0.134, 0.101, 0.081, -0.13));
  const depth = faceDepth(screen);
  add(pet.root, shell, capsule(0.236, 0.195, 0.199, 0.09, 0), createLoftedSpine([
    { pos: [0, -0.264, 0.01], rx: 0.065 }, { pos: [0, -0.241, 0.01], rx: 0.1 },
    { pos: [0, -0.176, 0.01], rx: 0.135 }, { pos: [0, -0.115, 0.01], rx: 0.149 },
    { pos: [0, -0.063, 0.01], rx: 0.132 },
  ], 16));
  add(pet.root, blue, oval(0.083, 0.038, 0.137, 0, 0.261, 0, 16),
    new THREE.TorusGeometry(0.137, 0.019, 8, 18).rotateX(Math.PI / 2).translate(0, -0.098, 0.01));
  for (const s of sides) {
    const eye = pivot(pet.root, s * 0.077, 0.103, 0);
    const curve = [-1, -0.5, 0, 0.5, 1].map(t => {
      const x = t * 0.033, y = 0.017 - 0.026 * t * t;
      return [x, y, depth(x + s * 0.077, y + 0.103) - 0.003];
    });
    add(eye, led, tube(curve, t => 0.007 + 0.005 * Math.sin(Math.PI * t), 10, 8));
    pet.blinkEyes.push(eye);
  }
  smile(pet.root, depth, 0.037, 0.027, led);
  add(pet.root, basic(0xff7f9e), ...sides.map(s => oval(0.023, 0.009, 0.006, 0, 0, 0, 8)
    .rotateY(-s * 0.23).translate(s * 0.115, 0.06, depth(s * 0.115, 0.06) - 0.002)));
  add(pet.root, gold, ...sides.map(s => oval(0.045, 0.075, 0.075, s * 0.221, 0.089, 0)));
  add(pet.root, led, ...sides.map(s => oval(0.021, 0.042, 0.042, s * 0.255, 0.089, 0)),
    oval(0.039, 0.039, 0.022, 0, -0.165, -0.125));
  pet.antenna = pivot(pet.root, 0, 0.279, 0);
  add(pet.antenna, shell, ...sides.map(s => tube([
    [s * 0.042, 0, 0], [s * 0.06, 0.066, 0], [s * 0.095, 0.126, 0],
  ], t => 0.016 - t * 0.007, 6)));
  add(pet.antenna, led, ...sides.map(s => oval(0.028, 0.028, 0.028, s * 0.095, 0.126, 0, 8)));
  wingPair(pet, 0.149, -0.112, 0.014, 12, 0.35, group => {
    add(group, shell, tube([[0, 0, 0], [0.087, -0.03, 0.008], [0.151, -0.114, 0.042]],
      t => 0.025 + 0.032 * Math.sin(Math.PI * t), 10, 10));
    add(group, blue, oval(0.035, 0.044, 0.039, 0.143, -0.101, 0.037, 10));
  });
  add(pet.root, glass, new THREE.CylinderGeometry(0.078, 0.059, 0.059, 14).translate(0, -0.269, 0.01));
  const ring = add(pet.root, basic(0x5ef2ff, 0.84), new THREE.TorusGeometry(0.201, 0.016, 8, 28));
  ring.position.y = -0.31;
  ring.rotation.x = Math.PI / 2;
  pet.orbiters.push(ring);
  pet.flame = add(pet.root, basic(0x5ef2ff, 0.9), new THREE.ConeGeometry(0.058, 0.211, 12).translate(0, 0.105, 0));
  pet.flame.rotation.x = Math.PI;
  pet.flame.position.set(0, -0.292, 0.01);
  pet.flame.visible = false;
}

/** 模型朝 -Z；动画节点由 RiderRig 驱动，缩略图直接使用静止姿势。 */
export function buildPet(petCfg) {
  const pet = {
    id: petCfg.id, root: new THREE.Group(), wings: [], ears: [], blinkEyes: [], orbiters: [],
    tail: null, flame: null, antenna: null,
  };
  pet.aura = add(pet.root, basic(0xffe66d, 0.65), new THREE.TorusGeometry(0.42, 0.035, 8, 24));
  pet.aura.rotation.x = Math.PI / 2;
  pet.aura.position.y = -0.18;
  pet.aura.visible = false;
  switch (pet.id) {
    case 'star': star(pet, petCfg); break;
    case 'bee': bee(pet, petCfg); break;
    case 'dragon': case 'unicorn': flyingFoalOrDragon(pet, petCfg, pet.id === 'dragon'); break;
    case 'cloud': cloud(pet, petCfg); break;
    default: robot(pet, petCfg);
  }
  return pet;
}

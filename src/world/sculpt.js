import * as THREE from 'three';

/**
 * 有机 3D 雕塑几何库（Pixar / Disney 动画电影级角色造型核心）：
 * - createSculptedHead: 逐顶点 3D 解剖人脸雕刻（眼窝、颧骨、鼻梁、下颌收尖、后脑颅骨，告别旋转对称花瓶感）
 * - createLoftedSpine: 连续脊柱放样网格（躯干胸腰胯一体、自然微弯的手臂与腿部、真实轮廓鞋靴，告别胶囊细棍拼装）
 * - createTaperedLock: 渐细丝滑发束/刘海/辫子（带丝带扁平化与发梢收尖，告别均匀粗细香肠管）
 * - createSculptedHand / createSculptedShoe: 带拇指/四指弧度的雕塑手掌与带鞋底/鞋头的立体靴鞋
 */

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
// 贴图需要把环的首尾拆成两个 UV，光照法线则应连续；球极也只保留一个光照方向。
function smoothRings(geo, rows, segments, poles = false) {
  geo.computeVertexNormals();
  const normals = geo.attributes.normal;
  const sum = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let row = 0; row < rows; row++) {
    const first = row * (segments + 1);
    const step = poles && (row === 0 || row === rows - 1) ? 1 : segments;
    sum.set(0, 0, 0);
    for (let i = first; i <= first + segments; i += step) sum.add(v.fromBufferAttribute(normals, i));
    sum.normalize();
    for (let i = first; i <= first + segments; i += step) normals.setXYZ(i, sum.x, sum.y, sum.z);
  }
  return geo;
}

/**
 * 3D 解剖雕塑头部：-Z 为正脸，UV 的 u=0.5 严格对齐正脸中轴线，接缝落在脑后 +Z。
 * deformFn(dir, out) 接收单位球方向 (nx, ny, nz) 与可写位移对象，允许做眼窝凹陷、颧骨微凸、鼻梁/吻部拉伸、下颌收尖。
 */
export function createSculptedHead({
  rx = 0.25,
  ry = 0.28,
  rz = 0.26,
  segU = 48,
  segV = 34,
  deform = null,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = 头顶 (+Y), 1 = 下巴 (-Y)
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0.5 = 正脸 (-Z), 0 & 1 = 脑后 (+Z)
      const theta = (u - 0.5) * Math.PI * 2;
      const nx = Math.sin(theta) * sinP;
      const ny = cosP;
      const nz = -Math.cos(theta) * sinP; // u=0.5 -> nz = -1 (正脸朝向 -Z!)

      let x = nx * rx;
      let y = ny * ry;
      let z = nz * rz;

      if (deform) {
        const pt = { x, y, z, nx, ny, nz, u, v };
        deform(pt);
        x = pt.x;
        y = pt.y;
        z = pt.z;
      }

      positions.push(x, y, z);
      // 纹理 V=1 在顶部、V=0 在底部（Canvas 坐标系顶部 y=0 对应 v=1）
      uvs.push(u, 1 - v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (iv > 0) indices.push(a, b, d);
      if (iv < segV - 1) indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return smoothRings(geo, segV + 1, segU, true);
}

/** 柔和高斯权重辅助：用于人脸局部雕塑（眼窝、腮颊、鼻梁、眉弓） */
export function gauss(val, center, sigma) {
  const d = (val - center) / sigma;
  return Math.exp(-0.5 * d * d);
}

/**
 * 连续脊柱放样网格（Spine Lofting）：
 * rings: [{ pos: [x,y,z], rx, rz, shiftZ?, frontScale?, backScale?, tiltX? }]
 * 自动沿环序生成无缝流线型网格，并可封闭首尾。
 */
export function createLoftedSpine(rings, segR = 24, closedEnds = true, radiusScale = null) {
  const nRings = rings.length;
  // 统一由下往上缝合，包括从鞋口到鞋底定义的截面。
  if (nRings > 1 && rings[0].pos[1] > rings[nRings - 1].pos[1]) rings = rings.slice().reverse();
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let ir = 0; ir < nRings; ir++) {
    const ring = rings[ir];
    const [cx, cy, cz] = ring.pos;
    const rx = Math.max(0.001, ring.rx);
    const rz = Math.max(0.001, ring.rz ?? ring.rx);
    const frontS = ring.frontScale ?? 1;
    const backS = ring.backScale ?? 1;
    const tiltX = ring.tiltX ?? 0;
    const cosT = Math.cos(tiltX);
    const sinT = Math.sin(tiltX);
    const vCoord = ir / Math.max(1, nRings - 1);

    for (let ia = 0; ia <= segR; ia++) {
      const u = ia / segR;
      const ang = (u - 0.5) * Math.PI * 2; // u=0.5 -> -Z 正面
      const scale = radiusScale ? radiusScale(ang, vCoord) : 1;
      const lx = Math.sin(ang) * rx * scale;
      let lz = -Math.cos(ang) * rz * scale;
      if (lz < 0) lz *= frontS;
      else lz *= backS;

      const ly = -lz * sinT;
      const rzRot = lz * cosT;
      positions.push(cx + lx, cy + ly, cz + rzRot);
      uvs.push(u, vCoord);
    }
  }

  const stride = segR + 1;
  for (let ir = 0; ir < nRings - 1; ir++) {
    for (let ia = 0; ia < segR; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  if (closedEnds && nRings >= 2) {
    // 底部封口
    const botCenterIdx = positions.length / 3;
    const r0 = rings[0];
    positions.push(r0.pos[0], r0.pos[1], r0.pos[2]);
    uvs.push(0.5, 0);
    for (let ia = 0; ia < segR; ia++) {
      indices.push(botCenterIdx, ia, ia + 1);
    }
    // 顶部封口
    const topCenterIdx = positions.length / 3;
    const rN = rings[nRings - 1];
    positions.push(rN.pos[0], rN.pos[1], rN.pos[2]);
    uvs.push(0.5, 1);
    const base = (nRings - 1) * stride;
    for (let ia = 0; ia < segR; ia++) {
      indices.push(topCenterIdx, base + ia + 1, base + ia);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return smoothRings(geo, nRings, segR);
}

/**
 * 渐细丝滑发束 / 弯曲肢体管道（沿 CatmullRom 曲线放样可变椭圆截面）：
 * - pts: [[x,y,z], ...] 控制点
 * - radiusFn: (t) => r 或 (t) => [rx, ry]（支持发丝扁平丝带截面与发梢尖细！）
 */
export function createTaperedTube(pts, radiusFn, segU = 22, segV = 12, closedEnds = true) {
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  );
  const frames = curve.computeFrenetFrames(segU, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segU; i++) {
    const t = i / segU;
    curve.getPointAt(t, _vA);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const rad = typeof radiusFn === 'function' ? radiusFn(t) : radiusFn;
    const rx = Math.max(0.001, Array.isArray(rad) ? rad[0] : rad);
    const ry = Math.max(0.001, Array.isArray(rad) ? rad[1] : rad);

    for (let j = 0; j <= segV; j++) {
      const u = j / segV;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang) * rx;
      const sa = Math.sin(ang) * ry;
      positions.push(
        _vA.x + N.x * ca + B.x * sa,
        _vA.y + N.y * ca + B.y * sa,
        _vA.z + N.z * ca + B.z * sa,
      );
      uvs.push(u, t);
    }
  }

  const stride = segV + 1;
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  if (closedEnds) {
    const startIdx = positions.length / 3;
    curve.getPointAt(0, _vB);
    positions.push(_vB.x, _vB.y, _vB.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < segV; j++) indices.push(startIdx, j + 1, j);

    const endIdx = positions.length / 3;
    curve.getPointAt(1, _vC);
    positions.push(_vC.x, _vC.y, _vC.z);
    uvs.push(0.5, 1);
    const base = segU * stride;
    for (let j = 0; j < segV; j++) indices.push(endIdx, base + j, base + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return smoothRings(geo, segU + 1, segV);
}

/**
 * 雕塑感动画手掌（带手掌弧面、握把弯指与大拇指，告别圆球肉疙瘩）
 */
export function createSculptedHand(mat, side = 1, scale = 1) {
  const g = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.056 * scale, 14, 12), mat);
  palm.scale.set(0.92, 0.72, 1.15);
  g.add(palm);

  // 自然微握的四指连体弧块（Pixar 动画手套/手掌质感）
  const fingers = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.036 * scale, 0.055 * scale, 8, 12),
    mat,
  );
  fingers.rotation.z = Math.PI / 2;
  fingers.position.set(0, -0.015 * scale, -0.056 * scale);
  fingers.scale.set(0.85, 1.0, 0.78);
  g.add(fingers);

  // 独立内侧大拇指
  const thumb = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.022 * scale, 0.042 * scale, 6, 10),
    mat,
  );
  thumb.position.set(-side * 0.046 * scale, -0.008 * scale, -0.026 * scale);
  thumb.rotation.set(0.55, 0, side * 0.55);
  g.add(thumb);
  return g;
}

/**
 * 雕塑感动画鞋靴（圆润鞋头 + 鞋帮脚踝口 + 独立撞色橡胶厚底）
 */
export function createSculptedShoe(upperMat, soleMat, scale = 1) {
  const g = new THREE.Group();
  // 鞋身主体（放样鞋背到鞋头）
  const upperGeo = createLoftedSpine([
    { pos: [0, 0.095 * scale, 0.035 * scale], rx: 0.058 * scale, rz: 0.062 * scale },
    { pos: [0, 0.055 * scale, 0.025 * scale], rx: 0.064 * scale, rz: 0.080 * scale },
    { pos: [0, 0.038 * scale, -0.025 * scale], rx: 0.068 * scale, rz: 0.115 * scale, frontScale: 1.25 },
    { pos: [0, 0.012 * scale, -0.030 * scale], rx: 0.064 * scale, rz: 0.118 * scale, frontScale: 1.25 },
  ], 18, true);
  const upper = new THREE.Mesh(upperGeo, upperMat);
  upper.castShadow = true;
  g.add(upper);

  // 独立撞色防滑鞋底
  const soleGeo = createLoftedSpine([
    { pos: [0, 0.016 * scale, -0.030 * scale], rx: 0.068 * scale, rz: 0.122 * scale, frontScale: 1.25 },
    { pos: [0, 0.0, -0.030 * scale], rx: 0.065 * scale, rz: 0.118 * scale, frontScale: 1.25 },
  ], 18, true);
  const sole = new THREE.Mesh(soleGeo, soleMat);
  g.add(sole);

  return g;
}

import * as THREE from 'three';
import { getCurveOffset } from './toon.js';

const TAU = Math.PI * 2;
const { sin, cos } = Math;

// 每种剪影只烘焙一次。保留曲面的光滑法线、折叶和冰晶的硬边；颜色直接
// 写入线性顶点色，不按颜色拆材质。所有坐标相对草地，局部 -X 朝向公路。
class Model {
  positions = [];
  normals = [];
  colors = [];

  vertex(p, n, color) {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(color.r, color.g, color.b);
  }

  face(a, b, c, ca, cb = ca, cc = ca) {
    const n = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
    this.vertex(a, n, new THREE.Color(ca));
    this.vertex(b, n, new THREE.Color(cb));
    this.vertex(c, n, new THREE.Color(cc));
  }

  part(geo, color, x, y, z) {
    const { position, normal } = geo.attributes;
    const p = new THREE.Vector3(), n = new THREE.Vector3(), tint = new THREE.Color();
    const count = geo.index ? geo.index.count : position.count;
    for (let i = 0; i < count; i++) {
      const j = geo.index ? geo.index.getX(i) : i;
      p.fromBufferAttribute(position, j);
      p.x += x; p.y += y; p.z += z;
      n.fromBufferAttribute(normal, j);
      this.vertex(p, n, tint.set(typeof color === 'function' ? color(j) : color));
    }
    geo.dispose();
  }

  box(color, x, y, z, w, h, d, roll = 0) {
    this.part(new THREE.BoxGeometry(w, h, d).rotateZ(roll), color, x, y, z);
  }

  oval(color, x, y, z, w, h, d, roll = 0, sides = 7) {
    this.part(new THREE.SphereGeometry(1, sides, sides === 4 ? 3 : 4).scale(w, h, d).rotateZ(roll), color, x, y, z);
  }

  rod(color, a, b, r, sides = 5) {
    const delta = b.clone().sub(a);
    const shape = new THREE.CylinderGeometry(r, r, delta.length(), sides, 1, true);
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
    const mid = a.clone().lerp(b, 0.5);
    this.part(shape, color, mid.x, mid.y, mid.z);
  }

  // 车削轮廓：每行是高度、半径、环色。相邻环插色，灯罩不需要透明外壳。
  turn(x, z, rings, sides = 8) {
    const profile = rings.map(([y, r]) => new THREE.Vector2(r, y));
    const geo = new THREE.LatheGeometry(profile, sides);
    geo.normalizeNormals();
    this.part(geo, i => rings[i % rings.length][2], x, 0, z);
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return geo;
  }
}

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const gold = 0xffbc4d, brass = 0xa96130, iron = 0x213451, enamel = 0x327580;

// 折面菱叶：脊线两边颜色略有偏差，远看也能读出叶片方向。
function leaf(m, root, tip, width, dark, light) {
  const spread = v(tip.z - root.z, 0, root.x - tip.x).setLength(width);
  const ridge = root.clone().lerp(tip, 0.48);
  const a = ridge.clone().add(spread), b = ridge.clone().sub(spread);
  ridge.y += width * 0.65;
  m.face(root, ridge, a, dark, light, dark);
  m.face(a, ridge, tip, dark, light, light);
  m.face(root, b, ridge, dark, dark, light);
  m.face(ridge, b, tip, light, dark, light);
}

function fern(m) {
  for (let i = 0; i < 8; i++) {
    const angle = i * 2.4, reach = 0.72 + 0.15 * sin(i * 3.7);
    const height = 0.32 + 0.33 * (i % 3) / 2;
    const point = (t, side = 0) => v(
      cos(angle) * reach * t - sin(angle) * side,
      -0.05 + height * sin(2.15 * t) + side * cos(angle) * 0.36,
      sin(angle) * reach * t + cos(angle) * side,
    );
    const dark = i % 2 ? 0x12735a : 0x219653, light = i % 2 ? 0x8cdf45 : 0xc3ed57;
    // 成对羽片沿弧线向尖端收拢，两翼折起，避免水平面在低机位消失。
    for (let j = 0; j < 5; j++) {
      const t = j * 0.16, w = j === 0 ? 0.05 : 0.17 - j * 0.018;
      for (const side of [-1, 1]) {
        const a = point(t), b = point(t + 0.16), c = point(t + 0.24, w * side);
        const d = point(t + 0.10, w * side * 0.82);
        c.y += 0.032; d.y += 0.025;
        m.face(a, b, d, dark, dark, light);
        m.face(d, b, c, light, dark, light);
      }
    }
    leaf(m, point(0.76), point(1.07), 0.07, dark, light);
  }
}

function bloom(m, base, head, radius, color) {
  m.rod(0x318544, base, head, 0.016, 4);
  const tilt = 0.5 + 0.32 * cos(head.z * 12);
  const point = (a, r, cup) => head.clone().add(v(
    r * cos(a) * sin(tilt) - cup * cos(tilt),
    r * cos(a) * cos(tilt) + cup * sin(tilt), r * sin(a),
  ));
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + head.z * 2;
    const l = point(a - 0.46, radius * 0.74, 0.027), r = point(a + 0.46, radius * 0.74, 0.027);
    const tip = point(a, radius, 0.05);
    m.face(head, l, r, 0xffb844, color, color);
    m.face(l, tip, r, color);
  }
  const core = point(0, 0, 0.034);
  const s = radius * 0.37;
  m.part(new THREE.OctahedronGeometry(s), gold, core.x, core.y, core.z);
}

function flowers(m) {
  bouquet(m, false);
}

function bouquet(m, town) {
  const ground = town ? 0.50 : -0.05;
  for (let i = 0; i < 7; i++) {
    const z = (i - 3) * 0.235, x = 0.17 * cos(i * 2.5);
    const base = v(x, ground, z);
    const h = (town ? 0.32 : 0.54) + 0.13 * sin(i * 4.2);
    const color = town ? [0xff5464, 0xffb11c, 0xfff6dd][i % 3] : i % 3 ? 0xfffdf2 : 0xffdb33;
    bloom(m, base, v(x - 0.09, ground + h, z + 0.07 * sin(i)), 0.15 + 0.04 * (i % 2), color);
    for (const side of [-1, 1]) {
      leaf(m, base, v(x + side * 0.31, ground + h * 0.65, z + 0.19 * side), 0.12, 0x146344, 0x96d942);
    }
  }
}

function fence(m) {
  for (const z of [-1.65, 0, 1.65]) {
    const h = z === 0 ? 1.13 : 1.01;
    m.box(0x995733, 0, h / 2 - 0.09, z, 0.22, h + 0.18, 0.23);
    m.box(0xe2a354, 0, h, z, 0.26, 0.085, 0.27);
    for (const y of [0.37, 0.78]) m.box(0x543e39, -0.214, y, z, 0.035, 0.061, 0.061);
  }
  for (const y of [0.37, 0.78]) {
    m.box(0xd58a48, -0.15, y, 0, 0.11, 0.16, 3.65);
    m.box(0xf7bf69, -0.152, y + 0.074, 0, 0.116, 0.022, 3.66);
  }
  for (const z of [-1.5, 0.15, 1.4]) {
    leaf(m, v(-0.25, -0.06, z), v(-0.49, 0.37, z + 0.22), 0.15, 0x298447, 0xaeeb48);
    leaf(m, v(-0.25, -0.06, z), v(-0.40, 0.25, z - 0.32), 0.14, 0x12845c, 0x94da46);
  }
}

// 多边形灯室，灯芯用不受阴影影响的琥珀色渐变；框条正对各个棱角。
function lantern(m, glow, x, y, r, h, trim, sides) {
  glow.turn(x, 0, [[y, r * 0.76, 0xff9332], [y + h * 0.48, r * 0.88, 0xffffb2], [y + h, r, 0xffc04b]], sides);
  for (let i = 0; i < sides; i++) {
    const a = i * TAU / sides;
    const p = (k, dy) => v(x + k * r * sin(a), y + dy, k * r * cos(a));
    m.rod(trim, p(0.76, -0.01), p(1, h + 0.01), 0.026, 4);
  }
  m.turn(x, 0, [[y - 0.13, 0.045, trim], [y - 0.045, r * 0.87, trim], [y + 0.015, r * 0.87, gold]], sides);
}

function forestLamp(m, glow) {
  m.box(0x854932, 0, 1.29, 0, 0.22, 2.8, 0.22);
  m.box(0xc67e40, -0.36, 2.56, 0, 1.31, 0.17, 0.20);
  m.box(0xaa5a33, -0.26, 2.30, 0, 0.13, 0.67, 0.13, 0.79);
  for (const y of [0.32, 2.49, 2.65]) m.box(0x3f5050, 0, y, 0, 0.25, 0.075, 0.25);
  m.turn(0, 0, [[2.7, 0.22, 0x276444], [2.78, 0.16, 0x76b338], [2.83, 0.005, 0xa9dc41]], 6);
  m.rod(brass, v(-0.79, 2.51, 0), v(-0.79, 2.18, 0), 0.033);
  lantern(m, glow, -0.79, 1.58, 0.285, 0.48, 0x533b34, 6);
  m.turn(-0.79, 0, [[2.045, 0.36, brass], [2.09, 0.37, gold], [2.18, 0.19, 0x388653], [2.28, 0.04, 0x215244]], 6);
  for (const side of [-1, 1]) leaf(m, v(0, 2.62, 0), v(0.34, 2.9, 0.32 * side), 0.15, 0x277848, 0xa3df46);
}

function candyLamp(m, glow) {
  // 沿弯钩的局部截面扭转色带，直杆与弯头连续，不叠两层共面的圆管。
  const ring = (i, j) => {
    const bend = Math.max(0, i - 14) * Math.PI / 10;
    const a = j * TAU / 8 + i * 0.46;
    const r = 0.44 + 0.112 * cos(a);
    return v(r * cos(bend) - 0.44, 2.42 + Math.min(0, i - 14) * 0.177 + r * sin(bend), 0.112 * sin(a));
  };
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 8; j++) {
      const color = j % 4 < 2 ? 0xff3760 : 0xfff8da;
      const a = ring(i, j), b = ring(i + 1, j), c = ring(i + 1, j + 1), d = ring(i, j + 1);
      m.face(a, b, c, color);
      m.face(a, c, d, color);
    }
  }
  m.turn(0, 0, [[-0.10, 0.24, 0x8d43bd], [0.19, 0.21, 0xd169fd], [0.24, 0.13, 0x63f4da], [0.30, 0.13, 0x38c5be]]);
  m.turn(-0.88, 0, [[2.28, 0.21, 0x9348a1], [2.38, 0.16, 0xffa2c7], [2.45, 0.14, gold]]);
  glow.turn(-0.88, 0, [[1.66, 0.005, 0xf78ac5], [1.9, 0.26, 0xfff4ea], [2.11, 0.31, 0xffffff], [2.33, 0.13, 0xffc1da]], 10);
  for (const s of [-1, 1]) m.oval(0x25dbcc, 0.17 * s, 1.68, 0, 0.23, 0.135, 0.15, s * 0.49, 6);
  m.oval(gold, 0, 1.65, 0, 0.14, 0.14, 0.18);
}

function bonbons(m) {
  for (const [x, z, r, color] of [[0.11, 0, 0.56, 0xe34c87], [-0.18, -0.53, 0.35, 0x9557da], [-0.16, 0.52, 0.39, 0x19bcbe]]) {
    m.oval(color, x, 0.05, z, r, r, r);
    m.oval(0xfff1e0, x, r * 0.58, z, r * 0.96, r * 0.58, r * 0.96);
    for (let j = 0; j < 3; j++) {
      const a = j * 2.1;
      m.oval(0xffedda, x + r * 0.76 * cos(a), r * 0.54, z + r * 0.76 * sin(a), r * 0.19, r * 0.32, r * 0.19, 0, 4);
      m.box([0xfc5283, 0x43ded3, gold][j], x + r * 0.39 * cos(a), r * 1.055, z + r * 0.39 * sin(a), 0.11, 0.052, 0.048, a);
    }
  }
}

function sugarFlowers(m) {
  for (const [z, y, size, color] of [[-0.31, 0.7, 0.30, 0xff78ab], [0.30, 1.01, 0.38, 0x9e70fa]]) {
    m.rod(0x67d2bb, v(0, -0.08, z), v(0, y, z), 0.044, 6);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      m.oval(color, 0, y + cos(a) * size * 0.59, z + sin(a) * size * 0.59, size * 0.30, size * 0.47, size * 0.47, 0, 5);
    }
    m.oval(0xffcf3f, -0.09, y, z, 0.125, size * 0.50, size * 0.50);
    m.oval(0xfffadb, -0.19, y + 0.058, z + 0.04, 0.025, 0.047, 0.04, 0, 4);
    for (const s of [-1, 1]) leaf(m, v(0, 0.08, z), v(-0.16, 0.39, z + s * 0.34), 0.14, 0x16afac, 0x8dfed1);
  }
}

function townLamp(m, glow) {
  m.turn(0, 0, [
    [-0.10, 0.27, iron], [0.13, 0.27, iron], [0.18, 0.21, enamel], [0.21, 0.21, gold],
    [0.26, 0.17, iron], [0.55, 0.15, enamel], [0.64, 0.10, iron], [2.26, 0.071, iron],
    [2.29, 0.12, gold], [2.36, 0.12, brass], [2.40, 0.088, iron], [2.55, 0.18, enamel],
  ]);
  lantern(m, glow, 0, 2.61, 0.37, 0.64, iron, 6);
  m.turn(0, 0, [[3.23, 0.40, brass], [3.27, 0.46, gold], [3.33, 0.46, iron], [3.4, 0.26, enamel], [3.58, 0.077, iron]], 6);
  m.oval(gold, 0, 3.61, 0, 0.092, 0.14, 0.092);
  for (const s of [-1, 1]) {
    m.rod(iron, v(0, 2.01, 0), v(0, 2.31, s * 0.31), 0.03);
    m.rod(iron, v(0, 2.31, 0), v(0, 2.31, s * 0.31), 0.037);
    m.oval(gold, 0, 2.31, s * 0.31, 0.06, 0.06, 0.06, 0, 5);
  }
}

function planter(m) {
  m.box(0x21626b, 0, 0.26, 0, 0.81, 0.48, 1.99);
  m.box(0xffe4a6, 0, 0.52, 0, 0.91, 0.10, 2.08);
  m.box(0x5d3b43, 0, 0.57, 0, 0.78, 0.03, 1.91);
  for (const z of [-0.87, 0.87]) m.box(iron, 0, 0.20, z, 0.85, 0.56, 0.13);
  for (let i = -3; i <= 3; i++) m.box(0x3d9993, -0.41, 0.27, i * 0.227, 0.035, 0.32, 0.20);
  bouquet(m, true);
}

function bench(m) {
  for (let i = 0; i < 3; i++) {
    const wood = i === 1 ? 0xca6635 : 0xe29347;
    m.box(wood, i * 0.22 - 0.27, 0.51, 0, 0.20, 0.084, 2.58);
    m.box(wood, 0.30 + i * 0.032, 0.69 + i * 0.19, 0, 0.08, 0.165, 2.58, -0.17);
  }
  for (const z of [-1.04, 1.04]) {
    for (const s of [-1, 1]) {
      m.box(iron, s * 0.23, 0.17, z, 0.092, 0.58, 0.12, s * 0.15);
      m.box(enamel, s * 0.26, 0.048, z, 0.16, 0.082, 0.16);
    }
    m.box(iron, 0, 0.44, z, 0.78, 0.10, 0.12);
    m.box(iron, 0.39, 0.79, z, 0.088, 0.77, 0.11, -0.17);
    m.rod(enamel, v(-0.27, 0.52, z), v(-0.18, 0.78, z), 0.047);
    m.box(enamel, 0.04, 0.78, z, 0.53, 0.08, 0.11);
    for (const i of [0, 2]) m.box(gold, 0.25 + i * 0.032, 0.69 + i * 0.19, z, 0.03, 0.05, 0.05);
  }
}

function snowbank(m) {
  for (const [x, z, w, h, d] of [[0.16, -0.17, 0.73, 0.64, 1.01], [-0.26, 0.49, 0.58, 0.38, 0.83], [-0.37, -0.53, 0.48, 0.31, 0.72], [0.22, 0.95, 0.42, 0.26, 0.58]]) {
    m.oval(0x9ecfff, x, -0.05, z, w * 1.08, h, d * 1.08);
    m.oval(0xf5fcff, x, 0.045, z, w, h, d);
  }
}

function ice(m, gleam) {
  m.oval(0xdff3ff, 0, -0.04, 0, 0.63, 0.25, 0.98);
  // 斜切六棱冰晶：浅色尖顶、深色根部和斜穿棱面的反光，全不透明。
  for (const [z, h, r, tilt] of [[-0.34, 0.87, 0.23, -0.39], [0.08, 1.46, 0.32, 0.17], [0.47, 0.68, 0.18, 0.51], [-0.12, 0.52, 0.20, -0.15]]) {
    const x = h < 0.6 ? -0.33 : 0.07;
    const ring = (i, t) => {
      const a = i * TAU / 6 + z;
      return v(x + r * cos(a), -0.06 + (h * 0.81 + 0.13 * sin(a)) * t, z + r * sin(a) + tilt * t);
    };
    const apex = v(x - r * 0.25, h, z + tilt * 1.23);
    for (let i = 0; i < 6; i++) {
      const a = ring(i, 0), b = ring(i + 1, 0), c = ring(i + 1, 1), d = ring(i, 1);
      const tint = [0x66f5ff, 0xc9faff, 0x4ebcff, 0x77ecff, 0x3999fa, 0x9bdfff][i];
      const edge = i % 2 ? ring(i, 0.89) : d;
      gleam.face(a, edge, b, 0x3155c9, tint, 0x5186ef);
      gleam.face(b, edge, c, 0x5186ef, tint, tint);
      if (i % 2) gleam.face(edge, d, c, tint, 0xffffff, 0xd6ffff);
      gleam.face(c, d, apex, tint, 0xe8ffff, 0xffffff);
    }
  }
}

function snowLamp(m, glow) {
  m.turn(0, 0, [[-0.12, 0.38, 0x304673], [0.23, 0.35, 0x5f88c0], [0.34, 0.22, 0x384673], [0.84, 0.16, 0x203e69], [0.93, 0.31, 0x619fc2]]);
  lantern(m, glow, 0, 1.01, 0.40, 0.53, 0x344a74, 8);
  m.turn(0, 0, [[1.52, 0.48, brass], [1.57, 0.56, 0x30446a], [1.73, 0.38, 0x4479b2], [1.95, 0.03, 0x64b5ec]]);
  m.oval(0xf7ffff, 0, 1.70, 0, 0.57, 0.30, 0.57, 0, 10);
  m.oval(0xf0faff, 0, 0.02, 0, 0.60, 0.32, 0.65);
  for (let i = 0; i < 7; i++) {
    const a = i * TAU / 7;
    m.turn(0.49 * cos(a), 0.49 * sin(a), [[1.36 + 0.075 * cos(i * 4), 0.004, 0x75ccff], [1.62, 0.064, 0xfbffff]], 4);
  }
}

// 里程只负责弯道形变，位移积分另算：首页弯道静止时路肩仍随车前进。
export function createVerge(theme, length = 235) {
  const group = new THREE.Group();
  group.name = 'verge';
  const style = theme.propStyle;
  const [lamp, large, small] = ({
    forest: [forestLamp, fence, fern], candy: [candyLamp, bonbons, sugarFlowers],
    town: [townLamp, bench, planter], space: [snowLamp, snowbank, ice],
  })[style] || [forestLamp, fence, fern];
  const sites = new Map();
  // 固定种子的疏密变化：双人分屏两侧相同，换主题不会改变别处的随机序列。
  let seed = 761;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const blocks = Math.max(1, Math.round(length / 29));
  for (const side of [-1, 1]) {
    for (let i = 0; i < blocks; i++) {
      const start = (i + (side < 0 ? 0.55 : 0.12)) * length / blocks;
      const place = (kind, offset, lateral, variation = 0.12, turn = 0.15) => {
        if (!sites.has(kind)) sites.set(kind, []);
        const faceRider = kind === sugarFlowers || kind === flowers ? side * 0.48 : 0;
        sites.get(kind).push({
          station: start + offset, lateral: side * lateral,
          yaw: (side < 0 ? Math.PI : 0) + faceRider + (random() - 0.5) * turn,
          scale: 1 + (2 * random() - 1) * variation,
          bulb: kind === candyLamp ? new THREE.Color([0xff91bf, 0x65ffeb, 0xffe57c, 0xb7acff][(i + side + 1) % 4]) : null,
        });
      };
      const rhythm = (i * 3 + side + 1) % 8;
      if (rhythm !== 5) place(lamp, random() * 2, 8.86, 0.04, 0);
      if (rhythm !== 2 && rhythm !== 6) place(large, 6 + random() * 3, 8.78, 0.08, 0.10);
      if (rhythm !== 3) place(small, 12 + random() * 3, 8.37 + random() * 0.42, 0.10, 0.32);
      if (style === 'forest') {
        place(flowers, 3.1 + random(), 8.21, 0.13, 0.64);
        if (rhythm % 3) place(flowers, 20 + random() * 4, 8.45, 0.17, 0.66);
        if (rhythm < 4) place(fern, 18 + random(), 8.68, 0.16, TAU);
      } else if (rhythm < 6) {
        place(rhythm % 2 || style === 'town' ? small : large, 19 + random() * 5, 8.56, 0.09, 0.18);
      }
    }
  }

  const batches = [];
  for (const [kind, slots] of sites) {
    const solid = new Model(), luminous = new Model();
    kind(solid, luminous);
    const meshes = [];
    for (const model of [solid, luminous]) {
      if (!model.positions.length) continue;
      const optics = { vertexColors: true, side: THREE.DoubleSide };
      const material = model === luminous ? new THREE.MeshBasicMaterial(optics) : new THREE.MeshPhongMaterial({
        ...optics, color: new THREE.Color().setScalar(style === 'space' ? 2.15 : 1.58),
        specular: style === 'candy' ? 0x786463 : 0x292831, shininess: 26,
      });
      const mesh = new THREE.InstancedMesh(model.geometry(), material, slots.length);
      mesh.name = `verge-${kind.name}-${model === luminous ? 'light' : 'solid'}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // 实例随里程重排，不能沿用第一帧的包围球
      group.add(mesh);
      meshes.push(mesh);
    }
    batches.push({ slots, meshes, range: kind === lamp ? 202 : kind === large ? 114 : 87 });
  }

  const pose = new THREE.Object3D();
  let scroll = 0;
  function update(dt, time, speed, travel = 0) {
    scroll = (scroll + dt * speed) % length;
    for (const { slots, meshes, range } of batches) {
      let count = 0;
      for (const slot of slots) {
        const u = THREE.MathUtils.euclideanModulo(slot.station - scroll + 20, length) - 20;
        if (u < -12 || u >= range) continue;
        const off = getCurveOffset(-u, travel);
        pose.position.set(off.x + slot.lateral * off.nx, off.y - 0.09, -u + slot.lateral * off.nz);
        pose.rotation.y = off.yaw + slot.yaw;
        // 雾中渐收，按距离压紧可见实例；身后的空槽、远处的小件不提交三角形。
        const reveal = 1 - THREE.MathUtils.smoothstep(u, range * 0.78, range);
        pose.scale.setScalar(slot.scale * reveal);
        pose.updateMatrix();
        for (const mesh of meshes) {
          mesh.setMatrixAt(count, pose.matrix);
          if (slot.bulb && mesh.material.isMeshBasicMaterial) mesh.setColorAt(count, slot.bulb);
        }
        count++;
      }
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  update(0, 0, 0, 0);
  return { group, update };
}

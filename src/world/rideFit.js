import * as THREE from 'three';
import { createLoftedSpine, createSculptedShoe } from './sculpt.js';

// 单车专用：髋部固定，脚掌跟随踏板，膝盖始终朝车头弯。骨段只在换装时生成。
function legSection(profile, material) {
  const geometry = createLoftedSpine(profile.map(([y, rx]) => ({ pos: [0, y, 0], rx })), 14);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3();
function span(mesh, lower, upper) {
  axis.subVectors(upper, lower);
  mesh.position.copy(lower);
  mesh.scale.y = axis.length();
  mesh.quaternion.setFromUnitVectors(up, axis.normalize());
}

export function buildCyclingLeg(side, { legMat, shoeMat, soleMat }, small) {
  const root = new THREE.Group();
  root.position.set(side * 0.123, small ? -0.02 : 0.035, -0.025);
  const thigh = legSection([[-0.14, 0.024], [-0.08, 0.058], [0, 0.069], [0.42, 0.078], [0.84, 0.092], [1, 0.083], [1.14, 0.044]], legMat);
  const calf = legSection([[0, 0.046], [0.25, 0.049], [0.59, 0.074], [0.82, 0.068], [1, 0.066], [1.11, 0.046], [1.15, 0.016]], legMat);
  const shoe = createSculptedShoe(shoeMat, soleMat, small ? 0.96 : 1);
  root.add(thigh, calf, shoe);
  const hip = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const length = small ? 0.37 : 0.40;
  function pose(pedal, rider) {
    pedal.getWorldPosition(ankle);
    rider.worldToLocal(ankle).sub(root.position);
    // 鞋底在脚踏上表面，脚掌前部而不是脚踝压住转轴。
    shoe.quaternion.copy(rider.quaternion).invert();
    shoe.position.set(0, 0.02, 0.06).applyQuaternion(shoe.quaternion).add(ankle);
    ankle.set(0, 0.072, 0.025).applyQuaternion(shoe.quaternion).add(shoe.position);
    const bend = Math.sqrt(Math.max(0.001, length * length - ankle.lengthSq() * 0.25));
    knee.set(0, -ankle.z, ankle.y).setLength(bend).addScaledVector(ankle, 0.5);
    span(thigh, knee, hip);
    span(calf, ankle, knee);
  }
  return { root, pose };
}

// 用真实把套作为目标。欢呼和绝招在外层肩关节上叠加，回落后自动握回车把。
export function bindGrip(arm, hand, grip, rider) {
  const sleeve = new THREE.Group();
  sleeve.add(...arm.children);
  arm.add(sleeve);
  const reach = hand.position.clone();
  const target = new THREE.Vector3();
  const direction = new THREE.Vector3();
  return () => {
    grip.getWorldPosition(target);
    rider.worldToLocal(target).sub(arm.position);
    sleeve.scale.set(1, 1, target.z / reach.z);
    direction.copy(reach).multiply(sleeve.scale);
    const scale = target.length() / direction.length();
    sleeve.scale.multiplyScalar(scale);
    sleeve.quaternion.setFromUnitVectors(direction.normalize(), target.normalize());
  };
}

// 一片连续的布，而不是五段互相穿插的盒子。领口固定，越靠近下摆越自由。
export function buildCape(material, width) {
  const cols = 20, rows = 14;
  const geometry = new THREE.PlaneGeometry(width, 0.68, cols, rows);
  const pos = geometry.attributes.position;
  pos.setUsage(THREE.DynamicDrawUsage);
  material.side = THREE.DoubleSide;
  if (material.transparent) material.depthWrite = false;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, 0.54, 0.135);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.32, 0.14), 0.58);
  function update(time, wind) {
    for (let row = 0; row <= rows; row++) {
      const v = row / rows;
      const wave = Math.sin(6 * time - v * 4.8) * v * v * wind;
      const flutter = Math.cos(8 * time - v * 6) * v * wind;
      for (let col = 0; col <= cols; col++) {
        const u = 2 * col / cols - 1;
        const fold = Math.cos(u * Math.PI * 3) * (0.013 + 0.014 * v);
        const x = width * u * (0.44 + 0.17 * v) + wave * 0.10;
        const y = -0.66 * v + v * v * (0.045 * u * u + 0.06 * wind + wave * 0.045);
        const z = 0.035 + v * 0.13 + v * v * wind * 0.24 + flutter * 0.065 + fold - u * u * 0.05;
        pos.setXYZ(row * (cols + 1) + col, x, y, z);
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  update(0, 0.1);
  return { mesh, update };
}

// The pilot and the courier knot their neckerchief on the left. The seam stays
// at the collar while flutter travels down the weave, with a free forked tip.
export function buildNeckerchief(material) {
  const rows = 18, cols = 4;
  const geometry = new THREE.PlaneGeometry(1, 1, cols, rows);
  const pos = geometry.attributes.position;
  pos.setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const row = Math.floor(i / (cols + 1));
    const trim = row === 14 || row === 15 || row === 17;
    color.setHex(trim ? 0xffedaf : i % (cols+1) === 0 ? 0xd33634 : 0xfa5341);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(-.25, 0, .3), .66);
  material.vertexColors = true;
  material.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(-.13, .49, .065);
  function update(time, wind, lean) {
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const wave = Math.sin(time * 9 - 6*t) * wind;
      const lift = Math.cos(time * 6 - t*5) * wind;
      const twist = .4 + wave * .66 * t;
      for (let col = 0; col <= cols; col++) {
        const u = 2 * col / cols - 1;
        const across = u * (.036 + .04 * t);
        const tip = row === rows ? .08 * (1 - Math.abs(u)) : 0;
        pos.setXYZ(row*(cols+1)+col,
          -t*(.52 + .16*wave + lean*.28) + across * Math.sin(twist),
          t*(.105*lift - .16*(1-wind) + .072*wind) + across*Math.cos(twist),
          t*(.44 + wind*.17) + .016*u*u - tip);
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  update(0, .6, 0);
  return { mesh, update };
}

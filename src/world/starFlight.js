import * as THREE from 'three';
import { studioMat } from './surfaces.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// One wing is one draw call. The rider and both players' pickups share the same
// immutable enamel, feather ridges and gold clasp, but have separate pivots.
let plumeGeometry;
let enamel;
function makeWing() {
  const parts = [];
  const tint = new THREE.Color();
  function painted(geometry, colorAt) {
    const xyz = geometry.attributes.position;
    const colors = new Float32Array(xyz.count * 3);
    for (let i = 0; i < xyz.count; i++) {
      colorAt(tint, xyz.getX(i), xyz.getY(i), xyz.getZ(i));
      tint.toArray(colors, i*3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
    return geometry;
  }

  // Carve the same swept, raised leading edge on each feather. Angle and overlap
  // vary along the fan; the deepest blue stays underneath.
  const palette = [0xfff8cf, 0x92faff, 0x31c8fd, 0x416eeb];
  palette.forEach((color, index) => {
    const length = 1.14 - index*.108;
    const feather = painted(new THREE.SphereGeometry(1, 20, 12).rotateZ(-Math.PI/2),
      (c, x, y) => c.setHex(color).multiplyScalar(.7 + .26*x + .26*y + .29*(1-Math.abs(y))));
    const p = feather.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (p.getX(i)+1)*.5;
      const y = p.getY(i), z = p.getZ(i);
      const width = .18 * (1.28 - t*.96);
      p.setXYZ(i, length*t, y*width + .22*t*t*t,
        z*(.065 + .036*(1-Math.abs(y)))*(1-.43*t) + .14*t*t);
    }
    feather.computeVertexNormals();
    feather.rotateZ(.39 - index*.32).translate(.015,.042-index*.032,.097-index*.045);
  });
  const solid = (geo, color) => painted(geo, c => c.setHex(color));
  solid(new THREE.SphereGeometry(1,16,10), 0xeb9027)
    .scale(.219,.219,.087).translate(.1,0,.118);
  solid(new THREE.TorusGeometry(.162,.032,8,24), 0xffdd68).translate(.1,0,.18);
  solid(new THREE.SphereGeometry(1,16,10), 0x14588c)
    .scale(.154,.154,.054).translate(.1,0,.187);
  // Four point compass rose on the clasp.
  for (const a of [0, Math.PI/2]) {
    solid(new THREE.SphereGeometry(1, 8, 6), 0xfff6bb)
      .scale(.049, .132, .031).rotateZ(a).translate(.1,0,.239);
  }
  const geometry = mergeGeometries(parts);
  geometry.userData.sharedFx = true;
  return geometry;
}

export function wings(span) {
  if (!plumeGeometry) {
    plumeGeometry = makeWing();
    enamel = studioMat(0xffffff, { vertexColors: true, roughness: .3, metalness: .12 });
    enamel.userData.sharedFx = true;
  }
  const pair = new THREE.Group();
  for (const side of [-1, 1]) {
    const fan = new THREE.Mesh(plumeGeometry, enamel);
    fan.position.x = side * .29;
    fan.scale.set(side * span, span, span);
    pair.add(fan);
  }
  return pair;
}

export class StarFlight {
  constructor() {
    this.pair = wings(1);
    this.reset();
  }

  collectPair() {
    this.left = 1.8;
  }

  reset() {
    this.left = 0;
    this.pair.visible = false;
  }

  update(dt, t, rider, reduced) {
    this.left = Math.max(0, this.left - dt);
    const pair = this.pair;
    pair.visible = this.left > 0;
    if (pair.visible) {
      if (pair.parent !== rider.bikeBody) rider.bikeBody.add(pair);
      pair.position.set(0, rider.riderGroup.position.y + .23, .38);
      const open = reduced ? .78 : Math.min(1, (1.8 - this.left)*6, this.left*3);
      pair.scale.setScalar(open);
      for (const fan of pair.children) {
        fan.rotation.z = Math.sign(fan.position.x) * (reduced ? .1 : .1 + .21*Math.sin(t*9));
        fan.rotation.y = -Math.sign(fan.position.x) * (.24 + (1-open)*.95);
      }
    }
  }
}

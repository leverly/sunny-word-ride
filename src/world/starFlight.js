import * as THREE from 'three';
import { studioMat } from './surfaces.js';

const sphere = new THREE.SphereGeometry(1, 16, 12);
sphere.userData.sharedFx = true;
// Sweep the tips upward and taper them like the vanes of a feather.
const vane = sphere.clone();
const points = vane.attributes.position;
for (let i = 0; i < points.count; i++) {
  const x = points.getX(i);
  points.setY(i, points.getY(i)*(1-.48*x) + .56*x*x);
  points.setZ(i, points.getZ(i)*(1-.35*x));
}
vane.computeVertexNormals();
const paints = new Map();
function oval(parent, color, x, y, z, w, h, d, geometry = sphere) {
  if (!paints.has(color)) {
    const material = studioMat(color, { roughness: 0.32 });
    material.userData.sharedFx = true;
    paints.set(color, material);
  }
  const mesh = new THREE.Mesh(geometry, paints.get(color));
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}

// Three overlapping flight feathers with a gold hinge, shared by the prize and rider.
export function wings(span) {
  const pair = new THREE.Group();
  for (const side of [-1, 1]) {
    const fan = new THREE.Group();
    pair.add(fan);
    fan.position.x = side * 0.29;
    fan.scale.set(side * span, span, span);
    for (let i = 0; i < 3; i++) {
      const feather = oval(fan, [0xfff9cd, 0x5efaff, 0x2888ff][i],
        .48 - i * .075, .27 - i * .23, .08 - i * .04, .62 - i * .085, .145, .075, vane);
      feather.rotation.z = .52 - i * .45;
    }
    oval(fan, 0xffa21c, .08, 0, .12, .21, .21, .09);
    oval(fan, 0xfff490, .08, 0, .19, .135, .135, .06);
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
        fan.rotation.z = Math.sign(fan.position.x) * (reduced ? .1 : .14 + .29*Math.sin(t*11));
        fan.rotation.y = -Math.sign(fan.position.x) * (.24 + (1-open)*.95);
      }
    }
  }
}

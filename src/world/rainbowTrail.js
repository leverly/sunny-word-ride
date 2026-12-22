import * as THREE from 'three';

const rows = 16;
const spectrum = [0xff697f, 0xffbe49, 0xfff6a8, 0x65ffe2, 0x38b6ff, 0xb684ff];

// A single mesh for both ribbons. The unrotated rider anchor supplies road yaw,
// so the streaks follow a bend without swinging over the bike during a flip.
export class RainbowTrail {
  constructor(anchor) {
    const cols = spectrum.length;
    const count = (rows+1)*cols*2;
    this.positions = new THREE.BufferAttribute(new Float32Array(count*3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    const colors = [], indices = [];
    const palette = spectrum.map(hex => new THREE.Color(hex));
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      for (let side = 0; side < 2; side++) {
        for (let col = 0; col < cols; col++) {
          const i = (2*row + side)*cols + col;
          const { r, g, b } = palette[col];
          colors.push(r, g, b, Math.pow(1-t, 1.4));
          if (row === rows || col === cols-1) continue;
          const j = i + cols*2;
          indices.push(i, j, i+1, i+1, j, j+1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    });
    mat.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.reset();
    anchor.add(this.mesh);
  }

  reset() {
    this.mesh.visible = false;
    this.intensity = 0;
  }

  update(dt, rider, speed, powered) {
    const active = powered || rider.jumpY > .35;
    this.intensity = THREE.MathUtils.damp(this.intensity, active ? 1 : 0, 16, dt);
    this.mesh.visible = this.intensity > .01;
    if (!this.mesh.visible) return;

    const length = THREE.MathUtils.clamp(speed*.15, 1.25, 3.1);
    const origin = rider.jumpY + rider.hoverHeight + .45;
    const cols = spectrum.length;
    this.mesh.material.opacity = this.intensity * .84;
    let i = 0;
    for (let row = 0; row <= rows; row++) {
      const t = row/rows;
      // Reconstruct the recent arc with the same gravity as the jump.
      const ago = length*t / Math.max(8, speed);
      const y = origin - rider.jumpVy*ago - 15*ago*ago;
      const bank = rider.lean*t;
      const offset = .32 + .55*t;
      for (let side = -1; side <= 1; side += 2) {
        for (let col = 0; col < cols; col++) {
          const u = col/(cols-1) - .5;
          const edge = u*(1 - .85*t);
          this.positions.setXYZ(i++, side*(offset + .22*edge) + bank,
            Math.max(.09, y) + .12*edge, .78 + length*t);
        }
      }
    }
    this.positions.needsUpdate = true;
  }
}

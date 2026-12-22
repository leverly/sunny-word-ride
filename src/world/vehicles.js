import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { studioMat, getWeaveBumpTex } from './surfaces.js';

const paint = (color, glow = 0) => studioMat(color, {
  roughness: 0.28, metalness: 0.16, emissive: color, emissiveIntensity: glow,
});
const alloy = (color = 0xeef2f7) => studioMat(color, { roughness: 0.26, metalness: 0.64 });
const cushion = (color) => studioMat(color, {
  roughness: 0.82, bumpMap: getWeaveBumpTex(), bumpScale: 0.002,
});
const rounded = (x, y, z, r) => new RoundedBoxGeometry(x, y, z, 1, r);
const lathe = (profile, segments = 20, start = 0, arc = 2 * Math.PI) => new THREE.LatheGeometry(
  profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, start, arc,
);

// Only bake siblings on the same rigid part. Steering, pedals, wheels and FX keep their pivots.
function batchParts(group) {
  const buckets = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh || mesh.material.transparent) continue;
    if (!buckets.has(mesh.material)) buckets.set(mesh.material, []);
    buckets.get(mesh.material).push(mesh);
  }
  for (const [material, parts] of buckets) {
    if (parts.length < 2) continue;
    const indexed = parts.every((p) => p.geometry.index);
    const geometries = parts.map((p) => {
      p.updateMatrix();
      const g = !indexed && p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone();
      return g.applyMatrix4(p.matrix);
    });
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = parts.some((p) => p.castShadow);
    group.remove(...parts);
    group.add(mesh);
  }
  return group;
}

function tinted(geometry, hex) {
  const color = new THREE.Color(hex);
  const rgb = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
  return geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}

// One shared linear mask: chevrons on the crown and two mould lines on the sidewalls.
let treadTexture;
function getTreadTexture() {
  if (treadTexture) return treadTexture;
  const width = 512, height = 64;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = Math.abs((y + 0.5) / height - 0.5);
    for (let x = 0; x < width; x++) {
      const groove = v < 0.24 && ((x / 16 + v * 2.4) % 1) < 0.23;
      const value = groove ? 102 : Math.abs(v - 0.34) < 0.014 ? 150 : 255;
      const k = (y * width + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = value;
      data[k + 3] = 255;
    }
  }
  treadTexture = new THREE.DataTexture(data, width, height);
  treadTexture.wrapS = THREE.RepeatWrapping;
  treadTexture.generateMipmaps = true;
  treadTexture.minFilter = THREE.LinearMipmapLinearFilter;
  treadTexture.magFilter = THREE.LinearFilter;
  treadTexture.needsUpdate = true;
  return treadTexture;
}

function makeWheel(rimColor, radius = 0.48, halfWidth = 0.095, moto = false) {
  const wheel = new THREE.Group();
  const tread = getTreadTexture();
  const rubber = studioMat(0x2b2f3a, { roughness: 0.79, map: tread, bumpMap: tread, bumpScale: 0.004 });
  const metal = alloy(0xfff5d6);
  const enamel = paint(rimColor, 0.12);
  // Radius is the actual axle-to-ground distance, not the torus centreline.
  const bead = radius - (moto ? 0.135 : 0.116);
  const w = halfWidth;
  const tire = new THREE.Mesh(lathe([
    [bead, -w * 0.58], [bead + 0.016, -w * 0.86], [bead + 0.053, -w],
    [radius - 0.026, -w * 0.86], [radius - 0.006, -w * 0.48], [radius, 0],
    [radius - 0.006, w * 0.48], [radius - 0.026, w * 0.86],
    [bead + 0.053, w], [bead + 0.016, w * 0.86], [bead, w * 0.58],
  ], 40).rotateZ(Math.PI / 2), rubber);
  tire.castShadow = true;
  wheel.add(tire);

  const inner = bead - (moto ? 0.062 : 0.048);
  wheel.add(new THREE.Mesh(lathe([
    [inner, -w * 0.36], [bead - 0.012, -w * 0.65], [bead + 0.01, -w * 0.63],
    [bead + 0.01, w * 0.63], [bead - 0.012, w * 0.65], [inner, w * 0.36],
    [inner, -w * 0.36],
  ], 36).rotateZ(Math.PI / 2), enamel));
  const hub = moto ? 0.088 : 0.056;
  wheel.add(makeTube([-w, 0, 0], [w, 0, 0], hub, metal));
  for (const s of [-1, 1]) {
    wheel.add(makeTube([s * w * 0.84, 0, 0], [s * w * 1.07, 0, 0], hub * 1.16, enamel));
    wheel.add(makeTube([s * w, 0, 0], [s * (w + 0.036), 0, 0], hub * 0.61, metal));
  }
  const count = moto ? 5 : 12;
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * 2 / count;
    const side = i % 2 ? 1 : -1;
    const b = a + (moto ? 0.48 : side * 0.36);
    wheel.add(makeTube(
      [side * w * 0.54, hub * 0.7 * Math.cos(b), hub * 0.7 * Math.sin(b)],
      [0, (inner + 0.014) * Math.cos(a), (inner + 0.014) * Math.sin(a)],
      moto ? 0.033 : 0.009, metal, 6,
    ));
  }
  // Broken rim stripes make the rotation visible without changing tyre radius.
  const stripe = inner + .023;
  for (let i = 0; i < 3; i++) {
    const arc = lathe([[stripe, -.002], [stripe + .021, 0], [stripe, .002]],
      8, i * Math.PI * 2 / 3, .59).rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      wheel.add(new THREE.Mesh(arc.clone().translate(side * w * .65, 0, 0), metal));
    }
  }
  return batchParts(wheel);
}

function makeTube(p1, p2, radius, mat, sides = 10) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, sides), mat);
  mesh.position.copy(v1).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

function bentTube(points, radius, mat) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, radius, 8), mat);
  mesh.castShadow = true;
  return mesh;
}

// Keep the metal outlet fixed when rider.js stretches the plume along local +Z.
function addOutlet(parent, pos, radius, mat) {
  const lip = new THREE.Mesh(lathe([
    [0.90, -1.1], [1.08, -0.46], [1.15, -0.4], [1.15, -0.12],
    [1.06, 0], [0.81, 0], [0.78, -0.23],
  ], 16).scale(radius, radius, radius).rotateX(Math.PI / 2), mat);
  lip.position.set(...pos);
  parent.add(lip);
}

function makeThrusterCone(outerColor, innerColor, radius, len) {
  // Render core then shell in one transparent draw. Vertex alpha fades both pointed tips.
  function plume(hex, width, length, opacity) {
    const geo = lathe([[0.82, 0], [1, 0.12], [0.74, 0.42], [0.36, 0.72], [0, 1]], 12)
      .scale(width, length, width).rotateX(Math.PI / 2);
    const color = new THREE.Color(hex);
    const { position, uv } = geo.attributes;
    const rgba = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
    for (let i = 0; i < position.count; i++) {
      rgba.setXYZW(i, color.r, color.g, color.b, opacity * (1 - uv.getY(i) ** 2));
    }
    return geo.setAttribute('color', rgba);
  }
  const flame = new THREE.Mesh(mergeGeometries([
    plume(innerColor, radius * 0.66, len * 0.68, 1),
    plume(outerColor, radius, len, 0.64),
  ]), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  const pivot = new THREE.Group();
  pivot.add(flame);
  return pivot;
}

// Both bags ride above the rear axle, clear of the crank and the pedalling heel.
// The trim shares a vertex-colour material so the rack and badges batch with the frame.
function fitTouringKit(root, cfg, trim, chrome) {
  const berry = cfg.id === 'berry';
  const fabric = cushion(berry ? 0x943463 : 0x1160a0);
  const flap = berry ? 0xff80ac : 0x36cbd9;
  const strap = berry ? 0xffedad : 0xffab42;
  const seam = berry ? 0x571b53 : 0x193851;
  const fit = (geometry, color, x, y, z) => {
    const mesh = new THREE.Mesh(tinted(geometry, color), trim);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  const badge = new THREE.Shape();
  if (berry) {
    badge.moveTo(0, -.068);
    badge.bezierCurveTo(-.15, .035, -.044, .1, 0, .039);
    badge.bezierCurveTo(.044, .1, .15, .035, 0, -.068);
  } else {
    for (let i = 0; i < 10; i++) {
      const angle = Math.PI * i / 5, r = i % 2 ? .043 : .082;
      const x = r * Math.sin(angle), y = r * Math.cos(angle);
      if (i === 0) badge.moveTo(x, y);
      else badge.lineTo(x, y);
    }
    badge.closePath();
  }
  const patch = new THREE.ExtrudeGeometry(badge, {
    depth: .008, bevelSegments: 2, bevelThickness: .004, bevelSize: .004, curveSegments: 6,
  });
  for (const s of [-1, 1]) {
    const x = s * .245;
    root.add(bentTube([[s*.13, .48, .72], [s*.154, .86, .64],
      [s*.145, .885, .93], [s*.12, .69, 1.15]], .017, chrome));
    const bag = new THREE.Mesh(rounded(.216, .32, .41, .065), fabric);
    bag.position.set(x, .765, .865);
    bag.castShadow = true;
    root.add(bag);
    fit(rounded(.224, .065, .404, .03), seam, x, .64, .865);
    fit(rounded(.235, .122, .428, .05), seam, x, .87, .865);
    fit(rounded(.24, .124, .43, .05), flap, x, .889, .865);
    for (const offset of [-.12, .12]) {
      fit(rounded(.25, .183, .042, .018), strap, x, .872, .865+offset);
      fit(rounded(.024, .052, .059, .01), seam, s*.37, .821, .865+offset);
    }
    fit(patch.clone().rotateY(s * Math.PI/2), berry ? 0xffb2c8 : 0xffde56, s*.357, .745, .865);
    fit(rounded(.154, .105, .03, .015), flap, x, .737, 1.066);
    fit(rounded(.078, .028, .018, .009), 0xfff4db, x, .752, 1.085);
    fit(rounded(.072, .068, .027, .012), strap, x, .855, 1.077);
  }
  // A recessed tail lamp with a warm core and two wraparound highlights.
  const lamp = fit(rounded(.204, .132, .094, .042), seam, 0, .764, 1.129);
  lamp.rotation.x = -.57;
  const lens = new THREE.Mesh(rounded(.162, .09, .048, .023), studioMat(0xe81944, {
    emissive: 0xff1232, emissiveIntensity: .68, roughness: .18,
  }));
  lens.position.set(0, .79, 1.167);
  lens.rotation.x = lamp.rotation.x;
  root.add(lens);
  fit(rounded(.112, .025, .012, .006), 0xffdec5, 0, .812, 1.184).rotation.x = lamp.rotation.x;
  for (const s of [-1, 1]) {
    fit(lathe([[.516, -.012], [.517, .012]], 24, .75, 1.52).rotateZ(Math.PI/2),
      cfg.frame, s*.03, .48, .72);
  }
}

// Paper vanes folded back toward the centre. A curved ridge gives each blade a lit
// and a shaded face even as the wheel turns edge-on.
function pinwheelBlade(color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,0, .082,-.045,.026, .129,-.074,.004, .12,.071,-.024,
    .082,.053,-.022, .033,.032,.012, 0,0,.027,
  ], 3));
  g.setIndex([0,1,2, 0,2,3, 0,3,4, 4,3,1, 4,1,5, 5,1,6]);
  g.computeVertexNormals();
  return tinted(g, color);
}

function buildBike(bikeCfg) {
  const root = new THREE.Group();
  const frameMat = paint(bikeCfg.frame);
  const accentMat = paint(bikeCfg.accent);
  const chromeMat = alloy();
  const gripMat = cushion(bikeCfg.accent);
  const trimMat = studioMat(0xffffff, { vertexColors: true, roughness: 0.42 });

  const rearWheel = makeWheel(bikeCfg.rim);
  rearWheel.position.set(0, 0.48, 0.72);
  root.add(rearWheel);

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, 0.48, -0.78);
  root.add(frontSteer);

  const frontWheel = rearWheel.clone();
  frontWheel.position.set(0, 0, 0);
  frontSteer.add(frontWheel);

  const grips = [];
  for (const side of [-1, 1]) {
    frontSteer.add(bentTube([
      [side * 0.115, 0, 0], [side * 0.14, 0.36, 0.07],
      [side * 0.116, 0.48, 0.102], [0, 0.54, 0.12],
    ], 0.032, frameMat));
    frontSteer.add(bentTube([
      [0, 0.79, 0.18], [side * 0.12, 0.8, 0.21],
      [side * 0.20, 0.83, 0.35], [side * 0.27, 0.84, 0.38],
    ], 0.028, chromeMat));
    // The local origin of each grip is also the palm target, including when steering.
    const grip = new THREE.Group();
    grip.position.set(side * 0.32, 0.84, 0.38);
    grip.add(new THREE.Mesh(lathe([
      [0, -0.065], [0.04, -0.065], [0.046, -0.057], [0.041, -0.044],
      [0.041, 0.044], [0.046, 0.057], [0.04, 0.065], [0, 0.065],
    ], 12).rotateZ(Math.PI / 2), gripMat));
    frontSteer.add(grip);
    grips.push(grip);
    frontSteer.add(makeTube([side * 0.382, 0.84, 0.38], [side * 0.397, 0.84, 0.38], 0.039, chromeMat));
  }
  frontSteer.add(makeTube([0, 0.52, 0.11], [0, 0.80, 0.18], 0.036, chromeMat));
  frontSteer.add(makeTube([0, 0.53, 0.11], [0, 0.63, 0.14], 0.058, frameMat));
  frontSteer.add(makeTube([-0.045, 0.79, 0.18], [0.045, 0.79, 0.18], 0.048, accentMat));

  const lampBody = new THREE.Mesh(lathe([[0.076, -0.07], [0.086, -0.042], [0.074, 0.032], [0.048, 0.068], [0, 0.078]], 16), accentMat);
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 0.66, 0.05);
  frontSteer.add(lampBody);
  const lampLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 14, 8),
    studioMat(0xfff8b5, { roughness: 0.18, emissive: 0xffea80, emissiveIntensity: 0.58 }),
  );
  lampLens.scale.z = 0.56;
  lampLens.position.set(0, 0.66, -0.02);
  frontSteer.add(lampLens);
  frontSteer.add(new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.009, 6, 16).translate(0, 0.66, -0.022), chromeMat));
  frontSteer.add(makeTube([0.19, 0.83, 0.34], [0.24, 0.99, 0.16], 0.012, chromeMat, 6));
  const pinwheel = new THREE.Group();
  pinwheel.position.set(0.24, 0.99, 0.16);
  const pinCols = [0xff4d6d, 0xffd166, 0x2ec485, 0x38b6ff];
  const paper = studioMat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, roughness: .5 });
  pinCols.forEach((col, i) => {
    const blade = new THREE.Mesh(pinwheelBlade(col), paper);
    blade.rotation.z = i * Math.PI / 2;
    pinwheel.add(blade);
  });
  pinwheel.add(new THREE.Mesh(tinted(new THREE.SphereGeometry(.035, 12, 8), 0xfff8da), trimMat));
  frontSteer.add(batchParts(pinwheel));

  const streamers = [];
  const ribbonCols = [0xff595e, 0xffd166, 0x38b6ff];
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.394, 0.84, 0.38);
    ribbonCols.forEach((col, i) => {
      const rib = new THREE.Mesh(tinted(new THREE.BoxGeometry(0.024, 0.012, 0.24 + i * 0.04), col), trimMat);
      rib.position.set(0, (i - 1) * 0.022, 0.12 + i * 0.02);
      rib.rotation.x = (1 - i) * 0.12;
      pivot.add(rib);
    });
    frontSteer.add(batchParts(pivot));
    streamers.push({ mesh: pivot, side });
  });

  const fender = new THREE.Mesh(lathe([
    [0.46, -0.108], [0.5, -0.086], [0.515, 0], [0.5, 0.086], [0.46, 0.108],
    [0.46, 0.096], [0.486, 0.078], [0.502, 0], [0.486, -0.078], [0.46, -0.096], [0.46, -0.108],
  ], 18, 0.4, 1.94).rotateZ(Math.PI / 2), accentMat);
  fender.position.set(0, 0.48, 0.72);
  root.add(fender);

  fitTouringKit(root, bikeCfg, trimMat, chromeMat);

  root.add(makeTube([0, 0.52, 0.06], [0, 1.00, -0.62], 0.044, frameMat));
  root.add(makeTube([0, 0.96, 0.24], [0, 1.08, -0.62], 0.038, frameMat));
  root.add(makeTube([0, 0.50, 0.06], [0, 1.08, 0.28], 0.042, frameMat));
  for (const side of [-1, 1]) {
    const x = side * 0.12;
    root.add(bentTube([[x, 0.48, 0.72], [x, 0.49, 0.32], [x * 0.8, 0.5, 0.20], [0, 0.50, 0.06]], 0.027, frameMat));
    root.add(bentTube([[x, 0.48, 0.72], [x, 0.81, 0.4], [x * 0.78, 0.9, 0.31], [0, 0.96, 0.24]], 0.026, accentMat));
    root.add(makeTube([x, 0.48, 0.72], [x * 0.86, 0.68, 1.16], 0.009, chromeMat, 6));
  }
  root.add(makeTube([0, 0.98, 0.24], [0, 1.1, 0.285], 0.046, chromeMat));
  root.add(makeTube([0, 0.95, 0.23], [0, 0.993, 0.245], 0.056, accentMat));
  const saddleGeo = new THREE.SphereGeometry(1, 20, 10);
  const vertices = saddleGeo.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const z = vertices.getZ(i);
    const width = 0.081 + 0.046 * Math.tanh((z + 0.05) * 3);
    vertices.setXYZ(i, vertices.getX(i) * width, vertices.getY(i) * 0.045 + 0.016 * z * z, z * 0.18);
  }
  saddleGeo.computeVertexNormals();
  const saddle = new THREE.Mesh(saddleGeo, cushion(0x3a3f52));
  saddle.position.set(0, 1.12, 0.28);
  saddle.castShadow = true;
  root.add(saddle);

  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, 0.50, 0.06);
  root.add(crankGroup);
  const chainMat = alloy(0x565e70);
  root.add(makeTube([0.13, 0.48, 0.72], [0.155, 0.48, 0.72], 0.067, chainMat));
  crankGroup.add(makeTube([-0.115, 0, 0], [0.165, 0, 0], 0.043, chromeMat));
  crankGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.017, 6, 24)
    .rotateY(Math.PI / 2).translate(0.145, 0, 0), chromeMat));
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * Math.PI / 2;
    crankGroup.add(makeTube([0.145, 0, 0], [0.145, 0.12 * Math.cos(a), 0.12 * Math.sin(a)], 0.012, chromeMat, 6));
  }
  const pedalMat = studioMat(0x2b2f3a, { roughness: 0.76 });
  const pedals = [];
  for (const side of [-1, 1]) {
    root.add(makeTube([0.145, 0.5 + side * 0.137, 0.06], [0.145, 0.48 + side * 0.067, 0.72], 0.009, chainMat, 6));
    const y = -side * 0.16;
    const armX = side < 0 ? -0.11 : 0.17;
    crankGroup.add(makeTube([armX, 0, 0], [armX, y, 0], 0.019, chromeMat));
    crankGroup.add(makeTube([armX, y, 0], [side * 0.2, y, 0], 0.015, chromeMat));
    const pedal = new THREE.Group();
    pedal.position.set(side * 0.2, y, 0);
    pedal.add(new THREE.Mesh(rounded(0.14, 0.04, 0.11, 0.012), pedalMat));
    crankGroup.add(pedal);
    pedals.push(pedal);
  }
  batchParts(crankGroup);
  batchParts(frontSteer);
  batchParts(root);

  return {
    root,
    type: 'bike',
    grips,
    pedals,
    wheels: [rearWheel, frontWheel],
    crankGroup,
    frontSteer,
    pinwheel,
    streamers,
    propellers: [],
    thrusters: [],
    hoverHeight: 0,
    hoverAmp: 0,
    riderMount: { pos: [0, 1.15, 0.26], stance: 'sit', rotY: 0 },
  };
}

function buildSkateboard(bikeCfg) {
  const root = new THREE.Group();
  const deckMat = paint(bikeCfg.frame);
  const accentMat = paint(bikeCfg.accent, 0.18);
  const gripMat = cushion(0x232836);
  const metalMat = alloy(0xdce4f0);
  const wheelMat = studioMat(bikeCfg.rim, { emissive: bikeCfg.rim, emissiveIntensity: 0.22, roughness: 0.22 });

  // Central board deck
  const deck = new THREE.Mesh(rounded(0.56, 0.065, 1.32, 0.028), deckMat);
  deck.position.set(0, 0.24, 0);
  deck.castShadow = true;
  root.add(deck);

  // Top grip tape + colorful racing stripe
  const grip = new THREE.Mesh(rounded(0.48, 0.016, 1.24, 0.007), gripMat);
  grip.position.set(0, 0.278, 0);
  root.add(grip);
  const stripe = new THREE.Mesh(rounded(0.14, 0.019, 1.26, 0.008), accentMat);
  stripe.position.set(0, 0.281, 0);
  root.add(stripe);

  // Curved nose & tail kicktails
  [-1, 1].forEach((dir) => {
    const kick = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.062, 16), deckMat);
    kick.scale.set(1.0, 1.0, 0.72);
    kick.position.set(0, 0.285, dir * 0.76);
    kick.rotation.x = -dir * 0.26;
    kick.castShadow = true;
    root.add(kick);
  });

  // Side neon edge trim rails
  [-0.29, 0.29].forEach((sx) => {
    const rail = new THREE.Mesh(rounded(0.032, 0.055, 1.28, 0.014), accentMat);
    rail.position.set(sx, 0.24, 0);
    root.add(rail);
  });

  // Trucks & 4 chunky glowing urethane skate wheels
  const wheels = [];
  const urethane = lathe([
    [0.045, -0.04], [0.068, -0.055], [0.108, -0.055], [0.125, -0.037],
    [0.125, 0.037], [0.108, 0.055], [0.068, 0.055], [0.045, 0.04],
  ], 20).rotateZ(Math.PI / 2);
  const bearing = lathe([
    [0, -0.06], [0.025, -0.06], [0.036, -0.044], [0.052, -0.044],
    [0.052, 0.044], [0.036, 0.044], [0.025, 0.06], [0, 0.06],
  ], 10).rotateZ(Math.PI / 2);
  [-0.50, 0.50].forEach((tz) => {
    const truckBase = new THREE.Mesh(rounded(0.18, 0.06, 0.16, 0.022), metalMat);
    truckBase.position.set(0, 0.18, tz);
    root.add(truckBase);

    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.62, 8), metalMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.125, tz);
    root.add(axle);

    [-0.30, 0.30].forEach((wx) => {
      const wGroup = new THREE.Group();
      wGroup.position.set(wx, 0.125, tz);
      const wheel = new THREE.Mesh(urethane, wheelMat);
      wheel.castShadow = true;
      wGroup.add(wheel, new THREE.Mesh(bearing, metalMat));
      root.add(wGroup);
      wheels.push(wGroup);
    });
  });

  batchParts(root);
  return {
    root,
    type: 'skateboard',
    wheels,
    crankGroup: null,
    frontSteer: null,
    pinwheel: null,
    streamers: [],
    propellers: [],
    thrusters: [],
    hoverHeight: 0,
    hoverAmp: 0,
    riderMount: { pos: [0, 0.78, 0.02], stance: 'skate', rotY: 0.36 },
  };
}

function buildHoverboard(bikeCfg) {
  const root = new THREE.Group();
  const hullMat = studioMat(bikeCfg.frame, { roughness: 0.22, metalness: 0.25 });
  const accentMat = paint(bikeCfg.accent, 0.35);
  const glowMat = new THREE.MeshBasicMaterial({ color: bikeCfg.rim });
  const darkMat = alloy(0x23293e);
  const padMat = cushion(0x23293e);

  // Sculpted futuristic board body
  const deck = new THREE.Mesh(rounded(0.64, 0.11, 1.56, 0.05), hullMat);
  deck.position.set(0, 0.12, 0);
  deck.castShadow = true;
  root.add(deck);

  // Tapered nose & tail caps
  [-1, 1].forEach((dir) => {
    const cap = new THREE.Mesh(lathe([[0.315, -0.21], [0.305, -0.12], [0.19, 0.09], [0.07, 0.19], [0, 0.21]], 12), hullMat);
    cap.scale.set(1.0, 1.0, 0.19);
    cap.rotation.x = dir * (Math.PI / 2);
    cap.position.set(0, 0.12, dir * 0.96);
    root.add(cap);
  });

  // Top footpads + glowing center energy channel
  const channel = new THREE.Mesh(rounded(0.14, 0.022, 1.48, 0.01), glowMat);
  channel.position.set(0, 0.18, 0);
  root.add(channel);

  [-0.36, 0.36].forEach((fz) => {
    const pad = new THREE.Mesh(rounded(0.46, 0.025, 0.36, 0.012), padMat);
    pad.position.set(0, 0.18, fz);
    root.add(pad);
  });

  // Side aerodynamic fins
  [-1, 1].forEach((s) => {
    const fin = new THREE.Mesh(rounded(0.10, 0.07, 0.92, 0.034), accentMat);
    fin.position.set(s * 0.36, 0.11, 0.08);
    fin.rotation.z = s * 0.25;
    root.add(fin);
  });

  // Anti-gravity repulsor pads underneath with spinning plasma rings
  const propellers = [];
  const rotor = mergeGeometries([0, 1, 2].map((i) => new THREE.TorusGeometry(0.24, 0.028, 6, 8, 1.82)
    .rotateZ(i * 2 * Math.PI / 3)));
  [-0.46, 0.46].forEach((pz) => {
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.06, 16), darkMat);
    emitter.position.set(0, 0.04, pz);
    root.add(emitter);

    const ring = new THREE.Group();
    ring.add(new THREE.Mesh(rotor, glowMat));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, -0.02, pz);
    root.add(ring);
    propellers.push({ mesh: ring, axis: 'z', speed: 8 });
  });

  // Twin rear plasma thrusters
  const thrusters = [];
  [-0.18, 0.18].forEach((tx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.095, 0.15, 14), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(tx, 0.11, 0.84);
    root.add(nozzle);
    addOutlet(root, [tx, 0.11, 0.94], 0.075, hullMat);

    const flame = makeThrusterCone(bikeCfg.rim, 0xffffff, 0.075, 0.52);
    flame.position.set(tx, 0.11, 0.94);
    root.add(flame);
    thrusters.push(flame);
  });

  batchParts(root);
  return {
    root,
    type: 'hoverboard',
    wheels: [],
    crankGroup: null,
    frontSteer: null,
    pinwheel: null,
    streamers: [],
    propellers,
    thrusters,
    hoverHeight: 0.30,
    hoverAmp: 0.06,
    riderMount: { pos: [0, 0.70, 0.02], stance: 'skate', rotY: 0.34 },
  };
}

function buildMoto(bikeCfg) {
  const root = new THREE.Group();
  const bodyMat = studioMat(bikeCfg.frame, { roughness: 0.22, metalness: 0.2 });
  const accentMat = paint(bikeCfg.accent, 0.2);
  const darkMat = studioMat(0x232836);
  const chromeMat = alloy();

  // Wide racing wheels
  const rearWheel = makeWheel(bikeCfg.rim, 0.44, 0.145, true);
  rearWheel.position.set(0, 0.44, 0.78);
  root.add(rearWheel);

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, 0.44, -0.82);
  root.add(frontSteer);

  const frontWheel = makeWheel(bikeCfg.rim, 0.44, 0.13, true);
  frontSteer.add(frontWheel);

  // Heavy front forks
  for (const s of [-1, 1]) {
    const x = s * 0.174;
    frontSteer.add(makeTube([x, 0, 0], [x, 0.64, 0.18], 0.04, chromeMat));
    frontSteer.add(makeTube([x, 0, 0], [x, 0.21, 0.06], 0.051, bodyMat));
    root.add(makeTube([x, 0.44, 0.78], [s * 0.19, 0.46, 0.17], 0.048, darkMat));
    root.add(makeTube([x, 0.44, 0.78], [s * 0.18, 0.8, 0.38], 0.025, chromeMat));
  }
  // Clip-on racing handlebars
  frontSteer.add(makeTube([-0.42, 0.68, 0.24], [0.42, 0.68, 0.24], 0.032, darkMat));
  frontSteer.add(makeTube([-0.44, 0.68, 0.24], [-0.30, 0.68, 0.24], 0.045, accentMat));
  frontSteer.add(makeTube([0.30, 0.68, 0.24], [0.44, 0.68, 0.24], 0.045, accentMat));

  // Aerodynamic front nose cowl + tinted windshield + twin LED headlights
  const cowl = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), bodyMat);
  cowl.scale.set(0.92, 0.61, 1.35);
  cowl.position.set(0, 0.645, 0.04);
  cowl.castShadow = true;
  frontSteer.add(cowl);

  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    studioMat(0x5ef2ff, { transparent: true, opacity: 0.62, roughness: 0.13, depthWrite: false }),
  );
  shield.scale.set(0.95, 0.95, 1.1);
  shield.position.set(0, 0.72, 0.08);
  shield.rotation.x = 0.55;
  frontSteer.add(shield);

  const ledMat = studioMat(0xfff8c4, { emissive: 0xfff8c4, emissiveIntensity: 0.6, roughness: 0.16 });
  [-0.11, 0.11].forEach((hx) => {
    const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8), ledMat);
    headlight.scale.set(1.4, 0.68, 0.84);
    headlight.position.set(hx, 0.63, -0.34);
    headlight.rotation.y = -hx * 3.5;
    headlight.rotation.z = hx * 2;
    frontSteer.add(headlight);
  });
  batchParts(frontSteer);

  // Main chassis tank & engine core
  const engine = new THREE.Mesh(rounded(0.42, 0.36, 0.78, 0.07), darkMat);
  engine.position.set(0, 0.52, 0.02);
  engine.castShadow = true;
  root.add(engine);

  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), bodyMat);
  tank.scale.set(0.95, 0.78, 1.55);
  tank.position.set(0, 0.86, -0.18);
  tank.castShadow = true;
  root.add(tank);

  // Racing lightning stripe on sides
  [-1, 1].forEach((s) => {
    const sideFairing = new THREE.Mesh(rounded(0.08, 0.24, 0.88, 0.039), accentMat);
    sideFairing.position.set(s * 0.26, 0.66, -0.05);
    sideFairing.rotation.x = 0.16;
    root.add(sideFairing);
  });

  // Sporty racing seat & tail fin
  const seat = new THREE.Mesh(rounded(0.34, 0.12, 0.58, 0.056), cushion(0x232836));
  seat.position.set(0, 0.92, 0.38);
  root.add(seat);

  const tailCowl = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.54, 8), bodyMat);
  tailCowl.rotation.x = Math.PI / 2 - 0.24;
  tailCowl.scale.set(1.0, 1.0, 0.62);
  tailCowl.position.set(0, 0.98, 0.84);
  root.add(tailCowl);

  // Dual chrome exhaust pipes + turbo flames
  const thrusters = [];
  [-0.22, 0.22].forEach((ex) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.58, 14), chromeMat);
    pipe.rotation.x = Math.PI / 2 - 0.16;
    pipe.position.set(ex, 0.55, 0.84);
    root.add(pipe);
    root.add(makeTube([ex, 0.51, 0.56], [ex * 0.85, 0.42, 0.28], 0.044, chromeMat));
    addOutlet(root, [ex, 0.6, 1.16], 0.075, darkMat);

    const flame = makeThrusterCone(0x38b6ff, 0xfff3b0, 0.075, 0.56);
    flame.position.set(ex, 0.60, 1.16);
    root.add(flame);
    thrusters.push(flame);
  });

  batchParts(root);
  return {
    root,
    type: 'moto',
    wheels: [rearWheel, frontWheel],
    crankGroup: null,
    frontSteer,
    pinwheel: null,
    streamers: [],
    propellers: [],
    thrusters,
    hoverHeight: 0,
    hoverAmp: 0,
    riderMount: { pos: [0, 1.00, 0.32], stance: 'moto', rotY: 0 },
  };
}

function buildGlider(bikeCfg) {
  const root = new THREE.Group();
  const bodyMat = paint(bikeCfg.frame);
  const accentMat = paint(bikeCfg.accent, 0.16);
  const rimMat = paint(bikeCfg.rim);
  const darkMat = studioMat(0x283044);

  // Cute stylized plane fuselage
  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.15, 10, 18), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.scale.set(1.05, 1.0, 0.92);
  fuselage.position.set(0, 0.42, 0.05);
  fuselage.castShadow = true;
  root.add(fuselage);

  // Tapered tail cone
  const tailCone = new THREE.Mesh(lathe([[0.32, -0.41], [0.27, -0.21], [0.115, 0.28], [0.095, 0.36], [0, 0.36]], 16), bodyMat);
  tailCone.rotation.x = Math.PI / 2;
  tailCone.position.set(0, 0.44, 1.05);
  root.add(tailCone);

  // Open cockpit rim + clear windscreen
  const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.055, 8, 20), accentMat);
  cockpitRim.rotation.x = Math.PI / 2;
  cockpitRim.position.set(0, 0.72, 0.18);
  root.add(cockpitRim);

  const windscreen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.30, 0.32, 0.24, 16, 1, true, -Math.PI * 0.4, Math.PI * 0.8),
    studioMat(0xbef0ff, { transparent: true, opacity: 0.58, side: THREE.DoubleSide, roughness: 0.14, depthWrite: false, forceSinglePass: true }),
  );
  windscreen.position.set(0, 0.84, -0.06);
  windscreen.rotation.y = Math.PI;
  root.add(windscreen);

  // Wide swept main wings with colorful tip stripes
  const wing = new THREE.Mesh(rounded(2.35, 0.09, 0.58, 0.045), bodyMat);
  wing.position.set(0, 0.44, -0.15);
  wing.castShadow = true;
  root.add(wing);

  [-1, 1].forEach((s) => {
    const tip = new THREE.Mesh(rounded(0.34, 0.10, 0.54, 0.05), accentMat);
    tip.position.set(s * 1.15, 0.45, -0.14);
    root.add(tip);

    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 6, 10), rimMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(s * 1.32, 0.45, -0.14);
    root.add(pod);
  });

  // Tail fin & horizontal stabilizers
  const vFin = new THREE.Mesh(rounded(0.08, 0.52, 0.44, 0.039), rimMat);
  vFin.position.set(0, 0.76, 1.18);
  vFin.rotation.x = -0.28;
  root.add(vFin);

  const hStab = new THREE.Mesh(rounded(1.02, 0.07, 0.30, 0.034), accentMat);
  hStab.position.set(0, 0.52, 1.18);
  root.add(hStab);

  // Nose spinner & spinning front propeller
  const noseSpinner = new THREE.Mesh(lathe([[0.18, -0.14], [0.16, -0.04], [0.095, 0.095], [0.05, 0.13], [0, 0.14]], 16), rimMat);
  noseSpinner.rotation.x = -Math.PI / 2;
  noseSpinner.position.set(0, 0.42, -0.98);
  root.add(noseSpinner);

  const propGroup = new THREE.Group();
  propGroup.position.set(0, 0.42, -0.94);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(rounded(0.09, 0.52, 0.025, 0.012), darkMat);
    const a = (i / 3) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0);
    blade.rotation.z = a + Math.PI / 2;
    blade.rotateY(0.28);
    propGroup.add(blade);
  }
  root.add(batchParts(propGroup));
  addOutlet(root, [0, 0.44, 1.44], 0.11, darkMat);

  const thrusters = [];
  const rearFlame = makeThrusterCone(0x72efdd, 0xfff3b0, 0.11, 0.6);
  rearFlame.position.set(0, 0.44, 1.44);
  root.add(rearFlame);
  thrusters.push(rearFlame);

  batchParts(root);
  return {
    root,
    type: 'glider',
    wheels: [],
    crankGroup: null,
    frontSteer: null,
    pinwheel: null,
    streamers: [],
    propellers: [{ mesh: propGroup, axis: 'z', speed: 24 }],
    thrusters,
    hoverHeight: 0.44,
    hoverAmp: 0.08,
    riderMount: { pos: [0, 0.74, 0.18], stance: 'cockpit', rotY: 0 },
  };
}

function buildStarJet(bikeCfg) {
  const root = new THREE.Group();
  const hullMat = studioMat(bikeCfg.frame, { roughness: 0.18, metalness: 0.3 });
  const accentMat = paint(bikeCfg.accent, 0.42);
  const rimMat = paint(bikeCfg.rim, 0.25);
  const darkMat = alloy(0x1f2538);

  // Sleek tapered starfighter nose
  const nose = new THREE.Mesh(lathe([[0, -0.66], [0.26, -0.66], [0.36, -0.49], [0.26, -0.03], [0.06, 0.59], [0, 0.66]], 12), hullMat);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1.15, 1.0, 0.72);
  nose.position.set(0, 0.42, -0.78);
  nose.castShadow = true;
  root.add(nose);

  // Center fuselage
  const body = new THREE.Mesh(rounded(0.76, 0.38, 1.15, 0.105), hullMat);
  body.position.set(0, 0.42, 0.22);
  body.castShadow = true;
  root.add(body);

  // Energy windscreen canopy in front of open cockpit
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    studioMat(0x5ef2ff, { transparent: true, opacity: 0.56, roughness: 0.14, depthWrite: false, emissive: 0x38b6ff, emissiveIntensity: 0.3 }),
  );
  canopy.scale.set(0.96, 0.82, 1.25);
  canopy.position.set(0, 0.58, -0.26);
  canopy.rotation.x = 0.28;
  root.add(canopy);

  // Swept delta wings + glowing leading edge strips
  [-1, 1].forEach((s) => {
    const wing = new THREE.Mesh(rounded(0.95, 0.08, 0.76, 0.039), hullMat);
    wing.position.set(s * 0.72, 0.36, 0.22);
    wing.rotation.y = -s * 0.38;
    wing.rotation.z = -s * 0.08;
    wing.castShadow = true;
    root.add(wing);

    const edge = new THREE.Mesh(rounded(0.93, 0.045, 0.09, 0.022), accentMat);
    edge.position.copy(wing.position);
    edge.quaternion.copy(wing.quaternion);
    edge.translateZ(-0.37);
    root.add(edge);

    // Twin canted vertical tail fins
    const fin = new THREE.Mesh(rounded(0.07, 0.48, 0.54, 0.034), rimMat);
    fin.position.set(s * 0.56, 0.61, 0.62);
    fin.rotation.z = -s * 0.28;
    fin.rotation.x = -0.25;
    root.add(fin);
  });

  // Dual large rear ion-engine nacelles + glowing plasma jets
  const thrusters = [];
  [-0.26, 0.26].forEach((tx) => {
    const nacelle = new THREE.Mesh(lathe([
      [0, -0.31], [0.14, -0.31], [0.19, -0.24], [0.19, 0.06],
      [0.173, 0.11], [0.173, 0.25], [0.15, 0.31], [0.115, 0.31], [0.10, 0.19], [0, 0.19],
    ], 18), darkMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(tx, 0.42, 0.84);
    root.add(nacelle);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 8, 18), accentMat);
    ring.position.set(tx, 0.42, 1.14);
    root.add(ring);

    const flame = makeThrusterCone(bikeCfg.accent, 0xffffff, 0.14, 0.82);
    flame.position.set(tx, 0.42, 1.15);
    root.add(flame);
    thrusters.push(flame);
  });

  batchParts(root);
  return {
    root,
    type: 'jet',
    wheels: [],
    crankGroup: null,
    frontSteer: null,
    pinwheel: null,
    streamers: [],
    propellers: [],
    thrusters,
    hoverHeight: 0.48,
    hoverAmp: 0.08,
    riderMount: { pos: [0, 0.68, 0.18], stance: 'cockpit', rotY: 0 },
  };
}

function buildUFO(bikeCfg) {
  const root = new THREE.Group();
  const hullMat = studioMat(bikeCfg.frame, { roughness: 0.16, metalness: 0.32 });
  const rimMat = studioMat(0xe8f4ff, { roughness: 0.18, metalness: 0.35 });
  const accentMat = paint(bikeCfg.accent, 0.38);

  // Main saucer disc
  const saucer = new THREE.Mesh(lathe([
    [0.96, -0.12], [1.05, -0.115], [1.06, -0.08], [1.03, -0.048],
    [0.82, 0.078], [0.68, 0.12], [0, 0.12],
  ], 32), hullMat);
  saucer.position.set(0, 0.46, 0);
  saucer.castShadow = true;
  root.add(saucer);

  const lowerSaucer = new THREE.Mesh(lathe([
    [0, -0.1], [0.56, -0.1], [0.76, -0.046], [1.023, 0.052], [1.04, 0.1],
  ], 32), rimMat);
  lowerSaucer.position.set(0, 0.25, 0);
  root.add(lowerSaucer);

  // Rotating perimeter light ring (8 colorful alien lights!)
  const lightRing = new THREE.Group();
  lightRing.position.set(0, 0.38, 0);
  const cols = [0xff595e, 0xffd166, 0x2ec46a, 0x5ef2ff, 0xc77dff, 0xff85b3, 0xffbe0b, 0x4cc9f0];
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (let i = 0; i < cols.length; i++) {
    const a = (i / cols.length) * Math.PI * 2;
    const bulb = new THREE.Mesh(tinted(new THREE.SphereGeometry(0.085, 10, 8), cols[i]), lightMat);
    bulb.position.set(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02);
    lightRing.add(bulb);
  }
  root.add(batchParts(lightRing));

  // Open cockpit collar + translucent glass rim around the rider
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.065, 10, 24), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.58, 0);
  root.add(collar);

  const bubbleRim = new THREE.Mesh(
    new THREE.SphereGeometry(0.54, 18, 12, 0, Math.PI * 2, 0.38, Math.PI * 0.32),
    studioMat(0xbef0ff, { transparent: true, opacity: 0.42, side: THREE.DoubleSide, roughness: 0.14, depthWrite: false, forceSinglePass: true }),
  );
  bubbleRim.position.set(0, 0.55, 0);
  root.add(bubbleRim);

  // Bottom glowing anti-gravity beam ring
  const beamRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.045, 8, 22),
    new THREE.MeshBasicMaterial({ color: 0x5ef2ff, transparent: true, opacity: 0.85 }),
  );
  beamRing.rotation.x = Math.PI / 2;
  beamRing.position.set(0, 0.12, 0);
  root.add(beamRing);

  const beamCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.58, 0.48, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x5ef2ff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  beamCone.position.set(0, -0.06, 0);
  root.add(beamCone);

  const thrusters = [];
  const rearGlow = makeThrusterCone(0x5ef2ff, 0xffffff, 0.12, 0.6);
  rearGlow.position.set(0, 0.38, 1.05);
  root.add(rearGlow);
  thrusters.push(rearGlow);

  batchParts(root);
  return {
    root,
    type: 'ufo',
    wheels: [],
    crankGroup: null,
    frontSteer: null,
    pinwheel: null,
    streamers: [],
    propellers: [{ mesh: lightRing, axis: 'y', speed: 2.8 }],
    thrusters,
    hoverHeight: 0.42,
    hoverAmp: 0.09,
    riderMount: { pos: [0, 0.62, 0.04], stance: 'cockpit', rotY: 0 },
  };
}

/**
 * 多元 3D 载具工坊：支持单车、滑板、悬浮滑板、涡轮摩托、双翼滑翔机、星际飞梭、极光飞碟
 * 返回的 descriptor 包含节点、旋转部件、喷焰与骑手站/坐姿挂载信息。
 */
export function buildVehicle(bikeCfg) {
  const type = bikeCfg?.type || 'bike';
  switch (type) {
    case 'skateboard': return buildSkateboard(bikeCfg);
    case 'hoverboard': return buildHoverboard(bikeCfg);
    case 'moto': return buildMoto(bikeCfg);
    case 'glider': return buildGlider(bikeCfg);
    case 'jet': return buildStarJet(bikeCfg);
    case 'ufo': return buildUFO(bikeCfg);
    case 'bike':
    default:
      return buildBike(bikeCfg);
  }
}

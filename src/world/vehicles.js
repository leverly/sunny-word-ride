import * as THREE from 'three';
import { toonMat, glossMat } from './toon.js';

function makeWheel(rimColor, { radius = 0.42, tube = 0.095, spokes = 6 } = {}) {
  const wheel = new THREE.Group();

  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 14, 28),
    toonMat(0x2b2f3a),
  );
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.76, tube * 0.38, 10, 24),
    toonMat(rimColor, { emissive: rimColor, emissiveIntensity: 0.14 }),
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.19, radius * 0.19, tube * 1.5, 12),
    glossMat(0xffffff),
  );
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  const spokeMat = glossMat(0xfff5d6);
  for (let i = 0; i < spokes; i++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, radius * 1.48, 6),
      spokeMat,
    );
    spoke.rotation.x = (i * Math.PI) / (spokes / 2);
    wheel.add(spoke);
  }

  return wheel;
}

function makeTube(p1, p2, radius, mat) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat);
  mesh.position.copy(v1).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

function makeThrusterCone(outerColor, innerColor = 0xfff3b0, radius = 0.11, len = 0.56) {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(radius, len, 10),
    new THREE.MeshBasicMaterial({ color: outerColor, transparent: true, opacity: 0.85 }),
  );
  outer.rotation.x = Math.PI / 2;
  outer.position.z = len * 0.5;
  const inner = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.56, len * 0.65, 8),
    new THREE.MeshBasicMaterial({ color: innerColor }),
  );
  inner.rotation.x = Math.PI / 2;
  inner.position.z = len * 0.32;
  g.add(outer, inner);
  return g;
}

function buildBike(bikeCfg) {
  const root = new THREE.Group();
  const frameMat = toonMat(bikeCfg.frame);
  const accentMat = toonMat(bikeCfg.accent);
  const chromeMat = glossMat(0xeef2f7, { metalness: 0.4, roughness: 0.2 });

  const rearWheel = makeWheel(bikeCfg.rim);
  rearWheel.position.set(0, 0.48, 0.72);
  root.add(rearWheel);

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, 0.48, -0.78);
  root.add(frontSteer);

  const frontWheel = makeWheel(bikeCfg.rim);
  frontSteer.add(frontWheel);

  frontSteer.add(makeTube([-0.08, 0, 0], [-0.04, 0.56, 0.12], 0.032, frameMat));
  frontSteer.add(makeTube([0.08, 0, 0], [0.04, 0.56, 0.12], 0.032, frameMat));
  frontSteer.add(makeTube([0, 0.52, 0.11], [0, 0.80, 0.17], 0.036, chromeMat));
  frontSteer.add(makeTube([-0.38, 0.80, 0.22], [0.38, 0.80, 0.22], 0.028, chromeMat));
  frontSteer.add(makeTube([-0.40, 0.80, 0.22], [-0.27, 0.80, 0.22], 0.042, accentMat));
  frontSteer.add(makeTube([0.27, 0.80, 0.22], [0.40, 0.80, 0.22], 0.042, accentMat));

  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.14, 12), accentMat);
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 0.66, 0.05);
  frontSteer.add(lampBody);
  const lampLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff8b5 }),
  );
  lampLens.position.set(0, 0.66, -0.02);
  frontSteer.add(lampLens);

  const pinStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.20, 6), chromeMat);
  pinStem.position.set(0.24, 0.88, 0.18);
  frontSteer.add(pinStem);
  const pinwheel = new THREE.Group();
  pinwheel.position.set(0.24, 0.99, 0.16);
  const pinCols = [0xff595e, 0xffd166, 0x2ec46a, 0x38b6ff];
  pinCols.forEach((col, i) => {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.016), toonMat(col, { emissive: col, emissiveIntensity: 0.15 }));
    const a = (i * Math.PI) / 2;
    blade.position.set(Math.cos(a) * 0.065, Math.sin(a) * 0.065, 0);
    blade.rotation.z = a + 0.35;
    pinwheel.add(blade);
  });
  pinwheel.add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), toonMat(0xffffff)));
  frontSteer.add(pinwheel);

  const streamers = [];
  const ribbonCols = [0xff595e, 0xffd166, 0x38b6ff];
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.41, 0.80, 0.22);
    ribbonCols.forEach((col, i) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.24 + i * 0.04), toonMat(col));
      rib.position.set(0, (i - 1) * 0.026, 0.12 + i * 0.02);
      pivot.add(rib);
    });
    frontSteer.add(pivot);
    streamers.push({ mesh: pivot, side });
  });

  const fender = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.045, 8, 18, Math.PI * 0.65), accentMat);
  fender.rotation.y = Math.PI / 2;
  fender.rotation.z = Math.PI * 0.22;
  fender.position.set(0, 0.48, 0.72);
  root.add(fender);

  const tailLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff4d6d }),
  );
  tailLight.position.set(0, 0.78, 1.13);
  root.add(tailLight);

  root.add(makeTube([0, 0.52, 0.06], [0, 1.00, -0.62], 0.044, frameMat));
  root.add(makeTube([0, 0.96, 0.24], [0, 1.08, -0.62], 0.038, frameMat));
  root.add(makeTube([0, 0.50, 0.06], [0, 1.08, 0.28], 0.042, frameMat));
  root.add(makeTube([-0.08, 0.48, 0.72], [0, 0.50, 0.06], 0.028, frameMat));
  root.add(makeTube([0.08, 0.48, 0.72], [0, 0.50, 0.06], 0.028, frameMat));
  root.add(makeTube([-0.08, 0.48, 0.72], [0, 0.96, 0.24], 0.026, accentMat));
  root.add(makeTube([0.08, 0.48, 0.72], [0, 0.96, 0.24], 0.026, accentMat));

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.36), toonMat(0x3a3f52));
  saddle.position.set(0, 1.12, 0.28);
  root.add(saddle);

  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, 0.50, 0.06);
  root.add(crankGroup);
  const crankRing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 14), chromeMat);
  crankRing.rotation.z = Math.PI / 2;
  crankGroup.add(crankRing);
  const pedalMat = toonMat(0x2b2f3a);
  const pedalL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.11), pedalMat);
  pedalL.position.set(-0.20, 0.16, 0);
  const pedalR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.11), pedalMat);
  pedalR.position.set(0.20, -0.16, 0);
  crankGroup.add(pedalL, pedalR);

  return {
    root,
    type: 'bike',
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
  const deckMat = toonMat(bikeCfg.frame);
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.18 });
  const gripMat = toonMat(0x232836);
  const metalMat = glossMat(0xdce4f0, { metalness: 0.55, roughness: 0.25 });
  const wheelMat = glossMat(bikeCfg.rim, { emissive: bikeCfg.rim, emissiveIntensity: 0.22, roughness: 0.22 });

  // Central board deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.065, 1.32), deckMat);
  deck.position.set(0, 0.24, 0);
  deck.castShadow = true;
  root.add(deck);

  // Top grip tape + colorful racing stripe
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.016, 1.24), gripMat);
  grip.position.set(0, 0.278, 0);
  root.add(grip);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.019, 1.26), accentMat);
  stripe.position.set(0, 0.281, 0);
  root.add(stripe);

  // Curved nose & tail kicktails
  [-1, 1].forEach((dir) => {
    const kick = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.062, 16), deckMat);
    kick.scale.set(1.0, 1.0, 0.72);
    kick.position.set(0, 0.285, dir * 0.76);
    kick.rotation.x = dir * 0.26;
    kick.castShadow = true;
    root.add(kick);
  });

  // Side neon edge trim rails
  [-0.29, 0.29].forEach((sx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 1.28), accentMat);
    rail.position.set(sx, 0.24, 0);
    root.add(rail);
  });

  // Trucks & 4 chunky glowing urethane skate wheels
  const wheels = [];
  [-0.50, 0.50].forEach((tz) => {
    const truckBase = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.16), metalMat);
    truckBase.position.set(0, 0.18, tz);
    root.add(truckBase);

    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.62, 8), metalMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.125, tz);
    root.add(axle);

    [-0.30, 0.30].forEach((wx) => {
      const wGroup = new THREE.Group();
      wGroup.position.set(wx, 0.125, tz);
      const wCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.11, 14), wheelMat);
      wCyl.rotation.z = Math.PI / 2;
      wCyl.castShadow = true;
      const wHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 8), toonMat(0xffffff));
      wHub.rotation.z = Math.PI / 2;
      wGroup.add(wCyl, wHub);
      root.add(wGroup);
      wheels.push(wGroup);
    });
  });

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
  const hullMat = glossMat(bikeCfg.frame, { roughness: 0.22, metalness: 0.25 });
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.35 });
  const glowMat = new THREE.MeshBasicMaterial({ color: bikeCfg.rim });
  const darkMat = toonMat(0x23293e);

  // Sculpted futuristic board body
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.11, 1.56), hullMat);
  deck.position.set(0, 0.12, 0);
  deck.castShadow = true;
  root.add(deck);

  // Tapered nose & tail caps
  [-1, 1].forEach((dir) => {
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.42, 6), hullMat);
    cap.scale.set(1.0, 1.0, 0.34);
    cap.rotation.x = dir * (Math.PI / 2);
    cap.position.set(0, 0.12, dir * 0.96);
    root.add(cap);
  });

  // Top footpads + glowing center energy channel
  const channel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 1.48), glowMat);
  channel.position.set(0, 0.18, 0);
  root.add(channel);

  [-0.36, 0.36].forEach((fz) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.36), darkMat);
    pad.position.set(0, 0.18, fz);
    root.add(pad);
  });

  // Side aerodynamic fins
  [-1, 1].forEach((s) => {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 0.92), accentMat);
    fin.position.set(s * 0.36, 0.11, 0.08);
    fin.rotation.z = s * 0.25;
    root.add(fin);
  });

  // Anti-gravity repulsor pads underneath with spinning plasma rings
  const propellers = [];
  [-0.46, 0.46].forEach((pz) => {
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.06, 16), darkMat);
    emitter.position.set(0, 0.04, pz);
    root.add(emitter);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.028, 8, 22),
      new THREE.MeshBasicMaterial({ color: bikeCfg.rim, transparent: true, opacity: 0.9 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, -0.02, pz);
    root.add(ring);
    propellers.push({ mesh: ring, axis: 'z', speed: 8 });
  });

  // Twin rear plasma thrusters
  const thrusters = [];
  [-0.18, 0.18].forEach((tx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.18, 10), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(tx, 0.11, 0.86);
    root.add(nozzle);

    const flame = makeThrusterCone(bikeCfg.rim, 0xffffff, 0.075, 0.52);
    flame.position.set(tx, 0.11, 0.94);
    root.add(flame);
    thrusters.push(flame);
  });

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
  const bodyMat = glossMat(bikeCfg.frame, { roughness: 0.22, metalness: 0.2 });
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.2 });
  const darkMat = toonMat(0x232836);
  const chromeMat = glossMat(0xeef2f7, { metalness: 0.55, roughness: 0.2 });

  // Wide racing wheels
  const rearWheel = makeWheel(bikeCfg.rim, { radius: 0.40, tube: 0.145, spokes: 5 });
  rearWheel.position.set(0, 0.44, 0.78);
  root.add(rearWheel);

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, 0.44, -0.82);
  root.add(frontSteer);

  const frontWheel = makeWheel(bikeCfg.rim, { radius: 0.38, tube: 0.13, spokes: 5 });
  frontSteer.add(frontWheel);

  // Heavy front forks
  [-0.14, 0.14].forEach((fx) => {
    frontSteer.add(makeTube([fx, 0, 0], [fx * 0.7, 0.64, 0.18], 0.044, chromeMat));
  });
  // Clip-on racing handlebars
  frontSteer.add(makeTube([-0.42, 0.68, 0.24], [0.42, 0.68, 0.24], 0.032, darkMat));
  frontSteer.add(makeTube([-0.44, 0.68, 0.24], [-0.30, 0.68, 0.24], 0.045, accentMat));
  frontSteer.add(makeTube([0.30, 0.68, 0.24], [0.44, 0.68, 0.24], 0.045, accentMat));

  // Aerodynamic front nose cowl + tinted windshield + twin LED headlights
  const cowl = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), bodyMat);
  cowl.scale.set(0.92, 0.85, 1.35);
  cowl.position.set(0, 0.56, 0.04);
  cowl.castShadow = true;
  frontSteer.add(cowl);

  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    glossMat(0x5ef2ff, { transparent: true, opacity: 0.62, roughness: 0.1 }),
  );
  shield.scale.set(0.95, 0.95, 1.1);
  shield.position.set(0, 0.72, 0.08);
  shield.rotation.x = 0.55;
  frontSteer.add(shield);

  [-0.11, 0.11].forEach((hx) => {
    const headlight = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff8c4 }),
    );
    headlight.position.set(hx, 0.56, -0.34);
    frontSteer.add(headlight);
  });

  // Main chassis tank & engine core
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.78), darkMat);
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
    const sideFairing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.88), accentMat);
    sideFairing.position.set(s * 0.26, 0.66, -0.05);
    sideFairing.rotation.x = 0.16;
    root.add(sideFairing);
  });

  // Sporty racing seat & tail fin
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.58), darkMat);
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
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.62, 10), chromeMat);
    pipe.rotation.x = Math.PI / 2 - 0.16;
    pipe.position.set(ex, 0.56, 0.86);
    root.add(pipe);

    const flame = makeThrusterCone(0x38b6ff, 0xfff3b0, 0.075, 0.56);
    flame.position.set(ex, 0.60, 1.16);
    root.add(flame);
    thrusters.push(flame);
  });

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
  const bodyMat = toonMat(bikeCfg.frame);
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.16 });
  const rimMat = toonMat(bikeCfg.rim);
  const darkMat = toonMat(0x283044);

  // Cute stylized plane fuselage
  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.15, 10, 18), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.scale.set(1.05, 1.0, 0.92);
  fuselage.position.set(0, 0.42, 0.05);
  fuselage.castShadow = true;
  root.add(fuselage);

  // Tapered tail cone
  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.82, 12), bodyMat);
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
    glossMat(0xbef0ff, { transparent: true, opacity: 0.58, side: THREE.DoubleSide }),
  );
  windscreen.position.set(0, 0.84, -0.06);
  windscreen.rotation.y = Math.PI;
  root.add(windscreen);

  // Wide swept main wings with colorful tip stripes
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.09, 0.58), bodyMat);
  wing.position.set(0, 0.44, -0.15);
  wing.castShadow = true;
  root.add(wing);

  [-1, 1].forEach((s) => {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.10, 0.54), accentMat);
    tip.position.set(s * 1.15, 0.45, -0.14);
    root.add(tip);

    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 6, 10), rimMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(s * 1.32, 0.45, -0.14);
    root.add(pod);
  });

  // Tail fin & horizontal stabilizers
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.44), rimMat);
  vFin.position.set(0, 0.76, 1.18);
  vFin.rotation.x = -0.28;
  root.add(vFin);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.07, 0.30), accentMat);
  hStab.position.set(0, 0.52, 1.18);
  root.add(hStab);

  // Nose spinner & spinning front propeller
  const noseSpinner = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 12), rimMat);
  noseSpinner.rotation.x = -Math.PI / 2;
  noseSpinner.position.set(0, 0.42, -0.98);
  root.add(noseSpinner);

  const propGroup = new THREE.Group();
  propGroup.position.set(0, 0.42, -0.94);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.52, 0.025), darkMat);
    const a = (i / 3) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0);
    blade.rotation.z = a + Math.PI / 2;
    propGroup.add(blade);
  }
  root.add(propGroup);

  const thrusters = [];
  const rearFlame = makeThrusterCone(0x72efdd, 0xfff3b0, 0.11, 0.6);
  rearFlame.position.set(0, 0.44, 1.44);
  root.add(rearFlame);
  thrusters.push(rearFlame);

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
  const hullMat = glossMat(bikeCfg.frame, { roughness: 0.18, metalness: 0.3 });
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.42 });
  const rimMat = toonMat(bikeCfg.rim, { emissive: bikeCfg.rim, emissiveIntensity: 0.25 });
  const darkMat = toonMat(0x1f2538);

  // Sleek tapered starfighter nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.32, 8), hullMat);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1.15, 1.0, 0.72);
  nose.position.set(0, 0.42, -0.78);
  nose.castShadow = true;
  root.add(nose);

  // Center fuselage
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.38, 1.15), hullMat);
  body.position.set(0, 0.42, 0.22);
  body.castShadow = true;
  root.add(body);

  // Energy windscreen canopy in front of open cockpit
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    glossMat(0x5ef2ff, { transparent: true, opacity: 0.56, emissive: 0x38b6ff, emissiveIntensity: 0.3 }),
  );
  canopy.scale.set(0.96, 0.82, 1.25);
  canopy.position.set(0, 0.58, -0.26);
  canopy.rotation.x = 0.28;
  root.add(canopy);

  // Swept delta wings + glowing leading edge strips
  [-1, 1].forEach((s) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.76), hullMat);
    wing.position.set(s * 0.72, 0.36, 0.22);
    wing.rotation.y = s * 0.38;
    wing.rotation.z = -s * 0.08;
    wing.castShadow = true;
    root.add(wing);

    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.045, 0.09), accentMat);
    edge.position.set(s * 0.74, 0.37, -0.14);
    edge.rotation.y = s * 0.38;
    edge.rotation.z = -s * 0.08;
    root.add(edge);

    // Twin canted vertical tail fins
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.48, 0.54), rimMat);
    fin.position.set(s * 0.56, 0.66, 0.62);
    fin.rotation.z = -s * 0.28;
    fin.rotation.x = -0.25;
    root.add(fin);
  });

  // Dual large rear ion-engine nacelles + glowing plasma jets
  const thrusters = [];
  [-0.26, 0.26].forEach((tx) => {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.62, 14), darkMat);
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
  const hullMat = glossMat(bikeCfg.frame, { roughness: 0.16, metalness: 0.32 });
  const rimMat = glossMat(0xe8f4ff, { roughness: 0.18, metalness: 0.35 });
  const accentMat = toonMat(bikeCfg.accent, { emissive: bikeCfg.accent, emissiveIntensity: 0.38 });

  // Main saucer disc
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 1.06, 0.24, 28), hullMat);
  saucer.position.set(0, 0.46, 0);
  saucer.castShadow = true;
  root.add(saucer);

  const lowerSaucer = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 0.56, 0.20, 28), rimMat);
  lowerSaucer.position.set(0, 0.25, 0);
  root.add(lowerSaucer);

  // Rotating perimeter light ring (8 colorful alien lights!)
  const lightRing = new THREE.Group();
  lightRing.position.set(0, 0.38, 0);
  const cols = [0xff595e, 0xffd166, 0x2ec46a, 0x5ef2ff, 0xc77dff, 0xff85b3, 0xffbe0b, 0x4cc9f0];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshBasicMaterial({ color: cols[i] }),
    );
    bulb.position.set(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02);
    lightRing.add(bulb);
  }
  root.add(lightRing);

  // Open cockpit collar + translucent glass rim around the rider
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.065, 10, 24), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.58, 0);
  root.add(collar);

  const bubbleRim = new THREE.Mesh(
    new THREE.SphereGeometry(0.54, 18, 12, 0, Math.PI * 2, 0.38, Math.PI * 0.32),
    glossMat(0xbef0ff, { transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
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

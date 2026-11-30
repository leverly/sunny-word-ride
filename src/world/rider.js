import * as THREE from 'three';
import { toonMat, glossMat, damp } from './toon.js';
import { getRiderCfg, getBikeCfg, getPetCfg } from '../data/customization.js';

function makeWheel(rimColor) {
  const wheel = new THREE.Group();

  // Tire
  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.095, 14, 28),
    toonMat(0x2b2f3a),
  );
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  // Colored inner rim
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.036, 10, 24),
    toonMat(rimColor),
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  // Hub
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.14, 12),
    glossMat(0xffffff),
  );
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  // 6 chunky visible spokes
  const spokeMat = glossMat(0xfff5d6);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.62, 6), spokeMat);
    spoke.rotation.x = (i * Math.PI) / 3;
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

function buildAnimalHead(riderCfg) {
  const head = new THREE.Group();
  const c = riderCfg.colors;

  // Main cute spherical head
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 16), toonMat(c.body));
  skull.scale.set(1.06, 0.96, 1.02);
  skull.castShadow = true;
  head.add(skull);

  // Snout / cheeks
  if (riderCfg.id === 'dino') {
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), toonMat(c.body));
    snout.position.set(0, -0.05, -0.25);
    snout.scale.set(1.1, 0.78, 1.1);
    head.add(snout);
    // Cute dino crest spikes on back of head
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.17, 8), toonMat(c.spike));
      spike.position.set(0, 0.22 - i * 0.14, 0.24 + i * 0.06);
      spike.rotation.x = 0.85 + i * 0.25;
      head.add(spike);
    }
  } else {
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), toonMat(0xffffff));
    muzzle.position.set(0, -0.06, -0.26);
    muzzle.scale.set(1.25, 0.85, 0.8);
    head.add(muzzle);
  }

  // Cute pink nose
  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.042, 10, 8),
    toonMat(riderCfg.id === 'panda' ? 0x262936 : 0xff7aa2),
  );
  nose.position.set(0, -0.02, riderCfg.id === 'dino' ? -0.41 : -0.34);
  head.add(nose);

  // Glossy eyes (visible in garage & showcase turns)
  const eyeMat = glossMat(0x1b1e2b, { roughness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-1, 1].forEach((side) => {
    if (riderCfg.id === 'panda') {
      const patch = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), toonMat(c.patch));
      patch.position.set(side * 0.13, 0.04, -0.25);
      patch.scale.set(1.0, 1.25, 0.5);
      head.add(patch);
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), eyeMat);
    eye.position.set(side * 0.125, 0.045, -0.285);
    head.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), glintMat);
    glint.position.set(side * 0.112, 0.06, -0.322);
    head.add(glint);

    // Rosy cheek blush
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), toonMat(0xff8fab));
    blush.position.set(side * 0.21, -0.05, -0.23);
    blush.scale.set(1.1, 0.65, 0.45);
    head.add(blush);
  });

  // Safety Helmet (half-dome + visor + cute stripe)
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.335, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    toonMat(c.helmet),
  );
  helmet.position.y = 0.04;
  helmet.castShadow = true;
  head.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.042, 8, 18, Math.PI * 0.72),
    glossMat(c.visor, { emissive: c.visor, emissiveIntensity: 0.18 }),
  );
  visor.position.set(0, 0.09, -0.05);
  visor.rotation.x = Math.PI / 2 + 0.18;
  visor.rotation.z = Math.PI * 0.64;
  head.add(visor);

  // Ears (animated!)
  const ears = [];
  if (riderCfg.id === 'bunny') {
    [-1, 1].forEach((side) => {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.15, 0.32, 0.05);
      const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 8, 12), toonMat(c.body));
      outer.position.y = 0.2;
      outer.castShadow = true;
      earPivot.add(outer);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.26, 6, 10), toonMat(c.innerEar));
      inner.position.set(0, 0.19, -0.035);
      earPivot.add(inner);
      earPivot.rotation.z = -side * 0.18;
      earPivot.rotation.x = 0.24;
      head.add(earPivot);
      ears.push(earPivot);
    });
  } else if (riderCfg.id === 'panda') {
    [-1, 1].forEach((side) => {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.24, 0.30, 0.04);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), toonMat(c.patch));
      ear.castShadow = true;
      earPivot.add(ear);
      head.add(earPivot);
      ears.push(earPivot);
    });
  }

  return { head, ears };
}

function buildPet(petCfg) {
  const root = new THREE.Group();
  const wings = [];

  if (petCfg.id === 'star') {
    // Glowing chunky 3D star buddy
    const shape = new THREE.Shape();
    const pts = 5;
    for (let i = 0; i < pts * 2; i++) {
      const r = i % 2 === 0 ? 0.28 : 0.13;
      const a = (i * Math.PI) / pts - Math.PI / 2;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 3 });
    geo.center();
    const starMesh = new THREE.Mesh(
      geo,
      toonMat(petCfg.color, { emissive: 0xffaa00, emissiveIntensity: 0.45 }),
    );
    root.add(starMesh);
    // Cute eyes on star
    const eyeMat = glossMat(0x222233);
    [-0.06, 0.06].forEach((x) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat);
      e.position.set(x, 0.02, -0.09);
      root.add(e);
    });
  } else if (petCfg.id === 'bee') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), toonMat(petCfg.color));
    body.scale.set(0.95, 0.9, 1.3);
    root.add(body);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.032, 8, 18), toonMat(petCfg.accent));
    stripe.position.z = 0.02;
    root.add(stripe);
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 10, 8),
        toonMat(0xe8f9ff, { transparent: true, opacity: 0.82 }),
      );
      wing.scale.set(1.2, 0.25, 0.8);
      wing.position.set(side * 0.18, 0.12, 0);
      root.add(wing);
      wings.push({ mesh: wing, side });
    });
  } else {
    // Mini cute flying dragon
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 14, 12),
      toonMat(petCfg.color, { emissive: petCfg.color, emissiveIntensity: 0.25 }),
    );
    body.scale.set(0.95, 0.9, 1.35);
    root.add(body);
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 8), toonMat(petCfg.accent));
    hornL.position.set(-0.08, 0.18, -0.08);
    const hornR = hornL.clone();
    hornR.position.x = 0.08;
    root.add(hornL, hornR);
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 4), toonMat(petCfg.accent));
      wing.rotation.z = side * Math.PI * 0.45;
      wing.position.set(side * 0.22, 0.08, 0.02);
      root.add(wing);
      wings.push({ mesh: wing, side });
    });
  }

  return { root, wings };
}

export class RiderRig {
  constructor(equipped) {
    this.group = new THREE.Group();
    this.bikeBody = new THREE.Group();
    this.group.add(this.bikeBody);

    this.petAnchor = new THREE.Group();
    this.group.add(this.petAnchor);

    // Animation state
    this.wheelAngle = 0;
    this.lean = 0;
    this.jumpY = 0;
    this.jumpVy = 0;
    this.squash = 1;
    this.cheerTimer = 0;
    this.wobbleTimer = 0;
    this.petSpinTimer = 0;
    this.flipAngle = 0;
    this.flipSpeed = 0;
    this.scarfSegs = [];
    this.ears = [];

    this.rebuild(equipped);
  }

  rebuild(equipped) {
    // Clear existing meshes cleanly
    while (this.bikeBody.children.length) this.bikeBody.remove(this.bikeBody.children[0]);
    while (this.petAnchor.children.length) this.petAnchor.remove(this.petAnchor.children[0]);

    const riderCfg = getRiderCfg(equipped.rider);
    const bikeCfg = getBikeCfg(equipped.bike);
    const petCfg = getPetCfg(equipped.pet);
    this.bikeCfg = bikeCfg;

    const frameMat = toonMat(bikeCfg.frame);
    const accentMat = toonMat(bikeCfg.accent);
    const chromeMat = glossMat(0xeef2f7, { metalness: 0.4, roughness: 0.2 });

    // Wheels
    this.rearWheel = makeWheel(bikeCfg.rim);
    this.rearWheel.position.set(0, 0.48, 0.72);
    this.bikeBody.add(this.rearWheel);

    this.frontSteer = new THREE.Group();
    this.frontSteer.position.set(0, 0.48, -0.78);
    this.bikeBody.add(this.frontSteer);

    this.frontWheel = makeWheel(bikeCfg.rim);
    this.frontSteer.add(this.frontWheel);

    // Front fork + stem + handlebars (attached to frontSteer so steering rotates visually!)
    this.frontSteer.add(makeTube([-0.08, 0, 0], [-0.04, 0.56, 0.12], 0.032, frameMat));
    this.frontSteer.add(makeTube([0.08, 0, 0], [0.04, 0.56, 0.12], 0.032, frameMat));
    this.frontSteer.add(makeTube([0, 0.52, 0.11], [0, 0.80, 0.17], 0.036, chromeMat));
    // Handlebar crossbar
    this.frontSteer.add(makeTube([-0.38, 0.80, 0.22], [0.38, 0.80, 0.22], 0.028, chromeMat));
    // Colorful grips
    this.frontSteer.add(makeTube([-0.40, 0.80, 0.22], [-0.27, 0.80, 0.22], 0.042, accentMat));
    this.frontSteer.add(makeTube([0.27, 0.80, 0.22], [0.40, 0.80, 0.22], 0.042, accentMat));

    // Cute glowing front headlight
    const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.14, 12), accentMat);
    lampBody.rotation.x = Math.PI / 2;
    lampBody.position.set(0, 0.66, 0.05);
    this.frontSteer.add(lampBody);
    const lampLens = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff8b5 }),
    );
    lampLens.position.set(0, 0.66, -0.02);
    this.frontSteer.add(lampLens);

    // Bike main frame tubes
    this.bikeBody.add(makeTube([0, 0.52, 0.06], [0, 1.00, -0.62], 0.044, frameMat)); // down tube
    this.bikeBody.add(makeTube([0, 0.96, 0.24], [0, 1.08, -0.62], 0.038, frameMat)); // top tube
    this.bikeBody.add(makeTube([0, 0.50, 0.06], [0, 1.08, 0.28], 0.042, frameMat)); // seat tube
    this.bikeBody.add(makeTube([-0.08, 0.48, 0.72], [0, 0.50, 0.06], 0.028, frameMat)); // chainstay L
    this.bikeBody.add(makeTube([0.08, 0.48, 0.72], [0, 0.50, 0.06], 0.028, frameMat)); // chainstay R
    this.bikeBody.add(makeTube([-0.08, 0.48, 0.72], [0, 0.96, 0.24], 0.026, accentMat)); // seatstay L
    this.bikeBody.add(makeTube([0.08, 0.48, 0.72], [0, 0.96, 0.24], 0.026, accentMat)); // seatstay R

    // Saddle
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.36), toonMat(0x3a3f52));
    saddle.position.set(0, 1.12, 0.28);
    this.bikeBody.add(saddle);

    // Pedals + crank
    this.crankGroup = new THREE.Group();
    this.crankGroup.position.set(0, 0.50, 0.06);
    this.bikeBody.add(this.crankGroup);

    const crankRing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 14), chromeMat);
    crankRing.rotation.z = Math.PI / 2;
    this.crankGroup.add(crankRing);

    const pedalMat = toonMat(0x2b2f3a);
    this.pedalL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.11), pedalMat);
    this.pedalL.position.set(-0.20, 0.16, 0);
    this.pedalR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.11), pedalMat);
    this.pedalR.position.set(0.20, -0.16, 0);
    this.crankGroup.add(this.pedalL, this.pedalR);

    // ── Cute Animal Rider ──
    this.riderGroup = new THREE.Group();
    this.riderGroup.position.set(0, 1.15, 0.26);
    this.bikeBody.add(this.riderGroup);

    // Torso (colorful sporty hoodie)
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.23, 0.34, 8, 14),
      toonMat(riderCfg.colors.shirt),
    );
    torso.position.set(0, 0.30, -0.05);
    torso.rotation.x = -0.30;
    torso.castShadow = true;
    this.riderGroup.add(torso);

    // Cute mini backpack!
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.18), toonMat(riderCfg.colors.scarf));
    pack.position.set(0, 0.32, 0.17);
    pack.rotation.x = -0.30;
    pack.castShadow = true;
    this.riderGroup.add(pack);

    // Dino tail if dino
    if (riderCfg.id === 'dino') {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 10), toonMat(riderCfg.colors.body));
      tail.position.set(0, 0.08, 0.28);
      tail.rotation.x = 1.15;
      this.riderGroup.add(tail);
    }

    // Head
    const { head, ears } = buildAnimalHead(riderCfg);
    head.position.set(0, 0.78, -0.16);
    this.headGroup = head;
    this.ears = ears;
    this.riderGroup.add(head);

    // Flowing animated scarf (4 segments trailing behind neck!)
    this.scarfSegs = [];
    const scarfMat = toonMat(riderCfg.colors.scarf);
    let parentScarf = this.riderGroup;
    for (let i = 0; i < 4; i++) {
      const segPivot = new THREE.Group();
      if (i === 0) segPivot.position.set(0.10, 0.56, 0.04);
      else segPivot.position.set(0, 0, 0.18);
      const segMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.15 - i * 0.015, 0.055, 0.20),
        scarfMat,
      );
      segMesh.position.z = 0.09;
      segPivot.add(segMesh);
      parentScarf.add(segPivot);
      this.scarfSegs.push(segPivot);
      parentScarf = segPivot;
    }

    // Arms (animated to raise & cheer on correct answers!)
    const armMat = toonMat(riderCfg.colors.body);
    this.armL = new THREE.Group();
    this.armL.position.set(-0.24, 0.46, -0.12);
    const armLMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.44, 6, 10), armMat);
    armLMesh.position.set(-0.04, -0.05, -0.26);
    armLMesh.rotation.x = Math.PI * 0.42;
    this.armL.add(armLMesh);
    this.riderGroup.add(this.armL);

    this.armR = new THREE.Group();
    this.armR.position.set(0.24, 0.46, -0.12);
    const armRMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.44, 6, 10), armMat);
    armRMesh.position.set(0.04, -0.05, -0.26);
    armRMesh.rotation.x = Math.PI * 0.42;
    this.armR.add(armRMesh);
    this.riderGroup.add(this.armR);

    // Legs (animated with crank!)
    const legMat = toonMat(0x3a4a6b);
    const shoeMat = toonMat(riderCfg.colors.helmet);
    this.legL = new THREE.Group();
    this.legL.position.set(-0.16, 0.04, 0);
    const thighL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.44, 6, 10), legMat);
    thighL.position.y = -0.24;
    const shoeL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.20), shoeMat);
    shoeL.position.set(0, -0.49, -0.04);
    this.legL.add(thighL, shoeL);
    this.riderGroup.add(this.legL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.16, 0.04, 0);
    const thighR = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.44, 6, 10), legMat);
    thighR.position.y = -0.24;
    const shoeR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.20), shoeMat);
    shoeR.position.set(0, -0.49, -0.04);
    this.legR.add(thighR, shoeR);
    this.riderGroup.add(this.legR);

    // Soft contact ground shadow disc
    const shadowGeo = new THREE.CircleGeometry(0.82, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x16213e,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.set(0, 0.03, 0);
    this.group.add(this.shadowDisc);

    // Companion Pet
    this.pet = buildPet(petCfg);
    this.petAnchor.add(this.pet.root);
    this.petAnchor.position.set(1.05, 1.85, 0.15);

    // ── 3D Powerup Visual Auras on Rider ──
    // 1. Bubble Shield sphere
    this.shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.42, 22, 18),
      new THREE.MeshStandardMaterial({
        color: 0x72efdd,
        emissive: 0x38b6ff,
        emissiveIntensity: 0.35,
        roughness: 0.1,
        metalness: 0.1,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    this.shieldBubble.position.set(0, 1.15, 0);
    this.shieldBubble.visible = false;
    this.bikeBody.add(this.shieldBubble);

    // 2. Magnet Energy Ring
    this.magnetRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.06, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff5d8f,
        transparent: true,
        opacity: 0.8,
      }),
    );
    this.magnetRing.rotation.x = Math.PI / 2;
    this.magnetRing.position.set(0, 0.65, 0);
    this.magnetRing.visible = false;
    this.bikeBody.add(this.magnetRing);

    // 3. Turbo Rocket Thruster Flames (shooting from backpack!)
    this.rocketFlames = new THREE.Group();
    this.rocketFlames.position.set(0, 1.32, 0.56);
    [-0.12, 0.12].forEach((fx) => {
      const outer = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.78, 10),
        new THREE.MeshBasicMaterial({ color: 0x38b6ff, transparent: true, opacity: 0.88 }),
      );
      outer.rotation.x = Math.PI / 2;
      outer.position.set(fx, 0, 0.36);
      const inner = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.52, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
      );
      inner.rotation.x = Math.PI / 2;
      inner.position.set(fx, 0, 0.24);
      this.rocketFlames.add(outer, inner);
    });
    this.rocketFlames.visible = false;
    this.bikeBody.add(this.rocketFlames);
  }

  triggerJump(power = 11.5) {
    if (this.jumpY <= 0.08) {
      this.jumpVy = power;
      this.squash = 1.24; // stretch upward on launch
      return true;
    }
    return false;
  }

  triggerRampLaunch() {
    this.jumpVy = 15.8;
    this.squash = 1.32;
    this.cheerTimer = 1.1;
    this.flipAngle = 0.001;
    this.flipSpeed = (Math.PI * 2) / 0.88;
  }

  triggerCheer() {
    this.cheerTimer = 1.25;
    this.petSpinTimer = 1.1;
    if (this.jumpY <= 0.08) {
      this.jumpVy = 5.8; // happy little celebration hop!
    }
  }

  triggerWobble() {
    this.wobbleTimer = 0.75;
  }

  update(dt, time, { speed = 16, lateralVel = 0, fever = false, showcase = false, shield = false, magnet = false, rocket = false, dashing = false }) {
    // Jump physics
    if (this.jumpY > 0 || this.jumpVy > 0) {
      this.jumpVy -= 30 * dt;
      this.jumpY += this.jumpVy * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVy = 0;
        this.flipAngle = 0;
        this.flipSpeed = 0;
        this.squash = 0.80; // bouncy cartoon landing squash!
      }
    }
    this.squash = damp(this.squash, 1.0, 12, dt);

    // 360° ramp front-flip stunt!
    if (this.flipSpeed > 0) {
      this.flipAngle += this.flipSpeed * dt;
      if (this.flipAngle >= Math.PI * 2) {
        this.flipAngle = 0;
        this.flipSpeed = 0;
      }
    }

    // Spin wheels & pedals
    const spinRate = showcase ? 2.2 : speed * 0.42;
    this.wheelAngle += spinRate * dt;
    this.rearWheel.rotation.x = -this.wheelAngle;
    this.frontWheel.rotation.x = -this.wheelAngle;
    this.crankGroup.rotation.x = -this.wheelAngle * 0.65;

    // Pedaling legs synced to crank
    const pAngle = this.wheelAngle * 0.65;
    this.legL.position.y = 0.04 + Math.sin(pAngle) * 0.12;
    this.legL.rotation.x = Math.cos(pAngle) * 0.35;
    this.legR.position.y = 0.04 - Math.sin(pAngle) * 0.12;
    this.legR.rotation.x = -Math.cos(pAngle) * 0.35;

    // Smooth banking into turns
    const targetLean = THREE.MathUtils.clamp(-lateralVel * 0.042, -0.34, 0.34);
    this.lean = damp(this.lean, targetLean, 10, dt);

    // Wobble on gentle wrong hint
    let wobbleZ = 0;
    if (this.wobbleTimer > 0) {
      this.wobbleTimer = Math.max(0, this.wobbleTimer - dt);
      wobbleZ = Math.sin(this.wobbleTimer * 28) * 0.14 * this.wobbleTimer;
    }

    this.bikeBody.position.y = this.jumpY + (showcase ? Math.sin(time * 3) * 0.03 : 0);
    this.bikeBody.rotation.z = this.lean + wobbleZ;
    const wheeliePitch = (dashing || rocket) && this.jumpY <= 0.05 ? 0.22 : 0;
    const basePitch = this.jumpY > 0.05 ? THREE.MathUtils.clamp(this.jumpVy * 0.032, -0.22, 0.32) : wheeliePitch;
    this.bikeBody.rotation.x = this.flipAngle > 0 ? -this.flipAngle : damp(this.bikeBody.rotation.x, basePitch, 12, dt);
    this.frontSteer.rotation.y = -this.lean * 0.7;

    // Squash & stretch
    const invSq = 1 / Math.sqrt(this.squash);
    this.bikeBody.scale.set(invSq, this.squash, invSq);

    // Shadow shrinks slightly when jumping high
    const shadowScale = Math.max(0.45, 1 - this.jumpY * 0.14);
    this.shadowDisc.scale.setScalar(shadowScale);
    this.shadowDisc.material.opacity = 0.28 * shadowScale;

    // Cheer animation (raise arms + happy head bob!)
    if (this.cheerTimer > 0) {
      this.cheerTimer = Math.max(0, this.cheerTimer - dt);
      const cWave = Math.sin(this.cheerTimer * 14) * 0.22;
      this.armL.rotation.x = damp(this.armL.rotation.x, -1.6 + cWave, 14, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, -1.6 - cWave, 14, dt);
      this.headGroup.rotation.y = Math.sin(this.cheerTimer * 12) * 0.22;
    } else {
      this.armL.rotation.x = damp(this.armL.rotation.x, 0, 10, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, 0, 10, dt);
      this.headGroup.rotation.y = damp(this.headGroup.rotation.y, -this.lean * 0.5, 8, dt);
    }

    // Subtle rider breathing & ear bounce
    this.headGroup.position.y = 0.78 + Math.sin(time * (fever ? 14 : 8)) * 0.025;
    this.ears.forEach((ear, idx) => {
      ear.rotation.x = 0.24 + Math.sin(time * (fever ? 16 : 9) + idx) * 0.16 + (this.jumpVy * 0.025);
    });

    // Flowing wind scarf
    const windAmp = fever ? 0.34 : 0.18;
    const windFreq = fever ? 18 : 11;
    this.scarfSegs.forEach((seg, i) => {
      seg.rotation.y = Math.sin(time * windFreq - i * 0.85) * windAmp;
      seg.rotation.x = 0.08 + Math.cos(time * windFreq * 0.7 - i * 0.6) * 0.09;
    });

    // Companion pet floating & celebratory orbit
    let petX = 1.08 + Math.sin(time * 2.2) * 0.16;
    let petY = 1.88 + this.jumpY * 0.65 + Math.sin(time * 4.5) * 0.18;
    let petZ = 0.10 + Math.cos(time * 2.2) * 0.15;
    if (this.petSpinTimer > 0) {
      this.petSpinTimer = Math.max(0, this.petSpinTimer - dt);
      const a = (1 - this.petSpinTimer / 1.1) * Math.PI * 2;
      petX = Math.cos(a) * 1.15;
      petZ = Math.sin(a) * 1.15;
      petY += 0.35;
    }
    this.petAnchor.position.set(petX, petY, petZ);
    this.pet.root.rotation.y = time * (fever ? 4.5 : 1.8);
    this.pet.wings.forEach((w) => {
      w.mesh.rotation.z = w.side * (0.45 + Math.sin(time * 26) * 0.55);
    });

    // Update 3D powerup auras
    if (this.shieldBubble) {
      this.shieldBubble.visible = shield;
      if (shield) {
        const pulse = 1 + Math.sin(time * 6) * 0.04;
        this.shieldBubble.scale.setScalar(pulse);
        this.shieldBubble.rotation.y = time * 1.2;
      }
    }
    if (this.magnetRing) {
      this.magnetRing.visible = magnet;
      if (magnet) {
        this.magnetRing.rotation.z = time * 5;
        this.magnetRing.scale.setScalar(1 + Math.sin(time * 10) * 0.08);
      }
    }
    if (this.rocketFlames) {
      const showFlame = rocket || dashing;
      this.rocketFlames.visible = showFlame;
      if (showFlame) {
        const flick = 0.85 + Math.sin(time * 42) * 0.28;
        this.rocketFlames.scale.set(dashing && !rocket ? 0.78 : 1, dashing && !rocket ? 0.78 : 1, flick);
      }
    }
  }
}

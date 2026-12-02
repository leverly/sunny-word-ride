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

/**
 * 伴飞小猫咪。
 *
 * 六只猫共用这一套建模，品种差异全部走 petCfg.cat 里的参数：
 *   fur / furDark   主毛色 / 花纹深色
 *   belly           肚皮与口鼻的浅色
 *   inner           耳朵内侧
 *   eye / eyeGlow   眼睛颜色（黑猫带一点自发光，夜里更神气）
 *   pattern         'tabby' 虎斑 | 'cow' 奶牛 | 'calico' 三花 | 'siamese' 暹罗 | 'solid' 纯色
 *   mask            暹罗猫的脸罩、耳朵、爪子、尾巴的深色
 *   fluffy          0..1，蓬松度（波斯猫是 1，会长出一圈围脖和毛球尾巴）
 *
 * 形状刻意做得比真实猫更圆：方脸、圆身子、短腿，在 0.3 个单位大的
 * 伴飞模型上，细节会被吃掉，只有大色块和大轮廓还认得出是猫。
 * 返回的 tail / ears 留给 update() 做摆尾与抖耳，猫才有活气。
 */
function buildCat(petCfg) {
  const c = petCfg.cat;
  const root = new THREE.Group();

  const furMat = toonMat(c.fur);
  const darkMat = toonMat(c.furDark);
  const bellyMat = toonMat(c.belly);
  const fluffy = c.fluffy || 0;
  const maskMat = c.mask != null ? toonMat(c.mask) : null;

  // 身子：横躺的椭球，-Z 是脸的方向
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), furMat);
  body.scale.set(0.95 + fluffy * 0.16, 0.9 + fluffy * 0.14, 1.3);
  root.add(body);

  // 肚皮浅色补丁：让底面不是死板一块
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), bellyMat);
  belly.position.set(0, -0.055, -0.015);
  belly.scale.set(0.9, 0.6, 1.12);
  root.add(belly);

  // 四只小圆爪收在肚子下面；暹罗猫的爪子要和脸罩同色
  const pawMat = maskMat || furMat;
  [[-0.095, 0.1], [0.095, 0.1], [-0.095, -0.13], [0.095, -0.13]].forEach(([x, z]) => {
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), pawMat);
    paw.position.set(x, -0.105, z);
    paw.scale.set(1, 0.85, 1.3);
    root.add(paw);
  });

  // ── 头 ──
  const head = new THREE.Group();
  head.position.set(0, 0.125, -0.185);
  root.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 14), furMat);
  skull.scale.set(1.06, 0.98, 1.0);
  head.add(skull);

  // 口鼻：浅色小鼓包，猫脸的分界线
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), maskMat || bellyMat);
  muzzle.position.set(0, -0.045, -0.115);
  muzzle.scale.set(1.4, 0.9, 0.95);
  head.add(muzzle);

  // 鼻子
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), toonMat(0xff8fa8));
  nose.position.set(0, -0.018, -0.172);
  nose.scale.set(1.25, 0.85, 0.8);
  head.add(nose);

  // ── 眼睛 ── 猫眼有竖瞳，这一条是「它是猫」最强的识别点
  const eyeMat = glossMat(c.eye, { roughness: 0.15, emissive: c.eyeGlow ?? 0x000000, emissiveIntensity: c.eyeGlow ? 0.55 : 0 });
  const pupilMat = glossMat(0x14161f, { roughness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-1, 1].forEach((side) => {
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.039, 12, 10), eyeMat);
    iris.position.set(side * 0.057, 0.012, -0.107);
    iris.scale.set(0.92, 1.0, 0.7);
    head.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), pupilMat);
    pupil.position.set(side * 0.057, 0.012, -0.135);
    pupil.scale.set(0.5, 1.35, 0.45);
    head.add(pupil);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 6), glintMat);
    glint.position.set(side * 0.064, 0.026, -0.145);
    head.add(glint);
  });

  // ── 耳朵 ── 三角耳，四棱锥转 45° 正好是「正面看一个三角形」
  const ears = [];
  [-1, 1].forEach((side) => {
    const ear = new THREE.Group();
    // 奶牛猫：左边一只耳朵是黑的；暹罗猫：两只耳朵都是脸罩色
    const outerMat = (c.pattern === 'cow' && side < 0) || (c.pattern === 'siamese' && maskMat)
      ? (maskMat || darkMat)
      : furMat;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.053, 0.115, 4), outerMat);
    outer.rotation.y = Math.PI / 4;
    outer.position.y = 0.05;
    ear.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.031, 0.072, 4), toonMat(c.inner));
    inner.rotation.y = Math.PI / 4;
    inner.position.set(0, 0.047, -0.014);
    ear.add(inner);

    ear.position.set(side * 0.084, 0.105, 0.0);
    ear.rotation.z = -side * 0.26;
    ear.userData.side = side;
    head.add(ear);
    ears.push(ear);
  });

  // ── 胡须 ── 极细的圆柱，缩略图里读得出来，游戏里几乎看不见但不碍事。
  // 必须从口鼻两侧（-Z 更深处、y 更低）往外撇：放在眼睛那一层会横着
  // 穿过眼睛，看起来像脸被划了一道。
  const whiskerMat = toonMat(c.whisker, { transparent: true, opacity: 0.85 });
  [-1, 1].forEach((side) => {
    [0.012, -0.022].forEach((y, i) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.1), whiskerMat);
      w.rotation.z = Math.PI / 2;
      w.rotation.y = side * (0.42 - i * 0.1);
      w.position.set(side * 0.09, y - 0.045, -0.128);
      head.add(w);
    });
  });

  // ── 花纹 ── 都是贴在毛面上的浅球，靠颜色而不是几何讲故事
  if (c.pattern === 'tabby') {
    // 虎斑：背上三道横纹
    [0.06, -0.07, -0.19].forEach((z, i) => {
      const stripe = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), darkMat);
      stripe.position.set(0, 0.115 - i * 0.006, z);
      stripe.scale.set(1.35, 0.35, 0.42);
      root.add(stripe);
    });
    // 额头的「王」字：z 必须浅于颅骨半径再往回收，
    // 不然这三道会浮在眼睛前面，看起来像横在脸上的一根棍子。
    // 颅骨中心在对面 0.135，这里取 -0.10 让球体埋进毛里、只露一层皮。
    [-1, 0, 1].forEach((k) => {
      const mark = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), darkMat);
      mark.position.set(k * 0.036, 0.068, -0.101);
      mark.scale.set(0.75, 1.15, 0.5);
      head.add(mark);
    });
  } else if (c.pattern === 'cow') {
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), darkMat);
    back.position.set(0.03, 0.06, 0.03);
    back.scale.set(1.15, 0.85, 1.3);
    root.add(back);
    // 头上的黑花必须贴在颅骨表面（半径 0.135）上，而不是飘在外面前方：
    // 中心离原点超过半径太多，缩略图里就是一颗悬空的黑色圆球。
    const patch = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), darkMat);
    patch.position.set(0.062, 0.058, -0.086);
    patch.scale.set(0.95, 0.8, 0.6);
    head.add(patch);
  } else if (c.pattern === 'calico') {
    const dark = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), darkMat);
    dark.position.set(-0.045, 0.07, 0.02);
    dark.scale.set(1.0, 0.85, 1.15);
    root.add(dark);
    const orange = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), toonMat(c.patch2));
    orange.position.set(0.07, 0.05, 0.11);
    orange.scale.set(0.9, 0.8, 0.95);
    root.add(orange);
    // 同理：贴在颅骨左侧表面的一小块橘色
    const earPatch = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), toonMat(c.patch2));
    earPatch.position.set(-0.055, 0.075, -0.075);
    earPatch.scale.set(0.85, 0.75, 0.55);
    head.add(earPatch);
  } else if (c.pattern === 'siamese' && maskMat) {
    // 脸罩：一团压在口鼻上的深色
    const maskPatch = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), maskMat);
    maskPatch.position.set(0, -0.03, -0.125);
    maskPatch.scale.set(1.3, 0.85, 0.75);
    head.add(maskPatch);
  }

  // 蓬松围脖：波斯猫的识别点
  if (fluffy > 0.5) {
    const ruff = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), toonMat(c.fur));
    ruff.position.set(0, 0.035, -0.1);
    ruff.scale.set(1.18, 0.72, 0.95);
    root.add(ruff);
  }

  // ── 尾巴 ── 从屁股往上翘的一串球，整组交给 update() 摆。
  // 球必须互相重叠成一串连续的水管：间距大于球直径就会散成几颗悬空的
  // 圆点（缩略图放大后尤其明显），所以这里小步长 + 大半径，只让末端收细。
  const tail = new THREE.Group();
  tail.position.set(0, 0.01, 0.17);
  root.add(tail);
  const tailMat = maskMat || furMat;
  const baseRad = 0.05 * (1 + fluffy * 0.4);
  const SEGS = 7;
  for (let i = 0; i < SEGS; i++) {
    const t = i / (SEGS - 1);
    const seg = new THREE.Mesh(
      new THREE.SphereGeometry(baseRad * (1 - t * 0.42), 10, 8),
      tailMat,
    );
    // 一条向上又微微向后的弧线
    seg.position.set(0, 0.015 + t * 0.19, 0.03 + Math.sin(t * 1.5) * 0.055);
    tail.add(seg);
  }

  return { root, wings: [], tail, ears };
}

export function buildPet(petCfg) {
  if (petCfg.kind === 'cat' && petCfg.cat) return buildCat(petCfg);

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

    // ── 3D Boost Visuals ──
    // 2. Dash Boost Flames (shooting from backpack!)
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

  /**
   * 撞栏：立刻落回地面。
   *
   * 撞上是「被栏杆挡下来」，不是「跳上去又飘着」。物理上也必须落地 ——
   * triggerJump 要求 jumpY <= 0.08，人在空中时再按跳会被拒，
   * 表现成「撞完按跳没反应」，那就永远过不去了。
   */
  landNow() {
    this.jumpY = 0;
    this.jumpVy = 0;
    this.flipAngle = 0;
    this.flipSpeed = 0;
    this.squash = 0.78;   // 落地压缩一下，给一点重量感
  }

  update(dt, time, { speed = 16, lateralVel = 0, fever = false, showcase = false, dashing = false }) {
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
    //
    // 曲柄 rotation.x = -pAngle 时，踏板 L 的世界位置是：
    //   高度 = 0.16·cos(pAngle)   前后 = -0.16·sin(pAngle)（-Z 为前）
    // 所以腿必须用 cos 控高度、sin 控前后摆动，才能跟踏板同相。
    // （之前写反了，导致腿和踏板差 90°，看起来像倒着蹬。）
    const pAngle = this.wheelAngle * 0.65;
    const c = Math.cos(pAngle);
    const sn = Math.sin(pAngle);
    this.legL.position.y = 0.04 + c * 0.12;
    this.legL.rotation.x = sn * 0.35;
    this.legR.position.y = 0.04 - c * 0.12;
    this.legR.rotation.x = -sn * 0.35;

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
    const wheeliePitch = dashing && this.jumpY <= 0.05 ? 0.22 : 0;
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
    if (this.pet.tail) {
      // 猫不原地转圈：转圈看起来像贴纸在转，而猫是在飞着跟车。
      // 朝向跟着轻微左右摆（像在找路），尾巴高频甩，耳朵偶尔抖一下。
      this.pet.root.rotation.y = Math.sin(time * (fever ? 3.4 : 1.9)) * 0.34;
      this.pet.root.rotation.z = this.lean * 0.6;
      this.pet.tail.rotation.z = Math.sin(time * (fever ? 9 : 5.5)) * 0.42;
      this.pet.tail.rotation.x = 0.12 + Math.cos(time * 3.2) * 0.13;
      this.pet.ears.forEach((ear, i) => {
        // 每 2.4 秒抖一下，两只耳朵错半拍
        const twitch = Math.max(0, Math.sin(time * 2.6 + i * 1.7) - 0.92) * 6;
        ear.rotation.z = -ear.userData.side * 0.26 - twitch * 0.18;
      });
    } else {
      this.pet.root.rotation.y = time * (fever ? 4.5 : 1.8);
    }
    this.pet.wings.forEach((w) => {
      w.mesh.rotation.z = w.side * (0.45 + Math.sin(time * 26) * 0.55);
    });

    if (this.rocketFlames) {
      this.rocketFlames.visible = dashing;
      if (dashing) {
        const flick = 0.85 + Math.sin(time * 42) * 0.28;
        this.rocketFlames.scale.set(0.78, 0.78, flick);
      }
    }
  }
}

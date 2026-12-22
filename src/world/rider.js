import * as THREE from 'three';
import { toonMat, glossMat, damp } from './toon.js';
import { getRiderCfg, getBikeCfg, getPetCfg } from '../data/customization.js';
import {
  buildHeroHead, buildHeroGear, buildHeroPremium,
  buildHeroTorso, getHeroLimbMaterials, getElsaCapeMaterial,
} from './heroes.js';
import {
  createTaperedTube, createSculptedHand, createSculptedShoe, gauss,
} from './sculpt.js';
import { buildPet as buildPalPet } from './pets.js';
import { buildVehicle } from './vehicles.js';
import { createRiderModel, isRiderReady } from './ember.js';
import { getWeaveBumpTex, studioMat } from './surfaces.js';
import { bindGrip, buildCape, buildCyclingLeg, buildNeckerchief } from './rideFit.js';
import { buildHeroFlair, updateHeroFlair, getUltPose, getGlowTexture } from './heroFx.js';

/**
 * 猫咪骑手的头。
 *
 * 和伴飞猫共用 cat 参数（毛色、花纹、眼色），但尺寸按骑手放大到
 * 和兔子/熊猫同一量级（颅骨半径 0.31），并且戴头盔 + 护目镜 ——
 * 骑手不戴头盔在赛道上是错的示范，孩子会照着学。
 *
 * 头盔会盖住耳朵根部和额头，所以花纹只画在露出来的部分：
 * 脸颊的花斑、口鼻两侧的胡须、眼睛。虎斑的额头「王」字被头盔挡住
 * 就干脆不画，改成脸颊两道纹 —— 画了看不见等于白费顶点。
 */
function buildCatHead(riderCfg, head, c) {
  const k = riderCfg.cat;
  const furMat = toonMat(k.fur);
  const darkMat = toonMat(k.furDark);
  const bellyMat = toonMat(k.belly);
  const maskMat = k.mask != null ? toonMat(k.mask) : null;

  // 颅骨：比兔子的略扁一点，猫脸更圆
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.31, 20, 18), furMat);
  skull.scale.set(1.08, 0.94, 1.0);
  skull.castShadow = true;
  head.add(skull);

  // 口鼻：浅色小鼓包，猫脸的分界线（暹罗猫用脸罩色）
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), maskMat || bellyMat);
  muzzle.position.set(0, -0.075, -0.235);
  muzzle.scale.set(1.35, 0.85, 0.95);
  head.add(muzzle);

  // 鼻子
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), toonMat(0xff8fa8));
  nose.position.set(0, -0.045, -0.335);
  nose.scale.set(1.3, 0.9, 0.8);
  head.add(nose);

  // 眼睛：猫科竖瞳。这一条是「它是猫」最强的识别点，
  // 哪怕戴着护目镜、缩到 40px 也读得出来。
  const eyeMat = glossMat(k.eye, {
    roughness: 0.15,
    emissive: k.eyeGlow ?? 0x000000,
    emissiveIntensity: k.eyeGlow ? 0.5 : 0,
  });
  const pupilMat = glossMat(0x14161f, { roughness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-1, 1].forEach((side) => {
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.078, 14, 12), eyeMat);
    iris.position.set(side * 0.125, 0.045, -0.245);
    iris.scale.set(0.94, 1.0, 0.72);
    head.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 10), pupilMat);
    pupil.position.set(side * 0.125, 0.045, -0.293);
    pupil.scale.set(0.48, 1.3, 0.4);
    head.add(pupil);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), glintMat);
    glint.position.set(side * 0.142, 0.075, -0.307);
    head.add(glint);

    // 腮红：和兔子/熊猫保持同一套「可爱」语言
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), toonMat(0xff8fab));
    blush.position.set(side * 0.215, -0.06, -0.215);
    blush.scale.set(1.1, 0.62, 0.42);
    head.add(blush);
  });

  // 胡须：从口鼻两侧往外撇，位置压低，不横穿眼睛
  const whiskerMat = toonMat(k.whisker, { transparent: true, opacity: 0.8 });
  [-1, 1].forEach((side) => {
    [0.0, -0.045].forEach((y, i) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.17), whiskerMat);
      w.rotation.z = Math.PI / 2;
      w.rotation.y = side * (0.4 - i * 0.12);
      w.position.set(side * 0.19, y - 0.075, -0.28);
      head.add(w);
    });
  });

  // 脸颊花纹（虎斑两道、奶牛/三花贴一块小斑）
  if (k.pattern === 'tabby') {
    [-1, 1].forEach((side) => {
      [0.11, 0.02].forEach((y, i) => {
        const stripe = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), darkMat);
        stripe.position.set(side * 0.235, y, -0.13 - i * 0.02);
        stripe.scale.set(0.7, 0.32, 0.9);
        head.add(stripe);
      });
    });
  } else if (k.pattern === 'cow' || k.pattern === 'calico') {
    const patchMat = k.pattern === 'calico' ? toonMat(k.patch2) : darkMat;
    const patch = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), patchMat);
    patch.position.set(-0.2, 0.13, -0.16);
    patch.scale.set(0.85, 0.8, 0.55);
    head.add(patch);
  }

  // ── 头盔 ── 兔子/熊猫那顶同款半圆盔，猫戴上也成立
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.345, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.54),
    toonMat(c.helmet),
  );
  helmet.position.y = 0.055;
  helmet.castShadow = true;
  head.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.TorusGeometry(0.29, 0.045, 8, 20, Math.PI * 0.7),
    glossMat(c.visor, { emissive: c.visor, emissiveIntensity: 0.18 }),
  );
  visor.position.set(0, 0.10, -0.045);
  visor.rotation.x = Math.PI / 2 + 0.16;
  visor.rotation.z = Math.PI * 0.65;
  head.add(visor);

  // ── 猫耳 ── 从盔沿两侧支出来。戴头盔的猫耳要露出盔外，
  // 否则头盔把耳朵整个盖掉，这张脸就认不出是猫了。
  const ears = [];
  [-1, 1].forEach((side) => {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.2, 0.27, 0.03);
    earPivot.rotation.z = -side * 0.26;

    // 奶牛猫左耳、暹罗猫双耳用深色
    const outerMat = (k.pattern === 'cow' && side < 0) || (k.pattern === 'siamese' && maskMat)
      ? (maskMat || darkMat)
      : furMat;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.255, 4), outerMat);
    outer.rotation.y = Math.PI / 4;
    outer.position.y = 0.1;
    outer.castShadow = true;
    earPivot.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.066, 0.155, 4), toonMat(k.inner));
    inner.rotation.y = Math.PI / 4;
    inner.position.set(0, 0.095, -0.028);
    earPivot.add(inner);

    earPivot.userData.side = side;
    head.add(earPivot);
    ears.push(earPivot);
  });

  return { head, ears };
}

/**
 * 兔子骑手的头。
 *
 * 和 buildCatHead 是同一个「戴头盔的动物头」骨架，但兔子的识别点完全不同：
 *
 *   · 长耳必须**伸出盔外**。头盔盖住耳根以后，一只猫和一只兔子在 40px
 *     的缩略图里几乎没有区别；唯一的区别就是那对竖起来的耳朵。
 *     垂耳品种则相反 —— 让耳朵从盔沿两侧挂下来，这是垂耳兔才有的剪影。
 *   · 圆瞳，不是竖缝。猫眼一条竖线，兔眼一整个圆，这是第二个分水岭。
 *   · 门牙 + 三瓣嘴。鼻子下面两颗小白板牙，成本极低、识别度极高。
 *   · 脸颊更圆、口鼻更短更扁，比猫「鼓」。
 */
function buildBunnyHead(riderCfg, head, c) {
  const k = riderCfg.bunny;
  const furMat = toonMat(k.fur);
  const darkMat = toonMat(k.furDark);
  const bellyMat = toonMat(k.belly);
  // 荷兰兔：深色身子 + 白围兜，底色要反过来用深色
  const baseMat = k.pattern === 'dutch' ? darkMat : furMat;

  // 颅骨：比猫更圆更鼓（兔子脸本来就圆）
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.305, 20, 18), baseMat);
  skull.scale.set(1.06, 1.0, 1.0);
  skull.castShadow = true;
  head.add(skull);

  // 脸颊：两侧鼓包把脸撑宽，兔子脸「鼓鼓的」全靠这两颗
  [-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), baseMat);
    cheek.position.set(side * 0.15, -0.1, -0.205);
    cheek.scale.set(1.0, 0.95, 0.9);
    head.add(cheek);
  });

  // 口鼻：短而宽，比猫的更扁。
  // z 必须和猫头那套对齐（口鼻 -0.255 / 鼻 -0.362）：头盔半径 0.345
  // 会把躲在 -0.24 的五官整个罩住 —— 第一版眼睛被扣在盔里，
  // 卡片上只剩一张没眼睛的脸，怎么调色都救不回来。
  //
  // 宽度收到 1.28（不是 1.5）：1.5 的口鼻横跨整张脸，和毛色对比一大就
  // 像戴了个口罩（焦糖第一版就是这样）。兔子的口鼻本来就是一小团。
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), bellyMat);
  muzzle.position.set(0, -0.1, -0.258);
  muzzle.scale.set(1.28, 0.82, 0.9);
  head.add(muzzle);

  // 鼻子（粉，比猫的更大更圆）
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), toonMat(k.nose ?? 0xff9aae));
  nose.position.set(0, -0.058, -0.362);
  nose.scale.set(1.3, 0.95, 0.8);
  head.add(nose);

  // 三瓣嘴的中缝：鼻子往下一条细线
  const lipSplit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.007, 0.075, 6),
    toonMat(0xb07f7f),
  );
  lipSplit.position.set(0, -0.142, -0.375);
  head.add(lipSplit);

  // ── 门牙 ── 兔子最便宜也最有效的一个特征
  [-1, 1].forEach((side) => {
    const tooth = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.044, 0.022),
      glossMat(0xfffdf3, { roughness: 0.35, metalness: 0 }),
    );
    tooth.position.set(side * 0.022, -0.192, -0.372);
    head.add(tooth);
  });

  // ── 眼睛 ── 圆瞳 + 一大一小两点高光。这一条和猫的竖瞳是分水岭
  const eyeMat = glossMat(k.eye, {
    roughness: 0.14,
    emissive: k.eyeGlow ?? 0x000000,
    emissiveIntensity: k.eyeGlow ? 0.5 : 0,
  });
  const pupilMat = glossMat(0x101218, { roughness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-1, 1].forEach((side) => {
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.082, 16, 14), eyeMat);
    iris.position.set(side * 0.133, 0.045, -0.276);
    iris.scale.set(0.96, 1.0, 0.7);
    head.add(iris);

    // 圆瞳：不是竖缝
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), pupilMat);
    pupil.position.set(side * 0.133, 0.043, -0.322);
    pupil.scale.set(0.95, 1.0, 0.42);
    head.add(pupil);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 8), glintMat);
    glint.position.set(side * 0.15, 0.077, -0.337);
    head.add(glint);
    const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.010, 6, 6), glintMat);
    glint2.position.set(side * 0.116, 0.017, -0.34);
    head.add(glint2);

    // 腮红
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), toonMat(0xff8fab));
    blush.position.set(side * 0.225, -0.105, -0.24);
    blush.scale.set(1.1, 0.62, 0.42);
    head.add(blush);
  });

  // 胡须：从口鼻两侧撇出去，压低，别横穿眼睛
  const whiskerMat = toonMat(k.whisker, { transparent: true, opacity: 0.8 });
  [-1, 1].forEach((side) => {
    [0.0, -0.05].forEach((y, i) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.18), whiskerMat);
      w.rotation.z = Math.PI / 2;
      w.rotation.y = side * (0.4 - i * 0.12);
      w.position.set(side * 0.19, y - 0.09, -0.31);
      head.add(w);
    });
  });

  // ── 花纹 ──
  if (k.pattern === 'dutch') {
    // 白火：鼻梁到额头一条竖纹，三颗扁白球叠起来，全部压进颅骨只露一层皮
    [0.0, 0.075, 0.15].forEach((y, i) => {
      const blaze = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), bellyMat);
      blaze.position.set(0, y - 0.02, -0.27 + i * 0.03);
      blaze.scale.set(0.8 - i * 0.08, 1.3, 0.5);
      head.add(blaze);
    });
  } else if (k.pattern === 'rex') {
    // 雷克斯：脸颊两侧各一块更深的鞍纹延伸，绒面的层次感
    [-1, 1].forEach((side) => {
      const shade = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), darkMat);
      shade.position.set(side * 0.245, 0.02, -0.1);
      shade.scale.set(0.62, 0.85, 0.85);
      head.add(shade);
    });
  }

  // ── 鬃毛（狮子头兔）── 一圈围在**下巴高度**的金毛环。
  //
  // 关键：环必须整个落在颅骨（半径 0.305、x 向放大到 0.323）之外。
  // 之前取 0.335 看似够大，但头盔赤道在 0.345，一圈簇刚好卡在盔壁里，
  // 只在脸侧漏出一小角——渲染出来像下巴沾了块毛。取 0.375 才整圈露出来。
  // 颜色用 fur + belly 两色交替：同色簇贴在同色毛上等于没长。
  // 正前方（a≈-π/2）留空，否则会糊住下巴和门牙。
  if (k.mane) {
    const maneLight = toonMat(k.belly);
    const maneDark = toonMat(k.furDark);
    const N = 12;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      if (Math.sin(a) < -0.55) continue; // 正前方留空
      const tuft = new THREE.Mesh(
        new THREE.SphereGeometry(0.098, 10, 8),
        i % 2 ? maneDark : maneLight,
      );
      tuft.position.set(
        Math.cos(a) * 0.375,
        -0.155 + Math.sin(a) * 0.06,
        -0.02 + Math.sin(a) * 0.08,
      );
      tuft.scale.set(0.82, 1.0, 0.7);
      tuft.rotation.z = a;
      head.add(tuft);
    }
  }

  // ── 头盔 ── 半圆盔，开一个更高的口让长耳穿过
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.345, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.54),
    toonMat(c.helmet),
  );
  helmet.position.y = 0.055;
  helmet.castShadow = true;
  head.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.TorusGeometry(0.29, 0.045, 8, 20, Math.PI * 0.7),
    glossMat(c.visor, { emissive: c.visor, emissiveIntensity: 0.18 }),
  );
  visor.position.set(0, 0.10, -0.045);
  visor.rotation.x = Math.PI / 2 + 0.16;
  visor.rotation.z = Math.PI * 0.65;
  head.add(visor);

  // ── 兔耳 ── 三种耳型，全部从盔外长出来。
  //
  // 每种耳型都要在**剪影**上和另外两种分开，卡片上只有 128px：
  //   立耳：细长竖起来、略外撇 —— 兔子的第一识别符号
  //   垂耳：从盔沿两侧往下、往外垂到脸颊外侧，耳尖低于下巴
  //   短耳：圆钝一小截 —— 耳朵越短，侏儒兔的圆脸越突出
  //
  // 垂耳最容易画错：如果绕 Z 转向脸内侧，两片耳朵会像两条香肠贴在
  // 脸上、还挡住眼睛。必须往外（同侧）转，耳根也要推到盔沿外侧。
  const ears = [];
  [-1, 1].forEach((side) => {
    const earPivot = new THREE.Group();
    const type = k.ear || 'up';
    const droop = type === 'lop';
    const short = type === 'short';
    // 短耳的「短」要靠长径和短径的比例，不是整体缩小：
    // 0.03 长的胶囊缩到盔后又小又圆，看起来像头盔上钉了两颗铆钉。
    // 侏儒兔的耳其实是「短而阔的小立耳」—— 给它 0.17 的长度、
    // 明显外撇的角度，让它从盔顶两侧张开成两片小扇子。
    // （再短就只剩圆点，再长就又变成标准立耳兔。）
    const long = short ? 0.17 : droop ? 0.24 : 0.34;
    const rad = short ? 0.075 : droop ? 0.082 : 0.094;

    const outer = new THREE.Mesh(new THREE.CapsuleGeometry(rad, long, 8, 14), baseMat);
    outer.scale.set(1, 1, 0.52); // 压扁成耳片，不是一根管
    outer.position.y = long * 0.5 + rad * 0.9;
    outer.castShadow = true;
    earPivot.add(outer);

    // 内耳：贴在正面，窄一号
    const inner = new THREE.Mesh(
      new THREE.CapsuleGeometry(rad * 0.6, long * 0.8, 6, 12),
      toonMat(k.inner),
    );
    inner.scale.set(1, 1, 0.38);
    inner.position.set(0, long * 0.5 + rad * 0.9, -rad * 0.4);
    earPivot.add(inner);

    // 耳尖深色（焦糖 / 银绒 / 蓝莓的辨识点）
    if (k.earTip) {
      const tip = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.82, 10, 8), darkMat);
      tip.position.y = long + rad * 1.3;
      tip.scale.set(1, 0.62, 0.55);
      earPivot.add(tip);
    }

    // 耳根：立耳/短耳在盔顶两侧，垂耳挂在盔沿外侧下方。
    // 垂耳的耳根推到 x≈0.3（颅骨半径 0.305 之外），耳朵才垂在头的轮廓外面；
    // 放在 0.235 时整片耳朵贴着腮，正面看还是像贴纸。
    // 垂耳还要往前推一点（z 更负），否则两只耳片在正面视角下几乎并成一片，
    // 读起来像下巴底下围了条围巾。
    earPivot.position.set(
      side * (droop ? 0.3 : short ? 0.19 : 0.2),
      droop ? 0.1 : 0.275,
      droop ? -0.07 : 0.03,
    );
    // 垂耳：绕 Z 转到「朝下并向外」（约 170°）。转不够会贴在脸上，
    // 转过了耳尖会翘回水平、看起来像两只把手。
    const baseZ = droop ? -side * 3.0 : -side * (short ? 0.85 : 0.2);
    const baseX = droop ? 0.0 : short ? 0.34 : 0.1;
    earPivot.rotation.z = baseZ;
    earPivot.rotation.x = baseX;
    earPivot.userData = { side, baseZ, baseX, droop, type, bunnyEar: true };
    head.add(earPivot);
    ears.push(earPivot);
  });

  return { head, ears };
}

function buildAnimalHead(riderCfg) {
  const head = new THREE.Group();
  // 猫骑手的「裸皮肤色」在 riderCfg.cat.fur 里，不在 colors.body。
  // 统一在这里抹平：后面所有用到 colors.body 的地方（手臂、尾巴、脚）
  // 都拿得到正确颜色，不必到处写 if (kind === 'cat')。
  const colors = riderCfg.kind === 'cat'
    ? { ...riderCfg.colors, body: riderCfg.cat.fur }
    : riderCfg.kind === 'bunny'
      ? { ...riderCfg.colors, body: riderCfg.bunny.fur }
      : riderCfg.colors;
  const c = colors;

  // 猫咪骑手：头型、五官、花纹和伴飞猫共用一套参数（riderCfg.cat），
  // 但骑手要戴头盔、露出上半张脸，所以这里单独铺一遍几何。
  if (riderCfg.kind === 'cat') return buildCatHead(riderCfg, head, c);

  // 兔子骑手：和猫同一套「戴头盔的动物头」思路，但兔子的识别点全在
  // 头盔外面那对长耳、圆瞳（不是竖缝）、以及鼻子下面的两颗门牙上。
  if (riderCfg.kind === 'bunny') return buildBunnyHead(riderCfg, head, c);

  // 明星骑手：脸、发型、耳角全部在 heroes.js 里按角色单独建模。
  // 它们不走「圆头 + 头盔」这一套 —— 艾莎的辫子和奥特曼的头镖
  // 都不是一顶通用头盔能表达的。
  if (riderCfg.kind === 'hero') return buildHeroHead(riderCfg);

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

  return { root, wings: [], tail, ears, kind: 'cat' };
}

export function buildPet(petCfg) {
  if (petCfg.kind === 'cat' && petCfg.cat) return buildCat(petCfg);
  return buildPalPet(petCfg);
}

// 商店、车库与分屏共用的模型资源不能随单个装配一起释放。
export function disposeRigResources(...groups) {
  const owned = new Set();
  for (const group of groups) {
    group.traverse((obj) => {
      if (obj.isMesh) owned.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach((mat) => owned.add(mat));
      else if (obj.material) owned.add(obj.material);
    });
  }
  for (const resource of owned) {
    if (!resource.userData.sharedFx && !resource.userData.sharedEmber) resource.dispose();
  }
}

export class RiderRig {
  constructor(equipped) {
    this.group = new THREE.Group();
    this.bikeBody = new THREE.Group();
    this.group.add(this.bikeBody);

    this.petAnchor = new THREE.Group();
    this.groundFx = new THREE.Group();
    this.shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 3.1),
      new THREE.MeshBasicMaterial({
        color: 0x101831, map: getGlowTexture(), transparent: true, opacity: 0.46, depthWrite: false,
      }),
    );
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.y = 0.03;
    this.group.add(this.petAnchor, this.groundFx, this.shadowDisc);

    // Animation state
    this.wheelAngle = 0;
    this.lean = 0;
    this.jumpY = 0;
    this.jumpVy = 0;
    this.squash = 1;
    this.cheerTimer = 0;
    this.ultTimer = 0;
    this.ultPose = 'cheer';
    this.flair = null;
    this.fx = null;
    this.wobbleTimer = 0;
    this.petSpinTimer = 0;
    // 宠物放大招（分屏对战的冰冻光圈）的施法计时：>0 时宠物俯冲向前 + 甩出冰环
    this.petCastTimer = 0;
    this.flipAngle = 0;
    this.flipSpeed = 0;
    this.scarfSegs = [];
    this.ears = [];

    this.rebuild(equipped);
  }

  /**
   * 高价位的「轮廓补光」：从背后打一盏对角光，让角色边缘亮一道，
   * 再从脚下铺一圈淡光。这是棚拍里最显贵的打法，且不增加剪影噪声。
   * 4★ 起有地面光环，5★ 再加一盏顶光。
   */
  _buildPremiumAura(tier) {
    this.premiumGround = null;
    this.premiumLights = [];
    if (tier < 4) return;

    const accent = this.fx?.accent ?? 0xffd166;
    const rim = new THREE.PointLight(accent, tier >= 5 ? 0.42 : 0.3, 2.2, 2);
    rim.position.set(0.55, 1.75, 0.75);
    this.bikeBody.add(rim);
    this.premiumLights.push(rim);

    if (tier >= 5) {
      const top = new THREE.PointLight(0xffffff, 0.22, 2.0, 2);
      top.position.set(-0.35, 2.25, 0.35);
      this.bikeBody.add(top);
      this.premiumLights.push(top);
    }

    // 地面光环：贴地一圈柔光，把角色从路面上「托」起来
    const glowTex = getGlowTexture();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(tier >= 5 ? 0.95 : 0.8, 28),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: accent,
        transparent: true,
        opacity: tier >= 5 ? 0.22 : 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.055;
    this.bikeBody.add(disc);
    this.premiumGround = disc;
  }

  rebuild(equipped) {
    const groups = [this.bikeBody, this.petAnchor, this.groundFx];
    disposeRigResources(...groups);
    for (const group of groups) group.clear();

    const requested = getRiderCfg(equipped.rider);
    const model = requested.model && isRiderReady(requested.id) ? createRiderModel(requested.id) : null;
    const riderCfg = requested.model === 'journey' && !model ? getRiderCfg(null) : requested;
    const bikeCfg = getBikeCfg(equipped.bike);
    const petCfg = getPetCfg(equipped.pet);
    this.bikeCfg = bikeCfg;
    this.riderCfg = riderCfg;
    this.fx = riderCfg.fx || null;
    // 换人时不要继承上一位的绝招姿势/计时
    this.ultTimer = 0;
    this.ultPose = 'cheer';
    this.petCastTimer = 0;

    // 猫骑手的「肤色」在 cat.fur 里，补一份 colors.body 供手臂/尾巴/鞋使用
    const riderColors = riderCfg.kind === 'cat'
      ? { ...riderCfg.colors, body: riderCfg.cat.fur }
      : riderCfg.colors;

    // 明星骑手的四肢和动物不是一套配色：动物是毛色手臂 + 深色骑行裤，
    // 明星是人 —— 手臂是袖子，腿是裤子/裙子，鞋是角色自己的鞋。
    // 这三处如果不分开，蜘蛛侠会露出一条橙色毛胳膊，小黄人会穿猫的蓝裤子。
    const isHero = riderCfg.kind === 'hero';
    const h = riderCfg.hero || {};
    const armColor = isHero ? (h.sleeve ?? riderColors.shirt) : riderColors.body;
    const legColor = isHero ? (h.legs ?? 0x3a4a6b) : 0x3a4a6b;
    const shoeColor = isHero ? (h.shoes ?? 0x22262e) : riderColors.helmet;

    // ── 多元载具：单车 / 滑板 / 悬浮滑板 / 摩托 / 滑翔翼 / 星际飞梭 / 极光飞碟 ──
    const vehicle = buildVehicle(bikeCfg);
    this.vehicle = vehicle;
    this.bikeBody.add(vehicle.root);

    this.wheels = vehicle.wheels || [];
    this.crankGroup = vehicle.crankGroup || null;
    this.frontSteer = vehicle.frontSteer || null;
    this.pinwheel = vehicle.pinwheel || null;
    this.streamers = vehicle.streamers || [];
    this.propellers = vehicle.propellers || [];
    this.thrusters = vehicle.thrusters || [];
    this.hoverHeight = vehicle.hoverHeight || 0;
    this.hoverAmp = vehicle.hoverAmp || 0;
    const mount = vehicle.riderMount || { pos: [0, 1.15, 0.26], stance: 'sit', rotY: 0 };
    this.riderStance = mount.stance || 'sit';
    this.riderBaseRotY = mount.rotY || 0;

    // ── Cute Animal / Star Hero Rider ──
    this.riderGroup = new THREE.Group();
    this.riderGroup.position.set(mount.pos[0], mount.pos[1], mount.pos[2]);
    this.riderGroup.rotation.y = this.riderBaseRotY;
    this.bikeBody.add(this.riderGroup);

    // Torso (customized per star hero silhouette with high-fidelity sculpted LatheGeometry + PBR textures!)
    this.modelTail = model?.tail || null;
    if (model) {
      this.riderGroup.add(model.body);
      if (model.tail) this.riderGroup.add(model.tail);
    } else if (isHero) {
      const torso = buildHeroTorso(riderCfg);
      this.riderGroup.add(torso);
      // 人形/兽人英雄加雕塑颈部，避免头部悬空显低幼
      if (riderCfg.id !== 'minion' && riderCfg.id !== 'pikachu') {
        const neckColor = riderCfg.id === 'spiderman' ? h.mask
          : riderCfg.id === 'ultraman' ? h.skin
          : (h.skin ?? riderColors.body);
        const neck = new THREE.Mesh(
          new THREE.CylinderGeometry(0.072, 0.088, 0.14, 14),
          glossMat(neckColor, {
            roughness: riderCfg.id === 'ultraman' ? 0.24 : 0.42,
            metalness: riderCfg.id === 'ultraman' ? 0.6 : 0.04,
          }),
        );
        neck.position.set(0, 0.58, -0.12);
        this.riderGroup.add(neck);
      }
    } else {
      const torsoGeo = new THREE.CapsuleGeometry(0.23, 0.34, 8, 14);
      const torso = new THREE.Mesh(torsoGeo, toonMat(riderColors.shirt));
      torso.position.set(0, 0.30, -0.05);
      torso.rotation.x = -0.30;
      torso.castShadow = true;
      this.riderGroup.add(torso);
    }

    // Cute mini backpack!
    //
    // 动物骑手背小书包；明星骑手不背 —— 艾莎背着双肩包、奥特曼背着双肩包，
    // 一眼就把刚做出来的「经典形象」打回成一个穿 costume 的小孩。
    // 他们的背部交给披风（scarfSegs 的加宽版）和各自的配件。
    if (!isHero) {
      // 圆润立体童话双肩包 + 物种专属小挂件（骑行背面视角主角！）
      const packGroup = new THREE.Group();
      packGroup.position.set(0, 0.31, 0.18);
      packGroup.rotation.x = -0.30;

      const packMat = toonMat(riderColors.scarf);
      const trimMat = toonMat(0xfff5d6);
      const packMain = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.16), packMat);
      packMain.castShadow = true;
      const packTop = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 10), packMat);
      packTop.rotation.z = Math.PI / 2;
      packTop.position.set(0, 0.16, 0);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.05), trimMat);
      pocket.position.set(0, -0.06, 0.09);
      const buckle = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), glossMat(0xffd166));
      buckle.position.set(0, 0.02, 0.11);
      packGroup.add(packMain, packTop, pocket, buckle);

      // 物种专属可爱小挂件（胡萝卜 / 竹叶 / 小鱼干）
      if (riderCfg.kind === 'bunny' || riderCfg.id === 'bunny') {
        const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.13, 8), toonMat(0xff7b29));
        carrot.rotation.z = Math.PI + 0.25;
        carrot.position.set(0.11, -0.08, 0.11);
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), toonMat(0x2ec46a));
        leaf.position.set(0.13, -0.01, 0.11);
        packGroup.add(carrot, leaf);
      } else if (riderCfg.kind === 'cat') {
        const fish = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), glossMat(0xffd166));
        fish.scale.set(1.4, 0.7, 0.5);
        fish.position.set(0.10, -0.07, 0.11);
        packGroup.add(fish);
      } else if (riderCfg.id === 'panda') {
        const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6), toonMat(0x4cd964));
        bamboo.rotation.z = 0.35;
        bamboo.position.set(0.11, -0.06, 0.11);
        packGroup.add(bamboo);
      }
      this.riderGroup.add(packGroup);
    }

    // Dino tail if dino
    if (riderCfg.id === 'dino') {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 10), toonMat(riderColors.body));
      tail.position.set(0, 0.08, 0.28);
      tail.rotation.x = 1.15;
      this.riderGroup.add(tail);
    }

    // 兔子尾巴：一坨白色棉球，从背包下面露出来。
    // 和猫的曲面长尾是两种完全不同的剪影，侧影里一眼能分开。
    this.bunnyTail = null;
    if (riderCfg.kind === 'bunny') {
      const k = riderCfg.bunny;
      const pomMat = k.pattern === 'dutch' ? toonMat(k.belly) : toonMat(k.belly);
      const g = new THREE.Group();
      g.position.set(0, 0.16, 0.2);
      this.riderGroup.add(g);
      const R = 0.075 * (1 + (k.fluffy || 0) * 0.3);
      const main = new THREE.Mesh(new THREE.SphereGeometry(R, 12, 10), pomMat);
      main.castShadow = true;
      g.add(main);
      // 三颗小球把「一团毛」的边界打散
      [[0.045, 0.03, -0.02], [-0.04, 0.035, -0.01], [0.0, -0.035, 0.03]].forEach(([x, y, z]) => {
        const p = new THREE.Mesh(new THREE.SphereGeometry(R * 0.56, 8, 8), pomMat);
        p.position.set(x, y, z);
        g.add(p);
      });
      this.bunnyTail = g;
    }

    // 猫尾巴：从背包下面翘出来一串球，整组交给 update() 摆。
    // 猫骑手没有背鳍，尾巴就是它最鲜明的轮廓特征 —— 侧面看过去
    // 一条翘起的尾巴能立刻把它和兔子/熊猫分开。
    this.catTail = null;
    if (riderCfg.kind === 'cat') {
      const tailGroup = new THREE.Group();
      tailGroup.position.set(0, 0.22, 0.2);
      this.riderGroup.add(tailGroup);
      this.catTail = tailGroup;

      const k = riderCfg.cat;
      const tailMat = k.mask != null ? toonMat(k.mask) : toonMat(k.fur);
      const SEGS = 6;
      const baseRad = 0.055 * (1 + (k.fluffy || 0) * 0.4);
      for (let i = 0; i < SEGS; i++) {
        const t = i / (SEGS - 1);
        const seg = new THREE.Mesh(
          new THREE.SphereGeometry(baseRad * (1 - t * 0.4), 10, 8),
          tailMat,
        );
        seg.position.set(0, t * 0.12 + Math.sin(t * 1.9) * 0.1, t * 0.3);
        seg.castShadow = true;
        tailGroup.add(seg);
      }
    }

    // Head
    const { head, ears, eyes } = model || buildAnimalHead(riderCfg);
    this.eyes = eyes || [];
    this.headBaseY = riderCfg.id === 'pikachu' ? 0.66 : riderCfg.id === 'minion' ? 0.65 : 0.78;
    const headZ = riderCfg.id === 'pikachu' ? -0.14 : riderCfg.id === 'minion' ? -0.15 : -0.16;
    head.position.set(0, this.headBaseY, headZ);
    this.headGroup = head;
    this.ears = ears;
    this.riderGroup.add(head);

    // 角色正面柔光：赛道主光从后上方打来，正面（倒计时 / 商店 / 绝招特写）
    // 只剩半球光会显得扁。跟着骑手走的小范围暖白点光，只勾亮脸、胸甲
    // 与车把，距离衰减压到 2.4 不污染路面。
    this.heroFill = null;
    if (isHero) {
      const fill = new THREE.PointLight(0xfff4e6, model ? 0.56 : 0.16, 2.4, 2);
      if (model) fill.position.set(-0.28, 1.11, -1.06);
      else fill.position.set(0.04, 0.66, -0.52);
      this.riderGroup.add(fill);
      this.heroFill = fill;
    }

    // 3D 卡通晕眩旋转小星星光环（撞栏/碰雪糕筒时在头顶出现！）
    this.dizzyRing = new THREE.Group();
    this.dizzyRing.position.set(0, 1.24, -0.14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const dStar = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.075, 0),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffd93d : 0xffffff }),
      );
      dStar.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
      this.dizzyRing.add(dStar);
    }
    this.dizzyRing.visible = false;
    this.riderGroup.add(this.dizzyRing);

    // Flowing animated scarf (4 segments trailing behind neck!)
    //
    // 明星骑手如果有披风（艾莎、白雪公主），这几节就当披风用：加宽、变长、
    // 颜色用 hero.cape。披风是这两位角色最显眼的动势 —— 站着不动也认得出，
    // 跑起来往后翻就是「女王/公主」该有的样子。
    //
    // 没有披风的明星角色（尼克、蜘蛛侠、奥特曼……）一律不挂围巾：
    // 围巾是动物骑手的造型语言，挂在这几位脖子上只会是一根横着的条子，
    // 从背后看尤其像插了一根棍子。
    this.scarfSegs = [];
    this.cape = null;
    this.neckerchief = null;
    if (model && (riderCfg.id === 'ember' || riderCfg.id === 'lumi')) {
      this.neckerchief = buildNeckerchief(studioMat(0xffffff, {
        roughness: .74, bumpMap: getWeaveBumpTex(), bumpScale: .003,
      }));
      this.riderGroup.add(this.neckerchief.mesh);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(.069, 12, 8), studioMat(0xda3c35));
      knot.position.copy(this.neckerchief.mesh.position);
      this.riderGroup.add(knot);
    }
    if (isHero && h.cape != null) {
      const ice = riderCfg.id === 'elsa';
      const fabric = studioMat(h.cape, { roughness: 0.57, bumpMap: getWeaveBumpTex() });
      this.cape = buildCape(ice ? getElsaCapeMaterial() : fabric, ice ? 0.44 : 0.40);
      const collar = new THREE.Mesh(createTaperedTube([
        [-0.19, 0.505, 0], [-0.12, 0.54, 0.125], [0, 0.55, 0.16],
        [0.12, 0.54, 0.125], [0.19, 0.505, 0],
      ], 0.038, 16, 8), fabric);
      this.riderGroup.add(this.cape.mesh, collar);
    } else if (!isHero) {
      const scarfMat = toonMat(riderColors.scarf);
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
    }

    // 自行车按把套位置握持；站姿和驾驶舱保留各自的手臂比例。
    this.gripPoses = [];
    const heroLimbs = model?.limbs || (isHero ? getHeroLimbMaterials(riderCfg) : null);
    const armMat = heroLimbs ? heroLimbs.armMat : toonMat(armColor);
    const armTilt = Math.PI * 0.42;

    if (isHero) {
      // 有机微弯雕塑手臂（三角肌圆肩 → 上臂 → 自然微屈肘部 → 收细前臂 → 雕塑握把手掌）
      const shortArm = riderCfg.id === 'pikachu' || riderCfg.id === 'minion';
      const shooterMat = riderCfg.id === 'spiderman'
        ? studioMat(0xd9e0ec, { roughness: 0.24, metalness: 0.45 }) : null;
      const buildSculptArm = (side) => {
        const g = new THREE.Group();
        g.position.set(side * 0.225, 0.46, -0.09);
        const pts = vehicle.grips
          ? [[0, 0, 0], [side * 0.10, -0.19, -0.21], [side * 0.105, -0.245, -0.39], [side * 0.095, -0.27, -0.55]]
          : shortArm
            ? [[0, 0, 0], [side * 0.05, -0.06, -0.14], [side * 0.02, -0.12, -0.30]]
            : [[0, 0, 0], [side * 0.065, -0.10, -0.18], [side * 0.035, -0.16, -0.36], [side * 0.015, -0.19, -0.49]];
        // 肩头从躯干内侧长出，不再露出平切的管口。保持末端点，握把仍与手掌对齐。
        if (!model) pts.unshift([-side * 0.078, 0.012, 0.036]);
        const radFn = (t) => {
          const radius = shortArm ? 0.068 * (1 - 0.22 * t)
            : 0.068 * (1 - 0.30 * t) + 0.008 * Math.sin(t * Math.PI);
          if (model) return radius;
          const shoulder = 0.017 * gauss(t, 0.15, 0.085);
          const cuff = armMat.bumpMap && !shortArm ? 0.006 * gauss(t, 0.94, 0.024) : 0;
          return (radius + shoulder + cuff) * (0.35 + 0.65 * THREE.MathUtils.smoothstep(t, 0, 0.13));
        };
        const armMesh = new THREE.Mesh(createTaperedTube(pts, radFn, model ? 16 : 24, 12, true), armMat);
        armMesh.castShadow = true;
        g.add(armMesh);

        const end = pts[pts.length - 1];
        const hand = createSculptedHand(heroLimbs.handMat, side, shortArm ? 0.92 : 1.0);
        hand.position.set(end[0], end[1], end[2] - 0.02);
        g.add(hand);
        if (shooterMat) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 10, 22), shooterMat);
          if (vehicle.grips) band.position.set(side * 0.10, -0.26, -0.49);
          else band.position.set(side * 0.030, -0.171, -0.412);
          band.rotation.x = Math.PI - 0.22;
          g.add(band);
        }
        if (vehicle.grips) {
          const grip = vehicle.grips[side < 0 ? 0 : 1];
          this.gripPoses.push(bindGrip(g, hand, grip, this.riderGroup));
        }
        return g;
      };
      this.armL = buildSculptArm(-1);
      this.armR = buildSculptArm(1);
      this.riderGroup.add(this.armL, this.armR);
    } else {
      this.armL = new THREE.Group();
      this.armL.position.set(-0.24, 0.46, -0.12);
      const armLMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.44, 8, 14), armMat);
      armLMesh.position.set(-0.04, -0.05, -0.26);
      armLMesh.rotation.x = armTilt;
      this.armL.add(armLMesh);
      this.riderGroup.add(this.armL);

      this.armR = new THREE.Group();
      this.armR.position.set(0.24, 0.46, -0.12);
      const armRMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.44, 8, 14), armMat);
      armRMesh.position.set(0.04, -0.05, -0.26);
      armRMesh.rotation.x = armTilt;
      this.armR.add(armRMesh);
      this.riderGroup.add(this.armR);
    }

    // Legs (adapted to vehicle stance: pedaling / surfing / moto / cockpit)
    const legMat = heroLimbs ? heroLimbs.legMat : toonMat(legColor);
    const shoeMat = heroLimbs ? heroLimbs.shoeMat : toonMat(shoeColor);
    const soleMat = heroLimbs ? heroLimbs.soleMat : toonMat(0x1f222e);
    const shortLegHero = isHero && (riderCfg.id === 'pikachu' || riderCfg.id === 'minion');
    const legX = isHero ? 0.115 : 0.16;

    // 明星角色增加胯部/骨盆衔接块，避免双腿悬空像细棍
    if (isHero && this.riderStance !== 'cockpit') {
      const pelvis = new THREE.Mesh(
        new THREE.SphereGeometry(0.188, 20, 14),
        legMat,
      );
      pelvis.scale.set(1.04, 0.64, 0.88);
      pelvis.position.set(0, 0.045, -0.02);
      pelvis.castShadow = true;
      this.riderGroup.add(pelvis);
    }

    this.cyclingLegs = null;
    if (isHero && vehicle.pedals) {
      this.cyclingLegs = [-1, 1].map((side) => buildCyclingLeg(side, heroLimbs, shortLegHero));
      [this.legL, this.legR] = this.cyclingLegs.map((leg) => leg.root);
      this.riderGroup.add(this.legL, this.legR);
    } else if (isHero) {
      // 有机微屈雕塑腿（大腿肌肉轮廓 → 膝部微屈 → 小腿肚收细 → 脚踝 + 带橡胶厚底雕塑鞋靴）
      const buildSculptLeg = (side) => {
        const g = new THREE.Group();
        g.position.set(side * legX, shortLegHero ? -0.02 : 0.04, -0.02);
        const pts = shortLegHero
          ? [[0, 0.03, 0], [0, -0.14, -0.02], [0, -0.31, 0.0]]
          : [[0, 0.03, 0], [0, -0.18, -0.035], [0, -0.34, -0.01], [0, -0.46, 0.01]];
        const radFn = shortLegHero
          ? (t) => 0.088 * (1 - 0.25 * t)
          : (t) => 0.082 * (1 - 0.34 * t) + 0.010 * Math.sin(t * Math.PI * 1.6);
        const legMesh = new THREE.Mesh(createTaperedTube(pts, radFn, 16, 12, true), legMat);
        legMesh.castShadow = true;
        g.add(legMesh);

        // 圆润髋关节球帽，避免跨步或滑板站姿时大腿顶部出现平切面
        const hipCap = new THREE.Mesh(
          new THREE.SphereGeometry(shortLegHero ? 0.090 : 0.084, 14, 10),
          legMat,
        );
        hipCap.position.set(0, 0.03, 0);
        g.add(hipCap);

        const end = pts[pts.length - 1];
        const shoe = createSculptedShoe(shoeMat, soleMat, shortLegHero ? 0.96 : 1.0);
        shoe.position.set(0, end[1] - 0.06, end[2] - 0.01);
        g.add(shoe);
        return g;
      };
      this.legL = buildSculptLeg(-1);
      this.legR = buildSculptLeg(1);
      this.riderGroup.add(this.legL, this.legR);
    } else {
      const shoeGeo = new THREE.BoxGeometry(0.13, 0.09, 0.20);
      this.legL = new THREE.Group();
      this.legL.position.set(-legX, 0.04, 0);
      const thighL = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.42, 8, 14), legMat);
      thighL.position.y = -0.23;
      const shoeL = new THREE.Mesh(shoeGeo, shoeMat);
      shoeL.position.set(0, -0.47, -0.05);
      this.legL.add(thighL, shoeL);
      this.riderGroup.add(this.legL);

      this.legR = new THREE.Group();
      this.legR.position.set(legX, 0.04, 0);
      const thighR = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.42, 8, 14), legMat);
      thighR.position.y = -0.23;
      const shoeR = new THREE.Mesh(shoeGeo, shoeMat);
      shoeR.position.set(0, -0.47, -0.05);
      this.legR.add(thighR, shoeR);
      this.riderGroup.add(this.legR);
    }

    // Adjust limb rest poses for non-bicycle vehicles
    if (this.riderStance === 'skate') {
      // 滑板/浮板：髋关节始终锚定在骨盆内，通过前后迈腿角度稳踩板面，彻底杜绝腿根脱节
      const legY = shortLegHero ? -0.01 : 0.045;
      this.legL.position.set(-legX * 0.92, legY, -0.04);
      this.legL.rotation.x = 0.34;
      this.legR.position.set(legX * 0.92, legY, 0.01);
      this.legR.rotation.x = -0.34;
      this.armL.rotation.z = 0.38;
      this.armR.rotation.z = -0.38;
    } else if (this.riderStance === 'moto') {
      this.legL.position.set(-0.20, 0.04, 0.04);
      this.legL.rotation.x = 0.35;
      this.legR.position.set(0.20, 0.04, 0.04);
      this.legR.rotation.x = 0.35;
    } else if (this.riderStance === 'cockpit') {
      // 飞行器座舱：双腿收在机身内避免穿模
      this.legL.visible = false;
      this.legR.visible = false;
    }

    // 明星角色专属配件：裙摆、警徽、背带、闪电尾巴……
    // 放在四肢之后、影盘之前 —— 它们要覆盖在躯干上，但仍在 riderGroup 里，
    // 所以倾身、跳跃、挥舞手臂时都跟着动。
    if (isHero && !model) {
      buildHeroGear(riderCfg, this.riderGroup);
      // 价格档的做工细节：3★ 起金属扣 / 4★ 肩线 / 5★ 悬浮宝石
      // 注意签名是 ({ head, riderGroup, root })：只传 riderGroup 会让 2★ 以上
      // 角色（尼克 / 白雪 / 蜘蛛侠 / 奥特曼 / 艾莎）在 head.add() 处直接抛错，
      // 整局启动失败（#9 改签名时漏改了这里）。
      buildHeroPremium(riderCfg, {
        head: this.headGroup,
        riderGroup: this.riderGroup,
        root: this.groundFx,
      });
    }

    // 绝招常驻气场：光点 / 光环 / 角色小标志物。
    // 初始不可见（见 heroFx.js），因此商店静态缩略图不会多出光点。
    this.flair = buildHeroFlair(this.fx);
    if (this.flair) this.riderGroup.add(this.flair.group);

    // 高价位角色的轮廓补光 + 地面光环
    this._buildPremiumAura(this.fx?.tier || 1);

    this._poseCyclist();

    // Companion Pet
    this.pet = buildPet(petCfg);
    this.petFacing = null;
    this.petLift = 0;
    this.petTuck = 0;
    this.petAnchor.add(this.pet.root);
    this.petAnchor.position.set(1.05, 1.85, 0.15);

    // 宠物施法用的冰环：平时隐藏，triggerPetCast() 时从宠物脚下炸开一圈。
    // 挂在 petAnchor 上，会跟着宠物俯冲的轨迹一起走。
    const castRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.05, 8, 20),
      new THREE.MeshBasicMaterial({
        color: 0xbdf3ff,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    castRing.rotation.x = Math.PI / 2;
    castRing.visible = false;
    this.petAnchor.add(castRing);
    this.petCastRing = castRing;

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

  _poseCyclist() {
    if (!this.cyclingLegs) return;
    for (let i = 0; i < 2; i++) {
      const pedal = this.vehicle.pedals[i];
      pedal.rotation.x = -this.crankGroup.rotation.x;
      this.cyclingLegs[i].pose(pedal, this.riderGroup);
      this.gripPoses[i]();
    }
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

  /**
   * 小绝招：只让常驻气场爆一下，动作保持普通欢呼。
   * 每次首次答对都会触发，所以必须轻、短、不打扰读题。
   */
  triggerFlair() {
    if (this.flair) this.flair.pulse = 0.55;
  }

  /**
   * 完整绝招：换一套专属动作（十字光线 / 甩尾 / 提裙……），气场同步爆发。
   * 只负责姿势与气场，镜头/粒子由 World3D 与 VfxSystem 负责。
   */
  triggerUltimate() {
    const fx = this.fx;
    this.ultPose = fx?.pose || 'cheer';
    this.ultTimer = 1.2;
    this.cheerTimer = Math.max(this.cheerTimer, 1.15);
    this.petSpinTimer = 1.1;
    if (this.flair) this.flair.pulse = 0.9;
  }

  triggerWobble() {
    this.wobbleTimer = 0.75;
    // 答错立刻收招，撞一下不该还在摆绝招姿势
    this.ultTimer = 0;
  }

  /**
   * 宠物施放冰冻光圈：从骑手肩侧俯冲向前，甩出一圈冰蓝光环。
   * 弹道本身由 DuelUI 的 DOM 层负责（分屏两半各是一块画布，
   * 真实 3D 弹体飞不过中线），这里只做「是谁放的」这个动作。
   */
  triggerPetCast() {
    this.petCastTimer = 0.8;
    this.petSpinTimer = 0; // 施法优先，压掉欢呼转圈
    if (this.petCastRing) this.petCastRing.visible = true;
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

  update(dt, time, {
    rearView = false, wingsOpen = false, cruising = false,
    speed = 16, lateralVel = 0, fever = false, showcase = false, dashing = false, reduced = false,
  }) {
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

    // Spin wheels, pedals, propellers & thrusters
    const spinRate = showcase ? 2.2 : speed * 0.42;
    this.wheelAngle += spinRate * dt;
    for (const w of this.wheels) {
      w.rotation.x = -this.wheelAngle * (this.vehicle?.type === 'skateboard' ? 2.6 : 1);
    }
    if (this.crankGroup) {
      this.crankGroup.rotation.x = -this.wheelAngle * 0.65;
    }
    if (this.pinwheel) {
      this.pinwheel.rotation.z -= (showcase ? 4 : speed * 0.85) * dt;
    }
    if (this.streamers) {
      this.streamers.forEach((st) => {
        st.mesh.rotation.y = Math.sin(time * (fever ? 22 : 14) + st.side) * (fever ? 0.35 : 0.22);
        st.mesh.rotation.x = 0.08 + Math.cos(time * 12 + st.side) * 0.12;
      });
    }
    if (this.propellers) {
      for (const p of this.propellers) {
        p.mesh.rotation[p.axis || 'z'] += (showcase ? p.speed * 0.5 : p.speed * (0.7 + speed * 0.04)) * dt;
      }
    }
    if (this.thrusters) {
      const thrustScale = showcase ? 0.55 : (fever || dashing ? 1.45 : Math.min(1.15, 0.5 + speed * 0.03));
      for (const th of this.thrusters) {
        const flick = thrustScale * (0.85 + Math.sin(time * 38) * 0.22);
        th.scale.set(0.95, 0.95, Math.max(0.25, flick));
      }
    }

    // Pedaling legs synced to crank (bike) or carving/hovering posture (skateboard/hoverboard/moto)
    const pAngle = this.wheelAngle * 0.65;
    if (this.riderStance === 'sit' && !this.cyclingLegs) {
      const c = Math.cos(pAngle);
      const sn = Math.sin(pAngle);
      this.legL.position.y = 0.04 + c * 0.12;
      this.legL.rotation.x = sn * 0.35;
      this.legR.position.y = 0.04 - c * 0.12;
      this.legR.rotation.x = -sn * 0.35;
    } else if (this.riderStance === 'skate') {
      const surf = Math.sin(time * (fever ? 9 : 5)) * 0.06;
      this.legL.rotation.x = 0.34 + surf;
      this.legR.rotation.x = -0.34 - surf;
    }

    // Smooth banking into turns (flyers & boards bank more expressively!)
    const bankMul = (this.hoverHeight > 0 || this.riderStance === 'skate') ? 0.056 : 0.042;
    const bankMax = (this.hoverHeight > 0) ? 0.46 : 0.34;
    const targetLean = THREE.MathUtils.clamp(-lateralVel * bankMul, -bankMax, bankMax);
    this.lean = damp(this.lean, targetLean, 10, dt);

    // Wobble on gentle wrong hint
    let wobbleZ = 0;
    if (this.wobbleTimer > 0) {
      this.wobbleTimer = Math.max(0, this.wobbleTimer - dt);
      wobbleZ = Math.sin(this.wobbleTimer * 28) * 0.14 * this.wobbleTimer;
    }

    const hoverBob = this.hoverHeight > 0
      ? this.hoverHeight + Math.sin(time * (fever ? 6.5 : 3.8)) * this.hoverAmp
      : 0;
    this.bikeBody.position.y = this.jumpY + hoverBob;
    this.bikeBody.rotation.z = this.lean + wobbleZ;
    const wheeliePitch = dashing && this.jumpY <= 0.05 ? 0.22 : 0;
    const basePitch = this.jumpY > 0.05 ? THREE.MathUtils.clamp(this.jumpVy * 0.032, -0.22, 0.32) : wheeliePitch;
    // Interpolate across the 2π seam without unwinding the entire stunt on landing.
    const pitch = this.bikeBody.rotation.x;
    const wrapped = Math.atan2(Math.sin(pitch), Math.cos(pitch));
    // Spin around the frame, not the tyre contact point. A smooth start and
    // finish keep the rider and the bike together without changing collisions.
    const turn = !reduced && this.flipAngle > 0
      ? THREE.MathUtils.smoothstep(this.flipAngle, 0, Math.PI * 2) * Math.PI * 2 : 0;
    this.bikeBody.rotation.x = turn ? -turn : damp(wrapped, basePitch, 12, dt);
    const pivot = .85;
    this.bikeBody.position.y += pivot * (1 - Math.cos(turn));
    this.bikeBody.position.z = pivot * Math.sin(turn);
    if (this.frontSteer) {
      this.frontSteer.rotation.y = -this.lean * 0.7;
    }

    // Squash & stretch
    const invSq = 1 / Math.sqrt(this.squash);
    this.bikeBody.scale.set(invSq, this.squash, invSq);

    // Shadow shrinks slightly when jumping high or hovering
    const shadowScale = Math.max(0.45, 1 - (this.jumpY + this.hoverHeight * 0.4) * 0.14);
    this.shadowDisc.scale.setScalar(shadowScale);
    this.shadowDisc.material.opacity = 0.46 * shadowScale ** 2;

    // Subtle pedaling torso rhythm + aero crouch when dashing
    this.riderGroup.rotation.z = damp(this.riderGroup.rotation.z, Math.sin(pAngle) * (showcase ? 0.02 : 0.05), 10, dt);
    // Absorb landings at the hips and counterbalance the frame in turns.
    const tuck = reduced ? 0 : Math.max(0, 1-this.squash)*.95 + Math.min(this.jumpY*.06, .12);
    const crouchTilt = this.riderStance === 'moto' ? -0.18 : 0;
    this.riderGroup.rotation.x = damp(this.riderGroup.rotation.x, crouchTilt - tuck - (dashing ? .14 : 0), 10, dt);

    this._poseCyclist();

    // 3D dizzy stars halo on bump/wobble
    if (this.dizzyRing) {
      this.dizzyRing.visible = this.wobbleTimer > 0.05;
      if (this.dizzyRing.visible) {
        this.dizzyRing.rotation.y = time * 8;
        this.dizzyRing.position.y = 1.24 + Math.sin(time * 16) * 0.04;
      }
    }

    // 绝招动作优先于普通欢呼：十字光线 / 甩尾 / 提裙 / 甩臂各有自己的角度。
    // 减弱动效时不摆动手臂，只停在目标姿势。
    if (this.ultTimer > 0) {
      this.ultTimer = Math.max(0, this.ultTimer - dt);
      const p = getUltPose(this.ultPose);
      const wave = reduced ? 0 : Math.sin(this.ultTimer * 18) * (p.wave || 0.1);
      this.armL.rotation.x = damp(this.armL.rotation.x, p.armLX + wave, 12, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, p.armRX - wave, 12, dt);
      this.armL.rotation.z = damp(this.armL.rotation.z, p.armLZ, 12, dt);
      this.armR.rotation.z = damp(this.armR.rotation.z, p.armRZ, 12, dt);
      this.headGroup.rotation.y = damp(
        this.headGroup.rotation.y,
        p.headY + (reduced ? 0 : Math.sin(this.ultTimer * 9) * 0.12),
        10, dt,
      );
      this.headGroup.rotation.z = damp(
        this.headGroup.rotation.z,
        p.headZ + (reduced ? 0 : Math.sin(this.ultTimer * 11) * 0.06),
        10, dt,
      );
    } else if (this.cheerTimer > 0) {
      this.cheerTimer = Math.max(0, this.cheerTimer - dt);
      const cWave = Math.sin(this.cheerTimer * 14) * 0.22;
      this.armL.rotation.x = damp(this.armL.rotation.x, -1.65 + cWave, 14, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, -1.65 - cWave, 14, dt);
      this.armL.rotation.z = damp(this.armL.rotation.z, 0, 12, dt);
      this.armR.rotation.z = damp(this.armR.rotation.z, 0, 12, dt);
      this.headGroup.rotation.y = Math.sin(this.cheerTimer * 10) * 0.42;
      this.headGroup.rotation.z = Math.sin(this.cheerTimer * 10) * 0.14;
    } else {
      this.armL.rotation.x = damp(this.armL.rotation.x, 0, 10, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, 0, 10, dt);
      this.armL.rotation.z = damp(this.armL.rotation.z, 0, 10, dt);
      this.armR.rotation.z = damp(this.armR.rotation.z, 0, 10, dt);
      this.headGroup.rotation.y = damp(
        this.headGroup.rotation.y,
        -this.lean * 0.55 + (reduced ? 0 : Math.sin(time * 1.4) * 0.035),
        8, dt,
      );
      this.headGroup.rotation.z = damp(this.headGroup.rotation.z, reduced ? 0 : -this.lean * .42, 8, dt);
    }

    // 快合慢开；有独立眼睑的骑手不再缩放眼球。GLB 保持原来的眨眼接口。
    if (this.eyes.length) {
      const blinkT = (time + 0.9) % 4.2;
      const close = reduced ? 0 : THREE.MathUtils.smoothstep(blinkT, 0, 0.065)
        - THREE.MathUtils.smoothstep(blinkT, 0.083, 0.21);
      for (const eye of this.eyes) {
        if (eye.userData.blink) eye.userData.blink(close);
        else eye.scale.y = 1 - close * 0.92;
      }
    }

    // Subtle rider breathing & ear bounce
    this.headGroup.position.y = (this.headBaseY ?? 0.78) - tuck*.38 + Math.sin(time * (fever ? 14 : 8)) * 0.025;
    this.ears.forEach((ear, idx) => {
      const ud = ear.userData || {};
      if (ud.heroEar) {
        // 明星角色的耳朵（狐狸、皮卡丘）是硬的、不能前后翻：
        // 动物耳那套 0.24 的前倾角会把皮卡丘的长耳甩成两根天线。
        const swing = reduced && this.riderCfg.model ? 0 : (this.riderCfg.earSwing ?? 0.07);
        ear.rotation.x = ud.baseX + Math.sin(time * (fever ? 15 : 9) + idx) * swing;
      } else if (ud.droop) {
        // 垂耳兔：耳朵挂在盔沿两边，只能轻轻晃 —— 用动物耳那套 0.24
        // 前倾会把它们翻到脸前去。绕 z 也跟着呼吸摆一点。
        ear.rotation.x = ud.baseX + Math.cos(time * (fever ? 9 : 5) + idx) * 0.06;
        ear.rotation.z = ud.baseZ + ud.side * Math.sin(time * (fever ? 7 : 4) + idx * 1.3) * 0.07;
      } else if (ud.type === 'short') {
        // 侏儒兔的短耳几乎不摆，只抖一下 —— 短耳朵大幅度摆会像两粒球在跳
        const twitch = Math.max(0, Math.sin(time * (fever ? 4 : 2.6) + idx * 1.7) - 0.92) * 4;
        ear.rotation.x = ud.baseX + Math.sin(time * (fever ? 11 : 7) + idx) * 0.06 + twitch * 0.05;
      } else if (ud.bunnyEar) {
        // 兔子立耳（也覆盖了 hero 之外的所有动物）：随风后仰 + 偶尔一抖。
        // 姿态从 baseX/baseZ 起算，不再套 0.24 —— 兔耳根在盔顶，
        // 固定前倾 0.24 会让两只耳朵趴在头盔上。
        const twitch = Math.max(0, Math.sin(time * (fever ? 4.2 : 2.4) + idx * 1.9) - 0.9) * 5;
        const windBack = Math.min(0.16, speed * 0.004) + (fever ? 0.08 : 0);
        ear.rotation.x = ud.baseX + windBack + Math.sin(time * (fever ? 14 : 8) + idx) * 0.1 + twitch * 0.06;
        ear.rotation.z = ud.baseZ - ud.side * Math.sin(time * (fever ? 6 : 3.6) + idx) * 0.05;
      } else {
        ear.rotation.x = 0.24 + Math.sin(time * (fever ? 16 : 9) + idx) * 0.16 + (this.jumpVy * 0.025);
      }
    });

    // 兔子棉球尾：整团轻轻颠，不摆 —— 兔子尾巴本来就不会像猫那样甩
    if (this.bunnyTail) {
      this.bunnyTail.position.y = 0.16 + Math.sin(time * (fever ? 11 : 6)) * 0.012;
      this.bunnyTail.scale.setScalar(1 + Math.sin(time * (fever ? 10 : 5.5)) * 0.04);
    }

    // Flowing wind scarf（绝招时披风/围巾多翻一点，动作才有「放大招」的风压）
    const ultWind = this.ultTimer > 0 ? 0.2 : 0;
    const windAmp = (fever ? 0.34 : 0.18) + ultWind;
    const windFreq = fever ? 18 : 11;
    if (this.neckerchief) {
      const wind = Math.min(1, .18 + speed*.038 + ultWind + (fever ? .32 : 0));
      this.neckerchief.update(reduced ? 0 : time, wind, this.lean);
    }
    if (this.cape) {
      const wind = Math.min(1, speed * 0.025 + ultWind + (fever ? 0.25 : 0.08));
      this.cape.update(reduced ? 0 : time, wind);
    }
    this.scarfSegs.forEach((seg, i) => {
      seg.rotation.y = Math.sin(time * windFreq - i * 0.85) * windAmp;
      seg.rotation.x = 0.08 + Math.cos(time * windFreq * 0.7 - i * 0.6) * 0.09;
    });

    // 猫尾巴：骑快时向后飘、兴奋时甩得更欢。整条尾巴绕根部摆，
    // 不要去动每一节（那会像橡皮筋一样抖成一团）。
    if (this.catTail) {
      const wag = fever ? 0.42 : 0.22;
      this.catTail.rotation.y = Math.sin(time * (fever ? 7.5 : 3.4)) * wag;
      this.catTail.rotation.x = -0.28 - Math.min(0.35, speed * 0.012) + Math.cos(time * 2.6) * 0.07;
    }

    if (this.modelTail) {
      const wag = fever || this.ultTimer > 0 ? 0.24 : 0.14;
      this.modelTail.rotation.y = reduced ? 0 : Math.sin(time * 3.6) * wag;
      this.modelTail.rotation.x = reduced ? 0 : Math.cos(time * 2.8) * 0.05;
    }

    // Companion pet lively flight AI & emotional reactions!
    // Fly beside the shoulder on the approach, below the line of sight to pickups.
    this.petTuck = damp(this.petTuck, cruising && rearView && !wingsOpen ? 1 : 0, 9, dt);
    let petX = 1.06 - .21*this.petTuck + Math.sin(time * 2.1) * (.18 - .10*this.petTuck);
    let petY = 1.90 - .44*this.petTuck + this.jumpY * .68 + Math.sin(time * 4.2) * .14;
    let petZ = 0.08 + Math.cos(time * 2.1) * 0.16;
    let petFlipX = 0;

    if (this.petCastTimer > 0) {
      // 施放冰冻光圈：先向后收势，再猛地俯冲向前（-Z），冰环在宠物身上炸开。
      // 比欢呼转圈更「有指向性」—— 孩子一眼看出是宠物朝对面发了一招。
      this.petCastTimer = Math.max(0, this.petCastTimer - dt);
      const p = 1 - this.petCastTimer / 0.8;
      const lunge = p < 0.35
        ? -0.55 * (p / 0.35)                    // 收势（往后、往下）
        : -0.55 + 1.75 * ((p - 0.35) / 0.65);   // 俯冲向前
      petX = 0.55 - lunge * 0.28;
      petY = 1.92 - lunge * 0.22 + Math.sin(p * Math.PI) * 0.12;
      petZ = 0.06 - lunge * 0.92;
      petFlipX = Math.sin(p * Math.PI) * -0.55;
      if (this.petCastRing) {
        const rp = Math.max(0, (p - 0.32) / 0.68);
        this.petCastRing.visible = rp > 0 && rp < 1;
        this.petCastRing.scale.setScalar(0.7 + rp * 3.2);
        this.petCastRing.material.opacity = 0.9 * (1 - rp);
        this.petCastRing.position.set(0, -0.1, -0.25 - rp * 0.6);
      }
    } else if (this.petSpinTimer > 0) {
      // 答对欢呼：开心绕骑手飞行一圈 + 空翻！
      this.petSpinTimer = Math.max(0, this.petSpinTimer - dt);
      const prog = 1 - this.petSpinTimer / 1.1;
      const a = prog * Math.PI * 2;
      petX = Math.cos(a) * 1.18;
      petZ = Math.sin(a) * 1.18;
      petY += 0.36 + Math.sin(prog * Math.PI) * 0.25;
      petFlipX = prog * Math.PI * 2;
    } else if (this.wobbleTimer > 0) {
      // 撞栏安慰：飞近骑手肩膀贴贴安慰
      petX = damp(this.petAnchor.position.x, 0.72, 8, dt);
      petY = 1.82 + Math.sin(time * 10) * 0.08;
    } else if (this.petCastRing) {
      this.petCastRing.visible = false;
    }
    // Lift clear of the unfolding wing. Stay close to the rider's lane at a question.
    // Take the outside line while the bike is airborne, before the wingtip opens.
    this.petLift = damp(this.petLift, wingsOpen ? 1 : 0, wingsOpen ? 16 : 10, dt);
    this.petAnchor.position.set(petX + (.4 + Math.min(.34, this.jumpY*.13))*this.petLift,
      petY + .77*this.petLift, petZ);

    // Flat companions travel facing the player. Streamlined pets only turn to
    // celebrate, then face down the track again. Respect the garage and front camera.
    const facePlayer = rearView && !this.petCastTimer && (this.pet.id === 'star' ||
      this.pet.id === 'cloud' || this.pet.id === 'robo' || wingsOpen || this.wobbleTimer > 0);
    const glance = reduced ? 0 : THREE.MathUtils.smoothstep(Math.sin(time*.9), .54, 1);
    const yaw = facePlayer ? Math.PI - .24 - glance*.47 : .4*glance;
    this.petFacing = reduced || this.petFacing == null ? yaw : damp(this.petFacing, yaw, 7, dt);
    this.pet.root.rotation.y = this.petFacing + (reduced ? 0 : Math.sin(time * 1.7) * .12);
    this.pet.root.rotation.z = damp(this.pet.root.rotation.z,
      this.lean * .7 + (reduced ? 0 : Math.sin(time*2.4)*.1 + glance*.16), 8, dt);
    this.pet.root.rotation.x = petFlipX || (facePlayer ? -.16 : dashing ? -.22 : Math.sin(time*3.1)*.06);

    const phase = time % 3.7;
    const blink = !reduced && phase < .14 ? .92*Math.sin(phase/.14*Math.PI) : 0;
    const happy = this.pet.smileEyes && (wingsOpen || this.petSpinTimer > 0);
    if (this.pet.smileEyes) this.pet.smileEyes.visible = happy;
    for (const eye of this.pet.blinkEyes ?? []) {
      eye.visible = !happy;
      eye.scale.y = 1 - blink;
    }
    if (this.pet.tail) {
      this.pet.tail.rotation.y = Math.sin(time * (fever ? 11 : 6.2)) * 0.38;
      this.pet.tail.rotation.x = Math.cos(time * 3.2) * 0.12;
    }
    if (this.pet.ears) {
      this.pet.ears.forEach((ear, i) => {
        const twitch = Math.max(0, Math.sin(time * 2.6 + i * 1.7) - 0.92) * 6;
        ear.rotation.z = -ear.userData.side * 0.26 - twitch * 0.18;
      });
    }
    if (this.pet.wings) {
      this.pet.wings.forEach((w) => {
        const wSpd = (w.speed || 24) * (fever ? 1.35 : 1);
        const wAmp = w.amp || 0.55;
        w.mesh.rotation.z = w.side * (0.35 + Math.sin(time * wSpd) * wAmp);
      });
    }
    if (this.pet.orbiters) {
      this.pet.orbiters.forEach((orb) => {
        orb.rotation.y = time * (fever ? 4.5 : 2.2);
      });
    }
    if (this.pet.antenna) {
      this.pet.antenna.rotation.y = time * 4.5;
    }
    if (this.pet.aura) {
      this.pet.aura.visible = fever || dashing;
      if (this.pet.aura.visible) {
        const sc = 0.92 + Math.sin(time * 12) * 0.14;
        this.pet.aura.scale.setScalar(sc);
      }
    }
    if (this.pet.flame) {
      this.pet.flame.visible = fever || dashing;
      if (this.pet.flame.visible) {
        const fl = 0.8 + Math.sin(time * 36) * 0.35;
        this.pet.flame.scale.set(0.85, fl, 0.85);
      }
    }

    if (this.rocketFlames) {
      this.rocketFlames.visible = dashing;
      if (dashing) {
        const flick = 0.85 + Math.sin(time * 42) * 0.28;
        this.rocketFlames.scale.set(0.78, 0.78, flick);
      }
    }

    // 常驻气场 / 小绝招的脉冲。放最后：它挂在 riderGroup 上，跟随跳跃与倾身。
    if (this.flair) updateHeroFlair(this.flair, dt, time, { reduced, fever });
  }
}

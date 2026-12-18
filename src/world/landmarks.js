import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvasTexture } from './toon.js';

// 地标只做一次静态合批。远景单独混入薄雾，不能再套一遍赛道尽头的浓雾。
function landmark(theme) {
  const parts = [];
  const haze = new THREE.Color(theme.fogColor);
  function add(geometry, color, x, y, z = 0, roll = 0) {
    geometry.rotateZ(roll).translate(x, y, z);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const rgb = new THREE.Color(color).lerp(haze, 0.18);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  }
  const block = (w, h, d, ...rest) => add(new THREE.BoxGeometry(w, h, d), ...rest);
  const finish = () =>
    new THREE.Mesh(
      mergeGeometries(parts),
      new THREE.MeshLambertMaterial({
        fog: false,
        vertexColors: true,
        emissive: haze.clone().multiplyScalar(0.14),
      }),
    );
  return { add, block, finish };
}

function balloon(theme, tint) {
  const { add, block, finish } = landmark(theme);
  const profile = [
    [1, -5.6],
    [1.6, -4.7],
    [3.85, -1.6],
    [4.36, 0.65],
    [4.1, 2.5],
    [3.3, 3.8],
    [1.95, 4.7],
    [0, 5.04],
  ];
  const span = Math.PI / 6;
  for (let i = 0; i < 12; i++) {
    const g = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      4,
      i * span,
      span,
    );
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const radius = 1 + 0.045 * Math.sin(Math.PI * g.attributes.uv.getX(k));
      pos.setXYZ(k, pos.getX(k) * radius, pos.getY(k), pos.getZ(k) * radius);
    }
    g.computeVertexNormals();
    add(g, i % 2 ? 0xffeed1 : tint, 0, 0);
  }
  for (const x of [-1, 1]) block(0.105, 2, 0.105, 0x76422c, x, -6.42);
  block(1.96, 1.45, 1.96, 0x975537, 0, -7.8);
  block(2.16, 0.26, 2.16, 0xffb032, 0, -7.13);
  return finish();
}

function palace(theme) {
  const { add, block, finish } = landmark(theme);
  block(36, 16, 11, 0xe88890, 0, 8, -2);
  for (const [x, h, r, tint] of [
    [0, 32, 6, 0xd83867],
    [-13, 22, 4.6, 0x259b99],
    [13, 22, 4.6, 0x259b99],
    [-7, 16, 3.4, 0xec9c37],
    [7, 16, 3.4, 0xec9c37],
  ]) {
    const z = Math.abs(x) === 7 ? 7 : 1;
    add(new THREE.CylinderGeometry(r, r * 1.07, h, 14), 0xffdebd, x, h / 2, z);
    for (const v of [h - 0.9, h * 0.55])
      add(new THREE.CylinderGeometry(r * 1.12, r * 1.09, 1.3, 14), 0xffab67, x, v, z);
    add(new THREE.ConeGeometry(r * 1.32, r * 2.38, 16), tint, x, h + r * 1.19, z);
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      add(
        new THREE.SphereGeometry(r * 0.233, 8, 5),
        0xfff5eb,
        x + r * 1.075 * Math.cos(a),
        h + 0.04,
        z + r * 1.075 * Math.sin(a),
      );
    }
    block(0.26, 3, 0.26, 0xffddac, x, h + r * 2.38 + 0.85, z);
    block(r * 0.78, 1.58, 0.13, 0xed3a56, x + r * 0.39, h + r * 2.38 + 1.5, z);
    for (const s of [-1, 1]) {
      const pane = new THREE.CapsuleGeometry(0.65, h * 0.11, 3, 6);
      add(pane, 0x79415c, x + s * r * 0.41, h * 0.756, z + r * 0.93);
    }
  }
  return finish();
}

function wheel(theme, group) {
  const frame = landmark(theme);
  for (const side of [-1, 1]) frame.block(0.95, 30, 0.91, 0x344e71, -51 + side * 6, 13, -121, side * 0.41);
  group.add(frame.finish());
  const { add, block, finish } = landmark(theme);
  for (const r of [15, 17]) add(new THREE.TorusGeometry(r, 0.38, 6, 60), 0xe97931, 0, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const x = 17 * Math.cos(a),
      y = 17 * Math.sin(a);
    block(0.19, 16, 0.25, 0xe5d5af, x / 2, y / 2, 0, a - Math.PI / 2);
    add(new THREE.SphereGeometry(1.48, 10, 7), [0xeb3c44, 0xff9a29, 0x22b191, 0x388edd][i % 4], x, y, 0.8);
    add(new THREE.SphereGeometry(0.74, 7, 6), 0xffefaf, x, y, 2.04);
  }
  add(new THREE.CylinderGeometry(2.4, 2.4, 2, 20).rotateX(Math.PI / 2), 0xf69445, 0, 0, 1);
  const rim = finish();
  rim.position.set(-51, 26, -120);
  group.add(rim);
  return (t) => {
    rim.rotation.z = t * 0.072;
  };
}

function airship(theme) {
  const { add, block, finish } = landmark(theme);
  const hull = new THREE.SphereGeometry(4.5, 32, 16).scale(2.34, 0.94, 1);
  add(hull, 0xffb64f, 0, 0);
  for (const s of [-1, 1]) {
    add(new THREE.TorusGeometry(4.06, 0.32, 7, 28).rotateY(Math.PI / 2), 0xfff3d1, s * 3.75, 0);
    block(3.9, 1.85, 0.33, 0x24738d, -8.7, 2.33 * s, 0, -0.49 * s);
  }
  block(5, 1.41, 1.4, 0x245777, 0, -4.46);
  for (let i = -2; i <= 2; i++) block(0.64, 0.49, 0.12, 0xffecad, i * 0.88, -4.39, 0.72);
  return finish();
}

function planet() {
  const g = new THREE.Group();
  const map = makeCanvasTexture(512, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    for (const [at, col] of [
      [0, '#342576'],
      [0.38, '#8478ed'],
      [0.52, '#ed9dc4'],
      [0.63, '#9767cb'],
      [1, '#2a174f'],
    ])
      grad.addColorStop(at, col);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 128; i++) {
      ctx.strokeStyle = i % 3 ? '#ffffff18' : '#39187235';
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) ctx.lineTo(x, 2 * i + 2.6 * Math.sin((x / w) * Math.PI * 4 + i * 0.13));
      ctx.stroke();
    }
  });
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(13.4, 40, 24),
    new THREE.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0x997aaf,
      fog: false,
      roughness: 0.94,
    }),
  );
  g.add(ball);
  for (const [r, w, c] of [
    [17, 4, 0x8be5fc],
    [21.45, 0.72, 0xffdda5],
    [22.7, 0.35, 0xfffdea],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r, r + w, 80),
      new THREE.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity: 0.69,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    ring.rotation.x = 1.27;
    g.add(ring);
  }
  g.rotation.z = 0.37;
  g.position.set(76, 46, -181);
  return g;
}

export function createHorizonBackdrop(theme) {
  const group = new THREE.Group(),
    anims = [];
  const style = theme.propStyle;
  if (style === 'space') {
    const system = planet();
    group.add(system);
    anims.push((t) => {
      system.children[0].rotation.y = t * 0.036;
    });
  } else if (style === 'town') {
    anims.push(wheel(theme, group));
    const ship = airship(theme);
    ship.position.set(0, 44, -154);
    group.add(ship);
    anims.push((time) => {
      ship.position.x = 17 + Math.sin(time * 0.061) * 46;
      ship.position.y = 44 + Math.cos(time * 0.25) * 1.55;
    });
    // 暮色中的钟楼与街区屋顶。
    const { add, block, finish } = landmark(theme);
    for (let i = 0; i < 21; i++) {
      const x = 18 + i * 5.4,
        h = 8 + 5 * Math.cos(i * 2.6) + 4 * Math.sin(i * 0.6);
      block(5.38, h, 6, [0xc68559, 0xf2b96b, 0xce7e69, 0xd8c28c][i % 4], x, h / 2, -136);
      add(new THREE.ConeGeometry(4, 3, 4).rotateY(Math.PI * 0.25), 0x914444, x, h + 1.48, -136);
      for (const s of [-1, 1]) block(0.91, 1.65, 0.1, 0xffedba, x + s, h - 1.75, -132.94);
    }
    block(9, 27, 8, 0xd17946, 49, 13.5, -121);
    block(10, 1.1, 9, 0xffd38c, 49, 27, -121);
    add(new THREE.ConeGeometry(7.2, 13, 4).rotateY(Math.PI / 4), 0x2d6773, 49, 34, -121);
    add(new THREE.CircleGeometry(3.3, 28), 0xfff5d4, 49, 22, -116.92);
    block(0.32, 2.7, 0.14, 0x293352, 49, 23, -116.83);
    block(2.1, 0.3, 0.14, 0x293352, 49.9, 22, -116.83, -0.23);
    group.add(finish());
  } else {
    if (style === 'candy') {
      const castle = palace(theme);
      castle.position.set(56, 0, -132);
      group.add(castle);
    } else {
      const arcMap = makeCanvasTexture(8, 128, (ctx, w, h) => {
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        ['#ea666400', '#f37970', '#ffc95e', '#ffee87', '#6bdda1', '#67b5f8', '#9d86e000'].forEach((c, i) =>
          grad.addColorStop(i / 6, c),
        );
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      });
      const arcGeo = new THREE.RingGeometry(75, 87, 72, 1, 0, Math.PI);
      const { position, uv } = arcGeo.attributes;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, 0.5, 1 - (Math.hypot(position.getX(i), position.getY(i)) - 75) / 12);
      const arc = new THREE.Mesh(
        arcGeo,
        new THREE.MeshBasicMaterial({
          map: arcMap,
          transparent: true,
          opacity: 0.34,
          fog: false,
          depthWrite: false,
        }),
      );
      arc.position.set(45, -16, -204);
      group.add(arc);
    }
    const specs =
      style === 'forest'
        ? [
            [-65, 32, -138, 0xf44e34],
            [58, 42, -156, 0x287fbf],
          ]
        : [
            [-48, 33, -143, 0xd93072],
            [-76, 25, -128, 0x21a99e],
          ];
    for (const [x, y, z, tint] of specs) {
      const b = balloon(theme, tint);
      b.position.set(x, y, z);
      group.add(b);
      anims.push((t) => {
        b.position.y = y + Math.sin(t * 0.47 + x) * 1.2;
        b.position.x = x + Math.sin(t * 0.09) * 5;
      });
    }
  }
  return { group, anims };
}

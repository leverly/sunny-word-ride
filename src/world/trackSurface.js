import * as THREE from 'three';
import { makeCanvasTexture, ROAD_WIDTH, LANE_X } from './toon.js';

// 纹理只在切换主题时生成。纵向按真实里程平铺，虚线与路肩节奏在四条赛道保持一致。
export const STRIPE_LENGTH = 7.5;
const css = (n) => `#${n.toString(16).padStart(6, '0')}`;
const xAt = (x, w) => (0.5 + x / ROAD_WIDTH) * w;

function grain(ctx, w, h, amount, random) {
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = (random() + random() - 1) * amount;
    img.data[i] += d;
    img.data[i + 1] += d;
    img.data[i + 2] += d;
  }
  ctx.putImageData(img, 0, 0);
}

function roadPaint(ctx, w, h, theme, random) {
  const { propStyle: style } = theme;
  ctx.fillStyle = css(theme.roadColor);
  ctx.fillRect(0, 0, w, h);
  // 同一车道内的两道压痕保持低反差，不和三条分隔线争夺注意力。
  for (const x of LANE_X) {
    for (const side of [-1, 1]) {
      const cx = xAt(x + side * 0.68, w);
      const roll = ctx.createLinearGradient(cx - 41, 0, cx + 41, 0);
      roll.addColorStop(0, '#20283700');
      roll.addColorStop(0.5, '#20283721');
      roll.addColorStop(1, '#20283700');
      ctx.fillStyle = roll;
      ctx.fillRect(cx - 41, 0, 82, h);
    }
  }
  if (style === 'town') {
    // 交错石砖，接缝和迎光边分两次画。
    const row = h / 16;
    for (let i = 0; i < 16; i++) {
      for (let x = (i % 2) * 40 - 80; x < w; x += 80) {
        ctx.fillStyle = `rgba(211,196,180,${random() * 0.07})`;
        ctx.fillRect(x, i * row, 80, row);
        ctx.strokeStyle = '#1d223640';
        ctx.strokeRect(x, i * row, 80, row);
        ctx.fillStyle = '#eef5ff32';
        ctx.fillRect(x + 1, i * row + 1, 78, 1);
      }
    }
  } else if (style === 'space') {
    for (let i = 0; i < 440; i++) {
      ctx.strokeStyle = `rgba(142,217,255,${random() * 0.14})`;
      const x = w * random(),
        y = h * random();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + random() * 8, y + random() * 108);
      ctx.stroke();
    }
  } else if (style === 'candy') {
    // 巧克力压纹只落在外沿。
    ctx.strokeStyle = '#ffdbb638';
    ctx.lineWidth = 2;
    for (const x of [16, w - 16]) {
      ctx.beginPath();
      for (let y = 0; y <= h; y += 4) ctx.lineTo(x + Math.cos((y * Math.PI * 16) / h) * 7, y);
      ctx.stroke();
    }
  }
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  for (const t of [0, 1]) shade.addColorStop(t, '#20233861');
  shade.addColorStop(0.075, '#17273700');
  shade.addColorStop(0.925, '#17273700');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = style === 'space' ? '#d9faff' : '#fffcec';
  const line = (0.17 * w) / ROAD_WIDTH;
  for (let i = 1; i < LANE_X.length; i++) {
    const x = xAt((LANE_X[i - 1] + LANE_X[i]) / 2, w);
    ctx.beginPath();
    ctx.roundRect(x - line / 2, h * 0.08, line, h * (3.2 / STRIPE_LENGTH), 2);
    ctx.fill();
  }
  for (const s of [-1, 1]) ctx.fillRect(xAt(s * (ROAD_WIDTH / 2 - 0.42), w) - 5, 0, 10, h);
  grain(ctx, w, h, style === 'forest' ? 23 : 12, random);
}

function borderPaint(ctx, w, h, theme, random) {
  const snow = theme.propStyle === 'space';
  for (let i = 0; i < 6; i++) {
    const y = (i * h) / 6;
    ctx.fillStyle = css(i % 2 ? theme.roadShoulderA : theme.roadShoulderB);
    ctx.fillRect(0, y, w, h / 6 + 1);
    ctx.fillStyle = '#20223b69';
    ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = '#ffffff88';
    ctx.fillRect(0, y + 2, w, 1);
  }
  const bevel = ctx.createLinearGradient(0, 0, w, 0);
  for (const [t, c] of [
    [0, '#182033af'],
    [0.12, '#38282455'],
    [0.15, '#ffffff88'],
    [0.27, '#ffffff00'],
    [0.82, '#ffffff00'],
    [1, '#1d264a94'],
  ])
    bevel.addColorStop(t, c);
  ctx.fillStyle = bevel;
  ctx.fillRect(0, 0, w, h);
  if (snow) {
    ctx.fillStyle = '#dfffff';
    ctx.fillRect(w * 0.42, 0, w * 0.16, h);
  }
  grain(ctx, w, h, 13, random);
}

function groundPaint(ctx, w, h, theme, random) {
  ctx.fillStyle = css(theme.groundColor);
  ctx.fillRect(0, 0, w, h);
  if (theme.propStyle === 'town') {
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 12; j++) {
        ctx.fillStyle = `rgba(120,86,54,${random() * 0.095})`;
        ctx.fillRect((i * w) / 12, (j * h) / 12, w / 12, h / 12);
        ctx.strokeStyle = '#59454349';
        ctx.strokeRect((i * w) / 12, (j * h) / 12, w / 12, h / 12);
      }
  } else {
    // 色斑跨越四条边界时在相邻块补画，避免骑行时每隔几米出现横缝。
    for (let i = 0; i < 60; i++) {
      const r = 22 + random() * 104,
        x = random() * w,
        y = random() * h;
      for (const dx of [-w, 0, w])
        for (const dy of [-h, 0, h]) {
          const a = x + dx,
            b = y + dy;
          if (a + r < 0 || a - r > w || b + r < 0 || b - r > h) continue;
          const cloud = ctx.createRadialGradient(a, b, 0, a, b, r);
          cloud.addColorStop(0, css(theme.groundAccent) + 'ad');
          cloud.addColorStop(1, css(theme.groundAccent) + '00');
          ctx.fillStyle = cloud;
          ctx.fillRect(a - r, b - r, r * 2, r * 2);
        }
    }
    if (theme.propStyle !== 'space') {
      for (let i = 0; i < 3500; i++) {
        const x = random() * w,
          y = random() * h;
        ctx.fillStyle = i % 2 ? '#fff49633' : '#153e4321';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 2, y + 1);
        ctx.lineTo(x + random() * 6, y - 5);
        ctx.fill();
      }
    }
  }
  grain(ctx, w, h, 12, random);
}

export function createSurfaces(theme) {
  let seed = 261;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const paint = (width, height, fn) => {
    const tex = makeCanvasTexture(width, height, (ctx, w, h) => fn(ctx, w, h, theme, random));
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  };
  const ice = theme.propStyle === 'space';
  const roadMap = paint(1024, 640, roadPaint);
  const groundMap = paint(512, 512, groundPaint);
  groundMap.wrapS = THREE.RepeatWrapping;
  const curbMap = paint(64, 640, borderPaint);
  return {
    road: new THREE.MeshStandardMaterial({ map: roadMap, roughness: ice ? 0.39 : 0.86, metalness: 0 }),
    ground: new THREE.MeshLambertMaterial({ map: groundMap, side: THREE.DoubleSide }),
    curb: new THREE.MeshStandardMaterial({
      map: curbMap,
      roughness: 0.53,
      emissiveMap: ice ? curbMap : null,
      emissive: ice ? 0x456c91 : 0,
    }),
  };
}

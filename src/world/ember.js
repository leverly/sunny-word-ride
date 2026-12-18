import { getStudioEnvMap, getWeaveBumpTex, studioMat } from './surfaces.js';
import { makeCanvasTexture } from './toon.js';

// 袖子、手套、裤子和靴子由实时骑行骨架驱动，色板对应每套服装的面料。
const palettes = {
  pikachu:   [0xffca23, 0xffce2a, 0xffca23, 0xf3b928],
  nick:      [0x99ba59, 0x59362a, 0x765a46, 0x372621],
  snowwhite: [0x467dc2, 0xffceaa, 0xffdf79, 0xb67629],
  qiqiang:   [0x334971, 0x5c362a, 0x453539, 0x382628],
  spiderman: [0xb51e2a, 0xdb2b37, 0x16345d, 0xcd2533],
  ultraman:  [0xc1cbd7, 0xa8b6c5, 0xc32a37, 0xc1cbd7],
  elsa:      [0x94e1f5, 0xffd6bf, 0x76ccdf, 0xccf3ff],
  ember: [0x743c28, 0x452727, 0x26434a, 0x552f24],
  fawn:  [0x35715d, 0xf5d4ab, 0x423f37, 0x71432b],
  lumi:  [0xe95645, 0xffead7, 0x32456a, 0xa03332],
  orion: [0x3d3a7a, 0x955f35, 0x222344, 0x4b2a49],
  jade:  [0x196e76, 0x7bcfb2, 0x183346, 0x265360],
  bao:   [0x315e4b, 0x292331, 0x282f36, 0x3d2828],
  taro:  [0xb53122, 0x492020, 0x282335, 0x4b2221],
  brine: [0x214b79, 0xb36a40, 0x1a304b, 0x512d24],
};

// 骑手的双臂要实时跟随车把。将肩部拼色、袖口和缝线画在同一条放样曲面上，
// v=1 是腕部（画布顶端），不另外悬挂会错位的圆环。
const sleeveMaps = new Map();
const panelColors = {
  nick: ['#995337', '#aac76b', '#e5d577'],
  snowwhite: ['#ffcfb4', '#376bc0', '#ffcf5e'],
  qiqiang: ['#253148', '#374f77', '#ba885a'],
  ultraman: ['#c2cdd9', '#b72838', '#e7ebed'],
  spiderman: ['#bd2033', '#17396a', '#241b32'],
  elsa: ['#9ee1f9', '#4daace', '#e4feff'],
};

function sleeveMap(id) {
  if (sleeveMaps.has(id)) return sleeveMaps.get(id);
  const [base, panel, trim] = panelColors[id];
  const map = makeCanvasTexture(256, 384, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const short = id === 'nick' || id === 'snowwhite';
    const hem = short ? 234 : 28;
    ctx.fillStyle = panel;
    ctx.fillRect(0, hem, w, h - hem);
    ctx.fillStyle = trim;
    ctx.fillRect(0, hem, w, 5);
    ctx.fillRect(0, hem + 12, w, 2);
    if (id === 'spiderman') {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, 155);
      ctx.fillRect(0, 282, w, 102);
      ctx.strokeStyle = trim;
      ctx.lineWidth = 3;
      for (const start of [0, 282]) {
        for (let x = 0; x < w; x += 32) {
          ctx.beginPath(); ctx.moveTo(x, start); ctx.lineTo(x, start + 154); ctx.stroke();
          for (let y = start + 7; y < start + 151; y += 35) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 16, y + 12, x + 32, y); ctx.stroke();
          }
        }
      }
    } else if (id === 'ultraman') {
      ctx.fillStyle = base;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath(); ctx.moveTo(i * 128, 0); ctx.lineTo(i * 128 + 64, 326);
        ctx.lineTo(i * 128 + 128, 0); ctx.fill();
      }
    } else if (id === 'qiqiang') {
      ctx.strokeStyle = '#16233d'; ctx.lineWidth = 5;
      for (const y of [96, 177, 243]) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(128, y + 36, w, y); ctx.stroke();
      }
    } else {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = id === 'snowwhite' ? '#c42336' : trim;
        ctx.beginPath();
        ctx.ellipse(i * 32 + 16, hem + 64, id === 'snowwhite' ? 9 : 5, short ? 36 : 16,
          id === 'nick' ? 0.36 : 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  sleeveMaps.set(id, map);
  return map;
}

const templates = new Map();
const pending = new Map();

export function isRiderReady(id) {
  return templates.has(id);
}

async function loadRider(id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const url = new URL(`../assets/${id}.glb`, import.meta.url);
    const [{ GLTFLoader }, { MeshoptDecoder }, bytes] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
      fetch(url, { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error(`GLB: HTTP ${response.status}`);
        return response.arrayBuffer();
      }),
    ]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(bytes, '');
    const prefix = id[0].toUpperCase() + id.slice(1);
    const head = scene.getObjectByName(`${prefix}Head`);
    const body = scene.getObjectByName(`${prefix}Body`);
    const tail = scene.getObjectByName(`${prefix}Tail`);
    if (!head || !body) {
      throw new Error('GLB 缺少骑手动作节点');
    }
    const env = getStudioEnvMap();
    scene.traverse((part) => {
      if (!part.isMesh) return;
      const mat = part.material;
      part.geometry.userData.sharedEmber = true;
      mat.userData.sharedEmber = true;
      mat.envMap = env;
      mat.envMapIntensity = mat.metalness > 0.5 ? 1.15 : 0.52;
      if (mat.normalMap) mat.normalMap.anisotropy = 4;
      part.castShadow = ['Pelt', 'Hide', 'Weave', 'Steel', 'Skin', 'Hair'].includes(mat.name);
    });
    templates.set(id, { head, body, tail });
    return true;
  } catch (error) {
    console.warn(`骑手模型 ${id} 暂不可用`, error);
    return false;
  } finally {
    clearTimeout(timer);
    pending.delete(id);
  }
}

export function preloadRider(id) {
  if (!Object.hasOwn(palettes, id)) return Promise.resolve(false);
  if (isRiderReady(id)) return Promise.resolve(true);
  if (!pending.has(id)) pending.set(id, loadRider(id));
  return pending.get(id);
}

export function createRiderModel(id) {
  // 分屏和商店仅共享静态资源。头、耳、眼、尾巴的变换必须属于各自的骑手。
  const template = templates.get(id);
  const head = template.head.clone();
  const body = template.body.clone();
  const tail = template.tail?.clone();
  const eyes = ['EyeL', 'EyeR'].map((name) => head.getObjectByName(name)).filter(Boolean);
  const ears = ['EarL', 'EarR'].map((name) => head.getObjectByName(name)).filter(Boolean);
  for (const ear of ears) {
    ear.userData.heroEar = true;
    ear.userData.baseX = ear.rotation.x;
  }
  const [sleeve, glove, pants, boot] = palettes[id];
  const leather = body.children.find((part) => part.material?.name === 'Hide')?.material;
  const hide = (color) => studioMat(color, {
    normalMap: leather?.normalMap ?? null, roughness: 0.48,
    ...(leather && { normalScale: leather.normalScale.clone() }),
  });
  const cloth = (color) => studioMat(color, { roughness: 0.78, bumpMap: getWeaveBumpTex(), bumpScale: 0.004 });
  const metal = id === 'ultraman';
  const steel = (color) => studioMat(color, { metalness: 0.64, roughness: 0.28, envMapIntensity: 1.05 });
  let limbs;
  if (id === 'pikachu') {
    const fur = studioMat(sleeve, {
      normalMap: head.children.find((part) => part.material?.name === 'Pelt')?.material.normalMap ?? null,
      roughness: 0.66, metalness: 0,
    });
    limbs = { armMat: fur, handMat: fur, legMat: fur, shoeMat: fur, soleMat: fur };
  } else {
    const armMat = metal ? steel(0xffffff) : id === 'ember' || id === 'jade' ? hide(sleeve) : cloth(sleeve);
    if (panelColors[id]) {
      armMat.color.setHex(0xffffff);
      armMat.map = sleeveMap(id);
    }
    limbs = {
      armMat, handMat: metal ? steel(glove) : hide(glove), legMat: cloth(pants),
      shoeMat: metal ? steel(boot) : hide(boot), soleMat: studioMat(0x21191b, { roughness: 0.82 }),
    };
  }
  return { head, body, tail, eyes, ears, limbs };
}

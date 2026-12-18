import { getStudioEnvMap, getWeaveBumpTex, studioMat } from './surfaces.js';

// 袖子、手套、裤子和靴子由实时骑行骨架驱动，色板对应每套服装的面料。
const palettes = {
  ember: [0x743c28, 0x452727, 0x26434a, 0x552f24],
  fawn:  [0x35715d, 0xf5d4ab, 0x423f37, 0x71432b],
  lumi:  [0xe95645, 0xffead7, 0x32456a, 0xa03332],
  orion: [0x3d3a7a, 0x955f35, 0x222344, 0x4b2a49],
  jade:  [0x196e76, 0x7bcfb2, 0x183346, 0x265360],
  bao:   [0x315e4b, 0x292331, 0x282f36, 0x3d2828],
  taro:  [0xb53122, 0x492020, 0x282335, 0x4b2221],
  brine: [0x214b79, 0xb36a40, 0x1a304b, 0x512d24],
};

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
    if (!head || !body || !tail || !['EarL', 'EarR', 'EyeL', 'EyeR'].every((name) => head.getObjectByName(name))) {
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
      part.castShadow = ['Pelt', 'Hide', 'Weave'].includes(mat.name);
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
  const tail = template.tail.clone();
  const eyes = ['EyeL', 'EyeR'].map((name) => head.getObjectByName(name));
  const ears = ['EarL', 'EarR'].map((name) => head.getObjectByName(name));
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
  const limbs = {
    armMat: id === 'ember' || id === 'jade' ? hide(sleeve) : cloth(sleeve),
    handMat: hide(glove), legMat: cloth(pants), shoeMat: hide(boot),
    soleMat: studioMat(0x21191b, { roughness: 0.82 }),
  };
  return { head, body, tail, eyes, ears, limbs };
}

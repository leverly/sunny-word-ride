import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import manifest from 'virtual:hero-glb-manifest';

const gltfLoader = new GLTFLoader();
const gltfCache = new Map();

const DEFAULT_HEIGHT_BY_HERO = {
  pikachu: 1.24,
  minion: 1.22,
  elsa: 1.60,
  snowwhite: 1.56,
  nick: 1.58,
  qiqiang: 1.56,
  spiderman: 1.60,
  ultraman: 1.66,
};

function resolveAssetUrl(relPath) {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

export function hasHeroGlb(heroId) {
  return Boolean(heroId && manifest?.heroes && manifest.heroes[heroId]);
}

function loadRawGltf(heroId) {
  if (gltfCache.has(heroId)) return gltfCache.get(heroId);
  const entry = manifest?.heroes?.[heroId];
  if (!entry) return Promise.resolve(null);

  const url = resolveAssetUrl(entry.file);
  const promise = new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      (err) => {
        console.warn(`[heroGlb] Failed to load ${url}:`, err);
        resolve(null);
      },
    );
  });
  gltfCache.set(heroId, promise);
  return promise;
}

/**
 * 加载并归一化高模 .glb 英雄角色：
 * - 自动按包围盒缩放到与座驾匹配的标准高度
 * - 默认绕 Y 轴旋转 180°（Tripo3D / Meshy 模型默认朝 +Z，游戏赛道前进方向为 -Z）
 * - 自动对齐脚底锚点（sit/skate/moto 踩在 -0.52，cockpit 收进座舱 -0.24）
 * - 为带贴图的 PBR 材质添加温和的同源 emissiveMap 补光，防止绿草地半球光造成人物发暗偏绿
 * - 如模型内含骨骼动画，自动创建 AnimationMixer 并循环播放首条动画
 */
export async function loadHeroGlb(heroId, { stance = 'sit' } = {}) {
  const entry = manifest?.heroes?.[heroId];
  if (!entry) return null;

  const gltf = await loadRawGltf(heroId);
  if (!gltf || !gltf.scene) return null;

  const cloned = cloneSkinned(gltf.scene);
  const emissiveLift = typeof entry.emissiveLift === 'number' ? entry.emissiveLift : 0.22;

  cloned.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const clonedMats = mats.map((m) => {
      if (!m) return m;
      const mat = m.clone();
      if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
        if (mat.map && !mat.emissiveMap && emissiveLift > 0) {
          mat.emissive = new THREE.Color(0xffffff);
          mat.emissiveMap = mat.map;
          mat.emissiveIntensity = emissiveLift;
        }
        mat.envMapIntensity = Math.max(0.6, mat.envMapIntensity ?? 1.0);
      }
      return mat;
    });
    obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];
  });

  const pivot = new THREE.Group();
  const modelWrap = new THREE.Group();
  modelWrap.add(cloned);

  // 先旋转到面向赛道前进方向 (-Z)，再统一计算包围盒归一化
  const rotY = typeof entry.rotY === 'number' ? entry.rotY : Math.PI;
  modelWrap.rotation.y = rotY;
  modelWrap.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(modelWrap);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const targetHeight = typeof entry.height === 'number'
    ? entry.height
    : (DEFAULT_HEIGHT_BY_HERO[heroId] || 1.56);
  const scale = rawSize.y > 0.001 ? targetHeight / rawSize.y : 1;
  modelWrap.scale.setScalar(scale);
  modelWrap.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelWrap);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  const footAnchorY = stance === 'cockpit' ? -0.24 : -0.52;
  const offsetY = typeof entry.offsetY === 'number' ? entry.offsetY : 0;
  const offsetZ = typeof entry.offsetZ === 'number' ? entry.offsetZ : 0;

  modelWrap.position.set(
    -scaledCenter.x,
    footAnchorY - scaledBox.min.y + offsetY,
    -scaledCenter.z + offsetZ,
  );
  pivot.add(modelWrap);

  let mixer = null;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(cloned);
    const clip = gltf.animations[0];
    mixer.clipAction(clip).play();
  }

  return { group: pivot, mixer };
}

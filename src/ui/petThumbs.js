import * as THREE from 'three';
import { buildPet } from '../world/rider.js';

/**
 * 商店缩略图：把真正的 3D 宠物模型离屏渲染成图片。
 *
 * 为什么不用 emoji / 插画：商店里卖的是「车上跟着飞的那只猫」，
 * 卡片上就必须是同一只猫。用同一份 buildPet 建模渲染，孩子选中的
 * 东西和回到赛道上看到的东西一模一样，不会被「图片买家秀」骗到。
 *
 * 只建一个 WebGL 上下文（商店打开时才建），六张图都是同一个 renderer
 * 换模型拍出来的；渲染结果按宠物 id 缓存，反复开关商店不再重拍。
 *
 * 一处真实风险：部分老设备/低端机会拿不到第二个 WebGL 上下文。
 * 这时 render() 返回 null，由 UI 退回到矢量剪影卡（见 ui.js 的 petFallbackSVG），
 * 商店照常能用，只是卡片上是手绘剪影而不是 3D 渲染。
 */
export class PetThumbRenderer {
  constructor() {
    this.renderer = null;
    this.cache = new Map();
    this.broken = false;
  }

  _init() {
    if (this.renderer || this.broken) return this.renderer;
    try {
      const canvas = document.createElement('canvas');
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      this.renderer.setPixelRatio(2);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      this.renderer.setClearAlpha(0);
    } catch {
      this.broken = true;
      this.renderer = null;
    }
    return this.renderer;
  }

  /**
   * 渲染一只宠物，返回 dataURL；失败返回 null。
   * @param {object} petCfg customization.js 里的宠物配置
   * @param {boolean} [force] 忽略缓存重拍
   */
  render(petCfg, force = false) {
    if (!force && this.cache.has(petCfg.id)) return this.cache.get(petCfg.id);

    const renderer = this._init();
    if (!renderer) return null;

    const SIZE = 256;
    renderer.setSize(SIZE, SIZE, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 20);

    // 与赛道相同的两点布光：半球光铺底色，主光从左上打过来，
    // 卡片上的高光方向才会和游戏里一致。
    //
    // 亮度刻意压到「不塌白」：白猫（雪球、花花）的毛色是 0xfdf7ef，
    // 之前 1.55 + 2.1 的布光会把它们推到纯白，整只猫糊成一个白团，
    // 只剩两只眼睛浮在空气里。降到 1.05 + 1.5 后毛面才留得住层次。
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc8d8ee, 1.05));
    const key = new THREE.DirectionalLight(0xfff6e0, 1.5);
    key.position.set(-1.6, 2.4, 2.2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfe4ff, 0.65);
    rim.position.set(1.8, 0.6, -1.6);
    scene.add(rim);

    let pet = null;
    let url = null;
    try {
      pet = buildPet(petCfg);
      scene.add(pet.root);

      // 自动取景：不同宠物体量差很多（星星比蜜蜂长），按包围盒定距离，
      // 六张卡上的宠物视觉大小才一致。
      const box = new THREE.Box3().setFromObject(pet.root);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const center = sphere.center;
      const radius = Math.max(0.001, sphere.radius);

      // 脚下的一团柔影。白猫落在浅色卡面上没有影子就是「一片白」，
      // 有没有这块影子决定了它读起来是「一个立着的小动物」还是一块污渍。
      // 用贴图做一个软边圆，比 MeshBasicMaterial 硬边圆自然。
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 2.5, radius * 2.5),
        new THREE.MeshBasicMaterial({
          map: softShadowTexture(),
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(center.x, box.min.y + radius * 0.02, center.z);
      scene.add(shadow);

      const dist = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.06;
      // 右前方 3/4 视角。两点都很关键：
      //   · 模型的脸朝 -Z（口鼻、眼睛都在 -Z 一侧），相机必须站在 -Z 这侧，
      //     否则拍到的是后脑勺；
      //   · 相机高度要压到接近水平（y 只比中心高一点）。抬高了会俯视一只
      //     横向的猫身子，看起来像趴着的毛球；压低才读得出「飞着的猫」。
      const dir = new THREE.Vector3(0.52, 0.17, -1).normalize();
      camera.position.copy(center).addScaledVector(dir, dist);
      camera.lookAt(center);

      renderer.render(scene, camera);
      url = renderer.domElement.toDataURL('image/png');
      this.cache.set(petCfg.id, url);
    } catch {
      this.broken = true;
      url = null;
    } finally {
      // 每张图都是新模型：必须自己释放几何与材质，否则开关几次商店
      // 会在显存里堆下六份没人引用的模型。
      if (pet) {
        scene.remove(pet.root);
        disposeTree(pet.root);
      }
      // 影子贴图是全局缓存的，只释放这次用的平面几何和材质实例
      scene.traverse((o) => {
        if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.material?.map === _shadowTex) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      renderer.setSize(1, 1, false);
    }
    return url;
  }
}

// 软边圆贴图：中心不透明、向外渐隐到全透明，作为脚下的接触阴影
let _shadowTex = null;
function softShadowTexture() {
  if (_shadowTex) return _shadowTex;
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(31,37,68,0.85)');
  g.addColorStop(0.55, 'rgba(31,37,68,0.38)');
  g.addColorStop(1, 'rgba(31,37,68,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  _shadowTex = new THREE.CanvasTexture(canvas);
  return _shadowTex;
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const m = o.material;
    if (!m) return;
    if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
    else m.dispose();
  });
}

/**
 * 拿不到 WebGL 时的兜底：一只矢量猫头剪影，按毛色上色。
 *
 * 只用轮廓 + 两只眼 + 一个鼻子，不画细节 —— 96px 的卡片上，细节越多越糊。
 * 这不是「好看的插画」，是「商店在没有 3D 时的替身」，一眼能分辨颜色就够了。
 */
export function petFallbackSVG(petCfg) {
  const hex = (n, fallback) => (typeof n === 'number' ? `#${n.toString(16).padStart(6, '0')}` : fallback);
  const fur = hex(petCfg.cat?.fur ?? petCfg.color, '#ffa64d');
  const inner = hex(petCfg.cat?.inner, '#ffb3c6');
  const eye = hex(petCfg.cat?.eye, '#2b2d42');
  return `
    <svg viewBox="0 0 100 100" aria-hidden="true" class="pet-fallback-svg">
      <path d="M20 34 26 14l16 12a30 30 0 0 1 16 0l16-12 6 20a26 26 0 0 1 0 30c-4 10-14 16-28 16S22 74 20 64a26 26 0 0 1 0-30Z" fill="${fur}"/>
      <path d="M29 26 32 17l9 7Z" fill="${inner}"/>
      <path d="M71 26 68 17l-9 7Z" fill="${inner}"/>
      <circle cx="39" cy="52" r="5.2" fill="${eye}"/>
      <circle cx="61" cy="52" r="5.2" fill="${eye}"/>
      <circle cx="40.4" cy="50.4" r="1.7" fill="#ffffff"/>
      <circle cx="62.4" cy="50.4" r="1.7" fill="#ffffff"/>
      <path d="M50 60l-4 3.4h8Z" fill="#ff8fa8"/>
      <path d="M50 63.4v3.6M50 67l-5 3M50 67l5 3" stroke="#8d6a4f" stroke-width="1.7" stroke-linecap="round" fill="none"/>
    </svg>`;
}

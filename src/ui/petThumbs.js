import * as THREE from 'three';
import { buildPet, disposeRigResources, RiderRig } from '../world/rider.js';
import { isRiderReady } from '../world/ember.js';

/**
 * 商店缩略图：把真正的 3D 模型离屏渲染成图片。
 *
 * 商店卖两种东西，卡片上就得是游戏里会看到的东西：
 *   · 骑手（RIDERS）—— 渲染整辆车 + 骑在上面的那只。孩子选中的是
 *     「我骑谁」，卡片上就该是「谁骑在车上」，而不是一张头像照。
 *   · 飞行伙伴（PETS）—— 渲染跟着飞的小精灵本体。
 *
 * 只建一个 WebGL 上下文（商店打开时才建），每张图都是同一个 renderer
 * 换模型拍出来的；渲染结果按 id 缓存，反复开关商店不再重拍。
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
   * 渲染一件商品，返回 dataURL；失败返回 null。
   *
   * @param {object} item customization.js 里的骑手或宠物配置
   * @param {'rider'|'pet'} kind 决定建哪种模型、怎么取景
   * @param {object} [equipped] 渲染骑手时要用的整车配置（bike / pet 保持默认即可）
   * @param {boolean} [force] 忽略缓存重拍
   */
  render(item, kind = 'pet', equipped = null, force = false) {
    // 先显示从同一模型预渲染的透明照。强制重拍才走 WebGL，避免开店就下载整队模型。
    if (kind === 'rider' && item.model && !force) {
      return new URL(`../assets/portraits/${item.id}.webp`, import.meta.url).href;
    }
    if (kind === 'rider' && item.model && !isRiderReady(item.id)) return null;
    const key = `${kind}:${item.id}`;
    if (!force && this.cache.has(key)) return this.cache.get(key);

    const renderer = this._init();
    if (!renderer) return null;

    // 骑手要装下一整车，用更宽的长方形；宠物是单个小模型，正方形即可
    // 骑手缩略图给到 384：8 位角色越做越细（宝石扣、肩线、斧头），
    // 256 在 2x DPR 下仍会被卡片压成一片糊。
    const W = kind === 'rider' ? 384 : 256;
    const H = kind === 'rider' ? 384 : 256;
    renderer.setSize(W, H, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(kind === 'rider' ? 30 : 32, W / H, 0.01, 30);

    // 与赛道相同的两点布光：半球光铺底色，主光从左上打过来，
    // 卡片上的高光方向才会和游戏里一致。
    //
    // 亮度刻意压到「不塌白」：白猫（雪球、花花）的毛色是 0xfdf7ef，
    // 之前 1.55 + 2.1 的布光会把它们推到纯白，整只猫糊成一个白团，
    // 只剩两只眼睛浮在空气里。降到 1.05 + 1.5 后毛面才留得住层次。
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc8d8ee, 1.05));
    const keyLight = new THREE.DirectionalLight(0xfff6e0, 1.5);
    keyLight.position.set(-1.6, 2.4, 2.2);
    scene.add(keyLight);
    const rim = new THREE.DirectionalLight(0xbfe4ff, 0.65);
    rim.position.set(1.8, 0.6, -1.6);
    scene.add(rim);

    let model = null;
    let url = null;
    try {
      // 骑手走 RiderRig：整辆单车 + 骑在上面那只，和赛道上是同一个装配过程。
      // 只换 rider，单车固定用第一套涂装 —— 商店这一栏卖的是「谁骑车」，
      // 一辆橙车配不同骑手，对比才只看脸和身形。
      if (kind === 'rider') {
        const rig = new RiderRig({
          rider: item.id,
          bike: equipped?.bike || 'sunny',
          pet: equipped?.pet || 'star',
        });
        rig.group.rotation.y = 0.32;
        model = rig.group;
        scene.add(model);
        rig.petAnchor.visible = false;
        // 商店卡片自带柔光布光：角色身上的轮廓补光和地面光晕要关掉，
        // 否则白色角色（艾莎/奥特曼）会被叠加两盏灯烧成一片白。
        if (rig.premiumLights) rig.premiumLights.forEach((l) => { l.intensity = 0; });
        if (rig.premiumGround) rig.premiumGround.visible = false;
        rig.shadowDisc.visible = false;
        rig.groundFx.visible = false;
        if (rig.heroFill) rig.heroFill.visible = false;
      } else if (kind === 'bike') {
        const rig = new RiderRig({
          rider: equipped?.rider || 'pikachu',
          bike: item.id,
          pet: 'star',
        });
        // 座驾商店卡片只展示载具本体，侧面 3/4 视角看清造型、机翼/滑板和配色
        if (rig.riderGroup) rig.riderGroup.visible = false;
        rig.shadowDisc.visible = false;
        rig.groundFx.visible = false;
        if (rig.premiumGround) rig.premiumGround.visible = false;
        rig.premiumLights.forEach((l) => { l.visible = false; });
        rig.petAnchor.visible = false;
        rig.group.rotation.y = (item.type === 'glider' || item.type === 'jet' || item.type === 'ufo') ? 0.62 : 1.02;
        model = rig.group;
        scene.add(model);
      } else {
        const pet = buildPet(item);
        model = pet.root;
        scene.add(model);
      }

      // Box3.setFromObject 也会计算隐藏的骑手、气场、影子和特效，让车和宠物在卡片上缩小。
      model.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const part = new THREE.Box3();
      model.traverseVisible((obj) => {
        if (!obj.isMesh) return;
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        box.union(part.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld));
      });
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const size = box.getSize(new THREE.Vector3());
      let center = sphere.center;
      let radius = Math.max(0.001, sphere.radius);

      // 骑手是「人」：认的是脸，不是车轮。整辆车按包围球取景的话，
      // 头只占画面上端一小块，128px 的卡片上五官全糊掉。
      // 所以骑手改取上半身：中心抬到下巴附近、半径收到身高的 0.44，
      // 前轮会稍微出框 —— 这正好是一张产品照该有的裁切。
      if (kind === 'rider') {
        center = new THREE.Vector3(
          sphere.center.x,
          box.max.y - size.y * 0.34,
          sphere.center.z,
        );
        radius = size.y * 0.40;
      }

      // 脚下的接触阴影。白猫落在浅色卡面上没有影子就是「一片白」，
      // 有没有这块影子决定了它读起来是「一个立着的小动物」还是一块污渍。
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 2.5, radius * 2.5),
        new THREE.MeshBasicMaterial({
          map: softShadowTexture(),
          transparent: true,
          opacity: kind === 'rider' ? 0.26 : 0.34,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(center.x, box.min.y + radius * 0.015, center.z);
      scene.add(shadow);

      const dist = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.06;

      // 取景方向：
      //   · 模型的脸朝 -Z（口鼻、眼睛、耳朵都在 -Z 一侧），相机必须站在 -Z 这侧；
      //   · 相机高度压到接近水平。抬高会俯视，宠物看起来像趴着的毛球；
      //     骑手抬高则会俯拍车顶，脸被头盔吃掉。
      //   · 水平偏角只留 0.34：再往侧面转，兔子那对长耳会有一半被头挡住，
      //     垂耳兔的整只左耳、狮子头兔的一整侧鬃毛更是完全消失在头后面 ——
      //     卡片上就成了「没有耳朵的鼠」。宁可少一点立体感，
      //     也要让两只耳朵、两侧鬃毛和整张脸都露出来。
      const dir = kind === 'rider'
        ? new THREE.Vector3(0.26, 0.16, -1).normalize()
        : kind === 'bike'
          ? new THREE.Vector3(0.18, 0.22, -1).normalize()
          : new THREE.Vector3(0.52, 0.17, -1).normalize();
      camera.position.copy(center).addScaledVector(dir, dist);
      camera.lookAt(center);

      renderer.render(scene, camera);
      url = renderer.domElement.toDataURL('image/png');
      this.cache.set(key, url);
    } catch {
      this.broken = true;
      url = null;
    } finally {
      // 每张图都是新模型：必须自己释放几何与材质，否则开关几次商店
      // 会在显存里堆下好几份没人引用的模型。
      if (model) {
        scene.remove(model);
        disposeRigResources(model);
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

/**
 * 拿不到 WebGL 时的兜底：一只矢量小动物剪影，按毛色上色。
 *
 * 只用轮廓 + 眼睛 + 鼻子，不画细节 —— 96px 的卡片上，细节越多越糊。
 * 这不是「好看的插画」，是「商店在没有 3D 时的替身」，
 * 一眼能分辨「是兔还是猫」和「什么颜色」就够了。
 * 兔子靠长耳、猫靠三角耳，两者剪影必须一眼分开。
 */
export function petFallbackSVG(petCfg) {
  const hex = (n, fallback) => (typeof n === 'number' ? `#${n.toString(16).padStart(6, '0')}` : fallback);

  // 单车涂装兜底剪影
  if (petCfg.frame != null && petCfg.rim != null) {
    const frame = hex(petCfg.frame, '#ff9f1c');
    const rim = hex(petCfg.rim, '#38b6ff');
    return `
    <svg viewBox="0 0 100 100" aria-hidden="true" class="pet-fallback-svg">
      <circle cx="27" cy="68" r="17" fill="none" stroke="#2b2f3a" stroke-width="6"/>
      <circle cx="27" cy="68" r="11" fill="none" stroke="${rim}" stroke-width="3"/>
      <circle cx="73" cy="68" r="17" fill="none" stroke="#2b2f3a" stroke-width="6"/>
      <circle cx="73" cy="68" r="11" fill="none" stroke="${rim}" stroke-width="3"/>
      <path d="M27 68 L47 42 L68 42 L73 68 M47 42 L53 68 L27 68 M63 32 L72 32 L68 42" fill="none" stroke="${frame}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="40" y1="36" x2="52" y2="36" stroke="#2b2f3a" stroke-width="5" stroke-linecap="round"/>
    </svg>`;
  }

  // 明星骑手：画一颗头 + 该角色最标志性的那一件东西（皇冠 / 头镖 / 大眼 / 辫子）。
  // 在 128px 的卡片上，只有「发型 + 一件道具」还读得出来是谁。
  //
  // 每张脸连眼睛一起画：护目镜、蜘蛛侠的白眼、奥特曼的杏仁眼都不能用
  // 默认的「两颗黑豆」代替 —— 那三位的眼睛本身就是最强的识别符号。
  if (petCfg.kind === 'hero' && petCfg.hero) {
    const h = petCfg.hero;
    const face = hex(h.skin, '#f2c99b');
    const eye = hex(h.eye, '#24242e');
    const dark = hex(h.hair ?? h.tip ?? h.web ?? h.mask, '#201a26');
    // 通用的「圆眼 + 高光」，给尼克 / 光头强 / 皮卡丘 / 公主们用
    const roundEyes = `
      <circle cx="41" cy="55" r="4.6" fill="${eye}"/>
      <circle cx="59" cy="55" r="4.6" fill="${eye}"/>
      <circle cx="42.4" cy="55" r="1.8" fill="#ffffff"/>
      <circle cx="60.4" cy="55" r="1.8" fill="#ffffff"/>`;
    const muzzle = `
      <ellipse cx="50" cy="69" rx="16" ry="11" fill="#fff2d9"/>
      <path d="M44 64h12q-1 8-6 8t-6-8" fill="${eye}"/>`;
    const extras = {
      ember: `
        <path d="M20 47 17 9 43 26h14L83 9l-3 38 8 18-38 24-38-24Z" fill="${face}"/>
        <path d="M15 62q20 0 35 10 15-10 35-10L50 89Z" fill="#fff2da"/>
        <path d="M45 69h10l-5 6Z" fill="${eye}"/>
        <path d="M21 37Q50 2 79 37" stroke="#704332" stroke-width="12" fill="none"/>
        <g fill="#9ee9ff" stroke="#41322a" stroke-width="4">
          <rect x="24" y="26" width="24" height="16" rx="7"/>
          <rect x="52" y="26" width="24" height="16" rx="7"/>
        </g>
        ${roundEyes}`,
      fawn: `
        <path d="M39 35 32 12m4 13L23 18m37 16 7-22m-4 13 13-7" stroke="#83593a" stroke-width="6" stroke-linecap="round"/>
        <path d="M36 48Q14 54 9 27q23 0 27 21m28 0Q86 54 91 27q-23 0-27 21" fill="${face}"/>
        <ellipse cx="50" cy="56" rx="27" ry="30" fill="${face}"/>
        <path d="M36 34Q40 18 55 22 50 34 36 34" fill="#449461"/>
        <path d="M61 25c-9-11-18 2-10 7-3 12 11 13 12 5 13 1 12-16-2-12" fill="#ff8db0"/>
        <circle cx="60" cy="31" r="4" fill="#ffed94"/>${roundEyes}${muzzle}`,
      lumi: `
        <g fill="#ffb7ae" stroke="${face}" stroke-width="7">
          <ellipse cx="34" cy="28" rx="8" ry="21" transform="rotate(-14 34 28)"/>
          <ellipse cx="66" cy="28" rx="8" ry="21" transform="rotate(14 66 28)"/>
        </g>
        <ellipse cx="50" cy="59" rx="32" ry="27" fill="${face}"/>
        <path d="M22 40Q18 18 50 23 83 20 78 40Z" fill="#f25c50"/>
        <path d="M22 39h56Q67 51 22 43Z" fill="#b9363a"/>
        <path d="M43 28h14v9H43Z" fill="#fff2ce"/><path d="m43 28 7 5 7-5" fill="none" stroke="#de6550"/>
        ${roundEyes}<path d="M46 65h8l-4 5Z" fill="#ee898a"/>`,
      orion: `
        <path d="M17 53 11 15 39 28h22l28-13-6 38a33 33 0 1 1-66 0" fill="${face}"/>
        <g fill="#fff0bb" stroke="#ecb957" stroke-width="4">
          <circle cx="35" cy="55" r="15"/><circle cx="65" cy="55" r="15"/>
        </g>
        <path d="m50 65 6 4-6 8-6-8Z M50 15l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#ffc44a"/>${roundEyes}`,
      jade: `
        <path d="M37 39 21 10l5 29m37 0 16-29-5 29" fill="#da974e"/>
        <path d="M31 32 8 24l9 23-10 3 16 15h54l16-15-10-3 9-23-23 8Z" fill="#246f76"/>
        <ellipse cx="50" cy="54" rx="29" ry="31" fill="${face}"/>
        <path d="M50 21 61 34 50 46 39 34Z" fill="#f6c268"/>${roundEyes}
        <ellipse cx="50" cy="71" rx="19" ry="12" fill="#c1f2d7"/>
        <circle cx="42" cy="69" r="2.5" fill="${eye}"/><circle cx="58" cy="69" r="2.5" fill="${eye}"/>`,
      bao: `
        <circle cx="25" cy="31" r="14" fill="${dark}"/><circle cx="75" cy="31" r="14" fill="${dark}"/>
        <path d="M27 69h46v16l-23 8-23-8Z" fill="#378266"/>
        <ellipse cx="50" cy="54" rx="34" ry="28" fill="${face}"/>
        <g fill="#423c46"><ellipse cx="36" cy="55" rx="11" ry="13"/><ellipse cx="64" cy="55" rx="11" ry="13"/></g>
        <path d="M45 31Q46 11 67 8 61 27 45 31Z" fill="#65aa60"/>${roundEyes}${muzzle}`,
      taro: `
        <g fill="${face}" stroke="${eye}" stroke-width="5"><circle cx="25" cy="30" r="12"/><circle cx="75" cy="30" r="12"/></g>
        <ellipse cx="50" cy="55" rx="35" ry="30" fill="${face}"/>
        <path d="M15 49 31 54 16 60l15 4-11 6m65-21-16 5 15 6-15 4 11 6M43 36h14l-7 12Z" fill="${eye}"/>
        <path d="M20 36Q50 23 80 36" fill="none" stroke="#ca3329" stroke-width="9"/>
        <circle cx="50" cy="29" r="6" fill="#ffdc70"/>${roundEyes}${muzzle}`,
      brine: `
        <g fill="${face}"><circle cx="19" cy="46" r="10"/><circle cx="81" cy="46" r="10"/><ellipse cx="50" cy="56" rx="33" ry="27"/></g>
        <path d="M23 38Q4 16 50 14 96 16 77 38Z" fill="#fdf6e4"/>
        <path d="M21 33h58v7Q50 50 21 40Z" fill="#214b79"/>
        <circle cx="50" cy="30" r="6" fill="#ebba5b"/>${roundEyes}${muzzle}
        <path d="M37 68 15 63m22 9-19 4m45-8 22-5m-22 9 19 4" stroke="#fff3dd" stroke-width="2"/>`,
      nick: `
        <path d="M28 34 34 10l18 14 12-8 10 20" fill="${face}"/>
        <path d="M28 34 34 10l10 7-4 17Z" fill="${dark}"/>
        <path d="M62 24l12-8 10 20-8 5Z" fill="${hex(h.tip, '#2a2320')}"/>
        <ellipse cx="50" cy="62" rx="30" ry="26" fill="${face}"/>
        <ellipse cx="50" cy="72" rx="18" ry="14" fill="${hex(h.cream, '#fdf3e3')}"/>
        <ellipse cx="50" cy="66" rx="5" ry="3.6" fill="${dark}"/>
        ${roundEyes}`,
      qiqiang: `
        <ellipse cx="50" cy="52" rx="31" ry="33" fill="${face}"/>
        <ellipse cx="50" cy="76" rx="26" ry="16" fill="${hex(h.stubble, '#4a3b30')}" opacity="0.55"/>
        <ellipse cx="50" cy="62" rx="9" ry="8" fill="${hex(h.nose, '#e08a6a')}"/>
        <rect x="31" y="38" width="12" height="3" rx="1.5" fill="${hex(h.brow, '#3a2f26')}"/>
        <rect x="57" y="38" width="12" height="3" rx="1.5" fill="${hex(h.brow, '#3a2f26')}"/>
        ${roundEyes}`,
      pikachu: `
        <path d="M30 32 22 4l12-1 8 26Z" fill="${face}"/>
        <path d="M22 4l12-1 3 9-13 2Z" fill="${hex(h.tip, '#2b2d42')}"/>
        <path d="M70 32 78 4l-12-1-8 26Z" fill="${face}"/>
        <path d="M78 4l-12-1-3 9 13 2Z" fill="${hex(h.tip, '#2b2d42')}"/>
        <ellipse cx="50" cy="56" rx="31" ry="29" fill="${face}"/>
        <ellipse cx="30" cy="70" rx="7.5" ry="6.5" fill="${hex(h.cheek, '#ff4d4d')}"/>
        <ellipse cx="70" cy="70" rx="7.5" ry="6.5" fill="${hex(h.cheek, '#ff4d4d')}"/>
        <circle cx="41" cy="53" r="5" fill="${eye}"/>
        <circle cx="59" cy="53" r="5" fill="${eye}"/>
        <circle cx="42.6" cy="53" r="1.9" fill="#ffffff"/>
        <circle cx="60.6" cy="53" r="1.9" fill="#ffffff"/>`,
      minion: `
        <rect x="16" y="16" width="68" height="78" rx="34" fill="${face}"/>
        <circle cx="50" cy="46" r="17" fill="${hex(h.goggle, '#cdd6e0')}"/>
        <circle cx="50" cy="46" r="12" fill="#ffffff"/>
        <circle cx="50" cy="46" r="6" fill="${hex(h.eye, '#7a5a3a')}"/>
        <circle cx="46" cy="42" r="2" fill="#ffffff"/>
        <rect x="38" y="70" width="24" height="6" rx="3" fill="#5a3428"/>
        <path d="M46 12v-8M50 12v-10M54 12v-8" stroke="${hex(h.hair, '#22262e')}" stroke-width="2.4" stroke-linecap="round"/>`,
      snowwhite: `
        <ellipse cx="50" cy="56" rx="30" ry="31" fill="${face}"/>
        <path d="M20 54a30 31 0 0 1 60 0 30 20 0 0 0-60 0Z" fill="${hex(h.hair, '#201a26')}"/>
        <rect x="18" y="38" width="64" height="14" rx="7" fill="${hex(h.hair, '#201a26')}"/>
        <ellipse cx="26" cy="66" rx="7" ry="16" fill="${hex(h.hair, '#201a26')}"/>
        <ellipse cx="74" cy="66" rx="7" ry="16" fill="${hex(h.hair, '#201a26')}"/>
        <path d="M34 30 42 18l8 8 8-8 8 12-16 6Z" fill="${hex(h.bow, '#d62828')}"/>
        <ellipse cx="50" cy="74" rx="6" ry="4" fill="${hex(h.lip, '#d62828')}"/>
        ${roundEyes}`,
      spiderman: `
        <ellipse cx="50" cy="56" rx="30" ry="32" fill="${hex(h.mask, '#d62828')}"/>
        <path d="M50 24v64M20 56h60M28 34 72 78M72 34 28 78" stroke="${hex(h.web, '#121218')}" stroke-width="1.6"/>
        <ellipse cx="38" cy="52" rx="10" ry="13" transform="rotate(-14 38 52)" fill="#ffffff" stroke="#101014" stroke-width="2.6"/>
        <ellipse cx="62" cy="52" rx="10" ry="13" transform="rotate(14 62 52)" fill="#ffffff" stroke="#101014" stroke-width="2.6"/>`,
      ultraman: `
        <ellipse cx="50" cy="58" rx="29" ry="31" fill="${face}"/>
        <path d="M50 6 58 30 50 34 42 30Z" fill="${hex(h.crest, '#e63946')}"/>
        <ellipse cx="37" cy="54" rx="9" ry="6" transform="rotate(-16 37 54)" fill="${hex(h.eye, '#ffe066')}"/>
        <ellipse cx="63" cy="54" rx="9" ry="6" transform="rotate(16 63 54)" fill="${hex(h.eye, '#ffe066')}"/>
        <ellipse cx="26" cy="68" rx="5" ry="9" fill="${hex(h.stripe, '#e63946')}"/>
        <ellipse cx="74" cy="68" rx="5" ry="9" fill="${hex(h.stripe, '#e63946')}"/>`,
      elsa: `
        <ellipse cx="50" cy="56" rx="29" ry="30" fill="${face}"/>
        <path d="M21 52a29 30 0 0 1 58 0 29 18 0 0 0-58 0Z" fill="${hex(h.hair, '#f6ecd4')}"/>
        <path d="M24 44h52" stroke="${hex(h.hairDark, '#dcccae')}" stroke-width="3"/>
        <path d="M26 70c6 14 0 22-2 26 10 2 16-8 16-18Z" fill="${hex(h.hair, '#f6ecd4')}"/>
        <path d="M40 22 46 14l6 8 6-8 6 8-12 6Z" fill="${hex(h.tiara, '#dfe9f5')}"/>
        <circle cx="50" cy="24" r="3" fill="${hex(h.gem, '#7ad7ff')}"/>
        ${roundEyes}`,
    };
    return `
    <svg viewBox="0 0 100 100" aria-hidden="true" class="pet-fallback-svg">
      ${extras[petCfg.id] || `<ellipse cx="50" cy="56" rx="30" ry="31" fill="${face}"/>${roundEyes}`}
    </svg>`;
  }

  if (petCfg.kind === 'bunny' && petCfg.bunny) {
    const b = petCfg.bunny;
    const fur = hex(b.fur, '#e8c9a4');
    const inner = hex(b.inner, '#ffb3c6');
    const eye = hex(b.eye, '#3b2f2a');
    const nose = hex(b.nose, '#ff8fa8');
    const lop = b.ear === 'lop';
    // 耳片：立耳是两片细长椭圆，垂耳挂在脸两侧
    const earPaths = lop
      ? `<ellipse cx="24" cy="52" rx="8" ry="17" transform="rotate(22 24 52)" fill="${fur}"/>
         <ellipse cx="76" cy="52" rx="8" ry="17" transform="rotate(-22 76 52)" fill="${fur}"/>`
      : `<ellipse cx="35" cy="26" rx="8.5" ry="20" transform="rotate(-9 35 26)" fill="${fur}"/>
         <ellipse cx="65" cy="26" rx="8.5" ry="20" transform="rotate(9 65 26)" fill="${fur}"/>
         <ellipse cx="35" cy="26" rx="4.4" ry="14" transform="rotate(-9 35 26)" fill="${inner}"/>
         <ellipse cx="65" cy="26" rx="4.4" ry="14" transform="rotate(9 65 26)" fill="${inner}"/>`;
    return `
    <svg viewBox="0 0 100 100" aria-hidden="true" class="pet-fallback-svg">
      ${earPaths}
      <ellipse cx="50" cy="58" rx="30" ry="27" fill="${fur}"/>
      <ellipse cx="50" cy="66" rx="17" ry="13" fill="${hex(b.belly, '#fff6ea')}"/>
      <circle cx="39" cy="54" r="5.4" fill="${eye}"/>
      <circle cx="61" cy="54" r="5.4" fill="${eye}"/>
      <circle cx="40.6" cy="52.2" r="1.9" fill="#ffffff"/>
      <circle cx="62.6" cy="52.2" r="1.9" fill="#ffffff"/>
      <path d="M50 62l-3.6 3h7.2Z" fill="${nose}"/>
      <rect x="46.6" y="66" width="3" height="4.2" rx="1" fill="#fffdf3"/>
      <rect x="50.4" y="66" width="3" height="4.2" rx="1" fill="#fffdf3"/>
    </svg>`;
  }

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

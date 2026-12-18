import * as THREE from 'three';
import { makeCanvasTexture } from './toon.js';

// 天空的纹理在四个主题及分屏间共享；动画只改采样坐标，不逐帧生成噪声。
let weather;
function weatherMap() {
  if (weather) return weather;
  const size = 256;
  let seed = 139;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const data = new Uint8Array(size * size);
  const fade = (t) => t * t * (3 - 2 * t);
  for (let n = 4, amplitude = 114; n <= 128; n *= 2, amplitude *= 0.55) {
    const samples = Float32Array.from({ length: n * n }, random);
    for (let i = 0; i < size * size; i++) {
      const x = ((i % size) * n) / size,
        y = (Math.floor(i / size) * n) / size;
      const a = Math.floor(x),
        b = Math.floor(y);
      const u = fade(x - a),
        v = fade(y - b);
      const left = b * n,
        right = ((b + 1) % n) * n;
      const next = (a + 1) % n;
      const top = samples[left + a] * (1 - u) + samples[left + next] * u;
      const bottom = samples[right + a] * (1 - u) + samples[right + next] * u;
      data[i] += amplitude * (top * (1 - v) + bottom * v);
    }
  }
  weather = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  weather.wrapS = weather.wrapT = THREE.RepeatWrapping;
  weather.magFilter = THREE.LinearFilter;
  weather.minFilter = THREE.LinearMipmapLinearFilter;
  weather.generateMipmaps = true;
  weather.needsUpdate = true;
  return weather;
}

export function skyDome(theme) {
  const night = theme.propStyle === 'space';
  const sun = new THREE.Vector3(...theme.sunDirection).normalize();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    defines: night ? { NIGHT: 1 } : {},
    uniforms: {
      weather: { value: weatherMap() },
      zenith: { value: new THREE.Color(theme.skyTop) },
      air: { value: new THREE.Color(theme.skyMid) },
      haze: { value: new THREE.Color(theme.skyHorizon) },
      sun: { value: sun },
      sunlight: { value: new THREE.Color(theme.sunColor) },
      glow: { value: 1 },
      clock: { value: 0 },
    },
    vertexShader: `
      varying vec3 worldRay;
      void main() {
        worldRay = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 worldRay;
      uniform sampler2D weather;
      uniform vec3 zenith, air, haze, sun, sunlight;
      uniform float glow, clock;
      void main() {
        vec3 ray = normalize(worldRay);
        float h = max(ray.y, 0.0);
        float d = length(ray - sun);
        vec3 col = mix(haze, air, smoothstep(0.015, 0.29, h));
        col = mix(col, zenith, smoothstep(0.14, 0.55, h));
        #ifdef NIGHT
          // 极光由弯折的帘脚向上衰减，细丝随长波偏移而不是整张贴图平移。
          float x = atan(ray.x, -ray.z);
          float t = clock * 0.13;
          float a = x + 0.11 * sin(5.0*x + t) + h*0.18;
          float y = h - 0.16 - 0.061*sin(8.0*a-t) - 0.04*sin(13.0*a + t);
          float streak = texture2D(weather, vec2(a * 3.4, t*0.1)).r;
          float curtain = smoothstep(-0.014,0.023,y) * exp(-max(0.0,y)*9.0);
          vec3 polar = mix(vec3(.035,.87,.57), vec3(.34,.12,.87), smoothstep(.0,.20,y));
          col += polar * curtain * (.11 + .66*streak*streak) * (.64+.36*sin(7.0*x+t));
          col += vec3(.12,.26,.36) * exp(-10.0*d);
          col = mix(col,vec3(.79,.96,1.),1.0-smoothstep(.033,.035,d));
        #else
          col += sunlight * glow * (0.23*exp(-4.4*d) + .55*exp(-20.0*d));
          col = mix(col, vec3(1.,.99,.85), 1.0-smoothstep(.028,.03,d));
          // 两层云在水平面上投影，云底带天空反光，背光边缘保留太阳的颜色。
          vec2 uv = ray.xz * (0.14 / (h+.085)) + vec2(clock*.003, 0.);
          float low = texture2D(weather, uv * 1.65).r;
          float high = texture2D(weather, uv*3.17 - vec2(clock*.001, .31)).r;
          float field = low*.84 + high*.32;
          float cover = smoothstep(.50,.67,field)*smoothstep(.054,.14,h);
          float rim = smoothstep(.47,.56,field) * (1.0-smoothstep(.56,.68,field));
          vec3 cloud = mix(air*.44 + vec3(.32), vec3(1.,.97,.90), smoothstep(.45,.78,field));
          cloud += sunlight * rim * (.21+.5*exp(-d*3.0));
          col = mix(col,cloud,.85*cover);
          col = mix(col,vec3(1.,.98,.83), (1.0-smoothstep(.026,.03,d)) * .65);
        #endif
        gl_FragColor = vec4(col,1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 20), material);
  sky.frustumCulled = false;
  // 在不透明物体后画，深度测试会跳过路面和树木已经覆盖的像素。
  sky.renderOrder = 100;
  return sky;
}

// 巨大的球形远山会被赛道的雾抹掉。三道环形山脊各自烘焙雾色和明暗，
// 在倒计时镜头转向身后时也有完整天际线。中央留出消失点，两侧更高。
const ranges = {
  forest: [0x8db4bf, 0x609e99, 0x377d71],
  candy: [0xe9a2af, 0xd97699, 0x99598b],
  town: [0x9ea9c5, 0x7b9bab, 0x517e80],
  space: [0x575b9c, 0x383f79, 0x203160],
};

export function ridgeLine(theme) {
  const style = theme.propStyle;
  const ice = style === 'space',
    sugar = style === 'candy';
  const haze = new THREE.Color(theme.fogColor);
  const tint = new THREE.Color(ice ? 0x9fdffa : sugar ? 0xfff5e0 : 0xffefca);
  const verts = [],
    colors = [],
    indices = [];
  const segments = 480;
  for (let layer = 0; layer < 3; layer++) {
    const base = new THREE.Color(ranges[style][layer]);
    const radius = [315, 231, 156][layer];
    const offset = verts.length / 3;
    const ridge = (a) => {
      const t = a + layer * 2.3;
      const fold = Math.sin(11 * t) * 0.48 + Math.sin(19 * t + 1) * 0.31 + Math.cos(31 * t) * 0.21;
      const crag = sugar ? 0 : 0.12 * Math.cos(65 * t) + 0.067 * Math.sin(149 * t);
      const wave = ice ? 1 - Math.abs(fold) * 2.15 + crag : fold + crag;
      const elevation = (ice ? 0.191 : sugar ? 0.151 : 0.134) - layer * 0.045;
      const valley = 0.46 + 0.54 * THREE.MathUtils.smoothstep(Math.abs(Math.sin(a)), 0.01, 0.37);
      return Math.max(0.012, (elevation + wave * (ice ? 0.084 : 0.058)) * valley);
    };
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      // 略微收软雪峰的单列尖刺，避免小屏平移时亚像素亮点忽隐忽现。
      const step = Math.PI * 2 / segments;
      const y = ice ? (ridge(a - step) + 4 * ridge(a) + ridge(a + step)) / 6 : ridge(a);
      const steep = (ridge(a + 0.025) - ridge(a - 0.025)) * 16;
      const cap = (ice || sugar) && layer < 2;
      const snowLine = sugar ? 0.7 + Math.sin(119 * a) * 0.082 : 0.78 + Math.cos(a * 43) * 0.085;
      const heights = [-0.092, y * 0.36, y * snowLine, y * (snowLine + 0.065), y];
      // 同一列共用一个方位角。按高度扭转顶点会让陡坡处的雪线翻面、与山体争深度。
      const x = Math.sin(a) * radius;
      const z = -Math.cos(a) * radius;
      for (let k = 0; k < heights.length; k++) {
        const top = k === 4;
        verts.push(x, heights[k] * radius, z);
        const color = base.clone().lerp(haze, [0.67, 0.41, 0.19, 0.13, 0.1][k]);
        if (cap && k >= 3) color.lerp(tint, (top ? 0.86 : 0.62) - layer * 0.14);
        color.multiplyScalar(1 + Math.min(0.22, Math.max(-0.24, steep * 0.31)) * (k / 4));
        colors.push(color.r, color.g, color.b);
        if (i && k) {
          const b = offset + i * 5 + k;
          indices.push(b - 6, b - 1, b, b - 6, b, b - 5);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }));
}

// 远处的亮星使用屏幕上限尺寸，避免移动时变成直径很大的白圆。
export function starField() {
  const positions = [],
    colors = [];
  const color = new THREE.Color();
  let seed = 2244;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let angle = rng() * Math.PI;
  for (let i = 0; i < 2600; i++) {
    angle += 2.39996323;
    const h = rng() * 0.73 + 0.045;
    const r = 355 * Math.sqrt(1 - h * h);
    positions.push(Math.sin(angle) * r, 355 * h, Math.cos(angle) * r);
    color.setHex(i % 3 === 0 ? 0xffdcaa : 0xbce8ff).multiplyScalar(0.35 + rng() * 0.64);
    colors.push(color.r, color.g, color.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 1.65,
      transparent: true,
      opacity: 0.91,
      depthWrite: false,
      vertexColors: true,
      fog: false,
      map: makeCanvasTexture(32, 32, (ctx) => {
        const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 16);
        g.addColorStop(0, 'white');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 32, 32);
      }),
    }),
  );
}

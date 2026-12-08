#!/usr/bin/env node
/**
 * Tripo3D AI 高模角色生成脚本（生成 3A/皮克斯级带 PBR 贴图的 .glb 放入 public/models/heroes/）
 *
 * 用法：
 *   TRIPO_API_KEY=tsk_xxx node scripts/gen-hero-glb.mjs elsa
 *   TRIPO_API_KEY=tsk_xxx node scripts/gen-hero-glb.mjs elsa --image ./elsa-ref.png
 *   TRIPO_API_KEY=tsk_xxx node scripts/gen-hero-glb.mjs --all
 *   node scripts/gen-hero-glb.mjs --list
 *
 * 参数：
 *   --image <path>   图生 3D（推荐！放一张高清角色全身正面参考图，还原度最高）
 *   --rig            生成后自动调用 Tripo3D 绑骨（animate_rig）
 *   --version <ver>  Tripo 模型版本，默认 v2.5-20250123
 *   --all            依次生成全部 8 位明星角色
 *   --list           列出全部 8 位角色 ID 与内置 AAA 提示词
 *
 * 提示：也可以直接在 https://studio.tripo3d.ai 网页端生成并导出 .glb，
 *       重命名为 <heroId>.glb（例如 elsa.glb）放到 public/models/heroes/，
 *       重启 dev 或重新 build 即自动生效。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/models/heroes');
const API_BASE = 'https://api.tripo3d.ai/v2/openapi';

const HERO_PROMPTS = {
  elsa: 'Disney Pixar 3D animated film quality full-body character of Snow Queen Elsa, graceful heart-shaped face, expressive sparkling ice-blue eyes, rosy cheeks, gentle smile, voluminous platinum-blonde side-swept hair with long thick braid over her left shoulder decorated with tiny crystal snowflakes, shimmering ice-blue satin off-shoulder gown with intricate frost embroidery and translucent sheer snowflake cape, crystal heels, neutral A-pose standing straight facing forward, ultra clean PBR textures, studio lighting, movie-grade 3D character asset',
  snowwhite: 'Disney Pixar 3D animated film quality full-body character of Snow White princess, sweet expressive face with large warm brown eyes, short wavy jet-black bob hair with iconic bright red satin bow headband, royal blue puff-sleeve bodice with red teardrops, crisp white standing collar, flowing butter-yellow silk floor-length skirt, red cape, neutral A-pose standing straight facing forward, ultra clean PBR textures, movie-grade 3D character asset',
  pikachu: 'Pixar Nintendo 3D movie quality full-body character of cute yellow electric mouse Pikachu, glossy dark eyes with bright catchlights, rosy red circular cheeks, long yellow ears with black tips, fluffy yellow fur texture, brown back stripes, iconic lightning-bolt shaped tail, cheerful smile, standing upright facing forward, clean PBR materials, game-ready 3D asset',
  nick: 'Disney Pixar 3D animated film quality full-body character of clever red fox Nick Wilde in Zootopia style, vibrant orange-red fur with cream muzzle and belly, expressive half-lidded green eyes with charming smirk, large pointed fox ears with dark tips, fluffy bushy tail, bright green Hawaiian leaf-print collared shirt, striped burgundy necktie, khaki trousers, neutral A-pose facing forward, PBR textures',
  minion: 'Illumination 3D animated film quality full-body character of cheerful yellow Minion, glossy metallic silver double-lens goggles with big expressive brown eyes behind glass, denim blue overalls with stitched pocket and brass buttons, black rubber gloves and boots, tiny sprouting black hairs on top, playful smile, standing upright facing forward, clean PBR textures',
  qiqiang: 'Chinese 3D animated film quality full-body character of cheerful cartoon lumberjack Logger Vick (Guangtouqiang), expressive friendly cartoon face with stubble and mischievous grin, iconic tan fur-lined ushanka trapper hat with ear flaps, red and black plaid flannel shirt, brown work vest, rugged work boots, neutral A-pose facing forward, clean PBR textures',
  spiderman: 'AAA superhero 3D animated film quality full-body character of Spider-Man in athletic stylized proportions, sleek crimson red and royal blue textured fabric suit with crisp raised black webbing pattern, large expressive white angular mask lenses with black rims, black spider emblem on chest, dynamic clean anatomy, neutral A-pose facing forward, PBR textures',
  ultraman: 'AAA 3D tokusatsu hero full-body character of classic Ultraman, sleek brushed metallic titanium-silver armored bodysuit with vibrant crimson-red chest and limb patterns, iconic domed silver helmet with central crest fin, glowing golden faceted oval eyes, luminous sky-blue circular Color Timer crystal on chest, heroic proportions, neutral A-pose facing forward, clean PBR metallic materials',
};

function parseArgs(argv) {
  const args = { heroes: [], image: null, rig: false, all: false, list: false, version: 'v2.5-20250123' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') args.all = true;
    else if (a === '--list') args.list = true;
    else if (a === '--rig') args.rig = true;
    else if (a === '--image') args.image = argv[++i];
    else if (a === '--version') args.version = argv[++i];
    else if (!a.startsWith('-')) args.heroes.push(a);
  }
  return args;
}

async function tripoRequest(apiKey, endpoint, opts = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(opts.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.code && json.code !== 0)) {
    throw new Error(`Tripo API error (${res.status}): ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function uploadImage(apiKey, imagePath) {
  const buf = await fs.readFile(imagePath);
  const ext = path.extname(imagePath).toLowerCase().replace('.', '') || 'png';
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), path.basename(imagePath));
  const data = await tripoRequest(apiKey, '/upload', { method: 'POST', body: form });
  return { image_token: data.image_token, type: ext === 'jpeg' ? 'jpg' : ext };
}

async function pollTask(apiKey, taskId, label) {
  const started = Date.now();
  while (true) {
    const data = await tripoRequest(apiKey, `/task/${taskId}`);
    const pct = data.progress ?? 0;
    const elapsed = Math.round((Date.now() - started) / 1000);
    process.stdout.write(`\r[${label}] status=${data.status} progress=${pct}% (${elapsed}s)   `);
    if (data.status === 'success') {
      process.stdout.write('\n');
      return data;
    }
    if (data.status === 'failed' || data.status === 'cancelled' || data.status === 'banned') {
      process.stdout.write('\n');
      throw new Error(`Task ${taskId} ended with status=${data.status}`);
    }
    await new Promise((r) => setTimeout(r, 3500));
  }
}

async function generateHero(apiKey, heroId, { image, rig, version }) {
  const prompt = HERO_PROMPTS[heroId];
  if (!prompt) {
    throw new Error(`Unknown hero "${heroId}". Available: ${Object.keys(HERO_PROMPTS).join(', ')}`);
  }

  let taskBody;
  if (image) {
    console.log(`[${heroId}] Uploading reference image: ${image}`);
    const fileMeta = await uploadImage(apiKey, image);
    taskBody = {
      type: 'image_to_model',
      model_version: version,
      file: { type: fileMeta.type, file_token: fileMeta.image_token },
      texture: true,
      pbr: true,
    };
  } else {
    console.log(`[${heroId}] Submitting text_to_model (${version})...`);
    taskBody = {
      type: 'text_to_model',
      model_version: version,
      prompt,
      texture: true,
      pbr: true,
    };
  }

  const created = await tripoRequest(apiKey, '/task', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(taskBody),
  });
  let taskId = created.task_id;
  console.log(`[${heroId}] Task created: ${taskId}`);
  let done = await pollTask(apiKey, taskId, heroId);

  if (rig) {
    console.log(`[${heroId}] Submitting animate_rig...`);
    const rigTask = await tripoRequest(apiKey, '/task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'animate_rig',
        original_model_task_id: taskId,
        out_format: 'glb',
      }),
    });
    taskId = rigTask.task_id;
    done = await pollTask(apiKey, taskId, `${heroId}:rig`);
  }

  const modelUrl = done.output?.pbr_model || done.output?.model || done.result?.pbr_model?.url || done.result?.model?.url;
  if (!modelUrl) {
    throw new Error(`No downloadable .glb URL in Tripo response: ${JSON.stringify(done.output || done.result)}`);
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, `${heroId}.glb`);
  console.log(`[${heroId}] Downloading .glb -> ${outPath}`);
  const glbRes = await fetch(modelUrl);
  if (!glbRes.ok) throw new Error(`Failed to download .glb (${glbRes.status})`);
  const arrBuf = await glbRes.arrayBuffer();
  await fs.writeFile(outPath, Buffer.from(arrBuf));
  const mb = (arrBuf.byteLength / (1024 * 1024)).toFixed(2);
  console.log(`[${heroId}] Saved ${outPath} (${mb} MB). Restart Vite dev or run npm run build to use it.`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.list || (!args.all && args.heroes.length === 0)) {
    console.log('Available heroes:');
    for (const [id, prompt] of Object.entries(HERO_PROMPTS)) {
      console.log(`  - ${id}: ${prompt.slice(0, 96)}...`);
    }
    console.log('\nUsage: TRIPO_API_KEY=tsk_xxx node scripts/gen-hero-glb.mjs elsa [--image ref.png] [--rig]');
    return;
  }

  const apiKey = process.env.TRIPO_API_KEY;
  if (!apiKey) {
    console.error('Error: TRIPO_API_KEY environment variable is required.');
    console.error('Get one at https://platform.tripo3d.ai and run:');
    console.error('  TRIPO_API_KEY=tsk_xxx node scripts/gen-hero-glb.mjs elsa');
    process.exit(1);
  }

  const targets = args.all ? Object.keys(HERO_PROMPTS) : args.heroes;
  for (const heroId of targets) {
    await generateHero(apiKey, heroId, args);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

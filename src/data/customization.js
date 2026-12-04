// 明星骑手、自行车涂装与伴飞宠物定制配置
// 仅保留 8 位经典动画明星骑手（皮卡丘免费开局，其余用星星解锁）
//
// ── 星星经济：价格按「一局能赚多少」换算 ──
//
// 一局 15 题（目标首次答对率 ~90%）约 220 颗答题星 + 路上拾取 ~75 颗 ≈ 300 颗/局，
// 所以定价统一以「局」为单位：1 局 ≈ 300 星。
//   · 起手档 4~5 局（1200~1500 星）：第一款宠物、涂装、付费骑手
//   · 中段档 8~9 局（2400~2700 星）：其余宠物 / 涂装 / 中段骑手
//   · 长期档 20~30 局（6000~9000 星）：四位顶级明星骑手
//
// 同类内梯度平缓（约 ×1.02–1.17），品类价值 骑手 > 宠物 > 单车（不再出现涂装比骑手贵）；
// 全收集 53250 星 ≈ 178 局（每天 3~4 局约 6–8 周）。
// 单局收入比上一版 ×5、单品价格比上一版 ×16–40：数字更大、目标拉得更长。

export const RIDERS = [
  {
    id: 'pikachu',
    kind: 'hero',
    bg: 0xfff6cf,
    name: '皮卡丘',
    breed: '电系伙伴',
    cost: 0,
    desc: '圆滚滚的十万伏特萌神，红脸蛋加闪电大尾巴',
    colors: { body: 0xffd629, helmet: 0xffd629, visor: 0xffffff, scarf: 0xff3b3b, shirt: 0xffd629 },
    hero: {
      skin: 0xffd629,
      tip: 0x1e1e26,
      cheek: 0xff3333,
      stripe: 0x8a4b1f,
      eye: 0x181820,
      legs: 0xffd629,
      shoes: 0xe6b800,
      sleeve: 0xffd629,
      hand: 0xffd629,
      bolt: 0xffd629,
      cape: null,
    },
  },
  {
    id: 'nick',
    kind: 'hero',
    bg: 0xffeedd,
    name: '尼克',
    breed: '狐狸警官',
    cost: 1400,
    desc: '标志绿夏威夷花衬衫配条纹领带，还有蓬松大狐狸尾',
    colors: { body: 0xe6722a, helmet: 0x2f4a73, visor: 0xffffff, scarf: 0x3b2d54, shirt: 0x68b845 },
    hero: {
      skin: 0xe6722a,
      fur: 0xe6722a,
      cream: 0xfdf2dc,
      tip: 0x2b211c,
      eye: 0x52b848,
      legs: 0x5c4a3d,
      shoes: 0x2b2420,
      sleeve: 0x68b845,
      hand: 0xe6722a,
      badge: 0xffd166,
      tie: 0x2d325a,
      tieStripe: 0xe85d92,
      cape: null,
    },
  },
  {
    id: 'minion',
    kind: 'hero',
    bg: 0xfff4cf,
    name: '小黄人',
    breed: '香蕉小兵',
    cost: 2650,
    desc: '经典圆胶囊大身子，金属护目镜配牛仔背带裤',
    colors: { body: 0xffe033, helmet: 0xcdd6e0, visor: 0xffffff, scarf: 0x2552a8, shirt: 0xffe033 },
    hero: {
      skin: 0xffe033,
      goggle: 0xc2ccd8,
      strap: 0x1e2028,
      eye: 0x7c4f2b,
      overalls: 0x2552a8,
      legs: 0x2552a8,
      shoes: 0x1b1d24,
      sleeve: 0xffe033,
      hand: 0x1b1d24,
      hair: 0x1b1d24,
      cape: null,
    },
  },
  {
    id: 'qiqiang',
    kind: 'hero',
    bg: 0xfff0d2,
    name: '光头强',
    breed: '森林导游',
    cost: 2700,
    desc: '经典红褐雷锋护耳棉帽、小胡子与亮黄马甲',
    colors: { body: 0xf5c89b, helmet: 0xc83e2b, visor: 0xffd27d, scarf: 0x8d6e63, shirt: 0xffb703 },
    hero: {
      skin: 0xf5c89b,
      nose: 0xe87d5e,
      hat: 0xb83b28,
      hatFur: 0xf5d69b,
      mustache: 0x3b2c22,
      brow: 0x33261d,
      eye: 0x202028,
      legs: 0x36558f,
      shoes: 0x5c3e2b,
      sleeve: 0xd64545,
      hand: 0xf5c89b,
      plaid: 0xa62c2c,
      vest: 0xffb703,
      cape: null,
    },
  },
  {
    id: 'snowwhite',
    kind: 'hero',
    bg: 0xffe9ef,
    name: '白雪公主',
    breed: '童话公主',
    cost: 6000,
    desc: '经典黑波波卷发、红蝴蝶结、白色立领与明黄公主裙',
    colors: { body: 0xffeadc, helmet: 0x1f4e99, visor: 0xffffff, scarf: 0xe01e37, shirt: 0x1f4e99 },
    hero: {
      skin: 0xffeadc,
      hair: 0x18151f,
      eye: 0x4e3524,
      lip: 0xe01e37,
      cape: 0xd91c34,
      skirt: 0xffd43b,
      legs: 0xffd43b,
      shoes: 0x1f4e99,
      sleeve: 0x3b82f6,
      hand: 0xffeadc,
      bow: 0xe01e37,
    },
  },
  {
    id: 'spiderman',
    kind: 'hero',
    bg: 0xffe0e0,
    name: '蜘蛛侠',
    breed: '超级英雄',
    cost: 7000,
    desc: '高对比红蓝战衣、清晰蛛网面罩与锐利白色大眼',
    colors: { body: 0xe61c24, helmet: 0xe61c24, visor: 0xffffff, scarf: 0x1d4ed8, shirt: 0xe61c24 },
    hero: {
      skin: 0xe61c24,
      mask: 0xe61c24,
      blue: 0x1d4ed8,
      web: 0x111118,
      eye: 0xffffff,
      legs: 0x1d4ed8,
      shoes: 0xe61c24,
      sleeve: 0xe61c24,
      hand: 0xe61c24,
      cape: null,
    },
  },
  {
    id: 'ultraman',
    kind: 'hero',
    bg: 0xe3f4ff,
    name: '奥特曼',
    breed: '光之巨人',
    cost: 8000,
    desc: '经典银红战甲、发光咸蛋金眼与胸口蓝水晶计时器',
    colors: { body: 0xe4e8ef, helmet: 0xe4e8ef, visor: 0xffe45e, scarf: 0xe62632, shirt: 0xe4e8ef },
    hero: {
      skin: 0xe4e8ef,
      crest: 0xe4e8ef,
      stripe: 0xe62632,
      eye: 0xffe966,
      beamLamp: 0x48f5a8,
      timer: 0x2ec5ff,
      legs: 0xe4e8ef,
      shoes: 0xe62632,
      sleeve: 0xe4e8ef,
      hand: 0xe4e8ef,
      cape: null,
    },
  },
  {
    id: 'elsa',
    kind: 'hero',
    bg: 0xdff4ff,
    name: '艾莎',
    breed: '冰雪女王',
    cost: 9000,
    desc: '铂金麻花长辫、冰晶皇冠、亮片冰蓝礼服与星光纱披风',
    colors: { body: 0xfddbc4, helmet: 0x5bc8f5, visor: 0xffffff, scarf: 0xb8ebff, shirt: 0x5bc8f5 },
    hero: {
      skin: 0xfddbc4,
      hair: 0xfcf0c0,
      hairDark: 0xe5d08a,
      eye: 0x3b9ee8,
      lip: 0xe07a96,
      cape: 0xbef0ff,
      skirt: 0x48b8ec,
      legs: 0x6cc8f0,
      shoes: 0x9ce2ff,
      sleeve: 0x8edbf9,
      hand: 0xfddbc4,
      tiara: 0xe8f7ff,
      gem: 0x38d9ff,
    },
  },
];

export const BIKES = [
  {
    id: 'sunny',
    bg: 0xfff3d6,
    name: '阳光橙',
    breed: '经典座驾',
    desc: '活力阳光橙车架配金色星芒拖尾',
    colorHex: '#ff9f1c',
    cost: 0,
    frame: 0xff9f1c,
    accent: 0xffd166,
    rim: 0x38b6ff,
    trail: 0xffd166,
  },
  {
    id: 'mint',
    bg: 0xdffaf5,
    name: '薄荷旋风',
    breed: '疾风单车',
    desc: '清凉薄荷绿车架配霓虹粉轮毂',
    colorHex: '#2ec4b6',
    cost: 1300,
    frame: 0x2ec4b6,
    accent: 0xb8f2e6,
    rim: 0xff6b9d,
    trail: 0x72efdd,
  },
  {
    id: 'berry',
    bg: 0xffe4ee,
    name: '草莓泡泡',
    breed: '甜心单车',
    desc: '草莓泡泡粉车架配闪耀金轮毂',
    colorHex: '#ff5d8f',
    cost: 2400,
    frame: 0xff5d8f,
    accent: 0xffd6e0,
    rim: 0xffe66d,
    trail: 0xff85b3,
  },
  {
    id: 'cosmic',
    bg: 0xeae6ff,
    name: '星际极光',
    breed: '星际战车',
    desc: '极光紫炫彩车架配冰蓝星河拖尾',
    colorHex: '#6c5ce7',
    cost: 2450,
    frame: 0x6c5ce7,
    accent: 0x5ef2ff,
    rim: 0xf72585,
    trail: 0x5ef2ff,
  },
];

export const PETS = [
  {
    id: 'star',
    bg: 0xfff4d6,
    name: '发光小星',
    breed: '小星星',
    kind: 'pal',
    cost: 0,
    desc: '开局就陪着你的发光小星星',
    color: 0xffd93d,
    accent: 0xffffff,
  },
  {
    id: 'bee',
    bg: 0xfff6d9,
    name: '糖果小蜜蜂',
    breed: '小蜜蜂',
    kind: 'pal',
    cost: 1200,
    desc: '嗡嗡扇翅膀的甜筒小蜜蜂',
    color: 0xffc824,
    accent: 0x2b2d42,
  },
  {
    id: 'dragon',
    bg: 0xe6f4ff,
    name: '迷你小飞龙',
    breed: '小飞龙',
    kind: 'pal',
    cost: 1500,
    desc: '会扇翅膀喷彩虹火苗的萌龙宝宝',
    color: 0x5ef2ff,
    accent: 0xa855f7,
  },
  {
    id: 'unicorn',
    bg: 0xfff0f8,
    name: '彩虹独角兽',
    breed: '独角兽',
    kind: 'pal',
    cost: 2500,
    desc: '头顶金角、挥舞天使羽翼的七彩小飞马',
    color: 0xffffff,
    accent: 0xff85b3,
  },
  {
    id: 'cloud',
    bg: 0xe8f7ff,
    name: '软糖云宝宝',
    breed: '小云朵',
    kind: 'pal',
    cost: 2550,
    desc: '顶着迷你小彩虹的软绵绵云朵精灵',
    color: 0xf8fcff,
    accent: 0x72efdd,
  },
  {
    id: 'robo',
    bg: 0xedf2ff,
    name: '波波小飞碟',
    breed: '星际机器人',
    kind: 'pal',
    cost: 2600,
    desc: '带电子笑脸屏和离子光环的太空小跟班',
    color: 0x4cc9f0,
    accent: 0xffd166,
  },
];

// ── 加速道具（可重复兑换的消耗品）──
//
// 与上面的「永久装扮」不同：道具买一张用一张，激活后按真实时间计时 15 分钟，
// 期间骑行速度乘以 mul，到点自动失效（存档里只留一个 activeBoost）。
// 没用掉的张数留在库存里，下次打开商店还能继续用 —— 所以可以反复兑换。
//
// 定价按「局」算：1 局 ≈ 300 星。15 分钟的加速大约覆盖好几局骑行，
// 1.5 倍定 2 局、2 倍定 3 局出头，属于「想冲一次好名次就买一张」的价格。
export const SPEED_BOOSTS = [
  {
    id: 'boost15',
    name: '1.5 倍速加速',
    short: '1.5×',
    breed: '骑行速度 ×1.5',
    desc: '15 分钟内骑行速度 ×1.5，到点自动失效',
    cost: 600,
    mul: 1.5,
    minutes: 15,
    bg: 0xdffaf5,
    color: '#00b39b',
  },
  {
    id: 'boost2',
    name: '2 倍速加速',
    short: '2×',
    breed: '骑行速度 ×2',
    desc: '15 分钟内骑行速度 ×2，到点自动失效',
    cost: 1000,
    mul: 2,
    minutes: 15,
    bg: 0xffe7db,
    color: '#ff5d3b',
  },
];

export function getRiderCfg(id) {
  return RIDERS.find((r) => r.id === id) || RIDERS[0];
}
export function getBikeCfg(id) {
  return BIKES.find((b) => b.id === id) || BIKES[0];
}
export function getPetCfg(id) {
  return PETS.find((p) => p.id === id) || PETS[0];
}
export function getBoostCfg(id) {
  return SPEED_BOOSTS.find((b) => b.id === id) || SPEED_BOOSTS[0];
}

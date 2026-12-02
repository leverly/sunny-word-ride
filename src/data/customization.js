// 车库装扮：3 位可爱 3D 小动物骑手 + 4 套单车涂装 + 伴飞小伙伴（星星商店商品）
export const RIDERS = [
  {
    id: 'bunny',
    name: '元气小兔',
    emoji: '🐰',
    cost: 0,
    desc: '长耳朵随风摇摆的活力骑手',
    colors: { body: 0xfff8f0, innerEar: 0xffa6c1, helmet: 0xff6b6b, visor: 0x4cc9f0, scarf: 0xffd166, shirt: 0x38b6ff },
  },
  {
    id: 'panda',
    name: '功夫熊猫',
    emoji: '🐼',
    cost: 25,
    desc: '圆滚滚的竹林冠军小骑手',
    colors: { body: 0xffffff, patch: 0x262936, helmet: 0x2ec46a, visor: 0xffe66d, scarf: 0xff595e, shirt: 0xff9f1c },
  },
  {
    id: 'dino',
    name: '闪电恐龙',
    emoji: '🦖',
    cost: 50,
    desc: '自带可爱小背鳍的冲刺达人',
    colors: { body: 0x4cd964, belly: 0xfff099, spike: 0xff9f1c, helmet: 0x7c5cff, visor: 0x5ef2ff, scarf: 0xff6b8b, shirt: 0x5e60ce },
  },
];

export const BIKES = [
  {
    id: 'sunny',
    name: '阳光橙风',
    colorHex: '#ff8c24',
    cost: 0,
    frame: 0xff8c24,
    accent: 0xffe047,
    rim: 0x38b6ff,
    trail: 0xffd166,
  },
  {
    id: 'mint',
    name: '薄荷清风',
    colorHex: '#22d3a6',
    cost: 20,
    frame: 0x22d3a6,
    accent: 0xffffff,
    rim: 0xffd166,
    trail: 0x5ef2d6,
  },
  {
    id: 'berry',
    name: '草莓泡泡',
    colorHex: '#ff5d8f',
    cost: 35,
    frame: 0xff5d8f,
    accent: 0xffd6e0,
    rim: 0xffe66d,
    trail: 0xff85b3,
  },
  {
    id: 'cosmic',
    name: '星际极光',
    colorHex: '#6c5ce7',
    cost: 60,
    frame: 0x6c5ce7,
    accent: 0x5ef2ff,
    rim: 0xf72585,
    trail: 0x5ef2ff,
  },
];

/**
 * 伴飞小伙伴 —— 星星商店卖的就是这里的东西。
 *
 * kind 决定商店分栏：'cat'（猫咪家族）/ 'pal'（老伙计：星星、蜜蜂、飞龙）。
 * cost 是解锁价格（单位：颗星），0 = 开局就有。
 *
 * 六只猫共用 world/rider.js 里的 buildCat 一套建模，靠 `cat` 里的参数
 * （毛色、眼 色、花纹类型、蓬松度）变出不同品种 —— 不是六份复制粘贴的模型。
 * 这样以后加第七只猫只写一段配色，不动建模代码。
 */
export const PETS = [
  // ── 老伙计（不是猫）──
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
    cost: 20,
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
    cost: 45,
    desc: '会喷彩虹尾焰的迷你飞龙',
    color: 0x5ef2ff,
    accent: 0xa855f7,
  },

  // ── 猫咪家族 ──
  {
    id: 'cat-orange',
    bg: 0xffe9cf,
    name: '橘子猫',
    breed: '橘猫',
    kind: 'cat',
    cost: 15,
    desc: '圆滚滚的小橘猫，尾巴最爱摇来摇去',
    cat: {
      fur: 0xffa64d,
      furDark: 0xd97b28,
      belly: 0xfff1dd,
      inner: 0xffb3c6,
      eye: 0x3f8f5a,
      whisker: 0xfff4e2,
      pattern: 'tabby',
      fluffy: 0,
    },
  },
  {
    id: 'cat-cow',
    bg: 0xd9e6f7,
    name: '奶糖猫',
    breed: '奶牛猫',
    kind: 'cat',
    cost: 30,
    desc: '黑白花的小奶牛猫，一只耳朵是黑的',
    cat: {
      fur: 0xfffaf4,
      furDark: 0x2f3038,
      belly: 0xffffff,
      inner: 0xffb3c6,
      eye: 0x7fc9ff,
      whisker: 0xb8c2d0,
      pattern: 'cow',
      patch: 0x2f3038,
      fluffy: 0,
    },
  },
  {
    id: 'cat-black',
    bg: 0xffe9d2,
    name: '月牙',
    breed: '黑猫',
    kind: 'cat',
    cost: 45,
    desc: '琥珀色眼睛的小黑猫，夜里会发亮',
    cat: {
      fur: 0x3a3a48,
      furDark: 0x23232c,
      belly: 0x4a4a5a,
      inner: 0xff9fb6,
      eye: 0xffc93c,
      eyeGlow: 0xffb703,
      whisker: 0xf2f4ff,
      pattern: 'solid',
      fluffy: 0.15,
    },
  },
  {
    id: 'cat-calico',
    bg: 0xffdfe7,
    name: '花花',
    breed: '三花猫',
    kind: 'cat',
    cost: 60,
    desc: '橘、黑、白三色的幸运小花猫',
    cat: {
      fur: 0xfffaf4,
      furDark: 0x2f3038,
      belly: 0xffffff,
      inner: 0xffb3c6,
      eye: 0x6fbf73,
      whisker: 0xb8c2d0,
      pattern: 'calico',
      patch: 0x2f3038,
      patch2: 0xff9a4d,
      fluffy: 0,
    },
  },
  {
    id: 'cat-siamese',
    bg: 0xd8ecdb,
    name: '可可',
    breed: '暹罗猫',
    kind: 'cat',
    cost: 80,
    desc: '奶油色身子、深色小脸蛋的暹罗猫',
    cat: {
      fur: 0xf6e6cf,
      furDark: 0x8b6f52,
      belly: 0xfff7ea,
      inner: 0xd9a8a8,
      eye: 0x59c3ff,
      whisker: 0xd8cdbb,
      pattern: 'siamese',
      mask: 0x5b4636,
      fluffy: 0.1,
    },
  },
  {
    id: 'cat-persian',
    bg: 0xe4d8ff,
    name: '雪球',
    breed: '波斯猫',
    kind: 'cat',
    cost: 100,
    desc: '毛茸茸的大尾巴波斯猫，走路飘着',
    cat: {
      fur: 0xfdf7ef,
      furDark: 0xe0d3c2,
      belly: 0xffffff,
      inner: 0xffb3c6,
      eye: 0x5ec8ff,
      whisker: 0xc9bfae,
      pattern: 'solid',
      fluffy: 1,
    },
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
export function getPetsOfKind(kind) {
  return PETS.filter((p) => p.kind === kind);
}

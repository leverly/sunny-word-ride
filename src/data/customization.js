// 车库装扮：3 位可爱 3D 小动物骑手 + 4 套单车涂装 + 3 只伴飞小精灵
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

export const PETS = [
  {
    id: 'star',
    name: '发光小星',
    emoji: '⭐',
    cost: 0,
    color: 0xffd93d,
    accent: 0xffffff,
  },
  {
    id: 'bee',
    name: '糖果小蜜蜂',
    emoji: '🐝',
    cost: 20,
    color: 0xffc824,
    accent: 0x2b2d42,
  },
  {
    id: 'dragon',
    name: '迷你小飞龙',
    emoji: '🐲',
    cost: 45,
    color: 0x5ef2ff,
    accent: 0xa855f7,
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

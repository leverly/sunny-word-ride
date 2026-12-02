// 明星骑手、自行车涂装与伴飞宠物定制配置
// 仅保留 8 位经典动画明星骑手（皮卡丘免费开局，其余用星星解锁）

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
    cost: 30,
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
    cost: 45,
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
    cost: 60,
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
    cost: 80,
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
    cost: 100,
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
    cost: 120,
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
    cost: 140,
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
    cost: 45,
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
    cost: 80,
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
    cost: 130,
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
    cost: 65,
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
    cost: 80,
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
    cost: 100,
    desc: '带电子笑脸屏和离子光环的太空小跟班',
    color: 0x4cc9f0,
    accent: 0xffd166,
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

// ── 伙伴成长等级（P3：情感陪伴与长期归属感）──────────────────────
export const COMPANION_LEVELS = [
  { lv: 1, minXp: 0, title: '初次同行' },
  { lv: 2, minXp: 20, title: '默契搭档' },
  { lv: 3, minXp: 60, title: '单词战友' },
  { lv: 4, minXp: 130, title: '闪耀拍档' },
  { lv: 5, minXp: 240, title: '传奇伙伴' },
];

export function getCompanionLevelInfo(xp = 0) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  let cur = COMPANION_LEVELS[0];
  let next = null;
  for (let i = 0; i < COMPANION_LEVELS.length; i++) {
    if (safeXp >= COMPANION_LEVELS[i].minXp) {
      cur = COMPANION_LEVELS[i];
      next = COMPANION_LEVELS[i + 1] || null;
    }
  }
  const span = next ? next.minXp - cur.minXp : 1;
  const into = next ? safeXp - cur.minXp : span;
  return {
    lv: cur.lv,
    title: cur.title,
    xp: safeXp,
    nextXp: next ? next.minXp : null,
    progress: next ? Math.min(1, into / span) : 1,
    isMax: !next,
  };
}

const HERO_LINES = {
  pikachu: {
    home: '皮卡！今天也一起跨栏收单词吧！',
    combo: '皮卡皮卡！十万伏特连击太帅啦！',
    win: (n) => `皮卡！我们一起一次拿下 ${n} 个单词，电力满格！`,
    encourage: (n) => `皮卡！拿下了 ${n} 个词，错题再练一遍就能全收服！`,
  },
  nick: {
    home: '嘿搭档，15 道词门而已，轻松拿捏！',
    combo: '漂亮！这波反应比狐狸警官还机敏！',
    win: (n) => `干得漂亮！一次攻克 ${n} 个单词，给你点个赞！`,
    encourage: (n) => `已经拿下 ${n} 个词啦，剩下的错题我们马上搞定！`,
  },
  minion: {
    home: 'Bello！出发骑车拿星星买香蕉去！',
    combo: '哇塞！连续答对，香蕉能量爆棚！',
    win: (n) => `Bello！一次跨过 ${n} 道词门，欢呼起来！`,
    encourage: (n) => `答对了 ${n} 个词哦，多练一次就会超厉害！`,
  },
  qiqiang: {
    home: '走喽！骑上单车去森林里认新词！',
    combo: '哎呀真厉害！这连击我都佩服！',
    win: (n) => `好家伙！一次拿下 ${n} 个单词，森林第一名！`,
    encourage: (n) => `这次拿下了 ${n} 个词，稳稳再来一局准能全对！`,
  },
  snowwhite: {
    home: '小鸟都在唱歌呢，我们一起认识新单词吧！',
    combo: '太棒啦！每跨过一栏都闪闪发光！',
    win: (n) => `真了不起！一次记住了 ${n} 个单词！`,
    encourage: (n) => `已经记住 ${n} 个词啦，错题轻轻复习一下就会了！`,
  },
  spiderman: {
    home: '蜘蛛感应启动！准备跨过所有单词栏！',
    combo: '超级连击！你的词汇蜘蛛网越织越牢啦！',
    win: (n) => `完美出击！一次搞定 ${n} 个单词，超级英雄！`,
    encourage: (n) => `拿下了 ${n} 个词！错题交给专练，马上反败为胜！`,
  },
  ultraman: {
    home: '光之能量充能完毕，准备出发闯关！',
    combo: '光芒万丈！连击能量全开！',
    win: (n) => `太强了！光之战士一次征服 ${n} 个单词！`,
    encourage: (n) => `成功拿下 ${n} 个词，继续蓄能很快就能满星！`,
  },
  elsa: {
    home: '冰雪赛道已铺好，让我们优雅闯关吧！',
    combo: '闪耀连击！每一步都像冰晶一样精准！',
    win: (n) => `精彩极了！一次点亮 ${n} 个单词星辰！`,
    encourage: (n) => `已经点亮 ${n} 个词，再练一次就会更加闪耀！`,
  },
};

export function getCompanionDialogue(riderId, type, count = 0) {
  const pack = HERO_LINES[riderId] || HERO_LINES.pikachu;
  const entry = pack[type];
  return typeof entry === 'function' ? entry(count) : entry || pack.home;
}

// 单人骑行速度档。
//
// 道路改成蜿蜒曲线后，19 的速度在短波弯上甩得厉害；这里把「骑多快」交还给玩家：
// 1 档慢骑默认，2 档标准，3 档快骑。档位只影响世界前进速度，
// 不影响题目难度、作答时间、星星收入，也不影响双人对战（双人固定标准档）。
//
// 排行榜按耗时排名，所以三档各自一张榜（见 store.getRunRank）——
// 拿快档跑出来的时间不能和慢档混在一起比。
export const SPEED_TIERS = [
  {
    id: 'easy',
    level: 1,
    name: '1 档',
    label: '慢骑',
    value: 12.5,
    desc: '慢慢骑，弯道不晃',
  },
  {
    id: 'normal',
    level: 2,
    name: '2 档',
    label: '标准',
    value: 16.0,
    desc: '熟悉的标准速度',
  },
  {
    id: 'fast',
    level: 3,
    name: '3 档',
    label: '快骑',
    value: 19.0,
    desc: '更快，也更考验反应',
  },
];

export const DEFAULT_SPEED_ID = 'easy';

export const SPEED_MAP = Object.fromEntries(SPEED_TIERS.map((t) => [t.id, t.value]));

export const SPEED_KEYS = new Set(SPEED_TIERS.map((t) => t.id));

export function isSpeedId(id) {
  return SPEED_KEYS.has(id);
}

export function getSpeedTier(id) {
  return SPEED_TIERS.find((t) => t.id === id) || SPEED_TIERS[0];
}

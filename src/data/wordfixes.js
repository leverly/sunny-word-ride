/**
 * 词表修正层（人工校订，覆盖自动生成的 ket-source / pet-source）
 *
 * 两份 source 由脚本从外部词表导入，带着大量不该进考卷的东西：
 *   · 旧词典义项：hoodie「有冠乌鸦」、cola「结肠」、mum「菊花」、ID「遗传素质」
 *     —— 这些释义和考试词义毫无关系，孩子听到 hoodie 看到「有冠乌鸦」只能瞎猜；
 *   · 冷僻首义项：present「现在」、race「种族」、field「领域」、stamp「印」
 *     —— 题目只展示第一个义项，冷僻义项会把正确选项顶掉；
 *   · 台港译法：帐单 / 乳酪 / 咖哩 / 色拉 / 擦子 / 镭射碟 / 脚踏车；
 *   · 词性与释义打架：unhappy 标 n、horror 标 adj、action 标 adj；
 *   · 残留标记：`<美>`、`+体育馆`、`[相似]`、`...`、`copper便士`；
 *   · 拼写错误：suprising → surprising（连音频文件名都是错的）。
 *
 * source 文件头部写着「请勿手改」（重跑脚本会被覆盖），所以修正集中放在这里，
 * 由 wordbanks.js 的 makeWord() 在构建词库时套用。每条都注明改了什么、为什么。
 *
 * 字段：
 *   zh    覆盖中文释义（整条替换）
 *   pos   覆盖词性缩写（干扰项同质度打分依赖它，错了会拉来不相干的选项）
 *   posZh 覆盖词性中文（不传则按 pos 自动推导）
 */

// ── 公共词性中文表：改 pos 时同步 posZh，避免两处写歪 ──
const POS_ZH = {
  n: '名词',
  'n pl': '名词复数',
  v: '动词',
  adj: '形容词',
  adv: '副词',
  prep: '介词',
  conj: '连词',
  pron: '代词',
  det: '限定词',
  num: '数词',
  exclam: '感叹词',
  int: '感叹词',        // 中考词表用 int（yes）；和 exclam 同义
  'modal v': '情态动词',
  'aux v': '助动词',
  aux: '助动词',        // 中考词表把 could / should 标成 aux
  'phr v': '动词短语',
  'prep phr': '介词短语',
  phr: '短语',
};

/** 把 'adj, n' 这类复合词性拼成中文（去重，保持原顺序） */
export function posZhOf(pos) {
  const parts = String(pos || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const out = [];
  for (const p of parts) {
    const zh = POS_ZH[p] || POS_ZH[p.replace(/\s.*/, '')] || p;
    if (!out.includes(zh)) out.push(zh);
  }
  return out.join('、');
}

/**
 * KET 修正表。
 * 大部分是词性/释义对不上：KET 词表本身翻译质量较好，
 * 问题集中在「adj 却给了名词释义」「n 却给了形容词释义」以及 `...` 省略号。
 */
const KET_FIXES = {
  // 词性标错：action 是名词（「动作片」），原表标成 adj 且释义写成「动作的」
  action: { zh: '动作片；行动', pos: 'n' },
  // horror 是名词；原表标 adj 且释义「恐怖（片）」缺主语
  horror: { zh: '恐怖；恐怖片', pos: 'n' },
  // diving 是名词（动名词）；原表标 adj
  diving: { zh: '跳水；潜水', pos: 'n' },
  // right hand 是名词短语；原表标 adj
  'right hand': { zh: '右手', pos: 'n' },
  // poor thing 是名词短语（「可怜的人」）；原表标 adj
  'poor thing': { zh: '可怜的人', pos: 'n' },
  // unhappy 是形容词；原表标 n
  unhappy: { zh: '不开心的；不快乐的', pos: 'adj' },
  // pence 是复数名词
  pence: { zh: '便士（复数）', pos: 'n pl' },
  // v（versus）释义里的括号注释会原样上屏，改成纯中文
  v: { zh: '对；对阵', pos: 'prep' },
  // roast 兼 adj/v，原表词性顺序反了，释义「烤的；烤」也不通
  roast: { zh: '烤的；烘烤', pos: 'adj, v' },
  // 颜色词：词表只标 adj，但中文释义是名词（「绿色」）。补 n，避免
  // 干扰项打分时和纯形容词/纯名词都不同组
  green: { zh: '绿色；绿色的', pos: 'adj, n' },
  pink: { zh: '粉色；粉色的', pos: 'adj, n' },
  purple: { zh: '紫色；紫色的', pos: 'adj, n' },
  red: { zh: '红色；红色的', pos: 'adj, n' },
  white: { zh: '白色；白色的', pos: 'adj, n' },
  yellow: { zh: '黄色；黄色的', pos: 'adj, n' },
  // right / sweet：名词义在前，词性却没标 n
  right: { zh: '正确的；右边；权利', pos: 'adj, adv, n' },
  sweet: { zh: '甜的；糖果', pos: 'adj, n' },
  // 省略号：`...` 会原样上屏，统一成中文省略号
  'in front of': { zh: '在…前面' },
  inside: { zh: '在里面；在…之内' },
  into: { zh: '进入…之内' },
  than: { zh: '比；除…外' },
  // over 的首义项原本也是「在…上方」，和 above 完全撞车 —— 同一档里两个词
  // 的正确选项字面一模一样，等于同一个答案考两遍。词表自己给 over 的例句
  // 是「over 60 people」「all over the world」，考的是「多于 / 遍及」，
  // 把这两个提到首义项，和 above 的「在…上方」区分开。
  over: { zh: '多于；遍及；结束', pos: 'prep, adv' },
  // 「接（某人）」的括号注释会泄漏句式提示，改成自然说法
  'pick up': { zh: '捡起；接人' },
  // 括号里的英文注释会原样上屏（`出生（be born）`），既占宽又剧透
  born: { zh: '出生；天生的', pos: 'adj' },
  excuse: { zh: '原谅；借口', pos: 'v, n' },
  would: { zh: '会；愿意', pos: 'modal v' },
  // 「给某人打电话」里的「某人」是占位符，孩子会以为是生词
  'give somebody a call': { zh: '给人打电话', pos: 'v' },
};

/**
 * PET 修正表。
 * PET 词表从旧英汉词典导入，问题比 KET 严重得多：
 * 大量义项和考试词义无关（hoodie / cola / mum / ID / Ms），
 * 还有整条台港译法和词典残留标记。
 */
const PET_FIXES = {
  // ─────── 单字释义：多数是正常名词（猫/狗/树），但这几个是选错了义项 ───────
  // feeling 考的是「感觉」不是「摸」；tear 考「眼泪」不是「撕」；
  // volume 考「音量」不是「册」；tip 考「小费/建议」不是「顶」；
  // previously 考「以前」不是「先」；apply 考「申请」不是「涂」；
  // bar 考「酒吧」不是「条」；couple 考「一对/夫妻」；scene 考「场景」；
  // power 考「力量」；weight 考「重量」；row 考「排」没错但补全；
  // yard 考「院子」不是「码」；silk 是名词。
  feeling: { zh: '感觉；感情', pos: 'n' },
  tear: { zh: '眼泪；撕', pos: 'n, v' },
  volume: { zh: '音量；册', pos: 'n' },
  tip: { zh: '小费；建议', pos: 'n' },
  previously: { zh: '以前；先前', pos: 'adv' },
  apply: { zh: '申请；涂抹', pos: 'v' },
  bar: { zh: '酒吧；条', pos: 'n' },
  couple: { zh: '一对；夫妻', pos: 'n' },
  scene: { zh: '场景；场面', pos: 'n' },
  power: { zh: '力量；权力', pos: 'n' },
  weight: { zh: '重量；体重', pos: 'n' },
  yard: { zh: '院子；庭院', pos: 'n' },
  silk: { zh: '丝绸', pos: 'n' },
  quantity: { zh: '数量', pos: 'n' },
  species: { zh: '物种', pos: 'n' },
  beauty: { zh: '美；美景', pos: 'n' },
  shade: { zh: '阴凉处；树荫', pos: 'n' },
  row: { zh: '一排；行', pos: 'n' },
  tube: { zh: '管子；管', pos: 'n' },
  pipe: { zh: '管子；管道', pos: 'n' },

  // ─────── 残留英文注释 / 占位词 ───────
  // 「冷静点=calm down」里的英文会剧透；rug 的「揭露某人」是另一条词条串进来的
  'chill out': { zh: '冷静下来；放松', pos: 'phr v' },
  rug: { zh: '小块地毯', pos: 'n' },

  // ─────── 释义完全错误：和英文词义对不上，题目无法作答 ───────
  action: { zh: '动作片；行动', pos: 'n' },
  diving: { zh: '跳水；潜水', pos: 'n' },
  hoodie: { zh: '连帽衫', pos: 'n' },
  mum: { zh: '妈妈', pos: 'n' },
  ages: { zh: '很久；很长时间', pos: 'n pl' },
  prizes: { zh: '奖品（复数）', pos: 'n pl' },
  instance: { zh: '例子；实例', pos: 'n' },
  Ms: { zh: '女士（称呼）', pos: 'n' },
  ID: { zh: '身份证；身份证明', pos: 'n' },
  IT: { zh: '信息技术', pos: 'n' },
  cola: { zh: '可乐', pos: 'n' },
  coach: { zh: '长途汽车；教练', pos: 'n' },
  curtain: { zh: '窗帘', pos: 'n' },
  bin: { zh: '垃圾桶', pos: 'n' },
  celebrity: { zh: '名人', pos: 'n' },
  cricket: { zh: '板球', pos: 'n' },
  channel: { zh: '频道', pos: 'n' },
  cycle: { zh: '骑自行车；循环', pos: 'v, n' },
  mess: { zh: '混乱；杂乱', pos: 'n' },
  stall: { zh: '摊位；货摊', pos: 'n' },
  weekday: { zh: '工作日', pos: 'n' },
  'next to': { zh: '在…旁边', pos: 'prep' },
  'pick up': { zh: '捡起；接人', pos: 'phr v' },
  scary: { zh: '吓人的', pos: 'adj' },
  'take part': { zh: '参加', pos: 'v' },
  'look after': { zh: '照顾', pos: 'phr v' },
  'look out': { zh: '小心；当心', pos: 'phr v' },
  'end up': { zh: '最终成为；结果', pos: 'phr v' },
  'get on': { zh: '上（车）；相处', pos: 'phr v' },
  'break down': { zh: '（机器）出故障', pos: 'phr v' },
  'deal with': { zh: '处理；应付', pos: 'phr v' },
  'come on': { zh: '快点；加油', pos: 'phr v' },
  'dial up': { zh: '拨号上网', pos: 'phr v' },
  pence: { zh: '便士（复数）', pos: 'n pl' },
  // 拼写错误：源词表把 surprising 拼成了 suprising，音频文件名也跟着错。
  // public/audio/surprising-0b6b3c.mp3 已存在，改词后自动指向它。
  suprising: { word: 'surprising', zh: '令人惊讶的', pos: 'adj' },

  // ─────── 首义项冷僻：题目只展示第一个义项，冷僻义项会顶掉考试词义 ───────
  present: { zh: '礼物；现在的', pos: 'n, adj' },
  race: { zh: '赛跑；比赛', pos: 'n, v' },
  field: { zh: '田野；场地', pos: 'n' },
  form: { zh: '表格；形式', pos: 'n, v' },
  line: { zh: '线；行；排', pos: 'n' },
  term: { zh: '学期', pos: 'n' },
  title: { zh: '标题', pos: 'n' },
  party: { zh: '聚会', pos: 'n' },
  order: { zh: '顺序；点餐', pos: 'n, v' },
  stamp: { zh: '邮票', pos: 'n' },
  mark: { zh: '分数；记号', pos: 'n, v' },
  miss: { zh: '错过；想念', pos: 'v' },
  live: { zh: '居住；生活', pos: 'v' },
  information: { zh: '信息', pos: 'n' },
  stuff: { zh: '东西；物品', pos: 'n' },
  shame: { zh: '遗憾；可惜', pos: 'n' },
  sink: { zh: '水槽；下沉', pos: 'n, v' },
  instrument: { zh: '乐器', pos: 'n' },
  kid: { zh: '小孩', pos: 'n' },
  film: { zh: '电影；拍摄', pos: 'n, v' },
  gallery: { zh: '美术馆；画廊', pos: 'n' },
  great: { zh: '很棒的；巨大的', pos: 'adj' },
  guide: { zh: '导游；指南', pos: 'n, v' },
  headphones: { zh: '耳机', pos: 'n pl' },
  heating: { zh: '暖气', pos: 'n' },
  hello: { zh: '你好', pos: 'exclam' },
  hi: { zh: '你好', pos: 'exclam' },
  hungry: { zh: '饿的', pos: 'adj' },
  immediately: { zh: '立即', pos: 'adv' },
  instructions: { zh: '说明；指示', pos: 'n pl' },
  jewellery: { zh: '首饰', pos: 'n' },
  jumper: { zh: '套头毛衣', pos: 'n' },
  laptop: { zh: '笔记本电脑', pos: 'n' },
  link: { zh: '链接', pos: 'n, v' },
  list: { zh: '清单；列表', pos: 'n' },
  'make-up': { zh: '化妆品', pos: 'n' },
  mobile: { zh: '手机；可移动的', pos: 'n, adj' },
  mushroom: { zh: '蘑菇', pos: 'n' },
  pack: { zh: '打包；收拾行李', pos: 'v' },
  perform: { zh: '表演', pos: 'v' },
  performance: { zh: '表演；演出', pos: 'n' },
  pink: { zh: '粉色；粉色的', pos: 'adj, n' },
  plane: { zh: '飞机', pos: 'n' },
  player: { zh: '运动员；选手；播放器', pos: 'n' },
  playground: { zh: '操场；游乐场', pos: 'n' },
  please: { zh: '请', pos: 'exclam, v' },
  pop: { zh: '流行音乐', pos: 'n' },
  post: { zh: '邮寄；邮件', pos: 'n, v' },
  project: { zh: '项目；课题', pos: 'n' },
  rap: { zh: '说唱（音乐）', pos: 'n' },
  repeat: { zh: '重复', pos: 'v' },
  review: { zh: '评论；复习', pos: 'n, v' },
  roundabout: { zh: '环岛', pos: 'n' },
  ruler: { zh: '尺子', pos: 'n' },
  running: { zh: '跑步', pos: 'n' },
  screen: { zh: '屏幕', pos: 'n' },
  serve: { zh: '服务；端上（饭菜）', pos: 'v' },
  side: { zh: '边；侧面', pos: 'n' },
  sign: { zh: '标志；签名', pos: 'n, v' },
  site: { zh: '网站；地点', pos: 'n' },
  skateboard: { zh: '滑板', pos: 'n' },
  skating: { zh: '滑冰', pos: 'n' },
  ski: { zh: '滑雪', pos: 'v, n' },
  space: { zh: '空间；太空', pos: 'n' },
  spelling: { zh: '拼写', pos: 'n' },
  stadium: { zh: '体育场', pos: 'n' },
  studies: { zh: '学业', pos: 'n pl' },
  suit: { zh: '西装；适合', pos: 'n, v' },
  suppose: { zh: '认为；猜想', pos: 'v' },
  surprise: { zh: '惊喜；使惊讶', pos: 'n, v' },
  sweet: { zh: '甜的；糖果', pos: 'adj, n' },
  'take off': { zh: '脱下；起飞', pos: 'phr v' },
  tights: { zh: '连裤袜', pos: 'n pl' },
  total: { zh: '总数；总的', pos: 'n, adj' },
  towel: { zh: '毛巾', pos: 'n' },
  trainer: { zh: '运动鞋；教练', pos: 'n' },
  tram: { zh: '有轨电车', pos: 'n' },
  'T-shirt': { zh: 'T 恤衫', pos: 'n' },
  uncle: { zh: '叔叔；舅舅', pos: 'n' },
  underground: { zh: '地铁（英）；地下的', pos: 'n, adj' },
  upset: { zh: '难过的；心烦的', pos: 'adj' },
  v: { zh: '对；对阵', pos: 'prep' },
  video: { zh: '视频；录像', pos: 'n' },
  word: { zh: '单词', pos: 'n' },
  'work out': { zh: '算出；锻炼', pos: 'phr v' },
  would: { zh: '会；愿意', pos: 'modal v' },
  yogurt: { zh: '酸奶', pos: 'n' },

  // ─────── 台港译法 / 旧词典用语：孩子看不懂 ───────
  bill: { zh: '账单', pos: 'n' },
  bike: { zh: '自行车', pos: 'n' },
  CD: { zh: '光盘；CD', pos: 'n' },
  'check out': { zh: '结账后离开', pos: 'phr v' },
  checkout: { zh: '收银台', pos: 'n' },
  cheese: { zh: '奶酪', pos: 'n' },
  cream: { zh: '奶油', pos: 'adj, n' },
  cousin: { zh: '堂/表兄弟姐妹', pos: 'n' },
  crowd: { zh: '人群', pos: 'n' },
  curry: { zh: '咖喱', pos: 'n' },
  customer: { zh: '顾客', pos: 'n' },
  cycling: { zh: '骑自行车', pos: 'n' },
  cyclist: { zh: '骑自行车的人', pos: 'n' },
  doll: { zh: '洋娃娃；玩偶', pos: 'n' },
  enjoyable: { zh: '令人愉快的', pos: 'adj' },
  eraser: { zh: '橡皮擦', pos: 'n' },
  file: { zh: '文件；文件夹', pos: 'n' },
  grandmother: { zh: '奶奶；外婆', pos: 'n' },
  hero: { zh: '英雄', pos: 'n' },
  patient: { zh: '病人', pos: 'adj, n' },
  salad: { zh: '沙拉', pos: 'n' },
  satisfactory: { zh: '令人满意的', pos: 'adj' },
  sweatshirt: { zh: '圆领运动衫', pos: 'n' },
  teenager: { zh: '青少年', pos: 'n' },
  thriller: { zh: '惊悚片', pos: 'n' },
  turkey: { zh: '火鸡', pos: 'n' },
  unpleasant: { zh: '令人不快的', pos: 'adj' },
  bit: { zh: '一点儿；少量', pos: 'n' },
  boiled: { zh: '煮熟的', pos: 'adj' },
  businesswoman: { zh: '女商人', pos: 'n' },
  climbing: { zh: '攀岩；登山', pos: 'n' },
  crew: { zh: '全体机组人员', pos: 'n' },
  'disc jockey': { zh: '唱片骑师；DJ', pos: 'n' },
  'chest of drawers': { zh: '抽屉柜', pos: 'n' },

  // ─────── 词典残留标记：`<美>`、`+`、`[...]`、`...`、`copper便士` ───────
  'apart from': { zh: '除了…之外', pos: 'adv' },
  firefighter: { zh: '消防队员', pos: 'n' },
  glove: { zh: '手套', pos: 'n' },
  gym: { zh: '体育馆；健身房', pos: 'n' },
  'hand out': { zh: '分发', pos: 'phr v' },
  hat: { zh: '帽子', pos: 'n' },
  identify: { zh: '识别', pos: 'v' },
  'in front of': { zh: '在…前面', pos: 'prep phr' },
  inside: { zh: '在里面；在…之内', pos: 'adv, prep' },
  into: { zh: '进入…之内', pos: 'prep' },
  'keep on': { zh: '继续', pos: 'phr v' },
  'look like': { zh: '看起来像', pos: 'v' },
  marry: { zh: '与…结婚', pos: 'v' },
  onto: { zh: '在…之上', pos: 'prep' },
  owe: { zh: '欠（钱）', pos: 'v' },
  peel: { zh: '削皮', pos: 'v' },
  penfriend: { zh: '笔友', pos: 'n' },
  'put away': { zh: '收好', pos: 'phr v' },
  'put on': { zh: '穿上；戴上', pos: 'phr v' },
  salary: { zh: '薪水', pos: 'n' },
  situated: { zh: '位于…的', pos: 'adj' },
  'split up': { zh: '分手；分开', pos: 'phr v' },
  than: { zh: '比；除…外', pos: 'conj, prep' },
  till: { zh: '直到', pos: 'conj, prep' },
  underline: { zh: '在…下面划线', pos: 'v' },
  underneath: { zh: '在…下面', pos: 'prep' },
  // over 和 above 在 PET 档里同样撞车（above 只有「在…上方」）。
  // 词表给 over 的例句是「over 40 people (more than)」，考的是「多于」。
  over: { zh: '多于；遍及；结束', pos: 'prep, adv' },
  upon: { zh: '在…上面', pos: 'prep' },
  worth: { zh: '值…的', pos: 'adj' },

  // ─────── 词性标错：释义是形容词，pos 却只有名词（或反过来） ───────
  unhappy: { zh: '不快乐的；不幸的', pos: 'adj' },
  horror: { zh: '恐怖；恐怖片', pos: 'n' },
  first: { zh: '第一；首先', pos: 'adj, adv' },
  later: { zh: '后来；更晚的', pos: 'adj, adv' },
  only: { zh: '只；仅；唯一的', pos: 'adj, adv' },
  OK: { zh: '好的；行', pos: 'adj, exclam' },
  'face-to-face': { zh: '面对面的', pos: 'adj' },
  'half-price': { zh: '半价的', pos: 'adj' },
  'navy blue': { zh: '藏青色的', pos: 'adj' },
  permitted: { zh: '被允许的', pos: 'adj' },
  prohibited: { zh: '禁止的', pos: 'adj' },
  recycled: { zh: '回收利用的', pos: 'adj' },
  'self-service': { zh: '自助的', pos: 'adj' },
  stressful: { zh: '有压力的；令人紧张的', pos: 'adj' },
  unfriendly: { zh: '不友善的', pos: 'adj' },
  single: { zh: '单身的；单程的', pos: 'adj, n' },
  purpose: { zh: '目的', pos: 'n' },
};

export const WORD_FIXES = {
  ket: KET_FIXES,
  pet: PET_FIXES,
};

/** 取某场考试某词的修正（没有就返回 null） */
export function getWordFix(examId, word) {
  const table = WORD_FIXES[examId];
  return (table && table[word]) || null;
}

/**
 * 词性中文兜底：源词表 554 个多词性条目只写了一个中文（`adv, prep` → 「副词」），
 * 卡片上会变成「副词」却同时标着介词，自相矛盾。
 * 这里统一按 pos 全量重算，覆盖源的 posZh。
 */
export function normalizePosZh(pos, fallback) {
  return pos ? posZhOf(pos) : fallback || '';
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { GameStore } from '../src/data/store.js';
import { EXAM_WORDS } from '../src/data/wordbanks.js';
import { buildQuestion, pickStudyWords, dailyPlan, generateRoundQuestions } from '../src/data/questions.js';
import { RideEngine } from '../src/game/engine.js';

function setup() {
  const store = new GameStore();
  store.save = () => {};
  const words = store.examWords;
  const w = words.find(w => w.word === 'apple');
  return { store, words, w };
}

test('听力错题只由两次到期听辨解除，提前练习不移动复习时间', () => {
  const { store:s, words, w } = setup();
  s.recordWordResult(w.id, false, 'listen_zh');
  const due = s.getSched(w.id).due;
  assert.notEqual(pickStudyWords(words,s,1)[0].id,w.id);
  s.recordWordResult(w.id,true,'listen_zh');
  assert.equal(s.getSched(w.id).due,due);
  for (let i = 0; i < 2; i++) {
    s.getSched(w.id).due = 0;
    s.recordWordResult(w.id,true,'word_zh');
    assert.equal(buildQuestion(w,words,s).mode,'listen_zh');
    s.recordWordResult(w.id,true,'listen_zh');
    assert.equal(s.isMistake(w.id),i===0);
  }
  assert.equal(s.getSched(w.id).skills.listen_zh.verified,2);
  s.recordWordResult(w.id,true);
  assert.equal(s.isMastered(w.id),false);
  s.getSched(w.id).due = 0;
  s.recordWordResult(w.id,true);
  assert.equal(s.isMastered(w.id),true);
});

test('旧错题保留连对次数，局内重现不升级', () => {
  const {store:s,w} = setup();
  s.data.mistakes[w.id] = {streak:1};
  s.data.wordSched[w.id] = {box:1,seen:2,right:1,wrong:1,due:0};
  s.recordWordResult(w.id,true,'word_zh',{practice:true});
  assert.equal(s.isMistake(w.id),true);
  s.recordWordResult(w.id,true);
  assert.equal(s.isMistake(w.id),false);
});

test('超时碰巧停在正确车道不会写入学习进度或奖励', () => {
  const {store,words,w} = setup();
  const question = buildQuestion(w,words,store);
  const engine = new RideEngine({store,world3d:{},sound:{},callbacks:{onFloatingText(){},onHudUpdate(){}}});
  Object.assign(engine,{lane:question.answerIndex,state:'riding',phase:'await',activeGate:{question,reveal(){}}});
  engine.submitAnswer(true);
  assert.equal(store.getSched(w.id),null);
  assert.equal(engine.correctCount,0);
  assert.equal(engine.history[0].unverified,true);
});

test('只复练结算卡指定的一个词，不补入历史错题', () => {
  const {store,words,w} = setup();
  store.recordWordResult(words[0].id,false);
  store.recordWordResult(w.id,false);
  const engine = new RideEngine({store,world3d:{setWorldTheme(){},setMode(){},clearEntities(){}},sound:{},callbacks:{onHudUpdate(){}}});
  engine.startWorld({}, {drillMistakes:true,drillIds:[w.id,w.id]});
  assert.deepEqual(engine.questions.map(q=>q.wordItem.id),[w.id]);
});


test('三套词库直接答题，不提示释义，间隔后中选英', () => {
  const {store} = setup();
  for (const words of Object.values(EXAM_WORDS)) {
    const qs = generateRoundQuestions(words,store,20,{daily:true});
    assert.equal(qs.length,20);
    qs.slice(10).forEach((q,i) => {
      assert.equal(qs[i].mode,'word_zh');
      assert.equal(qs[i].promptSub,'');
      assert.equal(qs[i].intro,undefined);
      assert.equal(qs[i].wordItem.id,q.wordItem.id);
      assert.equal(q.mode,'zh_word');
      assert.equal(q.speakText,'');
      assert.equal(q.options[q.answerIndex].label,q.wordItem.word);
      assert.equal(new Set(q.options.map(o=>o.label)).size,4);
    });
  }
});

test('有大量到期任务时缩减新词，穿插错题，未到期错题暂缓', () => {
  const {store:s,words} = setup();
  for (const w of words.slice(0,30)) {
    s.recordWordResult(w.id,true);
    s.getSched(w.id).due = 0;
  }
  s.recordWordResult(words[30].id,false);
  s.getSched(words[30].id).due = 0;
  s.recordWordResult(words[31].id,false);
  const plan = dailyPlan(words,s);
  assert.equal(plan.length,20);
  assert.equal(plan.filter(q=>q.recall).length,2);
  assert.equal(plan[2].word,words[30]);
  assert.equal(plan.some(q=>q.word===words[31]),false);
});

test('首次独立答对正常升级，同局回忆不重复升级', () => {
  const {store:s,w} = setup();
  s.recordWordResult(w.id,true,'word_zh');
  assert.equal(s.getSched(w.id).box,1);
  s.recordWordResult(w.id,true,'zh_word',{practice:true});
  assert.equal(s.getSched(w.id).box,1);
  assert.equal(s.getSched(w.id).skills.zh_word.verified,0);
  assert.ok(s.getSched(w.id).due >= Date.now()+86399000);
});

test('普通局优先正确数，同分比较用时，任务按词库隔离', () => {
  const {store:s} = setup();
  s.recordRun({correct:12,total:20,timeMs:25000});
  const high=s.recordRun({correct:19,total:20,timeMs:85000});
  assert.equal(high.rank,1);
  assert.equal(high.top[0].correct,19);
  assert.equal(s.recordRun({correct:19,total:20,timeMs:95000}).rank,2);
  s.completeDaily();
  assert.equal(s.dailyDone,true);
  s.setExam(s.examId==='ket'?'pet':'ket');
  assert.equal(s.dailyDone,false);
});

test('多题型错题独立复测，静音不消除听力错误', () => {
  const { store:s, words, w } = setup();
  s.recordWordResult(w.id,false,'listen_zh');
  s.recordWordResult(w.id,false,'spell_gap');
  s.setVolume('voice',0);
  for (let i=0;i<2;i++) {
    s.getSched(w.id).due=0;
    const q=buildQuestion(w,words,s);
    assert.equal(q.mode,'spell_gap');
    s.recordWordResult(w.id,true,q.mode);
  }
  assert.deepEqual(s.pendingModes(w.id),['listen_zh']);
  s.getSched(w.id).due=0;
  assert.equal(buildQuestion(w,words,s).mode,'word_zh');
  s.recordWordResult(w.id,true,'word_zh');
  assert.deepEqual(s.getReviewEntries('mistakes')[0].pending,{listen_zh:0});
  s.setVolume('voice',1);
  assert.equal(buildQuestion(w,words,s).mode,'listen_zh');
});

test('同一天重复答对不会刷到掌握，每日任务次日重置', t => {
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,6,1,9).getTime()});
  const { store:s, w } = setup();
  s.completeDaily();
  for(let i=0;i<6;i++) s.recordWordResult(w.id,true);
  assert.equal(s.getSched(w.id).box,1);
  t.mock.timers.tick(86400000);
  assert.equal(s.dailyDone,false);
  s.recordWordResult(w.id,true);
  assert.equal(s.getSched(w.id).box,2);
  t.mock.timers.tick(2*86400000);
  s.recordWordResult(w.id,true,'listen_zh');
  assert.equal(s.isMastered(w.id),true);
});

test('普通复习和错题专练在题面出现的同一帧显示四块路牌', () => {
  const {store, words, w} = setup();
  const world3d = {
    extras: {spawnRamp(){}, spawnStarLine(){}, spawnBoostPad(){}, spawnCone(){}, spawnBarrier(){}},
    spawnGate(question) {
      return {question, panels: question.options.map(() => ({card: {visible:true}}))};
    },
  };
  const shown = [];
  const engine = new RideEngine({store, world3d, sound:{}, callbacks:{
    onFloatingText(){},
    onQuestionChange(q) {
      assert.deepEqual(engine.activeGate.panels.map(p => p.card.visible), [true,true,true,true]);
      shown.push(q);
    },
  }});
  engine.silent = true;
  engine.questions = [buildQuestion(w, words, store)];
  for (const drill of [false, true]) {
    engine.isDrill = drill;
    engine._spawnNextGate();
    assert.equal(shown.at(-1), engine.questions[0]);
  }
  assert.equal(shown.length, 2);
});

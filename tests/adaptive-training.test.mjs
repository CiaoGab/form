import assert from 'node:assert/strict';
import test from 'node:test';
import {hasNewPlan, nextTrainingBlock, planSelection, queueWorkout, restAfterSet, startTraining, substituteTrainingExercise} from '../adaptive-training.mjs';
import {finishWorkout, strengthHistory, workoutCounts, workoutPlan} from '../training.mjs';
import {readAssignedPlan, readLibrary, readSchedule, trainingFeed} from '../training-feed.mjs';

const date = '2026-12-07';
const revision = 'abc123456789';
const strength = (id,order,note='') => ({
  'Block ID':`block-${id}`,'Exercise ID':id,Order:order,Sets:2,'Min Reps':6,'Max Reps':8,'Target RIR':3,'Rest Seconds':45,
  Notes:note,exercise:{'Exercise ID':id,'Exercise Name':id,'Load Mode':'total',Unit:'lb'},
  previousPerformance:order === 1 ? {date:'2026-12-03',sets:[{mode:'total',unit:'kg',load:20,reps:8,rir:2}]} : null,
});
const response = (currentRevision = revision) => ({ok:true,data:{
  date,workoutId:'upper-a',title:'Upper A — Strength',revision:currentRevision,
  exercises:[
    strength('press',1,'Pair A; press'),strength('row',2,'Pair A'),
    strength('curl',3,'Pair B'),strength('pushdown',4,'Pair B'),strength('raise',5,'Pair B'),
    strength('pull',6,'Standalone'),
    {type:'cardio',id:'moderate-cardio',durationSeconds:1200},{type:'mobility',id:'upper-mobility',durationSeconds:900},
  ],
}});
const onlinePlan = () => ({source:'sheet',plan:readAssignedPlan(response(),date)});
const store = () => {
  const memory = new Map();
  return {getItem:key=>memory.get(key) ?? null,setItem:(key,value)=>memory.set(key,value)};
};

test('calendar plan, schedule and active library normalize Sheet fields and keep the selected date', () => {
  const plan = readAssignedPlan(response(),date);
  assert.equal(plan.title,'Upper A — Strength');
  assert.throws(()=>readAssignedPlan(response(),'2026-12-08'),/Unexpected workout date/);
  assert.equal(readAssignedPlan({data:{date,workoutId:'rest',status:'Scheduled'}},date),null);
  assert.deepEqual(readSchedule({data:{schedule:[
    {Date:'2026-12-08','Workout ID':'lower-a',Status:'Scheduled'},
    {Date:date,'Workout ID':'upper-a',Title:'Upper A — Strength',Location:'Gym',Status:'Scheduled',Notes:'Cardio'},
  ]}}).map(item => [item.date,item.workoutId,item.location]),[[date,'upper-a','Gym'],['2026-12-08','lower-a','']]);
  assert.deepEqual(readLibrary({data:{exercises:[{
    'Exercise ID':'press','Exercise Name':'Machine press','Muscle Group':'Chest',
    'Load Mode':'total',Unit:'LB',Active:'FALSE',Instructions:'Use handles',
  }]}}),[{id:'press',name:'Machine press',mode:'total',unit:'lb',instructions:'Use handles',timed:false,active:false}]);
});

test('training refresh isolates dates, scopes the persistent cache to the device and falls back offline', async () => {
  const storage = store();
  let token = 'fixture-device';
  let version = revision;
  let releaseFirst;
  const requests = [];
  const fetchTraining = async (action,credential,body) => {
    requests.push([action,credential,body]);
    if (action === 'schedule') return {data:{schedule:[{Date:date,'Workout ID':'upper-a'},{Date:'2026-12-09','Workout ID':'rest'}]}};
    if (action === 'library') return {data:{exercises:[]}};
    if (body.date === '2026-12-09') return {data:{date:body.date,workoutId:'rest'}};
    if (releaseFirst === undefined) await new Promise(resolve => {releaseFirst = resolve;});
    return response(version);
  };
  const source = trainingFeed({storage,getToken:()=>token,onChange(){},fetchTraining});
  const first = source.refresh(date);
  while (!releaseFirst) await new Promise(resolve=>setImmediate(resolve));
  await source.refresh('2026-12-09');
  assert.equal(source.current('2026-12-09').plan,null);
  assert.equal(source.current('2026-12-08').known,true);
  releaseFirst();
  await first;
  assert.equal(source.current(date).source,'sheet');
  const before = startTraining(date,planSelection(source.current(date),null),new Map(),100);
  version = 'new-revision-1';
  await source.refresh(date);
  assert.equal(hasNewPlan(before,planSelection(source.current(date),null)),true);
  assert.equal(before.planSnapshot.revision,revision);

  const reloaded = trainingFeed({storage,getToken:()=>token,onChange(){},fetchTraining:()=>assert.fail('offline request')});
  await reloaded.refresh(date,{online:false});
  assert.equal(reloaded.current(date).source,'cached');
  assert.equal(reloaded.current(date).plan.revision,version);
  token = 'different-device';
  await reloaded.refresh(date,{online:false});
  assert.equal(reloaded.current(date).known,false);
  assert.equal(planSelection(reloaded.current(date),workoutPlan(date,1)).source,'local');
  assert.ok(requests.every(([,credential])=>credential === 'fixture-device'));
});

test('active snapshots, history suggestions, groups, rest and substitutions preserve completed sets', () => {
  const workout = startTraining(date,onlinePlan(),new Map(),100);
  const [press,row,curl,pushdown,raise] = workout.blocks;
  const first = press.rows[0];
  assert.deepEqual([first.load,first.reps,first.rir,first.suggestion,first.done],[44.092,8,null,'Sheet history',false]);
  assert.deepEqual([press.group.type, row.group.position,curl.group.type,pushdown.group.position,raise.group.position],
    ['superset',2,'triset',2,3]);
  assert.equal(workoutCounts(workout).completed,0);
  const db = {days:{[date]:{workout}}};
  queueWorkout(db,workout);
  const firstId = first.id;
  Object.assign(first,{done:true,completedAt:200});
  restAfterSet(workout,press,first,200);
  assert.equal(workout.restUntil,undefined);
  Object.assign(row.rows[0],{reps:8,load:30,done:true,completedAt:300});
  restAfterSet(workout,row,row.rows[0],300);
  assert.equal(workout.restUntil,45300);
  assert.equal(nextTrainingBlock(workout,1),0);
  assert.equal(nextTrainingBlock(workout,2),3);
  assert.equal(nextTrainingBlock(workout,4),2);
  const index = substituteTrainingExercise(workout,0,{id:'machine-press',name:'Machine press',mode:'total',unit:'lb'},new Map());
  assert.equal(index,1);
  assert.equal(workout.blocks[0].retired,true);
  assert.equal(workout.blocks[index].exercise.id,'machine-press');
  assert.equal(workout.blocks[index].rows[0].load,null);
  assert.equal(workout.blocks[index].planBlockId,press.planBlockId);
  assert.equal(workout.planSnapshot.blocks[0].exerciseId,'press');
  queueWorkout(db,workout);
  assert.equal(db.trainingOutbox.entries[workout.sessionId].sets[0].setId,firstId);
  assert.equal(strengthHistory(db.days).size,2);
});

test('an offline workout finished early and its completed activity survive reload as one queued session', () => {
  const workout = startTraining(date,onlinePlan(),new Map(),1000);
  const db = {days:{[date]:{workout}},food:{untouched:true}};
  const cardio = workout.blocks.find(block=>block.type==='cardio');
  Object.assign(cardio.activity,{startedAt:1000,completedAt:41000,durationSeconds:40});
  finishWorkout(workout,42000);
  queueWorkout(db,workout);
  const restored = JSON.parse(JSON.stringify(db));
  const resumed = restored.days[date].workout;
  const first = restored.trainingOutbox.entries[workout.sessionId];
  resumed.note = 'Offline workout note';
  queueWorkout(restored,resumed);
  const latest = restored.trainingOutbox.entries[workout.sessionId];
  assert.equal(resumed.result,'complete');
  assert.equal(latest.sequence,first.sequence+1);
  assert.equal(latest.activities[0].activityId,first.activities[0].activityId);
  assert.equal(latest.activities[0].durationSeconds,40);
  assert.equal(latest.session.notes,'Offline workout note');
  assert.equal(latest.session.planSnapshot.revision,revision);
  assert.equal(Object.keys(restored.trainingOutbox.entries).length,1);
  assert.equal(restored.food.untouched,true);
});

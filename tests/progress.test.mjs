import assert from 'node:assert/strict';
import test from 'node:test';
import {lifts} from '../fitness.mjs';
import {measurementBaseline, measuredNumber, rollingWeight, weightHistory} from '../body.mjs';
import {addWorkoutSet, changeExercise, createWorkout, finishWorkout, fromKg, overloadReady,
  sessionLoads, strengthHistory, strengthKey, toKg, workoutCounts, workoutPlan} from '../training.mjs';

const monday = '2026-11-30';
const following = '2026-12-07';
const program = workoutPlan(monday,4);
const fresh = () => createWorkout(program,new Map());
function complete(row,load,reps,rir) { Object.assign(row,{load,reps,rir,done:true}); }

test('the existing splits, rep ranges and four-week set/RIR progression are unchanged', () => {
  for (const [date,dow] of [[monday,1],['2026-12-01',2],['2026-12-03',4],['2026-12-04',5]]) {
    const plan = workoutPlan(date,4);
    assert.equal(plan.title,lifts[dow][0]);
    assert.deepEqual(plan.exercises.map(ex => `${ex.name}|${ex.min}–${ex.max}`),lifts[dow].slice(1));
  }
  assert.equal(workoutPlan('2026-12-02',4),null);
  assert.deepEqual([1,2,3,4].map(w => {
    const {minSets,maxSets,minRir,maxRir} = workoutPlan(monday,w).exercises[0];
    return [minSets,maxSets,minRir,maxRir];
  }),[[2,2,4,4],[2,2,3,4],[2,3,3,3],[3,3,2,3]]);
});

test('prefills recall completed working sets without counting suggestions, warm-ups or legacy notes', () => {
  const workout = fresh();
  const block = workout.blocks[0];
  complete(block.rows[0],44,9,3);
  addWorkoutSet(block,'warm');
  complete(block.rows[0],22,10,null);
  const days = {[monday]:{workout},'2026-11-29':{tasks:{lift:{done:true,note:'Synthetic legacy text'}}}};
  const history = strengthHistory(days,following);
  const record = history.get(strengthKey(block.exercise))[0];
  assert.equal(record.rows.length,1);
  assert.equal(record.warmups.length,1);
  const recalled = createWorkout(workoutPlan(following,4),history,workout);
  assert.deepEqual(recalled.blocks[0].rows[0],{kind:'work',load:44,reps:9,rir:null,done:false});
  assert.equal(workoutCounts(recalled).completed,0);
  assert.equal(strengthHistory({[following]:{workout:recalled}}).size,0);
});

test('substitution and a different machine keep records separate and preserve earlier sets', () => {
  const workout = fresh();
  const original = workout.blocks[0];
  complete(original.rows[0],40,9,3);
  assert.equal(changeExercise(workout,0,{name:'',setup:'Bench B',mode:'dumbbell',unit:'lb'},new Map()),1);
  assert.equal(workout.blocks[0].retired,true);
  assert.equal(workout.blocks[0].planned,1);
  assert.equal(workout.blocks[1].planned,2);
  complete(workout.blocks[1].rows[0],36,10,3);
  assert.equal(changeExercise(workout,1,{name:'Alternate press',setup:'Bench B',mode:'total',unit:'kg'},new Map()),2);
  complete(workout.blocks[2].rows[0],18,8,3);
  assert.equal(strengthHistory({[monday]:{workout}}).size,3);
  assert.equal(workoutCounts(workout).planned,21);
  assert.equal(workoutCounts(workout).completed,3);
});

test('equivalent units share one series, per-dumbbell volume stays per dumbbell, and assistance has no volume', () => {
  const workout = fresh();
  const block = workout.blocks[0];
  complete(block.rows[0],20,10,3);
  const key = strengthKey(block.exercise);
  changeExercise(workout,0,{name:'',setup:'',mode:'dumbbell',unit:'kg'},new Map());
  assert.equal(strengthKey(block.exercise),key);
  const result = [...strengthHistory({[monday]:{workout}}).values()][0][0];
  const {highest,volume} = sessionLoads(result,'lb');
  assert.ok(Math.abs(highest-20) < 1e-8);
  assert.ok(Math.abs(volume-200) < 1e-8);
  assert.equal(sessionLoads({...result,exercise:{...result.exercise,mode:'assisted'}},'lb').volume,null);
  assert.equal(sessionLoads({...result,exercise:{...result.exercise,mode:'bodyweight'}},'lb'),null);
  assert.equal(fromKg(toKg(20,'lb'),'lb'),20);
});

test('finishing early records partial without changing any set completion or crediting extras to other exercises', () => {
  const workout = fresh();
  const block = workout.blocks[0];
  workout.startedAt = 234;
  addWorkoutSet(block,'work');
  for (const row of block.rows) complete(row,20,10,3);
  finishWorkout(workout,1234);
  assert.equal(workout.result,'partial');
  assert.equal(workout.finishedAt,1234);
  assert.equal(workout.durationMs,1000);
  assert.deepEqual(workoutCounts(workout),{planned:21,completed:4,credited:3});
  assert.equal(workout.blocks[1].rows.every(row => !row.done),true);
});

test('optional load suggestions need two comparable upper-range sessions at target RIR with explicit comfortable movement', () => {
  const a = fresh(), b = fresh();
  for (const workout of [a,b]) {
    const block = workout.blocks[0];
    block.comfort = 'comfortable';
    for (const row of block.rows) complete(row,20,10,3);
  }
  const sessions = strengthHistory({[monday]:{workout:a},[following]:{workout:b}}).get(strengthKey(a.blocks[0].exercise));
  const exercise = a.blocks[0].exercise;
  assert.equal(overloadReady(sessions,exercise),true);
  b.blocks[0].comfort = 'limiting';
  assert.equal(overloadReady(sessions,exercise),false);
  assert.equal(overloadReady(sessions.slice(0,1),exercise),false);
});

test('seven calendar days use only recorded weights and require at least two readings', () => {
  const entries = weightHistory({'2026-11-22':60,'2026-11-24':62,'2026-11-26':null,'2026-11-30':64,'2026-12-01':0},monday);
  assert.deepEqual(rollingWeight(entries,monday),{count:2,average:63});
  assert.deepEqual(rollingWeight(entries,'2026-12-06'),{count:1,average:null});
  assert.equal(weightHistory({'2026-10-30':60,[monday]:64},monday,'30').length,1);
  assert.equal(measuredNumber(''),null);
  assert.equal(measuredNumber('0'),0);
});

test('composition baseline skips provisional records by default and can be explicitly reset', () => {
  const records = {
    '2026-11-10':{values:{bmi:22},provisional:true},
    '2026-11-15':{values:{bmi:23}},
    [monday]:{values:{bmi:24}},
  };
  assert.equal(measurementBaseline(records),'2026-11-15');
  assert.equal(measurementBaseline(records,monday),monday);
  assert.equal(measurementBaseline(records,'2026-11-10'),'2026-11-10');
});

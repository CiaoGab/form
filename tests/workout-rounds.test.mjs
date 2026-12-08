import test from 'node:test';
import assert from 'node:assert/strict';
import {addWorkoutSet, finishWorkout, workoutSummary} from '../training.mjs';
import {activityDurationSeconds, queueWorkout, substituteTrainingExercise} from '../adaptive-training.mjs';
import {adjustWorkoutRest, advancePastActivity, advanceWorkoutRound, beginRoundRest, completeWorkoutActivity, pinRoundSlots, roundEntries, selectWorkoutRound, workoutGroups, workoutReadyToReview, workoutRound} from '../workout-rounds.mjs';
import {activeRoundView, workoutProgress} from '../workout-round-view.mjs';
import {activityCard, workoutFinishView} from '../training-view.mjs';
import {trainingCanonicalJson, validateTrainingSnapshot} from '../training-sync-contract.mjs';
import {date,newUpperA,start} from './upper-a-fixture.mjs';
import {lowerA,sessionId} from './lower-a-fixture.mjs';

const perform=(entry,seconds=30)=>Object.assign(entry.row,{done:true,rir:3,completedAt:start+seconds*1000});

test('December 7 Upper A preserves partial rounds, unequal counts, skips, extras, warm-ups and contract',()=>{
  let workout=newUpperA();
  const db={days:{[date]:{workout}}};
  queueWorkout(db,workout);
  const session=workout.sessionId;
  assert.deepEqual(workoutGroups(workout).map(group=>[group.type,group.rounds]),
    [['superset',3],['superset',3],['triset',2],['cardio',1],['mobility',1]]);
  let current=workoutRound(workout);
  const [press,row]=roundEntries(current.group,0);
  assert.equal(press.row.done,false);
  addWorkoutSet(press.block,'warm');
  assert.equal(workoutGroups(workout)[0].rounds,3);
  perform(press);
  assert.equal(beginRoundRest(workout,current,start),false);
  queueWorkout(db,workout);
  workout=JSON.parse(JSON.stringify(workout));
  current=workoutRound(workout);
  assert.deepEqual(roundEntries(current.group,current.round).map(item=>item.state),['done','pending']);
  perform(roundEntries(current.group,0)[1]);
  assert.equal(beginRoundRest(workout,current,start),true);
  assert.equal(workout.restUntil,start+90000);
  advanceWorkoutRound(workout);
  assert.equal(workoutRound(workout).round,1);
  selectWorkoutRound(workout,'group:A',2);
  assert.deepEqual(roundEntries(workoutRound(workout).group,2).map(item=>item.state),['pending','unassigned']);
  addWorkoutSet(workout.blocks[1],'work');
  assert.equal(roundEntries(workoutRound(workout).group,2)[1].state,'pending');
  selectWorkoutRound(workout,'group:C',0);
  current=workoutRound(workout);
  const [lateral,triceps,curl]=roundEntries(current.group,0);
  perform(lateral);
  perform(triceps);
  curl.block.skipped=true;
  assert.equal(beginRoundRest(workout,current,start),true);
  assert.equal(workout.restUntil,start+60000);
  advanceWorkoutRound(workout);
  assert.equal(workoutRound(workout).round,1);
  assert.equal(roundEntries(workoutRound(workout).group,1)[2].state,'skipped');
  assert.equal(workout.roundRest,undefined);
  for (const block of workout.blocks.filter(block=>block.activity)) {
    Object.assign(block.activity,{startedAt:start,completedAt:start+600000,durationSeconds:600});
  }
  finishWorkout(workout,start+1800000);
  queueWorkout(db,workout);
  const {sets,activities,sequence}=db.trainingOutbox.entries[session];
  assert.ok(sets.some(item=>item.setId===press.row.id));
  assert.ok(sets.some(item=>item.setId===row.row.id));
  assert.ok(!sets.some(item=>item.exerciseId==='incline-db-curl'));
  assert.equal(activities.length,2);
  assert.equal(sequence,3);
  assert.equal(validateTrainingSnapshot(db.trainingOutbox.entries[session]),null);
  assert.equal(workout.result,'complete');
});

test('substitution after logging a later round keeps the recorded set in its original round',()=>{
  const workout=newUpperA();
  const db={};
  queueWorkout(db,workout);
  assert.equal(selectWorkoutRound(workout,'group:A',2),true);
  const recorded=roundEntries(workoutRound(workout).group,2)[0];
  perform(recorded);
  pinRoundSlots(workout);
  substituteTrainingExercise(workout,0,{id:'machine-press',name:'Machine chest press',mode:'total',unit:'lb'},new Map());
  const group=workoutGroups(workout)[0];
  assert.equal(group.exercises.length,2);
  assert.equal(roundEntries(group,2)[0].row.id,recorded.row.id);
  assert.equal(roundEntries(group,0)[0].block.exercise.id,'machine-press');
  const replacement=roundEntries(group,0)[0];
  Object.assign(replacement.row,{load:60,reps:8});
  perform(replacement);
  queueWorkout(db,workout);
  const payload=db.trainingOutbox.entries[workout.sessionId];
  assert.equal(validateTrainingSnapshot(payload),null);
  assert.equal(payload.session.planSnapshot.blocks[0].exerciseId,'incline-db-press');
  assert.deepEqual(payload.sets.filter(item=>item.planBlockId==='upper-a-1').map(item=>item.exerciseId),
    ['incline-db-press','machine-press']);
});

test('all prescribed strength and activity slots can finish through the round order',()=>{
  const workout=newUpperA();
  const db={};
  let traversed=0;
  while (workoutRound(workout).pending && traversed<20) {
    const current=workoutRound(workout);
    for (const item of roundEntries(current.group,current.round)) {
      if (item.state!=='pending') continue;
      if (item.timed) {
        Object.assign(item.block.activity,{startedAt:start,completedAt:start+600000,durationSeconds:600});
      } else perform(item);
    }
    assert.equal(beginRoundRest(workout,current,start),true);
    if (workout.roundRest) advanceWorkoutRound(workout);
    traversed++;
  }
  assert.equal(traversed,10);
  finishWorkout(workout,start+1800000);
  queueWorkout(db,workout);
  assert.equal(workout.result,'complete');
  assert.equal(db.trainingOutbox.entries[workout.sessionId].sets.length,17);
  assert.equal(validateTrainingSnapshot(db.trainingOutbox.entries[workout.sessionId]),null);
});

test('rest uses an absolute deadline and time adjustments stay outside the sync payload',()=>{
  const workout=newUpperA();
  const current=workoutRound(workout);
  const entries=roundEntries(current.group,current.round);
  for (const item of entries) perform(item);
  beginRoundRest(workout,current,start);
  const before={};
  queueWorkout(before,workout);
  const reopened=JSON.parse(JSON.stringify(workout));
  assert.equal(adjustWorkoutRest(reopened,15,start+20000),true);
  assert.equal(reopened.restUntil,start+105000);
  assert.equal(reopened.restTotalSeconds,105);
  assert.equal(adjustWorkoutRest(reopened,-15,start+100000),true);
  assert.equal(reopened.restUntil,undefined);
  assert.equal(workoutRound(reopened).round,1);
  const after={};
  queueWorkout(after,reopened);
  assert.equal(trainingCanonicalJson(before.trainingOutbox),trainingCanonicalJson(after.trainingOutbox));
});

test('active UI displays snapshot prescriptions and actual previous data with nullable RIR',()=>{
  const workout=newUpperA();
  const first=workout.blocks[0];
  first.prescription={...first.prescription,minReps:5,maxReps:7,targetRir:4};
  first.previousPerformance={date:'2026-12-03',sets:[{load:42.5,reps:7,rir:2,unit:'lb',mode:'dumbbell'}]};
  const second=workout.blocks[1];
  second.prescription={...second.prescription,minReps:10,maxReps:14,targetRir:null};
  const html=activeRoundView({workout,history:new Map(),library:[],panel:'round'});
  assert.ok(html.includes('5–7 reps · 4 RIR · Per dumbbell'));
  assert.ok(html.includes('10–14 reps · RIR open'));
  assert.ok(html.includes('Previous · 42.5 lb · 7 reps · 2 RIR'));
  assert.ok(html.includes('aria-pressed="false"'));
  assert.equal(workoutProgress(workout).credited,0);
  assert.equal(first.rows[0].rir,null);
});

test('cardio and mobility render minutes and optional seconds while queued durations stay integer seconds',()=>{
  const workout=newUpperA();
  const [cardio,mobility]=workout.blocks.filter(block=>block.activity);
  for (const block of [cardio,mobility]) {
    block.activity.durationSeconds=365;
    const html=activityCard(block,0,true);
    assert.match(html,/Minutes<input/);
    assert.match(html,/Seconds \(optional\)<input/);
    assert.match(html,/data-activity-duration="minutes" value="6"/);
    assert.match(html,/data-activity-duration="seconds" value="5"/);
    assert.match(html,/Use Planned Duration/);
  }
  assert.equal(activityDurationSeconds('20',''),1200);
  assert.equal(activityDurationSeconds('','45'),45);
  assert.equal(activityDurationSeconds('',''),null);
  assert.equal(activityDurationSeconds('0',''),0);
  assert.equal(activityDurationSeconds('1','60'),undefined);
  assert.equal(activityDurationSeconds('1440','1'),undefined);
  assert.equal(activityDurationSeconds('3.5',''),undefined);
  for (const [block,duration] of [[cardio,cardio.prescription.durationSeconds],[mobility,activityDurationSeconds('8','45')]]) {
    Object.assign(block.activity,{durationSeconds:duration,completedAt:start+1500000});
  }
  const db={};
  queueWorkout(db,workout);
  const payload=db.trainingOutbox.entries[workout.sessionId];
  assert.deepEqual(payload.activities.map(activity=>activity.durationSeconds),[1200,525]);
  assert.equal(validateTrainingSnapshot(payload),null);
});

test('December 8 Lower A finishes with 11 of 15 prescribed sets, four skips and 10 minutes of mobility',()=>{
  let workout=lowerA();
  const db={trainingOutbox:{version:1,entries:{}}};
  const earlier=newUpperA();
  queueWorkout(db,earlier);
  const prior=structuredClone(db.trainingOutbox.entries[earlier.sessionId]);
  assert.equal(workoutRound(workout).group.key,'block:6');
  assert.equal(selectWorkoutRound(workout,'block:6',0),true);
  assert.match(activeRoundView({workout,history:new Map(),library:[],panel:'round'}),/Finish Workout/);
  const mobility=workout.blocks[6];
  mobility.activity.startedAt=workout.startedAt+1200000;
  const finished=mobility.activity.startedAt+600000;
  assert.ok(completeWorkoutActivity(mobility,600,finished));
  assert.equal(completeWorkoutActivity(mobility,601,finished+1),false);
  advancePastActivity(workout,6);
  queueWorkout(db,workout);
  workout=JSON.parse(JSON.stringify(workout));
  assert.ok(workoutReadyToReview(workout));
  assert.deepEqual(workoutSummary(workout),{planned:15,completed:11,skipped:4,unresolved:0,pendingActivities:0,
    adherence:73,activitySeconds:{cardio:0,mobility:600}});
  assert.match(workoutFinishView(workout,'Saved locally',finished),/<dd>73%<\/dd>/);
  const before=db.trainingOutbox.entries[sessionId];
  finishWorkout(workout,finished);
  queueWorkout(db,workout);
  const after=db.trainingOutbox.entries[sessionId];
  assert.equal(after.session.status,'complete');
  assert.equal(after.sets.length,11);
  assert.deepEqual(after.sets,before.sets);
  assert.deepEqual(after.activities,before.activities);
  assert.equal(after.sequence,before.sequence+1);
  assert.equal(validateTrainingSnapshot(after),null);
  assert.deepEqual(db.trainingOutbox.entries[earlier.sessionId],prior);
});

test('correcting a legacy Partial result only changes its status and queued mutation version',()=>{
  const workout=lowerA();
  const db={};
  Object.assign(workout,{result:'partial',finishedAt:workout.startedAt+1800000,durationMs:1800000,roundCursor:{key:'block:6',round:0}});
  completeWorkoutActivity(workout.blocks[6],600,workout.finishedAt);
  queueWorkout(db,workout);
  const before=db.trainingOutbox.entries[sessionId];
  finishWorkout(workout,Date.now());
  queueWorkout(db,workout,before.sequence+1);
  const after=db.trainingOutbox.entries[sessionId];
  assert.deepEqual(after.session,{...before.session,status:'complete'});
  assert.deepEqual(after.sets,before.sets);
  assert.deepEqual(after.activities,before.activities);
  assert.equal(after.sequence,before.sequence+2);
  assert.equal(validateTrainingSnapshot(after),null);
});

test('timed-only workouts, skipped final activities and manual navigation reach finish review',()=>{
  for (const type of ['cardio','mobility']) {
    const workout=newUpperA();
    workout.blocks=workout.blocks.filter(block=>block.type===type);
    const [block]=workout.blocks;
    const key=workoutRound(workout).group.key;
    assert.equal(workoutSummary(workout).pendingActivities,1);
    assert.ok(completeWorkoutActivity(block,615,start+615000));
    advancePastActivity(workout,0);
    assert.equal(workoutSummary(workout).activitySeconds[type],615);
    assert.ok(workoutReadyToReview(workout));
    selectWorkoutRound(workout,key,0);
    assert.equal(workoutReadyToReview(workout),false);
    delete block.activity.completedAt;
    block.skipped=true;
    assert.equal(workoutSummary(workout).activitySeconds[type],0);
    assert.equal(workoutSummary(workout).pendingActivities,0);
    advancePastActivity(workout,0);
    assert.ok(workoutReadyToReview(workout));
  }
});

test('a pending earlier set remains unresolved after completing the final activity, even with an extra logged set',()=>{
  const workout=lowerA();
  const block=workout.blocks[0];
  block.rows[0].done=false;
  addWorkoutSet(block,'work');
  Object.assign(block.rows.at(-1),{load:50,reps:10,done:true});
  assert.equal(workoutSummary(workout).completed,11);
  assert.equal(workoutSummary(workout).adherence,67);
  assert.equal(workoutSummary(workout).unresolved,1);
  assert.ok(selectWorkoutRound(workout,'block:6',0));
  assert.ok(completeWorkoutActivity(workout.blocks[6],600,start+600000));
  advancePastActivity(workout,6);
  assert.ok(workoutReadyToReview(workout));
  assert.equal(workoutSummary(workout).unresolved,1);
  assert.equal(block.rows[0].done,false);
});

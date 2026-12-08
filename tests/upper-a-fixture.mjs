import {queueWorkout, startTraining} from '../adaptive-training.mjs';
import {finishWorkout} from '../training.mjs';
import {readAssignedPlan} from '../training-feed.mjs';
import {snapshotMeal} from '../nutrition.mjs';

export const date='2026-12-07';
export const start=Date.parse(date+'T22:00:00Z');
const exercises=[
  ['incline-db-press','Incline dumbbell press','A',3,'dumbbell',45,8],
  ['chest-supported-row','Chest-supported row','A',2,'dumbbell',40,8],
  ['wide-grip-pulldown','Wide-grip pulldown','B',3,'total',95,9],
  ['cable-fly','Cable fly','B',3,'side',20,10],
  ['cable-lateral-raise','Cable lateral raise','C',2,'side',12.5,12],
  ['rope-pushdown','Rope pushdown','C',2,'total',35,12],
  ['incline-db-curl','Incline dumbbell curl','C',2,'dumbbell',20,10],
];
export const library={ok:true,data:{exercises:[
  {'Exercise ID':'machine-press','Exercise Name':'Machine chest press','Load Mode':'total',Unit:'lb',Active:'TRUE'},
]}};

export function upperA(forDate=date) {
  return {ok:true,data:{date:forDate,workoutId:'upper-a',title:'Upper A — Strength',location:'Gym',revision:'upper-a-dec-07-fixture',
    exercises:[
      ...exercises.map(([id,name,pair,sets,mode,load,reps],index)=>({
        'Block ID':'upper-a-'+(index+1),'Exercise ID':id,Order:index+1,Sets:sets,'Min Reps':6,'Max Reps':12,'Target RIR':3,
        'Rest Seconds':pair==='C' ? 60 : 90,Notes:'Pair '+pair+'; Controlled range',
        exercise:{'Exercise ID':id,'Exercise Name':name,'Load Mode':mode,Unit:'lb'},
        previousPerformance:{date:'2026-11-30',sets:[{load,unit:'lb',mode,reps,rir:3}]},
      })),
      {type:'cardio',exerciseId:'moderate-cardio',blockId:'cardio-block',durationSeconds:1200,
        exercise:{'Exercise ID':'moderate-cardio','Exercise Name':'Moderate cardio'}},
      {type:'mobility',exerciseId:'upper-mobility',blockId:'mobility-block',durationSeconds:900,
        exercise:{'Exercise ID':'upper-mobility','Exercise Name':'Upper-body mobility'}},
    ]}};
}
export function newUpperA(forDate=date) {
  const plan=readAssignedPlan(upperA(forDate),forDate);
  return startTraining(forDate,{source:'sheet',plan},new Map(),Date.parse(forDate+'T22:00:00Z'));
}

export function reviewData() {
  const days={};
  const db={start:'2026-11-30',days,preferences:{nutrition:true},body:{unit:'lb',weights:{},composition:{},mobility:{}}};
  for (const historyDate of ['2026-11-30','2026-12-03']) {
    const workout=newUpperA(historyDate);
    for (const [index,block] of workout.blocks.entries()) {
      if (block.activity) Object.assign(block.activity,{startedAt:workout.startedAt+1800000,completedAt:workout.startedAt+2400000,durationSeconds:600});
      else for (const row of block.rows) {
        if (historyDate==='2026-11-30' && row.load!==null) row.load=Math.max(0,row.load-2.5);
        Object.assign(row,{done:true,rir:3,completedAt:workout.startedAt+index*60000});
      }
    }
    finishWorkout(workout,workout.startedAt+2700000);
    queueWorkout(db,workout);
    days[historyDate]={tasks:{lift:{done:true}},workout};
  }
  days[date]={tasks:{wake:{done:true},work:{done:true}},routineMeals:[{done:true},{},{}],
    hydration:[{type:'water',ml:500,at:start-7200000},{type:'water',ml:250,at:start-3600000}]};
  days['2026-12-03'].meals={breakfast:{snapshot:snapshotMeal('breakfast','2026-12-03',{fraction:100})}};
  for (const [day,weight,muscle,fatPct] of [['2026-11-30',81.6,34.8,23.2],['2026-12-07',81.1,35.1,22.6]]) {
    db.body.composition[day]={date:day,time:'07:00',values:{weight,muscle,fatPct,fatMass:weight*fatPct/100,inbody:81},provisional:false};
    db.body.weights[day]=weight;
  }
  return db;
}

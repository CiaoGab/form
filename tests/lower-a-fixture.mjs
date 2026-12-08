import {startTraining} from '../adaptive-training.mjs';
import {readAssignedPlan} from '../training-feed.mjs';
import {workoutPlan} from '../training.mjs';

export const date='2026-12-08';
export const start=Date.parse(date+'T17:00:00Z');
export const sessionId='5d200eed-f7c8-4335-b910-29d4847126ad';

// Reconstruct the reported block order, working-set totals and skipped exercises.
export function lowerA({skipped=true}={}) {
  const plan=workoutPlan(date,3);
  const blocks=plan.exercises.map((exercise,index)=>({
    'Block ID':`lower-a-${index+1}`,Order:index+1,'Exercise ID':exercise.id,
    Sets:[3,3,2,2,3,2][index],'Min Reps':exercise.min,'Max Reps':exercise.max,'Target RIR':3,'Rest Seconds':60,
    exercise:{'Exercise ID':exercise.id,'Exercise Name':exercise.name,'Load Mode':exercise.mode,Unit:exercise.unit},
  }));
  blocks.push({blockId:'lower-a-mobility',order:7,type:'mobility',exerciseId:'lower-mobility',durationSeconds:600,
    exercise:{'Exercise ID':'lower-mobility','Exercise Name':'Lower-body mobility'}});
  const assigned=readAssignedPlan({ok:true,data:{date,workoutId:'lower-a',title:'Lower A',revision:'dec-08-reproduction',exercises:blocks}},date);
  const workout=startTraining(date,{source:'sheet',plan:assigned},new Map(),start);
  workout.sessionId=sessionId;
  for (const [index,block] of workout.blocks.entries()) {
    if (block.activity) continue;
    if (index===2 || index===3) block.skipped=skipped;
    else for (const row of block.rows) Object.assign(row,{load:50,reps:10,rir:3,done:true,completedAt:start+index*60000});
  }
  return workout;
}

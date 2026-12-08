import {maxActivitySeconds, timedBlock} from './adaptive-training.mjs';
import {isPerformed} from './training.mjs';

export function workoutGroups(workout) {
  const groups = new Map();
  for (const [index,block] of workout.blocks.entries()) {
    const slot = block.planBlockIndex ?? index;
    const key = block.group ? 'group:'+block.group.id : 'block:'+slot;
    if (!groups.has(key)) groups.set(key,{key,type:block.group?.type ?? block.type ?? 'strength',
      label:block.group?.id,exercises:new Map(),restSeconds:0});
    const group = groups.get(key);
    if (!group.exercises.has(slot)) group.exercises.set(slot,[]);
    group.exercises.get(slot).push({block,index});
    group.restSeconds=Math.max(group.restSeconds,block.prescription?.restSeconds ?? block.exercise.restSeconds ?? 0);
  }
  return [...groups.values()].map(group=>{
    const exercises = [...group.exercises.values()].map(lineage=>{
      const current = lineage.findLast(item=>!item.block.retired) ?? lineage.at(-1);
      const work = [], unplaced = [], warmups = [];
      for (const {block,index} of lineage) {
        for (const [rowIndex,row] of (block.rows ?? []).entries()) {
          const item={row,rowIndex,block,index};
          if (row.kind==='warm') { warmups.push(item); continue; }
          if (Number.isInteger(row.roundSlot) && row.roundSlot>=0 && row.roundSlot<500 && !work[row.roundSlot]) {
            work[row.roundSlot]=item;
          } else unplaced.push(item);
        }
      }
      let available=0;
      for (const item of unplaced) {
        while (work[available]) available++;
        work[available]=item;
      }
      return {...current,work,warmups,timed:timedBlock(current.block)};
    });
    return {...group,exercises,rounds:Math.max(1,...exercises.map(item=>item.work.length))};
  });
}

export const groupName = group => group.type==='superset' ? 'Superset '+group.label
  : group.type==='triset' ? 'Triset '+group.label : group.exercises[0].block.exercise.name;

export function roundEntries(group,round) {
  return group.exercises.map((exercise,position)=>{
    const item = exercise.work[round];
    const {block,index} = item ?? exercise;
    const performed = exercise.timed ? block.activity.completedAt!=null : item && isPerformed(item.row,block.exercise.mode);
    const skipped = !performed && (block.skipped || item?.row.roundSkipped);
    return {...exercise,...item,block,index,identifier:group.label ? group.label+(position+1) : '',
      state:performed ? 'done' : skipped ? 'skipped'
      : item || exercise.timed ? 'pending' : 'unassigned'};
  });
}

function locations(groups) {
  return groups.flatMap(group=>Array.from({length:group.rounds},(_,round)=>({
    group,round,pending:roundEntries(group,round).some(item=>item.state==='pending'),
  })));
}

export function workoutRound(workout,groups=workoutGroups(workout)) {
  const rounds=locations(groups);
  const cursor=workout.roundCursor;
  return rounds.find(item=>item.group.key===cursor?.key && item.round===cursor?.round)
    ?? rounds.find(item=>item.pending) ?? rounds.at(-1);
}

export function adjacentWorkoutRound(workout,direction,pendingOnly=false,wrap=true) {
  const groups=workoutGroups(workout);
  const current=workoutRound(workout,groups);
  const rounds=locations(groups);
  const index=rounds.findIndex(item=>item.group===current?.group && item.round===current.round);
  if (!pendingOnly) return rounds[index+direction];
  const following=rounds.slice(index+1).find(item=>item.pending);
  return following ?? (wrap ? rounds.slice(0,index).find(item=>item.pending) : undefined);
}

export function selectWorkoutRound(workout,key,round) {
  const group=workoutGroups(workout).find(item=>item.key===key);
  if (!group || !Number.isInteger(round) || round<0 || round>=group.rounds) return false;
  workout.roundCursor={key,round};
  workout.finishReview=false;
  clearRest(workout);
  return true;
}

export function beginRoundRest(workout,current,now) {
  if (!current?.pending || workout.restUntil>now) return false;
  const group=workoutGroups(workout).find(item=>item.key===current.group.key);
  const entries=group && roundEntries(group,current.round);
  if (!entries || entries.some(item=>item.state==='pending')) return false;
  workout.roundCursor={key:group.key,round:current.round};
  if (group.restSeconds>0 && entries.some(item=>item.state==='done' && !item.timed)) {
    workout.restUntil=now+group.restSeconds*1000;
    workout.roundRest=true;
    workout.restTotalSeconds=group.restSeconds;
    return true;
  }
  advanceWorkoutRound(workout);
  return true;
}

export function advanceWorkoutRound(workout) {
  const next=adjacentWorkoutRound(workout,1,true);
  if (next) selectWorkoutRound(workout,next.group.key,next.round);
  else openWorkoutFinish(workout);
}

export function openWorkoutFinish(workout) {
  workout.finishReview=true;
  clearRest(workout);
}

export function workoutReadyToReview(workout) {
  if (workout.finishReview!=null) return workout.finishReview;
  const groups=workoutGroups(workout);
  const current=workoutRound(workout,groups);
  return Boolean(current && !current.pending && current.group===groups.at(-1) &&
    current.round===current.group.rounds-1 && !workout.roundRest);
}

export function advancePastActivity(workout,blockIndex) {
  const groups=workoutGroups(workout);
  const index=groups.findIndex(group=>group.exercises.some(item=>item.index===blockIndex));
  if (index<0) return;
  const next=locations(groups.slice(index+1)).find(item=>item.pending);
  if (next) selectWorkoutRound(workout,next.group.key,next.round);
  else openWorkoutFinish(workout);
}

export function completeWorkoutActivity(block,duration,now) {
  if (!timedBlock(block) || block.skipped || block.activity.completedAt!=null ||
      !Number.isInteger(duration) || duration<0 || duration>maxActivitySeconds) return false;
  Object.assign(block.activity,{durationSeconds:duration,completedAt:now});
  return true;
}

function clearRest(workout) {
  delete workout.restUntil;
  delete workout.roundRest;
  delete workout.restTotalSeconds;
}

export function adjustWorkoutRest(workout,seconds,now) {
  if (!(workout.restUntil>now) || ![-15,15].includes(seconds)) return false;
  const previous=workout.restUntil;
  workout.restUntil+=seconds*1000;
  if (workout.restUntil<=now) advanceWorkoutRound(workout);
  else workout.restTotalSeconds=Math.max(Math.ceil((workout.restUntil-now)/1000),
    (workout.restTotalSeconds ?? Math.ceil((previous-now)/1000))+seconds);
  return true;
}

export function pinRoundSlots(workout) {
  for (const group of workoutGroups(workout)) {
    for (const exercise of group.exercises) {
      exercise.work.forEach(({row},round)=>{ row.roundSlot=round; });
    }
  }
}

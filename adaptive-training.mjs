import {changeExercise, createWorkout, fromKg, hasLocalWorkout, isPerformed, loads, round, strengthKey, toKg, workingSets} from './training.mjs';

const unitFor = unit => unit === 'kg' ? 'kg' : 'lb';
const modeFor = mode => Object.hasOwn(loads,mode) ? mode : 'total';
const id = () => crypto.randomUUID();
export const timedBlock = block => block?.type === 'cardio' || block?.type === 'mobility';
export const maxActivitySeconds = 86400;

export function activityDurationSeconds(minutes,seconds) {
  if (minutes==='' && seconds==='') return null;
  const mins=Number(minutes), secs=Number(seconds);
  const total=mins*60+secs;
  if (!Number.isInteger(mins) || !Number.isInteger(secs) || mins<0 || secs<0 || secs>59 || total>maxActivitySeconds) return undefined;
  return total;
}

export function planSelection(feed, localPlan) {
  if (feed.known) return {plan:feed.plan, source:feed.source};
  return {plan:localPlan, source:'local', loading:feed.loading};
}

export function hasNewPlan(workout, selectedPlan) {
  return Boolean(workout && !workout.result && selectedPlan.source !== 'local' &&
    (workout.planSnapshot?.source !== 'sheet' || !selectedPlan.plan ||
      workout.planSnapshot.revision !== selectedPlan.plan.revision ||
      workout.planSnapshot.workoutId !== selectedPlan.plan.id));
}

function fromSheet(block) {
  const {sets,minReps,maxReps,targetRir,restSeconds} = block.prescription;
  return {
    id:block.exerciseId, name:block.exercise.name ?? block.exerciseId, setup:'',
    mode:modeFor(block.exercise.loadMode), unit:unitFor(block.exercise.unit),
    minSets:block.type === 'strength' ? Math.min(sets,100) : 0, maxSets:sets,
    min:minReps, max:maxReps ?? minReps, minRir:targetRir, maxRir:targetRir,
    cue:block.exercise.instructions ?? '', restSeconds,
  };
}

export function sheetWorkingSets(previous, mode) {
  return previous?.sets.filter(row => row.mode === mode && row.reps > 0 && (
    mode === 'bodyweight' || (row.load !== null && ['lb','kg'].includes(row.unit))
  )) ?? [];
}

export function preferSheetPerformance(previous, local, localSessions = new Set()) {
  if (!previous) return false;
  const date = previous.date?.slice(0,10);
  if (hasLocalWorkout(previous,localSessions)) return false;
  return !local || Boolean(date && date > local.date);
}

function applySuggestions(block, previous, history, localSessions) {
  const {mode, unit} = block.exercise;
  const local = history.get(strengthKey(block.exercise))?.findLast(item => item.rows.length);
  const earlier = sheetWorkingSets(previous,mode);
  const useSheet = earlier.length > 0 && preferSheetPerformance(previous,local,localSessions);
  for (const [index,row] of block.rows.entries()) {
    if (useSheet) {
      const suggestion = earlier[index] ?? earlier.at(-1);
      row.load = mode === 'bodyweight' ? null : round(fromKg(toKg(suggestion.load,suggestion.unit),unit),3);
      row.reps = suggestion.reps;
    }
    if (row.reps !== null || row.load !== null) row.suggestion = useSheet ? 'Sheet history' : 'Local history';
  }
}

export function startTraining(date, selectedPlan, history, now, last, localSessions = new Set()) {
  const {plan,source} = selectedPlan;
  const sheet = source !== 'local';
  const templates = sheet ? plan.blocks.slice().sort((a,b) => (a.order ?? Infinity)-(b.order ?? Infinity)) : null;
  const exercises = sheet ? templates.map(fromSheet) : plan.exercises;
  const result = createWorkout({title:plan.title,exercises},history,sheet ? undefined : last);
  result.version = 2;
  result.sessionId = id();
  result.date = date;
  result.startedAt = now;
  result.planSnapshot = {
    source:sheet ? 'sheet' : 'local', workoutId:sheet ? plan.id : null, title:plan.title,
    revision:sheet ? plan.revision : null, location:sheet ? plan.location ?? '' : '', notes:sheet ? plan.notes ?? '' : '',
    blocks:result.blocks.map(({exercise}, index) => {
      const template = templates?.[index];
      return {
        id:template?.id ?? `local-${index+1}`, order:template?.order ?? index+1,
        type:template?.type ?? 'strength', exerciseId:template?.exerciseId ?? exercise.prescribedId ?? exercise.id,
        exercise:template?.exercise ?? {...exercises[index]},
        group:template?.group ?? null, notes:template?.notes ?? '',
        prescription:template?.prescription ?? {sets:exercises[index].minSets, maxSets:exercises[index].maxSets,
          minReps:exercises[index].min,maxReps:exercises[index].max,targetRir:exercises[index].minRir,
          maxRir:exercises[index].maxRir,restSeconds:null,durationSeconds:null},
      };
    }),
  };
  result.blocks.forEach((block,index) => {
    const snapshot = result.planSnapshot.blocks[index];
    Object.assign(block,{id:id(),type:snapshot.type,planBlockIndex:index,planBlockId:snapshot.id,group:snapshot.group,
      notes:snapshot.notes,prescription:snapshot.prescription});
    if (timedBlock(block)) block.activity = {id:id(), durationSeconds:null};
    else {
      const previous = templates?.[index].previousPerformance ?? null;
      block.previousPerformance = previous && hasLocalWorkout(previous,localSessions) ? null : previous;
      applySuggestions(block,block.previousPerformance,history,localSessions);
    }
  });
  return result;
}

export function substituteTrainingExercise(workout,index,option,history) {
  return changeExercise(workout,index,{
    name:option.name, exerciseId:option.id, setup:'', mode:modeFor(option.mode), unit:unitFor(option.unit),
    cue:option.instructions,
  },history);
}

export function restAfterSet(workout,block,row,now) {
  if (!workout.sessionId || row.kind !== 'work' || !isPerformed(row,block.exercise.mode)) return;
  const members = block.group ? workout.blocks.filter(item => item.group?.id === block.group.id && !item.skipped) : [block];
  const rounds = new Map();
  for (const member of members) {
    const key = member.planBlockIndex;
    rounds.set(key,(rounds.get(key) ?? 0) + workingSets(member).length);
  }
  const roundNumber = rounds.get(block.planBlockIndex);
  if ([...rounds.values()].some(done=>done < roundNumber)) return;
  const seconds = Math.max(0,...members.map(item => item.prescription?.restSeconds ?? 0));
  if (seconds) workout.restUntil = now + seconds * 1000;
}

export function nextTrainingBlock(workout,index) {
  const current = workout.blocks[index];
  const available = block => !block.retired && !block.skipped;
  if (current?.group) {
    const members = workout.blocks.map((block,i) => ({block,i})).filter(({block}) =>
      block.group?.id === current.group.id && available(block) && workingSets(block).length < block.planned);
    if (members.length) return (members.find(item=>item.i > index) ?? members[0]).i;
  }
  return workout.blocks.findIndex((block,i)=>i > index && available(block) &&
    (!current?.group || block.group?.id !== current.group.id));
}

export function queueWorkout(db, workout, acceptedSequence = 0) {
  if (!workout.sessionId) return;
  const outbox = db.trainingOutbox ||= {version:1,entries:{}};
  const sessionId = workout.sessionId;
  const sequences = outbox.sequences ||= {};
  const sequence = Math.max(outbox.entries[sessionId]?.sequence ?? 0,sequences[sessionId] ?? 0,acceptedSequence)+1;
  sequences[sessionId] = sequence;
  const sets = [], activities = [];
  const blocks = workout.blocks.map(block => {
    block.id ||= id();
    if (timedBlock(block)) {
      const activity = block.activity;
      if (activity.startedAt != null || activity.completedAt != null || activity.durationSeconds != null || block.note) {
        activities.push({activityId:activity.id,blockId:block.id,planBlockId:block.planBlockId,
        exerciseId:block.exercise.id,type:block.type,startedAt:activity.startedAt ?? null,
        completedAt:activity.completedAt ?? null,durationSeconds:activity.durationSeconds,notes:block.note ?? ''});
      }
    } else {
      block.rows.forEach((row,index) => {
        row.id ||= id();
        if (!isPerformed(row,block.exercise.mode)) return;
        sets.push({setId:row.id,blockId:block.id,planBlockId:block.planBlockId,
          exerciseId:block.exercise.id,ordinal:index+1,kind:row.kind,load:row.load,reps:row.reps,rir:row.rir,
          unit:block.exercise.unit,mode:block.exercise.mode,completedAt:row.completedAt ?? null});
      });
    }
    return {blockId:block.id,planBlockId:block.planBlockId,planBlockIndex:block.planBlockIndex,exerciseId:block.exercise.id,
      setup:block.exercise.setup,retired:Boolean(block.retired),skipped:Boolean(block.skipped),notes:block.note ?? '',
      skipReason:block.skipReason ?? '',comfort:block.comfort ?? null};
  });
  outbox.entries[sessionId] = {
    schemaVersion:1,mutationId:`${sessionId}:${sequence}`,sequence,
    session:{sessionId,date:workout.date,startedAt:workout.startedAt ?? null,finishedAt:workout.finishedAt ?? null,
      durationMs:workout.durationMs ?? null,status:workout.result ?? 'in_progress',notes:workout.note ?? '',
      planSnapshot:workout.planSnapshot,blocks},
    sets,activities,
  };
}

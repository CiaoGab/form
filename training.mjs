import {lifts} from './fitness.mjs';
import {isDate, weekday} from './routine.mjs';

const programs = {
  1: ['incline-db-press','chest-supported-row','neutral-pulldown','machine-chest-press','cable-lateral-raise','rope-pushdown','incline-db-curl'],
  2: ['romanian-deadlift','leg-press','seated-hamstring-curl','hip-thrust','standing-calf-raise','pallof-press'],
  4: ['neutral-pulldown','incline-machine-press','seated-cable-row','reverse-pec-deck','cable-lateral-raise','cable-curl','cross-body-triceps-extension'],
  5: ['supported-box-squat','hip-thrust','lying-hamstring-curl','cable-hip-abduction','seated-calf-raise','dead-bug'],
};
const cues = {
  'incline-db-press':'Keep your feet planted and wrists stacked. Use a comfortable grip and lower only as far as your shoulders tolerate.',
  'chest-supported-row':'Keep your chest supported and draw your elbows back without shrugging.',
  'neutral-pulldown':'Use the neutral handles. Draw your elbows down with a steady torso and a comfortable shoulder range.',
  'machine-chest-press':'Set the handles near chest height. Keep your shoulders supported and shorten the range if needed.',
  'cable-lateral-raise':'Lead with a soft elbow and stop before you need to shrug or use momentum.',
  'rope-pushdown':'Keep your elbows by your sides and finish the rep without leaning into the rope.',
  'incline-db-curl':'Keep your upper arms quiet and use a shallower bench angle if your shoulders object.',
  'romanian-deadlift':'Soften your knees, hinge at the hips and keep the load close. Stop where you can keep your back steady.',
  'leg-press':'Keep your heels planted and knees following your toes. Use the depth that feels comfortable for your knees and back.',
  'seated-hamstring-curl':'Line up your knee with the machine pivot and lower under control.',
  'hip-thrust':'Keep your ribs down and finish by extending your hips without arching your lower back.',
  'standing-calf-raise':'Use support for balance. Move slowly through the ankle range you can control.',
  'pallof-press':'Stand steady and resist rotation as you press away. Record reps on each side.',
  'incline-machine-press':'Adjust the seat so the handles start at a comfortable height. Keep your shoulders supported.',
  'seated-cable-row':'Keep your torso steady and pull your elbows back without leaning or shrugging.',
  'reverse-pec-deck':'Keep your chest against the pad and use a comfortable shoulder range with soft elbows.',
  'cable-curl':'Keep your elbows steady and lower the handle without swinging your torso.',
  'cross-body-triceps-extension':'Keep your upper arm steady and use the shoulder position that feels comfortable.',
  'supported-box-squat':'Use support and a box height your knees tolerate. Lower under control and skip or substitute if it hurts.',
  'lying-hamstring-curl':'Keep your hips on the pad, line up your knees with the pivot and control the return.',
  'cable-hip-abduction':'Hold a support and move the leg without tilting your pelvis. Record reps on each side.',
  'seated-calf-raise':'Set the pad comfortably above the knees and move through your controlled ankle range.',
  'dead-bug':'Keep your lower back steady and shorten the reach if it arches. Record reps on each side.',
};
const perDumbbell = ['incline-db-press','incline-db-curl'];
const singleSide = ['pallof-press','cable-hip-abduction','cross-body-triceps-extension'];
export const loads = {total:'Total external load', dumbbell:'Per dumbbell', bodyweight:'Bodyweight', assisted:'Assistance', side:'Load per side'};
export const poundsInKg = 0.45359237;
export const toKg = (value, unit) => unit === 'lb' ? value * poundsInKg : value;
export const fromKg = (value, unit) => unit === 'lb' ? value / poundsInKg : value;
export const round = (value, places = 1) => Number(value.toFixed(places));

export function workoutPlan(date, week) {
  const dow = weekday(date);
  const plan = lifts[dow];
  if (!plan) return null;
  const index = Math.max(0, Math.min(3,week - 1));
  const [minSets,maxSets] = [[2,2],[2,2],[2,3],[3,3]][index];
  const [minRir,maxRir] = [[4,4],[3,4],[3,3],[2,3]][index];
  return {
    title:plan[0],
    exercises:programs[dow].map((id, i) => {
      const [name, range] = plan[i+1].split('|');
      const [min,max] = range.split('–').map(Number);
      const mode = perDumbbell.includes(id) ? 'dumbbell' : id === 'dead-bug' || id === 'supported-box-squat'
        ? 'bodyweight' : singleSide.includes(id) ? 'side' : 'total';
      return {id,name,min,max,minSets,maxSets,minRir,maxRir,mode,unit:'lb',setup:'',cue:cues[id]};
    }),
  };
}

const normalize = value => value.trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US');
export const strengthKey = exercise => JSON.stringify([exercise.id, normalize(exercise.setup), exercise.mode]);
export const isPerformed = (row, mode) => Boolean(row.done && Number.isInteger(row.reps) && row.reps > 0
  && (mode === 'bodyweight' || Number.isFinite(row.load) && row.load >= 0));
export const workingSets = block => block.rows.filter(row => row.kind === 'work' && isPerformed(row,block.exercise.mode));
const prescribedRows = block => block.rows.filter(row=>row.kind==='work').slice(0,block.planned);

export function strengthHistory(days, before) {
  const groups = new Map();
  for (const date of Object.keys(days).filter(isDate).sort()) {
    if (before && date >= before) continue;
    for (const block of days[date].workout?.blocks ?? []) {
      if (block.type === 'cardio' || block.type === 'mobility') continue;
      const rows = workingSets(block);
      const warmups = block.rows.filter(row => row.kind === 'warm' && isPerformed(row,block.exercise.mode));
      if (!rows.length && !warmups.length && !block.note && !block.skipped) continue;
      const key = strengthKey(block.exercise);
      if (!groups.has(key)) groups.set(key,[]);
      const history = groups.get(key);
      let day = history.at(-1);
      if (day?.date !== date) {
        day = {date,exercise:block.exercise,rows:[],warmups:[],blocks:[]};
        history.push(day);
      }
      day.exercise = block.exercise;
      day.rows.push(...rows.map(row => ({...row,unit:block.exercise.unit})));
      day.warmups.push(...warmups.map(row => ({...row,unit:block.exercise.unit})));
      day.blocks.push(block);
    }
  }
  return groups;
}

export function hasLocalWorkout(session,localSessions) {
  const id=session.sessionId;
  return Boolean(id && localSessions.has(id)) ||
    ((!id || /^legacy[-_:]/i.test(id)) && localSessions.has(session.date?.slice(0,10)));
}

export function mergeStrengthHistory(local,remote,exercise,localSessions) {
  const seen = new Set();
  const synced = [];
  for (const entry of remote) {
    const identity = entry.sessionId || entry.date;
    if (seen.has(identity) || hasLocalWorkout(entry,localSessions)) continue;
    seen.add(identity);
    const rows = entry.sets.filter(set=>set.mode===exercise.mode);
    if (rows.length) synced.push({date:entry.date,exercise,rows,warmups:[],blocks:[],remote:true});
  }
  return [...local,...synced].sort((a,b)=>a.date.localeCompare(b.date));
}

function newRow(kind, suggestion) {
  return {kind, load:suggestion?.load ?? null, reps:suggestion?.reps ?? null, rir:null, done:false};
}

function makeBlock(exercise, planned, history) {
  const previous = history.get(strengthKey(exercise))?.findLast(session => session.rows.length);
  const hints = previous?.rows.map(row => ({
    load:row.load === null ? null : round(fromKg(toKg(row.load,row.unit),exercise.unit),3), reps:row.reps,
  })) ?? [];
  return {exercise,planned,rows:Array.from({length:planned},(_,i) => newRow('work',hints[i] ?? hints.at(-1)))};
}

export function createWorkout(plan, history, lastWorkout) {
  return {version:1, title:plan.title, blocks:plan.exercises.map(exercise => {
    const previous = lastWorkout?.blocks.find(block => !block.retired &&
      (block.exercise.prescribedId ?? block.exercise.id) === exercise.id)?.exercise;
    const current = previous ? {...exercise, id:previous.id, name:previous.name, setup:previous.setup,
      mode:previous.mode, unit:previous.unit, prescribedId:exercise.id, prescribedName:exercise.name} : exercise;
    const last = history.get(strengthKey(current))?.findLast(session => session.rows.length);
    return makeBlock(last ? {...current,unit:last.exercise.unit} : current,exercise.minSets,history);
  })};
}

export function changeExercise(workout, index, {name,setup,mode,unit,exerciseId,cue}, history) {
  const block = workout.blocks[index];
  const old = block.exercise;
  const newName = name.trim().replace(/\s+/g,' ');
  const exercise = {...old, name:newName || old.prescribedName || old.name, setup:setup.trim(), mode, unit};
  exercise.prescribedId = old.prescribedId ?? old.id;
  exercise.prescribedName = old.prescribedName ?? old.name;
  exercise.id = exerciseId || (normalize(exercise.name) === normalize(exercise.prescribedName)
    ? exercise.prescribedId : 'custom:' + normalize(exercise.name));
  if (cue !== undefined) exercise.cue = cue;
  if (strengthKey(exercise) === strengthKey(old)) {
    if (unit !== old.unit) for (const row of block.rows) {
      if (row.load !== null) row.load = fromKg(toKg(row.load,old.unit),unit);
    }
    block.exercise = exercise;
    return index;
  }
  const preserve = block.rows.some(row => isPerformed(row,old.mode)) || block.note || block.skipped;
  const completed = Math.min(block.planned,workingSets(block).length);
  const next = makeBlock(exercise,block.planned - (preserve ? completed : 0),history);
  if (workout.sessionId) {
    const {id,type,planBlockId,planBlockIndex,group,prescription,notes} = block;
    Object.assign(next,{id:preserve ? undefined : id,type,planBlockId,planBlockIndex,group,prescription,notes});
    for (const row of next.rows) if (row.reps !== null || row.load !== null) row.suggestion = 'Local history';
  }
  if (!preserve) { workout.blocks[index] = next; return index; }
  block.retired = true;
  block.rows = block.rows.filter(row => isPerformed(row,old.mode));
  block.planned = completed;
  workout.blocks.splice(index+1,0,next);
  return index+1;
}

export function addWorkoutSet(block, kind) {
  const row = newRow(kind);
  if (kind === 'warm') {
    const firstWorking = block.rows.findIndex(row => row.kind === 'work');
    block.rows.splice(firstWorking < 0 ? block.rows.length : firstWorking,0,row);
  } else block.rows.push(row);
}

export function workoutCounts(workout) {
  return workout.blocks.reduce((count,block) => ({
    planned:count.planned + block.planned,
    completed:count.completed + workingSets(block).length,
    credited:count.credited + prescribedRows(block).filter(row=>isPerformed(row,block.exercise.mode)).length,
  }),{planned:0,completed:0,credited:0});
}

export function finishWorkout(workout, timestamp) {
  if (!workout.result) {
    workout.finishedAt = timestamp;
    if (Number.isFinite(timestamp) && Number.isFinite(workout.startedAt) && timestamp >= workout.startedAt) {
      workout.durationMs = timestamp - workout.startedAt;
    }
  }
  workout.result = 'complete';
  delete workout.finishReview;
  delete workout.restUntil;
  delete workout.roundRest;
  delete workout.restTotalSeconds;
}

export function workoutSummary(workout) {
  const {planned,completed,credited}=workoutCounts(workout);
  let skipped=0, unresolved=0, pendingActivities=0;
  const activitySeconds={cardio:0,mobility:0};
  for (const block of workout.blocks) {
    if (block.activity) {
      if (block.activity.completedAt!=null) activitySeconds[block.type]+=block.activity.durationSeconds ?? 0;
      else if (!block.skipped) pendingActivities++;
      continue;
    }
    const rows=block.rows.filter(row=>row.kind==='work');
    for (const row of rows) {
      if (isPerformed(row,block.exercise.mode)) continue;
      if (block.skipped || row.roundSkipped) skipped++;
      else unresolved++;
    }
    const missing=Math.max(0,block.planned-rows.length);
    if (block.skipped) skipped+=missing;
    else unresolved+=missing;
  }
  return {planned,completed,skipped,unresolved,pendingActivities,activitySeconds,
    adherence:planned ? Math.round(100*credited/planned) : null};
}

export function sessionLoads(session, unit) {
  const mode = session.exercise.mode;
  if (mode === 'bodyweight' || !session.rows.length) return null;
  const loadsInUnit = session.rows.map(row => fromKg(toKg(row.load,row.unit),unit));
  return {highest:Math.max(...loadsInUnit), volume:mode === 'assisted' ? null
    : loadsInUnit.reduce((sum,load,i) => sum + load * session.rows[i].reps,0)};
}

export function overloadReady(sessions, exercise) {
  if (!['total','dumbbell','side'].includes(exercise.mode) || sessions.length < 2) return false;
  const recent = sessions.slice(-2);
  const qualified = recent.every(session => session.rows.length && session.blocks.every(block => !block.skipped && !block.retired
    && block.comfort === 'comfortable' && block.planned > 0
    && workingSets(block).length >= block.planned) && session.rows.every(row => row.load > 0
    && row.reps >= exercise.max && Number.isFinite(row.rir)
    && row.rir >= exercise.minRir && row.rir <= exercise.maxRir));
  return qualified && sessionLoads(recent[1],'kg').highest >= sessionLoads(recent[0],'kg').highest - 0.001;
}

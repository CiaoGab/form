import {isDate} from './routine.mjs';
import {normalizeWorkout} from './workout-normalization.mjs';

const cacheKey = 'form-training-cache-v1';
const worker = 'https://form-notifications.ciaogab.workers.dev';
const fields = row => Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) =>
  [key.toLowerCase().replace(/[^a-z]/g, ''), value]));
const string = value => typeof value === 'string' ? value.trim() : '';
const dateValue = value => typeof value === 'string' && isDate(value.slice(0,10)) ? value.slice(0,10) : '';
const empty = () => ({plans:{}, schedule:[], library:[], libraryAt:0});

function rows(response, keys) {
  const data = response.data ?? response;
  const list = [data, ...keys.map(key => data?.[key])].find(Array.isArray);
  if (!list) throw new Error('Expected training rows');
  return list;
}

export function readSchedule(response) {
  const list = rows(response,['schedule','days','rows']);
  const schedule = list.map(raw => {
    const row = fields(raw);
    return {
      date:dateValue(row.date), workoutId:string(row.workoutid),
      title:string(row.workoutname ?? row.title), location:string(row.location),
      status:string(row.status), notes:string(row.notes),
    };
  }).filter(row => row.date).sort((a,b) => a.date.localeCompare(b.date));
  if (list.length && !schedule.length) throw new Error('Invalid schedule dates');
  return schedule;
}

export function readLibrary(response) {
  const list = rows(response,['exercises','library','rows']);
  const library = list.map(raw => {
    const row = fields(raw);
    const group = string(row.musclegroup ?? row.type).toLowerCase();
    const mode = string(row.loadmode ?? row.mode).toLowerCase();
    return {id:string(row.exerciseid ?? row.id), name:string(row.exercisename ?? row.name),
      mode, unit:string(row.unit).toLowerCase(),
      instructions:string(row.instructions), timed:group === 'cardio' || group === 'mobility' || mode === 'time',
      active:row.active !== false && string(row.active).toLowerCase() !== 'false'};
  }).filter(row => row.id && row.name);
  if (list.length && !library.length) throw new Error('Invalid exercise library');
  return library;
}

export function readExerciseHistory(response) {
  const data=response.data ?? response;
  const entries=[data,data?.sessions,data?.history].find(Array.isArray) ??
    (Object.hasOwn(data ?? {},'previousPerformance') ? (data.previousPerformance ? [data.previousPerformance] : []) : null);
  if (!entries) throw new Error('Invalid exercise history');
  return entries.flatMap(entry=>{
    const date=dateValue(entry?.date);
    if (!date || !Array.isArray(entry.sets)) return [];
    const sets=entry.sets.filter(row=>row && Number.isInteger(row.reps) && row.reps>0 &&
      ['lb','kg'].includes(row.unit) && ['total','dumbbell','bodyweight','assisted','side'].includes(row.mode) &&
      (row.mode==='bodyweight' || Number.isFinite(row.load) && row.load>=0))
      .map(({load,reps,rir,unit,mode})=>({load:load ?? null,reps,rir:Number.isFinite(rir)?rir:null,unit,mode}));
    return sets.length ? [{sessionId:string(entry.sessionId),date,sets}] : [];
  });
}

export function readAssignedPlan(response, date) {
  const {ok, workout} = normalizeWorkout(response);
  const data = response.data ?? response;
  const declaredDate = dateValue(data.date ?? workout.date);
  if (declaredDate && declaredDate !== date) throw new Error('Unexpected workout date');
  const status = string(data.status).toLowerCase();
  if ((ok && !workout.blocks.length) || ['rest','cancelled','canceled','no workout'].includes(status) ||
      string(data.workoutId).toLowerCase() === 'rest') return null;
  if (!ok || !workout.title) throw new Error('Invalid workout plan');
  return {...workout, date, location:string(data.location), notes:string(data.notes)};
}

async function request(action, token, body) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 12000);
  try {
    const response = await fetch(worker + '/training/' + action, {
      method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:JSON.stringify(body), redirect:'error', cache:'no-store', signal:abort.signal,
    });
    if (!response.ok) throw new Error('Training request failed');
    const result = await response.json();
    if (!result || typeof result !== 'object' || result.ok === false || result.success === false ||
        result.error || result.status === 'error') throw new Error('Training response rejected');
    return result;
  } finally { clearTimeout(timeout); }
}

export function trainingFeed({storage, getToken, onChange, fetchTraining = request}) {
  let data = empty();
  let credential;
  let ready;
  let scope;
  const pending = new Map();
  const live = new Set();
  const attempted = new Set();
  const historyCache = new Map();
  const historyTasks = new Map();

  async function changeScope(token) {
    scope = undefined;
    data = empty();
    pending.clear();
    live.clear();
    attempted.clear();
    historyCache.clear();
    historyTasks.clear();
    onChange();
    if (!token) return;
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    if (getToken() !== token) return;
    scope = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
    try {
      const stored = JSON.parse(storage.getItem(cacheKey));
      if (stored?.scope === scope && stored.data?.plans && Array.isArray(stored.data.schedule) &&
          Array.isArray(stored.data.library)) data = stored.data;
    } catch {}
    onChange();
  }

  async function refresh(date, {online = true} = {}) {
    const token = getToken();
    if (token !== credential) {
      credential = token;
      ready = changeScope(token);
    }
    await ready;
    if (!token || token !== getToken() || !scope) return;
    if (!online) {
      if (live.size) { live.clear(); onChange(); }
      return;
    }
    const tasks = [
      ['workout:' + date, 'workout', {date}, response => {
        data.plans[date] = {value:readAssignedPlan(response,date), at:Date.now()};
        for (const [old] of Object.entries(data.plans).sort((a,b)=>b[1].at-a[1].at).slice(28)) delete data.plans[old];
        live.add(date);
      }],
      ['schedule','schedule',{}, response => { data.schedule = readSchedule(response); }],
    ];
    if (Date.now() - data.libraryAt > 900000) tasks.push(['library','library',{}, response => {
      data.library = readLibrary(response);
      data.libraryAt = Date.now();
    }]);
    await Promise.all(tasks.map(([id, action, body, apply]) => {
      if (pending.has(id)) return pending.get(id);
      const task = (async () => {
        await Promise.resolve();
        try {
          const response = await fetchTraining(action,token,body);
          if (getToken() !== token || credential !== token) return;
          apply(response);
          try { storage.setItem(cacheKey,JSON.stringify({scope,data})); } catch {}
        } catch {
          if (action === 'workout' && getToken() === token) live.delete(date);
        } finally {
          if (pending.get(id) === task) pending.delete(id);
          if (getToken() === token) {
            if (action === 'workout') attempted.add(date);
            onChange();
          }
        }
      })();
      pending.set(id,task);
      if (action === 'workout' && !attempted.has(date)) onChange();
      return task;
    }));
  }

  function current(date) {
    if (credential !== getToken()) return {known:false,source:'local',loading:Boolean(getToken())};
    const plan = data.plans[date];
    if (plan) return {known:true,plan:plan.value,source:live.has(date) ? 'sheet' : 'cached'};
    const assignment = data.schedule.find(item => item.date === date);
    const rest = assignment && (assignment.workoutId.toLowerCase() === 'rest' ||
      ['rest','canceled','cancelled'].includes(assignment.status.toLowerCase()));
    const unassigned = !assignment && data.schedule.length && date >= data.schedule[0].date && date <= data.schedule.at(-1).date;
    const known = Boolean(rest || unassigned);
    return {known,plan:null,source:known ? 'cached' : 'local',loading:!known && !attempted.has(date) && pending.has('workout:'+date)};
  }

  async function refreshHistory(exerciseId) {
    const token=getToken();
    if (!token) return false;
    if (token!==credential) {
      credential=token;
      ready=changeScope(token);
    }
    await ready;
    if (token!==getToken() || !scope || Date.now()-(historyCache.get(exerciseId)?.at ?? 0)<60000) return false;
    if (historyTasks.has(exerciseId)) return false;
    const task=Promise.resolve().then(async()=>{
      try {
        const history=readExerciseHistory(await fetchTraining('history',token,{exerciseId}));
        if (getToken()!==token) return false;
        historyCache.set(exerciseId,{history,at:Date.now()});
        return true;
      } catch {
        if (getToken()===token) historyCache.set(exerciseId,{history:historyCache.get(exerciseId)?.history ?? [],at:Date.now()});
        return false;
      } finally { if (historyTasks.get(exerciseId)===task) historyTasks.delete(exerciseId); }
    });
    historyTasks.set(exerciseId,task);
    return task;
  }

  return {refresh,current,refreshHistory, history:id=>credential===getToken() ? historyCache.get(id)?.history ?? [] : [],
    schedule:() => credential === getToken() ? data.schedule : [],
    library:() => credential === getToken() ? data.library : []};
}

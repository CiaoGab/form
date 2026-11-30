import {lifts, mobility} from './fitness.mjs';
import {addDays, currentZone, defaultTimes, isDate, isTime, liftingDays, meals, monday, reminderIds, slotTimes, timeLabels, wallTime, weekday} from './routine.mjs';
import {snapshotMeal, ingredients, ingredientValue, dinnerOptions, nutrients} from './nutrition.mjs';
import {esc, grocerySection, groceryText, ingredientSettings, mealDetails, nutritionSummary} from './meal-view.mjs';
import {notifications} from './notifications.mjs';
import {planSupplements, standaloneCreatine, supplementDefaults, supplementRecord, supplements, supplementValues} from './supplements.mjs';
import {supplementDetails, supplementSettings} from './supplement-view.mjs';
import {addWorkoutSet, changeExercise, createWorkout, finishWorkout, fromKg, isPerformed, loads, round, strengthHistory, toKg, workoutPlan} from './training.mjs';
import {strengthView, workoutLog} from './training-view.mjs';
import {measuredNumber} from './body.mjs';
import {bodyHistory, readMeasurement, units, weighIn} from './body-view.mjs';

const storageKey = 'form-v1';
const app = document.getElementById('app');
const dateMs = 86400000;
function read() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
}
function localClock() { return wallTime(Date.now(), currentZone()); }
let {date:today} = localClock();
let selected = today;
let view = 'today';
let ingredient = 'egg';
let strengthSelection;
let bodyRange = '30';
const measurementDates = {};
let db;
function load() {
  db = read();
  db.start ||= today;
  db.days ||= {};
  db.ingredients ||= {};
  db.mealTimes ||= {};
  db.body = {unit:'lb', weights:{}, composition:{}, mobility:{}, ...db.body};
  db.supplementSettings = {...supplementDefaults, ...db.supplementSettings};
  db.reminders = {enabled:false, fitness:true, nutrition:true, pauseUntil:0, times:{}, ...db.reminders};
}
load();
const save = () => localStorage.setItem(storageKey, JSON.stringify(db));
const day = date => db.days[date] ?? {tasks:{}};
function editDay(date) {
  const result = db.days[date] ||= {tasks:{}};
  result.tasks ||= {};
  return result;
}
const settings = () => db.reminders;
function revision() {
  const reminders = settings();
  reminders.timezone = currentZone();
  reminders.revision = Math.max(Date.now(), (reminders.revision ?? 0) + 1);
}
function syncChange() {
  revision();
  save();
  void push.synchronize();
}
function gymSlot(date, entry = day(date)) {
  if (Object.hasOwn(slotTimes, entry.gymSlot)) return entry.gymSlot;
  if (entry.slot === '11:30') return 'midday';
  if (entry.slot === '19:00' && (date < today || entry.tasks?.lift?.done)) return 'evening';
  return '';
}
function schedule() {
  const reminders = settings();
  if (!reminders.revision || reminders.timezone !== currentZone()) {
    revision();
    save();
  }
  const days = {};
  const now = Date.now();
  for (const [date, entry] of Object.entries(db.days)) {
    if (!isDate(date) || date < addDays(today, -2) || date > addDays(today, 14)) continue;
    const slot = gymSlot(date, entry);
    const done = reminderIds.filter(id => entry.tasks?.[id]?.done === true);
    const snoozes = Object.fromEntries(Object.entries(entry.snoozes ?? {}).filter(([id, until]) =>
      reminderIds.includes(id) && until > now - 5 * 60000 && until <= now + 35 * 60000));
    if (slot || done.length || Object.keys(snoozes).length) days[date] = {slot, done, snoozes};
  }
  const {timezone, revision:version, enabled, fitness, nutrition, pauseUntil, times} = reminders;
  return {timezone, revision:version, enabled, fitness, nutrition,
    pauseUntil, times:Object.fromEntries(Object.entries({...db.mealTimes,...times}).filter(([id, value]) => Object.hasOwn(defaultTimes, id) && isTime(value))), days};
}
const push = notifications({getSchedule:schedule, onRender:render, disableReminders:() => {
  settings().enabled = false;
  revision();
  save();
}});

function captureMeals(date, refresh = false) {
  const entry = editDay(date);
  entry.meals ||= {};
  for (const id of meals) {
    const meal = entry.meals[id] ||= {};
    if (!meal.snapshot || refresh && !meal.snapshot.fraction) {
      if (id === 'smoothie') meal.wheyEnabled = db.supplementSettings.whey;
      meal.snapshot = snapshotMeal(id, date, meal, entry.meals.smoothie, db.ingredients);
    }
  }
}
function mealState(date, id) {
  captureMeals(date);
  return editDay(date).meals[id];
}
function updateMeal(date, id) {
  const entry = editDay(date);
  const state = entry.meals[id];
  state.snapshot = snapshotMeal(id, date, state, entry.meals.smoothie, db.ingredients);
  save();
}
function consumed(id, amount) {
  const state = mealState(selected, id);
  state.fraction = amount;
  state.snapshot.fraction = amount;
  const entry = editDay(selected);
  (entry.tasks[id] ||= {}).done = amount > 0;
  if (id === 'smoothie' && (!entry.supplements?.whey || entry.supplements.whey.automatic)) {
    const whey = state.snapshot.rows.find(row => row.key === 'whey');
    if (whey || entry.supplements?.whey) recordDose('whey', (whey?.amount ?? 0) * amount / 100, true);
  }
  if (amount && entry.snoozes) delete entry.snoozes[id];
  syncChange();
  render();
}
function week(date) {
  const elapsed = (Date.parse(date) - Date.parse(db.start)) / dateMs;
  return Math.max(1, Math.min(4, 1 + Math.floor(elapsed / 7))) || 1;
}
function supplementPlan(date) {
  const entry = day(date);
  if (date < today && entry.supplementPlan) return entry.supplementPlan;
  const slot = liftingDays[weekday(date)] ? gymSlot(date,entry) : '';
  const plan = planSupplements(db.supplementSettings,week(date),slot);
  if (plan.whey && entry.meals?.smoothie?.snapshot) {
    plan.whey = entry.meals.smoothie.snapshot.rows.find(row => row.key === 'whey')?.amount ?? 0;
  }
  return plan;
}
function captureSupplementPlan(date) {
  if (date < today) return;
  const entry = editDay(date);
  const plan = supplementPlan(date);
  if (JSON.stringify(plan) === JSON.stringify(entry.supplementPlan) && entry.supplementPlannedValues) return;
  entry.supplementPlan = plan;
  entry.supplementPlannedValues = Object.entries(plan).filter(([key]) => key !== 'whey')
    .map(([key, amount]) => supplementValues(key,amount)).filter(Boolean);
  save();
}
function recordDose(key, amount, automatic = false) {
  const entry = editDay(selected);
  const existing = entry.supplements?.[key];
  const whey = key === 'whey' ? entry.meals?.smoothie?.snapshot?.rows.find(row => row.key === 'whey') : null;
  const wheyValues = key === 'whey' ? Object.fromEntries(nutrients.map(n => [n, whey
    ? whey.values[n] === null ? null : whey.values[n] / whey.amount
    : ingredientValue('whey',n,db.ingredients)])) : undefined;
  const record = supplementRecord(key, amount, {automatic,wheyValues});
  if (selected < today && existing?.amount && existing.values && record.values) {
    record.values = Object.fromEntries(nutrients.map(n => [n, {...existing.values[n], known:existing.values[n].known * amount / existing.amount}]));
  }
  (entry.supplements ||= {})[key] = record;
  if (key === 'pre' && !entry.supplements.creatine?.done && entry.supplementDraft) delete entry.supplementDraft.creatine;
  save();
}
function timeline(date) {
  const entry = day(date);
  const slot = gymSlot(date, entry);
  const dow = weekday(date);
  const w = week(date) - 1;
  const time = {...defaultTimes, ...db.mealTimes};
  const list = [];
  function add(id, at, title, brief, steps = [], nextDay = false) { list.push({id, at, title, brief, steps, nextDay}); }
  add('wake',time.wake,'Wake up and hydrate','Water and daylight',['Drink water, get some daylight and get ready to move.']);
  if (dow || entry.tasks.cardio) add('cardio',time.cardio,'Morning cardio',`${['10','15','15–20','20'][w]} min`,[
    'Easy bike or walk at a conversational pace. Keep lower-body days easy.', 'Sunday cardio is optional.',
  ]);
  add('mobility',time.mobility,'Mobility',`${w ? 20 : 15} min`,[
    ...(w ? [] : ['Use the shorter end of each block in week 1.']), ...mobility,
  ]);
  if ((dow >= 1 && dow <= 5) || entry.tasks.work) {
    add('work',time.work,'Start work',lifts[dow] ? 'Select your gym window' : 'Workday',[
      'Get set up for work. Take easy movement breaks during the day.',
      ...(lifts[dow] ? ['Choose midday or evening above to set the gym and dinner reminders.'] : []),
    ]);
  }
  if (liftingDays[dow]) {
    const sets = ['2 sets','2 sets','2–3 sets','3 sets'][w];
    const effort = ['4','3–4','3','2–3'][w];
    add('lift',slotTimes[slot || 'evening'],lifts[dow][0],`${sets} · ${effort} RIR${slot ? '' : ' · gym time provisional'}`,[
      'Warm up for 5–7 minutes. Rest 2–3 minutes between compound sets and 60–90 seconds between isolation sets.',
      'Keep the range comfortable. Use a neutral grip where listed, and stop or substitute painful movements.',
    ]);
  } else {
    add('recovery','17:00',dow === 0 ? 'Rest' : 'Active recovery',dow === 0 ? 'Gentle mobility' : 'Easy movement',[
      'Do the scheduled mobility or take an easy walk as tolerated.',
    ]);
  }
  for (const id of meals) {
    const snapshot = entry.meals?.[id]?.snapshot;
    if (snapshot) add(id, id === 'dinner' && slot === 'evening' && lifts[dow] ? time.lateDinner : time[id],
      timeLabels[id], snapshot.name === timeLabels[id] ? 'Recipe and portions' : snapshot.name);
  }
  add('steps',time.steps,'Evening walk',`Daily movement · ${[4000,5000,6000,7000][w].toLocaleString()} steps`,[
    'Adjust steps for knee tolerance. Take movement breaks every 60–90 minutes at work.',
  ]);
  add('fuel',time.steps,'Eat and hydrate adequately','Daily habit',['Eat regular meals and hydrate throughout the day.']);
  add('sleep',time.sleep,'Wind down','Get ready for bed',['End work, set out anything you need for tomorrow and begin winding down.']);
  add('bedtime','00:30','Target bedtime','Next calendar day',['Aim for lights out at 12:30 AM. This belongs to the previous evening routine.'],true);
  return list.sort((a,b) => Number(a.nextDay) - Number(b.nextDay) || a.at.localeCompare(b.at));
}

function displayTime(time) {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2,'0')} ${hour < 12 ? 'AM' : 'PM'}`;
}
const displayDate = date => new Intl.DateTimeFormat(undefined, {
  dateStyle:'full', timeZone:'UTC',
}).format(new Date(date + 'T12:00:00Z'));

function card(item, entry, next) {
  const {id, at, title, brief, steps, nextDay} = item;
  const current = entry.tasks[id] ?? {};
  const meal = entry.meals?.[id];
  const detail = meal ? mealDetails(id, meal, entry.meals.smoothie ?? {}, selected >= today)
    : `<ul>${steps.map(step => `<li>${esc(step)}</li>`).join('')}</ul>`;
  const allowed = reminderIds.includes(id) && push.canSnooze() && settings().enabled && !current.done
    && settings()[meal ? 'nutrition' : 'fitness'] && (id !== 'work' || Boolean(liftingDays[weekday(selected)] && !gymSlot(selected)))
    && (id !== 'lift' || gymSlot(selected)) && (selected === today || selected === addDays(today,-1));
  const snoozedUntil = entry.snoozes?.[id];
  const extra = id === 'lift' ? workoutLog(entry.workout, workoutPlan(selected,week(selected)), strengthHistory(db.days,selected))
    : id === 'wake' ? weighIn(db.body,selected) : '';
  return `<article id="activity-${id}" class="${current.done ? 'done' : ''} ${id === next ? 'next' : ''}">
    <details id="details-${id}"><summary>
      <input type="checkbox" aria-label="Complete ${esc(title)}" data-complete="${id}" ${current.done ? 'checked' : ''}>
      <div><small>${displayTime(at)}${nextDay ? ' · next day' : ''}</small><strong>${esc(title)}</strong><small>${esc(brief)}</small></div>
    </summary>
    ${detail}${extra}${supplementDetails(id,entry)}
    <label>${id === 'lift' ? 'Workout notes' : 'Notes'}<textarea data-note="${id}" placeholder="${meal ? 'Meal notes' : 'Energy, substitutions or discomfort'}">${esc(current.note)}</textarea></label>
    ${allowed ? `<div class="actions"><button data-snooze="${id}" data-minutes="15">Snooze 15 min</button><button data-snooze="${id}" data-minutes="30">Snooze 30 min</button></div>
      ${snoozedUntil > Date.now() ? '<small>Reminder snoozed</small>' : ''}` : ''}
    </details></article>`;
}

function render() {
  const openIds = [...app.querySelectorAll('details[open][id]')].map(item => item.id);
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  if (view === 'settings') {
    const values = db.mealTimes;
    app.innerHTML = `<h1>Settings</h1><label>Program start <input type="date" data-program-start value="${esc(db.start)}"></label>
      ${push.html(settings(), values)}
      <article><details id="meal-times"><summary>Meal times</summary>${[...meals,'lateDinner'].map(id =>
        `<label class="field">${esc(timeLabels[id])}<input type="time" data-meal-time="${id}" value="${esc(values[id] ?? defaultTimes[id])}"></label>`).join('')}</details></article>
      ${supplementSettings(db.supplementSettings)}
      ${grocerySection(today,db,supplementPlan)}${ingredientSettings(db.ingredients,ingredient)}
      <button data-action="export">Export history and notes</button>
      <p><small>Workout, meal and measurement records stay on this device. Export a copy before clearing website data.</small></p>`;
  } else if (view === 'history') {
    const dates = Object.keys(db.days).filter(isDate).filter(date => date <= today).sort().reverse();
    app.innerHTML = '<h1>History</h1>' + strengthView(strengthHistory(db.days),strengthSelection)
      + bodyHistory(db.body,today,bodyRange,measurementDates) + (dates.length ? dates.map(date => {
      const entry = day(date);
      const count = Object.values(entry.tasks).filter(task => task?.done).length;
      return `<article><button data-date="${date}">${esc(displayDate(date))}</button><p>${count} completed</p></article>`;
    }).join('') : '<p>No history yet.</p>');
  } else {
    if (selected >= today && !day(selected).meals) { captureMeals(selected); save(); }
    captureSupplementPlan(selected);
    const entry = day(selected);
    const list = timeline(selected);
    const count = list.filter(item => entry.tasks[item.id]?.done).length;
    const slot = gymSlot(selected, entry);
    const next = selected === today ? list.find(item => !entry.tasks[item.id]?.done && (item.nextDay || item.at >= localClock().time))?.id : '';
    app.innerHTML = `<small>Program week ${week(selected)} of 4</small><h1>${selected === today ? 'Today' : 'Daily routine'}</h1>
      <p>${esc(displayDate(selected))}</p>
      <div class="row"><input aria-label="Routine date" type="date" data-date-picker value="${selected}"><button data-date="${today}">Today</button>
        ${selected === today && localClock().time < '02:00' ? `<button data-previous-bedtime>Previous evening bedtime</button>` : ''}</div>
      <p>${count} of ${list.length} complete</p><progress aria-label="Daily completion" max="${list.length}" value="${count}"></progress>
      ${liftingDays[weekday(selected)] ? `<p>Gym window</p><div class="actions">${Object.entries(slotTimes).map(([key, time]) =>
        `<button aria-pressed="${slot === key}" data-slot="${key}">${displayTime(time)}</button>`).join('')}</div>` : ''}
      ${nutritionSummary(entry)}
      ${list.map(item => card(item, entry, next)).join('')}`;
  }
  for (const id of openIds) {
    const details = document.getElementById(id);
    if (details) details.open = true;
  }
  push.status();
}

function openActivity(id, date) {
  if (!isDate(date)) return;
  view = 'today';
  selected = date;
  render();
  const detail = document.getElementById('details-' + id);
  if (detail) {
    detail.open = true;
    detail.closest('article').scrollIntoView({block:'start'});
    detail.querySelector('summary').tabIndex = -1;
    detail.querySelector('summary').focus({preventScroll:true});
  }
}

function openExercise(index) {
  const details = document.getElementById('exercise-' + index);
  if (!details) return;
  document.getElementById('details-lift').open = true;
  details.open = true;
  details.scrollIntoView({block:'start'});
}

function updateLiftCompletion(entry, done) {
  (entry.tasks.lift ||= {}).done = done;
  if (entry.workout) {
    if (done) {
      if (!entry.workout.result) finishWorkout(entry.workout,selected === today ? Date.now() : null);
    } else {
      delete entry.workout.result;
      delete entry.workout.finishedAt;
      delete entry.workout.durationMs;
    }
  }
  if (done && entry.snoozes) delete entry.snoozes.lift;
  syncChange();
  render();
}

function saveWorkout(workout, redraw = true) {
  if (workout.result) finishWorkout(workout,workout.finishedAt);
  save();
  if (redraw) render();
}

function workoutAction(data) {
  const entry = editDay(selected);
  if (data.workoutAction === 'start') {
    const plan = workoutPlan(selected,week(selected));
    const last = Object.keys(db.days).filter(date => isDate(date) && date < selected).sort().reverse()
      .map(date => db.days[date].workout).find(workout => workout?.title === plan.title);
    entry.workout ||= createWorkout(plan,strengthHistory(db.days,selected),last);
    if (selected === today && !entry.tasks.lift?.done) entry.workout.startedAt ||= Date.now();
    if (entry.tasks.lift?.done) finishWorkout(entry.workout,null);
    saveWorkout(entry.workout);
    openExercise(0);
    return;
  }
  const workout = entry.workout;
  if (!workout) return;
  const index = Number(data.block);
  const block = workout.blocks[index];
  switch (data.workoutAction) {
    case 'finish': updateLiftCompletion(entry,true); return;
    case 'reopen': updateLiftCompletion(entry,false); return;
    case 'next': {
      const next = workout.blocks.findIndex((item,i) => i > index && !item.retired && !item.skipped);
      if (next >= 0) {
        document.getElementById('exercise-' + index).open = false;
        openExercise(next);
      } else {
        const finish = document.getElementById('workout-finish');
        finish?.scrollIntoView({block:'center'});
        finish?.focus({preventScroll:true});
      }
      return;
    }
    case 'remove': block.rows.splice(Number(data.row),1); break;
    case 'copy': {
      const row = block.rows[Number(data.row)];
      const previous = block.rows.slice(0,Number(data.row)).findLast(item => row.kind === item.kind);
      if (previous) Object.assign(row,{load:previous.load,reps:previous.reps,done:false});
      break;
    }
    case 'warm': addWorkoutSet(block,'warm'); break;
    case 'work': addWorkoutSet(block,'work'); break;
  }
  saveWorkout(workout);
}

function openWeighIn(date) {
  openActivity('wake',date);
  document.querySelector('[data-weigh]')?.focus({preventScroll:true});
}
function activityLink(url = location.href) {
  const params = new URL(url).searchParams;
  const id = params.get('activity');
  const date = params.get('date');
  if (reminderIds.includes(id) && isDate(date)) openActivity(id, date);
}

function exportHistory() {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([JSON.stringify(db,null,2)], {type:'application/json'}));
  anchor.download = 'form-history.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function editGrocery() {
  const week = monday(today);
  if (db.grocery?.week !== week) db.grocery = {week,checked:{}};
  return db.grocery.checked;
}

document.addEventListener('click', async event => {
  const target = event.target.closest('button');
  if (!target) return;
  const data = target.dataset;
  if (data.workoutAction) { workoutAction(data); return; }
  if (isDate(data.workoutDate)) { openActivity('lift',data.workoutDate); return; }
  if (isDate(data.weighDate)) { openWeighIn(data.weighDate); return; }
  if (data.openWeightDate !== undefined) {
    const date = app.querySelector('[data-pick-weight-date]').value;
    if (isDate(date)) openWeighIn(date);
    return;
  }
  if (data.weighStep) {
    const field = target.form.querySelector('[data-weigh]');
    const amount = measuredNumber(field.value,2200,0.01);
    if (amount !== null) field.value = round(Math.max(0.01,amount + Number(data.weighStep) * (db.body.unit === 'kg' ? 0.1 : 0.5)),2);
    else field.focus();
    return;
  }
  if (data.removeWeight !== undefined) { delete db.body.weights[selected]; save(); render(); return; }
  if (data.editMeasurement) {
    measurementDates[data.editMeasurement] = data.recordDate;
    render();
    const form = app.querySelector(`form[data-measurement="${data.editMeasurement}"]`);
    form.scrollIntoView({block:'start'});
    return;
  }
  if (data.removeMeasurement) {
    const kind = data.removeMeasurement;
    const date = measurementDates[kind] ?? today;
    delete db.body[kind][date];
    if (kind === 'composition' && db.body.baselineDate === date) delete db.body.baselineDate;
    save(); render(); return;
  }
  if (data.view) { view = data.view; if (view === 'today') selected = today; render(); scrollTo(0,0); }
  if (isDate(data.date)) { view = 'today'; selected = data.date; render(); scrollTo(0,0); }
  if (data.previousBedtime !== undefined) openActivity('bedtime', addDays(today,-1));
  if (Object.hasOwn(slotTimes,data.slot)) {
    const entry = editDay(selected);
    entry.gymSlot = data.slot;
    entry.slot = slotTimes[data.slot];
    if (entry.snoozes) { delete entry.snoozes.lift; delete entry.snoozes.dinner; }
    syncChange();
    render();
  }
  if (data.snooze) {
    const entry = editDay(selected);
    (entry.snoozes ||= {})[data.snooze] = Date.now() + Number(data.minutes) * 60000;
    syncChange();
    render();
  }
  if (data.action === 'pair') void push.pair();
  if (data.action === 'test') void push.test();
  if (data.action === 'deregister') void push.disable();
  if (data.action === 'export') exportHistory();
  if (data.action === 'pause' || data.action === 'resume') {
    settings().pauseUntil = data.action === 'pause' ? Date.now() + dateMs : 0;
    syncChange();
    render();
  }
  if (data.action === 'reset-groceries') {
    db.grocery = {week:monday(today),checked:{}};
    save();
    render();
  }
  if (data.action === 'copy-groceries') {
    const text = groceryText(today,db,supplementPlan);
    try {
      await navigator.clipboard.writeText(text);
      document.getElementById('grocery-status').textContent = 'Grocery list copied.';
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('aria-label','Grocery list');
      document.getElementById('grocery-status')?.replaceChildren(area);
      area.select();
    }
  }
});

app.addEventListener('input', event => {
  const input = event.target;
  const data = input.dataset;
  const workout = day(selected).workout;
  if (data.setValue && workout) {
    const row = workout.blocks[Number(data.block)].rows[Number(data.row)];
    const key = data.setValue;
    const maximum = key === 'load' ? 10000 : key === 'rir' ? 20 : 1000;
    const value = measuredNumber(input.value,maximum,key === 'reps' ? 1 : 0);
    row[key] = key !== 'load' && !Number.isInteger(value) ? null : value;
    saveWorkout(workout,false);
    return;
  }
  if (workout && (data.exerciseNote !== undefined || data.skipReason !== undefined)) {
    const block = workout.blocks[Number(data.exerciseNote ?? data.skipReason)];
    block[data.exerciseNote !== undefined ? 'note' : 'skipReason'] = input.value;
    save();
    return;
  }
  if (input.dataset.note) {
    (editDay(selected).tasks[input.dataset.note] ||= {}).note = input.value;
    save();
  }
});

const quantity = (value, max = 9999) => Math.min(max, Math.max(0, Number(value) || 0));
app.addEventListener('submit', event => {
  const form = event.target;
  const data = form.dataset;
  if (data.weighForm !== undefined) {
    event.preventDefault();
    const amount = measuredNumber(form.querySelector('[data-weigh]').value,db.body.unit === 'lb' ? 2200 : 1000,0.01);
    if (amount !== null) { db.body.weights[selected] = toKg(amount,db.body.unit); save(); render(); }
    return;
  }
  if (data.measurement) {
    event.preventDefault();
    const kind = data.measurement;
    const {date,baseline,record} = readMeasurement(form,kind,db.body.unit);
    if (!isDate(date) || !(Object.keys(record.values).length || record.note || record.shoulderNote || record.thoracicNote)) return;
    db.body[kind][date] = record;
    measurementDates[kind] = date;
    if (kind === 'composition') {
      if (baseline) db.body.baselineDate = date;
      else if (db.body.baselineDate === date) delete db.body.baselineDate;
    }
    save(); render(); return;
  }
  if (data.exerciseForm !== undefined) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const workout = day(selected).workout;
    if (!workout || !Object.hasOwn(loads,values.mode) || !units.includes(values.unit)) return;
    const index = Number(data.exerciseForm);
    const next = changeExercise(workout,index,values,strengthHistory(db.days,selected));
    if (next !== index) document.getElementById('exercise-' + index).open = false;
    saveWorkout(workout); openExercise(next);
  }
});

app.addEventListener('change', event => {
  const input = event.target;
  const data = input.dataset;
  const value = input.value;
  if (data.strengthSelect !== undefined) { strengthSelection = value; render(); return; }
  if (data.bodyRange !== undefined) { bodyRange = value; render(); return; }
  if (data.bodyUnit !== undefined && units.includes(value)) {
    const field = input.form?.querySelector('[data-weigh]');
    const amount = field && measuredNumber(field.value,2200,0.01);
    const draft = amount ? fromKg(toKg(amount,db.body.unit),value) : null;
    db.body.unit = value;
    save(); render();
    if (draft !== null) app.querySelector('[data-weigh]').value = round(draft,2);
    return;
  }
  if (data.bodyReference) {
    const amount = measuredNumber(value,db.body.unit === 'lb' ? 2200 : 1000,0.01);
    if (amount === null) { if (value !== '') return; delete db.body[data.bodyReference]; }
    else db.body[data.bodyReference] = toKg(amount,db.body.unit);
    save(); render(); return;
  }
  if (input.name === 'date' && input.form?.dataset.measurement && isDate(value)) {
    const kind = input.form.dataset.measurement;
    if (db.body[kind][value]) { measurementDates[kind] = value; render(); }
    return;
  }
  const workout = day(selected).workout;
  if (data.setDone !== undefined && workout) {
    const block = workout.blocks[Number(data.block)];
    const row = block.rows[Number(data.row)];
    row.done = input.checked;
    if (input.checked && !isPerformed(row,block.exercise.mode)) {
      row.done = false;
      input.checked = false;
      const field = row.reps > 0 ? 'load' : 'reps';
      input.closest('.workout-set').querySelector(`[data-set-value="${field}"]`)?.focus();
      return;
    }
    if (row.done && selected === today && !workout.result) workout.startedAt ||= Date.now();
    saveWorkout(workout); return;
  }
  if (data.setValue && workout) {
    const block = workout.blocks[Number(data.block)];
    const row = block.rows[Number(data.row)];
    if (row.done && !isPerformed(row,block.exercise.mode)) row.done = false;
    saveWorkout(workout,false);
    const checkbox = input.closest('.workout-set').querySelector('[data-set-done]');
    checkbox.checked = row.done;
    return;
  }
  if (workout && (data.exerciseComfort !== undefined || data.exerciseSkipped !== undefined)) {
    const block = workout.blocks[Number(data.exerciseComfort ?? data.exerciseSkipped)];
    if (data.exerciseComfort !== undefined) block.comfort = value;
    else block.skipped = input.checked;
    saveWorkout(workout); return;
  }
  if (data.datePicker !== undefined && isDate(value)) { selected = value; render(); return; }
  if (data.programStart !== undefined && isDate(value)) { db.start = value; save(); render(); return; }
  if (data.complete) {
    const id = data.complete;
    if (meals.includes(id)) { consumed(id, input.checked ? 100 : 0); return; }
    const entry = editDay(selected);
    if (id === 'lift') { updateLiftCompletion(entry,input.checked); return; }
    (entry.tasks[id] ||= {}).done = input.checked;
    if (input.checked && entry.snoozes) delete entry.snoozes[id];
    if (reminderIds.includes(id)) syncChange();
    else save();
    render();
    return;
  }
  if (data.reminder) { settings()[data.reminder] = input.checked; syncChange(); return; }
  if (data.time && (!value || isTime(value))) {
    if (value) settings().times[data.time] = value;
    else delete settings().times[data.time];
    syncChange(); render(); return;
  }
  if (data.mealTime && isTime(value)) { db.mealTimes[data.mealTime] = value; syncChange(); render(); return; }
  if (Object.hasOwn(supplements,data.supplementSetting)) {
    db.supplementSettings[data.supplementSetting] = input.checked;
    if (data.supplementSetting === 'whey') {
      for (const date of Object.keys(db.days).filter(date => isDate(date) && date >= today && day(date).meals)) captureMeals(date,true);
    }
    save(); render(); return;
  }
  if (data.supplementAmount) {
    db.supplementSettings[data.supplementAmount] = data.supplementAmount === 'preAmount' ? quantity(value,1) : Math.max(2.5,quantity(value,5));
    save(); render(); return;
  }
  if (Object.hasOwn(supplements,data.dose)) {
    const entry = editDay(selected);
    const key = data.dose;
    const amount = quantity(value,supplements[key].max);
    if (entry.supplements?.[key]?.done) recordDose(key,amount);
    else (entry.supplementDraft ||= {})[key] = amount;
    save(); render(); return;
  }
  if (Object.hasOwn(supplements,data.supplement)) {
    const entry = editDay(selected);
    const key = data.supplement;
    const target = key === 'creatine' ? standaloneCreatine(entry.supplements?.pre?.amount) : entry.supplementPlan?.[key];
    const amount = input.checked ? (entry.supplementDraft?.[key] || target || 0) : 0;
    recordDose(key,quantity(amount,supplements[key].max));
    render(); return;
  }
  if (data.grocery) { editGrocery()[data.grocery] = input.checked; save(); return; }
  if (data.ingredientSelect !== undefined && Object.hasOwn(ingredients,value)) { ingredient = value; render(); return; }
  if (nutrients.includes(data.nutrient)) {
    const overrides = db.ingredients[ingredient] ||= {};
    if (value === '') delete overrides[data.nutrient];
    else overrides[data.nutrient] = quantity(value);
    for (const date of Object.keys(db.days).filter(date => isDate(date) && date >= today && day(date).meals)) captureMeals(date,true);
    save();
    render();
    return;
  }
  if (data.fraction || data.customFraction) {
    const id = data.fraction || data.customFraction;
    if (value === 'custom') document.getElementById('custom-fraction-' + id)?.focus();
    else consumed(id, quantity(value,100));
    return;
  }
  const id = data.meal || data.recipe;
  if (!id || selected < today) return;
  const state = mealState(selected,id);
  if (data.recipe && dinnerOptions.includes(value)) {
    state.recipe = value;
    state.amounts = {};
    state.options = {};
  }
  if (data.amount && Object.hasOwn(ingredients,data.amount)) {
    (state.amounts ||= {})[data.amount] = quantity(value);
    if (id === 'smoothie' && data.amount === 'banana') updateMeal(selected,'snack');
  }
  if (data.option) {
    (state.options ||= {})[data.option] = value;
    if (data.option === 'eggs' && state.amounts) delete state.amounts.egg;
    if (id === 'smoothie' && data.option === 'banana') updateMeal(selected,'snack');
  }
  if (data.custom === 'description') (state.custom ||= {}).description = value.slice(0,160);
  if (nutrients.includes(data.custom)) {
    const values = ((state.custom ||= {}).values ||= {});
    if (value === '') delete values[data.custom];
    else values[data.custom] = quantity(value);
  }
  updateMeal(selected,id);
  render();
});

function resume() {
  const date = localClock().date;
  if (date !== today) {
    if (selected === today) selected = date;
    today = date;
    render();
  }
  void push.synchronize();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
window.addEventListener('online', resume);
window.addEventListener('pageshow', resume);
window.addEventListener('popstate', () => activityLink());
window.addEventListener('storage', event => { if (event.key === storageKey) { load(); render(); } });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'FORM_ACTIVITY') activityLink(event.data.url);
  });
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).catch(() => {});
}
setInterval(() => { if (!document.hidden && localClock().date !== today) resume(); }, 60000);
render();
activityLink();
resume();

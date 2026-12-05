import {mobility} from './fitness.mjs';
import {addDays, completedReminderIds, currentZone, defaultTimes, enabledReminderIds, gymSlots, isDate, isTime, isWeekday, liftingDays, meals, monday, reminderIds, remindersFor, reminderTimeIds, reminderTimes, timeLabels, useSuggestedReminders, wallTime, weekday} from './routine.mjs';
import {snapshotMeal, ingredients, ingredientValue, dinnerOptions, nutrients} from './nutrition.mjs';
import {esc, grocerySection, groceryText, ingredientSettings, mealDetails, nutritionSummary} from './meal-view.mjs';
import {notifications} from './notifications.mjs';
import {pendingSmoothieSupplements, pendingSupplementAmount, pendingSupplements, planSupplements, supplementDefaults, supplementRecord, supplements, supplementTarget, supplementValues} from './supplements.mjs';
import {supplementDetails, supplementSettings, supplementStatus} from './supplement-view.mjs';
import {addWorkoutSet, changeExercise, finishWorkout, fromKg, isPerformed, loads, round, strengthHistory, toKg, workoutPlan} from './training.mjs';
import {clockLabel, strengthView, workoutLog} from './training-view.mjs';
import {trainingDiagnostics} from './training-diagnostics.mjs?v=1.4.0';
import {trainingFeed} from './training-feed.mjs';
import {hasNewPlan, nextTrainingBlock, planSelection, queueWorkout, restAfterSet, startTraining, substituteTrainingExercise, timedBlock} from './adaptive-training.mjs';
import {trainingOverview} from './adaptive-view.mjs';
import {compositionValue, measuredNumber, newInBodyRecords, parseInBody} from './body.mjs';
import {bodyHistory, readMeasurement, units, weighIn} from './body-view.mjs';
import {compositionSection, readComposition} from './inbody-view.mjs';
import {cardioHistory, cardioLog, cardioPlan, readCardioSession} from './cardio.mjs';
import {defaultHydrationTarget, hydrationAmount, hydrationEntry, hydrationHistory, hydrationProgress, hydrationSettings, hydrationTotals, hydrationTracker} from './hydration.mjs';

const storageKey = 'form-v1';
const app = document.getElementById('app');
const diagnostics = trainingDiagnostics(new URL(import.meta.url).searchParams.get('v') ?? 'Unversioned');
const dateMs = 86400000;
function read() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
}
function localClock() { return wallTime(Date.now(), currentZone()); }
let {date:today} = localClock();
let selected = today;
let view = 'training';
let ingredient = 'egg';
let strengthSelection;
let bodyRange = '30';
const measurementDates = {};
let compositionId, compositionDate, inBodyPreview, inBodyMessage;
let inBodyRead = 0;
let db;
function load() {
  db = read();
  const existing = Boolean(db.start || db.reminders || db.mealTimes || localStorage.getItem('form-notification-token'));
  db.start ||= today;
  db.days ||= {};
  db.ingredients ||= {};
  db.mealTimes ||= {};
  db.body = {unit:'lb', weights:{}, composition:{}, mobility:{}, ...db.body};
  db.supplementSettings = {...supplementDefaults, ...db.supplementSettings};
  db.reminders = {enabled:false, fitness:true, nutrition:true, pauseUntil:0, times:{}, simplified:!existing, ...db.reminders};
  db.reminders.activityEnabled = {inbody:true,...db.reminders.activityEnabled};
}
load();
const latestActive = Object.entries(db.days)
  .filter(([date,entry]) => isDate(date) && entry?.workout?.sessionId && !entry.workout.result)
  .sort((a,b) => (b[1].workout.startedAt ?? 0)-(a[1].workout.startedAt ?? 0))[0];
if (latestActive) selected = latestActive[0];
const save = (data = db) => localStorage.setItem(storageKey, JSON.stringify(data));
const day = date => db.days[date] ?? {tasks:{}};
const feed = trainingFeed({storage:localStorage, getToken:()=>localStorage.getItem('form-notification-token'), onChange:updateTrainingFromFeed});
let libraryRendered;
const fallbackPlan = date => workoutPlan(date,week(date));
const selectedPlan = date => planSelection(feed.current(date),fallbackPlan(date));
function overview() {
  const workout = day(selected).workout;
  const selection = selectedPlan(selected);
  return trainingOverview({date:selected,today,workout,selection,schedule:feed.schedule(),localPlan:fallbackPlan,
    changed:hasNewPlan(workout,selection)});
}
function updateTrainingFromFeed() {
  if (view !== 'training') return;
  const area = app.querySelector('[data-training-overview]');
  if (!area) return;
  const workout = day(selected).workout;
  if (workout && libraryRendered !== feed.library() &&
      !app.contains(document.activeElement?.closest('input,textarea,select'))) {
    render();
    return;
  }
  const weekOpen = area.querySelector('details')?.open;
  area.innerHTML = overview();
  if (weekOpen) area.querySelector('details').open = true;
  if (!workout) app.querySelector('[data-training-log]').innerHTML = trainingLog(null);
}
function trainingLog(workout) {
  const selection = selectedPlan(selected);
  if (!workout && selection.loading && navigator.onLine) return '<p role="status">Loading the Sheet plan…</p>';
  return workoutLog(workout,selection.plan,workout ? strengthHistory(db.days,selected) : new Map(),feed.library());
}
function refreshTraining() {
  if (!document.hidden) void feed.refresh(selected,{online:navigator.onLine}).catch(() => {});
}
function openTraining(date) {
  selected = date;
  view = 'training';
  render();
  scrollTo(0,0);
  refreshTraining();
}
function editDay(date) {
  const result = db.days[date] ||= {tasks:{}};
  result.tasks ||= {};
  return result;
}
const settings = () => db.reminders;
const hydrationTarget = () => hydrationAmount(db.hydrationTarget) ?? defaultHydrationTarget;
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
  if (typeof entry.gymSlot === 'string' && Object.hasOwn(gymSlots,entry.gymSlot)) return entry.gymSlot;
  if (entry.slot === '11:30') return 'midday';
  if (entry.slot === '19:00' && (date < today || entry.tasks?.lift?.done)) return 'evening';
  return '';
}
function schedule() {
  const reminders = settings();
  if (!reminders.revision || reminders.timezone !== currentZone() || reminders.hintScheduleDate !== today || !reminders.weeklyInBody) {
    reminders.hintScheduleDate = today;
    reminders.flexibleRoutine = true;
    reminders.weeklyInBody = true;
    revision();
    save();
  }
  const days = {};
  const now = Date.now();
  const active = enabledReminderIds(reminders);
  for (let offset = -2; offset <= 14; offset++) {
    const date = addDays(today, offset);
    const entry = day(date);
    const slot = gymSlot(date, entry);
    const done = completedReminderIds(entry.tasks,weekday(date),active.includes('fuel'));
    const snoozes = Object.fromEntries(Object.entries(entry.snoozes ?? {}).filter(([id, until]) =>
      reminderIds.includes(id) && until > now - 5 * 60000 && until <= now + 35 * 60000));
    const plan = date < today ? entry.supplementPlan : supplementPlan(date);
    const supplementHints = [...new Set(pendingSupplements({...entry, supplementPlan:plan}).map(([, def]) => def.activity))];
    if (slot || done.length || Object.keys(snoozes).length || supplementHints.length) {
      days[date] = {slot, done, snoozes,
        ...(slot === 'custom' && isTime(entry.gymTime) ? {gymTime:entry.gymTime} : {}),
        ...(supplementHints.length ? {supplementHints} : {})};
    }
  }
  const {timezone, revision:version, enabled, fitness, nutrition, pauseUntil, inbodyDay = 0} = reminders;
  return {timezone, revision:version, enabled, fitness, nutrition,
    pauseUntil, times:reminderTimes(reminders,db.mealTimes), activities:active, days, inbodyDay};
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
function setCompletion(entry, id, done) {
  const task = entry.tasks[id] ||= {};
  if (done && !task.done) task.completedAt = Date.now();
  if (!done) delete task.completedAt;
  task.done = done;
  if (done && entry.snoozes) delete entry.snoozes[id];
}
function consumed(id, amount) {
  const state = mealState(selected, id);
  if (id === 'smoothie' && !state.snapshot.fraction) state.explicitWhey = true;
  state.fraction = amount;
  state.snapshot.fraction = amount;
  const entry = editDay(selected);
  setCompletion(entry,id,amount > 0);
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
  const smoothie = entry.meals?.smoothie;
  if (plan.whey && smoothie) {
    plan.whey = smoothie.amounts?.whey ?? smoothie.snapshot?.rows.find(row => row.key === 'whey')?.amount ?? plan.whey;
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
function recordDose(entry, key, amount) {
  const existing = entry.supplements?.[key];
  const whey = key === 'whey' ? entry.meals?.smoothie?.snapshot?.rows.find(row => row.key === 'whey') : null;
  const wheyValues = key === 'whey' ? Object.fromEntries(nutrients.map(n => [n, whey
    ? whey.values[n] === null ? null : whey.values[n] / whey.amount
    : ingredientValue('whey',n,db.ingredients)])) : undefined;
  const record = supplementRecord(key, amount, {wheyValues});
  if (selected < today && existing?.amount && existing.values && record.values) {
    record.values = Object.fromEntries(nutrients.map(n => [n, {...existing.values[n], known:existing.values[n].known * amount / existing.amount}]));
  }
  (entry.supplements ||= {})[key] = record;
  if (key === 'pre' && amount !== (existing?.amount ?? 0) && !entry.supplements.creatine?.done && entry.supplementDraft) {
    delete entry.supplementDraft.creatine;
  }
}

function pendingDose(entry, key) {
  return quantity(pendingSupplementAmount(entry,key),supplements[key].max);
}

function addDrink(drink) {
  const date = selected === today ? localClock().date : selected;
  (editDay(date).hydration ||= []).push(drink);
  save();
  if (date !== selected) resume();
  else render();
}
const routineSections = [
  ['morning','Morning routine',['wake','inbody','cardio','mobility']],
  ['first-meal','First meal',['breakfast']],
  ['during-day','During the day',['work','smoothie','snack','fuel']],
  ['training','Weight training',['lift','recovery']],
  ['evening-meal','Evening meal',['dinner']],
  ['evening','Evening routine',['dessert','steps','sleep','bedtime']],
];

function activities(date, cardio) {
  const entry = day(date);
  const dow = weekday(date);
  const w = week(date) - 1;
  const items = {};
  function add(id, title, brief, steps = []) { items[id] = {id, title, brief, steps}; }
  add('wake','Wake up and hydrate','Water and daylight',['Drink water, get some daylight and get ready to move.']);
  if (dow === (settings().inbodyDay ?? 0)) add('inbody',timeLabels.inbody,'',[
    'Use the bathroom first.',
    'Measure before breakfast, exercise and showering.',
    'Maintain normal hydration the previous day.',
    'Use consistent measurement conditions.',
    'Import your InBody CSV. You can also record waist circumference and notes.',
  ]);
  add('cardio','Cardio',cardio.brief,[
    ...(cardio.optional ? ['Keep it gentle or take a rest day.'] : []),
    'Use a stationary bike, treadmill walking, an elliptical or outdoor walking.',
    'Avoid HIIT and running during initial reconditioning. Shorter sessions or splitting the minutes across the day are fine.',
  ]);
  add('mobility','Mobility',`${w ? 20 : 15} min`,[
    ...(w ? [] : ['Use the shorter end of each block in week 1.']), ...mobility,
  ]);
  if ((dow >= 1 && dow <= 5) || entry.tasks.work) {
    add('work','Start work','Workday',[
      'Get set up for work. Take easy movement breaks during the day.',
    ]);
  }
  const {plan} = selectedPlan(date);
  if (entry.workout || plan || liftingDays[dow] && !feed.current(date).known) {
    add('lift',entry.workout?.title ?? plan?.title ?? 'Weight training','View plan and log sets');
  } else {
    add('recovery',dow === 0 ? 'Rest' : 'Active recovery',dow === 0 ? 'Gentle mobility' : 'Easy movement',[
      'Do your mobility routine or take an easy walk as tolerated.',
    ]);
  }
  for (const id of meals) {
    const snapshot = entry.meals?.[id]?.snapshot;
    if (snapshot || entry.tasks[id]) add(id,timeLabels[id],
      !snapshot || id === 'smoothie' || snapshot.name === timeLabels[id] ? 'Recipe and portions' : snapshot.name);
  }
  add('steps','Walk',`Optional · ${[4000,5000,6000,7000][w].toLocaleString()} steps`,[
    'Adjust steps for knee tolerance. Take movement breaks every 60–90 minutes at work.',
  ]);
  add('fuel','Hydration','',['Eat regular meals and hydrate throughout the day.']);
  add('sleep','Wind down','Get ready for bed',['End work, set out anything you need for tomorrow and begin winding down.']);
  add('bedtime','Bedtime','End of your routine',['Log bedtime with this evening’s routine, even after midnight.']);
  return items;
}

function trainingTime(date, entry) {
  const slot = gymSlot(date,entry);
  return `<div class="training-time"><label class="field"><span>Training time</span><select data-gym-slot>
    ${Object.entries(gymSlots).map(([value,label]) => `<option value="${value}" ${value === slot ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>${slot === 'custom' ? `<label class="field"><span>Custom training time</span>
    <input type="time" data-gym-time value="${isTime(entry.gymTime) ? entry.gymTime : ''}"></label>` : ''}</div>`;
}
const displayDate = date => new Intl.DateTimeFormat(undefined, {
  dateStyle:'full', timeZone:'UTC',
}).format(new Date(date + 'T12:00:00Z'));

function card(item, entry, scheduled, cardio) {
  const {id, title, brief, steps} = item;
  const current = entry.tasks[id] ?? {};
  const meal = entry.meals?.[id];
  const detail = meals.includes(id) ? mealDetails(id, meal ?? {}, entry.meals?.smoothie ?? {}, selected >= today)
    : `<ul>${steps.map(step => `<li>${esc(step)}</li>`).join('')}</ul>`;
  if (id === 'inbody') {
    const time = reminderTimes(settings(),db.mealTimes).inbody ?? defaultTimes.inbody;
    const clock = new Date(`2000-01-01T${time}`).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    return `<article><details id="details-inbody"><summary><span><strong>${title}</strong><small>${clock} · Optional</small></span></summary>
      ${detail}<button data-open-composition>Open body composition</button></details></article>`;
  }
  const reminder = scheduled.find(item => item.id === id);
  const allowed = reminder && push.canSnooze() && !current.done
    && (selected === today || selected === addDays(today,-1) || reminder.dayOffset && selected === addDays(today,1));
  const snoozedUntil = entry.snoozes?.[id];
  const completed = current.completedAt ?? (id === 'lift' ? entry.workout?.finishedAt : null);
  const fluids = id === 'fuel' ? hydrationTotals(entry.hydration) : null;
  const status = fluids ? hydrationProgress(fluids,hydrationTarget()) : brief;
  const extra = id === 'lift' ? `<button type="button" data-training-date="${selected}">Open Training</button>`
    : id === 'wake' ? weighIn(db.body,selected)
    : id === 'cardio' ? cardioLog(entry.cardioSessions,cardio)
    : fluids ? hydrationTracker(entry.hydration,hydrationTarget(),fluids) : '';
  return `<article id="activity-${id}" class="${current.done ? 'done' : ''}">
    <details id="details-${id}"><summary>
      <input type="checkbox" aria-label="Complete ${esc(title)}" data-complete="${id}" ${current.done ? 'checked' : ''}>
      <div>${id === 'breakfast' || id === 'dinner' ? `<strong>${esc(brief)}</strong>` : `<strong>${esc(title)}</strong><small>${esc(status)}</small>`}
        ${supplementStatus(id,entry)}</div>
    </summary>
    ${supplementDetails(id,entry)}${detail}${extra}
    ${current.done && Number.isFinite(completed) ? `<p><small>Completed · <time datetime="${new Date(completed).toISOString()}">${esc(new Date(completed).toLocaleString())}</time></small></p>` : ''}
    ${id !== 'cardio' || current.note ? `<label>${id === 'lift' ? 'Workout notes' : id === 'cardio' ? 'Activity notes' : 'Notes'}<textarea data-note="${id}" placeholder="${meal ? 'Meal notes' : 'Energy, substitutions or discomfort'}">${esc(current.note)}</textarea></label>` : ''}
    ${allowed ? `<div class="actions"><button data-snooze="${id}" data-minutes="15">Snooze 15 min</button><button data-snooze="${id}" data-minutes="30">Snooze 30 min</button></div>
      ${snoozedUntil > Date.now() ? '<small>Reminder snoozed</small>' : ''}` : ''}
    </details></article>`;
}

function render() {
  const openIds = [...app.querySelectorAll('details[open][id]')].map(item => item.id);
  const collapsedSections = new Set([...app.querySelectorAll('.routine-section:not([open])')].map(item => item.id));
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  if (view === 'training') {
    libraryRendered = feed.library();
    app.innerHTML = `<h1>Training</h1>
      <div class="row"><input aria-label="Training date" type="date" data-training-picker value="${selected}">
        <button type="button" data-training-date="${today}">Today</button></div>
      <article data-training-overview>${overview()}</article>
      <article data-training-log>${trainingLog(day(selected).workout)}</article>`;
  } else if (view === 'settings') {
    app.innerHTML = `<h1>Settings</h1><label>Program start <input type="date" data-program-start value="${esc(db.start)}"></label>
      ${push.html(settings(), db.mealTimes)}
      ${diagnostics.html()}
      ${hydrationSettings(hydrationTarget())}
      ${supplementSettings(db.supplementSettings)}
      ${grocerySection(today,db,supplementPlan)}${ingredientSettings(db.ingredients,ingredient)}
      <button data-action="export">Export history and notes</button>
      <p><small>Workout, meal and measurement records stay on this device. Export a copy before clearing website data.</small></p>`;
  } else if (view === 'history') {
    const dates = Object.keys(db.days).filter(isDate).filter(date => date <= today).sort().reverse();
    app.innerHTML = '<h1>History</h1>' + strengthView(strengthHistory(db.days),strengthSelection)
      + cardioHistory(db.days,today) + hydrationHistory(db.days,today) + bodyHistory(db.body,today,bodyRange,measurementDates)
      + compositionSection(db.body,compositionDate ?? today,compositionId,inBodyPreview,inBodyMessage) + (dates.length ? dates.map(date => {
      const entry = day(date);
      const count = Object.values(entry.tasks).filter(task => task?.done).length;
      return `<article><div class="row"><button data-date="${date}">${esc(displayDate(date))}</button>
        ${entry.workout ? `<button type="button" data-workout-date="${date}" aria-label="Open workout for ${esc(displayDate(date))}">Open workout</button>` : ''}
        </div><p>${count} completed</p></article>`;
    }).join('') : '<p>No history yet.</p>');
  } else {
    if (selected >= today && meals.some(id => !day(selected).meals?.[id]?.snapshot)) { captureMeals(selected); save(); }
    captureSupplementPlan(selected);
    const entry = day(selected);
    const cardio = cardioPlan(week(selected),selected);
    const items = activities(selected,cardio);
    const required = Object.keys(items).filter(id => id !== 'steps' && id !== 'inbody' && !(id === 'cardio' && cardio.optional));
    const count = required.filter(id => entry.tasks[id]?.done).length;
    const slot = gymSlot(selected, entry);
    const enabled = enabledReminderIds(settings());
    const scheduled = settings().enabled ? remindersFor(selected,slot,reminderTimes(settings(),db.mealTimes),[],entry.gymTime,settings().inbodyDay)
      .filter(item => enabled.includes(item.id) && (!item.group || settings()[item.group])) : [];
    app.innerHTML = `<small>Program week ${week(selected)} of 4</small><h1>${selected === today ? 'Today' : 'Daily routine'}</h1>
      <p>${esc(displayDate(selected))}</p>
      <div class="row"><input aria-label="Routine date" type="date" data-date-picker value="${selected}"><button data-date="${today}">Today</button>
        ${selected === today && localClock().time < '02:00' ? `<button data-previous-bedtime>Previous evening bedtime</button>` : ''}</div>
      <p>${count} of ${required.length} complete</p><progress aria-label="Daily completion" max="${required.length}" value="${count}"></progress>
      ${nutritionSummary(entry)}
      ${routineSections.map(([key,title,ids]) => {
        const cards = ids.filter(id => items[id]).map(id => card(items[id],entry,scheduled,cardio));
        if (!cards.length) return '';
        return `<details class="routine-section" id="routine-${key}" ${collapsedSections.has('routine-' + key) ? '' : 'open'}>
          <summary><h2>${title}</h2></summary>
          ${key === 'training' && items.lift ? trainingTime(selected,entry) : ''}${cards.join('')}
        </details>`;
      }).join('')}`;
  }
  for (const id of openIds) {
    const details = document.getElementById(id);
    if (details) details.open = true;
  }
  push.status();
  if (view === 'settings') void diagnostics.refreshVersion();
}

function openActivity(id, date) {
  if (!isDate(date)) return;
  if (id === 'lift') { openTraining(date); return; }
  view = 'today';
  selected = date;
  render();
  if (id === 'review') { scrollTo(0,0); return; }
  const detail = document.getElementById(id === 'morning' ? 'routine-morning' : 'details-' + id);
  if (detail) {
    const section = detail.closest('.routine-section');
    if (section) section.open = true;
    detail.open = true;
    (detail.closest('article') ?? detail).scrollIntoView({block:'start'});
    detail.querySelector('summary').tabIndex = -1;
    detail.querySelector('summary').focus({preventScroll:true});
  } else if (id === 'inbody') {
    openComposition(date);
  }
}

function openExercise(index) {
  const details = document.getElementById('exercise-' + index);
  if (!details) return;
  const parent = document.getElementById('details-lift');
  if (parent) parent.open = true;
  details.open = true;
  details.scrollIntoView({block:'start'});
}

function updateLiftCompletion(entry, done) {
  setCompletion(entry,'lift',done);
  if (entry.workout) {
    if (done) {
      if (!entry.workout.result) finishWorkout(entry.workout,entry.workout.sessionId || selected === today ? Date.now() : null);
      delete entry.workout.restUntil;
    } else {
      delete entry.workout.result;
      delete entry.workout.finishedAt;
      delete entry.workout.durationMs;
    }
  }
  if (entry.workout) queueWorkout(db,entry.workout);
  syncChange();
  render();
}

function saveWorkout(workout, redraw = true) {
  if (workout.result) finishWorkout(workout,workout.finishedAt);
  queueWorkout(db,workout);
  save();
  if (redraw) render();
}

function workoutAction(data) {
  const entry = editDay(selected);
  if (data.workoutAction === 'start') {
    const selection = selectedPlan(selected);
    const {plan} = selection;
    if (!plan || entry.workout || (selection.loading && navigator.onLine)) return;
    const last = Object.keys(db.days).filter(date => isDate(date) && date < selected).sort().reverse()
      .map(date => db.days[date].workout).find(workout => workout?.title === plan.title &&
        workout.planSnapshot?.source !== 'sheet');
    entry.workout = startTraining(selected,selection,strengthHistory(db.days,selected),Date.now(),last);
    if (entry.tasks.lift?.done) finishWorkout(entry.workout,Date.now());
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
    case 'clear-rest': delete workout.restUntil; break;
    case 'start-activity':
      if (timedBlock(block)) block.activity.startedAt ||= Date.now();
      break;
    case 'finish-activity':
      if (timedBlock(block) && block.activity.completedAt == null) {
        const now = Date.now();
        if (block.activity.durationSeconds === null && block.activity.startedAt == null) {
          document.querySelector(`[data-activity-duration][data-block="${index}"]`)?.focus();
          return;
        }
        block.activity.durationSeconds ??= Math.max(0,Math.floor((now-block.activity.startedAt)/1000));
        block.activity.completedAt = now;
      }
      break;
    case 'undo-activity':
      if (timedBlock(block)) {
        delete block.activity.completedAt;
        delete block.activity.startedAt;
      }
      break;
    case 'next': {
      const next = nextTrainingBlock(workout,index);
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
    case 'adjust': {
      const row = block?.rows[Number(data.row)];
      const key = data.key;
      if (!row || !['load','reps'].includes(key)) return;
      const step = key === 'load' ? (block.exercise.unit === 'kg' ? 1 : 2.5) : 1;
      const current = row[key] ?? 0;
      row[key] = Math.min(key === 'load' ? 10000 : 1000,Math.max(key === 'load' ? 0 : 1,current + (data.direction === 'up' ? step : -step)));
      delete row.suggestion;
      break;
    }
    case 'copy': {
      const row = block.rows[Number(data.row)];
      const previous = block.rows.slice(0,Number(data.row)).findLast(item => row.kind === item.kind);
      if (previous) Object.assign(row,{load:previous.load,reps:previous.reps,done:false,
        suggestion:workout.sessionId ? 'Previous set' : undefined,completedAt:undefined});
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
  const composition = Object.fromEntries(Object.entries(db.body.composition).map(([id,record]) =>
    [id,{...record,values:{...record.values,fatFree:compositionValue(record,'fatFree')}}]));
  const exported = {...db,body:{...db.body,composition}};
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)], {type:'application/json'}));
  anchor.download = 'form-history.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function openComposition(date) {
  compositionDate = date;
  compositionId = undefined;
  view = 'history';
  render();
  const panel = document.getElementById('body-composition');
  panel.open = true;
  panel.closest('article').scrollIntoView({block:'start'});
  const heading = panel.querySelector('summary');
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
}

function persistComposition(composition, baselineDate = db.body.baselineDate) {
  const next = {...db, body:{...db.body, composition, baselineDate}};
  save(next);
  db = next;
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
  if (data.openComposition !== undefined) { openComposition(selected); return; }
  if (data.inbodyImport !== undefined || data.inbodyCancel !== undefined) {
    if (data.inbodyImport !== undefined && inBodyPreview) {
      const added = newInBodyRecords(db.body.composition,inBodyPreview.records);
      try {
        persistComposition({...db.body.composition,...added});
        const count = Object.keys(added).length;
        inBodyMessage = `Imported ${count} ${count === 1 ? 'measurement' : 'measurements'}.`;
      } catch {
        inBodyMessage = 'Could not save the import on this device. Free up storage and try again.';
        render();
        return;
      }
    } else inBodyMessage = '';
    inBodyRead++;
    inBodyPreview = undefined;
    render();
    return;
  }
  if (data.compositionEdit || data.compositionCancel !== undefined || data.compositionRemove !== undefined) {
    if (data.compositionRemove !== undefined) {
      const composition = {...db.body.composition};
      delete composition[compositionId];
      try { persistComposition(composition, db.body.baselineDate === compositionId ? null : db.body.baselineDate); }
      catch { app.querySelector('[data-composition-form-status]').textContent = 'Could not remove the measurement.'; return; }
    }
    compositionId = data.compositionEdit;
    render();
    const editor = document.getElementById('composition-editor');
    editor.open = Boolean(compositionId);
    if (compositionId) editor.scrollIntoView({block:'start'});
    return;
  }
  if (data.hydrationType) {
    const drink = hydrationEntry(data.hydrationType,data.hydrationMl);
    if (drink) addDrink(drink);
    return;
  }
  if (data.hydrationRemove !== undefined) {
    const entries = day(selected).hydration;
    const index = Number(data.hydrationRemove);
    if (entries?.[index]) {
      for (let i = index; i < entries.length; i++) {
        const detail = document.getElementById(`hydration-entry-${i}`);
        if (detail) detail.open = false;
      }
      entries.splice(index,1);
      save(); render();
    }
    return;
  }
  if (data.confirmSmoothie !== undefined) {
    const entry = editDay(selected);
    for (const key of pendingSmoothieSupplements(entry)) recordDose(entry,key,pendingDose(entry,key));
    if (!entry.meals?.smoothie?.snapshot?.fraction) { consumed('smoothie',100); return; }
    syncChange();
    render();
    return;
  }
  if (data.workoutAction) { workoutAction(data); return; }
  if (isDate(data.trainingDate)) { openTraining(data.trainingDate); return; }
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
    save(); render(); return;
  }
  if (data.view === 'training') { openTraining(selected); return; }
  if (data.view) { view = data.view; if (view === 'today') selected = today; render(); scrollTo(0,0); }
  if (isDate(data.date)) { view = 'today'; selected = data.date; render(); scrollTo(0,0); }
  if (data.previousBedtime !== undefined) openActivity('bedtime', addDays(today,-1));
  if (data.snooze) {
    const entry = editDay(selected);
    (entry.snoozes ||= {})[data.snooze] = Date.now() + Number(data.minutes) * 60000;
    syncChange();
    render();
  }
  if (data.action === 'pair') void push.pair();
  if (data.action === 'test') void push.test();
  if (data.action === 'deregister') void push.disable();
  if (data.action === 'run-training-diagnostics') void diagnostics.run();
  if (data.action === 'copy-training-diagnostics') void diagnostics.copy();
  if (data.action === 'force-training-update') void diagnostics.forceUpdate();
  if (data.action === 'export') exportHistory();
  if (data.action === 'suggest-reminders' || data.action === 'original-reminders') {
    if (data.action === 'suggest-reminders') db.reminders = useSuggestedReminders(settings(),db.mealTimes);
    else settings().simplified = false;
    syncChange();
    render();
    return;
  }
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
  if (Object.hasOwn(supplements,data.dose) && !day(selected).supplements?.[data.dose]?.done) {
    const entry = editDay(selected);
    const drafts = entry.supplementDraft ||= {};
    if (input.value === '') delete drafts[data.dose];
    else drafts[data.dose] = quantity(input.value,supplements[data.dose].max);
    save();
    return;
  }
  const workout = day(selected).workout;
  if (workout && data.workoutNote !== undefined) {
    workout.note = input.value;
    saveWorkout(workout,false);
    return;
  }
  if (workout && data.activityDuration !== undefined) {
    const block = workout.blocks[Number(data.block)];
    const value = measuredNumber(input.value,86400);
    block.activity.durationSeconds = Number.isInteger(value) ? value : null;
    saveWorkout(workout,false);
    return;
  }
  if (data.setValue && workout) {
    const row = workout.blocks[Number(data.block)].rows[Number(data.row)];
    const key = data.setValue;
    const maximum = key === 'load' ? 10000 : key === 'rir' ? 20 : 1000;
    const value = measuredNumber(input.value,maximum,key === 'reps' ? 1 : 0);
    row[key] = key !== 'load' && !Number.isInteger(value) ? null : value;
    delete row.suggestion;
    input.closest('.workout-set').querySelector('[data-set-suggestion]')?.remove();
    saveWorkout(workout,false);
    return;
  }
  if (workout && (data.exerciseNote !== undefined || data.skipReason !== undefined)) {
    const block = workout.blocks[Number(data.exerciseNote ?? data.skipReason)];
    block[data.exerciseNote !== undefined ? 'note' : 'skipReason'] = input.value;
    saveWorkout(workout,false);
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
  if (data.compositionForm !== undefined) {
    event.preventDefault();
    const id = compositionId ?? 'manual:' + crypto.randomUUID();
    const record = readComposition(form,db.body.unit,db.body.composition[id]);
    const status = form.querySelector('[data-composition-form-status]');
    if (!isDate(record.date) || !record.note && !Object.values(record.values).some(value => value !== null)) {
      status.textContent = 'Enter a measurement or notes.';
      return;
    }
    const baseline = form.elements.baseline.checked ? id : db.body.baselineDate === id ? null : db.body.baselineDate;
    try { persistComposition({...db.body.composition,[id]:record},baseline); }
    catch { status.textContent = 'Could not save the measurement on this device.'; return; }
    compositionId = undefined;
    document.getElementById('composition-editor').open = false;
    render();
    return;
  }
  if (data.hydrationForm !== undefined) {
    event.preventDefault();
    const {type,amount} = Object.fromEntries(new FormData(form));
    const drink = hydrationEntry(type,amount);
    if (!drink) return;
    if (data.hydrationForm === 'new') addDrink(drink);
    else {
      const entries = day(selected).hydration;
      const index = Number(data.hydrationForm);
      if (!entries?.[index]) return;
      entries[index] = drink;
      save(); render();
    }
    return;
  }
  if (data.cardioForm !== undefined) {
    event.preventDefault();
    const session = readCardioSession(Object.fromEntries(new FormData(form)));
    if (!session) return;
    const entry = editDay(selected);
    const sessions = entry.cardioSessions ||= [];
    if (data.cardioForm === 'new') {
      sessions.push(session);
      setCompletion(entry,'cardio',true);
      syncChange();
    } else {
      const index = Number(data.cardioForm);
      if (!sessions[index]) return;
      sessions[index] = session;
      save();
    }
    render();
    return;
  }
  if (data.weighForm !== undefined) {
    event.preventDefault();
    const amount = measuredNumber(form.querySelector('[data-weigh]').value,db.body.unit === 'lb' ? 2200 : 1000,0.01);
    if (amount !== null) { db.body.weights[selected] = toKg(amount,db.body.unit); save(); render(); }
    return;
  }
  if (data.measurement) {
    event.preventDefault();
    const kind = data.measurement;
    const {date,record} = readMeasurement(form);
    if (!isDate(date) || !(Object.keys(record.values).length || record.note || record.shoulderNote || record.thoracicNote)) return;
    db.body[kind][date] = record;
    measurementDates[kind] = date;
    save(); render(); return;
  }
  if (data.exerciseForm !== undefined) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const workout = day(selected).workout;
    if (!workout || !Object.hasOwn(loads,values.mode) || !units.includes(values.unit)) return;
    const index = Number(data.exerciseForm);
    const exercise = workout.blocks[index].exercise;
    if (!values.name.trim() && exercise.prescribedId && exercise.id !== exercise.prescribedId &&
        !exercise.id.startsWith('custom:')) {
      values.name = exercise.name;
      values.exerciseId = exercise.id;
    }
    const next = changeExercise(workout,index,values,strengthHistory(db.days,selected));
    if (next !== index) document.getElementById('exercise-' + index).open = false;
    saveWorkout(workout); openExercise(next);
  }
  if (data.libraryForm !== undefined) {
    event.preventDefault();
    const workout = day(selected).workout;
    const index = Number(data.libraryForm);
    const id = new FormData(form).get('exerciseId');
    const option = feed.library().find(item => item.id === id && item.active && !item.timed);
    if (!workout?.blocks[index] || !option) return;
    const next = substituteTrainingExercise(workout,index,option,strengthHistory(db.days,selected));
    if (next !== index) document.getElementById('exercise-' + index).open = false;
    saveWorkout(workout); openExercise(next);
  }
});

app.addEventListener('change', async event => {
  const input = event.target;
  const data = input.dataset;
  const value = input.value;
  if (data.inbodyFile !== undefined) {
    const file = input.files[0];
    if (!file) return;
    const request = ++inBodyRead;
    inBodyPreview = undefined;
    inBodyMessage = 'Reading CSV…';
    render();
    try {
      const preview = parseInBody(await file.text());
      if (request !== inBodyRead) return;
      inBodyPreview = preview;
      inBodyMessage = '';
    } catch (error) {
      if (request !== inBodyRead) return;
      inBodyMessage = error.message || 'Could not read the CSV.';
    }
    if (view === 'history') render();
    return;
  }
  if (data.inbodyDay !== undefined && isWeekday(Number(value))) {
    settings().inbodyDay = Number(value);
    syncChange(); render(); return;
  }
  if (data.hydrationTarget !== undefined) {
    const amount = hydrationAmount(value);
    if (amount === null) input.value = hydrationTarget();
    else { db.hydrationTarget = amount; save(); }
    return;
  }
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
    if (workout.sessionId) {
      if (row.done) row.completedAt ||= Date.now();
      else delete row.completedAt;
      if (!workout.result) restAfterSet(workout,block,row,Date.now());
    }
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
  if (data.trainingPicker !== undefined && isDate(value)) { openTraining(value); return; }
  if ((data.gymSlot !== undefined && Object.hasOwn(gymSlots,value)) || (data.gymTime !== undefined && (!value || isTime(value)))) {
    const entry = editDay(selected);
    if (data.gymSlot !== undefined) entry.gymSlot = value;
    else entry.gymTime = value;
    if (entry.snoozes) delete entry.snoozes.lift;
    syncChange();
    render();
    return;
  }
  if (data.programStart !== undefined && isDate(value)) { db.start = value; syncChange(); render(); return; }
  if (data.complete) {
    const id = data.complete;
    if (meals.includes(id)) { consumed(id, input.checked ? 100 : 0); return; }
    const entry = editDay(selected);
    if (id === 'lift') { updateLiftCompletion(entry,input.checked); return; }
    setCompletion(entry,id,input.checked);
    if (reminderIds.includes(id)) syncChange();
    else save();
    render();
    return;
  }
  if (data.reminder) { settings()[data.reminder] = input.checked; syncChange(); render(); return; }
  if (reminderIds.includes(data.reminderActivity)) {
    (settings().activityEnabled ||= {})[data.reminderActivity] = input.checked;
    syncChange(); render(); return;
  }
  if (reminderTimeIds.includes(data.time) && (!value || isTime(value))) {
    settings().times[data.time] = value || null;
    syncChange(); render(); return;
  }
  if (Object.hasOwn(supplements,data.supplementSetting)) {
    db.supplementSettings[data.supplementSetting] = input.checked;
    if (data.supplementSetting === 'whey') {
      for (const date of Object.keys(db.days).filter(date => isDate(date) && date >= today && day(date).meals)) captureMeals(date,true);
    }
    syncChange(); render(); return;
  }
  if (data.supplementAmount) {
    db.supplementSettings[data.supplementAmount] = data.supplementAmount === 'preAmount' ? quantity(value,1) : Math.max(2.5,quantity(value,5));
    syncChange(); render(); return;
  }
  if (Object.hasOwn(supplements,data.dose)) {
    const entry = day(selected);
    const key = data.dose;
    if (entry.supplements?.[key]?.done) {
      if (value === '') { input.value = entry.supplements[key].amount; return; }
      recordDose(entry,key,quantity(value,supplements[key].max));
      syncChange();
      render();
    } else input.value = pendingDose(entry,key);
    return;
  }
  if (Object.hasOwn(supplements,data.supplement)) {
    const entry = editDay(selected);
    const key = data.supplement;
    if (!input.checked && entry.supplements?.[key]?.done && supplementTarget(entry,key) > 0) {
      (entry.supplementDraft ||= {})[key] = entry.supplements[key].amount;
    }
    recordDose(entry,key,input.checked ? pendingDose(entry,key) : 0);
    syncChange();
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
  if (id === 'smoothie' && data.amount === 'whey') syncChange();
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
  refreshTraining();
  updateTrainingClocks();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
window.addEventListener('online', resume);
window.addEventListener('offline', refreshTraining);
window.addEventListener('pageshow', resume);
window.addEventListener('popstate', () => activityLink());
window.addEventListener('storage', event => {
  if (event.key === storageKey) { load(); render(); }
  if (event.key === 'form-notification-token') refreshTraining();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (view === 'settings') void diagnostics.refreshVersion();
  });
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'FORM_ACTIVITY') activityLink(event.data.url);
  });
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).catch(() => {});
}
setInterval(() => {
  if (document.hidden) return;
  if (localClock().date !== today) resume();
  else refreshTraining();
}, 60000);
function updateTrainingClocks() {
  if (document.hidden || view !== 'training') return;
  const workout = day(selected).workout;
  if (!workout) return;
  const rest = app.querySelector('[data-rest-clock]');
  if (rest) rest.textContent = clockLabel(Math.max(0,Math.ceil((workout.restUntil-Date.now())/1000)));
  for (const elapsed of app.querySelectorAll('[data-activity-clock]')) {
    const index = Number(elapsed.closest('details').id.slice('exercise-'.length));
    elapsed.textContent = clockLabel(Math.max(0,Math.floor((Date.now()-workout.blocks[index].activity.startedAt)/1000)));
  }
}
setInterval(updateTrainingClocks,1000);
render();
activityLink();
resume();

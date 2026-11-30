import assert from 'node:assert/strict';
import test from 'node:test';
import {cardioPlan, readCardioSession, weeklyCardioMinutes} from '../cardio.mjs';
import {defaultHydrationTarget, hydrationAmount, hydrationEntry, hydrationHistoryData, hydrationTotals} from '../hydration.mjs';
import {addDays, completedReminderIds, enabledReminderIds, meals, remindersFor, reminderTimes, useSuggestedReminders, wallTime} from '../routine.mjs';
import {cleanSchedule, dueReminders} from '../backend/src/schedule.js';
import {dinnerOptions, groceryList, nutritionTotals, snapshotMeal} from '../nutrition.mjs';
import {nutritionSummary} from '../meal-view.mjs';
import {supplementDetails, supplementStatus} from '../supplement-view.mjs';
import {pendingSmoothieSupplements, planSupplements, standaloneCreatine, supplementDefaults, supplementRecord, supplementTarget, supplementValues} from '../supplements.mjs';

const monday = '2026-11-30';
const now = Date.parse('2026-11-30T13:45:00Z');
const state = extra => ({
  timezone:'America/New_York', enabled:true, fitness:true, nutrition:true,
  revision:1, pauseUntil:0, times:{}, days:{}, ...extra,
});
const timesFor = (date, slot) => Object.fromEntries(remindersFor(date,slot).map(item => [item.id,item.time]));

test('cardio targets start at 30 minutes on lifting and non-lifting days, with Sunday recovery optional', () => {
  const briefs = ['30 min · RPE 3–4','30 min · RPE 4–5','30–35 min · RPE 4–5','30–40 min · RPE 4–5','30–40 min · RPE 4–5'];
  for (const [index, brief] of briefs.entries()) {
    const week = index + 1;
    const target = {minutes:30,optional:false,brief};
    assert.deepEqual(cardioPlan(week,monday),target);
    assert.deepEqual(cardioPlan(week,addDays(monday,2)),target);
    assert.deepEqual(cardioPlan(week,addDays(monday,6)),{minutes:30,optional:true,brief:'Optional · 30 min gentle recovery'});
  }
});

test('cardio logging stores actual minutes and optional fields', () => {
  assert.deepEqual(readCardioSession({type:'bike',duration:'12.5',heartRate:'108',distance:'4.2',rpe:'3.5',notes:'First half'}),
    {type:'bike',minutes:12.5,heartRate:108,distance:4.2,rpe:3.5,notes:'First half'});
  assert.deepEqual(readCardioSession({type:'treadmill',duration:'7'}),
    {type:'treadmill',minutes:7,heartRate:null,distance:null,rpe:null,notes:''});
  assert.equal(readCardioSession({type:'',duration:'30'}),null);
  assert.equal(readCardioSession({type:'elliptical',duration:'0'}),null);
});

test('weekly cardio totals add split sessions and logged Sunday recovery without inferring legacy minutes', () => {
  const days = {
    '2026-11-23':{cardioSessions:[{minutes:22}]},
    '2026-11-29':{cardioSessions:[{minutes:10}]},
    [monday]:{cardioSessions:[{minutes:12.5},{minutes:15}]},
    '2026-12-01':{tasks:{cardio:{done:true,note:'Legacy walk'}}},
    '2026-12-02':{cardioSessions:[{minutes:100}]},
  };
  assert.deepEqual(weeklyCardioMinutes(days,'2026-12-01'),[[monday,27.5],['2026-11-23',32]]);
});

test('the hydration target uses water and electrolytes, with Coke Zero counted only in total fluids', () => {
  assert.equal(defaultHydrationTarget,3000);
  const drinks = [hydrationEntry('water','350'), hydrationEntry('suerox',630), hydrationEntry('electrolyte',420), hydrationEntry('coke',355)];
  assert.deepEqual(hydrationTotals(drinks),{water:350,electrolytes:1050,coke:355,nonSoda:1400,total:1755});
  assert.equal(hydrationEntry('unknown',100),null);
  assert.equal(hydrationAmount(''),null);
  assert.equal(hydrationAmount('-100'),null);
  assert.equal(hydrationAmount('3500'),3500);
});

test('hydration history groups local dates into daily and Monday-based weekly totals', () => {
  const days = {'2026-11-29':{hydration:[{type:'coke',ml:355}]}, [monday]:{hydration:[{type:'water',ml:500}]},
    '2026-12-01':{hydration:[{type:'suerox',ml:630}]}, '2026-12-02':{hydration:[{type:'water',ml:250}]}};
  const {daily,weekly} = hydrationHistoryData(days,'2026-12-01');
  assert.deepEqual(daily.map(([date,totals]) => [date,totals.total]),[['2026-12-01',630],[monday,500],['2026-11-29',355]]);
  assert.deepEqual(weekly.map(([date,totals]) => [date,totals.nonSoda,totals.total]),[[monday,1130,1130],['2026-11-23',0,355]]);
});

test('hydration reminders are independently optional and use the existing completion flag without fluid records', () => {
  assert.ok(!enabledReminderIds({}).includes('fuel'));
  assert.ok(!enabledReminderIds({simplified:true}).includes('fuel'));
  const activities = enabledReminderIds({simplified:true,activityEnabled:{fuel:true}});
  const day = {slot:'',done:[],snoozes:{},hydration:[{type:'suerox',ml:630}]};
  const time = Date.parse('2026-11-30T20:20:00Z');
  const plan = cleanSchedule(state({activities,times:{fuel:'15:20'},days:{[monday]:day}}),time);
  assert.deepEqual(plan.days[monday],{slot:'',done:[],snoozes:{}});
  assert.equal(dueReminders(plan,time)[0].id,'fuel');
  assert.deepEqual(dueReminders({...plan,activities:[]},time),[]);
  assert.deepEqual(completedReminderIds({fuel:{done:true}},1),[]);
  plan.days[monday].done = completedReminderIds({fuel:{done:true}},1,true);
  assert.deepEqual(dueReminders(plan,time),[]);
});

test('all gym choices keep the work and dinner schedule independent', () => {
  assert.deepEqual(Object.values(timesFor(monday,'midday')).filter(time => time === '11:15'), ['11:15']);
  assert.equal(timesFor(monday,'midday').dinner,'19:30');
  assert.equal(timesFor(monday,'evening').lift,'18:45');
  for (const slot of ['', 'midday', 'evening', 'custom']) {
    const events = remindersFor(monday,slot,{dinner:'20:15'},[],'15:35');
    assert.deepEqual(events.filter(item => item.id === 'dinner').map(item => item.time),['20:15']);
    assert.equal(events.find(item => item.id === 'work').time,'10:00');
  }
  assert.equal(timesFor(monday,'evening').dinner,'19:30');
  assert.equal(timesFor(monday,'').lift,undefined);
  assert.equal(timesFor(monday,'custom').lift,undefined);
  assert.equal(timesFor(addDays(monday,2),'midday').lift,undefined);
  assert.equal(timesFor(addDays(monday,6),'').cardio,undefined);
});

test('custom training reminders default to 15 minutes earlier and support independent overrides and date rollover', () => {
  const entry = {slot:'custom',gymTime:'00:05',done:[],snoozes:{}};
  const time = Date.parse('2026-11-30T04:50:00Z');
  const plan = cleanSchedule(state({activities:['lift'],days:{[monday]:entry}}),time);
  assert.equal(plan.days[monday].gymTime,'00:05');
  assert.equal(dueReminders(plan,time)[0].key,`${monday}:lift`);
  assert.deepEqual(dueReminders(plan,time+24*60*60000),[]);
  plan.times.gymCustom = '00:10';
  assert.deepEqual(dueReminders(plan,time),[]);
  assert.equal(dueReminders(plan,time+20*60000)[0].key,`${monday}:lift`);
  assert.equal(cleanSchedule(state({days:{[monday]:{...entry,gymTime:'24:00'}}}),time),null);
});

test('adopting suggested reminders preserves opt-in, custom times, existing switches and legacy dinner overrides', () => {
  const existing = {enabled:true,fitness:false,nutrition:true, times:{breakfast:'11:40',lateDinner:'21:15',smoothie:'14:00'},
    activityEnabled:{smoothie:false}};
  const updated = useSuggestedReminders(existing,{});
  assert.deepEqual(updated.times,existing.times);
  assert.equal(updated.enabled,true);
  assert.equal(updated.fitness,false);
  assert.equal(reminderTimes(updated).breakfast,'11:40');
  assert.equal(reminderTimes(updated).dinner,'21:15');
  assert.equal(reminderTimes({...updated,times:{...updated.times,dinner:null}}).dinner,undefined);
  assert.equal(reminderTimes({}, {breakfast:'12:15',lateDinner:'20:15'}).dinner,'20:15');
  assert.equal(reminderTimes({simplified:true}).breakfast,'12:00');
  assert.ok(enabledReminderIds(updated).includes('dinner'));
  assert.ok(!enabledReminderIds(updated).includes('smoothie'));
  assert.deepEqual(enabledReminderIds({simplified:true,times:{review:'22:15'}}).sort(), ['breakfast','lift','morning','sleep']);
});

test('morning and review reminders respect independent switches and synced routine completion', () => {
  const pending = {slot:'',done:completedReminderIds({wake:{done:true},mobility:{done:true}},1),snoozes:{}};
  const morning = state({activities:['morning'],days:{[monday]:pending}});
  assert.equal(dueReminders(morning,now)[0].id,'morning');
  assert.deepEqual(dueReminders({...morning,activities:[]},now),[]);
  const all = Object.fromEntries(['wake','cardio','mobility','fuel',...meals].map(id => [id,{done:true}]));
  morning.days[monday].done = completedReminderIds(all,1);
  assert.deepEqual(dueReminders(morning,now),[]);
  const review = {...morning,activities:['review']};
  const evening = Date.parse('2026-12-01T02:00:00Z');
  assert.deepEqual(dueReminders(review,evening),[]);
  delete all.fuel;
  review.days[monday].done = completedReminderIds(all,1);
  assert.equal(dueReminders(review,evening)[0].id,'review');
  assert.ok(completedReminderIds({wake:{done:true},mobility:{done:true}},0).includes('morning'));
});

test('supplement hints stay inside existing reminders and skip evening lifting and rest activities', () => {
  const hints = ['smoothie','lift'];
  const daytime = remindersFor(monday,'midday',{smoothie:'12:20'},hints);
  assert.equal(daytime.find(item => item.id === 'smoothie').time,'12:20');
  assert.deepEqual(daytime.filter(item => item.label.includes('planned supplements')).map(item => item.id),hints);
  assert.equal(remindersFor(monday,'midday').find(item => item.id === 'lift').label,'Weight training');
  const evening = remindersFor(monday,'evening',{},hints);
  assert.equal(evening.find(item => item.id === 'lift').label,'Weight training');
  assert.deepEqual(evening.map(item => item.id),daytime.map(item => item.id));
  assert.equal(remindersFor(addDays(monday,2),'midday',{},hints).some(item => item.id === 'lift'),false);
});

test('synced activity hints appear on regular and snoozed reminders without creating new delivery keys', () => {
  const time = Date.parse('2026-11-30T18:00:00Z');
  const entry = {slot:'',done:[],snoozes:{},supplementHints:['smoothie','smoothie'],supplements:{whey:2}};
  const plan = cleanSchedule(state({days:{[monday]:entry}}),time);
  assert.deepEqual(plan.days[monday],{slot:'',done:[],snoozes:{},supplementHints:['smoothie']});
  assert.equal(cleanSchedule(state({days:{[monday]:{...entry,supplementHints:['whey']}}}),time),null);
  assert.deepEqual(dueReminders(plan,time).map(({key,label}) => [key,label]),
    [[monday + ':smoothie','Protein smoothie. Check planned supplements in FORM.']]);
  plan.days[monday].snoozes.smoothie = time + 15 * 60000;
  assert.deepEqual(dueReminders(plan,time),[]);
  assert.match(dueReminders(plan,time + 15 * 60000)[0].label,/planned supplements/);
});

test('opt-in, group toggles, pause, synced completion and bounded lookback filter reminders', () => {
  assert.deepEqual(dueReminders(state({enabled:false}),now),[]);
  assert.deepEqual(dueReminders(state({fitness:false}),now),[]);
  assert.deepEqual(dueReminders(state({pauseUntil:now+60000}),now),[]);
  assert.deepEqual(dueReminders(state({days:{[monday]:{slot:'',done:['wake'],snoozes:{}}}}),now),[]);
  assert.deepEqual(dueReminders(state(),now + 20*60000),[]);
  assert.equal(dueReminders(state(),now)[0].key,monday + ':wake');
});

test('snooze suppresses the original minute and uses a separate dated delivery key', () => {
  const plan = state({days:{[monday]:{slot:'',done:[],snoozes:{wake:now+15*60000}}}});
  assert.deepEqual(dueReminders(plan,now),[]);
  assert.equal(dueReminders(plan,now+15*60000).find(item => item.id === 'wake').key,
    monday + ':wake:snooze:' + (now+15*60000));
});

test('local timezone and DST handle skipped and repeated minutes', () => {
  const fall = state({times:{wake:'01:30'}});
  const first = Date.parse('2026-11-01T05:30:00Z');
  const second = Date.parse('2026-11-01T06:30:00Z');
  assert.deepEqual(wallTime(first,fall.timezone), {date:'2026-11-01',time:'01:30'});
  assert.equal(dueReminders(fall,first)[0].key,dueReminders(fall,second)[0].key);
  const spring = state({times:{wake:'02:30'}});
  assert.equal(dueReminders(spring,Date.parse('2026-03-08T07:00:00Z')).some(item => item.id === 'wake'),false);
  assert.equal(wallTime(now,'America/Santo_Domingo').time,'09:45');
});

test('sync accepts only known scheduling fields and never saves notes or recipes', () => {
  const valid = cleanSchedule(state({notes:'private',days:{[monday]:{slot:'evening',done:['dinner'],snoozes:{},notes:'private'}}}),now);
  assert.equal(valid.notes,undefined);
  assert.deepEqual(valid.days[monday],{slot:'evening',done:['dinner'],snoozes:{}});
  assert.equal(cleanSchedule(state({timezone:'Invalid/Zone'}),now),null);
  assert.equal(cleanSchedule(state({times:{breakfast:'24:00'}}),now),null);
});

test('every dinner is selectable and unavailable sausage nutrition is incomplete', () => {
  for (const recipe of dinnerOptions) assert.equal(snapshotMeal('dinner',monday,{recipe}).recipe,recipe);
  const sausage = snapshotMeal('dinner',monday,{recipe:'bravo'});
  assert.equal(sausage.rows.find(row => row.key === 'sausage').values.kcal,null);
  assert.equal(sausage.totals.kcal.complete,false);
  assert.ok(sausage.totals.kcal.known > 0);
});

test('meal alternatives, partial consumption and grocery snapshots remain consistent', () => {
  const whole = snapshotMeal('breakfast',monday);
  const whites = snapshotMeal('breakfast',monday,{fraction:25,options:{eggs:'whites',salsa:'queso'}});
  assert.notEqual(whole.totals.kcal.known,whites.totals.kcal.known);
  assert.equal(whites.rows.find(row => row.key === 'egg').amount,3);
  assert.equal(nutritionTotals([whites],true).kcal.known, whites.totals.kcal.known / 4);
  const choices = {options:{banana:'snack'},amounts:{banana:2}};
  const shake = snapshotMeal('smoothie',monday,choices);
  const snack = snapshotMeal('snack',monday,{options:{snack:'both'}},choices);
  assert.equal(shake.rows.some(row => row.key === 'banana'),false);
  assert.equal(snack.rows.filter(row => row.key === 'banana').length,1);
  assert.equal(snack.rows.find(row => row.key === 'banana').amount,2);
  const historical = {[monday]:{meals:{breakfast:{snapshot:whites},smoothie:{snapshot:shake},snack:{snapshot:snack}}}};
  assert.equal(groceryList(monday,historical,{egg:{kcal:10}}).rows.find(row => row.key === 'egg').amount,33);
  assert.equal(historical[monday].meals.breakfast.snapshot.totals.kcal.known,whites.totals.kcal.known);
  assert.equal(meals.length,5);
});

test('supplement eligibility, actual creatine, caffeine and optional intake are independent', () => {
  const choices = {...supplementDefaults,pre:true,psyllium:true};
  assert.equal(planSupplements(supplementDefaults,3,'midday').pre,undefined);
  assert.equal(planSupplements(choices,2,'midday').pre,undefined);
  assert.equal(planSupplements(choices,3,'evening').pre,undefined);
  assert.equal(planSupplements(choices,3,'').pre,undefined);
  assert.equal(planSupplements(choices,3,'midday').pre,0.5);
  assert.equal(planSupplements(choices,3,'').creatine,5);
  assert.deepEqual([0,.5,1].map(standaloneCreatine),[5,3.75,2.5]);
  const pre = supplementRecord('pre',0.5);
  const alreadyRecorded = supplementRecord('creatine',5);
  assert.equal(pre.caffeineMg,100);
  assert.equal(pre.creatineG,1.25);
  assert.equal(standaloneCreatine(pre.amount),3.75);
  assert.equal(alreadyRecorded.amount,5);
  assert.equal(supplementValues('psyllium',2.5).fiber.known,2);
  assert.equal(supplementValues('omega',1).fat.known,1.17);
});

test('verified whey values are counted once, including partial or separately logged doses', () => {
  const planned = snapshotMeal('smoothie',monday,{fraction:50});
  const whey = planned.rows.find(row => row.key === 'whey');
  assert.deepEqual(whey.values,{kcal:240,protein:48,carbs:8,fat:3,fiber:null});
  assert.equal(snapshotMeal('smoothie',monday,{wheyEnabled:false}).rows.some(row => row.key === 'whey'),false);
  assert.equal(nutritionTotals([planned],true,[supplementRecord('whey',1).values],true).kcal.known,planned.totals.kcal.known/2);
  assert.equal(nutritionTotals([planned],true,[supplementRecord('whey',2).values],true).protein.known,
    planned.withoutWhey.protein.known/2 + 48);
});

test('explicit whey tracking uses confirmed doses while older smoothie totals still work', () => {
  const snapshot = snapshotMeal('smoothie',monday,{fraction:50});
  const day = {meals:{smoothie:{snapshot}},tasks:{}};
  const consumedText = entry => nutritionSummary(entry).match(/<small>([\d.]+) kcal consumed/)[1];
  assert.equal(Number(consumedText(day)), Math.round(snapshot.totals.kcal.known * 5) / 10);
  day.meals.smoothie.explicitWhey = true;
  const smoothieCalories = snapshot.withoutWhey.kcal.known / 2;
  assert.equal(Number(consumedText(day)), Math.round(smoothieCalories * 10) / 10);
  day.supplements = {whey:supplementRecord('whey',1.5)};
  assert.equal(Number(consumedText(day)), Math.round((smoothieCalories + 180) * 10) / 10);
});

test('activity cards show only enabled planned doses as pending and preserve previously recorded amounts', () => {
  const entry = {supplementPlan:{whey:2,creatine:5}, supplements:{pre:supplementRecord('pre',0.5)}};
  assert.match(supplementStatus('smoothie',entry), /Whey, Creatine pending/);
  assert.match(supplementDetails('smoothie',entry), /2 scoops \(62 g\)/);
  assert.equal(supplementStatus('lift',entry),'');
  assert.equal(supplementDetails('dinner',entry),'');
  assert.equal(supplementTarget(entry,'creatine'),3.75);
  assert.deepEqual(pendingSmoothieSupplements(entry),['whey','creatine']);
  entry.supplements.creatine = supplementRecord('creatine',5);
  assert.deepEqual(pendingSmoothieSupplements(entry),['whey']);
  assert.match(supplementDetails('smoothie',entry), /data-dose="creatine" value="5"/);
  assert.match(supplementDetails('smoothie',entry), /6.25 g total/);
});

test('smoothie confirmation uses the recorded fraction for the suggested whey dose', () => {
  const entry = {supplementPlan:{whey:2,creatine:5}, meals:{smoothie:{snapshot:{fraction:50}}}};
  assert.match(supplementDetails('smoothie',entry), /data-dose="whey" value="1"/);
  assert.match(supplementDetails('smoothie',entry), /Confirm remaining smoothie doses/);
  entry.supplementDraft = {whey:0.75};
  assert.match(supplementDetails('smoothie',entry), /data-dose="whey" value="0.75"/);
  assert.match(supplementDetails('smoothie',entry), /data-dose="creatine" value="5"/);
});

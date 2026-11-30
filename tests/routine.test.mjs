import assert from 'node:assert/strict';
import test from 'node:test';
import {addDays, meals, remindersFor, wallTime} from '../routine.mjs';
import {cleanSchedule, dueReminders} from '../backend/src/schedule.js';
import {dinnerOptions, groceryList, nutritionTotals, snapshotMeal} from '../nutrition.mjs';
import {planSupplements, standaloneCreatine, supplementDefaults, supplementRecord, supplementValues} from '../supplements.mjs';

const monday = '2026-11-30';
const now = Date.parse('2026-11-30T13:45:00Z');
const state = extra => ({
  timezone:'America/New_York', enabled:true, fitness:true, nutrition:true,
  revision:1, pauseUntil:0, times:{}, days:{}, ...extra,
});
const timesFor = (date, slot) => Object.fromEntries(remindersFor(date,slot).map(item => [item.id,item.time]));

test('weekday schedule contains only one gym and dinner and honors the selected window', () => {
  assert.deepEqual(Object.values(timesFor(monday,'midday')).filter(time => time === '11:15'), ['11:15']);
  assert.equal(timesFor(monday,'midday').dinner,'19:30');
  assert.equal(timesFor(monday,'evening').lift,'18:45');
  assert.equal(timesFor(monday,'evening').dinner,'20:30');
  assert.equal(timesFor(monday,'').work,'10:00');
  assert.equal(timesFor(addDays(monday,2),'midday').lift,undefined);
  assert.equal(timesFor(addDays(monday,6),'').cardio,undefined);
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

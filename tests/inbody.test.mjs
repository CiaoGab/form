import assert from 'node:assert/strict';
import test from 'node:test';
import {compositionHistory, compositionValue, measurementBaseline, newInBodyRecords, parseInBody} from '../body.mjs';
import {cleanSchedule, dueReminders} from '../backend/src/schedule.js';
import {fromKg} from '../training.mjs';

const header = 'date,Measurement device.,Weight(lb),Skeletal Muscle Mass(lb),Soft Lean Mass(lb),Body Fat Mass(lb),BMI(kg/m²),Percent Body Fat(%),Basal Metabolic Rate(kcal),InBody Score,Waist Hip Ratio,Visceral Fat Level(Level),Upper-Lower,Upper,Lower,Leg Muscle Level(Level)';
const row = (date, device = '"Test, ""Device"""') => `${date},${device},160,65,-,40,22,25,1500,77,0.8,5,Balanced,-,Balanced,8`;
const csv = (...rows) => '\uFEFF' + [header,...rows].join('\r\n');

test('InBody CSV preserves timestamp, device, text, and nulls while converting pound values', () => {
  const result = parseInBody(csv(row('20261129090742'),row('20261129091900','-'),row('20260230090000'),row('20261129190000').replace(',65,',',invalid,')));
  assert.deepEqual(result.rejected,[4,5]);
  const [first,second] = result.records;
  assert.equal(first.date,'2026-11-29');
  assert.equal(first.time,'09:07:42');
  assert.equal(first.device,'Test, "Device"');
  assert.equal(first.source.timestamp,'20261129090742');
  assert.equal(second.device,null);
  assert.equal(first.values.softLeanMass,null);
  assert.equal(first.values.upper,null);
  assert.equal(first.values.lower,'Balanced');
  assert.equal(first.values.bmr,1500);
  assert.ok(Math.abs(fromKg(compositionValue(first,'fatFree'),'lb') - 120) < 1e-8);
  assert.equal(compositionValue({values:{weight:first.values.weight}},'fatFree'),null);
  assert.throws(() => parseInBody('date,Weight\n20261129,159'), /InBody/);
});

test('deduplication retains distinct times and devices and recognizes corrected imports', () => {
  const {records} = parseInBody(csv(row('20261129090742'),row('20261129090742'),row('20261129090742','Device B'),row('20261129091900')));
  const saved = newInBodyRecords({},records);
  assert.equal(Object.keys(saved).length,3);
  const first = Object.values(saved)[0];
  Object.assign(first,{date:'2026-11-28',device:'Corrected device',note:'Synthetic note'});
  assert.deepEqual(newInBodyRecords(saved,records),{});
  const legacy = {'2026-11-15':{values:{bmi:20}}};
  assert.equal(measurementBaseline({...saved,...legacy}),'2026-11-15');
  assert.deepEqual(compositionHistory({...saved,...legacy}).map(item => item.date),
    ['2026-11-15','2026-11-28','2026-11-29','2026-11-29']);
});

test('weekly check-in uses local time, follows custom schedule, and only stores reminder settings', () => {
  const state = {timezone:'America/New_York',revision:3,enabled:true,fitness:false,nutrition:false,
    pauseUntil:0,times:{},activities:['inbody'],days:{}};
  const sunday = Date.parse('2026-11-29T14:00:00Z');
  assert.deepEqual(dueReminders(cleanSchedule(state,sunday),sunday).map(item => item.key),['2026-11-29:inbody']);
  assert.deepEqual(dueReminders(cleanSchedule({...state,activities:[]},sunday),sunday),[]);
  const custom = Date.parse('2026-12-01T13:30:00Z');
  const cleaned = cleanSchedule({...state,inbodyDay:2,times:{inbody:'08:30'},body:{composition:{weight:123}},
    days:{'2026-12-01':{slot:'',done:['inbody'],snoozes:{},notes:'synthetic private notes'}}},custom);
  assert.equal(cleaned.inbodyDay,2);
  assert.equal(cleaned.body,undefined);
  assert.deepEqual(cleaned.days['2026-12-01'],{slot:'',done:[],snoozes:{}});
  assert.deepEqual(dueReminders(cleaned,custom).map(item => item.key),['2026-12-01:inbody']);
  assert.deepEqual(dueReminders(cleaned,sunday),[]);
  assert.equal(cleanSchedule({...state,inbodyDay:7},sunday),null);
});

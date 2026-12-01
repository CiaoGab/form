import {addDays, isDate} from './routine.mjs';
import {toKg} from './training.mjs';

export const compositionFields = {
  weight:['Body weight','mass'], muscle:['Skeletal muscle mass','mass'], fatMass:['Body fat mass','mass'],
  fatPct:['Body fat percentage','%',100], bmi:['BMI',''], inbody:['InBody score',''],
  bmr:['Estimated BMR','kcal',10000], waist:['Waist circumference','cm',500],
};
const inbodyColumns = {
  'Weight(lb)':'weight', 'Skeletal Muscle Mass(lb)':'muscle', 'Soft Lean Mass(lb)':'softLeanMass',
  'Body Fat Mass(lb)':'fatMass', 'BMI(kg/m²)':'bmi', 'Percent Body Fat(%)':'fatPct',
  'Basal Metabolic Rate(kcal)':'bmr', 'InBody Score':'inbody', 'Waist Hip Ratio':'waistHipRatio',
  'Visceral Fat Level(Level)':'visceralFatLevel', 'Upper-Lower':'upperLower', 'Upper':'upper',
  'Lower':'lower', 'Leg Muscle Level(Level)':'legMuscleLevel',
};
const massKeys = ['weight','muscle','softLeanMass','fatMass'];
const balanceKeys = ['upperLower','upper','lower'];
export const mobilityFields = {
  ankleLeft:['Left ankle knee-to-wall','cm',100], ankleRight:['Right ankle knee-to-wall','cm',100],
  hipLeft:['Left hip internal rotation','°',180], hipRight:['Right hip internal rotation','°',180],
  shoulder:['Shoulder flexion','°',360], thoracic:['Thoracic rotation','°',360],
};
export function measuredNumber(raw, max = 1000, min = 0) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}
export function weightHistory(weights, through, range = 'all') {
  const from = range === 'all' ? null : addDays(through,1 - Number(range));
  return Object.keys(weights).filter(date => isDate(date) && date <= through && (!from || date >= from)
    && Number.isFinite(weights[date]) && weights[date] > 0)
    .sort().map(date => ({date,value:weights[date]}));
}
export function rollingWeight(entries, through) {
  const from = addDays(through,-6);
  const sample = entries.filter(({date}) => date >= from && date <= through);
  return {count:sample.length, average:sample.length >= 2 ? sample.reduce((sum,entry) => sum + entry.value,0) / sample.length : null};
}
export function measurementBaseline(records, selected) {
  return selected && records[selected] ? selected : compositionHistory(records).find(({record}) =>
    !record.provisional && Object.values(record.values).some(Number.isFinite))?.id;
}

export function compositionHistory(records) {
  return Object.entries(records).map(([id, record]) => ({id,record,date:record.date ?? id,time:record.time ?? ''}))
    .filter(({date}) => isDate(date))
    .sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

export function compositionValue(record, key) {
  const {weight, fatMass} = record?.values ?? {};
  if (key === 'fatFree') return Number.isFinite(weight) && Number.isFinite(fatMass) ? weight - fatMass : null;
  return record?.values[key] ?? null;
}

function csvRows(text) {
  const rows = [];
  let row = [], end = 0;
  const cells = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/gy;
  text = text.replace(/^\uFEFF/, '');
  while (end < text.length) {
    const match = cells.exec(text);
    if (!match) throw new Error('The CSV contains an invalid quoted field.');
    const [,quoted,plain,separator] = match;
    row.push(quoted === undefined ? plain : quoted.replace(/""/g,'"'));
    if (separator !== ',') { rows.push(row); row = []; }
    end = cells.lastIndex;
  }
  if (row.length) rows.push([...row,'']);
  return rows;
}

export function parseInBody(text) {
  const [header = [], ...rows] = csvRows(text);
  const columns = new Map(header.map((name,index) => [name.trim(),index]));
  if (!['date','Measurement device.',...Object.keys(inbodyColumns)].every(name => columns.has(name))) {
    throw new Error('Choose a CSV export from the InBody app with the expected measurement columns.');
  }
  const records = [];
  const rejected = [];
  rows.forEach((row,index) => {
    if (row.every(value => !value.trim())) return;
    const get = name => row[columns.get(name)]?.trim();
    const timestamp = get('date') ?? '';
    const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(timestamp);
    const date = parts ? parts.slice(1,4).join('-') : '';
    const time = parts ? parts.slice(4).join(':') : '';
    if (!isDate(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)) {
      rejected.push(index + 2);
      return;
    }
    const deviceName = get('Measurement device.');
    const device = !deviceName || /^[-–—]+$/.test(deviceName) ? null : deviceName;
    const values = {};
    let invalid = false;
    for (const [column,key] of Object.entries(inbodyColumns)) {
      const raw = get(column);
      if (!raw || /^[-–—]+$/.test(raw)) { values[key] = null; continue; }
      if (balanceKeys.includes(key)) { values[key] = raw; continue; }
      const value = Number(raw);
      if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(value)) invalid = true;
      values[key] = massKeys.includes(key) ? toKg(value,'lb') : value;
    }
    if (invalid || row.length !== header.length) { rejected.push(index + 2); return; }
    records.push({date,time,device,values,source:{timestamp,device}});
  });
  return {records,rejected};
}

export function newInBodyRecords(existing, records) {
  const added = {};
  for (const record of records) {
    const {timestamp,device} = record.source;
    const id = 'inbody:' + JSON.stringify([timestamp,device?.toLowerCase() ?? '']);
    if (!Object.hasOwn(existing,id) && !Object.hasOwn(added,id)) added[id] = record;
  }
  return added;
}

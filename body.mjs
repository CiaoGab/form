import {addDays, isDate} from './routine.mjs';

export const compositionFields = {
  weight:['Body weight','mass'], muscle:['Skeletal muscle mass','mass'], fatMass:['Body fat mass','mass'],
  fatPct:['Body fat','%',100], bmi:['BMI',''], inbody:['InBody score',''], waist:['Waist circumference','cm',500],
};
export const mobilityFields = {
  ankleLeft:['Left ankle knee-to-wall','cm',100], ankleRight:['Right ankle knee-to-wall','cm',100],
  hipLeft:['Left hip internal rotation','°',180], hipRight:['Right hip internal rotation','°',180],
  shoulder:['Shoulder flexion','°',360], thoracic:['Thoracic rotation','°',360],
};
export function measuredNumber(raw, max = 1000, min = 0) {
  if (raw === '' || raw === null || raw === undefined) return null;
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
  return selected && records[selected] ? selected : Object.keys(records).filter(isDate).sort().find(date =>
    !records[date].provisional && Object.keys(records[date].values).length);
}

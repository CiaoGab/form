export const meals = ['breakfast', 'smoothie', 'snack', 'dinner', 'dessert'];
export const liftingDays = { 1: 'Upper A', 2: 'Lower A', 4: 'Upper B', 5: 'Lower B' };
export const slotTimes = { midday: '11:30', evening: '19:00' };
export const defaultTimes = {
  wake: '08:45', cardio: '09:00', mobility: '09:20', breakfast: '09:40',
  work: '10:00', gymMidday: '11:15', smoothie: '13:00', snack: '16:30',
  gymEvening: '18:45', dinner: '19:30', lateDinner: '20:30',
  steps: '21:00', dessert: '22:00', sleep: '23:45',
};
export const timeLabels = {
  wake: 'Wake up and hydrate', cardio: 'Cardio', mobility: 'Mobility',
  breakfast: 'Breakfast', work: 'Select gym window', gymMidday: 'Midday gym',
  smoothie: 'Protein smoothie and creatine', snack: 'Afternoon snack',
  gymEvening: 'Evening gym', dinner: 'Dinner', lateDinner: 'Dinner after evening lifting',
  steps: 'Evening walk', dessert: 'Yogurt dessert', sleep: 'Wind down',
};
export const reminderIds = ['wake', 'cardio', 'mobility', 'work', 'lift', 'steps', 'sleep', ...meals];
export const isTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export const addDays = (date, offset) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
export const monday = date => addDays(date, -((weekday(date) + 6) % 7));
export const currentZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
let formatter;
let formatterZone;
export function wallTime(timestamp, timeZone) {
  const values = {};
  if (!formatter || formatterZone !== timeZone) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    formatterZone = timeZone;
  }
  for (const {type, value} of formatter.formatToParts(timestamp)) values[type] = value;
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

export function remindersFor(date, slot, times = {}) {
  const at = {...defaultTimes, ...times};
  const dow = weekday(date);
  const lifting = Boolean(liftingDays[dow]);
  const evening = lifting && slot === 'evening';
  const reminders = [
    ['wake', at.wake, timeLabels.wake], ['mobility', at.mobility, timeLabels.mobility],
    ['breakfast', at.breakfast, timeLabels.breakfast], ['smoothie', at.smoothie, timeLabels.smoothie],
    ['snack', at.snack, timeLabels.snack], ['dinner', evening ? at.lateDinner : at.dinner, timeLabels.dinner],
    ['steps', at.steps, timeLabels.steps], ['dessert', at.dessert, timeLabels.dessert],
    ['sleep', at.sleep, timeLabels.sleep],
  ];
  if (dow) reminders.push(['cardio', at.cardio, timeLabels.cardio]);
  if (lifting) {
    if (!slot) reminders.push(['work', at.work, timeLabels.work]);
    if (slot) reminders.push(['lift', evening ? at.gymEvening : at.gymMidday, 'Weight training']);
  }
  return reminders.map(([id, time, label]) => ({id, time, label, group: meals.includes(id) ? 'nutrition' : 'fitness'}));
}

export const meals = ['breakfast', 'smoothie', 'snack', 'dinner', 'dessert'];
export const liftingDays = { 1: 'Upper A', 2: 'Lower A', 4: 'Upper B', 5: 'Lower B' };
export const slotTimes = { midday: '11:30', evening: '19:00' };
export const gymSlots = {'':'Unspecified', midday:'Midday', evening:'Evening', custom:'Custom'};
export const defaultTimes = {
  wake: '08:45', cardio: '09:00', mobility: '09:20', breakfast: '09:40',
  work: '10:00', gymMidday: '11:15', smoothie: '13:00', snack: '16:30',
  gymEvening: '18:45', dinner: '19:30', lateDinner: '20:30',
  steps: '21:00', dessert: '22:00', sleep: '23:45', morning:'08:45', review:'21:00', fuel:'15:00', inbody:'09:00',
};
export const timeLabels = {
  wake: 'Wake up and hydrate', cardio: 'Cardio', mobility: 'Mobility',
  breakfast: 'First meal', work: 'Start work', gymMidday: 'Midday workout reminder',
  smoothie: 'Protein smoothie', snack: 'Afternoon snack',
  gymEvening: 'Evening workout reminder', gymCustom: 'Custom workout reminder', dinner: 'Evening meal',
  steps: 'Evening walk', dessert: 'Yogurt dessert', sleep: 'Wind down', morning:'Morning routine',
  review:'Review meals and habits', lift:'Weight training', fuel:'Hydration', inbody:'Weekly InBody check-in',
};
export const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export const isWeekday = value => Number.isInteger(value) && value >= 0 && value < weekdays.length;
export const legacyReminderIds = ['wake', 'cardio', 'mobility', 'work', 'lift', 'steps', 'sleep', ...meals];
export const reminderIds = [...legacyReminderIds, 'morning', 'review', 'fuel', 'inbody'];
export const suggestedReminderIds = ['morning', 'breakfast', 'lift', 'review', 'sleep'];
export const supplementReminderIds = ['breakfast', 'smoothie', 'snack', 'dinner', 'sleep', 'lift'];
export const reminderTimeIds = [...Object.keys(defaultTimes), 'gymCustom'];
export const isTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export const addDays = (date, offset) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
export const monday = date => addDays(date, -((weekday(date) + 6) % 7));
export const currentZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function reminderTimes(settings, mealTimes = {}) {
  const times = {...mealTimes, ...settings.times};
  if (!Object.hasOwn(settings.times ?? {},'dinner')) {
    times.dinner = settings.times?.lateDinner ?? mealTimes.dinner ?? mealTimes.lateDinner;
  }
  if (settings.simplified) times.breakfast ??= '12:00';
  return Object.fromEntries(Object.entries(times).filter(([id, value]) => reminderTimeIds.includes(id) && isTime(value)));
}

export function enabledReminderIds(settings) {
  return reminderIds.filter(id => settings.activityEnabled?.[id] ?? (settings.simplified
    ? suggestedReminderIds.includes(id) && id !== 'review'
    : legacyReminderIds.includes(id)));
}

export function useSuggestedReminders(settings, mealTimes) {
  const customized = reminderTimes({...settings,simplified:false},mealTimes);
  const activityEnabled = {...settings.activityEnabled};
  for (const id of enabledReminderIds(settings)) {
    if (isTime(customized[id])) activityEnabled[id] ??= true;
  }
  return {...settings, simplified:true, activityEnabled};
}

export function completedReminderIds(tasks, dow, hydrationReminder = false) {
  const done = legacyReminderIds.filter(id => tasks?.[id]?.done === true);
  if (hydrationReminder && tasks?.fuel?.done === true) done.push('fuel');
  const morning = ['wake', ...(dow ? ['cardio'] : []), 'mobility'];
  if (morning.every(id => done.includes(id))) done.push('morning');
  if ([...meals, 'wake', 'mobility', ...(dow ? ['cardio'] : [])].every(id => done.includes(id)) && tasks?.fuel?.done) done.push('review');
  return done;
}

function minutesBefore(time, offset) {
  const [hour, minute] = time.split(':').map(Number);
  const minutes = hour * 60 + minute - offset;
  const clock = (minutes + 1440) % 1440;
  return {time:[Math.floor(clock / 60), clock % 60].map(part => String(part).padStart(2,'0')).join(':'),
    dayOffset:minutes < 0 ? -1 : 0};
}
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

export function remindersFor(date, slot, times = {}, supplementHints = [], customTime, inbodyDay = 0) {
  const at = {...defaultTimes, ...times};
  const dow = weekday(date);
  const lifting = Boolean(liftingDays[dow]);
  const reminders = [
    ['wake', at.wake, timeLabels.wake], ['mobility', at.mobility, timeLabels.mobility],
    ['breakfast', at.breakfast, timeLabels.breakfast], ['smoothie', at.smoothie, timeLabels.smoothie],
    ['snack', at.snack, timeLabels.snack], ['dinner', times.dinner ?? times.lateDinner ?? at.dinner, timeLabels.dinner],
    ['steps', at.steps, timeLabels.steps], ['dessert', at.dessert, timeLabels.dessert],
    ['sleep', at.sleep, timeLabels.sleep], ['morning', at.morning, timeLabels.morning], ['review', at.review, timeLabels.review],
    ['fuel', at.fuel, timeLabels.fuel],
  ];
  if (dow === inbodyDay) reminders.push(['inbody', at.inbody, 'InBody check-in before breakfast and exercise']);
  if (dow) reminders.push(['cardio', at.cardio, timeLabels.cardio]);
  if (dow >= 1 && dow <= 5) reminders.push(['work', at.work, timeLabels.work]);
  if (lifting) {
    if (slot === 'midday' || slot === 'evening') {
      reminders.push(['lift', slot === 'midday' ? at.gymMidday : at.gymEvening, timeLabels.lift]);
    }
    if (slot === 'custom' && isTime(customTime)) {
      const custom = at.gymCustom ? {time:at.gymCustom, dayOffset:0} : minutesBefore(customTime,15);
      reminders.push(['lift', custom.time, timeLabels.lift, custom.dayOffset]);
    }
  }
  return reminders.map(([id, time, label, dayOffset = 0]) => {
    const supplementHint = supplementHints.includes(id) && (id !== 'lift' || slot === 'midday');
    return {id, time, dayOffset, label:supplementHint ? `${label}. Check planned supplements in FORM.` : label,
      group: id === 'inbody' ? null : meals.includes(id) || id === 'review' || id === 'fuel' ? 'nutrition' : 'fitness'};
  });
}

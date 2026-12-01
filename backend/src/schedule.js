import {addDays, gymSlots, isDate, isTime, isWeekday, legacyReminderIds, reminderIds, remindersFor, reminderTimeIds, supplementReminderIds, wallTime} from '../../routine.mjs';

const minute = 60000;
const day = 1440 * minute;
const lookback = 2;
export const validTimezone = zone => {
  if (typeof zone !== 'string' || zone.length > 80 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(zone)) return false;
  try { new Intl.DateTimeFormat('en', {timeZone:zone}); return true; } catch { return false; }
};
const record = value => value && typeof value === 'object' && !Array.isArray(value);

export function cleanSchedule(input, now = Date.now()) {
  if (!record(input) || !validTimezone(input.timezone) || !Number.isSafeInteger(input.revision)
    || input.revision < 1 || ['enabled','fitness','nutrition'].some(key => typeof input[key] !== 'boolean')
    || !record(input.times) || !record(input.days) || !Number.isSafeInteger(input.pauseUntil)
    || input.pauseUntil < 0 || input.pauseUntil > now + 8 * day
    || (input.inbodyDay !== undefined && !isWeekday(input.inbodyDay))) return null;
  const {date:today} = wallTime(now, input.timezone);
  const activities = input.activities;
  if (activities !== undefined && (!Array.isArray(activities) || activities.length > reminderIds.length
    || activities.some(id => !reminderIds.includes(id)))) return null;
  const times = {};
  for (const [id, value] of Object.entries(input.times)) {
    if (!reminderTimeIds.includes(id) || !isTime(value)) return null;
    times[id] = value;
  }
  const days = {};
  for (const [date, value] of Object.entries(input.days)) {
    if (!isDate(date) || !record(value) || typeof value.slot !== 'string' || !Object.hasOwn(gymSlots,value.slot)
      || (value.gymTime !== undefined && (value.slot !== 'custom' || !isTime(value.gymTime)))
      || !Array.isArray(value.done) || value.done.length > reminderIds.length
      || value.done.some(id => !reminderIds.includes(id)) || !record(value.snoozes)) return null;
    if (date < addDays(today, -2) || date > addDays(today, 14)) continue;
    const snoozes = {};
    for (const [id, until] of Object.entries(value.snoozes)) {
      if (!reminderIds.includes(id) || !Number.isSafeInteger(until) || until > now + 35 * minute) return null;
      if (until > now - 5 * minute) snoozes[id] = until;
    }
    const hints = value.supplementHints;
    if (hints !== undefined && (!Array.isArray(hints) || hints.length > supplementReminderIds.length
      || hints.some(id => !supplementReminderIds.includes(id)))) return null;
    days[date] = {slot:value.slot, done:[...new Set(value.done.filter(id => id !== 'inbody'))], snoozes,
      ...(value.gymTime ? {gymTime:value.gymTime} : {}),
      ...(hints?.length ? {supplementHints:[...new Set(hints)]} : {})};
  }
  return {timezone:input.timezone, revision:input.revision, enabled:input.enabled, fitness:input.fitness,
    nutrition:input.nutrition, pauseUntil:input.pauseUntil, times, days,
    ...(input.inbodyDay === undefined ? {} : {inbodyDay:input.inbodyDay}),
    ...(activities === undefined ? {} : {activities:[...new Set(activities)]})};
}

export function dueReminders(state, now) {
  if (!state.enabled || state.pauseUntil > now) return [];
  const due = new Map();
  const currentMinute = Math.floor(now / minute) * minute;
  const activities = state.activities ?? legacyReminderIds;
  const available = (reminder, plan) => activities.includes(reminder.id) && (!reminder.group || state[reminder.group])
    && !plan?.done.includes(reminder.id);
  for (let i = lookback; i >= 0; i--) {
    const instant = currentMinute - i * minute;
    const {date:clockDate, time} = wallTime(instant, state.timezone);
    for (const date of [clockDate,addDays(clockDate,1)]) {
      const plan = state.days[date];
      if (date !== clockDate && plan?.slot !== 'custom') continue;
      for (const reminder of remindersFor(date, plan?.slot, state.times, plan?.supplementHints, plan?.gymTime,state.inbodyDay)) {
        if (!available(reminder,plan) || plan?.snoozes[reminder.id] || reminder.time !== time
          || (reminder.dayOffset ? addDays(date,reminder.dayOffset) : date) !== clockDate || instant < state.pauseUntil) continue;
        const key = `${date}:${reminder.id}`;
        due.set(key, {...reminder, date, key, instant});
      }
    }
  }
  for (const [date, plan] of Object.entries(state.days)) {
    for (const reminder of remindersFor(date, plan.slot, state.times, plan.supplementHints, plan.gymTime,state.inbodyDay)) {
      const instant = plan.snoozes[reminder.id];
      if (!available(reminder,plan) || !instant
        || instant > now || instant < currentMinute - lookback * minute || instant < state.pauseUntil) continue;
      const key = `${date}:${reminder.id}:snooze:${instant}`;
      due.set(key, {...reminder, date, key, instant});
    }
  }
  return [...due.values()].sort((a,b) => b.instant - a.instant).slice(0, 3);
}

export async function runReminders(env, now, sendPush, logFailure) {
  const db = env.DB;
  if (Math.floor(now / minute) % 60 === 0) {
    await db.prepare('DELETE FROM form_delivery WHERE expires_at <= ?').bind(now).run();
  }
  const saved = await db.prepare(`SELECT form_device.subscription, form_schedule.state, form_schedule.revision
    FROM form_schedule JOIN form_device ON form_device.id = form_schedule.device_id WHERE form_device.id=1`).first();
  if (!saved) return;
  const state = JSON.parse(saved.state);
  for (const reminder of dueReminders(state, now)) {
    const claim = await db.prepare(`INSERT INTO form_delivery(id,attempts,status,retry_at,expires_at)
      SELECT ?,1,'claimed',0,? WHERE EXISTS (
        SELECT 1 FROM form_schedule JOIN form_device ON form_device.id=form_schedule.device_id
        WHERE form_schedule.device_id=1 AND revision=? AND subscription=?
      )
      ON CONFLICT(id) DO UPDATE SET attempts=attempts+1,status='claimed'
      WHERE status='retry' AND attempts<2 AND retry_at<=?`)
      .bind(reminder.key, now + 3 * day, saved.revision, saved.subscription, now).run();
    if (!claim.meta.changes) continue;
    try {
      const status = await sendPush(saved.subscription, {
        title:'FORM', body:reminder.label, activity:reminder.id, date:reminder.date, tag:reminder.key,
      });
      if (status === 404 || status === 410) {
        await db.prepare('DELETE FROM form_device WHERE id=1 AND subscription=?').bind(saved.subscription).run();
        return;
      }
      if (status >= 200 && status < 300 && reminder.key.includes(':snooze:')) {
        await db.prepare(`INSERT INTO form_delivery(id,attempts,status,retry_at,expires_at) VALUES (?,0,'done',0,?)
          ON CONFLICT(id) DO UPDATE SET status='done'`)
          .bind(`${reminder.date}:${reminder.id}`, now + 3 * day).run();
      }
      const retry = status === 429 || status >= 500;
      await db.prepare(`UPDATE form_delivery SET
        status=CASE WHEN ? AND attempts<2 THEN 'retry' ELSE 'done' END, retry_at=? WHERE id=?`)
        .bind(retry ? 1 : 0, now + minute, reminder.key).run();
    } catch (error) {
      // A transport failure may follow acceptance. Leave the claim in place to avoid a second push.
      logFailure('schedule.deliver', error);
    }
  }
}

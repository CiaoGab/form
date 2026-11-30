import {addDays, defaultTimes, isDate, isTime, reminderIds, remindersFor, wallTime} from '../../routine.mjs';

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
    || input.pauseUntil < 0 || input.pauseUntil > now + 8 * day) return null;
  const {date:today} = wallTime(now, input.timezone);
  const times = {};
  for (const [id, value] of Object.entries(input.times)) {
    if (!Object.hasOwn(defaultTimes, id) || !isTime(value)) return null;
    times[id] = value;
  }
  const days = {};
  for (const [date, value] of Object.entries(input.days)) {
    if (!isDate(date) || !record(value) || !['', 'midday', 'evening'].includes(value.slot)
      || !Array.isArray(value.done) || value.done.length > reminderIds.length
      || value.done.some(id => !reminderIds.includes(id)) || !record(value.snoozes)) return null;
    if (date < addDays(today, -2) || date > addDays(today, 14)) continue;
    const snoozes = {};
    for (const [id, until] of Object.entries(value.snoozes)) {
      if (!reminderIds.includes(id) || !Number.isSafeInteger(until) || until > now + 35 * minute) return null;
      if (until > now - 5 * minute) snoozes[id] = until;
    }
    days[date] = {slot:value.slot, done:[...new Set(value.done)], snoozes};
  }
  return {timezone:input.timezone, revision:input.revision, enabled:input.enabled, fitness:input.fitness,
    nutrition:input.nutrition, pauseUntil:input.pauseUntil, times, days};
}

export function dueReminders(state, now) {
  if (!state.enabled || state.pauseUntil > now) return [];
  const due = new Map();
  const currentMinute = Math.floor(now / minute) * minute;
  for (let i = lookback; i >= 0; i--) {
    const instant = currentMinute - i * minute;
    const {date, time} = wallTime(instant, state.timezone);
    const plan = state.days[date];
    for (const reminder of remindersFor(date, plan?.slot, state.times)) {
      if (!state[reminder.group] || plan?.done.includes(reminder.id) || plan?.snoozes[reminder.id]
        || reminder.time !== time || instant < state.pauseUntil) continue;
      const key = `${date}:${reminder.id}`;
      due.set(key, {...reminder, date, key, instant});
    }
  }
  for (const [date, plan] of Object.entries(state.days)) {
    for (const reminder of remindersFor(date, plan.slot, state.times)) {
      const instant = plan.snoozes[reminder.id];
      if (!state[reminder.group] || plan.done.includes(reminder.id) || !instant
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

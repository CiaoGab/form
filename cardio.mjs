import {measuredNumber} from './body.mjs';
import {esc} from './meal-view.mjs';
import {isDate, monday, weekday} from './routine.mjs';

const cardioTypes = {
  bike:'Stationary bike', treadmill:'Treadmill walking', elliptical:'Elliptical',
  outdoors:'Outdoor walking', other:'Other',
};

export function cardioPlan(week, date) {
  const optional = weekday(date) === 0;
  const minutes = 30;
  const duration = week <= 2 ? '30' : week === 3 ? '30–35' : '30–40';
  const rpe = week <= 1 ? '3–4' : '4–5';
  return {minutes, optional, brief:optional ? 'Optional · 30 min gentle recovery' : `${duration} min · RPE ${rpe}`};
}

export function readCardioSession({type, duration, heartRate, distance, rpe, notes}) {
  const minutes = measuredNumber(duration,1440,0.01);
  if (!Object.hasOwn(cardioTypes,type) || minutes === null) return null;
  const bpm = measuredNumber(heartRate,Infinity,1);
  return {type, minutes, heartRate:Number.isInteger(bpm) ? bpm : null,
    distance:measuredNumber(distance,Infinity), rpe:measuredNumber(rpe,10), notes:notes ?? ''};
}

export function weeklyCardioMinutes(days, today) {
  const totals = new Map([[monday(today),0]]);
  for (const [date, day] of Object.entries(days)) {
    if (!isDate(date) || date > today) continue;
    const manual=(day.cardioSessions ?? []).reduce((sum,session)=>sum+session.minutes,0);
    const programmed=(day.workout?.blocks ?? []).reduce((sum,block)=>
      sum+(block.type==='cardio' && block.activity?.completedAt!=null && Number.isFinite(block.activity.durationSeconds)
        ? block.activity.durationSeconds/60 : 0),0);
    const minutes=manual+programmed;
    if (!minutes) continue;
    const start = monday(date);
    totals.set(start,(totals.get(start) ?? 0) + minutes);
  }
  return [...totals].sort(([a],[b]) => b.localeCompare(a));
}

const formatMinutes = new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
const formatDate = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

function cardioForm(id, minutes, session) {
  const number = (name, label, attrs, value) => `<label class="field"><span>${label}</span>
    <input type="number" name="${name}" ${attrs} value="${esc(value)}"></label>`;
  return `<form data-cardio-form="${id}">
    <label class="field"><span>Cardio type</span><select name="type" required>
      <option value="">Choose a type</option>
      ${Object.entries(cardioTypes).map(([key, label]) => `<option value="${key}" ${session?.type === key ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>
    ${number('duration','Actual duration (min)','min="0.01" max="1440" step="any" inputmode="decimal" required',session?.minutes ?? minutes)}
    <details id="cardio-fields-${id}"><summary>Optional details</summary>
      ${number('heartRate','Average heart rate (bpm)','min="1" step="1" inputmode="numeric"',session?.heartRate)}
      ${number('distance','Distance (km)','min="0" step="any" inputmode="decimal"',session?.distance)}
      ${number('rpe','RPE (0–10)','min="0" max="10" step="any" inputmode="decimal"',session?.rpe)}
      <label>Session notes<textarea name="notes">${esc(session?.notes)}</textarea></label>
    </details>
    <button type="submit">${session ? 'Update session' : 'Log session'}</button>
  </form>`;
}

export function cardioLog(sessions = [], plan) {
  return `<section aria-label="Cardio log">
    ${sessions.map((session, index) => `<details id="cardio-session-${index}">
      <summary>${esc(cardioTypes[session.type] ?? session.type)} · ${formatMinutes.format(session.minutes)} min</summary>
      ${cardioForm(index,plan.minutes,session)}
    </details>`).join('')}
    ${cardioForm('new',plan.minutes)}
  </section>`;
}

export function cardioHistory(days, today) {
  const [[, current], ...past] = weeklyCardioMinutes(days,today);
  return `<article><details id="cardio-history"><summary><div><strong>Cardio</strong>
    <small>This week · ${formatMinutes.format(current)} min logged</small></div></summary>
    ${past.length ? `<ul>${past.map(([start, minutes]) => `<li>Week of ${formatDate.format(new Date(start + 'T00:00:00Z'))} · ${formatMinutes.format(minutes)} min</li>`).join('')}</ul>` : ''}
    <p><small>Weekly totals use logged session durations.</small></p>
  </details></article>`;
}

import {addDays, monday} from './routine.mjs';
import {esc} from './meal-view.mjs';

const dateText = (date,options) => new Intl.DateTimeFormat(undefined,{timeZone:'UTC',...options})
  .format(new Date(date + 'T12:00:00Z'));
const short = date => dateText(date,{weekday:'short',month:'short',day:'numeric'});
const name = row => row.title || row.workoutId.replace(/-/g,' ').replace(/\b\w/g, letter => letter.toUpperCase());
const rest = row => row.workoutId.toLowerCase() === 'rest' ||
  ['rest','canceled','cancelled'].includes(row.status.toLowerCase());

export function trainingOverview({date,today,workout,selection,schedule,localPlan,changed}) {
  const start = monday(date);
  const week = Array.from({length:7},(_,index) => addDays(start,index));
  const byDate = new Map(schedule.map(row => [row.date,row]));
  const upcoming = schedule.find(row => row.date >= today && !rest(row) && name(row));
  const upcomingLocal = !upcoming && !schedule.length
    ? Array.from({length:7},(_,index)=>addDays(today,index)).find(day=>localPlan(day)) : null;
  const {plan,source} = selection;
  const title = workout?.title ?? plan?.title;
  const assigned = byDate.get(date);
  const sourceLabel = workout?.planSnapshot?.source === 'sheet' ? 'Saved Sheet prescription'
    : workout ? 'Saved workout'
    : source === 'sheet' ? 'Sheet plan' : source === 'cached' ? 'Saved Sheet plan' : 'Local fallback';
  return `<div class="row"><h2>${esc(title ?? (assigned && rest(assigned) ? 'Rest day' : 'Workout'))}</h2>
      <small>${sourceLabel}</small></div>
    ${changed ? '<p role="status">The Sheet plan changed. This workout keeps its original prescription.</p>' : ''}
    ${plan?.location && !workout ? `<p><small>${esc(plan.location)}</small></p>` : ''}
    ${plan?.notes && !workout ? `<p>${esc(plan.notes)}</p>` : ''}
    ${upcoming || upcomingLocal ? `<p>Upcoming <strong>${esc(upcoming ? name(upcoming) : localPlan(upcomingLocal).title)}</strong>
      · ${short(upcoming?.date ?? upcomingLocal)}</p>` : ''}
    <details id="training-week"><summary><strong>Weekly schedule</strong></summary>
      <div class="row"><button type="button" data-training-date="${addDays(date,-7)}">Previous week</button>
        <button type="button" data-training-date="${addDays(date,7)}">Next week</button></div>
      <ul class="training-week">${week.map(day => {
        const row = byDate.get(day);
        const title = row ? (rest(row) ? 'Rest' : name(row)) : !schedule.length ? localPlan(day)?.title ?? 'Rest' : 'No assignment';
        return `<li><button type="button" data-training-date="${day}" ${day === date ? 'aria-current="date"' : ''}>
          <span>${short(day)}</span><strong>${esc(title)}</strong></button></li>`;
      }).join('')}</ul>
    </details>`;
}

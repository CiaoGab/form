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
  const {plan,source} = selection;
  const title = workout?.title ?? plan?.title;
  const assigned = byDate.get(date);
  const sourceLabel = workout?.planSnapshot?.source === 'sheet' ? 'Saved Sheet prescription'
    : workout ? 'Saved workout'
    : source === 'sheet' ? 'Sheet plan' : source === 'cached' ? 'Saved Sheet plan' : 'Local fallback';
  return `<section class="week-panel" aria-label="Weekly schedule">
      <div class="schedule-heading"><h2>This week</h2><span>${short(start).split(', ').at(-1)} – ${short(week.at(-1)).split(', ').at(-1)}</span><div class="week-arrows">
        <button type="button" aria-label="Previous week" data-training-date="${addDays(date,-7)}">‹</button>
        <button type="button" aria-label="Next week" data-training-date="${addDays(date,7)}">›</button></div></div>
      <ul class="week-strip">${week.map(day => {
        const row = byDate.get(day);
        const title = row ? (rest(row) ? 'Rest' : name(row)) : !schedule.length ? localPlan(day)?.title ?? 'Rest' : 'No assignment';
        return `<li><button type="button" data-training-date="${day}" aria-label="${short(day)} · ${esc(title)}"
          ${day === date ? 'aria-current="date"' : ''} ${day===today ? 'data-today' : ''}>
          <span>${dateText(day,{weekday:'short'})}</span><strong>${Number(day.slice(-2))}</strong><i aria-hidden="true" ${title==='Rest'||title==='No assignment' ? '' : 'data-assigned'}></i></button></li>`;
      }).join('')}</ul>
    </section>
    <div class="session-heading"><p class="eyebrow">${short(date)}${plan?.location && !workout ? ' · '+esc(plan.location) : ''}</p>
      <h2>${esc(title ?? (assigned && rest(assigned) ? 'Rest day' : 'No strength workout'))}</h2>
      <small>${sourceLabel}</small></div>
    ${changed ? '<p role="status">The Sheet plan changed. This workout keeps its saved prescription.</p>' : ''}
    ${plan?.notes && !workout ? `<p>${esc(plan.notes)}</p>` : ''}`;
}

export function planPreview(plan) {
  if (!plan) return '';
  const groups=new Map();
  const blocks=plan.blocks ?? plan.exercises.map(exercise=>({exercise,type:'strength',prescription:{sets:exercise.minSets}}));
  for (const [index,block] of blocks.entries()) {
    const key=block.group?.id ?? index;
    if (!groups.has(key)) groups.set(key,{type:block.group?.type ?? block.type,blocks:[]});
    groups.get(key).blocks.push(block);
  }
  const strength=blocks.filter(item=>item.type==='strength');
  const work=strength.reduce((sum,item)=>sum+(item.prescription.sets ?? 0),0);
  return `<p class="plan-meta">${strength.length} exercises <span></span> ${work} work sets${blocks.length>strength.length ? ` <span></span> ${blocks.length-strength.length} activity blocks` : ''}</p>
    <button type="button" class="primary-button start-workout" data-workout-action="start">Start workout <span aria-hidden="true">→</span></button>
    <h3 class="section-heading">Session plan</h3><ol class="plan-list">${[...groups.values()].map(item=>{
      const names=item.blocks.map(block=>esc(block.exercise.name ?? block.exerciseId)).join(' · ');
      const label=({strength:'Standalone',superset:'Superset',triset:'Triset',cardio:'Cardio',mobility:'Mobility'})[item.type] ?? 'Group';
      const amount=item.type==='strength' ? `${item.blocks[0].prescription.sets} sets`
        : item.blocks[0].prescription.durationSeconds ? Math.round(item.blocks[0].prescription.durationSeconds/60)+' min' : '';
      return `<li><span class="group-mark" aria-hidden="true">${item.blocks.length>1 ? '⊕' : item.type==='strength' ? '↑' : '◷'}</span>
        <div><small>${label}</small><strong>${names}</strong></div>${amount ? `<small>${amount}</small>` : ''}</li>`;
    }).join('')}</ol>`;
}

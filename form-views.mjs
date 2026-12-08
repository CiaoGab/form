import {compositionHistory, compositionValue} from './body.mjs';
import {chart} from './chart.mjs';
import {esc} from './meal-view.mjs';
import {addDays, isDate, monday} from './routine.mjs';
import {fromKg, isPerformed, loads, round, workoutCounts} from './training.mjs';

const dateFormat=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const dateLabel=date=>dateFormat.format(new Date(date+'T12:00:00Z'));

export function routineView({entry,selected,today,nutrition,hydration,supplements}) {
  const habits=[['sleep','Wind down'],['bedtime','Bedtime']];
  const count=habits.filter(([id])=>entry.tasks?.[id]?.done).length;
  const meals=entry.routineMeals ?? Array.from({length:3},()=>({}));
  const shake=entry.proteinShake?.done ?? (entry.tasks?.smoothie?.done || entry.meals?.smoothie?.snapshot?.fraction>0);
  const last=meals.at(-1);
  const recovery=entry.recovery ?? {};
  const scale=(key,title,options)=>`<label class="field"><span>${title}</span><select aria-label="${title}" data-recovery="${key}">
    <option value="">Not recorded</option>${options.map((option,i)=>`<option value="${i+1}" ${recovery[key]===i+1 ? 'selected' : ''}>${option}</option>`).join('')}</select></label>`;
  return `<div class="row"><h1>Routine</h1><input class="date-compact" aria-label="Routine date" type="date" data-date-picker value="${selected}"></div>
    ${selected!==today ? `<div class="page-date"><button type="button" data-date="${today}">Today</button></div>` : ''}
    <section class="view-panel" id="routine-hydration"><h2>Hydration</h2>${hydration}</section>
    ${nutrition ? `<section class="view-panel" id="routine-nutrition"><div class="row"><h2>Nutrition</h2><small>Optional</small></div>
      ${meals.map((meal,index)=>`<div class="meal-check"><label class="check-row">
        <input type="checkbox" data-routine-meal="${index}" ${meal.done ? 'checked' : ''}>Meal ${index+1}</label>
        <details id="meal-note-${index}"><summary>Notes</summary><label><span class="sr-only">Meal ${index+1} notes</span>
          <textarea data-routine-meal-note="${index}" placeholder="Optional meal notes">${esc(meal.note)}</textarea></label></details></div>`).join('')}
      <div class="actions">
        <button type="button" class="text-button" data-meal-count="add">+ Add meal</button>
        ${last && !last.done && !last.note ? '<button type="button" class="text-button" data-meal-count="remove">Remove empty meal</button>' : ''}
      </div></section>` : ''}
    <section class="view-panel" id="routine-supplements"><h2>Protein &amp; supplements</h2>
      <label class="check-row"><input type="checkbox" data-protein-shake ${shake ? 'checked' : ''}>Protein shake</label>
      ${supplements ? `<details id="routine-dose-options"><summary>Supplement doses</summary>${supplements}</details>` : '<small>Supplement preferences are in Settings.</small>'}</section>
    <section class="view-panel" id="routine-checklist"><div class="row"><h2>Wind down</h2><small>${count}/${habits.length} complete</small></div>
      ${habits.map(([id,label])=>`<label class="check-row"><input type="checkbox" data-complete="${id}" ${entry.tasks?.[id]?.done ? 'checked' : ''}>${label}</label>`).join('')}
    </section>
    <section class="view-panel"><details id="recovery-check-in"><summary><strong>Recovery check-in</strong><small>Optional</small></summary>
      ${scale('energy','Energy',['Very low','Low','Moderate','High','Very high'])}
      ${scale('soreness','Soreness',['None','Mild','Moderate','Strong','Severe'])}
      <label>Discomfort<textarea data-recovery-note rows="2" placeholder="Location or anything you noticed">${esc(recovery.discomfort)}</textarea></label>
    </details></section>`;
}

const compositionMetrics={
  weight:'Body weight',muscle:'Skeletal muscle mass',fatFree:'Fat-free mass',fatPct:'Body fat percentage',
};

export function progressView({days,today,body,compositionMetric,inbody,measurements,strength,cardio,hydration}) {
  const week=Array.from({length:7},(_,i)=>addDays(monday(today),i));
  const sessions=week.filter(date=>date<=today && days[date]?.workout?.result).length;
  const records=compositionHistory(body.composition).filter(item=>item.date<=today);
  const metric=Object.hasOwn(compositionMetrics,compositionMetric) ? compositionMetric : 'weight';
  const unit=metric==='fatPct' ? '%' : body.unit;
  const points=records.flatMap(({date,time,record})=>{
    const value=compositionValue(record,metric);
    return Number.isFinite(value) ? [{date:time ? `${date}T${time}Z` : date,value:metric==='fatPct' ? value : fromKg(value,unit)}] : [];
  });
  const latest=points.at(-1);
  return `<h1>Progress</h1>
    <section class="view-panel composition-trend"><div class="row"><h2>Body composition</h2><button type="button" class="text-button" data-open-composition>InBody</button></div>
      <select aria-label="Body composition metric" data-composition-trend>${Object.entries(compositionMetrics).map(([key,title])=>
        `<option value="${key}" ${metric===key ? 'selected' : ''}>${title}</option>`).join('')}</select>
      ${latest ? `<p class="composition-number"><strong>${round(latest.value,1)}</strong> ${unit} <small>· ${dateLabel(latest.date.slice(0,10))}</small></p>
      ${chart(points,compositionMetrics[metric],unit)}` : '<p>No measurements for this metric.</p>'}
      ${metric==='fatFree' ? '<small>Body weight minus body fat mass.</small>' : ''}</section>
    <section class="view-panel consistency"><div class="row"><h2>Consistency</h2><small>This week</small></div>
      <p><b>${sessions}</b> ${sessions===1 ? 'session' : 'sessions'} logged</p><div class="consistency-week">${week.map((date,i)=>
        `<div><span>${'MTWTFSS'[i]}</span><i ${days[date]?.workout?.result ? 'data-done' : ''} aria-label="${dateLabel(date)} ${days[date]?.workout?.result ? 'logged' : 'no session'}">${days[date]?.workout?.result ? '✓' : '·'}</i></div>`).join('')}</div>
    </section>
    ${cardio}${strength}${inbody}${measurements}${hydration}`;
}

export function sessionHistory(days,today,strength,query) {
  const dates=Object.keys(days).filter(date=>isDate(date) && date<=today && days[date].workout?.result).sort().reverse();
  return `<h1>History</h1>
    <section class="view-panel"><div class="row"><h2>Completed sessions</h2><small>${dates.length} logged</small></div>
    ${dates.length ? `<ul class="session-history">${dates.map(date=>{
      const workout=days[date].workout;
      const {completed}=workoutCounts(workout);
      const minutes=workout.durationMs ? Math.max(1,Math.round(workout.durationMs/60000))+' min · ' : '';
      return `<li><details id="session-record-${date}"><summary><div><small>${dateLabel(date)}</small><strong>${esc(workout.title)}</strong>
        <small>${minutes}${completed} work sets${workout.result==='partial' ? ' · Partial' : ''}</small></div></summary>
        ${workout.note ? `<p class="record-note">${esc(workout.note)}</p>` : ''}
        ${workout.blocks.map(block=>{
          const logged=block.rows?.filter(row=>isPerformed(row,block.exercise.mode)) ?? [];
          const activity=block.activity?.completedAt!=null;
          if (!logged.length && !activity && !block.skipped && !block.note) return '';
          return `<section class="history-block"><strong>${esc(block.exercise.name)}</strong>
            ${block.skipped ? '<small>Skipped</small>' : ''}
            ${activity && block.activity.durationSeconds!=null ? `<p>${round(block.activity.durationSeconds/60,1)} min logged</p>` : ''}
            ${logged.length ? `<small>${esc(loads[block.exercise.mode] ?? '')}</small><ul>${logged.map(row=>`<li>${row.kind==='warm' ? 'Warm-up · ' : ''}${row.load==null ? '' : row.load+' '+esc(block.exercise.unit)+' · '}${row.reps} reps${row.rir==null ? '' : ' · '+row.rir+' RIR'}</li>`).join('')}</ul>` : ''}
            ${block.note ? `<p class="record-note">${esc(block.note)}</p>` : ''}</section>`;
        }).join('')}
        <button type="button" data-workout-date="${date}">Open workout log</button>
      </details></li>`;
    }).join('')}</ul>` : '<p>Your completed workouts will appear here.</p>'}</section>
    <section class="view-panel"><h2>Exercise history</h2><label><span class="sr-only">Search exercises</span>
      <input type="search" data-history-search value="${esc(query)}" placeholder="Search exercises"></label>
      <div data-history-results>${strength}</div></section>`;
}

import {esc} from './meal-view.mjs';
import {chart} from './chart.mjs';
import {fromKg, isPerformed, loads, overloadReady, round, sessionLoads, strengthKey, toKg, workoutCounts, workoutSummary, workingSets} from './training.mjs';
import {maxActivitySeconds, preferSheetPerformance, sheetWorkingSets, timedBlock} from './adaptive-training.mjs';

const band = (low,high) => low == null ? (high ?? '—') : high == null || low === high ? String(low) : `${low}–${high}`;
const time = timestamp => new Date(timestamp).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
const performance = (row, unit, mode) => {
  const load = mode === 'bodyweight' ? '' : `${round(fromKg(toKg(row.load,row.unit),unit),2)} ${unit} × `;
  return `${load}${row.reps}${mode === 'bodyweight' ? ' reps' : ''}${row.rir == null ? '' : ` · ${row.rir} RIR`}`;
};
const identity = exercise => `${exercise.name}${exercise.setup ? ' · ' + exercise.setup : ''} · ${loads[exercise.mode]}`;
export const historyOptions = (history,query='') => {
  const words=query.trim().toLowerCase().split(/\s+/);
  const label=entry=>identity(entry[1].at(-1).exercise);
  return [...history.entries()].filter(entry=>words.every(word=>label(entry).toLowerCase().includes(word)))
    .sort((a,b)=>label(a).localeCompare(label(b)));
};

export function completionLabel(label,done) {
  return done ? `Undo completed set for ${label}` : `Done · ${label}`;
}

export function doneButton(label,done,attrs) {
  return `<button type="button" class="set-log ${done ? 'logged' : ''}" data-set-label="${esc(label)}" ${attrs}
    aria-label="${esc(completionLabel(label,done))}" aria-pressed="${done}"><span aria-hidden="true" ${done ? '' : 'hidden'}>✓ </span>Done</button>`;
}

function setRow(row, index, block, group) {
  const mode = block.exercise.mode;
  const kind = row.kind === 'warm' ? 'Warm-up' : 'Working set';
  const number = block.rows.slice(0,index+1).filter(item => item.kind === row.kind).length;
  const count = `${kind} ${number}`;
  const base = `data-block="${group}" data-row="${index}"`;
  const adjust = (key,label,direction) => `<button type="button" ${base} data-workout-action="adjust" data-key="${key}"
    data-direction="${direction}" aria-label="${direction === 'up' ? 'Increase' : 'Decrease'} ${label} for ${count}">${direction === 'up' ? '+' : '−'}</button>`;
  const field = (key,label, max, step, inputmode) => `<div><label><small>${label}</small><input type="number" min="0"
    max="${max}" step="${step}" inputmode="${inputmode}" ${base} data-set-value="${key}" aria-label="${count} ${label}"
    value="${row[key] == null ? '' : round(row[key],3)}"></label>
    ${block.id && key !== 'rir' ? `<div class="set-adjust">${adjust(key,label,'down')}${adjust(key,label,'up')}</div>` : ''}</div>`;
  return `<div class="workout-set"><div class="row"><strong>${count}${!row.done && row.suggestion ? `<small data-set-suggestion>Suggested · ${esc(row.suggestion)}</small>` : ''}</strong>
    ${doneButton(`${block.exercise.name}, ${count}`,isPerformed(row,mode),`${base} data-workout-action="log-set"`)}</div>
    <div class="set-fields">${mode === 'bodyweight' ? '' : field('load',mode === 'assisted' ? `Assist (${block.exercise.unit})` : `Load (${block.exercise.unit})`,10000,'any','decimal')}
      ${field('reps','Reps',1000,1,'numeric')}${field('rir','RIR',20,1,'numeric')}</div>
    <div class="actions">
      ${block.rows.slice(0,index).some(item => item.kind === row.kind) ? `<button type="button" ${base} data-workout-action="copy">Copy previous</button>` : ''}
      <button type="button" ${base} data-workout-action="remove" aria-label="Remove ${count}">Remove</button>
    </div>
  </div>`;
}

export function exerciseSetup(block,i,library) {
  const {exercise} = block;
  const {mode,unit} = exercise;
  const copied = exercise.id.startsWith('custom:');
  const options = block.id ? library.filter(item => item.active && !item.timed && item.id !== exercise.id) : [];
  return `${options.length ? `<form data-library-form="${i}"><label>Exercise library<select aria-label="Exercise library" name="exerciseId" required>
      <option value="">Choose a substitution</option>${options.map(item =>
        `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select></label>
      <button type="submit">Use exercise</button></form>` : ''}
    <form data-exercise-form="${i}">
      <label>Substitute exercise<input type="text" name="name" maxlength="80" placeholder="${esc(exercise.prescribedName ?? exercise.name)}" value="${copied ? esc(exercise.name) : ''}"></label>
      <label>Machine or setup<input type="text" name="setup" maxlength="80" placeholder="E.g. cable station" value="${esc(exercise.setup)}"></label>
      <label class="field">Load convention <select name="mode">${Object.entries(loads).map(([key,value]) =>
        `<option value="${key}" ${mode===key?'selected':''}>${value}</option>`).join('')}</select></label>
      <label class="field">Weight unit <select name="unit"><option ${unit==='lb'?'selected':''}>lb</option><option ${unit==='kg'?'selected':''}>kg</option></select></label>
      <button type="submit">Apply exercise setup</button>
    </form>`;
}

function exerciseCard(block, i, history, library) {
  const exercise = block.exercise;
  const sessions = history.get(strengthKey(exercise)) ?? [];
  const previous = sessions.findLast(session => session.rows.length);
  const mode = exercise.mode;
  const unit = exercise.unit;
  const sheet = sheetWorkingSets(block.previousPerformance,mode);
  const sheetDate = block.previousPerformance?.date?.slice(0,10);
  const showSheet = sheet.length && preferSheetPerformance(block.previousPerformance,previous);
  const historyRows = showSheet ? sheet : previous?.rows;
  const historyDate = showSheet ? sheetDate : previous?.date;
  const done = workingSets(block).length;
  const summary = block.skipped ? 'Skipped' : block.retired ? 'Earlier setup' : `${done}/${block.planned} working sets`;
  const copied = block.exercise.id.startsWith('custom:');
  const cue = copied ? 'Use a controlled, comfortable range. Keep the prescribed effort and review your setup before adding load.' : exercise.cue;
  return `<details class="exercise-card" id="exercise-${i}"><summary>
      <div><strong>${esc(exercise.name)}</strong><small>${summary} · ${band(exercise.minSets,exercise.maxSets)} × ${band(exercise.min,exercise.max)} · ${band(exercise.minRir,exercise.maxRir)} RIR${exercise.restSeconds != null ? ` · ${exercise.restSeconds}s rest` : ''}</small></div>
    </summary>
    <p><small>${loads[mode]}${exercise.setup ? ' · ' + esc(exercise.setup) : ''}</small></p>
    ${cue ? `<p>${esc(cue)}</p>` : ''}
    ${block.notes ? `<p><small>${esc(block.notes)}</small></p>` : ''}
    <p><small>${historyRows?.length ? `${showSheet ? 'Previous Sheet session' : 'Previous working session'}${historyDate ? ' · ' + esc(historyDate) : ''}<br>${historyRows.map(row => performance(row,unit,mode)).join(', ')}`
      : 'No previous working sets for this exercise and setup.'}</small></p>
    ${overloadReady(sessions,exercise) && !block.skipped && block.comfort !== 'limiting' ? '<p><small>Both recent sessions reached the upper rep range at the target effort with comfortable movement. If it still feels comfortable, consider the smallest available increase. Keep the target reps in reserve.</small></p>' : ''}
    ${!block.retired ? `<details id="exercise-options-${i}"><summary>Exercise, machine and units</summary>${exerciseSetup(block,i,library)}</details>` : ''}
    ${block.rows.map((row,index) => setRow(row,index,block,i)).join('')}
    ${block.retired ? '' : `<div class="actions">
      <button type="button" data-workout-action="warm" data-block="${i}">Add warm-up</button>
      <button type="button" data-workout-action="work" data-block="${i}">Add working set</button>
    </div>`}
    <label class="field">Joint comfort <select data-exercise-comfort="${i}">
      ${[['','Unrecorded'],['comfortable','No limiting discomfort'],['limiting','Limiting discomfort']].map(([key,label]) =>
        `<option value="${key}" ${(block.comfort ?? '')===key?'selected':''}>${label}</option>`).join('')}
    </select></label>
    <label>Exercise notes<textarea data-exercise-note="${i}">${esc(block.note)}</textarea></label>
    ${block.retired ? '' : `<label class="grocery-item"><input type="checkbox" data-exercise-skipped="${i}" ${block.skipped?'checked':''}> Skip exercise</label>
      ${block.skipped ? `<label>Reason (optional)<input type="text" data-skip-reason="${i}" maxlength="200" value="${esc(block.skipReason)}"></label>` : ''}
      <div class="actions"><button type="button" data-workout-action="next" data-block="${i}">Next exercise</button></div>`}
  </details>`;
}

export function clockLabel(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}`;
}

export function activityCard(block,i,open=false,nextAction='next') {
  const activity = block.activity;
  const running = activity.startedAt != null && activity.completedAt == null;
  const elapsed = running ? Math.max(0,Math.floor((Date.now()-activity.startedAt)/1000)) : 0;
  const duration = block.prescription?.durationSeconds;
  const minutes=activity.durationSeconds==null ? '' : Math.floor(activity.durationSeconds/60);
  const seconds=activity.durationSeconds%60 || '';
  return `<details class="exercise-card" id="exercise-${i}" ${open ? 'open' : ''}><summary><div>
    <strong>${esc(block.exercise.name)}</strong><small>${block.type === 'cardio' ? 'Cardio' : 'Mobility'}${duration ? ' · ' + clockLabel(duration) + ' planned' : ''}${activity.completedAt != null ? ' · Done' : block.skipped ? ' · Skipped' : ''}</small></div></summary>
    ${block.notes || block.exercise.cue ? `<p>${esc(block.notes || block.exercise.cue)}</p>` : ''}
    ${running ? `<p>Elapsed <strong data-activity-clock>${clockLabel(elapsed)}</strong></p>` : ''}
    <fieldset class="activity-duration" data-duration-fields data-block="${i}"><legend>Actual duration</legend>
      <div class="activity-duration-fields">
        <label>Minutes<input type="number" min="0" max="${maxActivitySeconds/60}" step="1" inputmode="numeric"
          data-activity-duration="minutes" value="${minutes}"></label>
        <label>Seconds (optional)<input type="number" min="0" max="59" step="1" inputmode="numeric"
          data-activity-duration="seconds" value="${seconds}"></label>
      </div>
      ${duration>0 ? `<button type="button" data-workout-action="planned-duration" data-block="${i}">Use Planned Duration</button>` : ''}
    </fieldset>
    <div class="actions">
      ${activity.completedAt != null ? `<button type="button" data-workout-action="undo-activity" data-block="${i}">Undo completion</button>`
        : block.skipped ? `<button type="button" data-workout-action="skip-activity" data-block="${i}">Restore Activity</button>`
        : `${running ? '' : `<button type="button" data-workout-action="start-activity" data-block="${i}">Start timer</button>`}
          <button type="button" class="primary-button" data-workout-action="finish-activity" data-block="${i}">Complete Activity</button>
          <button type="button" data-workout-action="skip-activity" data-block="${i}">Skip Activity</button>`}
      ${nextAction ? `<button type="button" data-workout-action="${nextAction}" data-block="${i}">${nextAction==='review-finish' ? 'Finish Workout' : 'Next Block'}</button>` : ''}
      ${activity.startedAt != null || activity.completedAt != null || activity.durationSeconds != null || block.note ?
        `<button type="button" data-workout-action="clear-activity" data-block="${i}">Clear activity log</button>` : ''}
    </div><label>Activity notes<textarea data-exercise-note="${i}">${esc(block.note)}</textarea></label>
  </details>`;
}

function sessionBlocks(workout,history,library) {
  const groups = new Map();
  const sections = [];
  for (const [index,block] of workout.blocks.entries()) {
    const nextAction=workout.result ? null : index===workout.blocks.length-1 ? 'review-finish' : 'next';
    const html = timedBlock(block) ? activityCard(block,index,false,nextAction) : exerciseCard(block,index,history,library);
    if (!block.group) { sections.push({html:[html]}); continue; }
    const {id,type} = block.group;
    if (!groups.has(id)) {
      const section = {label:`${type === 'superset' ? 'Superset' : type === 'triset' ? 'Triset' : 'Group'} ${id}`,html:[]};
      groups.set(id,section);
      sections.push(section);
    }
    groups.get(id).html.push(html);
  }
  return sections.map(({label,html}) => label ? `<section class="exercise-group"><h3>${esc(label)}</h3>${html.join('')}</section>` : html.join('')).join('');
}

export function workoutLog(workout, plan, history, library = [], embedded=false) {
  if (!workout) {
    if (!plan) return '<p>No workout assigned for this date.</p>';
    const preview = plan.blocks ? plan.blocks.map(({exercise,exerciseId,type,group,prescription}) => {
      const detail = type === 'strength'
        ? `${prescription.sets} × ${band(prescription.minReps,prescription.maxReps)} reps · ${prescription.targetRir ?? '—'} RIR${prescription.restSeconds != null ? ` · ${prescription.restSeconds}s rest` : ''}`
        : `${type === 'cardio' ? 'Cardio' : 'Mobility'}${prescription.durationSeconds ? ' · ' + clockLabel(prescription.durationSeconds) : ''}`;
      return `<li>${esc(exercise.name ?? exerciseId)} · ${esc(detail)}${group ? ` · ${esc(group.id)}` : ''}</li>`;
    }) : plan.exercises.map(ex => `<li>${esc(ex.name)} · ${band(ex.minSets,ex.maxSets)} × ${band(ex.min,ex.max)} reps</li>`);
    return `<div class="actions"><button type="button" data-workout-action="start">Start workout log</button></div><ul>${preview.join('')}</ul>`;
  }
  const {completed,planned,credited} = workoutCounts(workout);
  const activities = workout.blocks.filter(timedBlock);
  const remainingActivities = activities.filter(block => block.activity.completedAt == null).length;
  const duration = Number.isFinite(workout.durationMs) ? Math.max(1,Math.ceil(workout.durationMs/60000)) : null;
  return `<div class="workout-log">
    <p><strong>${completed} of ${planned} planned working sets done</strong>
      ${credited !== completed ? `<small> · ${completed - credited} extra</small>` : ''}
      ${workout.result ? ` · ${workout.result === 'partial' ? 'Partial workout' : 'Workout complete'}` : ''}</p>
    ${workout.startedAt || workout.finishedAt ? `<p><small>${workout.startedAt ? 'Started ' + time(workout.startedAt) : ''}
      ${workout.finishedAt ? (workout.startedAt ? ' · ' : '') + 'Finished ' + time(workout.finishedAt) : ''}
      ${duration ? ' · ' + duration + ' min' : ''}</small></p>` : ''}
    ${activities.length ? `<p>${activities.length-remainingActivities} of ${activities.length} activity blocks done</p>` : ''}
    ${!embedded && workout.restUntil > Date.now() ? `<p class="row" data-rest-timer><strong>Rest <span data-rest-clock>${clockLabel(Math.ceil((workout.restUntil-Date.now())/1000))}</span></strong>
      <button type="button" data-workout-action="clear-rest">End rest</button></p>` : ''}
    ${sessionBlocks(workout,history,library)}
    ${workout.sessionId ? `<label>Workout notes<textarea data-workout-note>${esc(workout.note)}</textarea></label>` : ''}
    <div class="actions">${workout.result
      ? `${workout.result==='partial' ? '<button type="button" data-workout-action="mark-complete">Mark Workout Complete</button>' : ''}
        <button type="button" data-workout-action="reopen">Reopen workout</button>`
      : '<button type="button" data-workout-action="review-finish">Finish Workout</button>'}</div>
  </div>`;
}

export function workoutFinishView(workout,syncLabel,now=Date.now()) {
  const {completed,skipped,adherence,activitySeconds,unresolved,pendingActivities}=workoutSummary(workout);
  const duration=workout.result ? workout.durationMs
    : Number.isFinite(workout.startedAt) ? Math.max(0,now-workout.startedAt) : null;
  const value=Number.isFinite(duration) ? clockLabel(Math.floor(duration/1000)) : '—';
  const metric=(label,content)=>`<div><dt>${label}</dt><dd>${content}</dd></div>`;
  return `<section class="workout-finish" aria-labelledby="finish-heading">
    <h2 id="finish-heading" tabindex="-1">${workout.result==='complete' ? 'Workout Complete' : workout.result==='partial' ? 'Partial Workout' : 'Finish Workout'}</h2>
    <dl>${metric('Workout duration',value)}
      ${metric('Completed sets',completed)}${metric('Skipped sets',skipped)}
      ${metric('Adherence',adherence==null ? '—' : adherence+'%')}
      ${metric('Cardio',clockLabel(activitySeconds.cardio))}${metric('Mobility',clockLabel(activitySeconds.mobility))}</dl>
    ${!workout.result && (unresolved || pendingActivities) ? `<p>${[unresolved && `${unresolved} unresolved ${unresolved===1 ? 'set' : 'sets'}`,
      pendingActivities && `${pendingActivities} unfinished ${pendingActivities===1 ? 'activity' : 'activities'}`].filter(Boolean).join(' · ')}</p>` : ''}
    <div class="actions">${workout.result==='complete' ? '' : `<button id="workout-finish" type="button" class="primary-button"
      data-workout-action="${workout.result ? 'mark-complete' : 'finish'}">${workout.result ? 'Mark Workout Complete' : 'Finish Workout'}</button>`}
      <button type="button" data-training-panel="${workout.result || !workout.sessionId ? 'details' : 'overview'}">Review Workout</button></div>
    <p class="workout-sync">Sync <span data-training-sync-state role="status">${esc(syncLabel)}</span></p>
  </section>`;
}

export function strengthView(history, selected, {list=false,query=''}={}) {
  const options = historyOptions(history,query);
  const key = options.some(([id])=>id===selected) ? selected : options[0]?.[0];
  const sessions = history.get(key) ?? [];
  const exercise = sessions.at(-1)?.exercise;
  const unit = exercise?.unit;
  const mode = exercise?.mode;
  const chartLabel = mode === 'bodyweight' ? 'Highest working reps' : mode === 'assisted' ? 'Working assistance' : 'Highest completed working load';
  const chartUnit = mode === 'bodyweight' ? 'reps' : unit;
  const metrics = sessions.filter(session => session.rows.length).map(session => ({date:session.date,
    ...(mode === 'bodyweight' ? {highest:Math.max(...session.rows.map(row => row.reps))} : sessionLoads(session,unit))}));
  const max = metrics.length ? Math.max(...metrics.map(record => record.highest)) : null;
  const volume = metrics.some(record => Number.isFinite(record.volume)) ? metrics.reduce((sum,record) => sum+record.volume,0) : null;
  const volumeUnit = `${unit}·reps${mode === 'dumbbell' ? ' per dumbbell' : mode === 'side' ? ' per side' : ''}`;
  const optionsHtml=exercise ? `<label><span class="sr-only">Exercise</span><select data-strength-select aria-label="${list ? 'Exercise history' : 'Exercise progression'}">${options.map(([id,records]) =>
      `<option value="${esc(id)}" ${id===key?'selected':''}>${esc(identity(records.at(-1).exercise))}</option>`).join('')}</select></label>` : '';
  if (!exercise && list) return query.trim() ? '<p>No exercises match your search.</p>' : '<p>Completed working sets will appear here.</p>';
  if (!list) return `<article><details id="strength-history" open><summary><strong>Exercise progression</strong></summary>
    ${optionsHtml}
    ${max !== null ? `<p><strong>${chartLabel}</strong> · ${round(max,2)} ${chartUnit}</p>` : ''}
    ${volume !== null ? `<p>Total working volume · ${round(volume,2)} ${volumeUnit}</p>` : ''}
    ${max !== null ? chart(metrics.map(record => ({date:record.date,value:record.highest})),chartLabel,chartUnit) : '<p>Completed working sets will appear here.</p>'}
    </details></article>`;
  return `${optionsHtml}
    ${sessions.slice().reverse().map(session => {
      return `<section class="measurement-record"><div class="row"><strong>${session.date} · ${session.rows.length} working sets</strong>
        ${session.remote ? '<small>Sheet history</small>' : `<button type="button" data-workout-date="${session.date}">Open workout</button>`}</div>
        ${session.rows.length ? `<p>${session.rows.map(row => performance(row,unit,mode)).join('<br>')}</p>` : ''}
        ${session.warmups.length ? `<p><small>Warm-up · ${session.warmups.map(row => performance(row,unit,mode)).join(', ')}</small></p>` : ''}
        ${session.blocks.map(block => block.note ? `<p class="record-note">${esc(block.note)}</p>` : '').join('')}
        ${session.blocks.map(block => block.skipped ? `<p><small>Skipped${block.skipReason ? ' · ' + esc(block.skipReason) : ''}</small></p>` : '').join('')}
      </section>`;
    }).join('')}`;
}

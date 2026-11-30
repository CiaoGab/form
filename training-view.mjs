import {esc} from './meal-view.mjs';
import {chart} from './chart.mjs';
import {fromKg, isPerformed, loads, overloadReady, round, sessionLoads, strengthKey, toKg, workoutCounts, workingSets} from './training.mjs';

const band = (low,high) => low === high ? String(low) : `${low}–${high}`;
const time = timestamp => new Date(timestamp).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
const performance = (row, unit, mode) => {
  const load = mode === 'bodyweight' ? '' : `${round(fromKg(toKg(row.load,row.unit),unit),2)} ${unit} × `;
  return `${load}${row.reps}${mode === 'bodyweight' ? ' reps' : ''}${row.rir == null ? '' : ` · ${row.rir} RIR`}`;
};
const identity = exercise => `${exercise.name}${exercise.setup ? ' · ' + exercise.setup : ''} · ${loads[exercise.mode]}`;

function setRow(row, index, block, group) {
  const mode = block.exercise.mode;
  const kind = row.kind === 'warm' ? 'Warm-up' : 'Working set';
  const number = block.rows.slice(0,index+1).filter(item => item.kind === row.kind).length;
  const count = `${kind} ${number}`;
  const base = `data-block="${group}" data-row="${index}"`;
  const field = (key,label, max, step, inputmode) => `<label><small>${label}</small><input type="number" min="0"
    max="${max}" step="${step}" inputmode="${inputmode}" ${base} data-set-value="${key}" aria-label="${count} ${label}"
    value="${row[key] == null ? '' : round(row[key],3)}"></label>`;
  return `<div class="workout-set"><div class="row"><strong>${count}</strong><label class="set-check">
    <input type="checkbox" ${base} data-set-done ${isPerformed(row,mode) ? 'checked' : ''} aria-label="Complete ${count}"> Done</label></div>
    <div class="set-fields">${mode === 'bodyweight' ? '' : field('load',mode === 'assisted' ? `Assist (${block.exercise.unit})` : `Load (${block.exercise.unit})`,10000,'any','decimal')}
      ${field('reps','Reps',1000,1,'numeric')}${field('rir','RIR',20,1,'numeric')}</div>
    <div class="actions">
      ${block.rows.slice(0,index).some(item => item.kind === row.kind) ? `<button type="button" ${base} data-workout-action="copy">Copy previous</button>` : ''}
      <button type="button" ${base} data-workout-action="remove" aria-label="Remove ${count}">Remove</button>
    </div>
  </div>`;
}

function exerciseCard(block, i, history) {
  const exercise = block.exercise;
  const sessions = history.get(strengthKey(exercise)) ?? [];
  const previous = sessions.findLast(session => session.rows.length);
  const mode = exercise.mode;
  const unit = exercise.unit;
  const done = workingSets(block).length;
  const summary = block.skipped ? 'Skipped' : block.retired ? 'Earlier setup' : `${done}/${block.planned} working sets`;
  const copied = block.exercise.id.startsWith('custom:');
  const cue = copied ? 'Use a controlled, comfortable range. Keep the prescribed effort and review your setup before adding load.' : exercise.cue;
  return `<details class="exercise-card" id="exercise-${i}"><summary>
      <div><strong>${esc(exercise.name)}</strong><small>${summary} · ${band(exercise.minSets,exercise.maxSets)} × ${band(exercise.min,exercise.max)} · ${band(exercise.minRir,exercise.maxRir)} RIR</small></div>
    </summary>
    <p><small>${loads[mode]}${exercise.setup ? ' · ' + esc(exercise.setup) : ''}</small></p>
    <p>${esc(cue)}</p>
    <p><small>${previous ? `Previous working session · ${previous.date}<br>${previous.rows.map(row => performance(row,unit,mode)).join(', ')}`
      : 'No previous working sets for this exercise and setup.'}</small></p>
    ${overloadReady(sessions,exercise) && !block.skipped && block.comfort !== 'limiting' ? '<p><small>Both recent sessions reached the upper rep range at the target effort with comfortable movement. If it still feels comfortable, consider the smallest available increase. Keep the target reps in reserve.</small></p>' : ''}
    ${!block.retired ? `<details id="exercise-options-${i}"><summary>Exercise, machine and units</summary>
      <form data-exercise-form="${i}">
        <label>Substitute exercise<input type="text" name="name" maxlength="80" placeholder="${esc(exercise.prescribedName ?? exercise.name)}" value="${copied ? esc(exercise.name) : ''}"></label>
        <label>Machine or setup<input type="text" name="setup" maxlength="80" placeholder="E.g. cable station by the door" value="${esc(exercise.setup)}"></label>
        <small>Use a distinct label for each machine or setup you want tracked separately.</small>
        <label class="field">Load convention <select name="mode">${Object.entries(loads).map(([key,value]) =>
          `<option value="${key}" ${mode===key?'selected':''}>${value}</option>`).join('')}</select></label>
        <label class="field">Weight unit <select name="unit"><option ${unit==='lb'?'selected':''}>lb</option><option ${unit==='kg'?'selected':''}>kg</option></select></label>
        <button type="submit">Apply exercise setup</button>
      </form>
    </details>` : ''}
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

export function workoutLog(workout, plan, history) {
  if (!workout) return `<div class="actions"><button type="button" data-workout-action="start">Start workout log</button></div>
    <ul>${plan.exercises.map(ex => `<li>${esc(ex.name)} · ${band(ex.minSets,ex.maxSets)} × ${band(ex.min,ex.max)} reps</li>`).join('')}</ul>`;
  const {completed,planned,credited} = workoutCounts(workout);
  const duration = Number.isFinite(workout.durationMs) ? Math.max(1,Math.ceil(workout.durationMs/60000)) : null;
  return `<div class="workout-log">
    <p><strong>${completed} of ${planned} planned working sets done</strong>
      ${credited !== completed ? `<small> · ${completed - credited} extra</small>` : ''}
      ${workout.result ? ` · ${workout.result === 'partial' ? 'Partial workout' : 'Workout complete'}` : ''}</p>
    ${workout.startedAt || workout.finishedAt ? `<p><small>${workout.startedAt ? 'Started ' + time(workout.startedAt) : ''}
      ${workout.finishedAt ? (workout.startedAt ? ' · ' : '') + 'Finished ' + time(workout.finishedAt) : ''}
      ${duration ? ' · ' + duration + ' min' : ''}</small></p>` : ''}
    ${workout.blocks.map((block,i) => exerciseCard(block,i,history)).join('')}
    <div class="actions">${workout.result ? '<button type="button" data-workout-action="reopen">Reopen workout</button>'
      : `<button id="workout-finish" type="button" data-workout-action="finish">${credited < planned ? 'Finish early · record partial' : 'Finish workout'}</button>`}</div>
  </div>`;
}

export function strengthView(history, selected) {
  const options = [...history.entries()].sort((a,b) => identity(a[1].at(-1).exercise).localeCompare(identity(b[1].at(-1).exercise)));
  const key = history.has(selected) ? selected : options[0]?.[0];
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
  return `<article><details id="strength-history"><summary><strong>Strength</strong></summary>
    ${exercise ? `<label>Exercise<select data-strength-select aria-label="Exercise history">${options.map(([id,records]) =>
      `<option value="${esc(id)}" ${id===key?'selected':''}>${esc(identity(records.at(-1).exercise))}</option>`).join('')}</select></label>
    ${max !== null ? `<p><strong>${chartLabel}</strong> · ${round(max,2)} ${chartUnit}</p>` : ''}
    ${volume !== null ? `<p>Total working volume · ${round(volume,2)} ${volumeUnit}</p>` : '<p><small>Working sets and reps are shown for this load convention.</small></p>'}
    ${max !== null ? chart(metrics.map(record => ({date:record.date,value:record.highest})),chartLabel,chartUnit) : ''}
    ${sessions.slice().reverse().map(session => {
      const sessionVolume = sessionLoads(session,unit)?.volume;
      return `<section class="measurement-record"><div class="row"><strong>${session.date} · ${session.rows.length} working sets</strong>
        <button type="button" data-workout-date="${session.date}">Open workout</button></div>
        ${session.rows.length ? `<p>${session.rows.map(row => performance(row,unit,mode)).join('<br>')}</p>` : ''}
        ${session.warmups.length ? `<p><small>Warm-up · ${session.warmups.map(row => performance(row,unit,mode)).join(', ')}</small></p>` : ''}
        ${Number.isFinite(sessionVolume) ? `<p><small>Session volume · ${round(sessionVolume,2)} ${volumeUnit}</small></p>` : ''}
        ${session.blocks.map(block => block.note ? `<p class="record-note">${esc(block.note)}</p>` : '').join('')}
        ${session.blocks.map(block => block.skipped ? `<p><small>Skipped${block.skipReason ? ' · ' + esc(block.skipReason) : ''}</small></p>` : '').join('')}
      </section>`;
    }).join('')}` : '<p>Completed working sets will appear here.</p>'}
  </details></article>`;
}

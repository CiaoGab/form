import {esc} from './meal-view.mjs';
import {clockLabel, activityCard, exerciseSetup} from './training-view.mjs';
import {loads, round, overloadReady, strengthKey, workoutCounts} from './training.mjs';
import {preferSheetPerformance, sheetWorkingSets} from './adaptive-training.mjs';
import {adjacentWorkoutRound, groupName, roundEntries, workoutGroups, workoutRound} from './workout-rounds.mjs';

function roundButton(label,location,extra='') {
  return location ? `<button type="button" data-round-group="${esc(location.group.key)}" data-round-number="${location.round}" ${extra}>${label}</button>` : '';
}

export function workoutProgress(workout) {
  const {planned,completed,credited}=workoutCounts(workout);
  const activities=workout.blocks.filter(block=>block.activity);
  const done=activities.filter(block=>block.activity.completedAt!=null).length;
  return {total:planned+activities.length,done:credited+done,planned,completed,credited,activities:activities.length,activityDone:done};
}

export function workoutHeader(workout,panel,now=Date.now()) {
  const {total,done,planned,completed,credited}=workoutProgress(workout);
  return `<header class="session-strip">
    <div class="session-header">
      <button type="button" class="text-button session-icon" data-training-panel="dashboard" aria-label="Exit to training schedule" title="Save and return to schedule">‹</button>
      <h1>${esc(workout.title)}</h1>
      <details class="workout-menu" id="active-workout-menu"><summary aria-label="Workout menu">•••</summary>
        <div class="workout-menu-items">
          <button type="button" data-training-panel="overview">Workout overview</button>
          <button type="button" data-training-panel="dashboard">Save and exit workout</button>
          <button type="button" data-workout-action="finish">${done===total ? 'Finish workout' : 'Finish as partial'}</button>
        </div>
      </details>
    </div>
    <div class="session-stats"><strong><span class="sr-only">Elapsed </span><time data-workout-clock>${clockLabel(Math.max(0,Math.floor((now-(workout.startedAt ?? now))/1000)))}</time>
      <span aria-hidden="true"> · </span>${credited}/${planned} sets${completed>credited ? ` <small>+${completed-credited} extra</small>` : ''}</strong>
      ${workout.restUntil>now && panel!=='round' ? `<strong class="rest-inline">Rest <span data-rest-clock>${clockLabel(Math.ceil((workout.restUntil-now)/1000))}</span></strong>` : ''}
      ${panel==='overview' ? '' : '<button type="button" class="text-button" data-training-panel="overview">Overview</button>'}</div>
    <progress aria-label="Workout progress" max="${total || 1}" value="${done}"></progress>
  </header>`;
}

function roundOverview(workout,groups,current) {
  return `<div class="round-toolbar"><h2>Workout overview</h2><button type="button" data-training-panel="round">Back to round</button></div>
    <ol class="overview-list">${groups.map(group=>`<li>
      <strong>${esc(groupName(group))}</strong>
      ${group.exercises.length>1 ? `<small>${group.exercises.map(item=>esc(item.block.exercise.name)).join(' · ')}</small>` : ''}
      <div class="actions">${Array.from({length:group.rounds},(_,number)=>{
        const ready=roundEntries(group,number).every(item=>item.state!=='pending');
        const active=current?.group.key===group.key && current.round===number;
        return roundButton(group.type==='cardio'||group.type==='mobility' ? 'Open activity' : `Round ${number+1}${ready ? ' ✓' : ''}`,
          {group,round:number},`aria-label="${esc(groupName(group))}${group.type==='cardio'||group.type==='mobility' ? '' : ', round '+(number+1)}" ${active ? 'aria-current="step"' : ''}`);
      }).join('')}</div></li>`).join('')}</ol>
    <label>Workout notes<textarea data-workout-note>${esc(workout.note)}</textarea></label>
    <button type="button" data-training-panel="details">Full set history and editing</button>`;
}

export function completionLabel(exercise,row) {
  return `${row.done ? 'Undo completed set for' : 'Complete set for'} ${exercise.name}${row.kind==='warm' ? ' (warm-up)' : ''}`;
}

function fields(item) {
  const {row,block,index,rowIndex}=item;
  const {exercise}=block;
  const attrs=`data-block="${index}" data-row="${rowIndex}"`;
  const field=(key,label,max,min,step)=>`<label><small>${label}</small><input type="number" inputmode="${step==='any' ? 'decimal' : 'numeric'}"
    aria-label="${esc(exercise.name)} ${label}${row.kind==='warm' ? ' warm-up' : ''}" min="${min}" max="${max}" step="${step}" ${attrs}
    data-set-value="${key}" value="${row[key]==null ? '' : round(row[key],3)}"></label>`;
  return `<div class="workout-set round-inputs" data-round-editor>
    ${exercise.mode==='bodyweight' ? '' : field('load',`${exercise.mode==='assisted' ? 'Assist' : 'Weight'} (${exercise.unit})`,10000,0,'any')}
    ${field('reps','Reps',1000,1,1)}${field('rir','RIR',20,0,1)}
    <button type="button" class="set-log ${item.state==='done' || row.done ? 'logged' : ''}" data-round-action="log" ${attrs}
      aria-label="${esc(completionLabel(exercise,row))}" aria-pressed="${Boolean(row.done)}"><span aria-hidden="true">✓</span></button>
  </div>`;
}

function setPerformance(row,exercise) {
  const values=[];
  if (row.load!=null && exercise.mode!=='bodyweight') values.push(`${round(row.load,3)} ${esc(row.unit ?? exercise.unit)}`);
  if (row.reps!=null) values.push(`${row.reps} reps`);
  if (row.rir!=null) values.push(`${row.rir} RIR`);
  return values.join(' · ');
}

function roundExercise(item,history,library,reviewing=false) {
  const {block,index,state,row}=item;
  const {exercise}=block;
  const sessions=history.get(strengthKey(exercise)) ?? [];
  const rx=block.prescription;
  const min=rx ? rx.minReps : exercise.min;
  const max=rx ? rx.maxReps : exercise.max;
  const rir=rx ? rx.targetRir : exercise.minRir;
  const target=min===max || max==null ? min : min==null ? max : `${min}–${max}`;
  const recommendation=state==='pending' && block.comfort!=='limiting' && overloadReady(sessions,exercise);
  const isExtra=row && block.rows.filter(set=>set.kind==='work').indexOf(row)>=block.planned;
  const earlier=sessions.findLast(session=>session.rows.length);
  const sheet=sheetWorkingSets(block.previousPerformance,exercise.mode);
  const prior=sheet.length && preferSheetPerformance(block.previousPerformance,earlier) ? sheet : earlier?.rows;
  const ordinal=row ? block.rows.filter(set=>set.kind==='work').indexOf(row) : -1;
  const previous=prior?.[ordinal] ?? prior?.at(-1);
  return `<section class="round-exercise ${state==='done' ? 'is-logged' : ''}" data-round-exercise="${index}">
    <div class="exercise-heading">
      ${item.identifier ? `<span class="exercise-identifier">${esc(item.identifier)}</span>` : ''}
      <div><h3>${esc(exercise.name)}</h3><small class="set-target">${state==='skipped' ? 'Skipped' : state==='unassigned' ? 'No set this round' :
        `${isExtra ? 'Extra set · ' : ''}${target ?? '—'} reps · ${rir==null ? 'RIR open' : rir+' RIR'} · ${esc(loads[exercise.mode] ?? '')}`}</small></div>
      ${block.retired ? '<small>Earlier setup</small>' : reviewing ? '' : `<details class="exercise-menu" id="round-options-${index}">
        <summary aria-label="Options for ${esc(exercise.name)}">•••</summary>
        <section><div class="actions">
          <button type="button" data-workout-action="warm" data-block="${index}">Add warm-up</button>
          <button type="button" data-workout-action="work" data-block="${index}">Add extra set</button>
          <button type="button" data-round-action="skip-exercise" data-block="${index}">${block.skipped ? 'Restore exercise' : 'Skip exercise'}</button>
          ${row && !row.done && !block.skipped ? `<button type="button" data-round-action="skip-set" data-block="${index}" data-row="${item.rowIndex}">${row.roundSkipped ? 'Restore set' : 'Skip this set'}</button>` : ''}
        </div>
        <label class="field">Joint comfort <select data-exercise-comfort="${index}">
          <option value="">Unrecorded</option><option value="comfortable" ${block.comfort==='comfortable' ? 'selected' : ''}>Comfortable</option>
          <option value="limiting" ${block.comfort==='limiting' ? 'selected' : ''}>Limiting discomfort</option>
        </select></label>
        ${exerciseSetup(block,index,library)}
        ${recommendation ? '<p class="recommendation">Ready to try a small load increase if comfortable.</p>' : ''}
        ${block.skipped ? `<label>Reason (optional)<input type="text" data-skip-reason="${index}" maxlength="200" value="${esc(block.skipReason)}"></label>` : ''}
        <label>Exercise notes<textarea data-exercise-note="${index}">${esc(block.note)}</textarea></label>
        </section></details>`}
    </div>
    ${row && (state==='done' || state==='pending' && !reviewing) ? fields(item) : ''}
    ${previous ? `<small class="previous-set">Previous · ${setPerformance(previous,exercise)}${row?.suggestion && state==='pending' && !reviewing ? ' <span data-set-suggestion>· Suggested</span>' : ''}</small>` : ''}
    ${item.warmups.length ? `<details class="warm-up-list" id="round-warmups-${index}"><summary>Warm-ups · ${item.warmups.length}</summary>
      ${item.warmups.map(warm=>fields(warm)).join('')}</details>` : ''}
  </section>`;
}

export function activeRoundView({workout,history,library,panel,review,now=Date.now()}) {
  const groups=workoutGroups(workout);
  const current=workoutRound(workout,groups);
  if (!current) return '';
  const reviewing=panel==='review';
  const reviewGroup=reviewing ? groups.find(item=>item.key===review?.key) : null;
  const {group,round:number}=reviewGroup ? {group:reviewGroup,round:review.round} : current;
  const next=adjacentWorkoutRound(workout,1,true);
  const {planned,credited,activities,activityDone}=workoutProgress(workout);
  const allDone=credited>=planned && activityDone===activities;
  const finish=allDone ? '<button id="workout-finish" class="primary-button" type="button" data-workout-action="finish">Finish workout</button>' : '';
  const rest=workout.restUntil>now && !reviewing;
  const grouped=group.type==='superset' || group.type==='triset';
  const timed=group.type==='cardio' || group.type==='mobility';
  return panel==='overview' ? roundOverview(workout,groups,current)
    : rest ? `<section class="rest-screen" aria-label="Rest timer"><p class="eyebrow">Between rounds</p>
      <h2 tabindex="-1" data-rest-clock>${clockLabel(Math.ceil((workout.restUntil-now)/1000))}</h2>
      <progress data-rest-progress aria-label="Rest remaining" max="${workout.restTotalSeconds ?? Math.max(group.restSeconds,Math.ceil((workout.restUntil-now)/1000))}" value="${Math.ceil((workout.restUntil-now)/1000)}"></progress>
      <div class="rest-controls">
        <button type="button" data-rest-adjust="-15" aria-label="Subtract 15 seconds">−15s</button>
        <button type="button" class="primary-button" data-round-action="end-rest">End rest</button>
        <button type="button" data-rest-adjust="15" aria-label="Add 15 seconds">+15s</button>
      </div>
      ${next ? `<section class="up-next"><h3>Next · ${esc(groupName(next.group))}${next.group.rounds>1 ? ' · Round '+(next.round+1) : ''}</h3>
        <ul>${roundEntries(next.group,next.round).filter(item=>item.state==='pending').map(item=>`<li><strong>${item.identifier ? esc(item.identifier)+' · ' : ''}${esc(item.block.exercise.name)}</strong>
          <small>${item.row && setPerformance(item.row,item.block.exercise) ? (item.row.suggestion ? 'Suggested · ' : 'Entered · ')+setPerformance(item.row,item.block.exercise) : item.timed ? 'Activity' : 'No suggestion'}</small></li>`).join('')}</ul></section>`
        : '<p>Ready to finish when you are.</p>'}
      <button type="button" class="text-button" data-training-panel="review-current">Review completed sets</button></section>`
    : `<div class="round-toolbar"><div><p class="eyebrow">${reviewing ? 'Set review' : timed ? esc(group.type) : grouped ? 'Group '+(groups.indexOf(group)+1)+' of '+groups.length : 'Standalone'}</p>
      <h2>${grouped ? esc(groupName(group)) : timed ? 'Activity' : 'Working sets'}</h2></div>
      ${!timed ? `<div class="round-picker" role="group" aria-label="Select round">${Array.from({length:group.rounds},(_,i)=>
        roundButton(i+1,{group,round:i},`aria-label="Round ${i+1}" ${i===number ? 'aria-current="step"' : ''}`)).join('')}</div>` : ''}</div>
      ${roundEntries(group,number).map(item=>timed ? activityCard(item.block,item.index,true) : roundExercise(item,history,library,reviewing)).join('')}
      <div class="round-navigation">
        ${reviewing ? '<button type="button" data-training-panel="round">Back to active workout</button>' :
          roundButton('‹ Previous',adjacentWorkoutRound(workout,-1))+roundButton('Next ›',adjacentWorkoutRound(workout,1))+finish}
      </div>`;
}

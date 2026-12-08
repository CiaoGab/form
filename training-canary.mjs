import {queueWorkout} from './adaptive-training.mjs';
import {esc} from './meal-view.mjs';
import {clockLabel} from './training-view.mjs';
import {workoutSummary} from './training.mjs';
import {trainingCanonicalJson, trainingSyncMaxBytes, validateTrainingSnapshot} from './training-sync-contract.mjs';
import {recordTrainingAcknowledgement, trainingAcknowledgedSequence, trainingUploads} from './training-uploader.mjs';

const selectionKey = 'form-production-sync-canary';
const equal = (a,b) => trainingCanonicalJson(a) === trainingCanonicalJson(b);

export function eligibleCanarySnapshots(db,storage) {
  return Object.entries(db.days ?? {}).flatMap(([date,day])=>{
    const workout = day?.workout;
    if (!workout?.sessionId || workout.date!==date || !workout.finishedAt || workout.result!=='complete' ||
        trainingAcknowledgedSequence(storage,workout.sessionId)) return [];
    const existing = db.trainingOutbox?.entries?.[workout.sessionId];
    const sequence = existing?.sequence ?? (db.trainingOutbox?.sequences?.[workout.sessionId] ?? 0)+1;
    try {
      const copy = structuredClone(workout);
      const temporary = {};
      queueWorkout(temporary,copy,sequence-1);
      const entry = temporary.trainingOutbox.entries[workout.sessionId];
      if (!equal(copy,workout) || (existing && !equal(existing,entry)) ||
          validateTrainingSnapshot(entry) ||
          !(entry.sets.some(set=>set.kind==='work') || entry.activities.some(activity=>activity.completedAt!==null)) ||
          new TextEncoder().encode(JSON.stringify(entry)).length>trainingSyncMaxBytes) return [];
      return [entry];
    } catch { return []; }
  }).sort((a,b)=>b.session.date.localeCompare(a.session.date));
}

async function digest(entry) {
  const bytes = new TextEncoder().encode(trainingCanonicalJson(entry));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function request(action,token,entry) {
  const response = await fetch(trainingUploads.worker+'/training/'+action,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(entry),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),
  });
  const data = await response.json();
  return {status:response.status,data};
}

const ackMatches = (data,entry) => data?.ok===true && data.sessionId===entry.session.sessionId &&
  data.mutationId===entry.mutationId && data.acceptedSequence===entry.sequence;

function requestError(result) {
  if (result.status===0) return 'The request timed out or lost its connection. Retry the same snapshot.';
  if (result.status===401) return 'The saved device credential was rejected.';
  switch (result.data?.error?.code) {
    case 'writes_disabled': return 'Production writes are disabled.';
    case 'canary_restricted': return 'This snapshot has not been authorized for the production canary.';
    case 'canary_verification_failed': return 'The workbook readback did not match the selected snapshot.';
    default: return 'Production did not return the expected result.';
  }
}

function summary(entry) {
  const exercises = new Set([...entry.sets,...entry.activities].map(item=>item.exerciseId)).size;
  const count = (number,singular,plural)=>`${number} ${number===1 ? singular : plural}`;
  return [entry.session.date,count(exercises,'exercise','exercises'),
    count(entry.sets.length,'set','sets'),count(entry.activities.length,'activity','activities')].join(' · ');
}

function performanceSummary(performance) {
  if (!performance) return [];
  const {planned,completed,skipped,adherence,activitySeconds}=performance;
  return [
    `Completed working sets: ${completed} · ${planned} prescribed`,
    `Skipped sets: ${skipped}`,
    adherence==null ? '' : `Prescription adherence: ${adherence}%`,
    `Actual cardio: ${clockLabel(activitySeconds.cardio)} · Mobility: ${clockLabel(activitySeconds.mobility)}`,
  ].filter(Boolean);
}

function report(state) {
  const {entry,sha256,acks,message,verified} = state;
  return [
    'FORM Production Sync Canary',summary(entry),`Workout status: ${entry.session.status}`,
    ...performanceSummary(state.performance),
    `Session ID: ${entry.session.sessionId}`,
    `Mutation ID: ${entry.mutationId}`,`Sequence: ${entry.sequence}`,
    `Plan revision: ${entry.session.planSnapshot.revision ?? '(none)'}`,`Snapshot SHA-256: ${sha256}`,
    `Matching acknowledgements: ${acks}`,`Revision and workout history: ${verified ? 'Verified' : 'Pending'}`,
    `Duplicate protection: ${verified ? 'Verified, one mutation receipt' : 'Pending'}`,message,
    'Automatic sync: disabled',
  ].filter(Boolean).join('\n');
}

export function productionCanary({storage,readDb,getToken,root,locks,send=request,
  confirmSend=message=>window.confirm(message),copyText=text=>navigator.clipboard.writeText(text),onVerified=()=>{}}) {
  let busy=false, notice='', showReport=false;
  function read() {
    try { return JSON.parse(storage.getItem(selectionKey)); } catch { return null; }
  }
  const write = state=>storage.setItem(selectionKey,JSON.stringify(state));
  async function exchange(action,token,entry) {
    try { return await send(action,token,entry); }
    catch { return {status:0}; }
  }
  function html() {
    const state = read();
    const options = state?.attempted ? [] : eligibleCanarySnapshots(readDb(),storage);
    const paired = Boolean(getToken());
    return `<article data-production-canary><h2>Production Sync Canary</h2>
      <p>Test an approved completed workout from this device. Automatic sync is off.</p>
      ${!paired ? '<p>The saved device credential is required to submit.</p>' : ''}
      ${state?.attempted ? '' : options.length ? `<label>Workout
        <select data-canary-select ${busy ? 'disabled' : ''}>
          <option value="">Choose one workout</option>
          ${options.map(entry=>`<option value="${esc(entry.session.sessionId)}" ${entry.session.sessionId===state?.entry.session.sessionId ? 'selected' : ''}>${esc(entry.session.date+' · '+entry.session.planSnapshot.title)}</option>`).join('')}
        </select></label>` : '<p>No eligible unsynchronized workouts on this device.</p>'}
      ${state ? `<p>${esc(summary(state.entry))}</p>
        ${state.performance ? `<p><small>${performanceSummary(state.performance).map(esc).join('<br>')}</small></p>` : ''}
        <p><small>Snapshot SHA-256 <code style="overflow-wrap:anywhere">${esc(state.sha256)}</code></small></p>
        <div class="row">
          ${!state.verified ? `<button type="button" data-canary-action="submit" ${busy || !paired ? 'disabled' : ''}>${state.acks===2 ? 'Verify workbook' : state.attempted ? 'Retry selected workout' : 'Submit selected workout'}</button>` : ''}
          <button type="button" data-canary-action="copy" ${busy ? 'disabled' : ''}>Copy Test Results</button>
          ${state.verified ? `<button type="button" data-canary-action="next" ${busy ? 'disabled' : ''}>Prepare next workout</button>` : ''}
        </div>` : ''}
      <p role="status">${esc(notice || state?.message || (state ? 'Waiting for production authorization for this snapshot.' : ''))}</p>
      ${state && showReport ? `<label>Test results <textarea data-canary-results rows="9" readonly>${esc(report(state))}</textarea></label>` : ''}
    </article>`;
  }
  function render() {
    const section = root();
    if (section) section.outerHTML=html();
  }
  async function run(operation) {
    if (busy) return;
    busy=true;
    notice='';
    try {
      const task = async ()=>{
        render();
        await operation();
      };
      if (locks) await locks.request(selectionKey,task);
      else await task();
    } catch {
      notice='The canary could not finish. Retry the selected snapshot when available.';
    } finally {
      busy=false;
      render();
    }
  }
  function select(id) {
    return run(async ()=>{
      if (read()?.attempted) return;
      showReport=false;
      if (!id) { storage.removeItem(selectionKey); return; }
      const db=readDb();
      const entry = eligibleCanarySnapshots(db,storage).find(item=>item.session.sessionId===id);
      if (!entry) { notice='That workout is no longer eligible.'; return; }
      write({entry,sha256:await digest(entry),acks:0,performance:workoutSummary(db.days[entry.session.date].workout)});
    });
  }
  function next() {
    return run(async ()=>{
      if (!read()?.verified) return;
      showReport=false;
      storage.removeItem(selectionKey);
    });
  }
  function submit() {
    const selected = read();
    if (!selected || selected.verified || busy || !getToken()) return;
    if (selected.acks<2 && !confirmSend(`Submit the selected production workout and replay the same snapshot once?\n\n${summary(selected.entry)}`)) return;
    return run(async ()=>{
      const state = read();
      const token = getToken();
      if (!token || !state || state.verified || state.sha256!==selected.sha256) return;
      const entry = state.entry;
      if (!state.attempted && !eligibleCanarySnapshots(readDb(),storage).some(item=>equal(item,entry))) {
        notice='This workout changed. Select it again to prepare a fresh preview.';
        return;
      }
      state.attempted=true;
      state.message='';
      write(state);
      while (state.acks<2) {
        if (token!==getToken()) { notice='The saved device credential changed.'; return; }
        const result = await exchange('session-sync',token,entry);
        if (result.status!==200 || !ackMatches(result.data,entry)) {
          state.message=requestError(result);
          write(state);
          return;
        }
        state.acks++;
        write(state);
      }
      if (token!==getToken()) { notice='The saved device credential changed.'; return; }
      const result = await exchange('canary-verify',token,entry);
      const proof = result.data;
      if (result.status!==200 || !ackMatches(proof,entry) || proof.digest!==state.sha256 ||
          proof.revision!==entry.session.planSnapshot.revision || proof.historyVerified!==true || proof.receiptCount!==1) {
        state.message=requestError(result);
      } else {
        state.verified=true;
        const current = eligibleCanarySnapshots(readDb(),storage).find(item=>item.session.sessionId===entry.session.sessionId);
        if (token===getToken() && current && equal(current,entry)) {
          recordTrainingAcknowledgement(storage,entry);
          state.message='Verified. This workout is acknowledged on this device.';
        } else state.message='Verified in production. The current local workout was left as saved.';
      }
      write(state);
      if (state.verified) onVerified();
    });
  }
  async function copy() {
    const state = read();
    if (!state) return;
    try {
      await copyText(report(state));
      notice='Test results copied.';
    } catch {
      showReport=true;
      notice='Select and copy the test results below.';
    }
    render();
    root()?.querySelector('[data-canary-results]')?.select();
  }
  return {html,select,submit,copy,next};
}

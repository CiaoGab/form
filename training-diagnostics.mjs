import {esc} from './meal-view.mjs';

const worker = 'https://form-notifications.ciaogab.workers.dev';
const workoutDate = '2026-12-07';
const workoutName = 'Upper A — Strength';
const exerciseTypes = new Map([
  ['incline-db-press', 'strength'],
  ['chest-supported-row', 'strength'],
  ['wide-grip-pulldown', 'strength'],
  ['cable-fly', 'strength'],
  ['cable-lateral-raise', 'strength'],
  ['rope-pushdown', 'strength'],
  ['incline-db-curl', 'strength'],
  ['moderate-cardio', 'cardio'],
  ['upper-mobility', 'mobility'],
]);
const endpoints = [
  ['health'],
  ['today', {}],
  ['workout', {date: workoutDate}],
  ['history', {exerciseId: 'incline-db-press'}],
  ['library', {}],
  ['schedule', {}],
];

function* fields(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    yield [key.toLowerCase().replace(/[^a-z]/g, ''), child];
    yield* fields(child);
  }
}

function blockType(block) {
  const metadata = [...Object.entries(block ?? {}), ...Object.entries(block?.exercise ?? {})];
  for (const [key, value] of metadata) {
    if (!/^(type|category|kind|blocktype|exercisetype|musclegroup)$/.test(key.toLowerCase().replace(/[^a-z]/g, ''))) continue;
    const type = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (type === 'strength' || type === 'cardio' || type === 'mobility') return type;
  }
  // Schedule additions and template rows can be identified by their Exercise Library IDs.
  return [block?.exerciseId, block?.exercise_id, block?.exercise?.id, block?.exercise?.exerciseId, block?.id]
    .map(id => exerciseTypes.get(id)).find(Boolean);
}

function validBlockMix(count, types) {
  return count === 9 && types.strength === 7 && types.cardio === 1 && types.mobility === 1;
}

async function inspectWorkout(data) {
  const plan = data.data?.workout ?? data.workout ?? data.data ?? data;
  const entries = [...fields(plan)];
  const responseFields = [...fields(data)];
  const blocks = [data.data?.exercises, plan.exercises, plan.blocks, plan.trainingBlocks, plan.workoutBlocks]
    .find(Array.isArray);
  const blockTypes = {strength: 0, cardio: 0, mobility: 0};
  for (const block of blocks ?? []) {
    const type = blockType(block);
    if (type) blockTypes[type]++;
  }
  const historicalPerformance = responseFields.some(([key, value]) =>
    /history|performance|previous|^last$|lastsession|lastperformed|lastlogged|lastsets|recentsets/.test(key) &&
    [...fields(value)].some(([field, metric]) =>
      /^(load|weight|loadlb|loadkg|weightlb|weightkg|reps|repetitions|rir)$/.test(field) &&
      (typeof metric === 'number' || (typeof metric === 'string' && metric.trim() !== '')) &&
      Number.isFinite(Number(metric))));
  const revision = [...entries, ...responseFields].find(([key, value]) =>
    /^(revision(hash|id)?|(plan|workout)(revision(hash|id)?|hash))$/.test(key) &&
    typeof value === 'string' && /^[\w+/=-]{8,128}$/.test(value))?.[1];
  // Fingerprint the opaque revision without exposing the upstream value.
  const digest = revision ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(revision)) : null;
  return {
    titleMatches: entries.some(([key, value]) => /^(name|title|(workout|plan)(name|title))$/.test(key) && value === workoutName),
    blockCount: blocks?.length ?? null,
    blockTypes,
    historicalPerformance,
    fingerprint: digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') : null,
  };
}

async function checkEndpoint(route, body, token) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 15000);
  const fail = detail => ({route, pass: false, detail});
  try {
    const headers = {Authorization: 'Bearer ' + token};
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(worker + '/training/' + route, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers,
      redirect: 'error', cache: 'no-store', signal: abort.signal,
    });
    if (!response.ok) return fail(response.status === 401 ? 'HTTP 401 · Saved token rejected' : 'HTTP ' + response.status);

    const data = await response.json();
    if (!data || typeof data !== 'object' || data.ok === false || data.success === false ||
        data.error || data.status === 'error' || (route === 'health' && data.ok !== true)) {
      return fail('Unexpected response');
    }
    const serialized = JSON.stringify(data);
    if (serialized.includes(JSON.stringify(token).slice(1, -1)) ||
        /"(?:api[_-]?key|form_api_key|device[_-]?token)"\s*:/i.test(serialized) ||
        [...response.headers].some(([key, value]) => /^(authorization|x-api-key)$/i.test(key) || value.includes(token))) {
      return fail('Response contained credential material');
    }
    if (route !== 'workout') return {route, pass: true, detail: 'HTTP ' + response.status};

    const workout = await inspectWorkout(data);
    const pass = workout.titleMatches && validBlockMix(workout.blockCount, workout.blockTypes) &&
      workout.historicalPerformance && Boolean(workout.fingerprint);
    return {route, pass, detail: pass ? 'HTTP ' + response.status : 'Workout validation failed', workout};
  } catch (error) {
    return fail(abort.signal.aborted ? 'Request timed out' : error instanceof SyntaxError ? 'Invalid JSON response' : 'Could not complete request');
  } finally {
    clearTimeout(timeout);
  }
}

export function checkTrainingEndpoints(token) {
  return Promise.all(endpoints.map(([route, body]) => checkEndpoint(route, body, token)));
}

function workoutLines({titleMatches, blockCount, blockTypes, historicalPerformance, fingerprint}) {
  const breakdown = `${blockTypes.strength} strength, ${blockTypes.cardio} cardio, ${blockTypes.mobility} mobility`;
  return [
    `Workout name: ${titleMatches ? 'PASS' : 'FAIL'} · Expected ${workoutName}`,
    `Training blocks: ${validBlockMix(blockCount, blockTypes) ? 'PASS' : 'FAIL'} · ${blockCount ?? 'Unavailable'} of 9` +
      (blockCount === null ? '' : ` (${breakdown})`),
    `Historical performance: ${historicalPerformance ? 'PASS' : 'FAIL'}`,
    `Revision fingerprint: ${fingerprint ?? 'Unavailable'}`,
  ];
}

function reportText(results) {
  const workout = results.find(result => result.route === 'workout').workout;
  return ['FORM Training API Diagnostics', `Workout date: ${workoutDate}`,
    ...results.map(({route, pass, detail}) => `/training/${route}: ${pass ? 'PASS' : 'FAIL'} · ${detail}`),
    ...(workout ? workoutLines(workout) : []),
  ].join('\n');
}

export function trainingDiagnostics() {
  let running = false;
  let results;
  let status = '';
  const statusNode = () => document.getElementById('training-diagnostics-status');

  function resultMarkup() {
    if (!results) return '';
    const workout = results.find(result => result.route === 'workout').workout;
    return `<table aria-label="Training endpoint results">
      <thead><tr><th scope="col">Endpoint</th><th scope="col">Result</th></tr></thead>
      <tbody>${results.map(({route, pass, detail}) => `<tr><th scope="row">/training/${route}</th>
        <td><strong>${pass ? 'PASS' : 'FAIL'}</strong><br><small>${esc(detail)}</small></td></tr>`).join('')}</tbody>
      </table>${workout ? `<h3>December 7, 2026 workout</h3>
        <ul>${workoutLines(workout).map(line => `<li style="overflow-wrap:anywhere">${esc(line)}</li>`).join('')}</ul>` : ''}`;
  }

  function update() {
    const section = document.getElementById('training-diagnostics');
    if (!section) return;
    section.querySelector('[data-action="run-training-diagnostics"]').disabled = running;
    section.querySelector('[data-action="copy-training-diagnostics"]').disabled = !results;
    statusNode().textContent = status;
    section.querySelector('[data-training-diagnostics-results]').innerHTML = resultMarkup();
  }

  async function run() {
    if (running) return;
    results = undefined;
    let token;
    try { token = localStorage.getItem('form-notification-token'); } catch {}
    if (!token?.trim()) {
      status = 'No saved device token. Run diagnostics from your paired FORM app.';
      update();
      return;
    }
    running = true;
    status = 'Running six training checks…';
    update();
    try {
      results = await checkTrainingEndpoints(token);
      status = `${results.filter(result => result.pass).length} of ${endpoints.length} checks passed.`;
    } finally {
      running = false;
      update();
    }
  }

  async function copy() {
    if (!results) return;
    const text = reportText(results);
    try {
      await navigator.clipboard.writeText(text);
      status = 'Test results copied.';
      if (statusNode()) statusNode().textContent = status;
    } catch {
      const target = statusNode();
      if (!target) return;
      const area = document.createElement('textarea');
      area.readOnly = true;
      area.setAttribute('aria-label', 'Test results');
      area.value = text;
      target.replaceChildren('Select and copy the test results below.', area);
      area.focus();
      area.select();
    }
  }

  return {
    html: () => `<article><details id="training-diagnostics">
      <summary><strong>Training API Diagnostics</strong></summary>
      <div class="actions">
        <button type="button" data-action="run-training-diagnostics" ${running ? 'disabled' : ''}>Run Training Tests</button>
        <button type="button" data-action="copy-training-diagnostics" ${results ? '' : 'disabled'}>Copy Test Results</button>
      </div>
      <div id="training-diagnostics-status" role="status">${esc(status)}</div>
      <div data-training-diagnostics-results>${resultMarkup()}</div>
    </details></article>`,
    run,
    copy,
  };
}

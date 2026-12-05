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

function describeResponse(data) {
  const shape = new Map();
  const arrays = new Map();
  let truncated = false;
  let visits = 0;
  const valueType = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

  function visit(value, path, depth) {
    if (++visits > 240 || depth > 8) { truncated = true; return; }
    const type = valueType(value);
    if (!shape.has(path)) shape.set(path, new Set());
    shape.get(path).add(type);
    if (type === 'array') {
      const counts = new Map();
      for (const item of value.slice(0, 250)) {
        const label = blockType(item) ?? valueType(item);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const types = [...counts].map(([label, count]) => `${label} × ${count}`).join(', ');
      const summary = `${path} · length ${value.length}${types ? ` · ${types}` : ''}` +
        (value.length > 250 ? ' (first 250 items classified)' : '');
      if (!arrays.has(path)) arrays.set(path, new Set());
      arrays.get(path).add(summary);
      for (const index of new Set([0, Math.floor(value.length / 2), value.length - 1])) {
        if (value.length) visit(value[index], path + '[*]', depth + 1);
      }
    } else if (type === 'object') {
      const entries = Object.entries(value);
      for (const [key, child] of entries.slice(0, 40)) {
        const safe = /^[A-Za-z_][A-Za-z_0-9]{0,39}$/.test(key) &&
          !/token|secret|password|credential|auth|cookie|api.?key/i.test(key);
        visit(child, path + (safe ? '.' + key : '[redacted]'), depth + 1);
      }
      if (entries.length > 40) truncated = true;
    }
  }

  visit(data, '$', 0);
  return {
    arrays: [...arrays.values()].flatMap(lines => [...lines]),
    shape: [...shape].map(([path, types]) => `${path} · ${[...types].join(' | ')}`),
    truncated,
  };
}

async function inspectWorkout(data) {
  const plan = data.data?.workout ?? data.workout ?? data.data ?? data;
  const planPath = data.data?.workout != null ? '$.data.workout' : data.workout != null ? '$.workout'
    : data.data != null ? '$.data' : '$';
  const entries = [...fields(plan)];
  const responseFields = [...fields(data)];
  const [blockPath, blocks] = [
    ['$.data.exercises', data.data?.exercises],
    ...['exercises', 'blocks', 'trainingBlocks', 'workoutBlocks'].map(key => [planPath + '.' + key, plan[key]]),
  ].find(([, value]) => Array.isArray(value)) ?? [];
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
    blockPath: blockPath ?? null,
    responseStructure: describeResponse(data),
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

function structureLines({blockPath, responseStructure}) {
  return [
    `Training block array used by validation: ${blockPath ?? 'Unavailable'}`,
    'Arrays in response',
    ...(responseStructure.arrays.length ? responseStructure.arrays : ['None observed']),
    'Field paths and value types',
    ...responseStructure.shape,
    ...(responseStructure.truncated ? ['Structure limited to a bounded sample.'] : []),
  ];
}

function reportText(results, versions) {
  const workout = results.find(result => result.route === 'workout').workout;
  return ['FORM Training API Diagnostics', ...versions, `Workout date: ${workoutDate}`,
    ...results.map(({route, pass, detail}) => `/training/${route}: ${pass ? 'PASS' : 'FAIL'} · ${detail}`),
    ...(workout ? [...workoutLines(workout), ...structureLines(workout)] : []),
  ].join('\n');
}

export async function refreshApp(serviceWorker, appLocation) {
  const registration = await serviceWorker.getRegistration();
  if (!registration) throw new Error('Missing app service worker');
  await registration.update();
  const candidate = registration.installing ?? registration.waiting ?? registration.active;
  if (!candidate) throw new Error('Missing app service worker');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('App update timed out')), 20000);
    function finish(error) {
      clearTimeout(timeout);
      candidate.removeEventListener('statechange', check);
      serviceWorker.removeEventListener('controllerchange', check);
      if (error) reject(error); else resolve();
    }
    function check() {
      if (candidate.state === 'redundant') finish(new Error('App worker could not activate'));
      else if (candidate.state === 'activated' && serviceWorker.controller === candidate) finish();
    }
    candidate.addEventListener('statechange', check);
    serviceWorker.addEventListener('controllerchange', check);
    check();
  });
  const url = new URL(appLocation.href);
  url.searchParams.set('form-update', String(Date.now()));
  appLocation.replace(url.href);
}

function readWorkerVersion(controller) {
  if (!controller) return Promise.resolve('No active controller');
  return new Promise(resolve => {
    const {port1, port2} = new MessageChannel();
    const timeout = setTimeout(() => finish('Unavailable (worker did not report a version)'), 1500);
    function finish(version) {
      clearTimeout(timeout);
      port1.close();
      resolve(version);
    }
    port1.onmessage = ({data}) => finish(/^form-v[\w.-]{1,60}$/.test(data?.cache ?? '') ? data.cache : 'Unavailable');
    try { controller.postMessage({type: 'FORM_DIAGNOSTICS_VERSION'}, [port2]); }
    catch { finish('Unavailable'); }
  });
}

export function trainingDiagnostics(frontendVersion) {
  let running = false;
  let updating = false;
  let results;
  let status = '';
  let workerVersion = 'Checking…';
  const diagnosticVersion = new URL(import.meta.url).searchParams.get('v') ?? 'Unversioned';
  const statusNode = () => document.getElementById('training-diagnostics-status');
  const versions = () => [`Frontend: ${frontendVersion}`, `Diagnostics: ${diagnosticVersion}`, `Service worker cache: ${workerVersion}`];

  async function refreshVersion() {
    const serviceWorker = navigator.serviceWorker;
    const controller = serviceWorker?.controller;
    const version = await readWorkerVersion(controller);
    if (controller !== serviceWorker?.controller) return;
    workerVersion = version;
    const element = document.querySelector('[data-training-diagnostics-versions]');
    if (element) element.textContent = versions().join(' · ');
  }

  function resultMarkup() {
    if (!results) return '';
    const workout = results.find(result => result.route === 'workout').workout;
    return `<table aria-label="Training endpoint results">
      <thead><tr><th scope="col">Endpoint</th><th scope="col">Result</th></tr></thead>
      <tbody>${results.map(({route, pass, detail}) => `<tr><th scope="row">/training/${route}</th>
        <td><strong>${pass ? 'PASS' : 'FAIL'}</strong><br><small>${esc(detail)}</small></td></tr>`).join('')}</tbody>
      </table>${workout ? `<h3>December 7, 2026 workout</h3>
        <ul>${workoutLines(workout).map(line => `<li style="overflow-wrap:anywhere">${esc(line)}</li>`).join('')}</ul>
        <details><summary>Sanitized workout response structure</summary>
          <pre style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(structureLines(workout).join('\n'))}</pre>
        </details>` : ''}`;
  }

  function update() {
    const section = document.getElementById('training-diagnostics');
    if (!section) return;
    section.querySelector('[data-action="run-training-diagnostics"]').disabled = running || updating;
    section.querySelector('[data-action="copy-training-diagnostics"]').disabled = !results || updating;
    section.querySelector('[data-action="force-training-update"]').disabled = running || updating;
    statusNode().textContent = status;
    section.querySelector('[data-training-diagnostics-results]').innerHTML = resultMarkup();
  }

  async function run() {
    if (running || updating) return;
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
    const text = reportText(results, versions());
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

  async function forceUpdate() {
    if (running || updating) return;
    updating = true;
    status = 'Checking for an app update…';
    update();
    try { await refreshApp(navigator.serviceWorker, location); }
    catch {
      updating = false;
      status = 'Could not update FORM. Check your connection and try again.';
      update();
    }
  }

  return {
    html: () => `<article><details id="training-diagnostics">
      <summary><strong>Training API Diagnostics</strong></summary>
      <p><small data-training-diagnostics-versions>${esc(versions().join(' · '))}</small></p>
      <div class="actions">
        <button type="button" data-action="run-training-diagnostics" ${running || updating ? 'disabled' : ''}>Run Training Tests</button>
        <button type="button" data-action="copy-training-diagnostics" ${results && !updating ? '' : 'disabled'}>Copy Test Results</button>
        <button type="button" data-action="force-training-update" ${running || updating ? 'disabled' : ''}>Force App Update</button>
      </div>
      <div id="training-diagnostics-status" role="status">${esc(status)}</div>
      <div data-training-diagnostics-results>${resultMarkup()}</div>
    </details></article>`,
    run,
    copy,
    forceUpdate,
    refreshVersion,
  };
}

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {checkTrainingEndpoints, refreshApp} from '../training-diagnostics.mjs';

const deviceToken = 'fixture-device-token';
const revision = 'abc123456789';
const workout = {
  name: 'Upper A — Strength',
  revisionHash: revision,
  blocks: [
    {exerciseId: 'incline-db-press', history: [{sets: [{load: 90, reps: 12, rir: 8}]}]},
    {exerciseId: 'chest-supported-row'},
    {exerciseId: 'wide-grip-pulldown'},
    {exerciseId: 'cable-fly'},
    {exerciseId: 'cable-lateral-raise'},
    {exerciseId: 'rope-pushdown'},
    {exerciseId: 'incline-db-curl'},
    {exerciseId: 'moderate-cardio'},
    {exerciseId: 'upper-mobility'},
  ],
};
const appsScriptWorkout = {
  ok: true,
  data: {
    date: '2026-12-07',
    workoutName: workout.name,
    revisionHash: revision,
    exercises: workout.blocks,
  },
};

test('diagnostics reads all six routes and validates the Apps Script data.exercises payload', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => Response.json(
    url.endsWith('/workout') ? appsScriptWorkout : {ok: true},
  ));
  const results = await checkTrainingEndpoints(deviceToken);
  assert.deepEqual(results.map(({route, pass}) => [route, pass]), [
    ['health', true], ['today', true], ['workout', true], ['history', true], ['library', true], ['schedule', true],
  ]);
  const payloads = [undefined, {}, {date: '2026-12-07'}, {exerciseId: 'incline-db-press'}, {}, {}];
  for (const [index, {arguments: [url, options]}] of fetch.mock.calls.entries()) {
    assert.equal(url, 'https://form-notifications.ciaogab.workers.dev/training/' + results[index].route);
    assert.equal(options.method, index === 0 ? 'GET' : 'POST');
    assert.equal(options.body, JSON.stringify(payloads[index]));
    assert.equal(options.headers.Authorization, 'Bearer ' + deviceToken);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
  }
  const {responseStructure, ...summary} = results[2].workout;
  assert.deepEqual(summary, {
    titleMatches: true, blockCount: 9, historicalPerformance: true,
    blockTypes: {strength: 7, cardio: 1, mobility: 1},
    blockPath: '$.data.exercises',
    fingerprint: createHash('sha256').update(revision).digest('hex'),
  });
  assert.ok(responseStructure.arrays.includes('$.data.exercises · length 9 · strength × 7, cardio × 1, mobility × 1'));
  assert.doesNotMatch(JSON.stringify(results), /fixture-device-token|abc123456789/);
});

test('unknown response paths are reported without changing validation or returning workout data', async t => {
  const data = {
    ...appsScriptWorkout.data,
    exercises: undefined,
    resolved: {rows: workout.blocks},
    detail: {'person@example.test': {notes: 'Private workout note', weight: 187.125}},
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ok: true, data}));
  const result = (await checkTrainingEndpoints(deviceToken))[2];
  assert.equal(result.pass, false);
  assert.equal(result.workout.blockPath, null);
  assert.ok(result.workout.responseStructure.arrays.includes('$.data.resolved.rows · length 9 · strength × 7, cardio × 1, mobility × 1'));
  assert.ok(result.workout.responseStructure.shape.includes('$.data.detail[redacted].notes · string'));
  assert.doesNotMatch(JSON.stringify(result), /person@example|Private workout note|187\.125|incline-db-press|abc123456789/);
});

test('Force App Update waits for the new controller and reloads the same app URL', async () => {
  const serviceWorker = Object.assign(new EventTarget(), {controller: new EventTarget()});
  const candidate = Object.assign(new EventTarget(), {state: 'installing'});
  const navigation = [];
  let updated = false;
  serviceWorker.getRegistration = async () => ({
    installing: candidate,
    update: async () => { updated = true; },
  });
  const completion = refreshApp(serviceWorker, {
    href: 'https://example.test/form/?activity=lift#workout',
    replace: url => navigation.push(url),
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updated, true);
  candidate.state = 'activated';
  candidate.dispatchEvent(new Event('statechange'));
  assert.equal(navigation.length, 0);
  serviceWorker.controller = candidate;
  serviceWorker.dispatchEvent(new Event('controllerchange'));
  await completion;
  assert.equal(navigation.length, 1);
  const next = new URL(navigation[0]);
  assert.equal(next.origin + next.pathname, 'https://example.test/form/');
  assert.equal(next.searchParams.get('activity'), 'lift');
  assert.match(next.searchParams.get('form-update'), /^\d+$/);
  assert.equal(next.hash, '#workout');
});

test('a service worker update failure leaves the current page open', async () => {
  const serviceWorker = {getRegistration: async () => ({
    update: async () => { throw new Error('offline'); },
  })};
  await assert.rejects(refreshApp(serviceWorker, {
    replace: () => assert.fail('unexpected navigation'),
  }), /offline/);
});

test('nine exercises fail when the modality mix is wrong or unclassified', async t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  const variations = [
    [{exercise: {id: 'steady-cardio', muscleGroup: 'Cardio'}}, {strength: 7, cardio: 2, mobility: 0}],
    [{exerciseId: 'unknown-activity'}, {strength: 7, cardio: 1, mobility: 0}],
  ];
  for (const [last, expected] of variations) {
    const exercises = [...workout.blocks.slice(0, -1), last];
    fetch.mock.mockImplementation(async () => Response.json({
      ...appsScriptWorkout, data: {...appsScriptWorkout.data, exercises, blocks: workout.blocks},
    }));
    const result = (await checkTrainingEndpoints(deviceToken))[2];
    assert.equal(result.pass, false);
    assert.equal(result.workout.blockCount, 9);
    assert.deepEqual(result.workout.blockTypes, expected);
    assert.equal(result.workout.historicalPerformance, true);
  }
});

test('diagnostics reports a failed workout contract and a changed fingerprint for a different revision', async t => {
  const revised = {
    name: 'Upper A Strength', revisionHash: 'abc123456790',
    blocks: Array.from({length: 8}, () => ({minReps: 12, history: {sets: 2}})),
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ok: true, workout}));
  const original = (await checkTrainingEndpoints(deviceToken))[2];
  fetch.mock.mockImplementation(async () => Response.json({ok: true, workout: revised}));
  const changed = (await checkTrainingEndpoints(deviceToken))[2];
  assert.equal(changed.pass, false);
  assert.equal(changed.workout.titleMatches, false);
  assert.equal(changed.workout.blockCount, 8);
  assert.equal(changed.workout.historicalPerformance, false);
  assert.notEqual(changed.workout.fingerprint, original.workout.fingerprint);
});

test('diagnostics isolates failures and discards response text, thrown errors and credential material', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const route = url.split('/').at(-1);
    if (route === 'health') return Response.json({}, {status: 401});
    if (route === 'today') return new Response('not-json');
    if (route === 'workout') return Response.json({data: {workout, nested: {secret: deviceToken}}});
    if (route === 'history') return Response.json({apiKey: 'fixture-upstream-key'});
    if (route === 'library') throw new Error(deviceToken);
    return Response.json({ok: true});
  });
  const results = await checkTrainingEndpoints(deviceToken);
  assert.deepEqual(results.map(({pass, detail}) => [pass, detail]), [
    [false, 'HTTP 401 · Saved token rejected'],
    [false, 'Invalid JSON response'],
    [false, 'Response contained credential material'],
    [false, 'Response contained credential material'],
    [false, 'Could not complete request'],
    [true, 'HTTP 200'],
  ]);
  assert.doesNotMatch(JSON.stringify(results), /fixture-device-token|fixture-upstream-key/);
});

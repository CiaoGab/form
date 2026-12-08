import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {checkTrainingEndpoints, refreshApp} from '../training-diagnostics.mjs';
import {normalizeWorkout} from '../workout-normalization.mjs';

const deviceToken = 'fixture-device-token';
const revision = 'abc123456789';
const strengthIds = ['incline-db-press', 'chest-supported-row', 'wide-grip-pulldown',
  'cable-fly', 'cable-lateral-raise', 'rope-pushdown', 'incline-db-curl'];
const workout = {
  name: 'Upper A — Strength',
  revisionHash: revision,
  blocks: [
    ...strengthIds.map((id, index) => ({
      'Block ID': `upper-a-${index + 1}`, Order: String(index + 1), 'Exercise ID': id,
      Sets: index < 4 ? 3 : 2, 'Min Reps': '6', 'Max Reps': '8', 'Target RIR': '4', 'Rest Seconds': '90',
      Notes: `Pair ${index < 2 ? 'A' : index < 4 ? 'B' : 'C'}; Comfortable range`,
      exercise: {'Exercise ID': id, 'Exercise Name': 'Fixture strength exercise',
        'Muscle Group': 'Chest', 'Equipment': 'Dumbbells', 'Load Mode': 'dumbbell', Unit: 'lb',
        Instructions: 'Fixture instruction', 'Alternative IDs': 'alternative-one; alternative-two', Active: 'TRUE'},
      previousPerformance: index === 0 ? {date: '2026-11-30', sessionId: 'fixture-session',
        sets: [{load: 90, reps: 12, rir: null, unit: 'lb', mode: 'dumbbell'}]} : null,
    })),
    {type: 'cardio', exerciseId: 'moderate-cardio', blockId: 'cardio-block', durationSeconds: 1200},
    {type: 'mobility', exerciseId: 'upper-mobility', blockId: 'mobility-block', durationSeconds: 900},
  ],
};
const appsScriptWorkout = {
  ok: true,
  data: {
    date: '2026-12-07',
    workoutName: workout.name,
    workoutId: 'upper-a',
    revisionHash: revision,
    exercises: workout.blocks,
  },
};

test('normalization preserves production prescription, nested exercise data, history and supersets/trisets', () => {
  const result = normalizeWorkout(appsScriptWorkout);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.blockPath, '$.data.exercises');
  assert.equal(result.blockCount, 9);
  const {blocks, ...header} = result.workout;
  assert.deepEqual(header, {id: 'upper-a', title: workout.name, date: '2026-12-07', revision});
  const first = blocks[0];
  assert.equal(first.id, 'upper-a-1');
  assert.equal(first.exerciseId, 'incline-db-press');
  assert.equal(first.type, 'strength');
  assert.equal(first.order, 1);
  assert.equal(first.notes, 'Pair A; Comfortable range');
  assert.deepEqual(first.prescription, {sets: 3, minReps: 6, maxReps: 8, targetRir: 4, restSeconds: 90, durationSeconds: null});
  assert.deepEqual(first.exercise, {id: 'incline-db-press', name: 'Fixture strength exercise', muscleGroup: 'Chest',
    equipment: 'Dumbbells', loadMode: 'dumbbell', unit: 'lb', instructions: 'Fixture instruction',
    alternativeIds: ['alternative-one', 'alternative-two'], active: true});
  assert.deepEqual(first.previousPerformance, {date: '2026-11-30', sessionId: 'fixture-session',
    sets: [{load: 90, reps: 12, rir: null, unit: 'lb', mode: 'dumbbell'}]});
  assert.equal(blocks[1].previousPerformance, null);
  assert.deepEqual(blocks[1].group, {id: 'A', type: 'superset', position: 2, size: 2});
  assert.deepEqual(blocks[6].group, {id: 'C', type: 'triset', position: 3, size: 3});
  assert.deepEqual(blocks.slice(7).map(block => [block.id, block.type, block.prescription.durationSeconds]),
    [['cardio-block', 'cardio', 1200], ['mobility-block', 'mobility', 900]]);
});

test('normalization rejects unrecognized blocks and gives field-level errors for malformed records', () => {
  const source = workout.blocks[0];
  const result = normalizeWorkout({data: {exercises: [
    null,
    {Order: 1, Sets: 2, Notes: 'Other row'},
    {...source, Sets: 'many'},
    {...source, 'Min Reps': 12, 'Max Reps': 8, 'Rest Seconds': 'n/a',
      previousPerformance: {sets: [{reps: 'bad'}, null]}},
    {...source, 'Exercise ID': 'different-id', previousPerformance: {sets: null}},
    {Order: 1, Sets: 1, exercise: {id: 'new-library-exercise', name: 'New exercise'}},
    {type: 'cardio', exerciseId: 'new-cardio', Order: 0, Sets: 1, exercise: {id: 'new-cardio', name: 'New movement'}},
  ]}});
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map(({path, code}) => [path, code]), [
    ['$.data.exercises[0]', 'invalid_block'],
    ['$.data.exercises[1]', 'unrecognized_block'],
    ['$.data.exercises[2]', 'unrecognized_block'],
    ['$.data.exercises[3].maxReps', 'invalid_rep_range'],
    ['$.data.exercises[3].previousPerformance.sets[0].reps', 'invalid_number'],
    ['$.data.exercises[3].previousPerformance.sets[1]', 'invalid_history_set'],
    ['$.data.exercises[3].restSeconds', 'invalid_number'],
    ['$.data.exercises[4].exercise.id', 'exercise_id_mismatch'],
    ['$.data.exercises[4].previousPerformance.sets', 'invalid_history'],
  ]);
  assert.deepEqual(result.workout.blocks.slice(-2).map(({type}) => type), ['strength', 'cardio']);
});

test('diagnostics validates the six read routes and posts an empty authenticated write-protection probe', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/session-sync')) return Response.json({error: {code: 'writes_disabled'}}, {status: 503});
    return Response.json(url.endsWith('/workout') ? appsScriptWorkout : {ok: true});
  });
  const results = await checkTrainingEndpoints(deviceToken);
  assert.deepEqual(results.map(({route, pass}) => [route, pass]), [
    ['health', true], ['today', true], ['workout', true], ['history', true], ['library', true], ['schedule', true],
    ['session-sync', true],
  ]);
  assert.equal(results.at(-1).detail, 'HTTP 503 · writes_disabled');
  const payloads = [undefined, {}, {date: '2026-12-07'}, {exerciseId: 'incline-db-press'}, {}, {}, {}];
  for (const [index, {arguments: [url, options]}] of fetch.mock.calls.entries()) {
    assert.equal(url, 'https://form-notifications.ciaogab.workers.dev/training/' + results[index].route);
    assert.equal(options.method, index === 0 ? 'GET' : 'POST');
    assert.equal(options.body, JSON.stringify(payloads[index]));
    assert.equal(options.headers.Authorization, 'Bearer ' + deviceToken);
    assert.equal(options.headers['Content-Type'], index === 0 ? undefined : 'application/json');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
  }
  const {responseStructure, ...summary} = results[2].workout;
  assert.deepEqual(summary, {
    titleMatches: true, blockCount: 9, historicalPerformance: true,
    blockTypes: {strength: 7, cardio: 1, mobility: 1},
    blockPath: '$.data.exercises',
    validationErrors: [],
    fingerprint: createHash('sha256').update(revision).digest('hex'),
  });
  assert.ok(responseStructure.arrays.includes('$.data.exercises · length 9 · strength × 7, cardio × 1, mobility × 1'));
  assert.doesNotMatch(JSON.stringify(results), /fixture-device-token|abc123456789/);
});

test('write protection requires HTTP 503 and the fixed error code and discards reflected credentials', async t => {
  const guarded = {error: {code: 'writes_disabled'}};
  const cases = [
    [Response.json(guarded, {status: 200}), 'HTTP 200 · Expected HTTP 503'],
    [Response.json(guarded, {status: 401}), 'HTTP 401 · Saved token rejected'],
    [Response.json({error: {code: deviceToken}}, {status: 503}), 'Response contained credential material'],
    [Response.json(guarded, {status: 503, headers: {'x-debug': deviceToken}}), 'Response contained credential material'],
    [Response.json({error: {code: 'upstream_unavailable'}}, {status: 503}), 'HTTP 503 · Expected writes_disabled'],
    [new Response('invalid JSON', {status: 503}), 'Invalid JSON response'],
  ];
  for (const [response, detail] of cases) {
    t.mock.method(globalThis, 'fetch', async url => url.endsWith('/session-sync') ? response : Response.json({ok: true}));
    const result = (await checkTrainingEndpoints(deviceToken)).at(-1);
    t.mock.restoreAll();
    assert.deepEqual(result, {route: 'session-sync', pass: false, detail});
    assert.doesNotMatch(JSON.stringify(result), /fixture-device-token|upstream_unavailable/);
  }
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
    [false, 'HTTP 200 · Expected HTTP 503'],
  ]);
  assert.doesNotMatch(JSON.stringify(results), /fixture-device-token|fixture-upstream-key/);
});

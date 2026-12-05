import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {checkTrainingEndpoints} from '../training-diagnostics.mjs';

const deviceToken = 'fixture-device-token';
const revision = 'abc123456789';
const workout = {
  name: 'Upper A — Strength',
  revisionHash: revision,
  blocks: Array.from({length: 9}, (_, index) => ({
    id: index + 1,
    history: index === 0 ? [{sets: [{load: 90, reps: 12, rir: 8}]}] : [],
  })),
};

test('diagnostics reads all six routes with the existing bearer credential and reports the workout fingerprint', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => Response.json(
    url.endsWith('/workout') ? {ok: true, data: {workout}} : {ok: true},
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
  assert.deepEqual(results[2].workout, {
    titleMatches: true, blockCount: 9, historicalPerformance: true,
    fingerprint: createHash('sha256').update(revision).digest('hex'),
  });
  assert.doesNotMatch(JSON.stringify(results), /fixture-device-token|abc123456789/);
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

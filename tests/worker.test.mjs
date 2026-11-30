import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../backend/src/index.js';
import {runReminders} from '../backend/src/schedule.js';
import {wallTime} from '../routine.mjs';

function database() {
  const sql = new DatabaseSync(':memory:');
  const load = path => sql.exec(readFileSync(new URL(path, import.meta.url), 'utf8'));
  load('../backend/schema.sql');
  sql.prepare('INSERT INTO form_device VALUES (1,?,?,?,?)').run('legacy-subscription','America/New_York',1,42);
  load('../backend/migrations/0001_device.sql');
  load('../backend/migrations/0002_reminders.sql');
  function prepare(query) {
    const statement = sql.prepare(query);
    const bind = (...args) => ({
      first:() => statement.get(...args),
      run:() => ({meta:{changes:statement.run(...args).changes}}),
      batch:() => /^SELECT/i.test(query) ? {results:statement.all(...args)} : statement.run(...args),
    });
    return {...bind(), bind};
  }
  return {sql, DB:{prepare,batch(statements) {
    sql.exec('BEGIN');
    try {
      const result = statements.map(stmt => stmt.batch());
      sql.exec('COMMIT');
      return result;
    } catch (error) { sql.exec('ROLLBACK'); throw error; }
  }}};
}

const when = Date.parse('2026-11-30T13:45:00Z');
const state = {timezone:'America/New_York',enabled:true,fitness:true,nutrition:true,pauseUntil:0,times:{},days:{},revision:1};
const log = () => {};
const fixtureToken = 'synthetic-fixture';
function request(env,path,body) {
  return worker.fetch(new Request('https://test.invalid'+path,{method:'POST',
    headers:{Authorization:'Bearer '+fixtureToken},body:JSON.stringify(body)}), env);
}
function saveSchedule(sql, input = state) {
  sql.prepare('INSERT OR REPLACE INTO form_schedule VALUES (1,?,?)').run(JSON.stringify(input),input.revision);
}

test('migration preserves old registration, and sync is authenticated, monotonic and minimal', async () => {
  const {sql, DB} = database();
  const env = {DB, DEVICE_TOKEN:fixtureToken, SCHEDULER_ENABLED:'false'};
  assert.equal(sql.prepare('SELECT last_test FROM form_device').get().last_test,42);
  const unauthorized = await worker.fetch(new Request('https://test.invalid/sync',{method:'POST',body:'{}'}),env);
  assert.equal(unauthorized.status,401);
  const date = wallTime(Date.now(),state.timezone).date;
  const input = {...state,revision:2,days:{[date]:{slot:'midday',done:['dinner'],snoozes:{},notes:'fixture note'}}, supplements:'fixture dose'};
  const response = await request(env,'/sync',input);
  assert.equal(response.status,200);
  assert.equal((await response.json()).scheduler,false);
  assert.equal((await request(env,'/sync',state)).status,409);
  assert.equal((await request(env,'/sync',input)).status,200);
  const stored = sql.prepare('SELECT state FROM form_schedule').get().state;
  assert.match(stored, /"done":\["dinner"\]/);
  assert.doesNotMatch(stored, /fixture note|fixture dose/);
  assert.equal((await request(env,'/deregister',{})).status,200);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM form_schedule').get().n,0);
  assert.equal((await request(env,'/sync',input)).status,409);
  sql.close();
});

test('delivery claims are atomic, retries are bounded and ambiguous transport failures are not retried', async () => {
  const {sql, DB} = database();
  saveSchedule(sql);
  let sends = 0;
  const retry = async () => { sends++; return 503; };
  await Promise.all([runReminders({DB},when,retry,log),runReminders({DB},when,retry,log)]);
  assert.equal(sends,1);
  await runReminders({DB},when+60000,retry,log);
  await runReminders({DB},when+120000,retry,log);
  assert.equal(sends,2);
  assert.deepEqual({...sql.prepare('SELECT attempts,status FROM form_delivery').get()},{attempts:2,status:'done'});
  sql.prepare('DELETE FROM form_delivery').run();
  const uncertain = async () => { sends++; throw new Error('ambiguous'); };
  await runReminders({DB},when,uncertain,log);
  await runReminders({DB},when+60000,uncertain,log);
  assert.equal(sends,3);
  sql.close();
});

test('expired subscription is removed and another run cannot send again', async () => {
  const {sql, DB} = database();
  saveSchedule(sql);
  let sends = 0;
  const gone = async () => { sends++; return 410; };
  await runReminders({DB},when,gone,log);
  await runReminders({DB},when+60000,gone,log);
  assert.equal(sends,1);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM form_device').get().n,0);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM form_schedule').get().n,0);
  sql.close();
});

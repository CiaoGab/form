import webpush from 'web-push';
import { timingSafeEqual } from 'node:crypto';
import {cleanSchedule, runReminders, validTimezone} from './schedule.js';
const enc = new TextEncoder();
const schedulerEnabled = env => env.SCHEDULER_ENABLED === 'true';
function authorized(req, env) {
  const a = enc.encode(req.headers.get('Authorization') || '');
  const b = enc.encode('Bearer ' + (env.DEVICE_TOKEN || ''));
  return !!env.DEVICE_TOKEN && a.length === b.length && timingSafeEqual(a,b);
}
function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && (u.hostname === 'web.push.apple.com' || u.hostname.endsWith('.push.apple.com') || u.hostname === 'fcm.googleapis.com' || u.hostname === 'updates.push.services.mozilla.com') && /^[\w-]{87}$/.test(s.keys.p256dh) && /^[\w-]{22}$/.test(s.keys.auth);
  } catch { return false; }
}

function logFailure(stage, error) {
  const name = ['Error', 'TypeError', 'SyntaxError', 'RangeError', 'OperationError'].includes(error?.name)
    ? error.name : 'Error';
  // Dependency errors can include input values. Log only recognized messages and numeric frame locations.
  const message = {
    'Invalid redirect value, must be one of "follow" or "manual" ("error" won\'t be implemented since it does not make sense at the edge; use "manual" and check the response status code).': 'Unsupported fetch redirect mode',
    'Network connection lost.': 'Network connection lost',
    'No key set vapidDetails.publicKey': 'Missing VAPID public key',
    'No key set vapidDetails.privateKey': 'Missing VAPID private key',
    'Vapid public key should be 65 bytes long when decoded.': 'Invalid VAPID public key length',
    'Vapid private key should be 32 bytes long when decoded.': 'Invalid VAPID private key length',
    'The subscription p256dh value should be 65 bytes long.': 'Invalid subscription public key length',
  };
  const frames = typeof error?.stack === 'string'
    ? error.stack.split('\n').slice(1).flatMap(line => {
        const frame = /^\s+at\s+.+?(?::(\d{1,7}):(\d{1,5}))\)?$/.exec(line);
        return frame ? [`${frame[1]}:${frame[2]}`] : [];
      }).slice(0, 5)
    : [];
  console.error('FORM request failed', {
    stage, name, message: Object.hasOwn(message, error?.message) ? message[error.message] : 'Unexpected error', frames,
  });
}

async function sendPush(env, savedSubscription, payload, setStage = () => {}) {
  setStage('test.subscription');
  const subscription = JSON.parse(savedSubscription);
  if (!validSubscription(subscription)) throw new Error('Invalid saved subscription');
  setStage('test.generate');
  const details = webpush.generateRequestDetails(subscription, JSON.stringify(payload), {
    TTL:120,
    vapidDetails:{subject:env.VAPID_SUBJECT, publicKey:env.VAPID_PUBLIC_KEY, privateKey:env.VAPID_PRIVATE_KEY},
  });
  const headers = new Headers(details.headers);
  headers.delete('Content-Length');
  setStage('test.fetch');
  // Keep the VAPID header and encrypted payload on the validated endpoint.
  const response = await fetch(details.endpoint, {method:'POST', headers, body:details.body, redirect:'manual'});
  console.info('FORM push response', {stage:payload.activity ? 'schedule.fetch' : 'test.fetch', status:response.status});
  return response.status;
}

export default {
async scheduled(controller, env) {
  if (!schedulerEnabled(env)) return;
  const now = Date.now();
  try {
    if (now - controller.scheduledTime <= 180000) {
      await runReminders(env, now, (subscription, payload) => sendPush(env, subscription, payload), logFailure);
    }
  } catch (error) {
    logFailure('schedule.run', error);
  }
},
async fetch(req, env) {
  const origin = req.headers.get('Origin');
  const headers = {'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  if(origin === env.APP_ORIGIN) Object.assign(headers, {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'});
  const reply = (body,status=200) => new Response(JSON.stringify(body), {status,headers});
  if(origin && origin !== env.APP_ORIGIN) return reply({error:'Origin forbidden'},403);
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
  const path = new URL(req.url).pathname;
  if(path==='/health' && req.method==='GET') return reply({ok:true,version:'0.2.3',scheduler:schedulerEnabled(env)});
  if(!authorized(req,env)) return reply({error:'Unauthorized'},401);
  let stage = 'route';
  try {
    if(path==='/key' && req.method==='GET') return reply({publicKey:env.VAPID_PUBLIC_KEY});
    if(path==='/register' && req.method==='POST') {
      stage = 'register.read';
      const raw=await req.text(); if(raw.length>8192) return reply({error:'Too large'},413);
      const {subscription,timezone}=JSON.parse(raw);
      if(!validSubscription(subscription)) return reply({error:'Invalid subscription'},400);
      if(!validTimezone(timezone)) return reply({error:'Invalid timezone'},400);
      stage = 'register.save';
      const saved = JSON.stringify({
        endpoint:subscription.endpoint,
        keys:{p256dh:subscription.keys.p256dh, auth:subscription.keys.auth},
      });
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM form_schedule WHERE device_id=1 AND EXISTS (
          SELECT 1 FROM form_device WHERE id=1 AND (
            json_extract(subscription,'$.endpoint') != ? OR json_extract(subscription,'$.keys.p256dh') != ?
            OR json_extract(subscription,'$.keys.auth') != ?
          ))`).bind(subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth),
        env.DB.prepare(`INSERT INTO form_device(id,subscription,timezone,updated_at) VALUES(1,?,?,?)
          ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,timezone=excluded.timezone,updated_at=excluded.updated_at`)
          .bind(saved, timezone, Date.now()),
      ]);
      return reply({ok:true});
    }
    if(path==='/sync' && req.method==='POST') {
      stage = 'sync.read';
      const raw = await req.text();
      if (raw.length > 16384) return reply({error:'Schedule too large'},413);
      let input;
      try { input = cleanSchedule(JSON.parse(raw)); } catch { return reply({error:'Invalid schedule'},400); }
      if (!input) return reply({error:'Invalid schedule'},400);
      stage = 'sync.save';
      const results = await env.DB.batch([
        env.DB.prepare(`INSERT INTO form_schedule(device_id,state,revision)
          SELECT id,?,? FROM form_device WHERE id=1
          ON CONFLICT(device_id) DO UPDATE SET state=excluded.state, revision=excluded.revision
          WHERE excluded.revision > form_schedule.revision`).bind(JSON.stringify(input), input.revision),
        env.DB.prepare(`UPDATE form_device SET timezone=? WHERE id=1 AND EXISTS (
          SELECT 1 FROM form_schedule WHERE device_id=1 AND revision=?
        )`).bind(input.timezone, input.revision),
        env.DB.prepare('SELECT revision FROM form_schedule WHERE device_id=1'),
      ]);
      const saved = results[2].results[0];
      if (!saved) return reply({error:'No paired device'},409);
      if (saved.revision !== input.revision) return reply({error:'A newer schedule already synced'},409);
      return reply({ok:true, revision:saved.revision, scheduler:schedulerEnabled(env)});
    }
    if(path==='/deregister' && req.method==='POST') {
      stage = 'deregister';
      await env.DB.prepare('DELETE FROM form_device WHERE id=1').run();
      return reply({ok:true});
    }
    if(path==='/test' && req.method==='POST') {
      stage = 'test.load';
      const device=await env.DB.prepare('SELECT subscription FROM form_device WHERE id=1').first();
      if(!device) return reply({error:'No paired device'},409);
      stage = 'test.claim';
      const now=Date.now();
      const claim=await env.DB.prepare('UPDATE form_device SET last_test=? WHERE id=1 AND last_test<? AND subscription=?')
        .bind(now,now-30000,device.subscription).run();
      if(!claim.meta.changes) return reply({error:'Try again in 30 seconds'},429);
      stage = 'test.subscription';
      const status = await sendPush(env, device.subscription, {title:'FORM',body:'Your notifications are working.'}, value => { stage = value; });
      stage = 'test.expire';
      if(status===404||status===410) await env.DB.prepare('DELETE FROM form_device WHERE id=1 AND subscription=?').bind(device.subscription).run();
      const ok = status >= 200 && status < 300;
      return reply({ok,pushStatus:status},ok?200:502);
    }
    return reply({error:'Not found'},404);
  } catch(e) { logFailure(stage,e); return reply({error:'Request failed'},500); }
}};

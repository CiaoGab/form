import webpush from 'web-push';
import { timingSafeEqual } from 'node:crypto';
const enc = new TextEncoder();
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
export default { async fetch(req, env) {
  const origin = req.headers.get('Origin');
  const headers = {'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  if(origin === env.APP_ORIGIN) Object.assign(headers, {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'});
  const reply = (body,status=200) => new Response(JSON.stringify(body), {status,headers});
  if(origin && origin !== env.APP_ORIGIN) return reply({error:'Origin forbidden'},403);
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
  const path = new URL(req.url).pathname;
  if(path==='/health' && req.method==='GET') return reply({ok:true,version:'0.1.0',scheduler:false});
  if(!authorized(req,env)) return reply({error:'Unauthorized'},401);
  try {
    if(path==='/key' && req.method==='GET') return reply({publicKey:env.VAPID_PUBLIC_KEY});
    if(path==='/register' && req.method==='POST') {
      const raw=await req.text(); if(raw.length>8192) return reply({error:'Too large'},413);
      const {subscription,timezone}=JSON.parse(raw);
      if(!validSubscription(subscription)) return reply({error:'Invalid subscription'},400);
      try { if(typeof timezone!=='string') throw Error(); new Intl.DateTimeFormat('en',{timeZone:timezone}); } catch {return reply({error:'Invalid timezone'},400);}
      await env.DB.prepare('INSERT INTO form_device(id,subscription,timezone,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,timezone=excluded.timezone,updated_at=excluded.updated_at').bind(JSON.stringify(subscription),timezone,Date.now()).run();
      return reply({ok:true});
    }
    if(path==='/test' && req.method==='POST') {
      const device=await env.DB.prepare('SELECT subscription FROM form_device WHERE id=1').first();
      if(!device) return reply({error:'No paired device'},409);
      const now=Date.now();
      const claim=await env.DB.prepare('UPDATE form_device SET last_test=? WHERE id=1 AND last_test<?').bind(now,now-30000).run();
      if(!claim.meta.changes) return reply({error:'Try again in 30 seconds'},429);
      const s=JSON.parse(device.subscription); if(!validSubscription(s)) return reply({error:'Invalid saved subscription'},400);
      const details=webpush.generateRequestDetails(s,JSON.stringify({title:'FORM',body:'Your notifications are working.',url:'https://ciaogab.github.io/form/'}),{TTL:120,vapidDetails:{subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY}});
      const h=new Headers(details.headers); h.delete('Content-Length');
      const response=await fetch(details.endpoint,{method:'POST',headers:h,body:details.body,redirect:'error'});
      if(response.status===404||response.status===410) await env.DB.prepare('DELETE FROM form_device WHERE id=1 AND subscription=?').bind(device.subscription).run();
      return reply({ok:response.ok,pushStatus:response.status},response.ok?200:502);
    }
    return reply({error:'Not found'},404);
  } catch(e) { console.error('FORM request failed',e.name); return reply({error:'Request failed'},500); }
}};

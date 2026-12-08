const version = '1.5.3';
const cacheName = 'form-v' + version;
const assets = [
  './index.html', './manifest.json?v=' + version, './icon.png', './style.css?v=' + version, './app.mjs?v=' + version,
  './fitness.mjs', './routine.mjs', './nutrition.mjs', './meal-view.mjs', './notifications.mjs',
  './supplements.mjs', './supplement-view.mjs',
  './training.mjs', './training-view.mjs', './body.mjs', './body-view.mjs', './inbody-view.mjs', './chart.mjs', './cardio.mjs', './hydration.mjs',
  './training-diagnostics.mjs?v=' + version,
  './workout-normalization.mjs', './training-feed.mjs', './adaptive-training.mjs', './adaptive-view.mjs',
  './training-uploader.mjs', './training-canary.mjs', './training-sync-contract.mjs',
  './workout-rounds.mjs', './workout-round-view.mjs', './form-views.mjs',
];
const activities = ['wake','cardio','mobility','work','lift','steps','sleep','breakfast','smoothie','snack','dinner','dessert','morning','review','fuel','inbody'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  await cache.addAll(assets.map(asset => new Request(asset, {cache:'reload'})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key === 'form-v1' || key.startsWith('form-v1.') && key !== cacheName) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('./index.html', {cacheName})));
  } else {
    event.respondWith(caches.match(event.request, {cacheName}).then(response => response || fetch(event.request)));
  }
});

self.addEventListener('message', event => {
  if (event.data?.type === 'FORM_DIAGNOSTICS_VERSION') {
    event.ports[0]?.postMessage({cache: cacheName});
  }
});

self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch {}
  const url = new URL('./', self.registration.scope);
  if (activities.includes(payload?.activity) && typeof payload?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
    url.searchParams.set('activity', payload.activity);
    url.searchParams.set('date', payload.date);
  }
  const tag = typeof payload?.tag === 'string' && /^[\w:-]{1,80}$/.test(payload.tag) ? payload.tag : undefined;
  event.waitUntil(self.registration.showNotification('FORM', {
    body:typeof payload?.body === 'string' ? payload.body : 'Time for your routine.',
    icon:'./icon.png', tag, data:{url:url.href},
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const candidate = event.notification.data?.url;
    const target = typeof candidate === 'string' && candidate.startsWith(scope) ? candidate : scope;
    const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    for (const client of clients) {
      if (!client.url.startsWith(scope)) continue;
      await client.focus();
      if (target !== scope) client.postMessage({type:'FORM_ACTIVITY', url:target});
      return;
    }
    await self.clients.openWindow(target);
  })());
});

import {currentZone, defaultTimes, enabledReminderIds, reminderIds, reminderTimes, suggestedReminderIds, timeLabels, weekdays} from './routine.mjs';

const api = 'https://form-notifications.ciaogab.workers.dev';
const tokenKey = 'form-notification-token';
const token = () => localStorage.getItem(tokenKey);

async function request(path, credential, body) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12000);
  try {
    const headers = {Authorization:'Bearer ' + credential};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(api + path, {
      method:body === undefined ? 'GET' : 'POST', headers, body:JSON.stringify(body), signal:abort.signal,
    });
    const result = await response.json();
    if (!response.ok) {
      const err = new Error(result.error || (result.pushStatus ? `Push service returned HTTP ${result.pushStatus}` : `Request failed (HTTP ${response.status})`));
      err.status = response.status;
      err.pushStatus = result.pushStatus;
      throw err;
    }
    return result;
  } finally { clearTimeout(timer); }
}

function applicationServerKey(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

async function registration() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Open FORM from your iPhone Home Screen to use notifications.');
  }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active) throw new Error('FORM is still starting. Reopen it and try again.');
  return reg;
}

export function notifications({getSchedule, onRender, disableReminders}) {
  let lastSync = null;
  let scheduler = null;
  let statusMessage = '';
  let disconnected = false;
  let pending = null;
  let queued = false;
  let busy = false;
  let retryTimer;

  function status(message = statusMessage) {
    statusMessage = message;
    const connection = document.getElementById('form-push-status');
    const sync = document.getElementById('form-sync-status');
    if (connection) connection.textContent = statusMessage || (token() && !disconnected ? 'Notifications connected' : 'Notifications disconnected');
    if (sync) sync.textContent = lastSync
      ? 'Last synced ' + lastSync.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}) + (scheduler === false ? ' · Server scheduling is disabled' : '')
      : 'Waiting to sync';
  }

  async function synchronize() {
    queued = true;
    if (pending) return pending;
    pending = (async () => {
      while (queued) {
        queued = false;
        const credential = token();
        if (!credential || disconnected) break;
        if (!navigator.onLine) { status('Schedule pending sync. Reconnect to the internet.'); break; }
        clearTimeout(retryTimer);
        try {
          const result = await request('/sync', credential, getSchedule());
          lastSync = new Date();
          scheduler = result.scheduler;
          if (statusMessage.startsWith('Schedule')) statusMessage = '';
          status();
        } catch (error) {
          if (error.message === 'No paired device' || error.status === 401) {
            disconnected = true;
            statusMessage = error.status === 401 ? 'Pairing token was rejected' : 'Subscription expired. Reconnect notifications.';
            onRender();
          } else {
            status('Schedule pending sync. FORM will retry while open.');
            if (!document.hidden) retryTimer = setTimeout(synchronize, 30000);
          }
        }
      }
    })();
    try { await pending; } finally { pending = null; }
  }

  async function pair() {
    const field = document.getElementById('form-token');
    const credential = (field?.value.trim() || token() || '');
    if (!credential) return status('Enter your device pairing token.');
    if (!('Notification' in window)) return status('Open FORM from your iPhone Home Screen to use notifications.');
    if (busy) return;
    busy = true;
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notification permission was not granted.');
      const reg = await registration();
      const {publicKey} = await request('/key', credential);
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:applicationServerKey(publicKey)});
      await request('/register', credential, {subscription:sub.toJSON(), timezone:currentZone()});
      localStorage.setItem(tokenKey, credential);
      disconnected = false;
      statusMessage = '';
      onRender();
      await synchronize();
    } catch (error) { status(error.message); } finally { busy = false; }
  }

  async function test() {
    if (busy || !token()) return;
    busy = true;
    try {
      const {pushStatus} = await request('/test', token(), {});
      status(`Push service accepted the test (HTTP ${pushStatus}). Check your notifications.`);
    } catch (error) {
      if ([404,410].includes(error.pushStatus) || error.message === 'No paired device') {
        disconnected = true;
        statusMessage = 'Subscription expired. Reconnect notifications.';
        onRender();
      } else status(error.message);
    } finally { busy = false; }
  }

  async function disable() {
    if (busy || !token()) return;
    busy = true;
    try {
      await request('/deregister', token(), {});
      localStorage.removeItem(tokenKey);
      disconnected = false;
      lastSync = null;
      scheduler = null;
      disableReminders();
      statusMessage = 'Device deregistered';
      try {
        const sub = await (await registration()).pushManager.getSubscription();
        if (sub && !await sub.unsubscribe()) statusMessage += ' · Browser subscription could not be removed';
      } catch { statusMessage += ' · Browser subscription could not be checked'; }
      onRender();
    } catch { status('Could not deregister. Reconnect to the internet and try again.'); }
    finally { busy = false; }
  }

  function html(settings, mealTimes) {
    const connected = token() && !disconnected;
    const times = reminderTimes(settings,mealTimes);
    const enabled = enabledReminderIds(settings);
    const time = (key, label = timeLabels[key]) => `<label class="field"><span>${label}</span>
      <input type="time" data-time="${key}" value="${times[key] ?? defaultTimes[key] ?? ''}"></label>`;
    const row = id => `<div class="reminder-row"><label class="grocery-item"><input type="checkbox"
      data-reminder-activity="${id}" ${enabled.includes(id) ? 'checked' : ''}>${timeLabels[id]}</label>
      ${id === 'lift' ? `<details id="workout-reminder-times"><summary>Workout reminder times</summary>
        <p><small>Defaults to 15 minutes before the training time you select in Today.</small></p>
        ${['gymMidday','gymEvening','gymCustom'].map(key => time(key)).join('')}</details>` : time(id,`${timeLabels[id]} time`)}
      ${id === 'inbody' ? `<label class="field"><span>Check-in day</span><select data-inbody-day>
        ${weekdays.map((name,index) => `<option value="${index}" ${index === (settings.inbodyDay ?? 0) ? 'selected' : ''}>${name}</option>`).join('')}
      </select></label>` : ''}</div>`;
    return `<article><h2>Notifications</h2><p id="form-push-status" role="status"></p>
      ${connected ? '<p><small id="form-sync-status"></small></p>' : ''}
      <label class="grocery-item"><input type="checkbox" data-reminder="enabled" ${settings.enabled?'checked':''}> Enable automatic reminders</label>
      <details id="reminder-options"><summary>Reminder times and options</summary>
        ${settings.simplified ? '<button data-action="original-reminders">Use original reminder defaults</button>'
          : '<button data-action="suggest-reminders">Use suggested reminder defaults</button>'}
        <p><small>Custom times and switches carry over when you change defaults. Clear a time to restore its default.</small></p>
        ${suggestedReminderIds.map(row).join('')}
        <details id="individual-reminders"><summary>Individual activities and groups</summary>
          ${reminderIds.filter(id => !suggestedReminderIds.includes(id)).map(row).join('')}
          <label class="grocery-item"><input type="checkbox" data-reminder="fitness" ${settings.fitness?'checked':''}> Fitness reminders</label>
          <label class="grocery-item"><input type="checkbox" data-reminder="nutrition" ${settings.nutrition?'checked':''}> Nutrition reminders</label>
        </details>
      </details>
      <details id="notification-device"><summary>Notification device</summary>
        ${connected ? `<div class="actions"><button data-action="test">Send test notification</button>
          ${settings.pauseUntil > Date.now() ? '<button data-action="resume">Resume reminders</button>'
            : '<button data-action="pause">Pause for 24 hours</button>'}</div>
          <button data-action="deregister">Disable and deregister</button>` : `
          <label>Device pairing token<input id="form-token" type="password" autocomplete="off" placeholder="${token() ? 'Saved token' : 'Pairing token'}"></label>
          <button data-action="pair">${token() ? 'Reconnect notifications' : 'Connect notifications'}</button>
          ${token() ? '<button data-action="deregister">Deregister device</button>' : ''}`}
      </details>
    </article>`;
  }

  return {html, pair, test, disable, synchronize, status, canSnooze:() => Boolean(token() && !disconnected)};
}

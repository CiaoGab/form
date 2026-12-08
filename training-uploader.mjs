export const trainingUploads = {
  enabled:false, automatic:false,
  worker:'https://form-notifications.ciaogab.workers.dev',
};

const recordPrefix = 'form-training-sync-v1:';
const maxAttempts = 6;
const sessionIdFor = entry => entry.session.sessionId;

function syncRecord(storage, id) {
  try { return JSON.parse(storage.getItem(recordPrefix+id)) ?? {}; } catch { return {}; }
}

function acknowledged(record, entry) {
  return record.ack?.sequence === entry.sequence && record.ack.mutationId === entry.mutationId;
}

export function trainingAcknowledgedSequence(storage,id) {
  return syncRecord(storage,id).ack?.sequence ?? 0;
}

export function recordTrainingAcknowledgement(storage,entry) {
  const id=sessionIdFor(entry);
  const record=syncRecord(storage,id);
  if ((record.ack?.sequence ?? 0)>entry.sequence) return;
  record.ack={mutationId:entry.mutationId,sequence:entry.sequence};
  delete record.failure;
  storage.setItem(recordPrefix+id,JSON.stringify(record));
}

export function pruneTrainingQueue(outbox, storage) {
  for (const [id,entry] of Object.entries(outbox?.entries ?? {})) {
    if (!acknowledged(syncRecord(storage,id),entry)) continue;
    const sequences = outbox.sequences ||= {};
    sequences[id] = Math.max(sequences[id] ?? 0,entry.sequence);
    delete outbox.entries[id];
  }
}

export function trainingSyncState(outbox, id, storage, config = trainingUploads) {
  if (!id) return 'Saved locally';
  const entry = outbox?.entries?.[id];
  const record = syncRecord(storage,id);
  if (!entry) return record.ack ? 'Synced' : 'Saved locally';
  if (acknowledged(record,entry)) return 'Synced';
  if (record.failure?.mutationId === entry.mutationId && record.failure.blocked) return 'Sync issue';
  return config.enabled ? 'Pending sync' : 'Saved locally';
}

export function trainingSyncSummary(outbox, storage, config = trainingUploads) {
  const ids = new Set([...Object.keys(outbox?.entries ?? {}),...Object.keys(outbox?.sequences ?? {})]);
  const counts = {'Saved locally':0,'Pending sync':0,'Synced':0,'Sync issue':0};
  for (const id of ids) counts[trainingSyncState(outbox,id,storage,config)]++;
  return Object.entries(counts).filter(([,count])=>count).map(([label,count])=>`${label} ${count}`).join(' · ') ||
    'No adaptive workouts to sync.';
}

async function sendSnapshot(worker, token, entry, signal) {
  const response = await fetch(worker+'/training/session-sync',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify(entry),signal,cache:'no-store',redirect:'error',
  });
  let data;
  try { data=await response.json(); } catch {}
  return {status:response.status,data};
}

export function trainingUploader({storage,getOutbox,getToken,foreground,online,onChange,config=trainingUploads,
  send=sendSnapshot,now=Date.now,schedule=setTimeout,cancel=clearTimeout,locks}) {
  let running;
  let retryTimer;
  function canRun() { return config.enabled && foreground() && online() && Boolean(getToken()); }

  function queueRetry() {
    cancel(retryTimer);
    if (!config.automatic || !canRun()) return;
    let next = Infinity;
    for (const entry of Object.values(getOutbox()?.entries ?? {})) {
      const record=syncRecord(storage,sessionIdFor(entry));
      if (acknowledged(record,entry)) continue;
      const failure=record.failure?.mutationId===entry.mutationId ? record.failure : null;
      if (!failure?.blocked) next=Math.min(next,failure?.retryAt ?? now());
    }
    if (Number.isFinite(next)) retryTimer=schedule(()=>{ void flush(); },Math.max(0,next-now()));
  }

  async function process(manual) {
    if (!canRun()) return;
    const attempted = new Set();
    try {
      while (canRun()) {
        const entry = Object.values(getOutbox()?.entries ?? {}).find(candidate=>{
          const record=syncRecord(storage,sessionIdFor(candidate));
          if (attempted.has(candidate.mutationId) || acknowledged(record,candidate)) return false;
          const failure=record.failure?.mutationId===candidate.mutationId ? record.failure : null;
          return manual || !failure || (!failure.blocked && failure.retryAt <= now());
        });
        if (!entry) return;
        attempted.add(entry.mutationId);
        const id=sessionIdFor(entry), token=getToken();
        const abort=new AbortController();
        const timeout=schedule(()=>abort.abort(),25000);
        let result;
        try { result=await send(config.worker,token,entry,abort.signal); }
        catch { result={status:0}; }
        finally { cancel(timeout); }
        if (token !== getToken()) return;
        const latest=getOutbox()?.entries?.[id];
        // Acknowledgements are stored separately and never rewrite the workout database.
        if (latest?.mutationId !== entry.mutationId) continue;
        const record=syncRecord(storage,id);
        if (acknowledged(record,entry) || (record.ack?.sequence ?? 0) > entry.sequence) continue;
        const {status,data}=result;
        if (status===200 && data?.ok===true && data.sessionId===id &&
            data.mutationId===entry.mutationId && data.acceptedSequence===entry.sequence) {
          recordTrainingAcknowledgement(storage,entry);
        } else {
          const previous=record.failure?.mutationId===entry.mutationId ? record.failure : null;
          const attempts=(manual && previous?.blocked ? 0 : previous?.attempts ?? 0)+1;
          const transient=status===0 || status===429 || status>=500;
          record.failure={mutationId:entry.mutationId,attempts,blocked:!transient || attempts>=maxAttempts,
            retryAt:now()+Math.min(60000,1000*2**(attempts-1))};
          storage.setItem(recordPrefix+id,JSON.stringify(record));
        }
        onChange();
        if (status===0 || status===401 || status===429 || status>=500) return;
      }
    } finally { queueRetry(); }
  }

  function flush(manual=false) {
    if (running) return running;
    if (!canRun() || !manual && !config.automatic) return Promise.resolve(false);
    // Serialize across tabs when Web Locks is available. Server-side receipts cover older browsers.
    const run=()=>process(manual);
    running=Promise.resolve().then(()=>locks ? locks.request('form-training-sync',{ifAvailable:true},lock=>lock && run()) : run())
      .then(()=>true).catch(()=>false).finally(()=>{running=undefined;});
    return running;
  }
  return {flush};
}

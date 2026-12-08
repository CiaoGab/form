export const trainingSyncMaxBytes = 262144;

export function trainingCanonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(trainingCanonicalJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + trainingCanonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function validateTrainingSnapshot(input) {
  function fail(path, code = 'invalid_field') { throw {code,path}; }
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function shape(value, keys, path) {
    if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) fail(path);
  }
  function list(value, max, path) {
    if (!Array.isArray(value) || value.length > max) fail(path);
    return value;
  }
  const range = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
  function number(value,min,max,path,{integer = false,nullable = false} = {}) {
    if (value === null && nullable) return;
    if (!range(value,min,max) || integer && !Number.isSafeInteger(value)) fail(path);
  }
  function string(value,max,path,{nullable = false,empty = false} = {}) {
    if (value === null && nullable) return;
    if (typeof value !== 'string' || value.length > max || (!empty && !value.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(path);
    if (/^[\s\uFEFF]*[=+@-]/u.test(value)) fail(path,'unsafe_text');
  }
  function uuid(value,path) {
    if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)) fail(path);
  }
  const integer = {integer:true};
  const optionalInt = {integer:true,nullable:true};
  const optionalText = {nullable:true};
  const notes = {empty:true};
  const stamp = (value,path) => number(value,946684800000,4102444800000,path,optionalInt);
  const identifier = (value,path) => string(value,200,path);
  const strengthModes = ['total','dumbbell','bodyweight','assisted','side'];
  const blockTypes = ['strength','cardio','mobility'];
  const enumField = (value,values,path) => { if (!values.includes(value)) fail(path); };
  function chronological(start,end,path) {
    if (start !== null && end !== null && end < start) fail(path);
  }
  function dateField(value,path) {
    const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value) : null;
    if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value) fail(path);
  }
  function unique(table,value,path) {
    if (table.has(value)) fail(path,'duplicate_id');
    table.add(value);
  }
  function planBlock(block,path) {
    shape(block,['id','order','type','exerciseId','exercise','group','notes','prescription'],path);
    identifier(block.id,path+'.id');
    identifier(block.exerciseId,path+'.exerciseId');
    number(block.order,0,1000,path+'.order',integer);
    enumField(block.type,blockTypes,path+'.type');
    string(block.notes,4000,path+'.notes',notes);

    const exercise = block.exercise;
    shape(exercise,['id','name','muscleGroup','equipment','loadMode','unit','instructions','alternativeIds','active',
      'min','max','minSets','maxSets','minRir','maxRir','mode','setup','cue','restSeconds'],path+'.exercise');
    if (exercise.id !== block.exerciseId) fail(path+'.exercise.id','invalid_reference');
    for (const key of ['name','muscleGroup','equipment','loadMode','unit','instructions','setup','cue']) {
      if (Object.hasOwn(exercise,key)) string(exercise[key],4000,path+'.exercise.'+key,{empty:true,nullable:true});
    }
    for (const key of ['min','max','minSets','maxSets','minRir','maxRir','restSeconds']) {
      if (Object.hasOwn(exercise,key)) number(exercise[key],0,86400,path+'.exercise.'+key,{nullable:true});
    }
    if (Object.hasOwn(exercise,'active')) enumField(exercise.active,[null,true,false],path+'.exercise.active');
    if (Object.hasOwn(exercise,'mode')) enumField(exercise.mode,strengthModes,path+'.exercise.mode');
    if (Object.hasOwn(exercise,'loadMode')) enumField(exercise.loadMode,[null,'',...strengthModes,'time'],path+'.exercise.loadMode');
    if (Object.hasOwn(exercise,'unit')) enumField(exercise.unit,
      [null,'','lb','kg','s','sec','seconds','min','minutes','reps'],path+'.exercise.unit');
    if (Object.hasOwn(exercise,'alternativeIds')) list(exercise.alternativeIds,40,path+'.exercise.alternativeIds')
      .forEach((id,index)=>identifier(id,`${path}.exercise.alternativeIds[${index}]`));

    if (block.group !== null) {
      const group = block.group;
      shape(group,['id','type','position','size'],path+'.group');
      identifier(group.id,path+'.group.id');
      enumField(group.type,['group','superset','triset'],path+'.group.type');
      number(group.size,1,60,path+'.group.size',integer);
      number(group.position,1,group.size,path+'.group.position',integer);
    }
    const rx = block.prescription;
    shape(rx,['sets','maxSets','minReps','maxReps','targetRir','maxRir','restSeconds','durationSeconds'],path+'.prescription');
    const limit = {sets:100,maxSets:100,minReps:1000,maxReps:1000,targetRir:20,maxRir:20,restSeconds:86400,durationSeconds:86400};
    for (const [key,value] of Object.entries(rx)) number(value,0,limit[key],path+'.prescription.'+key,{nullable:true});
    if (block.type === 'strength') number(rx.sets,1,100,path+'.prescription.sets',integer);
    if (rx.minReps != null && rx.maxReps != null && rx.minReps > rx.maxReps) fail(path+'.prescription.maxReps');
  }

  try {
    shape(input,['schemaVersion','mutationId','sequence','session','sets','activities'],'$');
    if (input.schemaVersion !== 1) fail('$.schemaVersion','unsupported_schema');
    number(input.sequence,1,Number.MAX_SAFE_INTEGER,'$.sequence',integer);
    const session = input.session;
    shape(session,['sessionId','date','startedAt','finishedAt','durationMs','status','notes','planSnapshot','blocks'],'$.session');
    uuid(session.sessionId,'$.session.sessionId');
    if (input.mutationId !== session.sessionId+':'+input.sequence) fail('$.mutationId');
    dateField(session.date,'$.session.date');
    stamp(session.startedAt,'$.session.startedAt');
    stamp(session.finishedAt,'$.session.finishedAt');
    chronological(session.startedAt,session.finishedAt,'$.session.finishedAt');
    number(session.durationMs,0,30*86400000,'$.session.durationMs',optionalInt);
    enumField(session.status,['in_progress','partial','complete'],'$.session.status');
    if ((session.status === 'in_progress') !== (session.finishedAt === null)) fail('$.session.finishedAt');
    string(session.notes,4000,'$.session.notes',notes);
    const snapshot = session.planSnapshot;
    shape(snapshot,['source','workoutId','title','revision','location','notes','blocks'],'$.session.planSnapshot');
    enumField(snapshot.source,['sheet','local'],'$.session.planSnapshot.source');
    string(snapshot.workoutId,200,'$.session.planSnapshot.workoutId',optionalText);
    string(snapshot.title,240,'$.session.planSnapshot.title');
    string(snapshot.revision,200,'$.session.planSnapshot.revision',optionalText);
    string(snapshot.location,400,'$.session.planSnapshot.location',notes);
    string(snapshot.notes,4000,'$.session.planSnapshot.notes',notes);
    const plan = list(snapshot.blocks,60,'$.session.planSnapshot.blocks');
    if (!plan.length) fail('$.session.planSnapshot.blocks');
    plan.forEach((block,i)=>planBlock(block,`$.session.planSnapshot.blocks[${i}]`));

    const byBlock = new Map();
    const represented = new Set();
    list(session.blocks,120,'$.session.blocks').forEach((block,i)=>{
      const path = `$.session.blocks[${i}]`;
      shape(block,['blockId','planBlockId','planBlockIndex','exerciseId','setup','retired','skipped','notes','skipReason','comfort'],path);
      uuid(block.blockId,path+'.blockId');
      if (byBlock.has(block.blockId)) fail(path+'.blockId','duplicate_id');
      number(block.planBlockIndex,0,plan.length-1,path+'.planBlockIndex',integer);
      if (block.planBlockId !== plan[block.planBlockIndex].id) fail(path+'.planBlockId','invalid_reference');
      represented.add(block.planBlockIndex);
      identifier(block.exerciseId,path+'.exerciseId');
      string(block.setup,160,path+'.setup',notes);
      string(block.notes,4000,path+'.notes',notes);
      string(block.skipReason,400,path+'.skipReason',notes);
      enumField(block.comfort,[null,'','comfortable','limiting'],path+'.comfort');
      enumField(block.retired,[true,false],path+'.retired');
      enumField(block.skipped,[true,false],path+'.skipped');
      byBlock.set(block.blockId,{block,planned:plan[block.planBlockIndex]});
    });
    if (represented.size !== plan.length) fail('$.session.blocks','invalid_reference');
    function child(child,path) {
      const found = byBlock.get(child.blockId);
      if (!found || child.planBlockId !== found.block.planBlockId || child.exerciseId !== found.block.exerciseId) {
        fail(path+'.blockId','invalid_reference');
      }
      return found;
    }
    const ids = new Set();
    const ordinals = new Set();
    list(input.sets,300,'$.sets').forEach((set,i)=>{
      const path = `$.sets[${i}]`;
      shape(set,['setId','blockId','planBlockId','exerciseId','ordinal','kind','load','reps','rir','unit','mode','completedAt'],path);
      uuid(set.setId,path+'.setId');
      unique(ids,set.setId,path+'.setId');
      if (child(set,path).planned.type !== 'strength') fail(path+'.blockId','invalid_reference');
      number(set.ordinal,1,300,path+'.ordinal',integer);
      unique(ordinals,`${set.blockId}:${set.ordinal}`,path+'.ordinal');
      enumField(set.kind,['work','warm'],path+'.kind');
      enumField(set.unit,['kg','lb'],path+'.unit');
      enumField(set.mode,strengthModes,path+'.mode');
      number(set.load,0,10000,path+'.load',{nullable:set.mode === 'bodyweight'});
      number(set.reps,1,1000,path+'.reps',integer);
      number(set.rir,0,20,path+'.rir',optionalInt);
      stamp(set.completedAt,path+'.completedAt');
    });
    const activityBlocks = new Set();
    list(input.activities,60,'$.activities').forEach((activity,i)=>{
      const path = `$.activities[${i}]`;
      shape(activity,['activityId','blockId','planBlockId','exerciseId','type','startedAt','completedAt','durationSeconds','notes'],path);
      uuid(activity.activityId,path+'.activityId');
      unique(ids,activity.activityId,path+'.activityId');
      enumField(activity.type,['cardio','mobility'],path+'.type');
      if (child(activity,path).planned.type !== activity.type) fail(path+'.blockId','invalid_reference');
      unique(activityBlocks,activity.blockId,path+'.blockId');
      stamp(activity.startedAt,path+'.startedAt');
      stamp(activity.completedAt,path+'.completedAt');
      chronological(activity.startedAt,activity.completedAt,path+'.completedAt');
      number(activity.durationSeconds,0,86400,path+'.durationSeconds',{integer:true,nullable:activity.completedAt === null});
      string(activity.notes,4000,path+'.notes',notes);
    });
    return null;
  } catch (error) {
    if (error?.code && error?.path) return error;
    throw error;
  }
}

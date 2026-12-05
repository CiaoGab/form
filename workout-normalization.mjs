import {isDate} from './routine.mjs';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const key = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const columns = value => Object.fromEntries(record(value) ? Object.entries(value).map(([name, entry]) => [key(name), entry]) : []);
const text = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const blank = value => value == null || (typeof value === 'string' && !value.trim());
function numeric(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[+-]?\d+(?:\.\d+)?$/.test(value.trim()))) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function readBlock(block) {
  const row = columns(block);
  const exercise = columns(row.exercise);
  const activityId = /(?:^|-)(cardio|mobility)$/.test(text(row.id) ?? '') ? text(row.id) : null;
  const exerciseId = text(row.exerciseid) ?? text(exercise.exerciseid ?? exercise.id) ?? activityId;
  const name = text(exercise.exercisename ?? exercise.name ?? exercise.title);
  const order = numeric(row.order);
  const sets = numeric(row.sets);
  const labels = [row.type, row.blocktype, row.exercisetype, row.kind, row.category,
    exercise.type, exercise.category, exercise.musclegroup].map(value => text(value)?.toLowerCase());
  const timedType = labels.find(type => type === 'cardio' || type === 'mobility') ??
    /(?:^|-)(cardio|mobility)$/.exec(exerciseId ?? '')?.[1];
  const strengthStructure = Number.isInteger(order) && order > 0 && Number.isInteger(sets) && sets > 0 &&
    Boolean(exerciseId && (name || text(exercise.exerciseid ?? exercise.id)));
  return {row, exercise, exerciseId, name, type: timedType ?? (strengthStructure ? 'strength' : null)};
}

export function classifyWorkoutBlock(block) {
  return readBlock(block).type;
}

function normalizeBlock(raw, path, errors) {
  const error = (field, code, message) => errors.push({path: path + field, code, message});
  if (!record(raw)) {
    error('', 'invalid_block', 'Expected a block object.');
    return null;
  }
  const {row, exercise, exerciseId, name, type} = readBlock(raw);
  if (!type) {
    error('', 'unrecognized_block', 'Expected cardio, mobility, or strength with positive order and sets and nested exercise identity.');
    return null;
  }

  function number(value, field, {integer = false, min = 0} = {}) {
    if (blank(value)) return null;
    const parsed = numeric(value);
    if (parsed === null || parsed < min || (integer && !Number.isInteger(parsed))) {
      error(field, 'invalid_number', 'Expected a valid numeric value.');
      return null;
    }
    return parsed;
  }
  const whole = {integer: true};
  const positive = {integer: true, min: 1};
  const minReps = number(row.minreps, '.minReps', whole);
  const maxReps = number(row.maxreps, '.maxReps', whole);
  if (minReps !== null && maxReps !== null && minReps > maxReps) {
    error('.maxReps', 'invalid_rep_range', 'Maximum reps must be at least minimum reps.');
  }
  if (!exerciseId) error('.exerciseId', 'missing_exercise_id', 'Expected an exercise ID.');
  const nestedId = text(exercise.exerciseid ?? exercise.id);
  if (nestedId && nestedId !== exerciseId) {
    error('.exercise.id', 'exercise_id_mismatch', 'Exercise IDs in the block and metadata differ.');
  }

  let previousPerformance = null;
  if (row.previousperformance != null) {
    const history = columns(row.previousperformance);
    if (!Array.isArray(history.sets)) {
      error('.previousPerformance.sets', 'invalid_history', 'Expected a historical sets array.');
    } else {
      previousPerformance = {
        date: text(history.date ?? history.sessiondate), sessionId: text(history.sessionid),
        sets: history.sets.flatMap((rawSet, index) => {
          const setPath = `.previousPerformance.sets[${index}]`;
          if (!record(rawSet)) {
            error(setPath, 'invalid_history_set', 'Expected a historical set object.');
            return [];
          }
          const set = columns(rawSet);
          return [{
            load: number(set.load, setPath + '.load'),
            reps: number(set.reps, setPath + '.reps', whole),
            rir: number(set.rir, setPath + '.rir'),
            unit: text(set.unit), mode: text(set.mode ?? set.loadmode),
          }];
        }),
      };
    }
  }

  const notes = text(row.notes);
  const explicitGroup = columns(row.group);
  const noteGroup = !/\bstandalone\b/i.test(notes ?? '') &&
    /^(pair|superset|triset)\s+([\w-]+)\b/i.exec(notes ?? '');
  const groupId = text(row.groupid ?? explicitGroup.id ?? row.group) ?? (noteGroup ? noteGroup[2] : null);
  const groupType = text(row.grouptype ?? explicitGroup.type)?.toLowerCase() ?? (noteGroup ? noteGroup[1].toLowerCase() : null);
  const alternatives = exercise.alternativeids;
  const active = text(exercise.active)?.toLowerCase();
  return {
    id: text(row.blockid ?? row.id), exerciseId, type, order: number(row.order, '.order', type === 'strength' ? positive : whole),
    notes, group: groupId ? {id: groupId, type: groupType} : null,
    prescription: {
      sets: number(row.sets, '.sets', type === 'strength' ? positive : whole),
      minReps, maxReps,
      targetRir: number(row.targetrir, '.targetRir'),
      restSeconds: number(row.restseconds, '.restSeconds'),
      durationSeconds: number(row.durationseconds, '.durationSeconds'),
    },
    exercise: {
      id: exerciseId, name, muscleGroup: text(exercise.musclegroup), equipment: text(exercise.equipment),
      loadMode: text(exercise.loadmode ?? exercise.mode), unit: text(exercise.unit),
      instructions: text(exercise.instructions),
      alternativeIds: (Array.isArray(alternatives) ? alternatives : (text(alternatives) ?? '').split(/[,;]/)).map(text).filter(Boolean),
      active: typeof exercise.active === 'boolean' ? exercise.active : active === 'true' ? true : active === 'false' ? false : null,
    },
    previousPerformance,
  };
}

function resolveGroups(blocks) {
  const groups = new Map();
  for (const block of blocks) {
    if (!block.group) continue;
    if (!groups.has(block.group.id)) groups.set(block.group.id, []);
    groups.get(block.group.id).push(block);
  }
  for (const members of groups.values()) {
    members.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    const type = members.find(block => ['superset', 'triset'].includes(block.group.type))?.group.type ??
      ({2: 'superset', 3: 'triset'}[members.length] ?? 'group');
    members.forEach((block, index) => {
      block.group = {...block.group, type, position: index + 1, size: members.length};
    });
  }
}

export function normalizeWorkout(response) {
  const plan = response?.data?.workout ?? response?.workout ?? response?.data ?? response;
  const planPath = response?.data?.workout != null ? '$.data.workout' : response?.workout != null ? '$.workout'
    : response?.data != null ? '$.data' : '$';
  const [blockPath, rawBlocks] = [
    ['$.data.exercises', response?.data?.exercises],
    ...['exercises', 'blocks', 'trainingBlocks', 'workoutBlocks'].map(name => [planPath + '.' + name, plan?.[name]]),
  ].find(([, value]) => Array.isArray(value)) ?? [null, null];
  const errors = [];
  const blocks = (rawBlocks ?? []).map((block, index) => normalizeBlock(block, `${blockPath}[${index}]`, errors)).filter(Boolean);
  if (!rawBlocks) errors.push({path: planPath, code: 'missing_blocks', message: 'No supported workout block array was found.'});
  resolveGroups(blocks);
  const metadata = {...columns(response), ...columns(response?.data), ...columns(plan)};
  const revision = metadata.revisionhash ?? metadata.planrevisionhash ?? metadata.workoutrevisionhash ??
    metadata.revisionid ?? metadata.planrevisionid ?? metadata.workoutrevisionid ??
    metadata.revision ?? metadata.planrevision ?? metadata.workoutrevision ?? metadata.planhash ?? metadata.workouthash;
  return {
    ok: errors.length === 0, errors, blockPath, blockCount: rawBlocks?.length ?? null,
    workout: {
      id: text(metadata.workoutid ?? metadata.planid ?? metadata.id),
      title: text(metadata.workoutname ?? metadata.workouttitle ?? metadata.planname ?? metadata.plantitle ?? metadata.name ?? metadata.title),
      date: isDate(metadata.date) ? metadata.date : null, revision: text(revision), blocks,
    },
  };
}

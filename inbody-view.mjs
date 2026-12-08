import {compositionFields, compositionHistory, compositionValue, measuredNumber, measurementBaseline, newInBodyRecords} from './body.mjs';
import {chart} from './chart.mjs';
import {esc} from './meal-view.mjs';
import {addDays} from './routine.mjs';
import {fromKg, round, toKg} from './training.mjs';

const fields = {...compositionFields, fatFree:['Fat-free mass','mass']};
const chartKeys = ['weight','fatMass','muscle'];
const extraFields = {
  softLeanMass:['Soft lean mass','mass'], waistHipRatio:['Waist hip ratio',''],
  visceralFatLevel:['Visceral fat level',''], upperLower:['Upper–lower balance',''],
  upper:['Upper balance',''], lower:['Lower balance',''], legMuscleLevel:['Leg muscle level',''],
};
const textFields = ['upperLower','upper','lower'];
const entryFields = {...compositionFields,...extraFields};
const displayKeys = ['weight','muscle','fatMass','fatPct','fatFree','inbody','bmr','waist'];
const numberText = (value, measure, unit) => measure === 'mass'
  ? `${round(fromKg(value,unit),2)} ${unit}` : `${round(value,2)}${measure === '%' ? '%' : measure ? ' ' + measure : ''}`;
const recordTime = ({date,time}) => time ? `${date} ${time}` : date;
const difference = (record, reference, key, unit) => {
  const value = compositionValue(record,key), base = compositionValue(reference,key);
  if (!Number.isFinite(value) || !Number.isFinite(base)) return '';
  const measure = fields[key][1];
  const delta = value - base;
  const formatted = numberText(delta,measure === '%' ? 'pp' : measure,unit);
  return `${delta > 0 && parseFloat(formatted) !== 0 ? '+' : ''}${formatted}`;
};

function recordMetrics(record, unit, baseline, previous, keys = displayKeys) {
  return `<dl>${keys.map(key => {
    const value = compositionValue(record,key);
    if (value === null) return '';
    const base = baseline && difference(record,baseline,key,unit);
    const last = previous && difference(record,previous,key,unit);
    return `<dt>${fields[key][0]}</dt><dd>${numberText(value,fields[key][1],unit)}
      ${base ? `<small>${base} vs baseline</small>` : ''}
      ${last ? `<small>${last} vs previous</small>` : ''}</dd>`;
  }).join('')}</dl>`;
}

function compositionForm(record, date, unit, id, baseline) {
  const field = ([key,[label, measure, max]]) => {
    const value = record?.values[key];
    const display = value == null ? '' : measure === 'mass' ? round(fromKg(value,unit),6) : value;
    return `<label class="field"><span>${label}${measure ? ` (${measure === 'mass' ? unit : measure})` : ''}</span>
      <input name="${key}" ${textFields.includes(key) ? 'type="text"' : `type="number" min="0" max="${max ?? (measure === 'mass' && unit === 'lb' ? 2200 : 1000)}" step="any" inputmode="decimal"`} value="${esc(display)}"></label>`;
  };
  return `<form data-composition-form>
    <label>Measurement date <input type="date" name="date" value="${esc(record?.date ?? date)}" required></label>
    <label>Measurement time <input type="time" name="time" step="1" value="${esc(record?.time)}"></label>
    <label>Measurement device <input type="text" name="device" value="${esc(record?.device)}"></label>
    ${Object.entries(compositionFields).map(field).join('')}
    <details><summary>Additional InBody fields</summary>${Object.entries(extraFields).map(field).join('')}</details>
    <label>Notes <textarea name="note">${esc(record?.note)}</textarea></label>
    <label class="grocery-item"><input type="checkbox" name="provisional" ${record?.provisional ? 'checked' : ''}> Provisional</label>
    <label class="grocery-item"><input type="checkbox" name="baseline" ${id && id === baseline ? 'checked' : ''}> Use as composition baseline</label>
    <p data-composition-form-status role="status"></p>
    <div class="actions"><button type="submit">Save measurement</button>
      ${id ? '<button type="button" data-composition-cancel>Cancel edit</button><button type="button" data-composition-remove>Remove entry</button>' : ''}</div>
  </form>`;
}

export function readComposition(form, unit, existing) {
  const data = new FormData(form);
  const values = {...existing?.values};
  for (const [key,[,measure,max]] of Object.entries(entryFields)) {
    const raw = data.get(key);
    const value = textFields.includes(key) ? raw.trim() || null
      : measuredNumber(raw,max ?? (measure === 'mass' && unit === 'lb' ? 2200 : 1000));
    if (measure === 'mass' && value !== null) {
      const prior = existing?.values[key];
      values[key] = Number.isFinite(prior) && round(fromKg(prior,unit),6) === value ? prior : toKg(value,unit);
    } else values[key] = value;
  }
  const time = data.get('time');
  return {...existing, date:data.get('date'), time:time.length === 5 ? time + ':00' : time || null,
    device:data.get('device').trim() || null, note:data.get('note').trim(), provisional:data.has('provisional'), values};
}

export function compositionSection(body, today, id, preview, message, showTrends=true) {
  const {composition, unit} = body;
  const history = compositionHistory(composition);
  const latest = history.at(-1);
  const baseline = measurementBaseline(composition,body.baselineDate);
  const current = composition[id];
  const added = preview ? Object.values(newInBodyRecords(composition,preview.records)) : [];
  const trend = (key) => {
    const points = history.filter(({record}) => Number.isFinite(compositionValue(record,key)));
    const end = points.at(-1);
    const recent = end ? points.filter(({date}) => date >= addDays(end.date,-28)) : [];
    const begin = recent[0];
    const enough = new Set(recent.map(({date}) => date)).size >= 4 && begin.date <= addDays(end.date,-21);
    return `<h3>${fields[key][0]}</h3>
      ${enough ? `<p><small>Four-week trend · ${difference(end.record,begin.record,key,unit)} (${begin.date} to ${end.date})</small></p>` : ''}
      ${chart(points.map(({date,time,record}) => ({date:time ? `${date}T${time}Z` : date, value:fromKg(record.values[key],unit)})), fields[key][0],unit) || '<p>No readings yet.</p>'}`;
  };
  return `<article><details id="body-composition"><summary><strong>Body composition</strong></summary>
    <p><small>Hydration and measurement conditions can affect readings. Treat short-term differences as fluctuations, and look for patterns across several check-ins.</small></p>
    <label>Import InBody CSV <input type="file" accept=".csv,text/csv,public.comma-separated-values-text" data-inbody-file></label>
    <p role="status">${esc(message)}</p>
    ${preview ? `<section><h3>Import preview</h3><p>${added.length} new · ${preview.records.length - added.length} duplicate · ${preview.rejected.length} invalid</p>
      ${preview.rejected.length ? `<p><small>Invalid CSV records ${preview.rejected.join(', ')}.</small></p>` : ''}
      ${added.map(record => `<details><summary><span><strong>${recordTime(record)}</strong><small>${esc(record.device ?? 'Device unavailable')}${record.values.weight === null ? '' : ` · ${numberText(record.values.weight,'mass',unit)}`}</small></span></summary>
        ${recordMetrics(record,unit,null,null,[...displayKeys,'bmi'])}
        <dl>${Object.entries(extraFields).filter(([key]) => record.values[key] !== null).map(([key,[label,measure]]) =>
          `<dt>${label}</dt><dd>${textFields.includes(key) ? esc(record.values[key]) : numberText(record.values[key],measure,unit)}</dd>`).join('')}</dl></details>`).join('')}
      <div class="actions">${added.length ? '<button data-inbody-import>Import measurements</button>' : ''}<button data-inbody-cancel>Discard preview</button></div></section>` : ''}
    <details id="composition-editor"><summary>${current ? 'Edit measurement' : 'Add measurement manually'}</summary>
      ${compositionForm(current ? {...current,date:current.date ?? id} : null,today,unit,id,body.baselineDate)}</details>
    ${latest ? `<section class="measurement-record">
      <div class="row"><strong>Latest · ${recordTime(latest)}</strong><button data-composition-edit="${esc(latest.id)}">Edit</button></div>
      ${latest.record.device ? `<p><small>${esc(latest.record.device)}</small></p>` : ''}
      ${latest.id === baseline || latest.record.provisional ? `<p><small>${[latest.id === baseline && 'Baseline',latest.record.provisional && 'Provisional'].filter(Boolean).join(' · ')}</small></p>` : ''}
      ${recordMetrics(latest.record,unit,latest.id === baseline ? null : composition[baseline],history.at(-2)?.record)}
      ${latest.record.note ? `<p class="record-note">${esc(latest.record.note)}</p>` : ''}
    </section>
    ${showTrends ? `<details id="composition-trends"><summary>Trend charts</summary>${chartKeys.map(trend).join('')}</details>` : ''}
    ${history.length > 1 ? `<details id="composition-records"><summary>Earlier measurements</summary>
      ${history.slice(0,-1).map((entry,index) => `<details><summary><span><strong>${recordTime(entry)}</strong><small>${esc(entry.record.device ?? '')}${entry.id === baseline ? ' · Baseline' : ''}${entry.record.provisional ? ' · Provisional' : ''}</small></span></summary>
        ${recordMetrics(entry.record,unit,entry.id === baseline ? null : composition[baseline],history[index - 1]?.record)}
        ${entry.record.note ? `<p class="record-note">${esc(entry.record.note)}</p>` : ''}
        <button data-composition-edit="${esc(entry.id)}">Edit</button>
      </details>`).reverse().join('')}</details>` : ''}` : '<p>No body composition measurements yet.</p>'}
  </details></article>`;
}
